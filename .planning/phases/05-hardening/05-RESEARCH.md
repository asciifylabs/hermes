# Phase 5: Hardening - Research

**Researched:** 2026-03-08
**Domain:** Multi-site support, self-health monitoring, graceful degradation (Node.js/TypeScript)
**Confidence:** HIGH

## Summary

Phase 5 addresses three operational requirements: multi-site monitoring (OPS-02), self-health monitoring (OPS-03), and graceful degradation when Claude API is unavailable (OPS-04). The existing codebase already has strong foundations for all three -- collectors accept a `site` parameter, prom-client is already in use with a custom Registry, and the intelligence agent is cleanly separated from the data pipeline.

Multi-site support requires extending the config schema to accept an array of sites, then running per-site pipeline instances (each with its own scheduler, WebSocket listener, and collector set) sharing a single UniFi client connection and database. Self-health monitoring leverages prom-client's `collectDefaultMetrics()` for Node.js process metrics plus custom gauges for API error rates and Claude token usage. Graceful degradation wraps the Claude agent in a circuit breaker that queues analysis requests when the API is unavailable and drains the queue on recovery.

**Primary recommendation:** Structure as 3 plans aligned to the 3 requirements -- multi-site isolation first (foundational config change), then self-health metrics, then graceful degradation with event queuing.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| OPS-02 | Support monitoring multiple UniFi sites from one Sentinel instance | Multi-site architecture pattern: array-of-sites config, per-site pipeline instances, shared auth/DB |
| OPS-03 | Agent monitors its own health: memory, CPU, API error rates, Claude token usage | prom-client collectDefaultMetrics + custom sentinel_* gauges on existing registry |
| OPS-04 | Agent continues monitoring if Claude API is unavailable (raw alerts only, queues for analysis) | Circuit breaker pattern around agent.analyze(), event queue with persistence, fallback to raw alerting |
</phase_requirements>

## Standard Stack

### Core (already in project)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| prom-client | ^15.1.3 | Process + custom metrics | Already used; collectDefaultMetrics for process health |
| better-sqlite3 | ^12.6.2 | Event queue persistence | Already used; reliable for queue table |
| pino | ^10.3.1 | Structured logging | Already used throughout |

### Supporting (no new dependencies needed)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| Node.js process | built-in | process.memoryUsage(), process.cpuUsage() | Self-health metrics source |
| Node.js perf_hooks | built-in | Event loop lag measurement | Exposed via collectDefaultMetrics |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hand-rolled circuit breaker | opossum npm package | Opossum adds a dependency for ~50 lines of code; hand-roll is simpler for single-use-case |
| Separate DB per site | Site column in shared DB | Shared DB simpler; site column already exists in devices table |

**Installation:**
```bash
# No new dependencies needed -- everything is already in the project
```

## Architecture Patterns

### Current Architecture (relevant to Phase 5)

The existing pipeline creates a single `Pipeline` that owns one scheduler, one WebSocket listener, and one set of 8 collectors -- all bound to `config.unifi.site` (single site string, default `'default'`).

Key observations:
- Collectors already accept `site: string` as a parameter to `collect(client, site)`
- The scheduler passes `config.unifi.site` to all collectors
- Metrics already have a `site` label on most gauges
- The `devices` table has a `site` column
- The UniFi client authenticates once and can query any site via `/api/s/{site_name}/`
- The agent (`createAgent`) is site-agnostic -- it queries the DB, not the API directly

### Pattern 1: Multi-Site Pipeline Instances (OPS-02)
**What:** Run N independent pipeline instances (one per site) sharing a single UniFi client and database.
**When to use:** When config lists multiple sites.

The UniFi API uses `/api/s/{site_name}/` prefixes. A single authenticated session can query multiple sites. The endpoint `/api/self/sites` (or `/api/stat/sites` with health data) lists all available sites on the controller.

Config schema change:
```typescript
// Current: unifi.site is a single string
// New: unifi.sites is an array of strings, unifi.site becomes default/fallback

export const UnifiSchema = z.object({
  host: z.string().default('localhost'),
  port: z.number().int().positive().optional(),
  site: z.string().default('default'),         // kept for backward compat
  sites: z.array(z.string()).optional(),        // new: explicit multi-site
  verify_ssl: z.boolean().default(false'),
});

// Resolution: if sites is provided, use it; otherwise use [site]
```

Pipeline per site:
```typescript
// Each site gets its own scheduler + WebSocket listener
// but shares the UnifiClient (single auth session) and DB
for (const site of effectiveSites) {
  const pipeline = createSitePipeline(client, db, site, config, logger);
  pipelines.push(pipeline);
}
```

**Per-site isolation means:**
- Each site has its own scheduler timers (collectors poll independently)
- Each site has its own WebSocket listener (different WS path per site)
- Metrics use the `site` label to distinguish data (already in place)
- Database rows include site context (devices table already has `site` column; telemetry keyed by device_mac which is globally unique)
- Baseline and anomaly detection run per-device (already site-isolated by MAC)

### Pattern 2: Self-Health Metrics (OPS-03)
**What:** Expose Node.js process metrics + application-level health gauges via the existing Prometheus endpoint.
**When to use:** Always enabled.

```typescript
import { collectDefaultMetrics, Registry, Gauge, Counter } from 'prom-client';

// On the EXISTING custom registry:
collectDefaultMetrics({ register: registry });
// This adds: process_cpu_*, process_heap_*, nodejs_eventloop_lag_*, etc.

// Custom application health metrics:
const sentinel_api_errors_total = new Counter({
  name: 'sentinel_api_errors_total',
  help: 'Total UniFi API errors by type',
  labelNames: ['site', 'error_type'],
  registers: [registry],
});

const sentinel_claude_tokens_total = new Counter({
  name: 'sentinel_claude_tokens_total',
  help: 'Total Claude API tokens consumed',
  labelNames: ['type'],  // input, output, cache_read, cache_creation
  registers: [registry],
});

const sentinel_claude_requests_total = new Counter({
  name: 'sentinel_claude_requests_total',
  help: 'Total Claude API requests',
  labelNames: ['status'],  // success, error
  registers: [registry],
});

const sentinel_analysis_queue_size = new Gauge({
  name: 'sentinel_analysis_queue_size',
  help: 'Number of queued analysis events waiting for Claude API',
  registers: [registry],
});

const sentinel_collector_duration_seconds = new Gauge({
  name: 'sentinel_collector_duration_seconds',
  help: 'Time taken by last collector run',
  labelNames: ['collector', 'site'],
  registers: [registry],
});

const sentinel_up = new Gauge({
  name: 'sentinel_up',
  help: 'Whether Sentinel is running (1) or degraded (0)',
  registers: [registry],
});
```

**Key metrics to expose (per OPS-03):**
1. Memory: `process_resident_memory_bytes`, `process_heap_used_bytes` (from collectDefaultMetrics)
2. CPU: `process_cpu_seconds_total`, `process_cpu_user_seconds_total` (from collectDefaultMetrics)
3. API error rates: `sentinel_api_errors_total` (custom Counter with site + error_type labels)
4. Claude token usage: `sentinel_claude_tokens_total` (custom Counter with type label)

### Pattern 3: Graceful Degradation with Event Queue (OPS-04)
**What:** When Claude API is unavailable, continue raw monitoring/alerting and queue events for deferred analysis.
**When to use:** Automatically when Claude API calls fail.

Circuit breaker states:
- **CLOSED** (normal): Agent.analyze() calls go through normally
- **OPEN** (degraded): Agent.analyze() skipped; events queued in SQLite; raw alerts still fire via webhooks/SSE
- **HALF-OPEN** (testing): Periodically attempt a lightweight Claude API call to check recovery

```typescript
interface CircuitBreaker {
  state: 'closed' | 'open' | 'half-open';
  failureCount: number;
  lastFailure: number;
  execute<T>(fn: () => Promise<T>, fallback: () => T): Promise<T>;
}

// SQLite queue table for deferred analysis
// CREATE TABLE IF NOT EXISTS analysis_queue (
//   id INTEGER PRIMARY KEY AUTOINCREMENT,
//   site TEXT NOT NULL,
//   analysis_type TEXT NOT NULL,
//   queued_at TEXT NOT NULL,
//   processed_at TEXT
// );
```

**What continues working when Claude is down:**
- All 8 collectors keep polling UniFi API (pipeline is independent of intelligence)
- WebSocket events keep arriving and routing
- Prometheus metrics keep updating
- Webhook alerts fire for critical events (device down, IDS alerts)
- SSE events stream to dashboard
- REST API serves current data
- Baselines continue computing

**What is deferred:**
- Claude-powered analysis (comprehensive, security, RF optimization)
- AI-generated recommendations

**Queue drain on recovery:**
- When circuit breaker transitions to CLOSED, process queued items oldest-first
- Rate-limit queue processing to avoid API burst (e.g., 1 analysis per 30 seconds)
- Discard stale queue entries (older than configurable TTL, e.g., 2 hours)

### Anti-Patterns to Avoid
- **Shared mutable state between site pipelines:** Each site pipeline must have its own scheduler timers and state. Never share collector instances across sites.
- **Blocking health checks:** Self-health metrics must be non-blocking. Never use synchronous CPU measurement in the metrics path.
- **Unbounded queue growth:** The analysis queue must have a max size and TTL to prevent unbounded growth during extended Claude outages.
- **Retrying immediately on API failure:** Use exponential backoff in the circuit breaker, not immediate retries.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Process metrics (heap, CPU, GC, event loop lag) | Manual process.memoryUsage() polling | `collectDefaultMetrics({ register: registry })` | prom-client already handles all standard Node.js metrics with correct Prometheus naming conventions |
| Multi-site config validation | Custom array parsing | Zod schema with `.array(z.string())` and transform | Already using Zod; get validation + type inference for free |

**Key insight:** The project already has all the dependencies needed. No new npm packages required. The complexity is in the wiring, not in the tooling.

## Common Pitfalls

### Pitfall 1: Site Label Cardinality Explosion
**What goes wrong:** Adding per-site labels to high-cardinality metrics (e.g., per-client metrics with per-site prefix) creates metric explosion.
**Why it happens:** UniFi controllers can have 10+ sites, each with 50+ clients.
**How to avoid:** Keep the existing label strategy -- site label on device-level and aggregate metrics only. Per-client metrics aggregate per-AP, which already scopes to a site implicitly.
**Warning signs:** Prometheus scrape taking >1s, `/metrics` response growing >1MB.

### Pitfall 2: WebSocket Path Per Site
**What goes wrong:** Using the wrong WebSocket path for multi-site.
**Why it happens:** The WebSocket event stream on UniFi-OS uses a path like `/proxy/network/wss/s/{site}/events` and the site parameter matters.
**How to avoid:** Each site pipeline must construct its own WebSocket URL with the correct site name.
**Warning signs:** WebSocket connects but receives no events for a particular site.

### Pitfall 3: Circuit Breaker False Positives
**What goes wrong:** Network blips or rate limits trigger the circuit breaker unnecessarily.
**Why it happens:** Single failure opens the circuit.
**How to avoid:** Require N consecutive failures (e.g., 3) before opening. Distinguish between transient errors (timeout, 429) and permanent errors (401, 403). Rate limit errors (429) should trigger backoff, not circuit open.
**Warning signs:** Circuit oscillating between open and closed rapidly.

### Pitfall 4: Backward Compatibility
**What goes wrong:** Existing single-site configs stop working after multi-site changes.
**Why it happens:** Replacing `unifi.site` string with `unifi.sites` array breaks existing YAML files.
**How to avoid:** Keep `unifi.site` as the primary field. Add `unifi.sites` as optional. Resolution logic: `config.unifi.sites ?? [config.unifi.site]`.
**Warning signs:** Existing users' config files fail validation after upgrade.

### Pitfall 5: Queue Starvation During Recovery
**What goes wrong:** After Claude API recovers, queued analysis floods the API and hits rate limits.
**Why it happens:** Processing entire queue immediately.
**How to avoid:** Rate-limit queue drain (1 per 30s). Discard entries older than TTL. Process newest-first or oldest-first consistently.
**Warning signs:** 429 errors immediately after recovery.

## Code Examples

### Multi-Site Config Resolution
```typescript
// In config loader or pipeline setup
function getEffectiveSites(config: SentinelConfig): string[] {
  if (config.unifi.sites && config.unifi.sites.length > 0) {
    return config.unifi.sites;
  }
  return [config.unifi.site];
}
```

### Self-Health Metrics Integration
```typescript
// In metrics/registry.ts -- extend createMetricsRegistry
import { collectDefaultMetrics, Counter, Gauge } from 'prom-client';

// Add to existing createMetricsRegistry():
collectDefaultMetrics({ register: registry });

// New sentinel health metrics
const sentinel_api_errors_total = new Counter({
  name: 'sentinel_api_errors_total',
  help: 'Total UniFi API errors',
  labelNames: ['site', 'error_type'],
  registers: [registry],
});
```

### Simple Circuit Breaker
```typescript
interface CircuitBreakerConfig {
  failureThreshold: number;    // failures before opening (default: 3)
  resetTimeoutMs: number;      // time before half-open attempt (default: 60000)
  halfOpenMaxAttempts: number;  // successful calls to close (default: 1)
}

function createCircuitBreaker(config: CircuitBreakerConfig) {
  let state: 'closed' | 'open' | 'half-open' = 'closed';
  let failures = 0;
  let lastFailureTime = 0;

  async function execute<T>(
    fn: () => Promise<T>,
    fallback: () => T,
  ): Promise<T> {
    if (state === 'open') {
      if (Date.now() - lastFailureTime > config.resetTimeoutMs) {
        state = 'half-open';
      } else {
        return fallback();
      }
    }

    try {
      const result = await fn();
      if (state === 'half-open') {
        state = 'closed';
        failures = 0;
      }
      return result;
    } catch (err) {
      failures++;
      lastFailureTime = Date.now();
      if (failures >= config.failureThreshold) {
        state = 'open';
      }
      return fallback();
    }
  }

  return { execute, getState: () => state };
}
```

### Analysis Queue Table
```sql
CREATE TABLE IF NOT EXISTS analysis_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL,
  analysis_type TEXT NOT NULL DEFAULT 'comprehensive',
  trigger_reason TEXT,
  queued_at TEXT NOT NULL,
  processed_at TEXT,
  expired INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_analysis_queue_pending
  ON analysis_queue (processed_at) WHERE processed_at IS NULL AND expired = 0;
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Manual process.memoryUsage() polling | prom-client collectDefaultMetrics | prom-client v14+ | Automatic process/GC/eventloop metrics |
| opossum circuit breaker library | Hand-rolled for simple cases | 2024+ trend | Fewer deps; opossum still valid for complex scenarios |
| Separate DB per tenant | Site column with shared DB | Standard pattern | Simpler ops, single backup, single WAL |

## Open Questions

1. **UniFi site discovery vs explicit config**
   - What we know: The UniFi API has `/api/self/sites` to list sites, and `/api/stat/sites` for sites with health
   - What's unclear: Whether auto-discovery is desired or explicit config is safer
   - Recommendation: Use explicit config (`unifi.sites` array) for predictable behavior. Optionally add a `sentinel sites` CLI command that calls `/api/self/sites` to help users discover available sites.

2. **Per-site database or shared database**
   - What we know: Current DB has `site` column on devices table. Telemetry keyed by device_mac (globally unique across sites).
   - What's unclear: Whether baselines/anomalies need site isolation.
   - Recommendation: Shared database. Device MACs are globally unique, so baselines and anomalies are already per-device/per-site implicitly. No schema changes needed for telemetry tables.

3. **Claude analysis scope in multi-site**
   - What we know: Agent currently analyzes all data in the DB without site filtering.
   - What's unclear: Should analysis run per-site or across all sites?
   - Recommendation: Run analysis per-site for isolation. Each site gets its own analysis cycle. This prevents cross-site data confusion and keeps token usage proportional.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 4.0.18 |
| Config file | vitest.config.ts |
| Quick run command | `npx vitest run --reporter=verbose` |
| Full suite command | `npx vitest run --reporter=verbose` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| OPS-02 | Multi-site config resolution (sites array or fallback to site) | unit | `npx vitest run src/config/__tests__/multi-site.test.ts -x` | No - Wave 0 |
| OPS-02 | Per-site pipeline creation with isolated schedulers | unit | `npx vitest run src/pipeline/__tests__/multi-site-pipeline.test.ts -x` | No - Wave 0 |
| OPS-02 | Site list endpoint discovery (optional) | unit | `npx vitest run src/unifi/__tests__/sites.test.ts -x` | No - Wave 0 |
| OPS-03 | collectDefaultMetrics registered on custom registry | unit | `npx vitest run src/metrics/__tests__/health-metrics.test.ts -x` | No - Wave 0 |
| OPS-03 | Custom sentinel_* metrics increment correctly | unit | `npx vitest run src/metrics/__tests__/health-metrics.test.ts -x` | No - Wave 0 |
| OPS-03 | Claude token tracking fed to metrics | unit | `npx vitest run src/intelligence/__tests__/token-tracking.test.ts -x` | No - Wave 0 |
| OPS-04 | Circuit breaker opens after N failures | unit | `npx vitest run src/intelligence/__tests__/circuit-breaker.test.ts -x` | No - Wave 0 |
| OPS-04 | Analysis queue persists and drains correctly | unit | `npx vitest run src/intelligence/__tests__/analysis-queue.test.ts -x` | No - Wave 0 |
| OPS-04 | Pipeline continues when Claude is unavailable | unit | `npx vitest run src/pipeline/__tests__/degraded-mode.test.ts -x` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run --reporter=verbose`
- **Per wave merge:** `npx vitest run --reporter=verbose`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `src/config/__tests__/multi-site.test.ts` -- covers OPS-02 config resolution
- [ ] `src/pipeline/__tests__/multi-site-pipeline.test.ts` -- covers OPS-02 pipeline isolation
- [ ] `src/metrics/__tests__/health-metrics.test.ts` -- covers OPS-03 self-health metrics
- [ ] `src/intelligence/__tests__/circuit-breaker.test.ts` -- covers OPS-04 circuit breaker
- [ ] `src/intelligence/__tests__/analysis-queue.test.ts` -- covers OPS-04 queue persistence

## Sources

### Primary (HIGH confidence)
- Project codebase analysis -- config/schema.ts, pipeline/pipeline.ts, metrics/registry.ts, intelligence/agent.ts, collectors/types.ts, db/schema.ts
- prom-client README -- collectDefaultMetrics with custom registry, Counter/Gauge usage

### Secondary (MEDIUM confidence)
- [prom-client GitHub](https://github.com/siimon/prom-client) -- collectDefaultMetrics API, custom registry pattern
- [Circuit Breaker Pattern in Node.js](https://dev.to/wallacefreitas/circuit-breaker-pattern-in-nodejs-and-typescript-enhancing-resilience-and-stability-bfi) -- three-state pattern, fallback functions
- [Ubiquiti Community Wiki - UniFi API](https://ubntwiki.com/products/software/unifi-controller/api) -- /api/self/sites endpoint, multi-site API paths
- [Node.js Performance Monitoring](https://last9.io/blog/node-js-key-metrics/) -- key metrics to track

### Tertiary (LOW confidence)
- UniFi Official API docs (developer.ui.com) -- Site Manager API exists but focused on cloud, not local controller multi-site

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - no new dependencies needed, all patterns verified against existing codebase
- Architecture: HIGH - multi-site pattern maps cleanly to existing collector/scheduler/pipeline architecture
- Pitfalls: HIGH - derived from actual codebase analysis (WebSocket paths, label cardinality, backward compat)

**Research date:** 2026-03-08
**Valid until:** 2026-04-08 (stable domain, no fast-moving dependencies)
