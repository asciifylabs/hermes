---
phase: 5
slug: hardening
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-08
---

# Phase 5 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^4.x (existing) |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run --reporter=verbose` |
| **Full suite command** | `npx vitest run --reporter=verbose` |
| **Estimated runtime** | ~30 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run --reporter=verbose`
- **After every plan wave:** Run `npx vitest run --reporter=verbose`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 30 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 5-01-01 | 01 | 1 | OPS-02 | unit | `npx vitest run src/config/__tests__/multi-site.test.ts src/pipeline/__tests__/multi-site-pipeline.test.ts` | ❌ W0 | ⬜ pending |
| 5-01-02 | 01 | 1 | OPS-03 | unit | `npx vitest run src/metrics/__tests__/health-metrics.test.ts` | ❌ W0 | ⬜ pending |
| 5-02-01 | 02 | 1 | OPS-04 | unit | `npx vitest run src/intelligence/__tests__/circuit-breaker.test.ts src/intelligence/__tests__/analysis-queue.test.ts` | ❌ W0 | ⬜ pending |
| 5-02-02 | 02 | 1 | OPS-04 | unit | `npx vitest run src/pipeline/__tests__/degraded-mode.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/config/__tests__/multi-site.test.ts` — stubs for OPS-02 config
- [ ] `src/pipeline/__tests__/multi-site-pipeline.test.ts` — stubs for OPS-02 pipeline
- [ ] `src/metrics/__tests__/health-metrics.test.ts` — stubs for OPS-03
- [ ] `src/intelligence/__tests__/circuit-breaker.test.ts` — stubs for OPS-04 breaker
- [ ] `src/intelligence/__tests__/analysis-queue.test.ts` — stubs for OPS-04 queue
- [ ] `src/pipeline/__tests__/degraded-mode.test.ts` — stubs for OPS-04 degraded mode

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Multi-site data appears in dashboard | OPS-02 | Requires multiple UniFi sites | Configure 2+ sites, verify site selector works |
| Agent recovers after Claude API outage | OPS-04 | Requires real API failure/recovery | Kill network, verify monitoring continues, restore and verify queue drains |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
