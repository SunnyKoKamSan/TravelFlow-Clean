import test from 'node:test';
import assert from 'node:assert/strict';
import { AITripPlannerService } from './AITripPlannerService.js';
import { LlmProvider } from '../modules/ai/providers/LlmProvider.js';
import {
  DayPlanningInput,
  ItineraryItem,
  TripPlannerResponse,
  TripPlanningInput,
  TripRefinementInput,
} from '../modules/ai/schemas.js';
import { normalizeLocationForUniqueness } from '../modules/ai/itineraryUniqueness.js';

class DuplicateProvider implements LlmProvider {
  readonly name = 'duplicate-test-provider';

  async generateItinerary(input: TripPlanningInput): Promise<TripPlannerResponse> {
    return {
      itinerary: Array.from({ length: input.days }, (_, dayIndex) => ({
        dayIndex,
        time: '09:00',
        location: dayIndex === 0 ? 'Asakusa Senso-ji Temple, Tokyo' : 'Sensoji Temple, Tokyo',
        note: 'Duplicate temple stop',
        category: 'culture' as const,
      })),
      highlights: [],
      tips: [],
    };
  }

  async generateDayItinerary(_input: DayPlanningInput): Promise<ItineraryItem[]> {
    return [
      {
        dayIndex: 0,
        time: '09:00',
        location: 'Shibuya Scramble Crossing, Tokyo',
        note: 'Duplicate crossing',
        category: 'attraction',
      },
      {
        dayIndex: 0,
        time: '12:30',
        location: 'Meiji Shrine, Tokyo',
        note: 'Unique shrine',
        category: 'culture',
      },
    ];
  }

  async refineItinerary(input: TripRefinementInput): Promise<TripPlannerResponse> {
    return this.generateItinerary({
      destination: input.destination,
      days: input.days,
      interests: [],
    });
  }

  async getLocationRecommendations(): Promise<string[]> {
    return [];
  }
}

test('AITripPlannerService enforces trip-wide uniqueness for full generation', async () => {
  const service = new AITripPlannerService(new DuplicateProvider());
  const result = await service.generateDetailedItinerary('Tokyo', 2, []);
  const keys = result.itinerary.map(item => normalizeLocationForUniqueness(item.location));

  assert.equal(new Set(keys).size, result.itinerary.length);
  assert.ok(result.warnings?.some(warning => warning.includes('duplicated')));
});

test('AITripPlannerService enforces previous-place uniqueness for progressive days', async () => {
  const service = new AITripPlannerService(new DuplicateProvider());
  const items = await service.generateDayItinerary(
    'Tokyo',
    2,
    3,
    [],
    ['Shibuya Crossing, Tokyo']
  );
  const keys = items.map(item => normalizeLocationForUniqueness(item.location));

  assert.equal(new Set(keys).size, items.length);
  assert.ok(!items.some(item => item.location === 'Shibuya Scramble Crossing, Tokyo'));
});
