---
phase: 01-foundation
plan: 02
subsystem: api
tags: [axios, unifi, csrf, cookie-jar, tls, exponential-backoff, zod]

requires:
  - phase: 01-foundation/01
    provides: TypeScript scaffold, Zod config schema, pino logger
provides:
  - ControllerProfile types and CONTROLLER_PROFILES record (unifi-os, self-hosted)
  - buildApiPath and getLoginPath endpoint utilities
  - detectControllerType auto-detection via endpoint probing
  - login with cookie-based auth and CSRF token extraction
  - setupAuthInterceptor for automatic 401 re-authentication and CSRF rotation
  - createUnifiClient factory with cookie jar, scoped TLS, exponential backoff
affects: [01-03, 02-data-pipeline, 03-intelligence]

tech-stack:
  added: []
  patterns: [axios cookie-jar with tough-cookie, scoped httpsAgent for self-signed TLS, response interceptor for 401 retry and CSRF rotation, exponential backoff reconnection]

key-files:
  created:
    - src/unifi/types.ts
    - src/unifi/endpoints.ts
    - src/unifi/detector.ts
    - src/unifi/auth.ts
    - src/unifi/client.ts
    - src/unifi/__tests__/detector.test.ts
    - src/unifi/__tests__/auth.test.ts
    - src/unifi/__tests__/client.test.ts
  modified: []

key-decisions:
  - "AuthState type with csrfToken and authenticated fields for login state tracking"
  - "Zod schemas use .passthrough() for defensive parsing of undocumented UniFi API responses"
  - "UnifiClient as plain object (not class) with closured state for simplicity"
  - "connect() accepts ConnectOptions for configurable retry behavior (maxRetries, delays)"

patterns-established:
  - "Controller detection: probe :443 first (UDM), fall back to :8443 (self-hosted)"
  - "CSRF handling: extract from login response, update on every response via interceptor"
  - "Self-signed TLS: scoped httpsAgent per-client, never NODE_TLS_REJECT_UNAUTHORIZED"
  - "Reconnection: exponential backoff with configurable initial/max delay and factor"

requirements-completed: [AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05]

duration: 3min
completed: 2026-03-08
---

# Phase 1 Plan 2: UniFi API Client Summary

**Custom axios-based UniFi client with controller auto-detection, cookie/CSRF auth, 401 session refresh, scoped self-signed TLS, and exponential backoff reconnection**

## Performance

- **Duration:** 3 min
- **Started:** 2026-03-08T12:59:22Z
- **Completed:** 2026-03-08T13:02:40Z
- **Tasks:** 2
- **Files modified:** 8

## Accomplishments
- Controller type auto-detection (UDM vs self-hosted) via endpoint probing with profile-based API path routing
- Cookie-based authentication with CSRF token extraction and automatic rotation on every response
- Automatic session refresh on 401 via axios response interceptor with single-retry guard
- Exponential backoff reconnection (1s to 60s) with configurable max retries
- 25 passing unit tests across detector, auth, and client modules with mocked HTTP

## Task Commits

Each task was committed atomically:

1. **Task 1: Controller type detection and API path building** - `465087c` (feat)
2. **Task 2: Auth, CSRF management, session refresh, and client assembly** - `43a0144` (feat)

_Note: TDD tasks -- tests written first (RED), implementation to pass (GREEN)_

## Files Created/Modified
- `src/unifi/types.ts` - ControllerProfile interface, CONTROLLER_PROFILES, AuthState, Zod schemas
- `src/unifi/endpoints.ts` - buildApiPath (prefix routing), getLoginPath
- `src/unifi/detector.ts` - detectControllerType with UDM/self-hosted probing
- `src/unifi/auth.ts` - login (POST + CSRF extraction), setupAuthInterceptor (401 retry + CSRF rotation)
- `src/unifi/client.ts` - createUnifiClient factory with cookie jar, scoped TLS, backoff reconnection, get/post wrappers
- `src/unifi/__tests__/detector.test.ts` - 11 tests for profiles, paths, and detection
- `src/unifi/__tests__/auth.test.ts` - 8 tests for login and interceptor behavior
- `src/unifi/__tests__/client.test.ts` - 6 tests for client creation, TLS config, and reconnection

## Decisions Made
- Used AuthState type with csrfToken and authenticated fields rather than just returning the token, for future state tracking
- Zod schemas on API responses use `.passthrough()` so unknown fields from firmware changes do not cause parse failures
- UnifiClient is a plain object factory (not a class) with closured state -- simpler API surface, no `this` binding issues
- connect() takes ConnectOptions object for test-friendly retry configuration (maxRetries, initialDelayMs, maxDelayMs, backoffFactor)

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
- CookieJar mock required class syntax (not arrow function) for `new CookieJar()` constructor call in tests -- fixed by using `class MockCookieJar {}` mock
- Exponential backoff test produced unhandled rejection warning due to async timer advancement -- resolved by using `mockImplementation` with immediate `.catch()` handler

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- UniFi client module ready for use by Phase 2 data pipeline (polling endpoints)
- Plan 01-03 (SQLite persistence) can proceed independently
- All AUTH requirements (AUTH-01 through AUTH-05) verified via unit tests with mocked HTTP

---
*Phase: 01-foundation*
*Completed: 2026-03-08*
