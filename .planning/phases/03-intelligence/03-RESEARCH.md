# Phase 3: Intelligence - Research

**Researched:** 2026-03-08
**Domain:** Claude API tool-use agentic analysis, baseline computation, anomaly detection
**Confidence:** HIGH

## Summary

Phase 3 adds two major subsystems to UniFi Sentinel: (1) a baseline engine that learns normal network behavior over time from accumulated telemetry in SQLite, and (2) a Claude-powered intelligence layer that uses tool-use to query the telemetry store and produce structured, actionable recommendations. The existing codebase already has SQLite tables for `baselines`, `recommendations`, and `anomalies` (created in Phase 1), so the schema work is done -- this phase populates and queries those tables.

The Anthropic TypeScript SDK (`@anthropic-ai/sdk` v0.78.x) provides a `betaZodTool` helper and `toolRunner` method that handles the agentic loop automatically -- Claude calls tools, the SDK executes them and feeds results back until Claude produces a final text response. This is the correct abstraction for Sentinel's analysis engine: define tools that query SQLite (get device metrics, get baselines, get anomalies, get topology changes) and let Claude reason over the results.

Cost management requires two strategies working together: (1) delta-only payloads that send only changes since last analysis rather than full telemetry snapshots, and (2) prompt caching with `cache_control: { type: "ephemeral" }` on static context (system prompt, tool definitions, network topology) to get 90% input cost reduction on cache hits. Claude Haiku 3.5 ($0.80/MTok input, $4/MTok output) is the right model for scheduled 15-minute analysis cycles; Sonnet 4.5 ($3/$15 MTok) for complex or on-demand deep analysis.

**Primary recommendation:** Use `@anthropic-ai/sdk` with `betaZodTool` + manual agentic loop (not `toolRunner`) for full control over prompt caching, delta computation, and token tracking. Define 6-8 tools that query SQLite directly via `better-sqlite3`. Baseline computation is pure math on existing `telemetry_raw` / `telemetry_hourly` tables -- no external libraries needed.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| BASE-01 | Learn normal traffic patterns per AP over configurable observation period | Baseline engine computes rolling averages + stddev from telemetry_hourly grouped by hour_of_week |
| BASE-02 | Establish baseline client counts, bandwidth, RF conditions per time-of-day/week | Baselines table already has hour_of_week column (0-167); compute from hourly aggregates |
| BASE-03 | Store past recommendations with timestamps, track acted-on status | Recommendations table exists with acted_on column; add deduplication logic |
| BASE-04 | Track topology changes (new devices, removals, moves, config changes) | New topology_changes table or diff devices table snapshots against previous state |
| BASE-05 | Track anomaly history and resolution status, suppress known issues | Anomalies table exists with suppressed column; add auto-suppression after resolution |
| BASE-06 | Observation-only mode during initial baseline period | Config flag + check sample_count threshold before enabling recommendations |
| INTL-01 | RF analysis: channel selection, power adjustments, band steering | Tool: query_rf_metrics returns per-AP radio stats + baselines for Claude reasoning |
| INTL-02 | Security posture: VLAN gaps, unauthorized clients, IDS patterns | Tool: query_security_data returns network config, unknown clients, alarm patterns |
| INTL-03 | Anomaly detection: bandwidth spikes, unusual behavior, topology changes | Anomaly detector compares current telemetry against baselines using z-score thresholds |
| INTL-04 | Capacity planning: AP load distribution, bandwidth trends, growth | Tool: query_capacity_data returns client counts, bandwidth trends, AP utilization |
| INTL-05 | Tool-use to query telemetry store, fetch device details, compare baselines | 6-8 betaZodTool definitions with Zod input schemas querying SQLite directly |
| INTL-06 | Delta-only payloads to manage API costs | Snapshot diffing: store last analysis state, send only changed metrics/events |
| INTL-07 | Recommendations with severity, confidence, affected devices, action items | Structured output schema enforced via tool definitions and system prompt |
| INTL-08 | Prompt caching for static context (network topology, device inventory) | cache_control on system prompt + tool definitions; 5-min TTL sufficient for 15-min cycles |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| @anthropic-ai/sdk | ^0.78.0 | Claude API client with tool-use | Official SDK, provides betaZodTool helper and prompt caching support |
| better-sqlite3 | ^12.6.2 | Already installed -- SQLite queries for tools | Synchronous reads are ideal for tool execution (no async overhead) |
| zod | ^4.3.6 | Already installed -- tool input schema validation | SDK's betaZodTool uses Zod directly for type-safe tool definitions |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| pino | ^10.3.1 | Already installed -- logging | All intelligence module logging |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Manual agentic loop | SDK toolRunner | toolRunner is simpler but doesn't expose prompt caching control or token tracking per turn |
| Claude Haiku 3.5 for analysis | Sonnet 4.5 | Haiku is 3.75x cheaper; use Sonnet only for complex deep-analysis or user-triggered queries |
| Raw SQL in tools | ORM/query builder | Direct SQL is simpler, faster, matches existing codebase patterns |

**Installation:**
```bash
npm install @anthropic-ai/sdk
```

Only one new dependency. Everything else is already installed.

## Architecture Patterns

### Recommended Project Structure
```
src/
  baseline/
    engine.ts              # Baseline computation from telemetry data
    types.ts               # Baseline types (BaselineProfile, etc.)
    __tests__/
      engine.test.ts
  intelligence/
    agent.ts               # Claude agentic loop orchestrator
    tools.ts               # Tool definitions (betaZodTool)
    tool-handlers.ts       # SQLite query implementations for each tool
    delta.ts               # Delta computation (changes since last analysis)
    prompts.ts             # System prompt, analysis prompt templates
    types.ts               # Recommendation, AnalysisResult types
    __tests__/
      agent.test.ts
      tools.test.ts
      tool-handlers.test.ts
      delta.test.ts
  anomaly/
    detector.ts            # Z-score anomaly detection against baselines
    tracker.ts             # Anomaly lifecycle (detect, track, resolve, suppress)
    __tests__/
      detector.test.ts
      tracker.test.ts
```

### Pattern 1: Manual Agentic Loop with Prompt Caching

**What:** Implement the tool-use loop manually rather than using `toolRunner` to control caching and token tracking.
**When to use:** When you need prompt caching on static context and per-turn token usage tracking.
**Example:**
```typescript
// Source: https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use
import Anthropic from '@anthropic-ai/sdk';

async function runAnalysis(
  client: Anthropic,
  systemPrompt: Anthropic.MessageCreateParams['system'],
  tools: Anthropic.Tool[],
  userMessage: string,
  maxTurns: number = 10,
): Promise<Anthropic.Message> {
  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: userMessage },
  ];

  for (let turn = 0; turn < maxTurns; turn++) {
    const response = await client.messages.create({
      model: 'claude-haiku-4-20250506',
      max_tokens: 4096,
      system: systemPrompt,
      tools,
      messages,
      // Automatic prompt caching for system + tools
      cache_control: { type: 'ephemeral' },
    });

    messages.push({ role: 'assistant', content: response.content });

    if (response.stop_reason !== 'tool_use') {
      return response; // Final answer
    }

    // Execute tools
    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type === 'tool_use') {
        const result = await executeToolFunction(block.name, block.input);
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: JSON.stringify(result),
        });
      }
    }

    messages.push({ role: 'user', content: toolResults });
  }

  throw new Error('Max turns exceeded');
}
```

### Pattern 2: betaZodTool for Type-Safe Tool Definitions

**What:** Define tools with Zod schemas for automatic input validation and TypeScript types.
**When to use:** All tool definitions in this project (Zod is already a dependency).
**Example:**
```typescript
// Source: https://github.com/anthropics/anthropic-sdk-typescript/blob/main/helpers.md
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

const queryRfMetrics = betaZodTool({
  name: 'query_rf_metrics',
  description: 'Query RF environment metrics for access points. Returns channel utilization, satisfaction, interference data, and baseline comparisons per AP radio.',
  inputSchema: z.object({
    device_mac: z.string().optional().describe('Filter by specific AP MAC address'),
    hours_back: z.number().default(1).describe('How many hours of data to retrieve'),
    include_baselines: z.boolean().default(true).describe('Include baseline comparisons'),
  }),
  run: async (input) => {
    // Execute SQLite queries
    return JSON.stringify(queryRfFromDb(input));
  },
});
```

### Pattern 3: Delta-Only Payloads

**What:** Track what was sent in the last analysis and only send changes.
**When to use:** Every scheduled analysis cycle to minimize token usage.
**Example:**
```typescript
interface AnalysisSnapshot {
  timestamp: string;
  deviceCount: number;
  clientCount: number;
  alarmHashes: string[];  // Hash of active alarms
  metricDigest: Record<string, number>;  // key metric summary values
}

function computeDelta(
  previous: AnalysisSnapshot | null,
  current: AnalysisSnapshot,
): string {
  if (!previous) return 'Initial analysis - full snapshot provided.';

  const changes: string[] = [];
  if (current.deviceCount !== previous.deviceCount) {
    changes.push(`Device count: ${previous.deviceCount} -> ${current.deviceCount}`);
  }
  // ... compare other fields
  // Include new alarms not in previous hashes
  // Include metrics that deviated significantly

  return changes.length > 0
    ? `Changes since last analysis:\n${changes.join('\n')}`
    : 'No significant changes since last analysis.';
}
```

### Pattern 4: Baseline Computation with Exponential Moving Average

**What:** Compute baselines using weighted averages that adapt to gradual changes.
**When to use:** Populating the `baselines` table from `telemetry_hourly` data.
**Example:**
```typescript
// hour_of_week: 0-167 (24 hours * 7 days)
function computeHourOfWeek(timestamp: string): number {
  const d = new Date(timestamp);
  return d.getUTCDay() * 24 + d.getUTCHours();
}

interface BaselineUpdate {
  device_mac: string;
  metric: string;
  hour_of_week: number;
  avg_value: number;
  stddev: number;
  sample_count: number;
}

// Use INSERT OR REPLACE with UNIQUE constraint for idempotent updates
function updateBaseline(db: Database, update: BaselineUpdate): void {
  db.prepare(`
    INSERT INTO baselines (device_mac, metric, hour_of_week, avg_value, stddev, sample_count, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_mac, metric, hour_of_week)
    DO UPDATE SET
      avg_value = (baselines.avg_value * baselines.sample_count + excluded.avg_value) / (baselines.sample_count + 1),
      stddev = excluded.stddev,
      sample_count = baselines.sample_count + 1,
      updated_at = excluded.updated_at
  `).run(
    update.device_mac, update.metric, update.hour_of_week,
    update.avg_value, update.stddev, update.sample_count,
    new Date().toISOString()
  );
}
```

### Anti-Patterns to Avoid
- **Sending full telemetry dumps to Claude:** Token costs explode. Always summarize data in tools, let Claude request details via follow-up tool calls.
- **Using Claude for math:** Baseline computation (averages, stddev, z-scores) should be pure TypeScript/SQL. Claude reasons over the computed results.
- **Storing conversation history in SQLite:** The agentic loop's message history is ephemeral per analysis run. Only persist the final recommendations.
- **One giant tool:** Split into focused tools (RF, security, capacity, etc.) so Claude can request only what it needs per analysis type.
- **Blocking the event loop during analysis:** Claude API calls are async and may take 5-30 seconds. Run analysis in a separate async context, don't block the scheduler or WebSocket listener.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Claude API integration | HTTP client wrapper | @anthropic-ai/sdk | Handles auth, retries, streaming, type safety, tool helpers |
| Tool input validation | Manual JSON parsing | betaZodTool with Zod schemas | Automatic validation, TypeScript types, error messages |
| Prompt caching | Manual header management | SDK's cache_control parameter | SDK handles cache breakpoints, TTL, token tracking |
| Statistical functions (mean, stddev) | npm stats library | Inline SQL aggregates + simple TypeScript | Only need mean + stddev; SQL AVG() and manual stddev are trivial |

**Key insight:** The Anthropic SDK handles the hardest parts (agentic loop, tool serialization, caching). The baseline engine is straightforward SQL aggregation. Don't add unnecessary dependencies.

## Common Pitfalls

### Pitfall 1: Token Cost Explosion
**What goes wrong:** Sending full telemetry data in the user message instead of letting Claude query via tools.
**Why it happens:** Seems simpler to dump data upfront.
**How to avoid:** Tools return paginated/filtered data. System prompt describes what's available. Claude requests what it needs. Track `usage.input_tokens` per analysis and alert if above threshold.
**Warning signs:** Input token count above 10K per scheduled analysis.

### Pitfall 2: Prompt Cache Misses
**What goes wrong:** Cache_control is set but cache never hits because content changes between requests.
**Why it happens:** System prompt includes dynamic data (timestamps, counts) that invalidate the cache.
**How to avoid:** Static system prompt + tool definitions get cache_control. Dynamic context (delta payload, current time) goes in the user message, AFTER the cached content.
**Warning signs:** `cache_creation_input_tokens` consistently high, `cache_read_input_tokens` near zero.

### Pitfall 3: Baseline Cold Start
**What goes wrong:** Agent produces noisy, inaccurate recommendations before baselines are established.
**Why it happens:** Insufficient observation data leads to unreliable stddev values.
**How to avoid:** BASE-06 observation mode: require minimum `sample_count` per baseline row (e.g., 168 = one full week of hourly samples) before enabling recommendations. Config flag `baseline_observation_days` (default 7).
**Warning signs:** High false-positive rate in anomaly detection during first week.

### Pitfall 4: Recommendation Spam
**What goes wrong:** Same recommendation generated every analysis cycle.
**Why it happens:** No deduplication or tracking of previously issued recommendations.
**How to avoid:** Hash recommendation (type + affected_devices + title), check `recommendations` table for existing active recommendation with same hash before inserting. Track `acted_on` status.
**Warning signs:** Duplicate recommendation titles in the database.

### Pitfall 5: Tool Result Ordering
**What goes wrong:** Claude API returns 400 errors during agentic loop.
**Why it happens:** Tool result blocks must come BEFORE any text blocks in a user message. Text AFTER tool results is fine; text BEFORE causes errors.
**How to avoid:** Always construct tool result messages as arrays of `tool_result` blocks only, no text mixed in.
**Warning signs:** 400 errors with "tool_result" in the error message.

### Pitfall 6: Missing ANTHROPIC_API_KEY
**What goes wrong:** Agent crashes on startup when Claude API key is not set.
**Why it happens:** Intelligence module added but env var not configured.
**How to avoid:** Validate ANTHROPIC_API_KEY at startup. If missing, log warning and disable intelligence features (continue raw monitoring per OPS-04 pattern foreshadowed in Phase 5).
**Warning signs:** Crash during pipeline initialization.

## Code Examples

### Tool Definition Pattern (All Tools Follow This)
```typescript
// Source: https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import type Database from 'better-sqlite3';

export function createQueryDevicesTool(db: Database.Database) {
  return betaZodTool({
    name: 'query_devices',
    description: 'Query the device inventory. Returns device MAC, name, type, model, firmware, and last-seen timestamp. Use to understand network topology and identify devices for analysis.',
    inputSchema: z.object({
      type: z.enum(['uap', 'usw', 'ugw']).optional().describe('Filter by device type: uap=AP, usw=switch, ugw=gateway'),
      limit: z.number().default(50).describe('Max results to return'),
    }),
    run: async (input) => {
      let sql = 'SELECT mac, name, type, model, firmware, last_seen FROM devices';
      const params: unknown[] = [];
      if (input.type) {
        sql += ' WHERE type = ?';
        params.push(input.type);
      }
      sql += ' ORDER BY last_seen DESC LIMIT ?';
      params.push(input.limit);
      const rows = db.prepare(sql).all(...params);
      return JSON.stringify(rows);
    },
  });
}
```

### System Prompt Structure
```typescript
const SYSTEM_PROMPT: Anthropic.TextBlockParam[] = [
  {
    type: 'text',
    text: `You are UniFi Sentinel, a network analysis agent. You monitor a UniFi network and produce actionable recommendations.

## Your Role
- Analyze RF environment, security posture, anomalies, and capacity
- Compare current metrics against established baselines
- Produce recommendations with severity (critical/warning/info), confidence (0-1), affected devices, and specific action items

## Output Format
After using tools to gather data, produce a JSON array of recommendations:
[{
  "type": "rf|security|anomaly|capacity",
  "severity": "critical|warning|info",
  "confidence": 0.0-1.0,
  "title": "Short description",
  "detail": "Detailed explanation with specific values and comparisons",
  "affected_devices": ["mac1", "mac2"],
  "action_items": ["Specific step 1", "Specific step 2"]
}]

## Guidelines
- Only recommend actions the user can take in the UniFi controller
- Include specific values (e.g., "Channel utilization on AP-Living-Room radio ng is 78%, baseline is 32%")
- Set confidence based on data quality (low sample_count = lower confidence)
- Do not recommend changes if current values are within 2 stddev of baseline`,
    cache_control: { type: 'ephemeral' },
  },
];
```

### Prompt Caching on Tool Definitions
```typescript
// Source: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
// Place cache_control on the LAST tool to cache all tools up to that point
const tools = [
  queryDevicesTool,
  queryRfMetricsTool,
  querySecurityDataTool,
  queryCapacityDataTool,
  queryBaselinesTool,
  queryAnomalies,
  {
    ...queryTopologyChangesTool,
    cache_control: { type: 'ephemeral' as const },  // Caches all tools
  },
];
```

### Anomaly Detection with Z-Score
```typescript
interface AnomalyResult {
  device_mac: string;
  metric: string;
  expected: number;
  actual: number;
  zScore: number;
  severity: 'critical' | 'warning' | 'info';
}

function detectAnomalies(
  db: Database.Database,
  hourOfWeek: number,
  threshold: number = 2.5,
): AnomalyResult[] {
  // Compare current telemetry_raw against baselines for this hour_of_week
  const rows = db.prepare(`
    SELECT
      t.device_mac,
      t.metric,
      t.value AS actual,
      b.avg_value AS expected,
      b.stddev,
      b.sample_count
    FROM telemetry_raw t
    JOIN baselines b ON t.device_mac = b.device_mac
      AND t.metric = b.metric
      AND b.hour_of_week = ?
    WHERE t.timestamp > datetime('now', '-30 minutes')
      AND b.sample_count >= 24
      AND b.stddev > 0
  `).all(hourOfWeek) as Array<{
    device_mac: string; metric: string;
    actual: number; expected: number; stddev: number; sample_count: number;
  }>;

  return rows
    .map(row => {
      const zScore = Math.abs(row.actual - row.expected) / row.stddev;
      return {
        device_mac: row.device_mac,
        metric: row.metric,
        expected: row.expected,
        actual: row.actual,
        zScore,
        severity: zScore > 4 ? 'critical' as const
          : zScore > threshold ? 'warning' as const
          : 'info' as const,
      };
    })
    .filter(a => a.zScore > threshold);
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Custom HTTP for Claude API | @anthropic-ai/sdk with betaZodTool | 2024+ | Type-safe tools, automatic validation |
| Manual tool loop | SDK toolRunner (beta) or manual loop with caching | 2025 | Simpler code, but manual loop needed for cache control |
| No prompt caching | cache_control: { type: "ephemeral" } | 2024 | 90% input cost reduction on cache hits |
| Haiku 3 for cheap tasks | Haiku 3.5 or Haiku 4.5 | 2025 | Better reasoning at similar price points |

**Model recommendation for scheduled analysis:**
- **Claude Haiku 3.5** (`claude-3-5-haiku-20241022`): $0.80/$4 MTok. Best cost/performance for routine 15-min scheduled analysis. Good tool-use capabilities.
- **Claude Sonnet 4.5** (`claude-sonnet-4-5-20250929`): $3/$15 MTok. For complex analysis or user-triggered deep dives (Phase 4 CLI queries). 3.75x more expensive but significantly better reasoning.
- Make model configurable in YAML config so users can choose their cost/quality tradeoff.

## Open Questions

1. **Topology change detection granularity**
   - What we know: `devices` table stores current snapshot with `raw_json`. Need to detect changes.
   - What's unclear: Should we diff raw_json or just track specific fields (firmware, name, model)?
   - Recommendation: Track specific fields only. Create a `topology_events` table with `event_type` (added/removed/changed), `device_mac`, `field`, `old_value`, `new_value`, `detected_at`. Diff on each device collection cycle.

2. **Recommendation deduplication window**
   - What we know: Same issues will be detected repeatedly.
   - What's unclear: How long to suppress a duplicate recommendation before re-issuing?
   - Recommendation: 24-hour deduplication window. Hash = SHA256(type + sorted affected_devices + title). Check for active (not resolved) recommendations with same hash created within 24h.

3. **betaZodTool stability**
   - What we know: `betaZodTool` is in `@anthropic-ai/sdk/helpers/beta/zod` -- "beta" namespace.
   - What's unclear: Whether it will graduate to stable or change API.
   - Recommendation: Use it -- the tool definition pattern is stable even if import path changes. Wrap in a project helper to isolate import changes.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 4.0.18 |
| Config file | vitest.config.ts |
| Quick run command | `npx vitest run --reporter=verbose` |
| Full suite command | `npx vitest run --reporter=verbose` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| BASE-01 | Learn traffic patterns per AP | unit | `npx vitest run src/baseline/__tests__/engine.test.ts -t "computes baseline"` | No - Wave 0 |
| BASE-02 | Baseline per hour_of_week | unit | `npx vitest run src/baseline/__tests__/engine.test.ts -t "hour_of_week"` | No - Wave 0 |
| BASE-03 | Store/track recommendations | unit | `npx vitest run src/intelligence/__tests__/agent.test.ts -t "stores recommendation"` | No - Wave 0 |
| BASE-04 | Track topology changes | unit | `npx vitest run src/anomaly/__tests__/tracker.test.ts -t "topology"` | No - Wave 0 |
| BASE-05 | Anomaly history + suppression | unit | `npx vitest run src/anomaly/__tests__/tracker.test.ts -t "suppress"` | No - Wave 0 |
| BASE-06 | Observation-only mode | unit | `npx vitest run src/baseline/__tests__/engine.test.ts -t "observation mode"` | No - Wave 0 |
| INTL-01 | RF analysis recommendations | unit | `npx vitest run src/intelligence/__tests__/tool-handlers.test.ts -t "rf"` | No - Wave 0 |
| INTL-02 | Security posture analysis | unit | `npx vitest run src/intelligence/__tests__/tool-handlers.test.ts -t "security"` | No - Wave 0 |
| INTL-03 | Anomaly detection | unit | `npx vitest run src/anomaly/__tests__/detector.test.ts` | No - Wave 0 |
| INTL-04 | Capacity planning | unit | `npx vitest run src/intelligence/__tests__/tool-handlers.test.ts -t "capacity"` | No - Wave 0 |
| INTL-05 | Tool-use query telemetry | unit | `npx vitest run src/intelligence/__tests__/tools.test.ts` | No - Wave 0 |
| INTL-06 | Delta-only payloads | unit | `npx vitest run src/intelligence/__tests__/delta.test.ts` | No - Wave 0 |
| INTL-07 | Structured recommendations | unit | `npx vitest run src/intelligence/__tests__/agent.test.ts -t "recommendation format"` | No - Wave 0 |
| INTL-08 | Prompt caching static context | unit | `npx vitest run src/intelligence/__tests__/agent.test.ts -t "cache"` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run --reporter=verbose`
- **Per wave merge:** `npx vitest run --reporter=verbose`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `src/baseline/__tests__/engine.test.ts` -- covers BASE-01, BASE-02, BASE-06
- [ ] `src/anomaly/__tests__/detector.test.ts` -- covers INTL-03
- [ ] `src/anomaly/__tests__/tracker.test.ts` -- covers BASE-04, BASE-05
- [ ] `src/intelligence/__tests__/tools.test.ts` -- covers INTL-05
- [ ] `src/intelligence/__tests__/tool-handlers.test.ts` -- covers INTL-01, INTL-02, INTL-04
- [ ] `src/intelligence/__tests__/delta.test.ts` -- covers INTL-06
- [ ] `src/intelligence/__tests__/agent.test.ts` -- covers BASE-03, INTL-07, INTL-08
- [ ] Framework install: `npm install @anthropic-ai/sdk` -- new dependency

## Sources

### Primary (HIGH confidence)
- [Anthropic Tool Use Docs](https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use) - Tool definition format, agentic loop pattern, tool_result ordering rules
- [Anthropic Prompt Caching Docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) - cache_control syntax, TTL options, pricing multipliers, minimum token thresholds
- [Anthropic Pricing](https://platform.claude.com/docs/en/about-claude/pricing) - Per-model token costs, cache read/write multipliers, tool use overhead tokens
- [Anthropic SDK TypeScript](https://github.com/anthropics/anthropic-sdk-typescript) - betaZodTool, toolRunner, SDK helpers

### Secondary (MEDIUM confidence)
- [Anthropic SDK npm](https://www.npmjs.com/package/@anthropic-ai/sdk) - Current version 0.78.0, confirmed 17 days old
- [Anthropic SDK helpers.md](https://github.com/anthropics/anthropic-sdk-typescript/blob/main/helpers.md) - betaZodTool API, ToolError class, streaming support

### Tertiary (LOW confidence)
- betaZodTool graduation timeline -- "beta" label may persist, API shape appears stable

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - Official Anthropic SDK docs verified, only 1 new dependency
- Architecture: HIGH - Tool-use pattern is well-documented, baseline math is straightforward
- Pitfalls: HIGH - Token cost and caching pitfalls verified against official pricing docs
- Baseline computation: MEDIUM - hour_of_week approach is standard but observation period threshold (168 samples) is a judgment call

**Research date:** 2026-03-08
**Valid until:** 2026-04-08 (stable -- Anthropic SDK and pricing are well-established)
