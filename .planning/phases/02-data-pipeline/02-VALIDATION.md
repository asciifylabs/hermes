---
phase: 2
slug: data-pipeline
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-08
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^4.x (existing from Phase 1) |
| **Config file** | vitest.config.ts |
| **Quick run command** | `npx vitest run --reporter=verbose` |
| **Full suite command** | `npx vitest run --reporter=verbose` |
| **Estimated runtime** | ~20 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run --reporter=verbose`
- **After every plan wave:** Run `npx vitest run --reporter=verbose`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 20 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 2-01-01 | 01 | 1 | COLL-01,COLL-07 | unit | `npx vitest run src/collectors/__tests__/device-collector.test.ts` | ❌ W0 | ⬜ pending |
| 2-01-02 | 01 | 1 | COLL-02 | unit | `npx vitest run src/collectors/__tests__/client-collector.test.ts` | ❌ W0 | ⬜ pending |
| 2-01-03 | 01 | 1 | COLL-03 | unit | `npx vitest run src/collectors/__tests__/rf-collector.test.ts` | ❌ W0 | ⬜ pending |
| 2-01-04 | 01 | 1 | COLL-04,COLL-05,COLL-06 | unit | `npx vitest run src/collectors/__tests__/` | ❌ W0 | ⬜ pending |
| 2-01-05 | 01 | 1 | COLL-08,COLL-09 | unit | `npx vitest run src/collectors/__tests__/` | ❌ W0 | ⬜ pending |
| 2-02-01 | 02 | 1 | RT-01,RT-04 | unit | `npx vitest run src/websocket/__tests__/listener.test.ts` | ❌ W0 | ⬜ pending |
| 2-02-02 | 02 | 1 | RT-02,RT-05 | unit | `npx vitest run src/websocket/__tests__/event-router.test.ts src/websocket/__tests__/event-buffer.test.ts` | ❌ W0 | ⬜ pending |
| 2-02-03 | 02 | 1 | RT-03 | unit | `npx vitest run src/scheduler/__tests__/scheduler.test.ts` | ❌ W0 | ⬜ pending |
| 2-03-01 | 03 | 2 | METR-01 | unit | `npx vitest run src/metrics/__tests__/server.test.ts` | ❌ W0 | ⬜ pending |
| 2-03-02 | 03 | 2 | METR-02,METR-03 | unit | `npx vitest run src/metrics/__tests__/updater.test.ts src/metrics/__tests__/registry.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/collectors/__tests__/device-collector.test.ts` — stubs for COLL-01, COLL-07
- [ ] `src/collectors/__tests__/client-collector.test.ts` — stubs for COLL-02
- [ ] `src/collectors/__tests__/rf-collector.test.ts` — stubs for COLL-03
- [ ] `src/collectors/__tests__/rogue-collector.test.ts` — stubs for COLL-04
- [ ] `src/collectors/__tests__/alarm-collector.test.ts` — stubs for COLL-05
- [ ] `src/collectors/__tests__/dpi-collector.test.ts` — stubs for COLL-06
- [ ] `src/collectors/__tests__/network-collector.test.ts` — stubs for COLL-08
- [ ] `src/collectors/__tests__/health-collector.test.ts` — stubs for COLL-09
- [ ] `src/websocket/__tests__/listener.test.ts` — stubs for RT-01, RT-04
- [ ] `src/websocket/__tests__/event-router.test.ts` — stubs for RT-02
- [ ] `src/websocket/__tests__/event-buffer.test.ts` — stubs for RT-05
- [ ] `src/scheduler/__tests__/scheduler.test.ts` — stubs for RT-03
- [ ] `src/metrics/__tests__/server.test.ts` — stubs for METR-01
- [ ] `src/metrics/__tests__/updater.test.ts` — stubs for METR-02
- [ ] `src/metrics/__tests__/registry.test.ts` — stubs for METR-03

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| WebSocket connects to real controller | RT-01 | Requires live UniFi controller | Point at test controller, verify events received |
| Prometheus scrape from Grafana | METR-01 | Requires running Grafana instance | Configure Grafana datasource, verify metrics appear |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 20s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
