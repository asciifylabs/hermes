---
phase: 05-hardening
plan: 02
subsystem: metrics
tags: [prometheus, prom-client, collectDefaultMetrics, counters, health-monitoring]

# Dependency graph
requires:
  - phase: 02-data-pipeline
    provides: "Custom prom-client Registry and SentinelMetrics interface"
  - phase: 03-intelligence
    provides: "Agent with token_usage tracking in AnalysisResult"
provides:
  - "SentinelHealthMetrics interface with sentinel_* counters and gauges"
  - "collectDefaultMetrics for process_cpu, memory, event loop metrics"
  - "AgentCallbacks interface for onTokenUsage and onAnalysisComplete"
affects: [05-hardening]

# Tech tracking
tech-stack:
  added: []
  patterns: ["AgentCallbacks for decoupled metric wiring", "collectDefaultMetrics on custom registry"]

key-files:
  created:
    - src/metrics/__tests__/health-metrics.test.ts
    - src/intelligence/__tests__/token-tracking.test.ts
  modified:
    - src/metrics/registry.ts
    - src/intelligence/agent.ts

key-decisions:
  - "collectDefaultMetrics registered on custom Registry (not global default) per Phase 02-04 decision"
  - "AgentCallbacks as optional 4th parameter to createAgent for full backward compatibility"
  - "try/catch wraps agentic loop to invoke onAnalysisComplete('error') before re-throwing"

patterns-established:
  - "AgentCallbacks: decoupled callback interface for wiring agent events to metrics"

requirements-completed: [OPS-03]

# Metrics
duration: 3min
completed: 2026-03-08
---

# Phase 05 Plan 02: Self-Health Monitoring Summary

**Process metrics via collectDefaultMetrics plus sentinel_* counters/gauges for API errors, Claude tokens, and request tracking with agent callback wiring**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-08T14:53:44Z
- **Completed:** 2026-03-08T14:56:31Z
- **Tasks:** 2
- **Files modified:** 4

## Accomplishments
- Prometheus /metrics now includes Node.js process metrics (CPU, memory, event loop lag, GC) via collectDefaultMetrics
- Six new sentinel_* health metrics: api_errors_total, claude_tokens_total, claude_requests_total, collector_duration_seconds, up, analysis_queue_size
- Agent supports optional callbacks for token usage and analysis completion status, enabling decoupled metric wiring

## Task Commits

Each task was committed atomically:

1. **Task 1: Add process metrics and sentinel health gauges/counters to registry** - `dabdad5` (feat)
2. **Task 2: Wire agent token tracking to health metrics via callback** - `ec360c0` (feat)

_Note: TDD tasks -- tests written first (RED), then implementation (GREEN)._

## Files Created/Modified
- `src/metrics/registry.ts` - Added Counter import, collectDefaultMetrics, SentinelHealthMetrics interface, 6 new health metrics
- `src/metrics/__tests__/health-metrics.test.ts` - 9 tests for process metrics, sentinel counters/gauges, regression check
- `src/intelligence/agent.ts` - Added AgentCallbacks interface, optional 4th parameter, try/catch with callback invocation
- `src/intelligence/__tests__/token-tracking.test.ts` - 5 tests for callback invocation on success/error, backward compat

## Decisions Made
- collectDefaultMetrics registered on custom Registry (not global default) per Phase 02-04 decision
- AgentCallbacks as optional 4th parameter to createAgent for full backward compatibility
- try/catch wraps agentic loop to invoke onAnalysisComplete('error') before re-throwing

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness
- Health metrics are created and available on the registry for any consumer calling createMetricsRegistry()
- Agent callbacks ready for pipeline integration (entry point wires callbacks to health.sentinel_claude_tokens_total.inc() etc.)
- sentinel_analysis_queue_size gauge prepared for OPS-04 queue depth monitoring

---
*Phase: 05-hardening*
*Completed: 2026-03-08*
