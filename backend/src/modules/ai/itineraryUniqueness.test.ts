import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enforceUniqueDayItems,
  enforceUniqueTripItems,
  normalizeLocationForUniqueness,
} from './itineraryUniqueness.js';
import { ItineraryItem } from './schemas.js';

test('normalizes common aliases to the same uniqueness key', () => {
  assert.equal(
    normalizeLocationForUniqueness('Asakusa Senso-ji Temple, Tokyo, Japan'),
    normalizeLocationForUniqueness('Sensoji, Tokyo')
  );
  assert.equal(
    normalizeLocationForUniqueness('Shibuya Scramble Crossing, Tokyo'),
    normalizeLocationForUniqueness('Shibuya Crossing')
  );
});

test('enforceUniqueTripItems replaces duplicates across days', () => {
  const items: ItineraryItem[] = [
    {
      dayIndex: 0,
      time: '09:00',
      location: 'Asakusa Senso-ji Temple, Tokyo, Japan',
      note: 'Morning temple visit',
      category: 'culture',
    },
    {
      dayIndex: 1,
      time: '09:00',
      location: 'Sensoji Temple, Tokyo, Japan',
      note: 'Repeated temple visit',
      category: 'culture',
    },
  ];

  const result = enforceUniqueTripItems(items, {
    destination: 'Tokyo',
    days: 2,
    minItemsPerDay: 1,
  });
  const keys = result.items.map(item => normalizeLocationForUniqueness(item.location));

  assert.equal(result.items.length, 2);
  assert.equal(new Set(keys).size, result.items.length);
  assert.notEqual(result.items[1].location, 'Sensoji Temple, Tokyo, Japan');
  assert.ok(result.warnings.some(warning => warning.includes('duplicated')));
});

test('enforceUniqueDayItems blocks previously used places and fills unique stops', () => {
  const result = enforceUniqueDayItems(
    [
      {
        dayIndex: 1,
        time: '09:00',
        location: 'Shibuya Scramble Crossing, Tokyo',
        note: 'Repeated crossing',
        category: 'attraction',
      },
      {
        dayIndex: 1,
        time: '12:30',
        location: 'Meiji Shrine, Tokyo',
        note: 'Unique shrine',
        category: 'culture',
      },
    ],
    {
      destination: 'Tokyo',
      dayIndex: 1,
      totalDays: 3,
      previousPlaces: ['Shibuya Crossing, Tokyo'],
      minItems: 4,
    }
  );
  const keys = result.items.map(item => normalizeLocationForUniqueness(item.location));

  assert.equal(result.items.length, 4);
  assert.equal(new Set(keys).size, result.items.length);
  assert.ok(result.items.every(item => item.dayIndex === 1));
  assert.ok(!result.items.some(item => item.location === 'Shibuya Scramble Crossing, Tokyo'));
});

test('enforceUniqueDayItems replaces generic non-actionable locations', () => {
  const result = enforceUniqueDayItems(
    [
      {
        dayIndex: 0,
        time: '09:00',
        location: 'Morning activity',
        note: 'Generic plan',
        category: 'experience',
      },
      {
        dayIndex: 0,
        time: '12:30',
        location: 'Lunch',
        note: 'Generic meal',
        category: 'food',
      },
    ],
    {
      destination: 'Tokyo',
      dayIndex: 0,
      totalDays: 1,
      minItems: 2,
    }
  );

  assert.equal(result.items.length, 2);
  assert.ok(!result.items.some(item => item.location === 'Morning activity'));
  assert.ok(!result.items.some(item => item.location === 'Lunch'));
  assert.ok(result.warnings.every(warning => warning.includes('too generic')));
});
