---
phase: 02-data-pipeline
plan: 03
subsystem: collectors
tags: [zod, unifi-api, prometheus-metrics, ids-ips, dpi, rogue-ap, vlan, health]

requires:
  - phase: 02-data-pipeline
    provides: Collector interface, schemas.ts, endpoints.ts from Plan 01
provides:
  - Alarm collector for IDS/IPS events with category/severity grouping
  - DPI collector for traffic stats by category via POST
  - Rogue AP detector with 24h scan lookback
  - Network configuration collector with VLAN enumeration
  - Site health collector with subsystem status and uptime
affects: [02-data-pipeline, 03-intelligence, 04-interfaces]

tech-stack:
  added: []
  patterns: [category-grouping-metrics, parallel-endpoint-fetch, post-based-collector]

key-files:
  created:
    - src/collectors/alarm-collector.ts
    - src/collectors/dpi-collector.ts
    - src/collectors/rogue-collector.ts
    - src/collectors/network-collector.ts
    - src/collectors/health-collector.ts
    - src/collectors/__tests__/alarm-collector.test.ts
    - src/collectors/__tests__/dpi-collector.test.ts
    - src/collectors/__tests__/rogue-collector.test.ts
    - src/collectors/__tests__/network-collector.test.ts
    - src/collectors/__tests__/health-collector.test.ts
  modified:
    - src/collectors/schemas.ts

key-decisions:
  - "Alarm collector groups by category+severity composite key to avoid duplicate metrics"
  - "DPI collector uses POST (not GET) for sitedpi endpoint with {type: 'by_cat'} body"
  - "Rogue collector always emits total count metric (even 0) but only per-rogue metrics when count > 0"
  - "Health collector fetches stat/health and stat/sysinfo in parallel via Promise.all"

patterns-established:
  - "Category grouping: Map-based aggregation for counter-like metrics (alarm collector)"
  - "POST-based collection: client.post() with body for endpoints requiring parameters (DPI)"
  - "Parallel fetch: Promise.all for collectors needing multiple endpoints (health)"

requirements-completed: [COLL-04, COLL-05, COLL-06, COLL-08, COLL-09]

duration: 4min
completed: 2026-03-08
---

# Phase 2 Plan 3: Extended Collectors Summary

**Alarm/IDS, DPI traffic, rogue AP, VLAN network, and site health collectors completing full UniFi telemetry coverage with defensive Zod parsing**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-08T13:33:39Z
- **Completed:** 2026-03-08T13:37:45Z
- **Tasks:** 2
- **Files modified:** 11

## Accomplishments
- Alarm collector parses IDS/IPS events and groups metrics by category and severity
- DPI collector uses POST-based endpoint for traffic statistics by application category
- Rogue AP collector detects unauthorized APs with 24-hour lookback window
- Network collector enumerates VLANs and network configurations with per-VLAN metrics
- Health collector reports per-subsystem status, client counts, and site uptime via parallel fetch
- Six new Zod schemas with .passthrough() for defensive parsing of undocumented API fields
- 36 new tests (81 total across all collector test files)

## Task Commits

Each task was committed atomically:

1. **Task 1: Alarm, DPI, and rogue AP collectors** - `c3de5f1` (test), `b7e0f3c` (feat)
2. **Task 2: Network configuration and site health collectors** - `f432324` (test), `9b7b60a` (feat)

## Files Created/Modified
- `src/collectors/schemas.ts` - Added AlarmSchema, DpiCategorySchema, RogueApSchema, NetworkConfSchema, HealthSubsystemSchema, SysinfoSchema
- `src/collectors/alarm-collector.ts` - IDS/IPS alarm collector with category grouping
- `src/collectors/dpi-collector.ts` - DPI traffic stats collector via POST
- `src/collectors/rogue-collector.ts` - Rogue AP detection collector with 24h lookback
- `src/collectors/network-collector.ts` - VLAN and network configuration collector
- `src/collectors/health-collector.ts` - Site health and system info collector
- `src/collectors/__tests__/alarm-collector.test.ts` - 7 tests for alarm collector
- `src/collectors/__tests__/dpi-collector.test.ts` - 7 tests for DPI collector
- `src/collectors/__tests__/rogue-collector.test.ts` - 7 tests for rogue collector
- `src/collectors/__tests__/network-collector.test.ts` - 7 tests for network collector
- `src/collectors/__tests__/health-collector.test.ts` - 8 tests for health collector

## Decisions Made
- Alarm collector groups by category+severity composite key to produce one metric per unique combination
- DPI collector uses POST (not GET) for the sitedpi endpoint, matching UniFi API convention
- Rogue collector always emits unifi_rogue_aps_total (even when 0) for consistent Prometheus scraping
- Health collector fetches stat/health and stat/sysinfo in parallel via Promise.all for efficiency

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- All 8 collectors (3 from Plan 01 + 5 from this plan) implement the Collector interface
- Full telemetry coverage: devices, clients, RF, alarms, DPI, rogue APs, networks, health
- MetricUpdate arrays ready for Prometheus exporter consumption
- Schemas ready for Intelligence phase pattern matching

## Self-Check: PASSED

All 11 files verified present. All 4 task commits verified (c3de5f1, b7e0f3c, f432324, 9b7b60a). 81/81 tests passing.

---
*Phase: 02-data-pipeline*
*Completed: 2026-03-08*
