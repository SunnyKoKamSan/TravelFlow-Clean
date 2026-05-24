# TravelFlow TODO And Work Protocol

Use this file before every substantial TravelFlow task. It is both the working checklist for Codex and the roadmap for turning TravelFlow into a top-tier portfolio project.

Reference project to learn from, not copy blindly:

```text
/Users/sunnyko/Documents/Mobut/mobut-b2c-web
```

## Non-Negotiable Working Rules

- [ ] Start each task on the `dev` branch unless the user explicitly asks for another branch.
- [ ] Run `git status --short --branch` before edits.
- [ ] Do not revert user changes or unrelated dirty files.
- [ ] Read the relevant TravelFlow files before touching them.
- [ ] If the task affects architecture, check this file and [Senior engineer upgrade plan](./prompts/travelflow-senior-engineer-upgrade-plan.md).
- [ ] Prefer small, reviewable PR-style changes over giant rewrites.
- [ ] Keep implementation aligned with existing repo style unless intentionally improving the architecture.
- [ ] Add or update tests when behavior changes.
- [ ] Run the narrowest useful verification before finishing.
- [ ] Update this TODO if the task changes the roadmap or completes a major item.

## Mobut Reference Patterns To Borrow

Mobut is useful as a reference because it shows a larger product shape:

- Service layers instead of direct API calls buried inside views.
- Auth-aware data access functions.
- Server/edge functions as a boundary for sensitive work.
- Shared utilities for CORS, error tracking, and backend clients.
- React Query style async state management.
- CI workflows for build/typecheck/deploy.
- Playwright tests as a real product verification layer.
- Separate app, backend, dashboard, worker, and automation surfaces.

TravelFlow should borrow those product-engineering patterns, not Mobut's domain logic.

## Target Architecture

### Frontend Target

Move toward this shape:

```text
frontend/src/
  app/
    AppShell.tsx
    routes.tsx
    providers.tsx
  features/
    ai-planner/
      components/
      hooks/
      api.ts
      types.ts
    itinerary/
    map/
    wallet/
    trips/
    auth/
    export/
  shared/
    api/
    components/
    hooks/
    lib/
    types/
```

Checklist:

- [ ] Break down [frontend/src/App.tsx](../frontend/src/App.tsx) into feature modules.
- [ ] Move AI planning state and SSE parsing into `features/ai-planner`.
- [ ] Move map marker/geolocation behavior into `features/map`.
- [ ] Move wallet calculations into `features/wallet`.
- [ ] Move trip persistence logic into `features/trips`.
- [ ] Add React Query for server state where it improves reliability.
- [ ] Keep shared UI components small and reusable.
- [ ] Add loading, empty, error, retry, and offline states for all major workflows.

### Backend Target

Move toward this shape:

```text
backend/src/
  app.ts
  config/
    env.ts
  modules/
    auth/
    ai/
    places/
    routing/
    trips/
    observability/
  shared/
    errors.ts
    logger.ts
    validation.ts
```

Checklist:

- [x] Add env validation with Zod.
- [ ] Add Firebase auth verification middleware.
- [ ] Add request IDs and structured logging.
- [ ] Add central error handling with safe public error messages.
- [ ] Add rate limits for public and AI endpoints.
- [x] Move current Hugging Face Gradio logic behind an `LlmProvider`.
- [x] Add `GeminiProvider`.
- [x] Add `GroqProvider` as fallback.
- [ ] Move geocoding, weather, exchange-rate, translation, and routing behind backend services.
- [ ] Cache external API responses.
- [ ] Add provider timeouts, retries, and circuit-breaker behavior.

## AI Product Workflow

Current weakness: TravelFlow asks an AI for text and parses markdown. Senior-level version: TravelFlow runs a verified planning pipeline.

Target flow:

1. User request intake.
   - [ ] Collect destination, dates, start city, travelers, budget, pace, interests, diet, mobility, must-visit, avoid list.

2. Preference extraction.
   - [ ] Normalize user preferences into a typed schema.
   - [ ] Validate dates, day count, and unsupported inputs.

3. Candidate discovery.
   - [ ] Fetch attractions, restaurants, events, neighborhoods, transit hubs.
   - [ ] Store source provider, URL, confidence, and fetched timestamp.

4. Feasibility checks.
   - [ ] Remove impossible, duplicate, closed, or unlocated places.
   - [ ] Respect opening hours, meal windows, and user pace.

5. Route-aware scheduling.
   - [ ] Cluster nearby stops by day.
   - [ ] Estimate travel time.
   - [ ] Detect backtracking and time conflicts.

6. LLM composition.
   - [ ] Generate structured JSON only.
   - [ ] Validate with Zod before saving.
   - [ ] Never trust markdown parsing as the primary path.

7. Critic/evaluator pass.
   - [ ] Check duplicate places.
   - [ ] Check missing lunch/dinner.
   - [ ] Check unrealistic travel.
   - [ ] Check invalid coordinates.
   - [ ] Return warnings instead of silently accepting bad plans.

8. Save and explain.
   - [ ] Save itinerary with provenance.
   - [ ] Show "why this stop" and "verified by" in the UI.
   - [ ] Allow user refinements as diffs, not full destructive regeneration.

## Model Strategy

Do not lock the project to one provider.

- [ ] Primary: Gemini 2.5 Flash or Flash-Lite with structured output.
- [ ] Fallback: Groq `llama-3.3-70b-versatile` or Llama 4 Scout.
- [ ] Optional: Hugging Face Qwen3-32B through Inference Providers or current Space fallback.
- [x] Provider selection via env: `AI_PROVIDER=gemini|groq|huggingface`.
- [x] Record model name, provider, latency, token estimate, and validation status for each generation.
- [ ] Add a small eval set of sample trip prompts and expected quality checks.

## Data And Persistence

- [ ] Decide whether Firebase stays or whether a Supabase-style backend should replace it.
- [ ] If Firebase stays, add and document Firestore rules.
- [ ] Store trips under user ownership only.
- [ ] Add shareable trip permissions: owner, editor, viewer.
- [ ] Add version history for itinerary changes.
- [ ] Store exchange-rate snapshots, not only current rates.
- [ ] Store external place source metadata.
- [ ] Add migration scripts for trip schema changes.

## Security Checklist

- [ ] Remove hardcoded Firebase fallback config from production code paths.
- [ ] Keep all AI and third-party secrets backend-only.
- [ ] Verify auth on backend endpoints.
- [ ] Validate every request body and query parameter.
- [ ] Add CORS allowlist by environment.
- [ ] Add endpoint rate limits and payload limits.
- [ ] Avoid logging secrets, auth tokens, full user prompts, or private trip details.
- [ ] Add dependency audit to CI.

## Testing Checklist

Minimum target:

- [x] Backend unit tests for AI schemas.
- [x] Backend unit tests for itinerary evaluator.
- [ ] Backend tests for provider timeout and fallback.
- [ ] API tests for auth required, invalid input, happy path, provider failure.
- [ ] Frontend tests for plan creation, itinerary editing, wallet math, map empty state.
- [ ] Playwright E2E for guest trip creation, AI plan generation, edit stop, export PDF.
- [ ] Golden eval prompts for AI output quality.

## CI/CD Workflow

Borrow from Mobut's workflow discipline:

- [ ] Add GitHub Actions PR checks.
- [ ] Frontend: `npm ci`, typecheck/build, lint, tests.
- [ ] Backend: `npm ci`, typecheck/build, lint, tests.
- [ ] Cache npm dependencies correctly.
- [ ] Add Playwright job after the app can run in CI.
- [ ] Add preview deployment for frontend.
- [ ] Add backend deployment workflow.
- [ ] Add separate staging and production env variables.

## Product Milestones

### Milestone 1: Honest Baseline

- [ ] README matches actual Hugging Face/Gemini status.
- [ ] Architecture diagram exists.
- [ ] Env examples are correct.
- [ ] Docs explain current limitations.
- [ ] Current app builds locally.

### Milestone 2: Stable AI Core

- [x] Provider abstraction exists.
- [ ] Gemini structured output works.
- [ ] Current HF Space works as fallback.
- [x] Zod validates all AI outputs.
- [x] Evaluator catches bad itineraries.
- [ ] API returns useful, safe errors.

### Milestone 3: Real Travel Intelligence

- [ ] Candidate places are grounded with source metadata.
- [ ] Geocoding and weather run through backend cache.
- [ ] Route-aware scheduling exists.
- [ ] User can refine a plan without losing edits.
- [ ] UI shows verification/warnings clearly.

### Milestone 4: Collaborative Product

- [ ] Share trip with roles.
- [ ] Real-time sync conflict handling.
- [ ] Version history.
- [ ] Expense settlements.
- [ ] Currency snapshots.
- [ ] Offline-friendly PWA behavior.

### Milestone 5: Portfolio-Grade Release

- [ ] CI green.
- [ ] Tests cover critical workflows.
- [ ] Live demo deployed.
- [ ] README has screenshots, architecture, demo link, tech decisions, and metrics.
- [ ] GitHub issues/PRs show a professional development history.
- [ ] CV bullets are measurable and engineering-focused.

## Suggested Weekly Workflow For You

### Week 1: Clean The Foundation

- [ ] Fix docs and README truthfulness.
- [ ] Add env validation.
- [ ] Remove hardcoded secrets/fallbacks.
- [ ] Add backend auth middleware.
- [ ] Add CI for build/typecheck.

### Week 2: Make AI Serious

- [ ] Add AI provider interface.
- [ ] Implement Gemini structured JSON.
- [ ] Keep current Hugging Face Space as fallback.
- [ ] Add Zod schemas.
- [ ] Add itinerary evaluator.

### Week 3: Refactor Frontend Into Product Modules

- [ ] Split `App.tsx`.
- [ ] Add dedicated AI planner feature.
- [ ] Add dedicated map feature.
- [ ] Add dedicated wallet feature.
- [ ] Improve loading/error/retry states.

### Week 4: Grounding And Routing

- [ ] Move external data calls to backend.
- [ ] Add caching.
- [ ] Add place source metadata.
- [ ] Add route-aware scheduling.
- [ ] Add conflict warnings.

### Week 5: Collaboration And Offline Polish

- [ ] Add sharing roles.
- [ ] Add edit history.
- [ ] Improve guest/offline behavior.
- [ ] Add PDF and calendar export polish.
- [ ] Add sync conflict handling.

### Week 6: Release And CV Packaging

- [ ] Add Playwright E2E.
- [ ] Deploy frontend/backend.
- [ ] Add observability.
- [ ] Record demo video/GIF.
- [ ] Write final README and CV bullets.

## Definition Of Done For Future Tasks

A task is not done until:

- [ ] Code/docs match the requested behavior.
- [ ] No unrelated user changes were reverted.
- [ ] The smallest useful verification was run or a reason is documented.
- [ ] New architecture follows this TODO or explicitly updates it.
- [ ] Final answer states changed files and verification status.

## Progress Log

### 2026-05-24

- Added backend Zod environment validation and `AI_PROVIDER` selection.
- Added `LlmProvider` boundary with Hugging Face, Gemini, and Groq adapters.
- Kept Hugging Face Space as default provider to preserve current behavior without new keys.
- Added backend AI schemas and itinerary evaluator warnings.
- Added backend unit tests for schemas/evaluator.
- Added route-level request validation for AI trip endpoints.
