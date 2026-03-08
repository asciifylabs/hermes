---
phase: 01-foundation
plan: 01
subsystem: infra
tags: [typescript, zod, pino, yaml, vitest, config]

requires: []
provides:
  - TypeScript project scaffold with ES modules and vitest
  - Zod v4 config schema (SentinelConfigSchema) with nested defaults
  - YAML config loader with merge-over-defaults and Zod validation
  - Environment variable credential loader (getCredentials)
  - Pino logger factory with redaction and pretty mode (createLogger)
affects: [01-02, 01-03, 02-data-pipeline]

tech-stack:
  added: [better-sqlite3, axios, zod, pino, js-yaml, tough-cookie, axios-cookiejar-support, vitest, tsx, typescript, pino-pretty]
  patterns: [Zod v4 schema with explicit nested defaults, pino structured logging with field redaction, YAML config with env var credentials]

key-files:
  created:
    - src/config/schema.ts
    - src/config/loader.ts
    - src/config/defaults.ts
    - src/logging/logger.ts
    - src/types.ts
    - config/sentinel.example.yaml
    - tsconfig.json
    - vitest.config.ts
    - src/config/__tests__/loader.test.ts
    - src/logging/__tests__/logger.test.ts
  modified: []

key-decisions:
  - "Zod v4 requires explicit nested defaults (not empty object defaults like v3)"
  - "unifi.host defaults to 'localhost' to allow schema to parse with all defaults"
  - "createLogger accepts optional dest stream parameter for testability"

patterns-established:
  - "Zod v4 nested object defaults: provide full value objects, not empty {}"
  - "Logger testability: pass writable stream as dest, parse JSON output in tests"
  - "Config loading: YAML file optional, Zod .parse() applies all defaults"

requirements-completed: [OPS-01, OPS-05, OPS-06]

duration: 4min
completed: 2026-03-08
---

# Phase 1 Plan 1: Project Scaffolding Summary

**TypeScript project with Zod v4 YAML config system, env-var credentials, and pino structured logging with field redaction**

## Performance

- **Duration:** 4 min
- **Started:** 2026-03-08T12:52:51Z
- **Completed:** 2026-03-08T12:57:15Z
- **Tasks:** 2
- **Files modified:** 13

## Accomplishments
- TypeScript ES module project with vitest, all Phase 1 dependencies installed
- Config system: YAML loading, Zod v4 validation with nested defaults, env-var credentials
- Logging: pino factory with level control, field redaction, child loggers, pino-pretty support
- 14 passing tests (9 config + 5 logger)

## Task Commits

Each task was committed atomically:

1. **Task 1: Project scaffolding and configuration system** - `985df43` (feat)
2. **Task 2: Structured logging with pino** - `3c79024` (feat)

## Files Created/Modified
- `package.json` - Project metadata, scripts, all Phase 1 dependencies
- `tsconfig.json` - TypeScript ES2022 + NodeNext module config
- `vitest.config.ts` - Test framework configuration
- `.gitignore` - Excludes node_modules, dist, data, secrets
- `src/types.ts` - Shared ControllerType union type
- `src/config/schema.ts` - Zod v4 SentinelConfigSchema with all defaults
- `src/config/defaults.ts` - DEFAULT_CONFIG_PATH constant
- `src/config/loader.ts` - loadConfig (YAML + defaults) and getCredentials (env vars)
- `config/sentinel.example.yaml` - Documented example config with all options
- `src/logging/logger.ts` - createLogger factory with redaction and pretty mode
- `src/config/__tests__/loader.test.ts` - 9 tests for config loading and credentials
- `src/logging/__tests__/logger.test.ts` - 5 tests for logger behavior

## Decisions Made
- Used Zod v4 (installed version) instead of v3 API from RESEARCH.md -- required explicit nested default objects since v4 does not re-parse default values through inner schemas
- Added `unifi.host` default of `'localhost'` so SentinelConfigSchema can parse with all defaults (behavior spec requires loadConfig with nonexistent file to return valid config)
- Added optional `dest` parameter to createLogger for testability -- allows piping output to writable streams for JSON assertion in tests

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Zod v4 nested default behavior differs from v3**
- **Found during:** Task 1 (config schema creation)
- **Issue:** Zod v4 `.default({})` on nested objects does not apply inner field defaults -- v3 API from RESEARCH.md would not produce correct defaults
- **Fix:** Provided explicit full default value objects for all nested schemas (database, logging, unifi, retention)
- **Files modified:** src/config/schema.ts
- **Verification:** All 9 config tests pass, defaults match behavior spec exactly
- **Committed in:** 985df43 (Task 1 commit)

**2. [Rule 1 - Bug] unifi.host needed a default for all-defaults parse**
- **Found during:** Task 1 (writing tests)
- **Issue:** Behavior spec requires `loadConfig('nonexistent.yaml')` to return valid config, but unifi.host had `z.string().min(1)` with no default
- **Fix:** Changed to `z.string().default('localhost')` and added unifi object default
- **Files modified:** src/config/schema.ts
- **Verification:** Test "returns valid SentinelConfig with all defaults" passes
- **Committed in:** 985df43 (Task 1 commit)

---

**Total deviations:** 2 auto-fixed (1 blocking, 1 bug)
**Impact on plan:** Both fixes necessary for Zod v4 compatibility and behavior spec compliance. No scope creep.

## Issues Encountered
None beyond the Zod v4 deviations documented above.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- Config system and logger ready for use by all other Phase 1 plans
- Plan 01-02 (UniFi API client) can import loadConfig, getCredentials, createLogger
- Plan 01-03 (SQLite persistence) can import SentinelConfig for database settings

---
*Phase: 01-foundation*
*Completed: 2026-03-08*
