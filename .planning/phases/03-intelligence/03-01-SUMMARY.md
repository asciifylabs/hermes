---
phase: 03-intelligence
plan: 01
subsystem: intelligence
tags: [baseline, anomaly-detection, z-score, topology, sqlite]

requires:
  - phase: 01-foundation
    provides: "SQLite schema with baselines, anomalies, devices, telemetry_hourly, telemetry_raw tables"
provides:
  - "Baseline engine: computeBaselines, getBaseline, isObservationComplete, computeHourOfWeek"
  - "Anomaly detector: detectAnomalies with z-score and severity classification"
  - "Topology tracker: detectTopologyChanges for device add/remove/change detection"
  - "Anomaly lifecycle: recordAnomaly, resolveAnomaly, suppressAnomaly, isAnomalySuppressed"
affects: [03-intelligence, 04-interfaces]

tech-stack:
  added: []
  patterns:
    - "Population stddev for baseline variance calculation"
    - "ISO 8601 strftime format in SQLite time comparisons"
    - "Map-based grouping for hour_of_week aggregation"

key-files:
  created:
    - src/baseline/types.ts
    - src/baseline/engine.ts
    - src/baseline/__tests__/engine.test.ts
    - src/anomaly/detector.ts
    - src/anomaly/tracker.ts
    - src/anomaly/__tests__/detector.test.ts
    - src/anomaly/__tests__/tracker.test.ts
  modified: []

key-decisions:
  - "Full recompute from telemetry_hourly (not incremental) for baseline simplicity and idempotency"
  - "ISO 8601 strftime format in SQLite WHERE clause to match project timestamp convention"
  - "Population stddev (not sample stddev) since we compute over all observed values"

patterns-established:
  - "hour_of_week 0-167 slot mapping: getUTCDay()*24 + getUTCHours()"
  - "Z-score anomaly detection: |actual-expected|/stddev with configurable threshold"
  - "Topology diff via Map lookups comparing DB snapshot against current device list"

requirements-completed: [BASE-01, BASE-02, BASE-04, BASE-05, BASE-06, INTL-03]

duration: 4min
completed: 2026-03-08
---

# Phase 3 Plan 1: Baseline Engine and Anomaly Detection Summary

**Baseline engine computing per-device/metric/hour-of-week profiles with z-score anomaly detection and topology change tracking**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-08T14:00:07Z
- **Completed:** 2026-03-08T14:03:39Z
- **Tasks:** 2
- **Files modified:** 7

## Accomplishments
- Baseline engine populates baselines table from telemetry_hourly with avg/stddev/sample_count per 168 hour-of-week slots
- isObservationComplete gates recommendation generation until all baselines have sufficient samples (BASE-06)
- Anomaly detector identifies deviations using z-score against baselines with critical/warning severity
- Topology tracker detects added, removed, and changed devices by diffing current snapshot against DB
- Anomaly lifecycle supports full record/resolve/suppress/check-suppression workflow
- 38 tests passing across all 3 test files

## Task Commits

Each task was committed atomically:

1. **Task 1: Baseline types and engine with observation mode** - `02b7c70` (feat)
2. **Task 2: Anomaly detector and topology/anomaly tracker** - `20c9fcc` (feat)

## Files Created/Modified
- `src/baseline/types.ts` - BaselineProfile, BaselineConfig, BaselineUpdate types
- `src/baseline/engine.ts` - computeHourOfWeek, computeBaselines, getBaseline, isObservationComplete
- `src/baseline/__tests__/engine.test.ts` - 16 tests for baseline computation and observation mode
- `src/anomaly/detector.ts` - detectAnomalies with z-score and severity classification
- `src/anomaly/tracker.ts` - detectTopologyChanges, recordAnomaly, resolveAnomaly, suppressAnomaly, isAnomalySuppressed
- `src/anomaly/__tests__/detector.test.ts` - 9 tests for anomaly detection filtering and severity
- `src/anomaly/__tests__/tracker.test.ts` - 13 tests for topology changes and anomaly lifecycle

## Decisions Made
- Full recompute from telemetry_hourly rather than incremental updates for baseline computation -- simpler and idempotent via ON CONFLICT
- Used ISO 8601 strftime format in SQLite WHERE clause (`strftime('%Y-%m-%dT%H:%M:%SZ', ...)`) to match project timestamp convention
- Population stddev (divide by N, not N-1) since we compute over all observed values, not a sample

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed ISO 8601 timestamp comparison in SQLite**
- **Found during:** Task 2 (Anomaly detector)
- **Issue:** SQLite `datetime('now', '-30 minutes')` returns `YYYY-MM-DD HH:MM:SS` format (space separator), but telemetry_raw timestamps use ISO 8601 `YYYY-MM-DDTHH:MM:SSZ` format (T separator). String comparison failed because T (ASCII 84) > space (ASCII 32), making all timestamps appear "recent".
- **Fix:** Changed to `strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-30 minutes')` to produce matching ISO 8601 format
- **Files modified:** src/anomaly/detector.ts
- **Verification:** "only considers telemetry from last 30 minutes" test now passes
- **Committed in:** 20c9fcc (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** Essential for correctness of time-window filtering. No scope creep.

## Issues Encountered
None beyond the auto-fixed timestamp format issue.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Baseline engine and anomaly detection ready for Claude agent tools in Plan 02
- getBaseline() and detectAnomalies() provide the query interface for tool-handlers
- isObservationComplete() ready for observation-mode gating in the agent

---
*Phase: 03-intelligence*
*Completed: 2026-03-08*
