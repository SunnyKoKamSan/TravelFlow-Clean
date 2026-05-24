import config from '../../../config/index.js';
import {
  DayPlanningInput,
  ItineraryItem,
  TripPlannerResponse,
  TripPlanningInput,
  TripRefinementInput,
  normalizeTripPlannerResponse,
} from '../schemas.js';
import { LlmProvider } from './LlmProvider.js';

const itineraryJsonSchema = {
  type: 'object',
  properties: {
    itinerary: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dayIndex: { type: 'integer' },
          time: { type: 'string' },
          location: { type: 'string' },
          note: { type: 'string' },
          category: { type: 'string' },
        },
        required: ['dayIndex', 'time', 'location', 'note'],
      },
    },
    highlights: { type: 'array', items: { type: 'string' } },
    tips: { type: 'array', items: { type: 'string' } },
  },
  required: ['itinerary', 'highlights', 'tips'],
};

const recommendationsJsonSchema = {
  type: 'object',
  properties: {
    recommendations: { type: 'array', items: { type: 'string' } },
  },
  required: ['recommendations'],
};

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  readonly model = config.GEMINI_MODEL;

  private readonly apiKey = config.GEMINI_API_KEY;

  async generateItinerary(input: TripPlanningInput): Promise<TripPlannerResponse> {
    const prompt = [
      'You are a travel planning engine. Return only JSON matching the provided schema.',
      `Destination: ${input.destination}`,
      `Days: ${input.days}`,
      `Interests: ${input.interests.join(', ') || 'general travel'}`,
      'Create a realistic day-by-day itinerary with 4-6 stops per full day.',
      'Use specific place names. Include lunch and dinner stops when appropriate.',
      'Trip-wide uniqueness is mandatory: do not repeat the same place, restaurant, attraction, neighborhood-as-main-stop, or semantically equivalent alias anywhere in the trip.',
      'If a place could be known by another name, treat the alias as already used and choose a genuinely different stop.',
      'For long trips, expand to nearby districts, day trips, local workshops, lesser-known venues, and different food areas instead of repeating famous places.',
      'Times must be HH:MM and dayIndex must be zero-based.',
    ].join('\n');

    return this.generateTripResponse(prompt, input.days);
  }

  async generateDayItinerary(input: DayPlanningInput): Promise<ItineraryItem[]> {
    const avoidText = input.previousPlaces.length > 0
      ? `Already used earlier in this trip. Do not repeat these or their aliases: ${input.previousPlaces.join(', ')}`
      : 'Avoid duplicate places and aliases.';
    const prompt = [
      'You are a travel planning engine. Return only JSON matching the provided schema.',
      `Destination: ${input.destination}`,
      `Create only day ${input.dayNumber} of ${input.totalDays}.`,
      `Interests: ${input.interests.join(', ') || 'general travel'}`,
      avoidText,
      'Every returned stop must be new for the whole trip. Do not solve duplicates by renaming them.',
      'Reject aliases and semantically equivalent places such as Senso-ji/Sensoji or Shibuya Scramble Crossing/Shibuya Crossing.',
      'Return 4-6 specific stops for this day. Set every dayIndex to zero.',
      'Include lunch and dinner unless this is the departure day.',
    ].join('\n');

    const response = await this.generateTripResponse(prompt, 1);
    return response.itinerary.map(item => ({ ...item, dayIndex: input.dayNumber - 1 }));
  }

  async refineItinerary(input: TripRefinementInput): Promise<TripPlannerResponse> {
    const prompt = [
      'You are a travel planning engine. Return only JSON matching the provided schema.',
      `Destination: ${input.destination}`,
      `Days: ${input.days}`,
      `User feedback: ${input.userFeedback}`,
      'Current itinerary:',
      JSON.stringify(input.currentItinerary),
      'Revise the itinerary while preserving good existing stops when possible.',
      'The revised full trip must be trip-wide unique. Do not repeat places, aliases, restaurants, attractions, or equivalent activities across days.',
      'Times must be HH:MM and dayIndex must be zero-based.',
    ].join('\n');

    return this.generateTripResponse(prompt, input.days);
  }

  async getLocationRecommendations(
    location: string,
    activityType: 'restaurants' | 'attractions' | 'events' | 'general'
  ): Promise<string[]> {
    const prompt = `Return 5 concise ${activityType} recommendations for ${location} as JSON.`;
    const data = await this.generateJson<{ recommendations: string[] }>(prompt, recommendationsJsonSchema);
    return Array.isArray(data.recommendations) ? data.recommendations.filter(Boolean).slice(0, 5) : [];
  }

  private async generateTripResponse(prompt: string, days: number): Promise<TripPlannerResponse> {
    const startedAt = Date.now();
    const data = await this.generateJson<unknown>(prompt, itineraryJsonSchema);
    const parsed = normalizeTripPlannerResponse(data);

    return {
      ...parsed,
      itinerary: parsed.itinerary.map(item => ({
        ...item,
        dayIndex: Math.min(days - 1, Math.max(0, item.dayIndex)),
      })),
      meta: {
        provider: this.name,
        model: this.model,
        latencyMs: Date.now() - startedAt,
        validatedAt: new Date().toISOString(),
      },
    };
  }

  private async generateJson<T>(prompt: string, schema: Record<string, unknown>): Promise<T> {
    if (!this.apiKey) {
      throw new Error('Gemini API key is not configured.');
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
          },
        }),
      }
    );

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Gemini returned ${response.status}: ${detail}`);
    }

    const payload = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== 'string' || text.length === 0) {
      throw new Error('Gemini returned an empty response.');
    }

    return JSON.parse(text) as T;
  }
}
