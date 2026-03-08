# Roadmap: UniFi Sentinel

## Overview

UniFi Sentinel builds from the network connection outward: first establish authenticated, resilient connectivity to UniFi controllers and a persistent storage layer; then build the complete telemetry pipeline with real-time events and Prometheus export for immediate Grafana value; then layer Claude intelligence on top of accumulated data to produce actionable recommendations; then expose everything through REST API, CLI, and web dashboard; finally harden for multi-site, self-monitoring, and graceful degradation.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [ ] **Phase 1: Foundation** - Authenticated UniFi connectivity, SQLite persistence, YAML configuration, and project scaffolding
- [x] **Phase 2: Data Pipeline** - Telemetry collection across all device types, WebSocket real-time events, and Prometheus metrics export
- [ ] **Phase 3: Intelligence** - Claude agent with tool-use analyzing telemetry, baseline profiling, anomaly detection, and actionable recommendations
- [ ] **Phase 4: Interfaces** - REST API, CLI with natural language queries, and web dashboard for consuming status and recommendations
- [x] **Phase 5: Hardening** - Multi-site support, self-health monitoring, graceful degradation, and operational polish (completed 2026-03-08)

## Phase Details

### Phase 1: Foundation
**Goal**: Agent connects to any UniFi controller reliably and persists data, with all configuration externalized
**Depends on**: Nothing (first phase)
**Requirements**: AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05, PERS-01, PERS-02, PERS-03, PERS-04, PERS-05, OPS-01, OPS-05, OPS-06
**Success Criteria** (what must be TRUE):
  1. Agent authenticates to a UDM/UDR, maintains its session across token expiry, and reconnects after controller reboots without manual intervention
  2. Agent auto-detects whether it is talking to a UDM or self-hosted controller and adapts its API paths accordingly
  3. Agent handles self-signed TLS certificates without crashing or requiring manual certificate trust
  4. SQLite database is created with WAL mode, write batching, configurable retention, and automatic downsampling of old data
  5. All configuration loads from a YAML file with sensible defaults, credentials come from environment variables, and structured logs emit at configurable levels
**Plans:** 3 plans

Plans:
- [x] 01-01-PLAN.md — Project scaffolding, YAML config system, and structured logging
- [x] 01-02-PLAN.md — UniFi API client with auth, CSRF, auto-detection, and reconnection
- [x] 01-03-PLAN.md — SQLite persistence with WAL, batching, retention, and downsampling

### Phase 2: Data Pipeline
**Goal**: Agent continuously collects all telemetry from UniFi devices and exposes it as Prometheus metrics for immediate Grafana value
**Depends on**: Phase 1
**Requirements**: COLL-01, COLL-02, COLL-03, COLL-04, COLL-05, COLL-06, COLL-07, COLL-08, COLL-09, RT-01, RT-02, RT-03, RT-04, RT-05, METR-01, METR-02, METR-03
**Success Criteria** (what must be TRUE):
  1. Agent polls all device types (gateways, switches, APs, clients) on tiered intervals and persists device health, RF data, IDS/IPS events, DPI stats, firmware status, VLAN topology, and site health to SQLite
  2. Agent subscribes to the WebSocket event stream, triggers immediate processing for critical events (device down, IDS alert), and reconnects with exponential backoff on disconnection
  3. Agent buffers events during brief WebSocket disconnections and processes them on reconnect
  4. Agent runs scheduled comprehensive analysis at configurable intervals (default 15 min)
  5. Prometheus /metrics endpoint exposes all collected telemetry with device name, type, site, and AP radio labels, ready for Grafana dashboards
**Plans:** 3/5 plans executed

Plans:
- [ ] 02-01-PLAN.md — Collector types, Zod schemas, and core collectors (devices, clients, RF)
- [ ] 02-02-PLAN.md — WebSocket listener with reconnection/buffering, event router, and tiered scheduler
- [ ] 02-03-PLAN.md — Remaining collectors (alarms, DPI, rogue APs, network config, site health)
- [ ] 02-04-PLAN.md — Prometheus metrics registry, HTTP /metrics server, and config extensions
- [ ] 02-05-PLAN.md — Pipeline orchestrator wiring all subsystems into runnable agent entry point

### Phase 3: Intelligence
**Goal**: Claude agent reasons over accumulated telemetry and baselines to produce specific, actionable recommendations with severity, confidence, and affected devices
**Depends on**: Phase 2
**Requirements**: BASE-01, BASE-02, BASE-03, BASE-04, BASE-05, BASE-06, INTL-01, INTL-02, INTL-03, INTL-04, INTL-05, INTL-06, INTL-07, INTL-08
**Success Criteria** (what must be TRUE):
  1. Agent learns normal traffic patterns, client counts, bandwidth, and RF conditions per AP over a configurable observation period, and runs in observation-only mode (no recommendations) during baseline building
  2. Claude agent uses tool-use to query the telemetry store, compare against baselines, and produce RF optimization, security posture, anomaly detection, and capacity planning recommendations with severity, confidence, affected devices, and specific action items
  3. Agent sends delta-only payloads and uses prompt caching for static context to manage API costs
  4. Agent tracks past recommendations with timestamps, deduplicates them, and tracks whether they were acted on
  5. Agent tracks network topology changes and anomaly history with resolution status to suppress known issues
**Plans:** 3 plans

Plans:
- [ ] 03-01-PLAN.md — Baseline engine, anomaly detector, and topology tracker
- [ ] 03-02-PLAN.md — Claude tool definitions (betaZodTool) and SQLite query handlers
- [ ] 03-03-PLAN.md — Agent orchestrator with delta computation, prompt caching, and recommendation storage

### Phase 4: Interfaces
**Goal**: Users can consume network status and recommendations through REST API, CLI, and web dashboard
**Depends on**: Phase 3
**Requirements**: API-01, API-02, API-03, API-04, API-05, CLI-01, CLI-02, CLI-03, CLI-04, DASH-01, DASH-02, DASH-03, DASH-04
**Success Criteria** (what must be TRUE):
  1. REST API exposes current network status, active recommendations, and historical telemetry with time-range queries, documented via OpenAPI/Swagger
  2. REST API supports webhook registration for pushing alerts to Slack, Discord, Home Assistant, and other external services
  3. CLI displays network status overview, active recommendations, historical trends, and supports natural language queries to the Claude agent
  4. Web dashboard shows real-time network topology, device health, active recommendations with severity indicators, historical charts, and auto-refreshes with live data
**Plans:** 3/4 plans executed

Plans:
- [ ] 04-01-PLAN.md — Fastify API server with core routes (status, recommendations, telemetry, query) and OpenAPI docs
- [ ] 04-02-PLAN.md — Webhook CRUD, HMAC-signed dispatch, SSE event streaming, and event bus
- [ ] 04-03-PLAN.md — CLI with Commander.js (status, ask, recommendations, history subcommands)
- [ ] 04-04-PLAN.md — Web dashboard (vanilla HTML/JS/CSS with Chart.js and SSE live updates)

### Phase 5: Hardening
**Goal**: Agent runs reliably in production with multi-site support, self-monitoring, and graceful degradation
**Depends on**: Phase 4
**Requirements**: OPS-02, OPS-03, OPS-04
**Success Criteria** (what must be TRUE):
  1. Agent monitors multiple UniFi sites from a single Sentinel instance with per-site isolation
  2. Agent monitors its own health: memory, CPU, API error rates, and Claude token usage
  3. Agent continues raw monitoring and alerting when the Claude API is unavailable, queuing events for analysis when connectivity returns
**Plans:** 3/3 plans complete

Plans:
- [ ] 05-01-PLAN.md — Multi-site config support and per-site pipeline instances
- [ ] 05-02-PLAN.md — Self-health monitoring with process metrics and sentinel health gauges
- [ ] 05-03-PLAN.md — Graceful degradation with circuit breaker and analysis queue

## Progress

**Execution Order:**
Phases execute in numeric order: 1 -> 2 -> 3 -> 4 -> 5

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Foundation | 3/3 | Complete | 2026-03-08 |
| 2. Data Pipeline | 5/5 | Complete | 2026-03-08 |
| 3. Intelligence | 0/3 | Not started | - |
| 4. Interfaces | 3/4 | In Progress|  |
| 5. Hardening | 3/3 | Complete   | 2026-03-08 |
