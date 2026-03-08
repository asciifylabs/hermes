---
phase: 1
slug: foundation
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-08
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^3.x |
| **Config file** | none — Wave 0 installs |
| **Quick run command** | `npx vitest run --reporter=verbose` |
| **Full suite command** | `npx vitest run --coverage` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run --reporter=verbose`
- **After every plan wave:** Run `npx vitest run --coverage`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 1-01-01 | 01 | 1 | AUTH-01 | unit | `npx vitest run src/unifi/__tests__/auth.test.ts -t "login"` | ❌ W0 | ⬜ pending |
| 1-01-02 | 01 | 1 | AUTH-02 | unit | `npx vitest run src/unifi/__tests__/detector.test.ts` | ❌ W0 | ⬜ pending |
| 1-01-03 | 01 | 1 | AUTH-03 | unit | `npx vitest run src/unifi/__tests__/auth.test.ts -t "refresh"` | ❌ W0 | ⬜ pending |
| 1-01-04 | 01 | 1 | AUTH-04 | unit | `npx vitest run src/unifi/__tests__/client.test.ts -t "reconnect"` | ❌ W0 | ⬜ pending |
| 1-01-05 | 01 | 1 | AUTH-05 | unit | `npx vitest run src/unifi/__tests__/client.test.ts -t "self-signed"` | ❌ W0 | ⬜ pending |
| 1-02-01 | 02 | 1 | PERS-01 | unit | `npx vitest run src/db/__tests__/connection.test.ts` | ❌ W0 | ⬜ pending |
| 1-02-02 | 02 | 1 | PERS-02 | unit | `npx vitest run src/db/__tests__/schema.test.ts` | ❌ W0 | ⬜ pending |
| 1-02-03 | 02 | 1 | PERS-03 | unit | `npx vitest run src/db/__tests__/retention.test.ts` | ❌ W0 | ⬜ pending |
| 1-02-04 | 02 | 1 | PERS-04 | unit | `npx vitest run src/db/__tests__/downsampler.test.ts` | ❌ W0 | ⬜ pending |
| 1-02-05 | 02 | 1 | PERS-05 | unit | `npx vitest run src/db/__tests__/batch-writer.test.ts` | ❌ W0 | ⬜ pending |
| 1-03-01 | 03 | 1 | OPS-01 | unit | `npx vitest run src/config/__tests__/loader.test.ts` | ❌ W0 | ⬜ pending |
| 1-03-02 | 03 | 1 | OPS-05 | unit | `npx vitest run src/config/__tests__/loader.test.ts -t "credentials"` | ❌ W0 | ⬜ pending |
| 1-03-03 | 03 | 1 | OPS-06 | unit | `npx vitest run src/logging/__tests__/logger.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `vitest.config.ts` — Vitest configuration with TypeScript support
- [ ] `tsconfig.json` — TypeScript configuration
- [ ] `package.json` — Project initialization with all dependencies
- [ ] `src/unifi/__tests__/auth.test.ts` — stubs for AUTH-01, AUTH-03
- [ ] `src/unifi/__tests__/detector.test.ts` — stubs for AUTH-02
- [ ] `src/unifi/__tests__/client.test.ts` — stubs for AUTH-04, AUTH-05
- [ ] `src/db/__tests__/connection.test.ts` — stubs for PERS-01
- [ ] `src/db/__tests__/schema.test.ts` — stubs for PERS-02
- [ ] `src/db/__tests__/retention.test.ts` — stubs for PERS-03
- [ ] `src/db/__tests__/downsampler.test.ts` — stubs for PERS-04
- [ ] `src/db/__tests__/batch-writer.test.ts` — stubs for PERS-05
- [ ] `src/config/__tests__/loader.test.ts` — stubs for OPS-01, OPS-05
- [ ] `src/logging/__tests__/logger.test.ts` — stubs for OPS-06

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Self-signed TLS acceptance | AUTH-05 | Requires real TLS handshake with self-signed cert | Start mock HTTPS server with self-signed cert, verify connection succeeds |
| Session persistence across restart | AUTH-03 | Requires timing-based token expiry | Mock server returning 401, verify re-auth triggered |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
