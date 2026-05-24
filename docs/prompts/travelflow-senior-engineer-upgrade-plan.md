# TravelFlow Senior Engineer Upgrade Plan

Reviewed on 2026-05-24 from the local codebase.

## Executive Verdict

TravelFlow already has enough surface area to become a strong portfolio project: React, TypeScript, Node, Firebase, maps, PWA, AI itinerary generation, PDF export, expenses, and trip persistence.

Right now it still reads like a prototype because the architecture is not yet defensible:

- The README says the app uses Gemini, but [backend/src/services/AITripPlannerService.ts](../../backend/src/services/AITripPlannerService.ts) calls a Hugging Face Gradio Space at `https://m-ric-ai-travel-planner.hf.space`.
- The backend parses free-form markdown into itinerary objects instead of asking the model for strict JSON and validating it.
- [frontend/src/App.tsx](../../frontend/src/App.tsx) is doing too much: auth, trip creation, AI streaming, map state, forms, modals, translation, PDF export, and business logic are all mixed together.
- The backend does not verify Firebase auth tokens before serving trip AI endpoints.
- There is almost no automated test surface beyond TypeScript compilation and lint scripts.
- Location, weather, exchange rate, and translation calls are scattered client-side, which makes caching, rate limiting, privacy, reliability, and observability weak.

The path to a top-tier CV/GitHub project is not "more flashy features." The path is to make this a production-grade AI travel planning system with clear architecture, verified AI outputs, real data grounding, observability, security, tests, and a polished product story.

## Model And Provider Recommendation

### Is the current free Hugging Face model good?

It is good enough for a demo. It is not good enough as the core of a serious portfolio system.

The current app integrates a third-party Hugging Face Space, not a direct model API. The Space is public and currently running, but its implementation can change outside your control. The Space source currently sets `repo_id = "Qwen/Qwen3-32B"`, while the Space UI text still says it is based on Llama-3-70B-Instruct. That mismatch is a reliability warning.

Qwen3-32B itself is a strong open model. The model card describes 32.8B parameters, multilingual support, tool/agent capability, and a native 32,768-token context length. The problem is not only model quality. The problem is product reliability: third-party Space uptime, hidden queueing, no application-specific schema guarantee, no travel-data grounding, no SLA, no version pinning, and fragile markdown parsing.

Recommendation: keep the current Hugging Face Space only as a fallback adapter or demo mode. Do not make it the flagship architecture.

### Better free or free-tier options

Use a provider abstraction so the project can switch models without rewriting the app:

```ts
interface LlmProvider {
  generateItinerary(input: TripPlanningInput): AsyncIterable<TripPlanningEvent>;
  refineItinerary(input: TripRefinementInput): Promise<TripPlan>;
}
```

Recommended default stack:

1. Primary: Gemini 2.5 Flash or Gemini 2.5 Flash-Lite through Google AI Studio.
   - Best fit for this project because Gemini supports structured JSON output, multimodal expansion later, and free-tier Google Search/Maps grounding quotas on supported models.
   - Use strict JSON schema and validate with Zod before saving.

2. Fallback: Groq `llama-3.3-70b-versatile` or `meta-llama/llama-4-scout-17b-16e-instruct`.
   - Good free developer option for fast text generation.
   - Use your own place/search/routing tools because Groq model calls alone do not solve factual travel freshness.

3. Optional: Hugging Face Inference Providers with Qwen3-32B, DeepSeek, or other open models.
   - Good for showing provider-agnostic engineering.
   - Free HF routed credits are small, so this is better as optional/fallback unless you bring a provider key or buy credits.

For a FAANG/top-tech portfolio, the impressive part is not "I used model X." The impressive part is "I built a provider-agnostic, evaluated, observable, secure AI workflow that can swap models, validate outputs, ground facts, and degrade gracefully."

## Target Project Identity

Position the project as:

> TravelFlow is an AI-native collaborative travel planning platform that turns user constraints into grounded, editable, route-aware itineraries with live maps, budget sharing, offline support, and verifiable AI output quality.

That is much stronger than:

> A React app that calls an AI model to write an itinerary.

## Architecture To Build

### Backend Modules

Create a backend architecture like this:

```text
backend/src/
  app.ts
  config/
    env.ts
  modules/
    auth/
      firebaseAuthMiddleware.ts
    ai/
      LlmProvider.ts
      GeminiProvider.ts
      GroqProvider.ts
      HuggingFaceProvider.ts
      schemas.ts
      itineraryPlanner.ts
      itineraryEvaluator.ts
    places/
      PlaceProvider.ts
      GooglePlacesProvider.ts
      OpenMeteoGeocoderProvider.ts
      NominatimProvider.ts
      placeCache.ts
    routing/
      RouteProvider.ts
      OsrmProvider.ts
      routeOptimizer.ts
    trips/
      tripRoutes.ts
      tripRepository.ts
    observability/
      logger.ts
      requestId.ts
```

### Frontend Modules

Break the large app file into feature areas:

```text
frontend/src/
  app/
    AppShell.tsx
    routes.tsx
  features/
    auth/
    trips/
    itinerary/
    wallet/
    map/
    ai-planner/
    export/
  shared/
    api/
    components/
    hooks/
    types/
```

This will make the codebase look like a real product rather than a single-file prototype.

## AI Planning Pipeline

Replace "prompt once and parse markdown" with a multi-stage pipeline:

1. Preference extraction
   - Convert the user request into structured constraints: destination, dates, pace, budget, food preferences, mobility, interests, start location, avoid list, must-visit list.

2. Candidate discovery
   - Gather candidate attractions, restaurants, events, neighborhoods, and transport nodes from real providers.
   - Store source URLs/provider metadata and confidence.

3. Feasibility filtering
   - Remove closed places, duplicates, impossible travel times, unsafe timings, and too many activities.

4. Route-aware scheduling
   - Group nearby places.
   - Use route estimates, opening hours, meal windows, and user pace.

5. Itinerary composition
   - Ask the LLM to write the itinerary from validated candidates, not invent from memory.

6. Critic pass
   - Run a second model/schema pass that checks duplicates, timing conflicts, missing meals, invalid coordinates, and unrealistic travel.

7. Save with provenance
   - Every itinerary item should know why it was selected, which source produced it, and whether it has been verified.

## Required Schemas

Add shared Zod schemas and use them on both frontend and backend:

```ts
const ItineraryStopSchema = z.object({
  id: z.string(),
  dayIndex: z.number().int().min(0),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  name: z.string().min(2),
  address: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  category: z.enum(["attraction", "food", "shopping", "nature", "culture", "event", "transport", "rest"]),
  estimatedCost: z.number().nonnegative().optional(),
  currency: z.string().length(3).optional(),
  source: z.object({
    provider: z.string(),
    url: z.string().url().optional(),
    verifiedAt: z.string().datetime().optional(),
  }).optional(),
  notes: z.string(),
});
```

The LLM should never be trusted directly. Model output becomes an untrusted input that must pass schema validation and business validation.

## First 10 PRs

1. Create docs and align README with reality.
   - Fix Gemini/Hugging Face mismatch.
   - Document current architecture and known limitations.

2. Add environment validation.
   - Use Zod for backend env.
   - Fail fast if required variables are missing.
   - Remove hardcoded Firebase fallback config from production paths.

3. Add backend request security.
   - Verify Firebase ID tokens.
   - Add rate limiting.
   - Add request IDs and centralized error handling.

4. Introduce AI provider abstraction.
   - Move current Hugging Face Space logic into `HuggingFaceProvider`.
   - Add `GeminiProvider`.
   - Add provider selection via `AI_PROVIDER=gemini|groq|huggingface`.

5. Replace markdown parsing with structured output.
   - Ask for JSON schema.
   - Validate with Zod.
   - Return typed errors when output is invalid.

6. Add an itinerary evaluator.
   - Check duplicate locations, time conflicts, missing lunch/dinner, invalid coordinates, and too many stops per day.
   - Store evaluation warnings in the response.

7. Move geocoding and weather to backend.
   - Add cache.
   - Add provider-specific rate limits.
   - Add source attribution.

8. Split `App.tsx`.
   - Move AI planner modal/state into `features/ai-planner`.
   - Move map logic into `features/map`.
   - Move wallet logic into `features/wallet`.

9. Add tests.
   - Backend unit tests for schemas/evaluator/providers.
   - API integration tests for trip planning endpoints.
   - Frontend component tests for key workflows.
   - Playwright E2E: login/guest, create trip, AI generation, edit stop, export PDF.

10. Add CI and deploy.
   - GitHub Actions: install, typecheck, lint, test, build.
   - Preview deploy for frontend.
   - Backend deploy to Cloud Run/Fly/Render.
   - Add staging and production env separation.

## Features That Make The Project CV-Worthy

Build these after the foundation:

- Route-aware day planning with conflict detection.
- "Why this plan?" explanations per stop.
- AI revision as diffs instead of regenerating everything.
- Collaborative trips with share links and permissions.
- Offline-first PWA mode with sync conflict handling.
- Calendar export with `.ics`.
- Budget splitting with currencies, settlements, and exchange-rate snapshots.
- Place verification status and source links.
- User preference memory with privacy controls.
- Evaluation dashboard showing itinerary quality over time.
- Observability dashboard: generation latency, model failures, validation failures, cache hit rate.

## Engineering Quality Bar

Minimum bar before calling this "senior-level":

- `npm run build` passes in frontend and backend.
- `npm run lint` passes.
- Backend has real input validation on every route.
- AI outputs are schema-validated.
- Errors are typed and user-safe.
- Firebase auth is enforced on protected backend routes.
- Firestore rules are documented and tested.
- External API calls have timeouts, retries, and rate-limit handling.
- CI runs on every PR.
- README has architecture, setup, screenshots, live demo, test status, and design decisions.
- At least one ADR explains why you chose Gemini/Groq/HF and how provider fallback works.

## LLM Prompts To Use While Building

### Architecture Review Prompt

```text
You are a principal full-stack engineer reviewing TravelFlow.

Goal: turn this from a prototype into a production-grade AI travel planning portfolio project.

Review the current diff and identify:
1. architectural coupling,
2. missing validation,
3. security risks,
4. unreliable external API usage,
5. test gaps,
6. changes that would most improve maintainability.

Prioritize findings by severity. Give file-level recommendations and avoid unrelated rewrites.
```

### AI Itinerary Schema Prompt

```text
You are a travel planning engine. Produce only JSON matching the provided schema.

Inputs:
- destination
- trip dates
- number of travelers
- budget
- interests
- dietary restrictions
- mobility constraints
- candidate places with source metadata
- route time estimates

Rules:
- Use only provided candidate places unless explicitly allowed to suggest alternatives.
- Do not invent opening hours, prices, addresses, or coordinates.
- Avoid duplicate places.
- Keep travel times realistic.
- Include lunch and dinner unless the user says otherwise.
- Prefer clustered routes to reduce backtracking.
- Return validationWarnings if a constraint cannot be satisfied.
```

### Code Review Prompt

```text
Act as a strict senior engineer doing a production-readiness review.

Focus only on bugs, regressions, security risks, data consistency, observability, and missing tests.
Return findings first, ordered by severity, with file and line references.
Do not summarize the code unless there are no findings.
```

### Test Generation Prompt

```text
Generate focused tests for this TravelFlow module.

Cover:
- happy path,
- invalid input,
- provider timeout,
- model returns invalid JSON,
- duplicate places,
- impossible schedule,
- auth missing or invalid,
- cache hit and miss.

Keep tests deterministic. Mock external network calls.
```

### CV Bullet Prompt

```text
Convert this implementation into 3 resume bullets for FAANG/top-tech applications.

Each bullet must include:
- engineering problem,
- technical approach,
- measurable result or credible metric,
- technologies used.

Avoid generic words like "built an app." Make it sound like production engineering.
```

## Example CV Bullets To Aim For

- Built a provider-agnostic AI itinerary generation platform in TypeScript with Gemini, Groq, and Hugging Face adapters, strict Zod schema validation, streaming generation, and graceful fallback for model/provider failures.
- Designed a route-aware travel planning pipeline that combines LLM reasoning with geocoding, weather, map, and schedule constraints, reducing duplicate stops and impossible travel plans through automated itinerary evaluation.
- Shipped a production-style React/Firebase PWA with authenticated trip sync, offline guest mode, collaborative expense tracking, map visualization, PDF/ICS exports, CI, E2E tests, and deployment documentation.

## Source Notes

- Current Hugging Face Space: https://huggingface.co/spaces/m-ric/ai-travel-planner
- Space implementation shows `Qwen/Qwen3-32B`: https://huggingface.co/spaces/m-ric/ai-travel-planner/blob/main/app.py
- Qwen3-32B model card: https://huggingface.co/Qwen/Qwen3-32B
- Hugging Face Inference Providers pricing/free credits: https://huggingface.co/docs/inference-providers/en/pricing
- Gemini pricing and free-tier model details: https://ai.google.dev/gemini-api/docs/pricing
- Gemini structured output docs: https://ai.google.dev/gemini-api/docs/structured-output
- Groq free-plan rate limits: https://console.groq.com/docs/rate-limits
- Nominatim usage policy: https://operations.osmfoundation.org/policies/nominatim/
