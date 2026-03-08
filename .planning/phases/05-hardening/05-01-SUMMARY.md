---
phase: 05-hardening
plan: 01
subsystem: pipeline
tags: [multi-site, config, zod, pipeline, scheduler, websocket]

# Dependency graph
requires:
  - phase: 02-data-pipeline
    provides: "Pipeline with scheduler, WebSocket listener, and collectors"
  - phase: 01-foundation
    provides: "Zod config schema and UniFi client"
provides:
  - "Optional unifi.sites array in config schema"
  - "getEffectiveSites() helper for site resolution"
  - "Per-site pipeline instances with isolated schedulers and WebSocket listeners"
  - "Shared UniFi client and metrics registry across all site pipelines"
affects: [05-hardening, intelligence, metrics]

# Tech tracking
tech-stack:
  added: []
  patterns: ["Per-site pipeline isolation with shared resources", "getEffectiveSites fallback pattern"]

key-files:
  created:
    - src/config/__tests__/multi-site.test.ts
    - src/pipeline/__tests__/multi-site-pipeline.test.ts
  modified:
    - src/config/schema.ts
    - src/pipeline/pipeline.ts
    - src/index.ts

key-decisions:
  - "Keep unifi.site for backward compat; add optional unifi.sites array with precedence"
  - "Per-site pipeline isolation: each site gets own scheduler, collectors, WebSocket listener"
  - "Shared resources: single UniFi client connection and metrics registry across all sites"

patterns-established:
  - "getEffectiveSites: sites array takes precedence over single site, empty array falls back to [site]"
  - "createSitePipeline: extract per-site setup into helper for clean multi-site loop"

requirements-completed: [OPS-02]

# Metrics
duration: 3min
completed: 2026-03-08
---

# Phase 5 Plan 1: Multi-Site Support Summary

**Optional unifi.sites config array with per-site pipeline isolation sharing one UniFi client and metrics registry**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-08T14:53:43Z
- **Completed:** 2026-03-08T14:56:48Z
- **Tasks:** 2
- **Files modified:** 5

## Accomplishments
- Config schema accepts optional `unifi.sites` array with backward-compatible fallback to `[unifi.site]`
- Pipeline creates isolated scheduler and WebSocket listener per site while sharing client connection
- Full TDD coverage: 5 config tests + 7 pipeline tests, all passing alongside 13 existing pipeline tests

## Task Commits

Each task was committed atomically:

1. **Task 1: Extend config schema with multi-site support** - TDD
   - `eb26e6f` (test: failing tests for config resolution)
   - `73be6c5` (feat: add sites array and getEffectiveSites helper)
2. **Task 2: Refactor pipeline for per-site instances** - TDD
   - `a591849` (test: failing tests for multi-site pipeline isolation)
   - `1bb7c2e` (feat: refactor pipeline with createSitePipeline helper)

_TDD tasks have RED then GREEN commits._

## Files Created/Modified
- `src/config/schema.ts` - Added optional `sites` array to UnifiSchema; exported `getEffectiveSites()` helper
- `src/config/__tests__/multi-site.test.ts` - 5 tests for site resolution logic
- `src/pipeline/pipeline.ts` - Extracted `createSitePipeline` helper; loop over effective sites; aggregate status
- `src/pipeline/__tests__/multi-site-pipeline.test.ts` - 7 tests for multi-site pipeline behavior
- `src/index.ts` - Startup log now includes site list

## Decisions Made
- Keep `unifi.site` as primary field for backward compatibility; `unifi.sites` array is optional and takes precedence when non-empty
- Per-site pipeline isolation: each site gets its own scheduler, collectors, event router, event buffer, and WebSocket listener
- Shared resources: single UniFi client (one auth session) and one metrics registry across all site pipelines
- Empty `sites: []` array falls back to `[site]` to handle misconfiguration gracefully

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

Pre-existing test failure in `src/db/__tests__/schema.test.ts` (table count assertion) -- unrelated to this plan's changes. Logged to `deferred-items.md`.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Multi-site config and pipeline isolation complete
- Ready for 05-02 (self-health metrics) and 05-03 (graceful degradation)
- Intelligence agent may need per-site analysis scope in future plans

## Self-Check: PASSED

All 5 files verified present. All 4 commit hashes verified in git log.

---
*Phase: 05-hardening*
*Completed: 2026-03-08*
