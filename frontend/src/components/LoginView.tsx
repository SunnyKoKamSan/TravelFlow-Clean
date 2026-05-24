import {
  LandingAccordionItem,
  type AccordionItemData,
} from '@/components/ui/interactive-image-accordion';

interface LoginViewProps {
  loginGoogle: () => void;
  handleLoginAnonymously: () => void;
  error?: string | null;
}

const travelFeatures: AccordionItemData[] = [
  {
    id: 1,
    title: 'AI Itinerary Generation',
    imageUrl:
      'https://images.unsplash.com/photo-1488646953014-85cb44e25828?q=80&w=2000&auto=format&fit=crop',
  },
  {
    id: 2,
    title: 'Interactive Globe + Maps',
    imageUrl:
      'https://images.unsplash.com/photo-1530789253388-582c481c54b0?q=80&w=2000&auto=format&fit=crop',
  },
  {
    id: 3,
    title: 'Shared Wallet Tracking',
    imageUrl:
      'https://images.unsplash.com/photo-1559526324-593bc073d938?q=80&w=2000&auto=format&fit=crop',
  },
  {
    id: 4,
    title: 'Live Translation Tools',
    imageUrl:
      'https://images.unsplash.com/photo-1514565131-fce0801e5785?q=80&w=2000&auto=format&fit=crop',
  },
  {
    id: 5,
    title: 'Cross-Device Sync',
    imageUrl:
      'https://images.unsplash.com/photo-1522199755839-a2bacb67c546?q=80&w=2000&auto=format&fit=crop',
  },
];

export default function LoginView({ loginGoogle, handleLoginAnonymously, error }: LoginViewProps) {
  return (
    <div className="fixed inset-0 z-[200] overflow-y-auto bg-gradient-to-br from-[#f7efe2] via-[#fff8eb] to-[#f1e6d1] p-4 sm:p-6">
      <div className="mx-auto flex min-h-full w-full max-w-7xl items-center">
        <LandingAccordionItem
          items={travelFeatures}
          title="World: Accessible."
          description="TravelFlow combines smart itinerary generation, collaborative budgeting, and map-first trip control so every day of your trip is already under control."
          ctaText="Continue with Google"
          defaultActiveIndex={2}
          actions={
            <div className="mt-8 w-full max-w-[420px] space-y-3 mx-auto lg:mx-0">
              {error ? (
                <div className="rounded-xl border border-red-200 bg-red-50/95 px-4 py-3 text-sm font-semibold text-red-700 shadow-sm">
                  {error}
                </div>
              ) : null}

              <button
                onClick={loginGoogle}
                className="group flex w-full items-center justify-center gap-3 rounded-xl border border-stone-200 bg-white px-5 py-3.5 text-sm font-bold text-stone-700 shadow-sm transition-all hover:-translate-y-0.5 hover:bg-stone-50 hover:shadow-md active:translate-y-0"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    fill="#EA4335"
                  />
                </svg>
                Continue with Google
              </button>

              <button
                onClick={handleLoginAnonymously}
                className="w-full rounded-xl bg-stone-900 px-5 py-3.5 text-sm font-bold text-amber-50 shadow-sm transition-all hover:-translate-y-0.5 hover:bg-stone-800 hover:shadow-md active:translate-y-0"
              >
                Explore with Guest Mode
              </button>
            </div>
          }
        />
      </div>
    </div>
  );
}
