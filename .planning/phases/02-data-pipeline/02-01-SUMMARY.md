---
phase: 02-data-pipeline
plan: 01
subsystem: collectors
tags: [zod, unifi-api, prometheus-metrics, telemetry, collectors]

requires:
  - phase: 01-foundation
    provides: UnifiClient HTTP client, Zod defensive parsing pattern, SQLite BatchWriter
provides:
  - Collector interface contract for all pipeline collectors
  - Device health/firmware collector with MetricUpdate output
  - Client count collector with per-AP aggregation
  - RF environment collector with radio-level channel utilization and satisfaction
  - Zod schemas for UniFi stat/device and stat/sta responses
  - COLLECTION_ENDPOINTS mapping for all 10 UniFi API endpoints
affects: [02-data-pipeline, 03-intelligence, 04-interfaces]

tech-stack:
  added: []
  patterns: [collector-factory-pattern, defensive-zod-safeParse, metric-label-aggregation]

key-files:
  created:
    - src/collectors/types.ts
    - src/collectors/schemas.ts
    - src/collectors/endpoints.ts
    - src/collectors/device-collector.ts
    - src/collectors/client-collector.ts
    - src/collectors/rf-collector.ts
    - src/collectors/__tests__/types.test.ts
    - src/collectors/__tests__/schemas.test.ts
    - src/collectors/__tests__/device-collector.test.ts
    - src/collectors/__tests__/client-collector.test.ts
    - src/collectors/__tests__/rf-collector.test.ts
  modified: []

key-decisions:
  - "Collector factory functions (createDeviceCollector) return Collector interface, not classes"
  - "Client collector aggregates per-AP counts only, no per-client labels to avoid Prometheus cardinality explosion"
  - "RF collector filters for type=uap devices only and extracts radio_table_stats per radio band"
  - "Endpoints stored without /api/s/{site} prefix; collectors build full path at call time"

patterns-established:
  - "Collector pattern: factory function returning {name, intervalMs, collect(client, site)} interface"
  - "Defensive parsing: Zod safeParse per item, skip invalid with log.warn, continue processing"
  - "MetricUpdate array: pre-computed metric name/labels/value ready for Prometheus gauge updates"

requirements-completed: [COLL-01, COLL-02, COLL-03, COLL-07]

duration: 3min
completed: 2026-03-08
---

# Phase 2 Plan 1: Core Collectors Summary

**Collector interface contract with device health/firmware, client count aggregation, and RF channel utilization collectors using defensive Zod parsing**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-08T13:26:33Z
- **Completed:** 2026-03-08T13:29:40Z
- **Tasks:** 2
- **Files modified:** 11

## Accomplishments
- Defined Collector/CollectorResult/MetricUpdate interface contract for entire pipeline
- Zod schemas for UniFi device, client, and radio table responses with .passthrough()
- Device collector extracts health status, uptime, and firmware upgrade availability
- Client collector aggregates per-AP client counts without per-client label cardinality
- RF collector extracts channel utilization and satisfaction ratios per AP per radio band
- 45 tests covering schema validation, metric extraction, edge cases, and error handling

## Task Commits

Each task was committed atomically:

1. **Task 1: Define collector interface contracts, Zod schemas, and endpoint map** - `6664c13` (feat)
2. **Task 2: Implement device, client, and RF collectors** - `f3f9db1` (feat)

## Files Created/Modified
- `src/collectors/types.ts` - Collector, CollectorResult, MetricUpdate interfaces
- `src/collectors/schemas.ts` - DeviceSchema, ClientSchema, RadioTableEntrySchema, RadioTableStatsSchema, createResponseSchema
- `src/collectors/endpoints.ts` - COLLECTION_ENDPOINTS with all 10 UniFi API paths
- `src/collectors/device-collector.ts` - Device health, uptime, firmware upgrade collector
- `src/collectors/client-collector.ts` - Client count aggregation per AP collector
- `src/collectors/rf-collector.ts` - RF channel utilization and satisfaction collector
- `src/collectors/__tests__/types.test.ts` - Type contract tests
- `src/collectors/__tests__/schemas.test.ts` - Zod schema validation tests
- `src/collectors/__tests__/device-collector.test.ts` - Device collector behavior tests
- `src/collectors/__tests__/client-collector.test.ts` - Client collector behavior tests
- `src/collectors/__tests__/rf-collector.test.ts` - RF collector behavior tests

## Decisions Made
- Collector factory functions (not classes) return the Collector interface for simplicity and testability
- Client collector only emits per-AP aggregate counts to avoid Prometheus cardinality explosion from per-client metrics
- RF collector filters for type=uap only since only APs have radio_table_stats
- Endpoints stored without /api/s/{site} prefix; each collector constructs the full path at call time
- Optional logger parameter on factory functions (null logger default) for testability

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Collector interface ready for additional collectors (alarm, DPI, rogue, network, health)
- MetricUpdate format ready for Prometheus exporter consumption
- Schemas ready for reuse in WebSocket event parsing
- COLLECTION_ENDPOINTS ready for scheduler configuration

## Self-Check: PASSED

All 11 files verified present. Both task commits verified (6664c13, f3f9db1). 45/45 tests passing.

---
*Phase: 02-data-pipeline*
*Completed: 2026-03-08*
