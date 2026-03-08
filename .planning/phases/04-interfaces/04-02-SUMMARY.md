---
phase: 04-interfaces
plan: 02
subsystem: api
tags: [webhooks, sse, event-bus, hmac, server-sent-events, real-time]

requires:
  - phase: 04-interfaces
    provides: "Fastify REST API server with Zod type provider and route plugin pattern"
  - phase: 01-foundation
    provides: "SQLite database with schema.ts createTables()"
provides:
  - "Internal EventBus pub/sub for bridging pipeline events to SSE and webhooks"
  - "Webhook CRUD endpoints (POST/GET/DELETE /api/webhooks)"
  - "HMAC-SHA256 signed webhook dispatch with delivery tracking"
  - "SSE endpoint (GET /api/events) for real-time dashboard updates"
  - "webhooks and webhook_deliveries DB tables"
affects: [04-03-dashboard, 04-04-sse, 05-hardening]

tech-stack:
  added: []
  patterns: [event-bus-pub-sub, hmac-webhook-signing, raw-sse-streaming, injectable-fetch-for-testing]

key-files:
  created:
    - src/api/event-bus.ts
    - src/api/webhook-dispatcher.ts
    - src/api/routes/webhooks.ts
    - src/api/routes/events.ts
    - src/api/__tests__/webhooks.test.ts
    - src/api/__tests__/webhook-dispatcher.test.ts
    - src/api/__tests__/events.test.ts
  modified:
    - src/db/schema.ts
    - src/api/server.ts

key-decisions:
  - "Raw reply streaming for SSE instead of @fastify/sse plugin -- simpler, no extra dependency"
  - "Injectable fetch parameter on WebhookDispatcher for deterministic testing without network"
  - "SQLite LIKE query for webhook event type filtering instead of JSON functions for broader compatibility"
  - "EventBus uses Set<EventHandler> for O(1) subscribe/unsubscribe"

patterns-established:
  - "EventBus pattern: createEventBus() returns {on, emit} with unsubscribe closures"
  - "Webhook dispatcher pattern: subscribe to event bus, query matching webhooks, fire-and-forget with delivery recording"
  - "SSE streaming: raw reply.raw.writeHead + write with req.raw.on('close') for cleanup"
  - "Real HTTP server tests for SSE endpoints (inject() cannot handle streaming responses)"

requirements-completed: [API-04, DASH-04]

duration: 4min
completed: 2026-03-08
---

# Phase 4 Plan 2: Webhooks and SSE Events Summary

**Webhook CRUD with HMAC-SHA256 dispatch, SSE live-event streaming, and internal EventBus bridging pipeline events to external consumers**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-08T14:36:07Z
- **Completed:** 2026-03-08T14:40:06Z
- **Tasks:** 2
- **Files modified:** 9

## Accomplishments
- Internal EventBus pub/sub with typed emit/on/unsubscribe for bridging pipeline events
- Webhook CRUD endpoints: POST creates with auto-generated secret, GET lists without exposing secrets, DELETE removes
- WebhookDispatcher sends HMAC-SHA256 signed POST requests and records delivery attempts in SQLite
- SSE endpoint streams real-time events with proper Content-Type, Cache-Control, and client disconnect cleanup
- 16 new tests (7 webhook CRUD, 6 dispatcher/event-bus, 3 SSE) all passing

## Task Commits

Each task was committed atomically:

1. **Task 1: Create event bus, webhook tables, webhook dispatcher, and webhook routes**
   - `4810b9d` (test) - Failing tests for webhooks and event bus
   - `796b841` (feat) - Implement event bus, webhook dispatcher, and webhook CRUD routes
2. **Task 2: Create SSE events endpoint and wire event bus into server**
   - `340b521` (test) - Failing tests for SSE events endpoint
   - `fe7f124` (feat) - Implement SSE events endpoint and wire event bus into server

## Files Created/Modified
- `src/api/event-bus.ts` - Internal pub/sub with typed EventData, EventHandler, and EventBus interfaces
- `src/api/webhook-dispatcher.ts` - HMAC-SHA256 signing, delivery tracking, event-type filtering
- `src/api/routes/webhooks.ts` - POST/GET/DELETE /api/webhooks with Zod validation
- `src/api/routes/events.ts` - GET /api/events SSE endpoint with raw reply streaming
- `src/db/schema.ts` - Added webhooks and webhook_deliveries tables
- `src/api/server.ts` - Wired EventBus, WebhookDispatcher, and new route plugins
- `src/api/__tests__/webhooks.test.ts` - 7 tests for webhook CRUD operations
- `src/api/__tests__/webhook-dispatcher.test.ts` - 6 tests for event bus and dispatcher
- `src/api/__tests__/events.test.ts` - 3 tests for SSE endpoint

## Decisions Made
- Used raw `reply.raw.writeHead/write` for SSE instead of `@fastify/sse` plugin to avoid an extra dependency and plugin compatibility concerns
- Made `fetch` injectable in WebhookDispatcher via options parameter for deterministic testing without network calls
- Used SQLite `LIKE '%"event_type"%'` for webhook event filtering rather than JSON functions for broader SQLite version compatibility
- Used real HTTP server (not inject) for SSE tests since Fastify inject() waits for response end and cannot handle streaming

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Event bus ready for dashboard SSE consumption (Plan 03/04)
- Webhook system ready for external integrations (Slack, Discord, Home Assistant)
- Server wires EventBus and WebhookDispatcher automatically on startup

---
*Phase: 04-interfaces*
*Completed: 2026-03-08*
