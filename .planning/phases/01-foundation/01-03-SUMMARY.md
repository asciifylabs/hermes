---
phase: 01-foundation
plan: 03
subsystem: database
tags: [sqlite, better-sqlite3, wal-mode, batch-writer, retention, downsampling]

requires:
  - phase: 01-foundation/01
    provides: TypeScript project scaffold, vitest, better-sqlite3 dependency
provides:
  - SQLite database initialization with WAL mode and performance pragmas
  - Schema for 7 tables (telemetry_raw/hourly/daily, devices, baselines, recommendations, anomalies)
  - BatchWriter class for transaction-batched writes with configurable flush
  - Per-table data retention with configurable thresholds
  - Automatic downsampling from raw to hourly to daily aggregates
affects: [02-data-pipeline, 03-intelligence]

tech-stack:
  added: [better-sqlite3]
  patterns: [WAL mode with performance pragmas, transaction-wrapped batch inserts, tiered downsampling with INSERT OR REPLACE]

key-files:
  created:
    - src/db/connection.ts
    - src/db/schema.ts
    - src/db/batch-writer.ts
    - src/db/retention.ts
    - src/db/downsampler.ts
    - src/db/__tests__/connection.test.ts
    - src/db/__tests__/schema.test.ts
    - src/db/__tests__/batch-writer.test.ts
    - src/db/__tests__/retention.test.ts
    - src/db/__tests__/downsampler.test.ts
  modified: []

key-decisions:
  - "UNIQUE constraints on telemetry_hourly/daily for idempotent INSERT OR REPLACE downsampling"
  - "ISO 8601 TEXT timestamps for portability, compared with string comparison in retention/downsampling"
  - "BatchWriter uses generic Record<string, unknown> with column-ordered value extraction"

patterns-established:
  - "Database init: WAL + 5 performance pragmas (synchronous, cache_size, temp_store, mmap_size, wal_autocheckpoint)"
  - "Batch writes: buffer items, flush in db.transaction() on threshold or interval"
  - "Downsampling: INSERT OR REPLACE into summary table, DELETE source rows, all in transaction"

requirements-completed: [PERS-01, PERS-02, PERS-03, PERS-04, PERS-05]

duration: 4min
completed: 2026-03-08
---

# Phase 1 Plan 3: SQLite Persistence Summary

**SQLite persistence with WAL mode, 7-table schema, transaction-batched writes, configurable retention, and idempotent raw-to-hourly-to-daily downsampling**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-08T12:59:30Z
- **Completed:** 2026-03-08T13:03:26Z
- **Tasks:** 2
- **Files modified:** 10

## Accomplishments
- Database initialization with WAL mode and 5 performance pragmas for SD card/SSD optimization
- Schema with 7 tables: telemetry_raw, telemetry_hourly, telemetry_daily, devices, baselines, recommendations, anomalies
- BatchWriter class: buffers writes, flushes in single transaction on batchSize threshold or timer interval, 1000 inserts under 500ms
- Per-table retention cleanup with configurable day thresholds
- Atomic downsampling: raw to hourly (avg/min/max/count), hourly to daily, idempotent via UNIQUE + INSERT OR REPLACE
- 30 passing tests across 5 test files

## Task Commits

Each task was committed atomically:

1. **Task 1: Database initialization and schema creation**
   - `4857059` test(01-03): add failing tests for database connection and schema
   - `c4e22e7` feat(01-03): implement database initialization and schema creation
2. **Task 2: Write batching, data retention, and downsampling**
   - `401ac4f` test(01-03): add failing tests for batch-writer, retention, downsampler
   - `55faacd` feat(01-03): implement batch-writer, retention, and downsampler

_TDD tasks have separate test and implementation commits._

## Files Created/Modified
- `src/db/connection.ts` - initDatabase with WAL mode and performance pragmas, closeDatabase
- `src/db/schema.ts` - createTables: 7 tables with indexes and UNIQUE constraints
- `src/db/batch-writer.ts` - BatchWriter generic class with add/flush/close methods
- `src/db/retention.ts` - runRetention: per-table deletion by age, returns deleted counts
- `src/db/downsampler.ts` - downsampleToHourly/downsampleToDaily: atomic aggregation
- `src/db/__tests__/connection.test.ts` - 5 tests: WAL, pragmas, walMode=false, parent dirs, close
- `src/db/__tests__/schema.test.ts` - 10 tests: all tables, columns, idempotency, indexes
- `src/db/__tests__/batch-writer.test.ts` - 5 tests: threshold flush, timer flush, empty, close, perf
- `src/db/__tests__/retention.test.ts` - 4 tests: raw/hourly/daily deletion, retention window
- `src/db/__tests__/downsampler.test.ts` - 6 tests: hourly aggregation, deletion, idempotency, daily

## Decisions Made
- Used UNIQUE constraints on (device_mac, metric, hour/day) in summary tables to enable INSERT OR REPLACE for idempotent downsampling
- All timestamp columns use TEXT type with ISO 8601 strings for portability and straightforward string comparison
- BatchWriter accepts generic Record<string, unknown> with explicit column list for prepared statement binding order

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed timezone-sensitive test for daily downsampling**
- **Found during:** Task 2 (downsampler test verification)
- **Issue:** Test used `setHours()` (local time) + `toISOString()` (UTC), causing hourly rows to span two UTC days when local timezone offset crosses midnight
- **Fix:** Changed to explicit UTC ISO strings in test data (`2026-02-15T10:00:00.000Z`)
- **Files modified:** src/db/__tests__/downsampler.test.ts
- **Verification:** All downsampler tests pass
- **Committed in:** 55faacd (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 bug)
**Impact on plan:** Test data fix only, no production code change. No scope creep.

## Issues Encountered
None beyond the timezone test fix documented above.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Database layer complete and ready for Phase 2 data pipeline integration
- BatchWriter ready for telemetry collection pipeline
- Retention and downsampling ready for scheduled job integration
- Schema supports all data types needed by intelligence layer (baselines, anomalies, recommendations)

---
*Phase: 01-foundation*
*Completed: 2026-03-08*
