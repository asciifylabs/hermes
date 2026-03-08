---
phase: 02-data-pipeline
plan: 04
subsystem: metrics
tags: [prometheus, prom-client, metrics-server, http-endpoint, telemetry]

requires:
  - phase: 02-data-pipeline
    provides: MetricUpdate interface from collector types, Collector pattern
  - phase: 01-foundation
    provides: Config schema with Zod defaults pattern
provides:
  - Prometheus Registry with 17 metric definitions and correct labels
  - HTTP /metrics endpoint for Prometheus scraping
  - MetricsUpdater bridge from MetricUpdate[] to Prometheus gauges
  - Config schema with metrics port/enabled and collection intervals
affects: [02-data-pipeline, 04-interfaces]

tech-stack:
  added: [prom-client]
  patterns: [custom-registry-not-global, gauge-map-lookup, metric-updater-bridge]

key-files:
  created:
    - src/metrics/registry.ts
    - src/metrics/updater.ts
    - src/metrics/server.ts
    - src/metrics/__tests__/registry.test.ts
    - src/metrics/__tests__/updater.test.ts
    - src/metrics/__tests__/server.test.ts
  modified:
    - src/config/schema.ts
    - src/config/__tests__/loader.test.ts

key-decisions:
  - "Custom prom-client Registry (not global default) per research anti-pattern guidance"
  - "All UniFi metrics use Gauge (not Counter) since values are set from poll snapshots"
  - "MetricsUpdater uses Map for O(1) metric lookup by name with deduplicated warnings for unknowns"
  - "HTTP server binds to 127.0.0.1 by default for security; port 0 in tests for random available port"
  - "Collection intervals tiered: fast (30s), medium (2min), slow (5min), rare (15min)"

patterns-established:
  - "Metrics updater pattern: Map-based gauge lookup from MetricUpdate.name for O(1) bridge"
  - "HTTP metrics server pattern: createMetricsServer returns MetricsServer with close() for clean shutdown"
  - "Config extension pattern: new Zod schema + .default() in SentinelConfigSchema"

requirements-completed: [METR-01, METR-02, METR-03]

duration: 3min
completed: 2026-03-08
---

# Phase 2 Plan 4: Prometheus Metrics Summary

**prom-client Registry with 17 metric definitions, HTTP /metrics endpoint, MetricUpdate-to-gauge bridge, and collection interval config**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-08T13:33:37Z
- **Completed:** 2026-03-08T13:36:47Z
- **Tasks:** 3
- **Files modified:** 8

## Accomplishments
- Custom Prometheus Registry with all 17 metric types (device, client, RF, bandwidth, alert, DPI, rogue, network, health)
- Correct dimensional labels per metric type avoiding cardinality explosion
- MetricsUpdater bridges collector MetricUpdate[] to Prometheus gauges with O(1) lookup
- HTTP server exposing /metrics, / health, and 404 for unknown routes
- Config schema extended with metrics.port, metrics.enabled, and tiered collection intervals
- 31 tests across registry, updater, server, and config

## Task Commits

Each task was committed atomically:

1. **Task 1: Prometheus metrics registry with all metric definitions and labels** - `8e77b0c` (feat)
2. **Task 2: Metrics updater, HTTP server, and config schema extension** - `fa263b6` (feat)
3. **Task 3: Add scheduling config and extend config schema for collection intervals** - `d3874b6` (feat)

## Files Created/Modified
- `src/metrics/registry.ts` - Custom prom-client Registry with 17 gauge definitions and SentinelMetrics interface
- `src/metrics/updater.ts` - MetricsUpdater bridging MetricUpdate[] to Prometheus gauges via Map lookup
- `src/metrics/server.ts` - HTTP server exposing /metrics endpoint with Prometheus text format
- `src/config/schema.ts` - Extended with MetricsSchema, CollectionSchema, CollectionIntervalsSchema
- `src/metrics/__tests__/registry.test.ts` - 10 tests for registry creation, labels, output format
- `src/metrics/__tests__/updater.test.ts` - 4 tests for gauge setting, unknown handling, overwrites
- `src/metrics/__tests__/server.test.ts` - 5 tests for HTTP routes and server lifecycle
- `src/config/__tests__/loader.test.ts` - 3 new tests for metrics and collection config defaults

## Decisions Made
- Custom Registry (not global default) per research guidance to avoid metric pollution
- All metrics use Gauge type since values are set from poll snapshots (not incremented)
- MetricsUpdater uses Map for O(1) metric name lookup with Set-based dedup for unknown warnings
- HTTP server binds to 127.0.0.1; tests use port 0 for random available port
- Collection intervals tiered into fast/medium/slow/rare for different collector frequencies

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Prometheus metrics subsystem complete and ready for collector integration
- MetricsUpdater ready to consume MetricUpdate[] from any collector
- /metrics endpoint ready for Grafana/Prometheus scraping
- Collection interval config ready for scheduler configuration
- Config schema fully extended for all Phase 2 needs

## Self-Check: PASSED

All 8 files verified present. All 3 task commits verified (8e77b0c, fa263b6, d3874b6). 31/31 tests passing.

---
*Phase: 02-data-pipeline*
*Completed: 2026-03-08*
