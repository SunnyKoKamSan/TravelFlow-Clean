import { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from './hooks/useAuth';
import { useTrip } from './hooks/useTrip';
import { useAiGeneration } from './hooks/useAiGeneration';
import Header from './components/Header';
import NavBar from './components/NavBar';
import Sidebar from './components/Sidebar';
import FAB from './components/FAB';
import MapPanel from './components/MapPanel';
import Globe from './components/Globe';
import { getCoordinates, fetchWeather, fetchExchangeRate, translateText, getAirlineFromCode } from './lib/api';
import { formatDate } from './lib/utils';
import { exportTripToPDF } from './lib/pdfExport';
import { ItineraryItem, TripSettings } from './types';
import L from 'leaflet';
import LoginView from './components/LoginView';
import ItineraryView from './components/ItineraryView';
import WalletView from './components/WalletView';
import { Autocomplete, TextField } from '@mui/material';

const defaultSettings: TripSettings = {
  isSetup: false,
  destination: '',
  startDate: '',
  endDate: '',
  days: 3,
  users: ['Me', 'Partner'],
  currencyCode: 'USD',
  currencySymbol: '$',
  targetLang: 'en',
  langName: 'English',
  autoUpdateRate: true,
};

const CONFIGURED_API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const API_BASE_URL_CANDIDATES = Array.from(
  new Set([
    CONFIGURED_API_BASE_URL,
    '',
    'http://localhost:3001',
    'http://localhost:5000',
  ].filter(baseUrl => baseUrl !== undefined))
);

const apiUrl = (baseUrl: string, path: string) => `${baseUrl}${path}`;

const resolveApiBaseUrl = async (): Promise<string> => {
  const failures: string[] = [];

  for (const baseUrl of API_BASE_URL_CANDIDATES) {
    const label = baseUrl || 'same-origin /api proxy';
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 2500);

    try {
      const response = await fetch(apiUrl(baseUrl, '/health'), {
        signal: controller.signal,
      });

      if (response.ok) {
        const data = await response.json().catch(() => null);
        if (!data || data.status === 'ok') {
          return baseUrl;
        }
      }

      failures.push(`${label} returned ${response.status}`);
    } catch (error) {
      const reason = error instanceof Error && error.name === 'AbortError'
        ? 'timed out'
        : 'is unreachable';
      failures.push(`${label} ${reason}`);
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  throw new Error(
    `TravelFlow backend is not reachable. Start it with "cd backend && npm run dev" and make sure VITE_API_URL points to http://localhost:3001. Checked: ${failures.join('; ')}.`
  );
};

function App() {
  const { user, loading: authLoading, loginGoogle, loginAnonymously, logout } = useAuth();
  const userId = user?.uid || null;

  const [authError, setAuthError] = useState<string | null>(null);

  const {
    allTrips,
    currentTripId,
    syncStatus,
    settings,
    itinerary,
    expenses,
    setSettings,
    setItinerary,
    setExpenses,
    saveData,
    createNewTrip: tripCreateNewTrip,
    switchTrip,
    deleteTrip,
    addItineraryItem,
    updateItineraryItem,
    deleteItineraryItem,
    addExpense,
    deleteExpense,
    updateSettings,
  } = useTrip(userId);

  const [viewState, setViewState] = useState<'loading' | 'login' | 'app'>('loading');
  const [activeTab, setActiveTab] = useState<'itinerary' | 'wallet' | 'map'>('itinerary');
  const [currentDayIndex, setCurrentDayIndex] = useState(0);
  const [realTimeRate, setRealTimeRate] = useState(1);
  const [mapReady, setMapReady] = useState(false);

  const [showItineraryModal, setShowItineraryModal] = useState(false);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showTranslator, setShowTranslator] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showGlobeModal, setShowGlobeModal] = useState(false);
  const [showTransportModal, setShowTransportModal] = useState(false);
  const [showPDFConfirm, setShowPDFConfirm] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showPlanTripModal, setShowPlanTripModal] = useState(false);
  const { isGenerating: aiGenerating, startGenerating, stopGenerating } = useAiGeneration();

  // Plan Trip form state
  const [planDestination, setPlanDestination] = useState('');
  const [planStartLocation, setPlanStartLocation] = useState('');
  const [planStartDate, setPlanStartDate] = useState('');
  const [planEndDate, setPlanEndDate] = useState('');
  const [planCurrency, setPlanCurrency] = useState('USD');
  const [destinationSuggestions, setDestinationSuggestions] = useState<string[]>([]);
  const [startLocationSuggestions, setStartLocationSuggestions] = useState<string[]>([]);
  const [destinationCoords, setDestinationCoords] = useState<[number, number] | null>(null);

  const [formItinerary, setFormItinerary] = useState({
    id: null as number | null,
    time: '',
    location: '',
    note: '',
    type: 'activity' as 'activity' | 'transport',
    transportMode: '' as '' | 'flight' | 'train' | 'taxi',
    transportNumber: '',
    origin: '',
    endTime: '',
  });
  const [formExpense, setFormExpense] = useState({ amount: '', title: '', payer: 'Me' });
  const [tempUsersString, setTempUsersString] = useState('');

  const [transInput, setTransInput] = useState('');
  const [transResult, setTransResult] = useState('');
  const [transLoading, setTransLoading] = useState(false);

  // Toast notification
  const [toastMessage, setToastMessage] = useState('');
  const [showToast, setShowToast] = useState(false);

  // AI generation progress tracking
  const [aiProgress, setAiProgress] = useState({ current: 0, total: 0 });

  // Airline info for transport (display only - no real-time API)
  const airlineInfo = formItinerary.transportNumber ? getAirlineFromCode(formItinerary.transportNumber) : null;

  const [activeItemForGlobe, setActiveItemForGlobe] = useState<ItineraryItem | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const modalMapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.Marker[]>([]);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const modalMarkerRef = useRef<L.Marker | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const [isTrackingLocation, setIsTrackingLocation] = useState(false);

  const tabs = [
    { id: 'itinerary' as const, label: 'Plan', icon: 'ph-calendar-blank', iconFill: 'ph-calendar-check-fill' },
    { id: 'wallet' as const, label: 'Wallet', icon: 'ph-wallet', iconFill: 'ph-wallet-fill' },
    { id: 'map' as const, label: 'Map', icon: 'ph-map-trifold', iconFill: 'ph-map-trifold-fill' },
  ];

  // Computed
  const filteredItinerary = useMemo(() =>
    itinerary.filter(i => i.dayIndex === currentDayIndex).sort((a, b) => a.time.localeCompare(b.time)),
    [itinerary, currentDayIndex]
  );

  const totalExpense = useMemo(() =>
    expenses.reduce((s, i) => s + i.amount, 0),
    [expenses]
  );

  const balances = useMemo(() => {
    const r: Record<string, number> = {};
    settings.users.forEach(u => r[u] = 0);
    const pp = totalExpense / settings.users.length;
    expenses.forEach(e => {
      if (r[e.payer] !== undefined) r[e.payer] += e.amount;
    });
    Object.keys(r).forEach(u => r[u] = Math.round(r[u] - pp));
    return r;
  }, [expenses, settings.users, totalExpense]);

  useEffect(() => {
    if (authLoading) {
      setViewState('loading');
      return;
    }

    if (!user) {
      setViewState('login');
    } else {
      setViewState('app');
      // Show Plan Trip modal if trip not set up yet
      if (!settings.isSetup) {
        setTimeout(() => setShowPlanTripModal(true), 300);
      }
    }
  }, [user, authLoading, settings.isSetup]);

  useEffect(() => {
    setTempUsersString(settings.users.join(', '));
  }, [settings.users]);

  useEffect(() => {
    if (settings.currencyCode) {
      fetchExchangeRate(settings.currencyCode).then(rate => setRealTimeRate(rate));
    }
  }, [settings.currencyCode]);

  const destroyMap = () => {
    markersRef.current = [];
    userMarkerRef.current = null;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    setMapReady(false);
  };

  const initMap = async () => {
    if (mapRef.current) return;

    const el = document.getElementById('map');
    if (!el) return;

    const map = L.map(el, { zoomControl: false }).setView([0, 0], 2);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { attribution: '' }).addTo(map);
    mapRef.current = map;
    setMapReady(true);
    window.setTimeout(() => {
      map.invalidateSize();
      updateMapMarkers();
    }, 0);
  };

  const initModalMap = async (lat: number, lon: number) => {
    const el = document.getElementById('modal-map');
    if (!el) return;

    if (modalMapRef.current) {
      modalMapRef.current.invalidateSize();
      modalMapRef.current.setView([lat, lon], 14);
    } else {
      const map = L.map('modal-map', { zoomControl: false }).setView([lat, lon], 14);
      L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { attribution: '' }).addTo(map);
      modalMapRef.current = map;
    }

    if (modalMarkerRef.current) modalMapRef.current!.removeLayer(modalMarkerRef.current);
    const icon = L.divIcon({ className: 'bg-orange-500 border-4 border-white rounded-full shadow-xl w-6 h-6' });
    modalMarkerRef.current = L.marker([lat, lon], { icon }).addTo(modalMapRef.current!);
  };

  const updateMapMarkers = async () => {
    if (!mapRef.current) return;

    markersRef.current.forEach(m => mapRef.current!.removeLayer(m));
    markersRef.current = [];

    const bounds = L.latLngBounds([]);
    for (const item of filteredItinerary) {
      let lat: number | undefined = item.lat;
      let lon: number | undefined = item.lon;
      if (!lat) {
        const c = await getCoordinates(item.location);
        lat = c.lat;
        lon = c.lon;
      }
      if (lat !== undefined && lat !== 0 && lon !== undefined && lon !== 0) {
        const icon = L.divIcon({
          className: 'bg-transparent',
          html: `<div class="w-10 h-10 bg-stone-800 text-white rounded-full flex items-center justify-center shadow-xl border-4 border-white text-sm font-bold transform -translate-x-1/2 -translate-y-1/2 font-num">${item.time.split(':')[0]}</div>`,
        });
        markersRef.current.push(L.marker([lat, lon], { icon }).addTo(mapRef.current));
        bounds.extend([lat, lon]);
      }
    }
    if (markersRef.current.length) mapRef.current.fitBounds(bounds, { padding: [80, 80] });
  };

  const locateUser = () => {
    // If already tracking, stop tracking
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
      setIsTrackingLocation(false);
      return;
    }

    // Start real-time tracking
    setIsTrackingLocation(true);

    const updateUserPosition = (pos: GeolocationPosition) => {
      const { latitude, longitude } = pos.coords;
      if (userMarkerRef.current && mapRef.current) {
        mapRef.current.removeLayer(userMarkerRef.current);
      }
      const icon = L.divIcon({
        className: 'bg-transparent',
        html: `<div class="w-5 h-5 bg-blue-500 border-4 border-white rounded-full shadow-xl animate-pulse"></div>`
      });
      userMarkerRef.current = L.marker([latitude, longitude], { icon }).addTo(mapRef.current!);
      mapRef.current!.setView([latitude, longitude], 15);
    };

    const handleError = (err: GeolocationPositionError) => {
      console.warn('Geolocation error:', err.message);
      setIsTrackingLocation(false);
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };

    // Use watchPosition for real-time tracking
    watchIdRef.current = navigator.geolocation.watchPosition(
      updateUserPosition,
      handleError,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
  };

  // Cleanup watch on unmount or tab change
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  // Stop tracking when leaving map tab
  useEffect(() => {
    if (activeTab !== 'map' && watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
      setIsTrackingLocation(false);
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'map') {
      setTimeout(() => {
        initMap();
        updateMapMarkers();
      }, 100);
    } else {
      destroyMap();
    }
  }, [activeTab, filteredItinerary]);

  // Update modal map when globe modal opens or activeItemForGlobe changes
  useEffect(() => {
    if (showGlobeModal && activeItemForGlobe) {
      const lat = activeItemForGlobe.lat || 0;
      const lon = activeItemForGlobe.lon || 0;
      if (lat !== 0 && lon !== 0) {
        setTimeout(() => initModalMap(lat, lon), 200);
      } else if (activeItemForGlobe.location) {
        getCoordinates(activeItemForGlobe.location).then(coords => {
          setTimeout(() => initModalMap(coords.lat, coords.lon), 200);
        });
      }
    }
  }, [showGlobeModal, activeItemForGlobe]);

  const openGlobeModal = async (item: ItineraryItem) => {
    setActiveItemForGlobe(item);
    setShowGlobeModal(true);

    let { lat, lon } = item;
    if (!lat || !lon) {
      const coords = await getCoordinates(item.location);
      lat = coords.lat;
      lon = coords.lon;
    }

    if (lat && lon) {
      setTimeout(() => initModalMap(lat, lon), 200);
    }
  };

  const openAddModal = () => {
    if (activeTab === 'itinerary') {
      setIsEditing(false);
      setFormItinerary({
        id: null,
        time: '09:00',
        location: '',
        note: '',
        type: 'activity',
        transportMode: '',
        transportNumber: '',
        origin: '',
        endTime: '',
      });
      setShowItineraryModal(true);
    } else {
      setFormExpense({ amount: '', title: '', payer: settings.users[0] });
      setShowExpenseModal(true);
    }
  };

  const editItem = (item: ItineraryItem) => {
    // If it's a transport item, use dedicated transport modal handled by addTransport
    if (item.type === 'transport') {
      setIsEditing(true);
      setFormItinerary({
        id: item.id,
        time: item.time,
        location: item.location,
        note: item.note || '',
        type: 'transport',
        transportMode: item.transportMode || 'flight',
        transportNumber: item.transportNumber || '',
        origin: item.origin || '',
        endTime: item.endTime || '',
      });
      setShowTransportModal(true);
      return;
    }

    // For activity items, use the standard itinerary modal
    setIsEditing(true);
    setFormItinerary({
      id: item.id,
      time: item.time,
      location: item.location,
      note: item.note || '',
      type: 'activity',
      transportMode: '',
      transportNumber: '',
      origin: '',
      endTime: '',
    });
    setShowItineraryModal(true);
  };

  // Add transport - opens dedicated transport modal
  const addTransport = () => {
    setIsEditing(false);
    setFormItinerary({
      id: null,
      time: currentDayIndex === 0 ? '08:00' : '15:00',
      location: currentDayIndex === 0 ? settings.destination : settings.departureCity || 'Home',
      note: '',
      type: 'transport',
      transportMode: 'flight',
      transportNumber: '',
      origin: currentDayIndex === 0 ? (settings.departureCity || 'Home') : settings.destination,
      endTime: currentDayIndex === 0 ? '12:00' : '19:00',
    });
    setShowTransportModal(true);
  };

  const saveItinerary = async () => {
    if (!formItinerary.location) return;

    const coords = await getCoordinates(formItinerary.location);
    const weather = await fetchWeather(coords.lat, coords.lon);
    const newItem: ItineraryItem = {
      id: formItinerary.id || Date.now(),
      dayIndex: currentDayIndex,
      time: formItinerary.time,
      location: formItinerary.location,
      note: formItinerary.note,
      lat: coords.lat,
      lon: coords.lon,
      weather: weather || undefined,
      type: formItinerary.type,
      transportMode: formItinerary.transportMode || undefined,
      transportNumber: formItinerary.transportNumber || undefined,
      origin: formItinerary.origin || undefined,
      endTime: formItinerary.endTime || undefined,
    };

    if (isEditing && formItinerary.id !== null) {
      await updateItineraryItem(newItem);
    } else {
      await addItineraryItem(newItem);
    }

    setShowItineraryModal(false);
  };

  const handleDeleteItineraryItem = (id: number) => {
    if (confirm('Delete?')) {
      deleteItineraryItem(id);
    }
  };

  const saveExpense = () => {
    if (!formExpense.amount) return;
    addExpense({
      amount: parseFloat(formExpense.amount.toString()),
      title: formExpense.title,
      payer: formExpense.payer,
    });
    setShowExpenseModal(false);
  };

  const handleDeleteExpense = (id: number) => {
    if (confirm('Delete?')) {
      deleteExpense(id);
    }
  };

  const saveSettings = () => {
    const users = tempUsersString.split(/[,，]/).map(s => s.trim()).filter(s => s);
    updateSettings({ users });
    setShowSettings(false);
  };

  const resetData = () => {
    if (confirm('Reset current trip?')) {
      setItinerary([]);
      setExpenses([]);
      setSettings(defaultSettings);
      saveData();
    }
  };

  const handleTranslateText = async () => {
    if (!transInput) return;
    setTransLoading(true);
    try {
      // Determine target language based on destination or start location
      let targetLang = settings.targetLang;

      // Auto-detect language from destination
      const dest = settings.destination.toLowerCase();
      if (dest.includes('japan') || dest.includes('tokyo')) targetLang = 'ja';
      else if (dest.includes('france') || dest.includes('paris')) targetLang = 'fr';
      else if (dest.includes('spain') || dest.includes('madrid')) targetLang = 'es';
      else if (dest.includes('germany') || dest.includes('berlin')) targetLang = 'de';
      else if (dest.includes('italy') || dest.includes('rome')) targetLang = 'it';
      else if (dest.includes('china') || dest.includes('beijing')) targetLang = 'zh';
      else if (dest.includes('korea') || dest.includes('seoul')) targetLang = 'ko';
      else if (planStartLocation) {
        const start = planStartLocation.toLowerCase();
        if (start.includes('japan')) targetLang = 'ja';
        else if (start.includes('france')) targetLang = 'fr';
        else if (start.includes('spain')) targetLang = 'es';
      }

      console.log(`🌐 Translating to language for ${settings.destination}: ${targetLang}`);
      const result = await translateText(transInput, targetLang);
      setTransResult(result);
    } catch (e) {
      setTransResult('Translation error.');
    } finally {
      setTransLoading(false);
    }
  };

  const handleExportPDF = () => {
    if (!settings.isSetup) {
      alert('Please set up your trip first');
      return;
    }

    // Show confirmation modal instead of direct export
    setShowPDFConfirm(true);
  };

  const confirmExportPDF = () => {
    try {
      exportTripToPDF({
        settings,
        itinerary,
        expenses,
        balances
      });
      setShowPDFConfirm(false);
    } catch (error) {
      console.error('Failed to export PDF:', error);
      alert('Failed to export PDF. Please try again.');
    }
  };

  const openGoogleMaps = (loc: string | undefined) => {
    if (!loc) return;
    window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(loc)}`, '_blank');
  };

  const addDay = () => {
    updateSettings({ days: settings.days + 1 });
  };

  const deleteDay = (dayIndex: number) => {
    if (settings.days <= 1) return; // Don't delete the last day

    // Remove all itinerary items for this day and shift remaining days
    const updatedItinerary = itinerary
      .filter(item => item.dayIndex !== dayIndex)
      .map(item => ({
        ...item,
        dayIndex: item.dayIndex > dayIndex ? item.dayIndex - 1 : item.dayIndex
      }));

    // Update settings and itinerary
    updateSettings({ days: settings.days - 1 });
    // Update itinerary via the trip hook
    updatedItinerary.forEach((item, idx) => {
      if (itinerary[idx]?.dayIndex !== item.dayIndex) {
        updateItineraryItem(item);
      }
    });
    // Remove items that were on the deleted day
    itinerary
      .filter(item => item.dayIndex === dayIndex)
      .forEach(item => deleteItineraryItem(item.id));

    // Adjust current day index if needed
    if (currentDayIndex >= settings.days - 1) {
      setCurrentDayIndex(Math.max(0, settings.days - 2));
    }
  };

  const createNewTrip = () => {
    tripCreateNewTrip();
    setCurrentDayIndex(0);
    setShowPlanTripModal(true);
    setShowHistoryModal(false);
  };

  const handleSwitchTrip = (id: string) => {
    switchTrip(id);
    setCurrentDayIndex(0);
    setShowHistoryModal(false);
  };

  const handleLoginAnonymously = async () => {
    try {
      setAuthError(null);
      await loginAnonymously();
    } catch (e) {

    }
  };

  const hintFromAuthError = (message: string): string => {
    // Give helpful next-steps for the common Firebase Auth misconfig issues
    const m = message.toLowerCase();
    if (m.includes('auth/unauthorized-domain')) {
      return 'Unauthorized domain. In Firebase Console → Auth → Settings → Authorized domains, add localhost (and your production domain).';
    }
    if (m.includes('auth/popup-blocked')) {
      return 'Popup blocked. Allow popups for this site and try again.';
    }
    if (m.includes('auth/popup-closed-by-user')) {
      return 'Popup was closed—try again and keep the popup open until it finishes.';
    }
    if (m.includes('auth/operation-not-allowed')) {
      return 'Provider not enabled. In Firebase Console → Authentication → Sign-in method, enable Google/Apple.';
    }
    return message;
  };

  const handleLoginGoogle = async () => {
    try {
      setAuthError(null);
      await loginGoogle();
    } catch (e: any) {
      setAuthError(hintFromAuthError(e?.message || 'Login failed'));
    }
  };

  // Comprehensive city database with currency codes
  const cityDatabase = [
    // Asia
    { city: 'Tokyo', country: 'Japan', currency: 'JPY', search: 'tokyo japan' },
    { city: 'Osaka', country: 'Japan', currency: 'JPY', search: 'osaka japan' },
    { city: 'Kyoto', country: 'Japan', currency: 'JPY', search: 'kyoto japan' },
    { city: 'Seoul', country: 'South Korea', currency: 'KRW', search: 'seoul korea' },
    { city: 'Busan', country: 'South Korea', currency: 'KRW', search: 'busan korea' },
    { city: 'Bangkok', country: 'Thailand', currency: 'THB', search: 'bangkok thailand' },
    { city: 'Phuket', country: 'Thailand', currency: 'THB', search: 'phuket thailand' },
    { city: 'Singapore', country: 'Singapore', currency: 'SGD', search: 'singapore' },
    { city: 'Hong Kong', country: 'Hong Kong', currency: 'HKD', search: 'hong kong' },
    { city: 'Shanghai', country: 'China', currency: 'CNY', search: 'shanghai china' },
    { city: 'Beijing', country: 'China', currency: 'CNY', search: 'beijing china' },
    { city: 'Dubai', country: 'UAE', currency: 'AED', search: 'dubai uae' },
    { city: 'Mumbai', country: 'India', currency: 'INR', search: 'mumbai india' },
    { city: 'Delhi', country: 'India', currency: 'INR', search: 'delhi india' },
    { city: 'Bali', country: 'Indonesia', currency: 'IDR', search: 'bali indonesia' },
    { city: 'Jakarta', country: 'Indonesia', currency: 'IDR', search: 'jakarta indonesia' },

    // Europe
    { city: 'Paris', country: 'France', currency: 'EUR', search: 'paris france' },
    { city: 'Nice', country: 'France', currency: 'EUR', search: 'nice france' },
    { city: 'Lyon', country: 'France', currency: 'EUR', search: 'lyon france' },
    { city: 'London', country: 'United Kingdom', currency: 'GBP', search: 'london uk england' },
    { city: 'Manchester', country: 'United Kingdom', currency: 'GBP', search: 'manchester uk england' },
    { city: 'Edinburgh', country: 'United Kingdom', currency: 'GBP', search: 'edinburgh scotland uk' },
    { city: 'Rome', country: 'Italy', currency: 'EUR', search: 'rome italy' },
    { city: 'Venice', country: 'Italy', currency: 'EUR', search: 'venice italy' },
    { city: 'Milan', country: 'Italy', currency: 'EUR', search: 'milan italy' },
    { city: 'Florence', country: 'Italy', currency: 'EUR', search: 'florence italy' },
    { city: 'Barcelona', country: 'Spain', currency: 'EUR', search: 'barcelona spain' },
    { city: 'Madrid', country: 'Spain', currency: 'EUR', search: 'madrid spain' },
    { city: 'Amsterdam', country: 'Netherlands', currency: 'EUR', search: 'amsterdam netherlands' },
    { city: 'Berlin', country: 'Germany', currency: 'EUR', search: 'berlin germany' },
    { city: 'Munich', country: 'Germany', currency: 'EUR', search: 'munich germany' },
    { city: 'Vienna', country: 'Austria', currency: 'EUR', search: 'vienna austria' },
    { city: 'Prague', country: 'Czech Republic', currency: 'CZK', search: 'prague czech' },
    { city: 'Istanbul', country: 'Turkey', currency: 'TRY', search: 'istanbul turkey' },
    { city: 'Lisbon', country: 'Portugal', currency: 'EUR', search: 'lisbon portugal' },
    { city: 'Athens', country: 'Greece', currency: 'EUR', search: 'athens greece' },
    { city: 'Zurich', country: 'Switzerland', currency: 'CHF', search: 'zurich switzerland' },

    // Americas
    { city: 'New York', country: 'USA', currency: 'USD', search: 'new york nyc usa' },
    { city: 'Los Angeles', country: 'USA', currency: 'USD', search: 'los angeles la usa' },
    { city: 'San Francisco', country: 'USA', currency: 'USD', search: 'san francisco sf usa' },
    { city: 'Chicago', country: 'USA', currency: 'USD', search: 'chicago usa' },
    { city: 'Miami', country: 'USA', currency: 'USD', search: 'miami usa' },
    { city: 'Las Vegas', country: 'USA', currency: 'USD', search: 'las vegas vegas usa' },
    { city: 'Toronto', country: 'Canada', currency: 'CAD', search: 'toronto canada' },
    { city: 'Vancouver', country: 'Canada', currency: 'CAD', search: 'vancouver canada' },
    { city: 'Montreal', country: 'Canada', currency: 'CAD', search: 'montreal canada' },
    { city: 'Mexico City', country: 'Mexico', currency: 'MXN', search: 'mexico city mexico' },
    { city: 'Buenos Aires', country: 'Argentina', currency: 'ARS', search: 'buenos aires argentina' },
    { city: 'Rio de Janeiro', country: 'Brazil', currency: 'BRL', search: 'rio brazil' },

    // Oceania
    { city: 'Sydney', country: 'Australia', currency: 'AUD', search: 'sydney australia' },
    { city: 'Melbourne', country: 'Australia', currency: 'AUD', search: 'melbourne australia' },
    { city: 'Auckland', country: 'New Zealand', currency: 'NZD', search: 'auckland new zealand' },
  ];

  // Get currency symbol from currency code
  const getCurrencySymbol = (code: string): string => {
    const symbols: Record<string, string> = {
      'USD': '$', 'EUR': '€', 'GBP': '£', 'JPY': '¥', 'CNY': '¥',
      'AUD': 'A$', 'CAD': 'C$', 'CHF': 'Fr', 'INR': '₹', 'KRW': '₩',
      'THB': '฿', 'SGD': 'S$', 'HKD': 'HK$', 'AED': 'د.إ', 'IDR': 'Rp',
      'MXN': 'Mex$', 'BRL': 'R$', 'ARS': 'AR$', 'NZD': 'NZ$', 'CZK': 'Kč', 'TRY': '₺'
    };
    return symbols[code] || '$';
  };

  // Smart destination autocomplete with currency detection
  const handleDestinationChange = async (value: string) => {
    setPlanDestination(value);
    if (value.length > 2) {
      const query = value.toLowerCase();
      const matches = cityDatabase
        .filter(item => item.search.includes(query))
        .slice(0, 8)
        .map(item => ({
          label: `${item.city}, ${item.country}`,
          currency: item.currency
        }));

      setDestinationSuggestions(matches.map(m => m.label));

      // Auto-detect currency from first match
      if (matches.length > 0 && matches[0].currency) {
        setPlanCurrency(matches[0].currency);
      }

      // Get coordinates for globe visualization
      if (matches.length > 0) {
        try {
          const coords = await getCoordinates(matches[0].label);
          if (coords) {
            setDestinationCoords([coords.lat, coords.lon]);
          }
        } catch (e) {
          console.error('Failed to get coordinates:', e);
        }
      }
    } else {
      setDestinationSuggestions([]);
      setDestinationCoords(null);
    }
  };

  const handleStartLocationChange = (value: string) => {
    setPlanStartLocation(value);
    if (value.length > 2) {
      const query = value.toLowerCase();
      const matches = cityDatabase
        .filter(item => item.search.includes(query))
        .slice(0, 8)
        .map(item => `${item.city}, ${item.country}`);
      setStartLocationSuggestions(matches);
    } else {
      setStartLocationSuggestions([]);
    }
  };

  const handleManualPlan = () => {
    // Calculate days from date range
    const days = planStartDate && planEndDate
      ? Math.ceil((new Date(planEndDate).getTime() - new Date(planStartDate).getTime()) / (1000 * 60 * 60 * 24)) + 1
      : 3;

    if (!currentTripId) {
      tripCreateNewTrip();
    }

    updateSettings({
      destination: planDestination,
      startDate: planStartDate,
      endDate: planEndDate,
      days: days,
      currencyCode: planCurrency,
      currencySymbol: getCurrencySymbol(planCurrency),
      isSetup: true
    });
    setShowPlanTripModal(false);
  };

  const handleAiPlan = async () => {
    if (!planDestination || !planStartDate || !planEndDate) {
      alert('Please fill in destination and dates');
      return;
    }

    const days = Math.ceil((new Date(planEndDate).getTime() - new Date(planStartDate).getTime()) / (1000 * 60 * 60 * 24)) + 1;

    startGenerating();
    setAiProgress({ current: 0, total: days });
    try {
      console.log('🚀 Starting progressive AI generation for:', planDestination, days, 'days');
      console.log(`📊 Timestamp: ${new Date().toISOString()}`);
      const requestStart = Date.now();
      const apiBaseUrl = await resolveApiBaseUrl();

      if (!currentTripId) {
        tripCreateNewTrip();
      }

      // Update settings immediately
      updateSettings({
        destination: planDestination,
        startDate: planStartDate,
        endDate: planEndDate,
        days: days,
        currencyCode: planCurrency,
        currencySymbol: getCurrencySymbol(planCurrency),
        isSetup: true
      });
      setCurrentDayIndex(0);

      // Use progressive day-by-day generation with SSE
      const response = await fetch(apiUrl(apiBaseUrl, '/api/trip/plan-progressive'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination: planDestination,
          days: days,
          interests: []
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('❌ API Error Response:', errorText);
        throw new Error(`API returned ${response.status}: ${errorText}`);
      }

      console.log('📡 SSE connection established, receiving data...');

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('No response body reader available');
      }

      const allItems: any[] = [];
      let buffer = '';
      let completedDays = 0;

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          console.log('✅ SSE stream completed');
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              console.log(`🔍 Parsed SSE data:`, data);

              if (data.error) {
                console.error(`❌ Server error (Day ${data.day}):`, data.error);
                if (data.fatal) throw new Error(data.error);
                continue;
              }

              if (data.complete) {
                console.log(`🎉 Generation complete! Total: ${data.totalItems} items across ${data.totalDays} days`);
                setAiProgress({ current: days, total: days });
                break;
              }

              if (data.items && Array.isArray(data.items)) {
                completedDays = data.day;
                setAiProgress({ current: completedDays, total: days });
                console.log(`📥 [Day ${data.day}/${data.totalDays}] Received ${data.items.length} items`);

                // Process and add items for this day
                const processedItems = await Promise.all(
                  data.items.map(async (item: any, index: number) => {
                    const coords = await getCoordinates(item.location).catch(err => {
                      console.warn(`⚠️ Failed to geocode "${item.location}":`, err.message);
                      return { lat: 0, lon: 0 };
                    });

                    return {
                      id: Date.now() + allItems.length + index,
                      dayIndex: item.dayIndex,
                      time: item.time,
                      location: item.location,
                      note: item.note,
                      type: 'activity' as const,
                      lat: coords.lat,
                      lon: coords.lon,
                    };
                  })
                );

                allItems.push(...processedItems);

                // Update UI with current items
                setItinerary([...allItems]);
                console.log(`🔄 UI updated with ${allItems.length} total items (${completedDays}/${days} days complete)`);
              }
            } catch (parseError) {
              console.error('⚠️ Failed to parse SSE data:', parseError);
            }
          }
        }
      }

      // Final save
      if (allItems.length > 0) {
        console.log(`💾 Saving ${allItems.length} items to database`);
        await saveData(undefined, allItems, undefined);

        setShowPlanTripModal(false);
        setActiveTab('itinerary');

        const totalDuration = ((Date.now() - requestStart) / 1000).toFixed(1);
        console.log(`⏱️ Total generation time: ${totalDuration}s`);

        // Show toast notification instead of alert
        setToastMessage('🌍 Travel with Flow. Enjoy!');
        setShowToast(true);
        setTimeout(() => setShowToast(false), 4000);
      } else {
        throw new Error('AI returned no itinerary items');
      }
    } catch (error: any) {
      console.error('❌ AI generation error:', error);
      console.error('Error stack:', error.stack);
      const errorMsg = error?.name === 'AbortError'
        ? 'Request timed out'
        : (error.message || 'Unknown error');
      alert(`Failed to generate AI itinerary: ${errorMsg}\\n\\nPlease try again or use manual planning.`);
    } finally {
      setAiProgress({ current: 0, total: 0 });
      stopGenerating();
    }
  };

  /* Apple login disabled until Apple Developer account is configured
  const handleLoginApple = async () => {
    try {
      setAuthError(null);
      await loginApple();
    } catch (e: any) {
      setAuthError(hintFromAuthError(e?.message || 'Apple login failed'));
    }
  };
  */

  return (
    <div className="h-screen overflow-hidden text-stone-800">
      <div className="ambient-bg"></div>
      <div className="ambient-orb bg-orange-200 w-96 h-96 top-[-10%] left-[-10%] mix-blend-multiply"></div>
      <div className="ambient-orb bg-yellow-200 w-80 h-80 bottom-[-10%] right-[-10%] mix-blend-multiply"></div>

      <div className="h-full flex flex-col relative z-10">
        {/* Loading */}
        {viewState === 'loading' && (
          <div className="fixed inset-0 z-[300] flex flex-col items-center justify-center p-6 text-center bg-[#FFFDE7]/80 backdrop-blur-md">
            <div className="w-16 h-16 border-4 border-stone-200 border-t-orange-500 rounded-full spin mb-4"></div>
            <p className="text-stone-500 font-bold animate-pulse">Syncing your journey...</p>
          </div>
        )}

        {aiGenerating && (
          <div className="fixed inset-0 z-[260] flex flex-col items-center justify-center p-6 text-center bg-stone-900/30 backdrop-blur-md">
            <div className="w-14 h-14 border-4 border-white/40 border-t-white rounded-full animate-spin mb-4"></div>
            <p className="text-white font-bold mb-2">Generating your AI itinerary...</p>
            {aiProgress.total > 0 && (
              <div className="mt-2">
                <div className="text-white/80 text-sm mb-2">
                  Day {aiProgress.current} of {aiProgress.total}
                </div>
                <div className="w-64 h-2 bg-white/20 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-500"
                    style={{ width: `${(aiProgress.current / aiProgress.total) * 100}%` }}
                  ></div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Toast Notification */}
        {showToast && (
          <div className="fixed top-20 left-1/2 transform -translate-x-1/2 z-[400] animate-fade-in-down">
            <div className="bg-gradient-to-r from-orange-500 to-yellow-500 text-white px-8 py-4 rounded-full shadow-2xl flex items-center space-x-3">
              <span className="text-2xl">🌍</span>
              <span className="font-bold text-lg">{toastMessage}</span>
            </div>
          </div>
        )}

        {/* Login */}
        {viewState === 'login' && (
          <LoginView
            loginGoogle={handleLoginGoogle}
            handleLoginAnonymously={handleLoginAnonymously}
            error={authError}
          />
        )}

        {/* Dashboard */}
        {viewState === 'app' && (
          <div className="h-full flex">
            {/* Left Sidebar - Desktop only */}
            <Sidebar
              tabs={tabs}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              destination={settings.destination}
              onShowHistory={() => setShowHistoryModal(true)}
            />

            {/* Main Content Area */}
            <div className="flex-1 flex flex-col h-full overflow-hidden">
              <Header
                user={user}
                syncStatus={syncStatus}
                settings={settings}
                itinerary={itinerary}
                expenses={expenses}
                balances={balances}
                onShowTranslator={() => setShowTranslator(true)}
                onShowSettings={() => setShowSettings(true)}
                onShowHistory={() => setShowHistoryModal(true)}
                onExportPDF={handleExportPDF}
                onShowPlanTrip={() => setShowPlanTripModal(true)}
              />

              <main className="flex-1 overflow-y-auto hide-scrollbar pb-safe-nav md:pb-6 px-6 relative z-10 custom-scroll">
                {/* Itinerary */}
                {activeTab === 'itinerary' && (
                  <ItineraryView
                    currentDayIndex={currentDayIndex}
                    setCurrentDayIndex={setCurrentDayIndex}
                    settingsDays={settings.days}
                    filteredItinerary={filteredItinerary}
                    addDay={addDay}
                    deleteDay={deleteDay}
                    editItem={editItem}
                    openGlobeModal={openGlobeModal}
                    handleDeleteItineraryItem={handleDeleteItineraryItem}
                    addTransport={addTransport}
                    settings={settings}
                  />
                )}

                {activeTab === 'wallet' && (
                  <WalletView
                    expenses={expenses}
                    balances={balances}
                    settings={settings}
                    realTimeRate={realTimeRate}
                    handleDeleteExpense={handleDeleteExpense}
                    addExpense={addExpense}
                  />
                )}

                {/* Map */}
                {activeTab === 'map' && (
                  <MapPanel mapReady={mapReady} currentDayIndex={currentDayIndex} locateUser={locateUser} isTrackingLocation={isTrackingLocation} />
                )}
              </main>

              <FAB openAddModal={openAddModal} activeTab={activeTab} />

              {/* Bottom NavBar - Mobile only */}
              <div className="md:hidden">
                <NavBar tabs={tabs} activeTab={activeTab} setActiveTab={setActiveTab} />
              </div>
            </div>
          </div>
        )}

        {/* Modals */}

        {/* Globe Modal */}
        {showGlobeModal && (
          <div className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center bg-stone-900/40 backdrop-blur-xl">
            <div className="glass-modal w-full sm:w-[500px] sm:rounded-[40px] rounded-t-[40px] p-6 shadow-2xl pb-safe-nav border-t border-white/50 max-h-[90vh] flex flex-col overflow-y-auto custom-scroll">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-2xl font-bold text-stone-800 flex items-center gap-2">
                  <i className="ph ph-globe-hemisphere-west text-orange-500"></i> Location View
                </h3>
                <button
                  onClick={() => setShowGlobeModal(false)}
                  className="bg-stone-100 p-2 rounded-full text-stone-500 hover:text-stone-800 transition-colors"
                >
                  <i className="ph ph-x text-lg"></i>
                </button>
              </div>

              <div id="modal-map-container" className="w-full bg-stone-100 rounded-3xl shadow-inner mb-4 relative h-[300px]">
                <div id="modal-map" className="absolute inset-0 w-full h-full rounded-3xl"></div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xl font-bold text-stone-800">{activeItemForGlobe?.location}</h4>
                {activeItemForGlobe?.note && (
                  <p className="text-stone-500 text-sm font-medium">{activeItemForGlobe.note}</p>
                )}
                <div className="pt-2">
                  <button
                    onClick={() => openGoogleMaps(activeItemForGlobe?.location)}
                    className="w-full bg-blue-50 text-blue-600 font-bold py-3 rounded-xl hover:bg-blue-100 transition-colors flex items-center justify-center gap-2"
                  >
                    <i className="ph ph-google-logo"></i> Open in Google Maps
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* History Modal */}
        {showHistoryModal && (
          <div className="fixed inset-0 z-[150] flex items-end justify-center sm:items-center bg-stone-900/30 backdrop-blur-xl">
            <div className="glass-modal w-full sm:w-[450px] sm:rounded-[40px] rounded-t-[40px] p-8 shadow-2xl pb-safe-nav border-t border-white/50 h-[80vh] flex flex-col overflow-y-auto custom-scroll">
              <div className="flex justify-between items-center mb-6 shrink-0">
                <h3 className="text-3xl font-bold text-stone-800 flex items-center gap-2">My Trips</h3>
                <button
                  onClick={() => setShowHistoryModal(false)}
                  className="bg-stone-100 p-2 rounded-full text-stone-500 hover:text-stone-800 transition-colors"
                >
                  <i className="ph ph-x text-lg"></i>
                </button>
              </div>

              <div className="space-y-4 overflow-y-auto flex-1 hide-scrollbar">
                <div
                  onClick={createNewTrip}
                  className="p-6 rounded-[28px] border-2 border-dashed border-stone-300 text-stone-400 hover:border-orange-400 hover:text-orange-500 hover:bg-orange-50/50 cursor-pointer transition-all flex items-center justify-center gap-2 group"
                >
                  <i className="ph ph-plus-circle text-2xl group-hover:scale-110 transition-transform"></i>
                  <span className="font-bold">Plan New Trip</span>
                </div>

                {Object.keys(allTrips).length === 0 ? (
                  <div className="text-center py-12 text-stone-400">
                    <i className="ph ph-airplane-tilt text-6xl mb-4 block opacity-30"></i>
                    <p className="font-medium">No saved trips yet</p>
                    <p className="text-sm mt-2">Click above to create your first trip!</p>
                  </div>
                ) : (
                  Object.entries(allTrips).map(([id, trip]) => (
                  <div
                    key={id}
                    onClick={() => handleSwitchTrip(id)}
                    className={`group relative overflow-hidden p-6 rounded-[28px] border transition-all cursor-pointer hover:scale-[1.02] ${
                      currentTripId === id
                        ? 'bg-stone-800 text-white border-stone-800 shadow-xl'
                        : 'bg-white/60 border-white/60 hover:bg-white text-stone-800'
                    }`}
                  >
                    <div className="flex justify-between items-start mb-2">
                      <div className="text-2xl font-bold truncate max-w-[200px] leading-tight">
                        {trip.settings.destination.split(',')[0]}
                      </div>
                      {currentTripId === id && (
                        <div className="text-[10px] font-bold bg-white/20 px-2 py-1 rounded-full uppercase tracking-widest text-white/80">
                          Active
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-sm font-medium opacity-70 mb-4">
                      <i className="ph ph-calendar"></i> {formatDate(trip.settings.startDate)}
                    </div>

                    <div className={`flex justify-between items-center border-t pt-3 ${
                      currentTripId === id ? 'border-white/20' : 'border-stone-200'
                    }`}>
                      <span className="text-xs font-bold uppercase tracking-wider opacity-60">
                        {trip.settings.days} Days
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteTrip(id);
                        }}
                        className={`p-2 rounded-full transition-colors z-10 hover:bg-rose-500 hover:text-white ${
                          currentTripId === id ? 'text-white/40 hover:bg-white/20' : 'text-stone-300 hover:bg-rose-50'
                        }`}
                      >
                        <i className="ph ph-trash text-lg"></i>
                      </button>
                    </div>
                  </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Translator Modal */}
        {showTranslator && (
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center bg-stone-900/30 backdrop-blur-xl">
            <div className="bg-white/95 backdrop-blur-xl w-full sm:w-[450px] sm:rounded-[40px] rounded-t-[40px] p-8 shadow-2xl pb-safe-nav border-t border-white/50 h-[70vh] flex flex-col overflow-y-auto custom-scroll">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-2xl font-bold text-stone-800 flex items-center gap-2">
                  <i className="ph ph-translate text-orange-500"></i> Translator
                </h3>
                <button
                  onClick={() => setShowTranslator(false)}
                  className="bg-stone-100 p-2 rounded-full text-stone-500 hover:text-stone-800 transition-colors"
                >
                  <i className="ph ph-x text-lg"></i>
                </button>
              </div>

              <div className="space-y-4 flex-1 overflow-y-auto">
                {/* Translator Shortcut Buttons */}
                <div className="flex gap-2 mb-2">
                  <a
                    href={`https://translate.google.com/?sl=${settings.departureLangCode || 'en'}&tl=${settings.targetLang || 'ja'}&op=translate`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 bg-stone-800 text-amber-50 py-3 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-stone-700 active:scale-95 transition-all shadow-md"
                  >
                    <i className="ph"></i>
                    {settings.departureLangName || 'English'} → {settings.langName || 'Local'}
                  </a>
                  <a
                    href={`https://translate.google.com/?sl=${settings.targetLang || 'ja'}&tl=${settings.departureLangCode || 'en'}&op=translate`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 bg-orange-100 text-orange-700 py-3 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 hover:bg-orange-200 active:scale-95 transition-all shadow-sm border border-orange-200"
                  >
                    <i className="ph"></i>
                    {settings.langName || 'Local'} → {settings.departureLangName || 'English'}
                  </a>
                </div>

                <textarea
                  value={transInput}
                  onChange={(e) => setTransInput(e.target.value)}
                  placeholder="Enter text to translate..."
                  className="w-full h-32 bg-stone-50/50 p-5 rounded-[24px] outline-none text-lg resize-none placeholder-stone-400 focus:bg-white focus:ring-0 shadow-inner transition-colors duration-300"
                ></textarea>

                <div className="flex justify-between items-center px-2">
                  <span className="text-xs font-bold text-stone-400">English ➔ {settings.langName}</span>
                  <button
                    onClick={handleTranslateText}
                    disabled={transLoading}
                    className="bg-stone-800 text-white px-6 py-3 rounded-xl font-bold shadow-lg active:scale-95 transition-transform flex items-center gap-2"
                  >
                    {transLoading ? (
                      <i className="ph ph-spinner animate-spin"></i>
                    ) : (
                      'Translate'
                    )}
                  </button>
                </div>

                {transResult && (
                  <div className="bg-orange-50 p-6 rounded-[24px] mt-4 border border-orange-100 shadow-inner">
                    <div className="text-xs font-bold text-orange-300 uppercase mb-2">Translation (Google)</div>
                    <div className="text-xl font-bold text-stone-800">{transResult}</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Itinerary Modal */}
        {showItineraryModal && (
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center bg-stone-900/30 backdrop-blur-xl">
            <div className="bg-white/95 backdrop-blur-xl w-full sm:w-[450px] sm:rounded-[40px] rounded-t-[40px] p-8 shadow-2xl pb-safe-nav border-t border-white/50 overflow-y-auto custom-scroll max-h-[90vh]">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-3xl font-bold text-stone-800">{isEditing ? 'Edit' : 'New'} Event</h3>
                <button
                  onClick={() => setShowItineraryModal(false)}
                  className="bg-stone-100 p-2 rounded-full text-stone-500 hover:text-stone-800 transition-colors"
                >
                  <i className="ph ph-x text-lg"></i>
                </button>
              </div>
              <div className="space-y-5">
                {/* Activity type only - Transport is handled in the dedicated Transport section */}
                <div className="bg-stone-50 px-4 py-3 rounded-2xl border border-stone-100">
                  <div className="flex items-center gap-2 text-stone-600">
                    <i className="ph ph-map-pin text-lg"></i>
                    <span className="font-bold text-sm">Activity</span>
                  </div>
                </div>

                {/* Time */}
                <div className="bg-stone-50 p-5 rounded-[24px] border border-stone-100">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">Time</label>
                  <input
                    value={formItinerary.time}
                    onChange={(e) => setFormItinerary(prev => ({ ...prev, time: e.target.value }))}
                    type="time"
                    className="w-full bg-transparent text-3xl font-bold font-num text-stone-800 outline-none"
                  />
                </div>

                {/* Location */}
                <div className="bg-stone-50 p-5 rounded-[24px] border border-stone-100">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">Location</label>
                  <input
                    value={formItinerary.location}
                    onChange={(e) => setFormItinerary(prev => ({ ...prev, location: e.target.value }))}
                    type="text"
                    placeholder="Place name"
                    className="w-full bg-transparent text-xl font-bold text-stone-800 outline-none placeholder-stone-300"
                  />
                </div>

                {/* Notes */}
                <div className="bg-stone-50 p-5 rounded-[24px] border border-stone-100">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">Notes</label>
                  <textarea
                    value={formItinerary.note}
                    onChange={(e) => setFormItinerary(prev => ({ ...prev, note: e.target.value }))}
                    rows={2}
                    placeholder="Details..."
                    className="w-full bg-transparent text-lg font-medium text-stone-600 outline-none resize-none placeholder-stone-300"
                  ></textarea>
                </div>

                <button
                  onClick={saveItinerary}
                  className="w-full bg-stone-800 text-white font-bold py-5 rounded-[24px] shadow-xl hover:bg-stone-700 active:scale-[0.98] transition-all text-lg"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Transport Modal - Dedicated modal for transport items */}
        {showTransportModal && (
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center bg-stone-900/30 backdrop-blur-xl">
            <div className="bg-white/95 backdrop-blur-xl w-full sm:w-[450px] sm:rounded-[40px] rounded-t-[40px] p-8 shadow-2xl pb-safe-nav border-t border-white/50 overflow-y-auto custom-scroll max-h-[90vh]">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-3xl font-bold text-stone-800 flex items-center gap-2">
                  <i className="ph ph-airplane-tilt text-orange-500"></i>
                  {isEditing ? 'Edit' : 'Add'} Transport
                </h3>
                <button
                  onClick={() => setShowTransportModal(false)}
                  className="bg-stone-100 p-2 rounded-full text-stone-500 hover:text-stone-800 transition-colors"
                >
                  <i className="ph ph-x text-lg"></i>
                </button>
              </div>
              <div className="space-y-5">
                {/* Transport Mode Selection */}
                <div className="flex gap-2">
                  {[
                    { mode: 'flight', icon: 'ph-airplane-tilt', label: 'Flight' },
                    { mode: 'train', icon: 'ph-train', label: 'Train' },
                    { mode: 'taxi', icon: 'ph-taxi', label: 'Taxi' },
                  ].map(({ mode, icon, label }) => (
                    <button
                      key={mode}
                      onClick={() => setFormItinerary(prev => ({ ...prev, transportMode: mode as 'flight' | 'train' | 'taxi' }))}
                      className={`flex-1 py-3 rounded-xl text-sm font-bold flex flex-col items-center gap-1 transition-all ${
                        formItinerary.transportMode === mode
                          ? 'bg-orange-100 text-orange-600 border-2 border-orange-300'
                          : 'bg-stone-50 text-stone-400 border border-stone-200'
                      }`}
                    >
                      <i className={`ph ${icon} text-xl`}></i>
                      {label}
                    </button>
                  ))}
                </div>

                {/* Flight/Train Number */}
                <div className="bg-stone-50 p-4 rounded-[24px] border border-stone-100">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">
                    {formItinerary.transportMode === 'flight' ? 'Flight Number' : formItinerary.transportMode === 'train' ? 'Train Number' : 'Vehicle Info'}
                  </label>
                  <input
                    value={formItinerary.transportNumber}
                    onChange={(e) => setFormItinerary(prev => ({ ...prev, transportNumber: e.target.value.toUpperCase() }))}
                    type="text"
                    placeholder={formItinerary.transportMode === 'flight' ? 'e.g. CX123, UO866' : 'e.g. G1234'}
                    className="w-full bg-white/60 border border-white/80 rounded-xl px-4 py-3 text-lg font-bold text-stone-800 outline-none focus:ring-2 focus:ring-orange-300/50"
                  />
                  {/* Show airline name if recognized */}
                  {airlineInfo && formItinerary.transportMode === 'flight' && (
                    <div className="mt-2 flex items-center gap-2 text-sm text-orange-600">
                      <i className="ph ph-airplane-tilt"></i>
                      <span className="font-bold">{airlineInfo.name}</span>
                      <span className="text-stone-400">({airlineInfo.hub})</span>
                    </div>
                  )}
                </div>

                {/* Origin */}
                <div className="bg-stone-50 p-4 rounded-[24px] border border-stone-100">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">From (Origin)</label>
                  <input
                    value={formItinerary.origin}
                    onChange={(e) => setFormItinerary(prev => ({ ...prev, origin: e.target.value }))}
                    type="text"
                    placeholder="e.g. Hong Kong, HKG"
                    className="w-full bg-transparent text-lg font-bold text-stone-800 outline-none placeholder-stone-300"
                  />
                </div>

                {/* Destination */}
                <div className="bg-stone-50 p-4 rounded-[24px] border border-stone-100">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">To (Destination)</label>
                  <input
                    value={formItinerary.location}
                    onChange={(e) => setFormItinerary(prev => ({ ...prev, location: e.target.value }))}
                    type="text"
                    placeholder="Arrival location"
                    className="w-full bg-transparent text-lg font-bold text-stone-800 outline-none placeholder-stone-300"
                  />
                </div>

                {/* Times */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-stone-50 p-4 rounded-[24px] border border-stone-100">
                    <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">Depart</label>
                    <input
                      value={formItinerary.time}
                      onChange={(e) => setFormItinerary(prev => ({ ...prev, time: e.target.value }))}
                      type="time"
                      className="w-full bg-transparent text-2xl font-bold font-num text-stone-800 outline-none"
                    />
                  </div>
                  <div className="bg-stone-50 p-4 rounded-[24px] border border-stone-100">
                    <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">Arrive</label>
                    <input
                      value={formItinerary.endTime}
                      onChange={(e) => setFormItinerary(prev => ({ ...prev, endTime: e.target.value }))}
                      type="time"
                      className="w-full bg-transparent text-2xl font-bold font-num text-stone-800 outline-none"
                    />
                  </div>
                </div>

                {/* Notes */}
                <div className="bg-stone-50 p-4 rounded-[24px] border border-stone-100">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">Notes</label>
                  <textarea
                    value={formItinerary.note}
                    onChange={(e) => setFormItinerary(prev => ({ ...prev, note: e.target.value }))}
                    rows={2}
                    placeholder="Terminal, gate, booking reference..."
                    className="w-full bg-transparent text-lg font-medium text-stone-600 outline-none resize-none placeholder-stone-300"
                  ></textarea>
                </div>

                <button
                  onClick={() => {
                    saveItinerary();
                    setShowTransportModal(false);
                  }}
                  className="w-full bg-orange-500 text-white font-bold py-5 rounded-[24px] shadow-xl hover:bg-orange-600 active:scale-[0.98] transition-all text-lg"
                >
                  Save Transport
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Plan Trip Modal */}
        {showPlanTripModal && (
          <div className="fixed inset-0 z-[250] flex items-center justify-center bg-stone-900/60 backdrop-blur-xl p-4">
            <div className="w-full max-w-6xl h-[90vh] bg-white/95 backdrop-blur-xl rounded-[40px] shadow-2xl border border-white/50 flex overflow-hidden">
              {/* Left Side - Form */}
              <div className="flex-1 p-8 overflow-y-auto custom-scroll">
                <div className="mb-8">
                  <h2 className="text-4xl font-bold text-stone-800 mb-2 flex items-center gap-3">
                    <i className="ph-fill ph-airplane-takeoff text-orange-500"></i>
                    Plan Your Trip
                  </h2>
                  <p className="text-stone-600 font-medium">Set up your journey with smart recommendations</p>
                </div>

                {/* Destination */}
                <div className="mb-6">
                  <label className="block text-sm font-bold text-stone-700 mb-2 flex items-center gap-2">
                    <i className="ph-fill ph-map-pin text-orange-500"></i>
                    Destination
                  </label>
                  <Autocomplete
                    freeSolo
                    value={planDestination}
                    onChange={(_event, newValue) => {
                      if (newValue) {
                        setPlanDestination(newValue);
                        setDestinationSuggestions([]);

                        // Auto-set currency based on destination
                        const cityData = cityDatabase.find(c =>
                          `${c.city}, ${c.country}` === newValue
                        );
                        if (cityData) {
                          setPlanCurrency(cityData.currency);
                        }

                        getCoordinates(newValue).then(coords => {
                          if (coords) setDestinationCoords([coords.lat, coords.lon]);
                        });
                      }
                    }}
                    onInputChange={(_event, newInputValue) => {
                      handleDestinationChange(newInputValue);
                    }}
                    options={destinationSuggestions}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        placeholder="Where do you want to go?"
                        sx={{
                          '& .MuiOutlinedInput-root': {
                            backgroundColor: 'rgba(255, 255, 255, 0.5)',
                            borderRadius: '16px',
                            fontSize: '18px',
                            fontWeight: 500,
                            '& fieldset': {
                              borderWidth: '2px',
                              borderColor: '#e7e5e4',
                            },
                            '&:hover fieldset': {
                              borderColor: '#f97316',
                            },
                            '&.Mui-focused fieldset': {
                              borderColor: '#f97316',
                            },
                          },
                        }}
                      />
                    )}
                    sx={{
                      '& .MuiAutocomplete-listbox': {
                        backgroundColor: 'white',
                        borderRadius: '16px',
                        '& .MuiAutocomplete-option': {
                          fontSize: '16px',
                          fontWeight: 500,
                          padding: '12px 16px',
                          '&:hover': {
                            backgroundColor: '#ffedd5',
                          },
                        },
                      },
                    }}
                  />
                </div>

                {/* Start Location */}
                <div className="mb-6">
                  <label className="block text-sm font-bold text-stone-700 mb-2 flex items-center gap-2">
                    <i className="ph-fill ph-house text-orange-500"></i>
                    Starting From
                  </label>
                  <Autocomplete
                    freeSolo
                    value={planStartLocation}
                    onChange={(_event, newValue) => {
                      if (newValue) {
                        setPlanStartLocation(newValue);
                        setStartLocationSuggestions([]);
                      }
                    }}
                    onInputChange={(_event, newInputValue) => {
                      handleStartLocationChange(newInputValue);
                    }}
                    options={startLocationSuggestions}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        placeholder="Your departure city"
                        sx={{
                          '& .MuiOutlinedInput-root': {
                            backgroundColor: 'rgba(255, 255, 255, 0.5)',
                            borderRadius: '16px',
                            fontSize: '18px',
                            fontWeight: 500,
                            '& fieldset': {
                              borderWidth: '2px',
                              borderColor: '#e7e5e4',
                            },
                            '&:hover fieldset': {
                              borderColor: '#f97316',
                            },
                            '&.Mui-focused fieldset': {
                              borderColor: '#f97316',
                            },
                          },
                        }}
                      />
                    )}
                    sx={{
                      '& .MuiAutocomplete-listbox': {
                        backgroundColor: 'white',
                        borderRadius: '16px',
                        '& .MuiAutocomplete-option': {
                          fontSize: '16px',
                          fontWeight: 500,
                          padding: '12px 16px',
                          '&:hover': {
                            backgroundColor: '#ffedd5',
                          },
                        },
                      },
                    }}
                  />
                </div>

                {/* Date Range */}
                <div className="mb-6 grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-stone-700 mb-2 flex items-center gap-2">
                      <i className="ph-fill ph-calendar text-orange-500"></i>
                      Start Date
                    </label>
                    <input
                      type="date"
                      value={planStartDate}
                      onChange={(e) => setPlanStartDate(e.target.value)}
                      className="w-full bg-white/50 border-2 border-stone-200 rounded-2xl px-4 py-3 text-lg font-medium focus:border-orange-500 focus:outline-none transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-stone-700 mb-2 flex items-center gap-2">
                      <i className="ph-fill ph-calendar-check text-orange-500"></i>
                      End Date
                    </label>
                    <input
                      type="date"
                      value={planEndDate}
                      onChange={(e) => setPlanEndDate(e.target.value)}
                      min={planStartDate}
                      className="w-full bg-white/50 border-2 border-stone-200 rounded-2xl px-4 py-3 text-lg font-medium focus:border-orange-500 focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                {/* Duration Display */}
                {planStartDate && planEndDate && (
                  <div className="mb-6 bg-orange-50 border-2 border-orange-200 rounded-2xl px-4 py-3 flex items-center gap-3">
                    <i className="ph-fill ph-clock text-orange-600 text-2xl"></i>
                    <div>
                      <p className="text-sm font-bold text-orange-700">Trip Duration</p>
                      <p className="text-lg font-bold text-orange-600">
                        {Math.ceil((new Date(planEndDate).getTime() - new Date(planStartDate).getTime()) / (1000 * 60 * 60 * 24)) + 1} days
                      </p>
                    </div>
                  </div>
                )}

                {/* Currency */}
                <div className="mb-8">
                  <label className="block text-sm font-bold text-stone-700 mb-2 flex items-center gap-2">
                    <i className="ph-fill ph-currency-circle-dollar text-orange-500"></i>
                    Currency
                  </label>
                  <select
                    value={planCurrency}
                    onChange={(e) => setPlanCurrency(e.target.value)}
                    className="w-full bg-white/50 border-2 border-stone-200 rounded-2xl px-4 py-3 text-lg font-medium focus:border-orange-500 focus:outline-none transition-colors"
                  >
                    <option value="USD">USD - US Dollar ($)</option>
                    <option value="EUR">EUR - Euro (€)</option>
                    <option value="GBP">GBP - British Pound (£)</option>
                    <option value="JPY">JPY - Japanese Yen (¥)</option>
                    <option value="AUD">AUD - Australian Dollar (A$)</option>
                    <option value="CAD">CAD - Canadian Dollar (C$)</option>
                    <option value="CNY">CNY - Chinese Yuan (¥)</option>
                    <option value="INR">INR - Indian Rupee (₹)</option>
                    <option value="KRW">KRW - South Korean Won (₩)</option>
                    <option value="THB">THB - Thai Baht (฿)</option>
                    <option value="SGD">SGD - Singapore Dollar (S$)</option>
                    <option value="HKD">HKD - Hong Kong Dollar (HK$)</option>
                    <option value="AED">AED - UAE Dirham (د.إ)</option>
                    <option value="CHF">CHF - Swiss Franc (Fr)</option>
                    <option value="MXN">MXN - Mexican Peso (Mex$)</option>
                    <option value="BRL">BRL - Brazilian Real (R$)</option>
                    <option value="NZD">NZD - New Zealand Dollar (NZ$)</option>
                  </select>
                </div>

                {/* Action Buttons */}
                <div className="space-y-3">
                  <button
                    onClick={handleAiPlan}
                    disabled={!planDestination || !planStartDate || !planEndDate || aiGenerating}
                    className="w-full bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 disabled:from-stone-300 disabled:to-stone-400 text-white font-bold py-4 rounded-2xl shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-3 text-lg disabled:cursor-not-allowed"
                  >
                    {aiGenerating ? (
                      <>
                        <div className="w-5 h-5 border-3 border-white/30 border-t-white rounded-full animate-spin"></div>
                        Generating AI Itinerary...
                      </>
                    ) : (
                      <>
                        <i className="ph-fill ph-sparkle text-2xl"></i>
                        Generate with AI
                      </>
                    )}
                  </button>

                  <button
                    onClick={handleManualPlan}
                    disabled={!planDestination || !planStartDate || !planEndDate}
                    className="w-full bg-white hover:bg-stone-50 border-2 border-stone-300 disabled:border-stone-200 text-stone-700 disabled:text-stone-400 font-bold py-4 rounded-2xl transition-all flex items-center justify-center gap-3 text-lg disabled:cursor-not-allowed"
                  >
                    <i className="ph-fill ph-pencil-simple text-2xl"></i>
                    Plan Manually
                  </button>

                  {settings.isSetup && (
                    <button
                      onClick={() => setShowPlanTripModal(false)}
                      className="w-full bg-stone-100 hover:bg-stone-200 text-stone-600 font-bold py-3 rounded-2xl transition-colors"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Right Side - 3D Globe */}
              <div className="w-[45%] bg-gradient-to-br from-stone-50 to-stone-100 p-8 flex flex-col items-center justify-center relative overflow-hidden">
                {/* Faded airplane background pattern */}
                <div className="absolute inset-0 opacity-[0.03]" style={{
                  backgroundImage: 'url("data:image/svg+xml,%3Csvg width="100" height="100" xmlns="http://www.w3.org/2000/svg"%3E%3Cpath d="M50 20 L60 45 L85 50 L60 55 L50 80 L40 55 L15 50 L40 45 Z" fill="%23000000"/%3E%3C/svg%3E")',
                  backgroundSize: '120px 120px',
                  backgroundRepeat: 'repeat'
                }}></div>
                {/* Decorative gradient orbs */}
                <div className="absolute top-0 right-0 w-64 h-64 bg-orange-100/30 rounded-full blur-3xl"></div>
                <div className="absolute bottom-0 left-0 w-48 h-48 bg-yellow-100/30 rounded-full blur-3xl"></div>

                <div className="relative z-10 w-full h-full flex flex-col items-center justify-center">
                  <h3 className="text-2xl font-bold text-stone-700 mb-4 text-center">Your Destination</h3>

                  <div className="w-full h-[400px] flex items-center justify-center">
                    {destinationCoords ? (
                      <Globe
                        width={400}
                        height={400}
                        items={[{
                          location: planDestination,
                          lat: destinationCoords[0],
                          lon: destinationCoords[1],
                          time: '',
                          note: '',
                          dayIndex: 0,
                          type: 'activity' as const,
                          id: 0
                        }]}
                        destination={planDestination}
                        isMini={false}
                      />
                    ) : (
                      <div className="text-center text-stone-400">
                        <i className="ph-fill ph-globe-hemisphere-west text-8xl mb-4 opacity-30"></i>
                        <p className="text-lg font-medium text-stone-500">Select a destination to preview</p>
                      </div>
                    )}
                  </div>

                  {planDestination && destinationCoords && (
                    <div className="mt-6 bg-white/80 backdrop-blur-sm rounded-2xl p-4 text-stone-800 text-center shadow-lg border border-stone-200">
                      <p className="text-sm font-medium text-stone-600">Traveling to</p>
                      <p className="text-xl font-bold mt-1 text-stone-800">{planDestination}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* PDF Export Confirmation Modal */}
        {showPDFConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 backdrop-blur-sm">
            <div className="bg-white/95 backdrop-blur-xl w-[90%] max-w-md rounded-[32px] p-8 shadow-2xl border border-white/50 animate-[slideUp_0.2s_ease-out]">
              <div className="flex flex-col items-center text-center">
                {/* Icon */}
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-orange-500 to-orange-600 flex items-center justify-center mb-6 shadow-lg">
                  <i className="ph-fill ph-file-pdf text-white text-4xl"></i>
                </div>

                {/* Title */}
                <h3 className="text-2xl font-bold text-stone-800 mb-3">Export to PDF</h3>

                {/* Description */}
                <p className="text-stone-600 font-medium mb-2">
                  Your trip plan will be saved as a PDF document
                </p>
                <p className="text-sm text-stone-500 mb-8">
                  Includes itinerary, expenses, and settlement details
                </p>

                {/* Buttons */}
                <div className="flex gap-3 w-full">
                  <button
                    onClick={() => setShowPDFConfirm(false)}
                    className="flex-1 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold py-4 rounded-2xl transition-colors active:scale-95"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmExportPDF}
                    className="flex-1 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white font-bold py-4 rounded-2xl shadow-lg hover:shadow-xl transition-all active:scale-95 flex items-center justify-center gap-2"
                  >
                    <i className="ph-fill ph-download-simple text-xl"></i>
                    Download PDF
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Expense Modal */}
        {showExpenseModal && (
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center bg-stone-900/30 backdrop-blur-xl">
            <div className="bg-white/95 backdrop-blur-xl w-full sm:w-[450px] sm:rounded-[40px] rounded-t-[40px] p-8 shadow-2xl pb-safe-nav border-t border-white/50 overflow-y-auto custom-scroll max-h-[90vh]">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-3xl font-bold text-stone-800">Add Expense</h3>
                <button
                  onClick={() => setShowExpenseModal(false)}
                  className="bg-stone-100 p-2 rounded-full text-stone-500 hover:text-stone-800 transition-colors"
                >
                  <i className="ph ph-x text-lg"></i>
                </button>
              </div>
              <div className="space-y-6">
                <div className="bg-stone-50 p-5 rounded-[24px] border border-stone-100 relative overflow-hidden">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">Amount ({settings.currencyCode})</label>
                  <div className="relative z-10">
                    <span className="absolute left-0 top-1/2 transform -translate-y-1/2 text-3xl font-num text-stone-400">{settings.currencySymbol}</span>
                    <input
                      value={formExpense.amount}
                      onChange={(e) => setFormExpense(prev => ({ ...prev, amount: e.target.value }))}
                      type="number"
                      pattern="\d*"
                      placeholder="0"
                      className="w-full bg-transparent pl-8 text-5xl font-bold font-num outline-none text-stone-800 placeholder-stone-200"
                    />
                  </div>
                  {formExpense.amount && (
                    <div className="text-right mt-3 text-xs font-bold text-orange-600 bg-orange-50 inline-block px-3 py-1.5 rounded-lg ml-auto">
                      ≈ HKD <span className="font-num">${Math.round(parseFloat(formExpense.amount.toString()) * realTimeRate).toLocaleString()}</span>
                    </div>
                  )}
                </div>
                <div className="bg-stone-50 p-5 rounded-[24px] border border-stone-100">
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-2">Item</label>
                  <input
                    value={formExpense.title}
                    onChange={(e) => setFormExpense(prev => ({ ...prev, title: e.target.value }))}
                    type="text"
                    placeholder="What for?"
                    className="w-full bg-transparent text-xl font-bold text-stone-800 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-stone-400 uppercase tracking-wider mb-3 ml-1">Paid By</label>
                  <div className="flex gap-2 overflow-x-auto hide-scrollbar p-6 -m-6 pb-4">
                    {settings.users.map((user) => (
                      <button
                        key={user}
                        onClick={() => setFormExpense(prev => ({ ...prev, payer: user }))}
                        className={`px-6 py-4 rounded-[20px] text-sm font-bold transition-all border shrink-0 shadow-sm ${
                          formExpense.payer === user
                            ? 'bg-stone-800 text-white border-stone-800 transform scale-105'
                            : 'bg-white text-stone-500 border-stone-100 hover:border-stone-300'
                        }`}
                      >
                        {user}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={saveExpense}
                  className="w-full bg-stone-800 text-white font-bold py-5 rounded-[24px] shadow-xl hover:bg-stone-700 active:scale-[0.98] transition-all text-lg"
                >
                  Add Expense
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Settings Modal */}
        {showSettings && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 backdrop-blur-sm"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowSettings(false);
            }}
          >
            <div className="bg-white/95 backdrop-blur w-[340px] rounded-[32px] p-8 shadow-2xl ring-1 ring-white/50">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-2xl font-bold text-stone-800">Settings</h3>
                <button onClick={logout} className="text-xs text-rose-500 font-bold px-3 py-1 bg-rose-50 rounded-lg">
                  Log Out
                </button>
              </div>
              <div className="space-y-5">
                <div className="bg-stone-50 p-4 rounded-2xl border border-stone-100">
                  <label className="block text-[10px] text-stone-400 uppercase tracking-wider font-bold mb-1">User</label>
                  <div className="text-sm font-bold text-stone-700 truncate">{user?.email || 'Guest'}</div>
                </div>
                <div>
                  <label className="block text-[10px] text-stone-400 uppercase tracking-wider font-bold mb-2 ml-1">Travelers</label>
                  <input
                    value={tempUsersString}
                    onChange={(e) => setTempUsersString(e.target.value)}
                    type="text"
                    className="w-full bg-stone-50 border border-stone-100 rounded-2xl p-3 outline-none focus:border-stone-800 transition-all text-stone-700 font-medium"
                  />
                </div>
                <div className="pt-2 flex gap-3">
                  <button
                    onClick={() => {
                      setShowSettings(false);
                      handleExportPDF();
                    }}
                    className="flex-1 text-white text-sm bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 py-3 rounded-2xl transition-all font-bold flex items-center justify-center gap-2 shadow-lg"
                  >
                    <i className="ph-fill ph-file-pdf"></i>
                    Export PDF
                  </button>
                  <button
                    onClick={resetData}
                    className="flex-1 text-rose-500 text-sm border border-rose-100 bg-rose-50 py-3 rounded-2xl hover:bg-rose-100 transition-colors font-bold"
                  >
                    Reset Trip
                  </button>
                </div>
                <div className="pt-0 flex gap-3">
                  <button
                    onClick={saveSettings}
                    className="flex-1 bg-stone-800 text-white font-bold py-3 rounded-2xl shadow-lg hover:bg-stone-700 transition-all"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
