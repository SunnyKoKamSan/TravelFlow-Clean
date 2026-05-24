import { z } from 'zod';

export const activityCategorySchema = z.enum([
  'attraction',
  'restaurant',
  'event',
  'experience',
  'food',
  'culture',
  'nature',
  'shopping',
  'transport',
  'rest',
]);

export const itineraryItemSchema = z.object({
  dayIndex: z.number().int().min(0),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  location: z.string().trim().min(2),
  note: z.string().trim().default('Recommended stop'),
  category: activityCategorySchema.catch('experience').optional(),
});

export const tripPlannerResponseSchema = z.object({
  itinerary: z.array(itineraryItemSchema),
  highlights: z.array(z.string().trim().min(1)).default([]),
  tips: z.array(z.string().trim().min(1)).default([]),
  warnings: z.array(z.string().trim().min(1)).default([]),
  meta: z.object({
    provider: z.string(),
    model: z.string().optional(),
    latencyMs: z.number().int().nonnegative().optional(),
    validatedAt: z.string().optional(),
  }).optional(),
});

export const tripPlanningInputSchema = z.object({
  destination: z.string().trim().min(2).max(160),
  days: z.number().int().min(1).max(30),
  interests: z.array(z.string().trim().min(1).max(60)).default([]),
});

export const dayPlanningInputSchema = tripPlanningInputSchema.extend({
  dayNumber: z.number().int().min(1).max(30),
  totalDays: z.number().int().min(1).max(30),
  previousPlaces: z.array(z.string().trim().min(1)).default([]),
});

export const tripRefinementInputSchema = z.object({
  currentItinerary: z.array(itineraryItemSchema).default([]),
  destination: z.string().trim().min(2).max(160),
  userFeedback: z.string().trim().min(2).max(2000),
  days: z.number().int().min(1).max(30),
});

export type ActivityCategory = z.infer<typeof activityCategorySchema>;
export type ItineraryItem = z.infer<typeof itineraryItemSchema>;
export type TripPlannerResponse = z.infer<typeof tripPlannerResponseSchema>;
export type TripPlanningInput = z.infer<typeof tripPlanningInputSchema>;
export type DayPlanningInput = z.infer<typeof dayPlanningInputSchema>;
export type TripRefinementInput = z.infer<typeof tripRefinementInputSchema>;

export function normalizeTripPlannerResponse(input: unknown): TripPlannerResponse {
  const parsed = tripPlannerResponseSchema.parse(input);
  return {
    ...parsed,
    highlights: parsed.highlights.slice(0, 8),
    tips: parsed.tips.slice(0, 8),
  };
}
