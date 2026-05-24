import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateItinerary } from './itineraryEvaluator.js';
import { tripPlanningInputSchema, tripPlannerResponseSchema } from './schemas.js';

test('tripPlanningInputSchema rejects invalid day counts', () => {
  assert.throws(() => {
    tripPlanningInputSchema.parse({
      destination: 'Tokyo',
      days: 31,
      interests: [],
    });
  });
});

test('tripPlannerResponseSchema normalizes unknown categories to experience', () => {
  const parsed = tripPlannerResponseSchema.parse({
    itinerary: [
      {
        dayIndex: 0,
        time: '09:00',
        location: 'Shibuya Crossing',
        note: 'Explore the area',
        category: 'sightseeing',
      },
    ],
    highlights: [],
    tips: [],
  });

  assert.equal(parsed.itinerary[0].category, 'experience');
});

test('evaluateItinerary reports duplicates and missing days', () => {
  const warnings = evaluateItinerary([
    {
      dayIndex: 0,
      time: '09:00',
      location: 'Shibuya Crossing',
      note: 'Morning walk',
      category: 'experience',
    },
    {
      dayIndex: 1,
      time: '09:00',
      location: 'Shibuya Crossing',
      note: 'Repeat visit',
      category: 'experience',
    },
  ], 3);

  assert.ok(warnings.some(warning => warning.includes('appears on multiple days')));
  assert.ok(warnings.some(warning => warning.includes('Day 3 has no itinerary items')));
});

test('evaluateItinerary flags duplicate time slots', () => {
  const warnings = evaluateItinerary([
    {
      dayIndex: 0,
      time: '09:00',
      location: 'Museum',
      note: 'Morning',
      category: 'culture',
    },
    {
      dayIndex: 0,
      time: '09:00',
      location: 'Cafe',
      note: 'Coffee',
      category: 'food',
    },
  ], 1);

  assert.ok(warnings.some(warning => warning.includes('multiple stops at 09:00')));
});
