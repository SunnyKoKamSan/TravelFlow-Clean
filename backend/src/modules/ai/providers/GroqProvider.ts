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

export class GroqProvider implements LlmProvider {
  readonly name = 'groq';
  readonly model = config.GROQ_MODEL;

  private readonly apiKey = config.GROQ_API_KEY;

  async generateItinerary(input: TripPlanningInput): Promise<TripPlannerResponse> {
    const prompt = [
      'Return only valid JSON with keys itinerary, highlights, and tips.',
      'Each itinerary item needs dayIndex, time, location, note, and category.',
      `Destination: ${input.destination}`,
      `Days: ${input.days}`,
      `Interests: ${input.interests.join(', ') || 'general travel'}`,
      'Create a realistic day-by-day itinerary with specific real place names.',
      'Trip-wide uniqueness is mandatory: never repeat a place, alias, equivalent attraction, restaurant, market, viewpoint, neighborhood-as-main-stop, or activity across days.',
      'For long trips, expand to nearby districts, day trips, workshops, local venues, and different food areas instead of reusing previous stops.',
    ].join('\n');
    return this.generateTripResponse(prompt, input.days);
  }

  async generateDayItinerary(input: DayPlanningInput): Promise<ItineraryItem[]> {
    const prompt = [
      'Return only valid JSON with keys itinerary, highlights, and tips.',
      `Create day ${input.dayNumber} of ${input.totalDays} for ${input.destination}.`,
      `Interests: ${input.interests.join(', ') || 'general travel'}`,
      `Already used earlier in this trip. Do not repeat these or aliases: ${input.previousPlaces.join(', ') || 'none yet'}`,
      'Every stop for this day must be new across the whole trip. Do not rename duplicates.',
      'Set all dayIndex values to 0. Include 4-6 specific stops.',
    ].join('\n');
    const response = await this.generateTripResponse(prompt, 1);
    return response.itinerary.map(item => ({ ...item, dayIndex: input.dayNumber - 1 }));
  }

  async refineItinerary(input: TripRefinementInput): Promise<TripPlannerResponse> {
    const prompt = [
      'Return only valid JSON with keys itinerary, highlights, and tips.',
      `Destination: ${input.destination}`,
      `Days: ${input.days}`,
      `Feedback: ${input.userFeedback}`,
      `Current itinerary: ${JSON.stringify(input.currentItinerary)}`,
      'Revise the plan and keep zero-based dayIndex values.',
      'The full revised plan must be trip-wide unique. Replace duplicate places or aliases with genuinely different stops.',
    ].join('\n');
    return this.generateTripResponse(prompt, input.days);
  }

  async getLocationRecommendations(
    location: string,
    activityType: 'restaurants' | 'attractions' | 'events' | 'general'
  ): Promise<string[]> {
    const prompt = `Return only JSON: {"recommendations":["..."]}. List 5 ${activityType} recommendations for ${location}.`;
    const data = await this.generateJson<{ recommendations?: string[] }>(prompt);
    return Array.isArray(data.recommendations) ? data.recommendations.filter(Boolean).slice(0, 5) : [];
  }

  private async generateTripResponse(prompt: string, days: number): Promise<TripPlannerResponse> {
    const startedAt = Date.now();
    const data = await this.generateJson<unknown>(prompt);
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

  private async generateJson<T>(prompt: string): Promise<T> {
    if (!this.apiKey) {
      throw new Error('Groq API key is not configured.');
    }

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        messages: [
          {
            role: 'system',
            content: 'You are a strict JSON API. Return valid JSON only, no markdown.',
          },
          { role: 'user', content: prompt },
        ],
        temperature: 0.4,
        response_format: { type: 'json_object' },
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Groq returned ${response.status}: ${detail}`);
    }

    const payload = await response.json() as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = payload?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || text.length === 0) {
      throw new Error('Groq returned an empty response.');
    }

    return JSON.parse(text) as T;
  }
}
