---
phase: 3
slug: intelligence
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-08
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^4.x (existing) |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run --reporter=verbose` |
| **Full suite command** | `npx vitest run --reporter=verbose` |
| **Estimated runtime** | ~25 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run --reporter=verbose`
- **After every plan wave:** Run `npx vitest run --reporter=verbose`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 25 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 3-01-01 | 01 | 1 | BASE-01,BASE-02,BASE-06 | unit | `npx vitest run src/baseline/__tests__/engine.test.ts` | ❌ W0 | ⬜ pending |
| 3-01-02 | 01 | 1 | INTL-03 | unit | `npx vitest run src/anomaly/__tests__/detector.test.ts` | ❌ W0 | ⬜ pending |
| 3-01-03 | 01 | 1 | BASE-04,BASE-05 | unit | `npx vitest run src/anomaly/__tests__/tracker.test.ts` | ❌ W0 | ⬜ pending |
| 3-02-01 | 02 | 1 | INTL-05 | unit | `npx vitest run src/intelligence/__tests__/tools.test.ts` | ❌ W0 | ⬜ pending |
| 3-02-02 | 02 | 1 | INTL-01,INTL-02,INTL-04 | unit | `npx vitest run src/intelligence/__tests__/tool-handlers.test.ts` | ❌ W0 | ⬜ pending |
| 3-03-01 | 03 | 2 | INTL-06,INTL-08 | unit | `npx vitest run src/intelligence/__tests__/delta.test.ts src/intelligence/__tests__/agent.test.ts` | ❌ W0 | ⬜ pending |
| 3-03-02 | 03 | 2 | BASE-03,INTL-07 | unit | `npx vitest run src/intelligence/__tests__/agent.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `npm install @anthropic-ai/sdk` — new dependency
- [ ] `src/baseline/__tests__/engine.test.ts` — stubs for BASE-01, BASE-02, BASE-06
- [ ] `src/anomaly/__tests__/detector.test.ts` — stubs for INTL-03
- [ ] `src/anomaly/__tests__/tracker.test.ts` — stubs for BASE-04, BASE-05
- [ ] `src/intelligence/__tests__/tools.test.ts` — stubs for INTL-05
- [ ] `src/intelligence/__tests__/tool-handlers.test.ts` — stubs for INTL-01, INTL-02, INTL-04
- [ ] `src/intelligence/__tests__/delta.test.ts` — stubs for INTL-06
- [ ] `src/intelligence/__tests__/agent.test.ts` — stubs for BASE-03, INTL-07, INTL-08

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Claude produces useful recommendations | INTL-07 | Requires LLM output quality judgment | Run agent against test data, review recommendation quality |
| Prompt caching reduces costs | INTL-08 | Requires real API calls to verify cache hits | Check Anthropic dashboard for cache hit rates |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 25s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
