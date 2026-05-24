import { ItineraryItem } from './schemas.js';
import { normalizeLocationForUniqueness } from './itineraryUniqueness.js';

const LUNCH_HOUR_START = 11;
const LUNCH_HOUR_END = 14;
const DINNER_HOUR_START = 17;
const DINNER_HOUR_END = 21;

export function evaluateItinerary(items: ItineraryItem[], days: number): string[] {
  const warnings: string[] = [];
  const seenLocations = new Map<string, number>();
  const slotsByDay = new Map<number, Set<string>>();

  for (const item of items) {
    if (item.dayIndex >= days) {
      warnings.push(`${item.location} is assigned to day ${item.dayIndex + 1}, outside the ${days}-day trip.`);
    }

    const normalizedLocation = normalizeLocationForUniqueness(item.location);
    const firstSeenDay = seenLocations.get(normalizedLocation);
    if (firstSeenDay !== undefined && firstSeenDay !== item.dayIndex) {
      warnings.push(`${item.location} appears on multiple days.`);
    }
    seenLocations.set(normalizedLocation, item.dayIndex);

    const slots = slotsByDay.get(item.dayIndex) ?? new Set<string>();
    if (slots.has(item.time)) {
      warnings.push(`Day ${item.dayIndex + 1} has multiple stops at ${item.time}.`);
    }
    slots.add(item.time);
    slotsByDay.set(item.dayIndex, slots);
  }

  for (let dayIndex = 0; dayIndex < days; dayIndex++) {
    const dayItems = items.filter(item => item.dayIndex === dayIndex);
    if (dayItems.length === 0) {
      warnings.push(`Day ${dayIndex + 1} has no itinerary items.`);
      continue;
    }

    if (dayItems.length > 7) {
      warnings.push(`Day ${dayIndex + 1} has ${dayItems.length} stops, which may be too rushed.`);
    }

    if (!hasMeal(dayItems, LUNCH_HOUR_START, LUNCH_HOUR_END)) {
      warnings.push(`Day ${dayIndex + 1} may be missing a lunch stop.`);
    }

    if (dayIndex < days - 1 && !hasMeal(dayItems, DINNER_HOUR_START, DINNER_HOUR_END)) {
      warnings.push(`Day ${dayIndex + 1} may be missing a dinner stop.`);
    }
  }

  return Array.from(new Set(warnings));
}

function hasMeal(items: ItineraryItem[], startHour: number, endHour: number): boolean {
  return items.some(item => {
    const hour = Number(item.time.slice(0, 2));
    const text = `${item.location} ${item.note} ${item.category ?? ''}`.toLowerCase();
    const isMealLike = /restaurant|food|lunch|dinner|breakfast|cafe|cuisine|meal|market/.test(text);
    return isMealLike && hour >= startHour && hour <= endHour;
  });
}
