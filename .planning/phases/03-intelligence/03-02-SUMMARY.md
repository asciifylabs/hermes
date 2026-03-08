---
phase: 03-intelligence
plan: 02
subsystem: intelligence
tags: [anthropic-sdk, betaZodTool, zod, sqlite, tool-use, claude-agent]

# Dependency graph
requires:
  - phase: 01-foundation
    provides: SQLite schema with devices, telemetry_raw, telemetry_hourly, baselines, anomalies tables
  - phase: 02-data-pipeline
    provides: Collectors that populate telemetry_raw and devices tables
provides:
  - 7 betaZodTool definitions for Claude agent tool-use
  - SQLite query handlers for devices, RF, security, capacity, baselines, anomalies, topology
  - Intelligence type system (Recommendation, AnalysisResult, ToolHandlers)
affects: [03-intelligence agent, 04-interfaces CLI]

# Tech tracking
tech-stack:
  added: ["@anthropic-ai/sdk"]
  patterns: ["betaZodTool with Zod input schemas", "factory function for tool handlers (createToolHandlers)", "factory function for tools (createTools)", "cache_control on last tool for prompt caching"]

key-files:
  created:
    - src/intelligence/types.ts
    - src/intelligence/tools.ts
    - src/intelligence/tool-handlers.ts
    - src/intelligence/__tests__/tools.test.ts
    - src/intelligence/__tests__/tool-handlers.test.ts
  modified:
    - package.json
    - package-lock.json

key-decisions:
  - "betaZodTool used directly from @anthropic-ai/sdk/helpers/beta/zod -- beta API is stable enough"
  - "Tool handlers return plain objects; tools layer handles JSON.stringify"
  - "RF baseline join uses current hour_of_week for time-appropriate comparison"
  - "Security data derives unknown clients by excluding managed devices from client_signal metric"
  - "Topology changes classified by last_seen recency (recent/stale/new) rather than separate events table"

patterns-established:
  - "createToolHandlers(db) factory: all SQLite queries in one module, returns typed handler object"
  - "createTools(db) factory: all betaZodTool definitions in one module, wired to handlers"
  - "cache_control: { type: 'ephemeral' } on last tool definition for prompt caching"

requirements-completed: [INTL-01, INTL-02, INTL-04, INTL-05]

# Metrics
duration: 5min
completed: 2026-03-08
---

# Phase 3 Plan 2: Claude Agent Tools Summary

**7 betaZodTool definitions with Zod schemas querying SQLite via typed handler functions for RF, security, capacity, baselines, anomalies, and topology analysis**

## Performance

- **Duration:** 5 min
- **Started:** 2026-03-08T14:00:08Z
- **Completed:** 2026-03-08T14:05:01Z
- **Tasks:** 3 (Task 0 + 2 TDD tasks)
- **Files modified:** 7

## Accomplishments
- Installed @anthropic-ai/sdk and defined comprehensive intelligence type system
- Built 7 SQLite query handlers covering all analysis domains with filtering and baseline joins
- Created 7 betaZodTool definitions with descriptive Zod schemas and cache_control for prompt caching
- 36 tests covering handler queries, tool shapes, JSON output, and filtering logic

## Task Commits

Each task was committed atomically:

1. **Task 0: Install SDK and create types** - `e6f8a52` (feat)
2. **Task 1: Tool handler functions** - `4de3ad1` (test: RED), `b600e3c` (feat: GREEN)
3. **Task 2: betaZodTool definitions** - `77ae8cd` (test: RED), `f3aa21c` (feat: GREEN)

_Note: TDD tasks have RED+GREEN commits_

## Files Created/Modified
- `src/intelligence/types.ts` - AnalysisType, Recommendation, AnalysisResult, DeviceInfo, RfMetricRow, SecurityDataResult, CapacityDataResult, BaselineRow, AnomalyRow, TopologyChange, ToolHandlers, and input types
- `src/intelligence/tool-handlers.ts` - createToolHandlers factory with 7 SQLite query functions
- `src/intelligence/tools.ts` - createTools factory with 7 betaZodTool definitions using Zod schemas
- `src/intelligence/__tests__/tool-handlers.test.ts` - 23 tests for handler queries
- `src/intelligence/__tests__/tools.test.ts` - 13 tests for tool definitions
- `package.json` - Added @anthropic-ai/sdk dependency

## Decisions Made
- Used betaZodTool directly from SDK beta path -- API is stable even if import path changes
- Tool handlers return plain objects, tools layer stringifies -- clean separation of concerns
- RF baseline join uses current UTC hour_of_week for time-appropriate baseline comparison
- Security unknown clients identified by MACs in telemetry_raw not present in devices table
- Topology changes use last_seen-based classification rather than a separate events table (simpler, sufficient for initial implementation)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed baseline test using hardcoded hour_of_week**
- **Found during:** Task 1 (tool handlers GREEN)
- **Issue:** Test seeded baselines at hour_of_week=36 but query joins on current hour_of_week which varies at runtime
- **Fix:** Changed test to seed baselines at currentHourOfWeek() computed dynamically
- **Files modified:** src/intelligence/__tests__/tool-handlers.test.ts
- **Verification:** Test passes regardless of when it runs
- **Committed in:** b600e3c (Task 1 GREEN commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** Minor test fix for correctness. No scope creep.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Tool definitions and handlers ready for the Claude agentic loop (03-03 agent.ts)
- createTools(db) returns tools array compatible with Anthropic SDK messages.create()
- All tool handlers tested with in-memory SQLite

---
*Phase: 03-intelligence*
*Completed: 2026-03-08*
