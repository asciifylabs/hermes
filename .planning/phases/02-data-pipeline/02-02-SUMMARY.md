---
phase: 02-data-pipeline
plan: 02
subsystem: websocket, scheduler
tags: [ws, websocket, tough-cookie, event-buffer, event-router, scheduler, exponential-backoff, zod]

requires:
  - phase: 01-foundation
    provides: UnifiClient with tough-cookie CookieJar, pino logging, Zod schemas with passthrough
provides:
  - WebSocket event types (UnifiEvent, critical/informational key constants)
  - EventBuffer ring buffer for disconnection resilience
  - EventRouter with per-key and onCritical dispatch with error isolation
  - WebSocket listener with cookie auth, exponential backoff reconnection, auth refresh
  - Tiered polling scheduler with independent collector intervals and error isolation
affects: [02-data-pipeline, 03-intelligence]

tech-stack:
  added: [ws, "@types/ws"]
  patterns: [event-router-dispatch, ring-buffer, exponential-backoff-reconnect, tiered-scheduler]

key-files:
  created:
    - src/websocket/types.ts
    - src/websocket/event-buffer.ts
    - src/websocket/event-router.ts
    - src/websocket/listener.ts
    - src/scheduler/scheduler.ts
    - src/websocket/__tests__/event-buffer.test.ts
    - src/websocket/__tests__/event-router.test.ts
    - src/websocket/__tests__/listener.test.ts
    - src/scheduler/__tests__/scheduler.test.ts
  modified:
    - package.json
    - package-lock.json

key-decisions:
  - "WebSocket listener accepts raw dependencies (host, port, cookieJar) rather than full UnifiClient for decoupling"
  - "refreshAuth callback called before every reconnect attempt to avoid stale cookie pitfall"
  - "EventRouter uses onCritical() to bulk-register handler for all critical event keys"
  - "Scheduler uses fire-and-forget with error isolation per collector (no Promise chain blocking)"

patterns-established:
  - "Event dispatch: createEventRouter() factory with on(key, handler) and onCritical(handler)"
  - "Ring buffer: EventBuffer with configurable maxSize, push/drain lifecycle"
  - "WebSocket reconnect: exponential backoff with auth refresh before each attempt"
  - "Scheduler: immediate run + setInterval per collector with independent error isolation"

requirements-completed: [RT-01, RT-02, RT-03, RT-04, RT-05]

duration: 5min
completed: 2026-03-08
---

# Phase 02 Plan 02: Real-time Events and Scheduler Summary

**WebSocket listener with cookie auth and exponential backoff reconnection, event buffer/router, and tiered polling scheduler with independent collector intervals**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-08T13:26:48Z
- **Completed:** 2026-03-08T13:31:19Z
- **Tasks:** 3
- **Files modified:** 11

## Accomplishments
- WebSocket listener connects to UniFi event stream using session cookies from tough-cookie jar, with configurable exponential backoff reconnection (1s to 60s default)
- Event router dispatches WebSocket events to registered handlers with error isolation; onCritical bulk-registers for all critical event keys (device down, IDS alerts)
- Ring buffer stores events during disconnections with configurable max size cap (default 1000)
- Tiered scheduler runs collectors on independent intervals with immediate first run and error isolation per collector
- 31 tests across 4 test files with full TDD workflow

## Task Commits

Each task was committed atomically:

1. **Task 1: WebSocket event types, event buffer, and event router** - `a819676` (feat)
2. **Task 2: WebSocket listener with cookie auth and exponential backoff** - `5eeed69` (feat)
3. **Task 3: Tiered polling scheduler** - `2f1cff2` (feat)

_All tasks followed TDD: RED (failing tests) then GREEN (implementation)._

## Files Created/Modified
- `src/websocket/types.ts` - UnifiEvent Zod schema, critical/informational event key constants, EventHandler type
- `src/websocket/event-buffer.ts` - Ring buffer with configurable maxSize, push/drain lifecycle
- `src/websocket/event-router.ts` - Event router with on(), onCritical(), route() with error isolation
- `src/websocket/listener.ts` - WebSocket client with cookie auth, message parsing, exponential backoff reconnection, auth refresh
- `src/scheduler/scheduler.ts` - Tiered interval scheduler with immediate run, independent error isolation, runAll()
- `src/websocket/__tests__/event-buffer.test.ts` - 6 tests for buffer operations
- `src/websocket/__tests__/event-router.test.ts` - 8 tests for routing and error handling
- `src/websocket/__tests__/listener.test.ts` - 10 tests for WebSocket lifecycle and reconnection
- `src/scheduler/__tests__/scheduler.test.ts` - 7 tests for scheduler timing and error isolation
- `package.json` - Added ws dependency
- `package-lock.json` - Updated lockfile

## Decisions Made
- WebSocket listener accepts raw dependencies (host, port, apiPrefix, site, cookieJar) rather than the full UnifiClient, enabling decoupled testing and use
- refreshAuth callback is called before every reconnect attempt per the research pitfall about stale cookie sessions
- EventRouter uses vi.hoisted() pattern for ws mock in vitest to handle ESM module mocking correctly
- Scheduler fires collectors immediately on start() with fire-and-forget pattern, not awaiting initial run

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- vitest ws mock required vi.hoisted() pattern to avoid "cannot access before initialization" errors with ESM module hoisting -- resolved by using async mock factory with dynamic import of node:events

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- WebSocket infrastructure ready for integration with UnifiClient cookie jar
- Scheduler ready to orchestrate all Phase 2 collectors (devices, clients, RF, etc.)
- EventRouter ready for critical event handler registration (alerts, notifications)

---
*Phase: 02-data-pipeline*
*Completed: 2026-03-08*
