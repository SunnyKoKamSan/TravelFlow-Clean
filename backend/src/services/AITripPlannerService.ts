import { evaluateItinerary } from '../modules/ai/itineraryEvaluator.js';
import {
  enforceUniqueDayItems,
  enforceUniqueTripItems,
} from '../modules/ai/itineraryUniqueness.js';
import {
  ItineraryItem,
  TripPlannerResponse,
  dayPlanningInputSchema,
  normalizeTripPlannerResponse,
  tripPlanningInputSchema,
  tripRefinementInputSchema,
} from '../modules/ai/schemas.js';
import { createLlmProvider } from '../modules/ai/providers/createLlmProvider.js';
import { LlmProvider } from '../modules/ai/providers/LlmProvider.js';

export class AITripPlannerService {
  private readonly provider: LlmProvider;

  constructor(provider: LlmProvider = createLlmProvider()) {
    this.provider = provider;
    console.log(`AI Trip Planner initialized with provider: ${this.provider.name}`);
  }

  async generateDetailedItinerary(
    destination: string,
    days: number,
    interests?: string[]
  ): Promise<TripPlannerResponse> {
    const input = tripPlanningInputSchema.parse({
      destination,
      days,
      interests: Array.isArray(interests) ? interests : [],
    });

    const response = normalizeTripPlannerResponse(await this.provider.generateItinerary(input));
    const unique = enforceUniqueTripItems(response.itinerary, {
      destination: input.destination,
      days: input.days,
    });
    return this.withEvaluation({
      ...response,
      itinerary: unique.items,
      warnings: [...(response.warnings ?? []), ...unique.warnings],
    }, input.days);
  }

  async generateDayItinerary(
    destination: string,
    dayNumber: number,
    totalDays: number,
    interests?: string[],
    previousPlaces: string[] = []
  ): Promise<ItineraryItem[]> {
    const input = dayPlanningInputSchema.parse({
      destination,
      days: totalDays,
      dayNumber,
      totalDays,
      interests: Array.isArray(interests) ? interests : [],
      previousPlaces,
    });

    const items = await this.provider.generateDayItinerary(input);
    const dayItems = items.map(item => ({
      ...item,
      dayIndex: input.dayNumber - 1,
    }));
    const unique = enforceUniqueDayItems(dayItems, {
      destination: input.destination,
      dayIndex: input.dayNumber - 1,
      totalDays: input.totalDays,
      previousPlaces: input.previousPlaces,
    });

    if (unique.warnings.length > 0) {
      console.warn(`Uniqueness corrections for day ${input.dayNumber}:`, unique.warnings);
    }

    return unique.items;
  }

  async getLocationRecommendations(
    location: string,
    activityType: 'restaurants' | 'attractions' | 'events' | 'general'
  ): Promise<string[]> {
    return this.provider.getLocationRecommendations(location, activityType);
  }

  async refineItinerary(
    currentItinerary: ItineraryItem[],
    destination: string,
    userFeedback: string,
    days: number
  ): Promise<TripPlannerResponse> {
    const input = tripRefinementInputSchema.parse({
      currentItinerary,
      destination,
      userFeedback,
      days,
    });

    const response = normalizeTripPlannerResponse(await this.provider.refineItinerary(input));
    const unique = enforceUniqueTripItems(response.itinerary, {
      destination: input.destination,
      days: input.days,
    });
    return this.withEvaluation({
      ...response,
      itinerary: unique.items,
      warnings: [...(response.warnings ?? []), ...unique.warnings],
    }, input.days);
  }

  private withEvaluation(response: TripPlannerResponse, days: number): TripPlannerResponse {
    const warnings = evaluateItinerary(response.itinerary, days);
    return {
      ...response,
      warnings: Array.from(new Set([...(response.warnings ?? []), ...warnings])),
      meta: {
        ...response.meta,
        provider: response.meta?.provider ?? this.provider.name,
        validatedAt: response.meta?.validatedAt ?? new Date().toISOString(),
      },
    };
  }
}

export default new AITripPlannerService();
