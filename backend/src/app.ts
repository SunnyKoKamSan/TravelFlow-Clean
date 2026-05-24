import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { z } from 'zod';
import config from './config/index.js';
import aiTripPlannerService from './services/AITripPlannerService.js';
import {
  tripPlanningInputSchema,
  tripRefinementInputSchema,
} from './modules/ai/schemas.js';

const app: Express = express();

// Middleware
const allowedOrigins = new Set([
  config.FRONTEND_URL,
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://localhost:5176',
]);

app.use(cors({
  origin: (origin, callback) => {
    // Allow any localhost origin or no origin (for Postman/curl)
    if (!origin || origin.startsWith('http://localhost:') || allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Request logging middleware
app.use((req: Request, _res: Response, next: NextFunction) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// Health check endpoint
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

const recommendationsQuerySchema = z.object({
  location: z.string().trim().min(2).max(160),
  type: z.enum(['restaurants', 'attractions', 'events', 'general']).default('general'),
});

const sendRouteError = (res: Response, error: unknown, fallbackMessage: string): Response => {
  if (error instanceof z.ZodError) {
    return res.status(400).json({
      error: 'Invalid request',
      details: error.issues.map(issue => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  const message = error instanceof Error ? error.message : fallbackMessage;
  return res.status(500).json({
    error: fallbackMessage,
    details: config.NODE_ENV === 'development' ? message : undefined,
  });
};

// ============================================
// AI Trip Planning Endpoints
// ============================================

/**
 * POST /api/trip/plan
 * Generate a complete trip itinerary using AI
 */
app.post('/api/trip/plan', async (req: Request, res: Response) => {
  try {
    const { destination, days, interests } = tripPlanningInputSchema.parse(req.body);

    console.log(`🎯 Generating ${days}-day itinerary for ${destination}`);

    const result = await aiTripPlannerService.generateDetailedItinerary(
      destination,
      days,
      interests || []
    );

    console.log(`✅ Generated ${result.itinerary.length} itinerary items`);

    res.json(result);
  } catch (error: unknown) {
    console.error('Error generating trip plan:', error);
    return sendRouteError(res, error, 'Failed to generate trip plan');
  }
});

/**
 * POST /api/trip/plan-progressive
 * Generate trip itinerary day by day for faster progressive loading
 */
app.post('/api/trip/plan-progressive', async (req: Request, res: Response) => {
  try {
    const { destination, days, interests } = tripPlanningInputSchema.parse(req.body);

    console.log(`🚀 Starting progressive generation: ${days}-day trip to ${destination}`);
    console.log(`📊 Request details: interests=${JSON.stringify(interests)}, timestamp=${new Date().toISOString()}`);

    // Set headers for Server-Sent Events (SSE)
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    // Generate each day sequentially
    const allItems: Awaited<ReturnType<typeof aiTripPlannerService.generateDayItinerary>> = [];
    const previousPlaces: string[] = [];

    for (let day = 1; day <= days; day++) {
      try {
        console.log(`📅 [${day}/${days}] Starting generation for day ${day}`);
        const dayStart = Date.now();

        const dayItems = await aiTripPlannerService.generateDayItinerary(
          destination,
          day,
          days,
          interests,
          previousPlaces
        );

        // Track places to avoid duplicates
        previousPlaces.push(...dayItems.map(item => item.location));

        const dayDuration = Date.now() - dayStart;
        console.log(`⏱️ [${day}/${days}] Completed in ${dayDuration}ms with ${dayItems.length} items`);

        allItems.push(...dayItems);

        // Send day result to frontend
        const dayData = {
          day,
          totalDays: days,
          items: dayItems,
          completedDays: day,
          totalItems: allItems.length
        };

        res.write(`data: ${JSON.stringify(dayData)}\n\n`);
        console.log(`📤 [${day}/${days}] Sent ${dayItems.length} items to client`);

      } catch (dayError: unknown) {
        const message = dayError instanceof Error ? dayError.message : 'Unknown day generation error';
        console.error(`❌ [${day}/${days}] Error generating day:`, dayError);
        res.write(`data: ${JSON.stringify({ error: `Failed to generate day ${day}: ${message}`, day })}\n\n`);
      }
    }

    // Send completion signal
    const finalData = {
      complete: true,
      totalDays: days,
      totalItems: allItems.length,
      itinerary: allItems
    };
    res.write(`data: ${JSON.stringify(finalData)}\n\n`);
    console.log(`✅ Progressive generation complete: ${allItems.length} total items across ${days} days`);

    res.end();
  } catch (error: unknown) {
    console.error('❌ Progressive generation error:', error);
    if (!res.headersSent) {
      return sendRouteError(res, error, 'Failed to generate progressive trip plan');
    }
    const message = error instanceof Error ? error.message : 'Failed to generate progressive trip plan';
    res.write(`data: ${JSON.stringify({ error: message, fatal: true })}\n\n`);
    return res.end();
  }
});

/**
 * POST /api/trip/refine
 * Refine an existing itinerary based on user feedback
 */
app.post('/api/trip/refine', async (req: Request, res: Response) => {
  try {
    const { currentItinerary, destination, userFeedback, days } = tripRefinementInputSchema.parse({
      ...req.body,
      days: req.body.days ?? inferDaysFromItinerary(req.body.currentItinerary),
    });

    console.log(`🔄 Refining itinerary for ${destination} based on feedback`);

    const result = await aiTripPlannerService.refineItinerary(
      currentItinerary,
      destination,
      userFeedback,
      days
    );

    res.json(result);
  } catch (error: unknown) {
    console.error('Error refining itinerary:', error);
    return sendRouteError(res, error, 'Failed to refine itinerary');
  }
});

/**
 * GET /api/trip/recommendations
 * Get location-specific recommendations
 */
app.get('/api/trip/recommendations', async (req: Request, res: Response) => {
  try {
    const { location, type } = recommendationsQuerySchema.parse(req.query);

    console.log(`💡 Getting ${type} recommendations for ${location}`);

    const recommendations = await aiTripPlannerService.getLocationRecommendations(
      location,
      type
    );

    res.json({ recommendations });
  } catch (error: unknown) {
    console.error('Error getting recommendations:', error);
    return sendRouteError(res, error, 'Failed to get recommendations');
  }
});

// ============================================

const inferDaysFromItinerary = (currentItinerary: unknown): number => {
  if (!Array.isArray(currentItinerary) || currentItinerary.length === 0) {
    return 1;
  }

  const maxDayIndex = currentItinerary.reduce((max, item) => {
    if (typeof item === 'object' && item !== null && typeof (item as { dayIndex?: unknown }).dayIndex === 'number') {
      return Math.max(max, (item as { dayIndex: number }).dayIndex);
    }
    return max;
  }, 0);

  return maxDayIndex + 1;
};

// 404 handler
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: 'Route not found' });
});

// Error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  void _next;
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    details: config.NODE_ENV === 'development' ? err.message : undefined,
  });
});

export default app;
