---
phase: 02-data-pipeline
plan: 05
subsystem: pipeline
tags: [pipeline, orchestration, entry-point, graceful-shutdown, event-driven]

requires:
  - phase: 02-data-pipeline
    provides: All 8 collectors (Plans 01+03), scheduler and WebSocket listener (Plan 02), Prometheus metrics (Plan 04)
  - phase: 01-foundation
    provides: UnifiClient, config schema, pino logging
provides:
  - Pipeline orchestrator wiring scheduler.onResult to metricsUpdater.update()
  - WebSocket critical event handler triggering scheduler.runAll()
  - Config-driven collector interval overrides via withInterval() helper
  - Agent entry point (src/index.ts) with SIGINT/SIGTERM graceful shutdown
affects: [03-intelligence, 04-interfaces, 05-hardening]

tech-stack:
  added: []
  patterns: [pipeline-orchestration, withInterval-override, graceful-shutdown]

key-files:
  created:
    - src/pipeline/pipeline.ts
    - src/pipeline/__tests__/pipeline.test.ts
    - src/index.ts
  modified: []

key-decisions:
  - "Pipeline creates a silent pino logger if none provided, avoiding null checks throughout"
  - "withInterval() helper wraps collectors to override intervalMs from config without modifying collector internals"
  - "Cookie jar extracted from axios defaults for WebSocket listener decoupling"
  - "refreshAuth callback uses client.get on stat/health endpoint to trigger cookie refresh"

patterns-established:
  - "Pipeline pattern: createPipeline(config, logger) factory with start()/stop()/status interface"
  - "Interval override: withInterval(collector, ms) returns new Collector with overridden intervalMs"
  - "Entry point pattern: main() with process signal handlers and .catch() at module level"

requirements-completed: [RT-01, RT-02, RT-03, METR-01]

duration: 3min
completed: 2026-03-08
---

# Phase 2 Plan 5: Pipeline Integration Summary

**Pipeline orchestrator wiring all 8 collectors through scheduler to Prometheus metrics with WebSocket event-driven immediate collection and graceful shutdown entry point**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-08T13:39:52Z
- **Completed:** 2026-03-08T13:43:13Z
- **Tasks:** 2
- **Files modified:** 3

## Accomplishments
- Pipeline orchestrator wires scheduler.onResult to metricsUpdater.update() for end-to-end collector-to-Prometheus flow
- WebSocket critical events (device down, IDS alerts) trigger scheduler.runAll() for immediate data refresh
- All 8 collectors instantiated with config-driven interval overrides (fast/medium/slow/rare tiers)
- Startup sequence enforces correct ordering: connect -> metrics server -> scheduler -> websocket
- Shutdown sequence reverses cleanly: websocket -> scheduler -> metrics server
- Agent entry point (src/index.ts) with SIGINT/SIGTERM graceful shutdown handlers
- 13 tests with full mock isolation covering lifecycle, wiring, and config overrides

## Task Commits

Each task was committed atomically:

1. **Task 1: Pipeline orchestrator wiring all subsystems** - `040183c` (test), `e6b5a03` (feat)
2. **Task 2: Agent entry point with graceful shutdown** - `266def1` (feat)

_Task 1 followed TDD: RED (failing tests) then GREEN (implementation)._

## Files Created/Modified
- `src/pipeline/pipeline.ts` - Pipeline orchestrator with createPipeline(), start(), stop(), status
- `src/pipeline/__tests__/pipeline.test.ts` - 13 tests covering subsystem wiring and lifecycle
- `src/index.ts` - Agent entry point with config loading, pipeline creation, and signal handlers

## Decisions Made
- Pipeline creates a silent pino logger when none provided to avoid null checks throughout the codebase
- withInterval() helper creates a new Collector object overriding intervalMs rather than mutating the original
- Cookie jar is extracted from axios.defaults.jar for passing to WebSocket listener, maintaining decoupling
- refreshAuth callback hits stat/health endpoint to trigger cookie refresh before WebSocket reconnect

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Full data pipeline is now runnable end-to-end: `npx tsx src/index.ts`
- Collector results flow through scheduler -> metricsUpdater -> Prometheus /metrics endpoint
- WebSocket events trigger immediate collection for real-time responsiveness
- Phase 2 complete -- ready for Phase 3 (Intelligence) to consume collected data

## Self-Check: PASSED

All 3 files verified present. All 3 task commits verified (040183c, e6b5a03, 266def1). 13/13 tests passing.

---
*Phase: 02-data-pipeline*
*Completed: 2026-03-08*
