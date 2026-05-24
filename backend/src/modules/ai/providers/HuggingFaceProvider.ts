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

export class HuggingFaceProvider implements LlmProvider {
  readonly name = 'huggingface';
  readonly model = 'm-ric/ai-travel-planner-space';

  private readonly spaceUrl = config.HF_SPACE_URL;
  private readonly token = config.HF_API_KEY;

  async generateItinerary(input: TripPlanningInput): Promise<TripPlannerResponse> {
    const interestText = input.interests.length > 0 ? ` with focus on ${input.interests.join(', ')}` : '';
    const formatGuide = [
      'Format strictly as:',
      'Day 1:',
      '- 09:00 - Place: short note',
      '- 12:00 - Place: short note',
      'Day 2:',
      '- 09:00 - Place: short note',
      'Rules:',
      '- No place, restaurant, attraction, market, park, viewpoint, or activity may appear more than once in the whole trip.',
      '- Treat aliases as duplicates, for example Senso-ji/Sensoji and Shibuya Scramble Crossing/Shibuya Crossing.',
      '- For long trips, expand to nearby districts, day trips, local venues, and workshops instead of repeating places.',
      'Do not include any text before Day 1.',
    ].join('\n');
    const prompt = `A ${input.days}-day trip to ${input.destination}${interestText}.\n\n${formatGuide}`;
    const markdown = await this.callGradio(prompt);
    return this.parseMarkdownResponse(markdown, input.days, input.destination);
  }

  async generateDayItinerary(input: DayPlanningInput): Promise<ItineraryItem[]> {
    const interestText = input.interests.length > 0 ? ` focusing on ${input.interests.join(', ')}` : '';
    const avoidText = input.previousPlaces.length > 0
      ? `\nAlready used earlier in this trip. Do not repeat these places or aliases: ${input.previousPlaces.join(', ')}`
      : '';
    const mealGuidance = input.dayNumber === input.totalDays && input.totalDays > 1
      ? 'Include a morning activity, lunch restaurant, and afternoon activity before departure.'
      : 'Include a morning activity, lunch restaurant, afternoon activity, and dinner restaurant.';
    const prompt = [
      `Day ${input.dayNumber} of ${input.totalDays}-day trip to ${input.destination}${interestText}.`,
      mealGuidance,
      avoidText,
      'Provide 4-6 activities with time slots.',
      'Every stop must be unique across the whole trip. Do not rename or slightly reword duplicates.',
      'Reject aliases such as Senso-ji/Sensoji or Shibuya Scramble Crossing/Shibuya Crossing.',
      'Format exactly as:',
      '- 09:00-11:00 Specific Place Name, City: what to do',
      '- 12:00-13:30 Restaurant Name, City: cuisine type',
      'Rules: real specific place names, no duplicates, sequential times, 1-2 restaurants.',
    ].join('\n');

    const markdown = await this.callGradio(prompt);
    const parsed = this.parseMarkdownResponse(markdown, 1, input.destination);
    const previous = new Set(input.previousPlaces.map(place => this.normalizeLocation(place)));
    const dayItems = parsed.itinerary
      .map(item => ({ ...item, dayIndex: input.dayNumber - 1 }))
      .filter(item => !previous.has(this.normalizeLocation(item.location)));

    return dayItems.length > 0 ? dayItems : this.generateFallbackDay(input.destination, input.dayNumber - 1);
  }

  async refineItinerary(input: TripRefinementInput): Promise<TripPlannerResponse> {
    const prompt = [
      `A ${input.days}-day trip to ${input.destination}.`,
      `User requested this change: ${input.userFeedback}`,
      'Return a revised day-by-day plan using specific real place names.',
      'The full revised plan must be trip-wide unique. Replace repeated places and aliases with genuinely different stops.',
      'Format as Day 1 / Day 2 bullet lists with HH:MM times.',
    ].join('\n');
    const markdown = await this.callGradio(prompt);
    return this.parseMarkdownResponse(markdown, input.days, input.destination);
  }

  async getLocationRecommendations(
    location: string,
    activityType: 'restaurants' | 'attractions' | 'events' | 'general'
  ): Promise<string[]> {
    const prompts = {
      restaurants: `Best restaurants to visit in ${location}`,
      attractions: `Top attractions and landmarks in ${location}`,
      events: `Local events and festivals in ${location}`,
      general: `Travel tips and recommendations for ${location}`,
    };
    const markdown = await this.callGradio(prompts[activityType]);
    return markdown
      .split('\n')
      .map(line => line.trim())
      .filter(line => /^[-*\d.)]/.test(line))
      .map(line => line.replace(/^[-*\d.)\s]+/, '').trim())
      .filter(Boolean)
      .slice(0, 5);
  }

  private async callGradio(text: string): Promise<string> {
    const maxAttempts = 2;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (this.token) headers.Authorization = `Bearer ${this.token}`;

        const postResponse = await this.fetchWithTimeout(
          `${this.spaceUrl}/gradio_api/call/run_display`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ data: [text] }),
          },
          15000
        );

        if (!postResponse.ok) {
          throw new Error(`Hugging Face Space returned ${postResponse.status}: ${postResponse.statusText}`);
        }

        const postData = await postResponse.json() as { event_id?: string };
        if (!postData.event_id) {
          throw new Error(`Hugging Face Space did not return an event_id.`);
        }

        const streamResponse = await this.fetchWithTimeout(
          `${this.spaceUrl}/gradio_api/call/run_display/${postData.event_id}`,
          { method: 'GET', headers },
          60000
        );

        if (!streamResponse.ok) {
          throw new Error(`Hugging Face Space stream returned ${streamResponse.status}: ${streamResponse.statusText}`);
        }

        const markdown = await this.readGradioStream(streamResponse);
        if (!markdown) {
          throw new Error('Hugging Face Space returned an empty result.');
        }
        return markdown;
      } catch (error) {
        lastError = error;
        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, 1200));
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Unknown Hugging Face provider error');
  }

  private async readGradioStream(response: Response): Promise<string> {
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Hugging Face stream had no response body.');

    const decoder = new TextDecoder();
    let buffer = '';
    let result = '';
    let lastTextChunk = '';

    let streamDone = false;
    while (!streamDone) {
      const { done, value } = await reader.read();
      if (done) {
        streamDone = true;
        continue;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const payload = line.slice(6).trim();
        if (!payload) continue;

        try {
          const parsed = JSON.parse(payload);
          if (Array.isArray(parsed) && typeof parsed[1] === 'string') {
            lastTextChunk = parsed[1];
          } else if (Array.isArray(parsed?.output?.data) && typeof parsed.output.data[1] === 'string') {
            result = parsed.output.data[1];
          }
        } catch {
          // Gradio streams may include non-JSON event lines; ignore them.
        }
      }
    }

    return result || lastTextChunk;
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
  }

  private parseMarkdownResponse(markdown: string, days: number, fallbackDestination: string): TripPlannerResponse {
    const cleaned = markdown
      .replace(/```[\s\S]*?\n/g, '')
      .replace(/```/g, '')
      .replace(/<think>[\s\S]*?<\/think>/g, '')
      .trim();

    const jsonItems = this.tryParseJsonItems(cleaned);
    if (jsonItems.length > 0) {
      return normalizeTripPlannerResponse({
        itinerary: jsonItems.map((item, index) => {
          const location = this.stringField(item, 'location') ?? this.stringField(item, 'name') ?? 'Location';
          const note = this.stringField(item, 'note') ?? this.stringField(item, 'description') ?? 'Recommended stop';
          return {
            dayIndex: Math.min(
              days - 1,
              this.numberField(item, 'dayIndex') ?? Math.floor(index / Math.max(1, Math.ceil(jsonItems.length / days)))
            ),
            time: this.stringField(item, 'time') ?? this.defaultTime(index),
            location,
            note,
            category: this.inferCategory(`${location} ${note}`),
          };
        }),
        highlights: jsonItems
          .slice(0, 3)
          .map(item => this.stringField(item, 'location') ?? this.stringField(item, 'name') ?? '')
          .filter(Boolean),
        tips: [],
        meta: this.meta(),
      });
    }

    const itinerary = this.parseDaySections(cleaned, days);
    return normalizeTripPlannerResponse({
      itinerary: itinerary.length > 0 ? itinerary : this.generateFallbackDay(fallbackDestination, 0),
      highlights: itinerary.slice(0, 3).map(item => item.location),
      tips: [],
      meta: this.meta(),
    });
  }

  private tryParseJsonItems(text: string): Array<Record<string, unknown>> {
    const start = text.indexOf('[');
    if (start === -1) return [];

    let depth = 0;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '[') depth += 1;
      if (text[i] === ']') depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, i + 1));
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
    }

    return [];
  }

  private parseDaySections(text: string, days: number): ItineraryItem[] {
    const sections: Array<{ dayIndex: number; text: string }> = [];
    const dayHeaderRegex = /(?:^|\n)\s*(?:#+\s*)?Day\s*(\d+)\s*[:-]?\s*/gi;
    let match: RegExpExecArray | null;
    let lastIndex = 0;
    let lastDay = -1;

    while ((match = dayHeaderRegex.exec(text)) !== null) {
      if (lastDay >= 0) {
        sections.push({ dayIndex: lastDay, text: text.slice(lastIndex, match.index).trim() });
      }
      lastDay = Number(match[1]) - 1;
      lastIndex = match.index + match[0].length;
    }

    if (lastDay >= 0) {
      sections.push({ dayIndex: lastDay, text: text.slice(lastIndex).trim() });
    }

    if (sections.length === 0) {
      sections.push({ dayIndex: 0, text });
    }

    return sections.flatMap(section => this.parseItems(section.text, Math.min(days - 1, Math.max(0, section.dayIndex))));
  }

  private parseItems(text: string, dayIndex: number): ItineraryItem[] {
    return text
      .split('\n')
      .map(line => line.trim())
      .filter(line => /^[-*\d.)]/.test(line) && line.length > 8)
      .map((line, index) => {
        const raw = line.replace(/^[-*\d.)\s]+/, '').trim();
        const timeMatch = raw.match(/\b\d{1,2}(?::\d{2})?\s*(AM|PM)?\b(?:\s*[-–]\s*\d{1,2}(?::\d{2})?\s*(AM|PM)?\b)?/i);
        const time = timeMatch ? this.normalizeTime(timeMatch[0]) : this.defaultTime(index);
        const withoutTime = timeMatch ? raw.replace(timeMatch[0], '').replace(/^[-:,\s]+/, '') : raw;
        const separator = withoutTime.match(/\s[-–]\s|:\s/);
        const locationPart = separator ? withoutTime.slice(0, separator.index).trim() : withoutTime;
        const note = separator ? withoutTime.slice((separator.index ?? 0) + separator[0].length).trim() : locationPart;
        const location = this.cleanLocation(locationPart.replace(/^\*\*|\*\*$/g, '').trim());

        return {
          dayIndex,
          time,
          location: location.length >= 2 ? location : 'City Highlights',
          note: note.replace(/^\*\*|\*\*$/g, '').trim(),
          category: this.inferCategory(`${location} ${note}`),
        };
      });
  }

  private cleanLocation(location: string): string {
    const trimmed = location.trim().replace(/\.$/, '');
    const mealAt = trimmed.match(/^(?:breakfast|lunch|dinner)\s+at\s+(.+?)(?:\s*\([^)]*\))?$/i);
    if (mealAt) return mealAt[1].trim();

    const mealParen = trimmed.match(/^(?:breakfast|lunch|dinner)\s*\((.+)\)$/i);
    if (mealParen) return mealParen[1].trim();

    const activityParen = trimmed.match(/^(?:morning|afternoon|evening)\s+(?:activity|stop)(?:\s+\d+)?\s*\((.+)\)$/i);
    if (activityParen) return activityParen[1].trim();

    return trimmed;
  }

  private normalizeTime(input: string): string {
    const timeMatch = input.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);
    if (!timeMatch) return '09:00';

    let hours = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2] ?? '0');
    const meridiem = timeMatch[3]?.toUpperCase();

    if (meridiem === 'PM' && hours < 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;

    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }

  private stringField(item: Record<string, unknown>, key: string): string | undefined {
    const value = item[key];
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
  }

  private numberField(item: Record<string, unknown>, key: string): number | undefined {
    const value = item[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }

  private defaultTime(index: number): string {
    return ['09:00', '12:00', '15:00', '18:00'][index % 4];
  }

  private inferCategory(text: string): ItineraryItem['category'] {
    const lower = text.toLowerCase();
    if (/restaurant|food|eat|cuisine|dinner|lunch|breakfast|market|sushi|ramen|cafe/.test(lower)) return 'food';
    if (/museum|temple|shrine|church|palace|castle|historic|heritage|culture/.test(lower)) return 'culture';
    if (/park|garden|nature|beach|mountain|view|tower|lake/.test(lower)) return 'nature';
    if (/shopping|mall|store|boutique|market|street|plaza/.test(lower)) return 'shopping';
    if (/event|festival|concert|show|performance/.test(lower)) return 'event';
    return 'experience';
  }

  private generateFallbackDay(destination: string, dayIndex: number): ItineraryItem[] {
    return [
      {
        dayIndex,
        time: '09:00',
        location: `Explore ${destination}`,
        note: 'Morning exploration and local discovery',
        category: 'experience',
      },
      {
        dayIndex,
        time: '12:00',
        location: `Local Restaurant in ${destination}`,
        note: 'Lunch at a recommended local restaurant',
        category: 'food',
      },
      {
        dayIndex,
        time: '15:00',
        location: `Cultural Site in ${destination}`,
        note: 'Afternoon cultural activity',
        category: 'culture',
      },
    ];
  }

  private normalizeLocation(location: string): string {
    return location.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  private meta(): TripPlannerResponse['meta'] {
    return {
      provider: this.name,
      model: this.model,
      validatedAt: new Date().toISOString(),
    };
  }
}
