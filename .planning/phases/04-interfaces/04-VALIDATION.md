---
phase: 4
slug: interfaces
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-08
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^4.x (existing) |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run src/api src/cli --reporter=verbose` |
| **Full suite command** | `npx vitest run --reporter=verbose` |
| **Estimated runtime** | ~30 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run src/api src/cli --reporter=verbose`
- **After every plan wave:** Run `npx vitest run --reporter=verbose`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 4-01-01 | 01 | 1 | API-01,API-02,API-03,API-05 | integration | `npx vitest run src/api/__tests__/` | ❌ W0 | ⬜ pending |
| 4-01-02 | 01 | 1 | API-04 | integration | `npx vitest run src/api/__tests__/webhooks.test.ts` | ❌ W0 | ⬜ pending |
| 4-02-01 | 02 | 1 | CLI-01,CLI-02,CLI-03,CLI-04 | unit | `npx vitest run src/cli/__tests__/cli.test.ts` | ❌ W0 | ⬜ pending |
| 4-03-01 | 03 | 2 | DASH-01,DASH-02,DASH-03 | manual | Manual browser test | N/A | ⬜ pending |
| 4-03-02 | 03 | 2 | DASH-04 | integration | `npx vitest run src/api/__tests__/events.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/api/__tests__/status.test.ts` — stubs for API-01
- [ ] `src/api/__tests__/recommendations.test.ts` — stubs for API-02
- [ ] `src/api/__tests__/telemetry.test.ts` — stubs for API-03
- [ ] `src/api/__tests__/webhooks.test.ts` — stubs for API-04
- [ ] `src/api/__tests__/server.test.ts` — stubs for API-05
- [ ] `src/api/__tests__/events.test.ts` — stubs for DASH-04
- [ ] `src/cli/__tests__/cli.test.ts` — stubs for CLI-01..04

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Dashboard loads in browser | DASH-01 | Requires browser rendering | Open http://localhost:3000, verify layout renders |
| Recommendations with severity colors | DASH-02 | Visual verification needed | Check severity badges render with correct colors |
| Chart.js renders historical charts | DASH-03 | Canvas rendering | Verify time-series charts appear with data |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
