import {
  DayPlanningInput,
  ItineraryItem,
  TripPlannerResponse,
  TripPlanningInput,
  TripRefinementInput,
} from '../schemas.js';

export interface LlmProvider {
  readonly name: string;
  readonly model?: string;
  generateItinerary(input: TripPlanningInput): Promise<TripPlannerResponse>;
  generateDayItinerary(input: DayPlanningInput): Promise<ItineraryItem[]>;
  refineItinerary(input: TripRefinementInput): Promise<TripPlannerResponse>;
  getLocationRecommendations(location: string, activityType: 'restaurants' | 'attractions' | 'events' | 'general'): Promise<string[]>;
}
