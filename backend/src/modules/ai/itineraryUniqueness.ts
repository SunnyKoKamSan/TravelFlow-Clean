import { ItineraryItem } from './schemas.js';

const DEFAULT_DAY_TIMES = ['09:00', '11:00', '12:30', '15:00', '18:00', '20:00'];

const GENERIC_PLACE_WORDS = new Set([
  'the',
  'a',
  'an',
  'of',
  'and',
  'at',
  'in',
  'temple',
  'shrine',
  'museum',
  'park',
  'garden',
  'restaurant',
  'cafe',
  'coffee',
  'market',
  'mall',
  'street',
  'avenue',
  'plaza',
  'palace',
  'castle',
  'church',
  'beach',
]);

const STRONG_SINGLE_TOKEN_KEYS = new Set([
  'sensoji',
]);

const FALLBACK_TEMPLATES: Array<{
  label: string;
  category: ItineraryItem['category'];
  note: string;
}> = [
  {
    label: 'Heritage Backstreet Walk',
    category: 'culture',
    note: 'Explore a different historic pocket and keep this day distinct from earlier stops.',
  },
  {
    label: 'Independent Local Lunch',
    category: 'food',
    note: 'Choose a new local dining area that has not appeared elsewhere in the trip.',
  },
  {
    label: 'Neighborhood Market Browse',
    category: 'shopping',
    note: 'Visit a different shopping or market route selected to avoid repeated districts.',
  },
  {
    label: 'Hidden Culture Stop',
    category: 'culture',
    note: 'Use this slot for a lesser-known gallery, workshop, or cultural venue.',
  },
  {
    label: 'Green Space Reset',
    category: 'nature',
    note: 'Add a unique park, waterfront, trail, or garden break not used on another day.',
  },
  {
    label: 'Dinner District Exploration',
    category: 'food',
    note: 'Try a different dinner area so the meal plan stays unique across the whole trip.',
  },
  {
    label: 'Evening Viewpoint Route',
    category: 'experience',
    note: 'End with a new viewpoint or evening walk that does not repeat earlier plans.',
  },
  {
    label: 'Hands-On Local Experience',
    category: 'experience',
    note: 'Book a unique class, tasting, studio visit, or guided local activity.',
  },
];

type Registry = Map<string, string>;

interface UniqueTripOptions {
  destination: string;
  days: number;
  minItemsPerDay?: number;
  maxItemsPerDay?: number;
}

interface UniqueDayOptions {
  destination: string;
  dayIndex: number;
  totalDays: number;
  previousPlaces?: string[];
  minItems?: number;
  maxItems?: number;
}

interface UniqueResult {
  items: ItineraryItem[];
  warnings: string[];
}

export function enforceUniqueTripItems(
  items: ItineraryItem[],
  options: UniqueTripOptions
): UniqueResult {
  const warnings: string[] = [];
  const accepted: ItineraryItem[] = [];
  const previousPlaces: string[] = [];

  for (let dayIndex = 0; dayIndex < options.days; dayIndex++) {
    const dayItems = items
      .filter(item => item.dayIndex === dayIndex)
      .sort((a, b) => a.time.localeCompare(b.time));
    const minItems = options.minItemsPerDay ?? minimumItemsForDay(dayIndex, options.days);
    const dayResult = enforceUniqueDayItems(dayItems, {
      destination: options.destination,
      dayIndex,
      totalDays: options.days,
      previousPlaces,
      minItems,
      maxItems: options.maxItemsPerDay,
    });

    accepted.push(...dayResult.items);
    previousPlaces.push(...dayResult.items.map(item => item.location));
    warnings.push(...dayResult.warnings);
  }

  return {
    items: accepted,
    warnings: Array.from(new Set(warnings)),
  };
}

export function enforceUniqueDayItems(
  items: ItineraryItem[],
  options: UniqueDayOptions
): UniqueResult {
  const registry = createRegistry(options.previousPlaces ?? []);
  const warnings: string[] = [];
  const accepted: ItineraryItem[] = [];
  const usedTimes = new Set<string>();
  const minItems = options.minItems ?? minimumItemsForDay(options.dayIndex, options.totalDays);
  const maxItems = options.maxItems ?? 6;

  for (const item of items.slice(0, maxItems)) {
    const dayItem = {
      ...item,
      dayIndex: options.dayIndex,
      time: uniqueTime(item.time, usedTimes),
    };
    const genericReason = genericLocationReason(dayItem.location);
    if (genericReason) {
      warnings.push(`${dayItem.location} was too generic (${genericReason}) and was replaced.`);
      const replacement = createReplacementItem({
        destination: options.destination,
        dayIndex: options.dayIndex,
        time: dayItem.time,
        category: dayItem.category,
        rejectedLocation: dayItem.location,
        sequence: accepted.length,
        registry,
        usedTimes,
      });
      accepted.push(replacement);
      continue;
    }

    const duplicateOf = duplicateLocation(dayItem.location, registry);

    if (!duplicateOf) {
      addLocation(dayItem.location, registry);
      usedTimes.add(dayItem.time);
      accepted.push(dayItem);
      continue;
    }

    warnings.push(`${dayItem.location} duplicated ${duplicateOf} and was replaced.`);
    const replacement = createReplacementItem({
      destination: options.destination,
      dayIndex: options.dayIndex,
      time: dayItem.time,
      category: dayItem.category,
      rejectedLocation: dayItem.location,
      sequence: accepted.length,
      registry,
      usedTimes,
    });
    accepted.push(replacement);
  }

  while (accepted.length < minItems) {
    const replacement = createReplacementItem({
      destination: options.destination,
      dayIndex: options.dayIndex,
      time: DEFAULT_DAY_TIMES[accepted.length % DEFAULT_DAY_TIMES.length],
      sequence: accepted.length,
      registry,
      usedTimes,
    });
    warnings.push(`Added ${replacement.location} because day ${options.dayIndex + 1} needed more unique stops.`);
    accepted.push(replacement);
  }

  return {
    items: accepted.slice(0, maxItems),
    warnings: Array.from(new Set(warnings)),
  };
}

export function normalizeLocationForUniqueness(location: string): string {
  const normalized = applyAliases(location)
    .split(',')[0]
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:[-–]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?/gi, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return 'unknown-location';

  const strippedTokens = normalized
    .split(' ')
    .filter(token => !GENERIC_PLACE_WORDS.has(token));
  const stripped = strippedTokens.join(' ');

  if (strippedTokens.length >= 2 || STRONG_SINGLE_TOKEN_KEYS.has(stripped)) {
    return stripped;
  }

  return normalized;
}

function createRegistry(locations: string[]): Registry {
  const registry: Registry = new Map();
  for (const location of locations) {
    addLocation(location, registry);
  }
  return registry;
}

function addLocation(location: string, registry: Registry): void {
  registry.set(normalizeLocationForUniqueness(location), location);
}

function duplicateLocation(location: string, registry: Registry): string | undefined {
  return registry.get(normalizeLocationForUniqueness(location));
}

function genericLocationReason(location: string): string | undefined {
  const normalized = location
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return 'empty location';

  if (/^(morning|afternoon|evening|night)( activity| stop)?( [0-9]+)?$/.test(normalized)) {
    return 'time-of-day label';
  }

  if (/^(breakfast|lunch|dinner|meal|restaurant|cafe|food stop)$/.test(normalized)) {
    return 'meal label without a place';
  }

  if (/^(city highlights|explore destination|local restaurant in destination|cultural site in destination)$/.test(normalized)) {
    return 'placeholder location';
  }

  return undefined;
}

function uniqueTime(time: string, usedTimes: Set<string>): string {
  if (/^\d{2}:\d{2}$/.test(time) && !usedTimes.has(time)) {
    return time;
  }

  return DEFAULT_DAY_TIMES.find(candidate => !usedTimes.has(candidate)) ?? time;
}

function createReplacementItem(input: {
  destination: string;
  dayIndex: number;
  time: string;
  category?: ItineraryItem['category'];
  rejectedLocation?: string;
  sequence: number;
  registry: Registry;
  usedTimes: Set<string>;
}): ItineraryItem {
  let attempt = input.sequence;

  while (attempt < input.sequence + 100) {
    const template = FALLBACK_TEMPLATES[attempt % FALLBACK_TEMPLATES.length];
    const location = `Day ${input.dayIndex + 1} ${template.label} ${Math.floor(attempt / FALLBACK_TEMPLATES.length) + 1}, ${input.destination}`;
    if (!duplicateLocation(location, input.registry)) {
      const time = uniqueTime(input.time, input.usedTimes);
      const item: ItineraryItem = {
        dayIndex: input.dayIndex,
        time,
        location,
        note: input.rejectedLocation
          ? `${template.note} Replaces repeated stop: ${input.rejectedLocation}.`
          : template.note,
        category: input.category ?? template.category,
      };
      addLocation(item.location, input.registry);
      input.usedTimes.add(item.time);
      return item;
    }
    attempt += 1;
  }

  const time = uniqueTime(input.time, input.usedTimes);
  const item: ItineraryItem = {
    dayIndex: input.dayIndex,
    time,
    location: `Day ${input.dayIndex + 1} Unique Stop ${Date.now()}, ${input.destination}`,
    note: 'Unique fallback stop created because every generated candidate duplicated an earlier plan.',
    category: input.category ?? 'experience',
  };
  addLocation(item.location, input.registry);
  input.usedTimes.add(item.time);
  return item;
}

function minimumItemsForDay(dayIndex: number, totalDays: number): number {
  return dayIndex === totalDays - 1 && totalDays > 1 ? 3 : 4;
}

function applyAliases(location: string): string {
  return location
    .replace(/\basakusa\s+senso[-\s]?ji(?:\s+temple)?\b/gi, 'sensoji')
    .replace(/\bsenso[-\s]?ji(?:\s+temple)?\b/gi, 'sensoji')
    .replace(/\bshibuya\s+scramble\s+crossing\b/gi, 'shibuya crossing')
    .replace(/\bnamsan\s+seoul\s+tower\b/gi, 'n seoul tower');
}
