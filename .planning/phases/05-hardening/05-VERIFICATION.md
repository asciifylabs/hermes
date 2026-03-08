---
phase: 05-hardening
verified: 2026-03-08T16:10:00Z
status: gaps_found
score: 5/7 must-haves verified
gaps:
  - truth: "Agent feeds token usage into metrics after each analysis"
    status: failed
    reason: "pipeline.ts line 133 destructures { registry, metrics } but not health -- health is undefined at runtime"
    artifacts:
      - path: "src/pipeline/pipeline.ts"
        issue: "Line 133: `const { registry, metrics } = createMetricsRegistry()` missing `health` destructure. Lines 149-155, 170 reference `health` causing TS2304 and runtime ReferenceError."
    missing:
      - "Change line 133 to `const { registry, metrics, health } = createMetricsRegistry()`"
  - truth: "sentinel_analysis_queue_size metric reflects current queue size"
    status: failed
    reason: "Same root cause as above -- health is undefined so sentinel_analysis_queue_size.set() in degraded-analysis.ts would fail at runtime"
    artifacts:
      - path: "src/pipeline/pipeline.ts"
        issue: "health passed to createDegradedAnalysis on line 170 is undefined"
    missing:
      - "Same fix: destructure health from createMetricsRegistry()"
---

# Phase 5: Hardening Verification Report

**Phase Goal:** Agent runs reliably in production with multi-site support, self-monitoring, and graceful degradation
**Verified:** 2026-03-08T16:10:00Z
**Status:** gaps_found
**Re-verification:** No -- initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Agent monitors multiple UniFi sites from a single Sentinel instance | VERIFIED | `getEffectiveSites()` in schema.ts returns sites array; pipeline.ts loops over sites creating per-site scheduler+WS listener |
| 2 | Existing single-site configs continue to work without changes | VERIFIED | `getEffectiveSites` falls back to `[config.unifi.site]` when sites undefined/empty; 5 config tests confirm |
| 3 | Each site has its own scheduler and WebSocket listener | VERIFIED | `createSitePipeline()` helper returns `{ scheduler, wsListener }` per site; 7 multi-site pipeline tests pass |
| 4 | Prometheus /metrics endpoint exposes Node.js process metrics and sentinel_* counters | VERIFIED | `collectDefaultMetrics({ register: registry })` called in registry.ts; 6 sentinel_* health metrics created; 9 health-metrics tests pass |
| 5 | Agent feeds token usage into metrics after each analysis | FAILED | `health` variable is undefined in pipeline.ts -- destructure on line 133 omits `health` from `createMetricsRegistry()` return. TS2304 error confirmed. |
| 6 | Agent continues raw monitoring and alerting when Claude API is unavailable | VERIFIED | Circuit breaker (80 lines, 3 states), analysis queue (SQLite-backed), DegradedAnalysis module all exist and are wired. Collectors/scheduler/WS independent of intelligence layer. |
| 7 | sentinel_analysis_queue_size metric reflects current queue size | FAILED | Same root cause: `health` is undefined so `health.sentinel_analysis_queue_size.set()` in degraded-analysis would fail at runtime |

**Score:** 5/7 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/config/schema.ts` | UnifiSchema with optional sites array | VERIFIED | Line 30: `sites: z.array(z.string()).optional()`, `getEffectiveSites()` exported |
| `src/pipeline/pipeline.ts` | Per-site pipeline creation with shared client | VERIFIED (partial) | `createSitePipeline` helper exists, multi-site loop works, BUT missing `health` destructure |
| `src/index.ts` | Multi-site startup log | VERIFIED | Line 22 logs `{ sites: getEffectiveSites(config) }` |
| `src/metrics/registry.ts` | collectDefaultMetrics + sentinel_* health gauges/counters | VERIFIED | `collectDefaultMetrics` called, 6 health metrics created, `SentinelHealthMetrics` interface exported |
| `src/intelligence/agent.ts` | Token usage callback to metrics | VERIFIED | `AgentCallbacks` interface with `onTokenUsage` and `onAnalysisComplete`, callbacks invoked in try/catch |
| `src/intelligence/circuit-breaker.ts` | Three-state circuit breaker | VERIFIED | 80 lines, closed/open/half-open states, configurable threshold (default 3) and timeout (default 60s) |
| `src/intelligence/analysis-queue.ts` | SQLite-backed analysis queue with TTL | VERIFIED | enqueue/pending/markProcessed/expireStale/size operations, 2h default TTL |
| `src/pipeline/degraded-analysis.ts` | Wraps agent.analyze() in circuit breaker with queue fallback | VERIFIED | 120 lines, rate-limited drain (30s interval), stale TTL expiry |
| `src/db/schema.ts` | analysis_queue table definition | VERIFIED | Lines 114-125: analysis_queue table with partial index |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| config/schema.ts | pipeline/pipeline.ts | getEffectiveSites import | WIRED | Line 3 imports, line 180 calls `getEffectiveSites(config)` |
| pipeline/pipeline.ts | index.ts | createPipeline | WIRED | Line 4 imports, line 10 creates pipeline |
| metrics/registry.ts | pipeline/pipeline.ts | health metrics | NOT_WIRED | `health` not destructured on line 133; TS2304 errors confirm |
| intelligence/agent.ts | pipeline/pipeline.ts | AgentCallbacks | WIRED (code present) | Lines 147-157 create agent with callbacks, but callbacks reference undefined `health` |
| circuit-breaker.ts | pipeline/pipeline.ts | circuitBreaker.execute wrapping | WIRED | Lines 22, 159 import and create circuit breaker |
| analysis-queue.ts | pipeline/pipeline.ts | queue creation | WIRED | Lines 23, 164 import and create queue |
| analysis-queue.ts | db/schema.ts | analysis_queue table | WIRED | Queue queries reference `analysis_queue` table which is defined in schema |
| degraded-analysis.ts | pipeline/pipeline.ts | createDegradedAnalysis | WIRED (code present) | Line 24 imports, lines 166-171 create -- but `health` param is undefined |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|------------|-------------|--------|----------|
| OPS-02 | 05-01-PLAN | Support monitoring multiple UniFi sites from one Sentinel instance | SATISFIED | `getEffectiveSites()`, per-site pipeline loop, sites config array |
| OPS-03 | 05-02-PLAN | Agent monitors its own health: memory, CPU, API error rates, Claude token usage | PARTIALLY SATISFIED | Metrics defined and registered; agent callbacks exist; but wiring broken -- `health` undefined in pipeline.ts |
| OPS-04 | 05-03-PLAN | Agent continues monitoring if Claude API is unavailable (raw alerts only, queues for analysis) | PARTIALLY SATISFIED | Circuit breaker, queue, degraded-analysis module all substantive; but `health` wiring bug means queue size metric fails |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| src/pipeline/pipeline.ts | 133 | Missing destructure of `health` from `createMetricsRegistry()` return | BLOCKER | Intelligence layer + metrics wiring fails at runtime |
| src/pipeline/pipeline.ts | 143 | `config.db?.path` -- config has `database` not `db` | WARNING | Wrong property name; would use fallback `'sentinel.db'` instead of configured path |

### Human Verification Required

### 1. Multi-site pipeline isolation under load

**Test:** Configure `unifi.sites: ['default', 'remote']` and start agent against a real controller with both sites
**Expected:** Both sites get independent polling schedules and WebSocket connections; metrics include site labels distinguishing data
**Why human:** Requires real UniFi controller with multiple sites

### 2. Graceful degradation behavior

**Test:** Start agent, then block Claude API (e.g., unset ANTHROPIC_API_KEY or firewall api.anthropic.com), trigger 3+ analysis cycles, then restore connectivity
**Expected:** After 3 failures, circuit opens; analysis requests queue in SQLite; on recovery, queue drains at ~1/30s
**Why human:** Requires real API interaction and time-dependent circuit breaker behavior

### 3. Process metrics accuracy

**Test:** Start agent, curl `localhost:9090/metrics`, verify process_cpu_seconds_total and process_resident_memory_bytes are present and non-zero
**Expected:** Node.js process metrics appear with realistic values
**Why human:** Requires running process to generate real metrics

### Gaps Summary

There is **one root cause** blocking two truths: `src/pipeline/pipeline.ts` line 133 destructures `{ registry, metrics }` from `createMetricsRegistry()` but omits `health`. The `createMetricsRegistry()` function returns `{ registry, metrics, health }` (confirmed in registry.ts line 227), but the pipeline consumer does not receive the `health` object.

This causes:
- **6 TypeScript errors** (TS2304: Cannot find name 'health') on lines 149, 150, 151, 152, 155, and 170
- Runtime `ReferenceError` when intelligence is enabled, crashing the agent's token tracking and degraded analysis initialization

The fix is a single-character change: `const { registry, metrics, health } = createMetricsRegistry();`

A secondary issue: line 143 references `config.db?.path` but the SentinelConfig type uses `config.database.path`. This is a minor bug that would use the fallback DB path instead of the configured one.

All 402 tests pass because pipeline integration tests mock the dependencies rather than exercising the real destructure path.

---

_Verified: 2026-03-08T16:10:00Z_
_Verifier: Claude (gsd-verifier)_
