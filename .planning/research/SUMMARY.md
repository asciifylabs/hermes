# Project Research Summary

**Project:** UniFi Sentinel
**Domain:** Agentic network monitoring with LLM-powered analysis (UniFi ecosystem)
**Researched:** 2026-03-08
**Confidence:** HIGH

## Executive Summary

UniFi Sentinel is an AI-powered network monitoring agent that polls UniFi controller APIs (both Cloud Gateways and self-hosted), persists telemetry in SQLite, and uses Claude's tool-use capability to reason over network data and produce actionable RF optimization, security, and capacity recommendations. The product fills a clear gap: UnPoller collects metrics but offers zero analysis; the built-in UniFi dashboard lacks historical depth and recommendations; community scripts are fragmented. Sentinel's core differentiator is Claude-as-analyst -- not just dashboards, but an agent that explains what is wrong and what to do about it.

The recommended approach is a layered, event-driven architecture running as a single Node.js 22 LTS process on Raspberry Pi. The stack is mature and well-proven: Fastify for the REST API, better-sqlite3 with Drizzle ORM for persistence, node-unifi for the UniFi API client (wrapped behind an adapter), Preact for a lightweight dashboard, and the Anthropic SDK Messages API with custom tool definitions for Claude integration. The UniFi local API (undocumented, cookie-auth, reverse-engineered by the community for 10+ years) is the only viable data source -- the official Site Manager API lacks the per-AP RF stats, per-client metrics, WebSocket events, and DPI data that Sentinel requires. This undocumented API is the project's biggest external dependency risk.

The top risks are: (1) the undocumented UniFi API breaking on firmware updates with no warning, mitigated by defensive Zod-validated parsing and an abstraction layer; (2) SD card destruction from continuous SQLite writes on RPi, mitigated by defaulting to USB SSD and write batching; (3) Claude API cost explosion from naive telemetry payloads, mitigated by delta-only analysis, tiered model selection (Haiku/Sonnet/Opus), and token budgets; and (4) authentication divergence between UDM and self-hosted controllers, mitigated by dual auth strategies behind a unified adapter interface. All four risks have well-documented mitigation strategies and should be addressed in their respective phases.

## Key Findings

### Recommended Stack

The stack targets Node.js 22 LTS exclusively. Bun crashes on RPi 4 ARM64 (documented "Illegal instruction" errors), and Deno adds friction for native addons like better-sqlite3. All core dependencies support Node 22 and have mature TypeScript support.

**Core technologies:**
- **Node.js 22 + TypeScript 5.x**: Runtime and language. Required by Anthropic SDK (Node 20+) and Fastify 5 (Node 20+).
- **node-unifi**: Most complete UniFi API client (v4-v9, WebSocket events, 156 stars). npm release is stale; pin to git master or fork. Must be wrapped behind an abstraction layer.
- **better-sqlite3 + Drizzle ORM**: Synchronous SQLite driver with prebuilt ARM64 binaries, paired with a type-safe query builder that includes migration tooling. ~7KB runtime overhead.
- **Fastify 5**: Best Node.js-specific performance (~40K req/s), mature plugin ecosystem (static files, CORS, Swagger), schema-based validation. Serves both REST API and Preact dashboard.
- **Preact 10.x + Vite 6.x**: 3KB UI library (vs React's 45KB) with full React API compatibility. Dashboard is a simple SPA -- bundle size matters on RPi.
- **@anthropic-ai/sdk**: Official SDK with tool-use. Use Messages API directly, NOT the Agent SDK (wrong abstraction -- Agent SDK provides filesystem/bash access; Sentinel needs controlled data queries).
- **prom-client**: The standard Node.js Prometheus client. Matches UnPoller's Grafana integration expectation.
- **Commander + @clack/prompts**: CLI parsing and interactive terminal UI for natural language queries.
- **zod**: Runtime validation for config, API inputs, and critically for defensive parsing of undocumented UniFi API responses.
- **pino**: Structured JSON logging, Fastify's default logger.

### Expected Features

**Must have (table stakes):**
- UniFi API authentication supporting both UDM/UDR and self-hosted controllers
- Device inventory, client listing, AP radio metrics, switch port stats, gateway WAN metrics
- Historical data persistence in SQLite with configurable retention
- Real-time WebSocket event stream subscription
- Basic threshold alerting (device down, high utilization)
- Prometheus metrics export (users with Grafana setups expect this)
- Multi-site support, DPI traffic statistics, firmware status monitoring

**Should have (differentiators):**
- AI-powered RF optimization recommendations -- the flagship feature. Must be specific ("Change AP-LivingRoom 5GHz from channel 36 to 149, reduce power to Medium"), not vague.
- Anomaly detection with learned baselines (statistical baselines + Claude interpretation of why something is anomalous)
- Natural language network queries via CLI ("Why is the guest WiFi slow?")
- Contextual alert enrichment (not just "AP offline" but affected clients, recent changes, historical pattern)
- Recommendation tracking and outcome measurement (institutional memory across analysis cycles)
- Scheduled deep analysis reports with AI narrative

**Defer (v2+):**
- Security posture analysis -- needs mature baselines and well-tested prompts
- Capacity planning -- needs weeks of accumulated historical data
- Client roaming analysis -- specialized, needs extensive sta:sync event history
- UniFi Protect/Access/Talk integration -- different API surfaces, massive scope expansion

### Architecture Approach

A single long-lived Node.js process with five major subsystems connected through an internal EventEmitter-based event bus. The UniFi Connector handles auth and API normalization across controller types. The Collector polls REST endpoints on tiered intervals (30s for stats, 30min for config) while the WebSocket Listener provides real-time events. Both feed through the Event Router to the Telemetry Store (SQLite) and Agent Engine (Claude tool-use). The Agent Engine defines ~9 custom tools giving Claude structured, pre-processed access to network telemetry, baselines, and recommendation history. Agent memory lives in SQLite, not in-context -- each analysis run receives a condensed summary to maintain continuity without expensive context windows.

**Major components:**
1. **UniFi Connector** -- Auth, session management, CSRF tokens, API path normalization (UDM vs self-hosted adapter pattern), multi-site connections
2. **Collector + WebSocket Listener** -- Tiered REST polling (30s-30min depending on endpoint volatility) and persistent WSS event stream per site with exponential backoff reconnection
3. **Event Router** -- Internal pub/sub with priority-based processing (P0 critical immediate through P3 telemetry-only persist) and debouncing to prevent analysis storms
4. **Telemetry Store** -- SQLite with WAL mode, write batching, composite indexes on (entity_id, timestamp), and 3-tier retention (7 days raw, 90 days hourly, 1 year daily)
5. **Agent Engine** -- Claude tool-use loop with tiered model selection (Haiku for event triage, Sonnet for routine analysis, Opus for deep assessment), cost tracking, and per-analysis token budgets
6. **Output Layer** -- REST API (Fastify), CLI (Commander + @clack/prompts), web dashboard (Preact), Prometheus exporter (prom-client)

### Critical Pitfalls

1. **Two incompatible UniFi API surfaces** -- The official Site Manager API (cloud, API key auth) lacks the telemetry depth Sentinel needs. Use the local undocumented API exclusively. Build behind an abstraction layer so endpoints can be patched when firmware changes break things.
2. **UDM vs self-hosted auth divergence** -- Different login endpoints (`/api/auth/login` vs `/api/login`), different URL prefixes (`/proxy/network` vs none), different cookie names (`TOKEN` vs `unifises`), different CSRF requirements. Build controller-type auto-detection and dual auth strategies. Use a dedicated local admin account to avoid MFA complications.
3. **SD card destruction from SQLite writes** -- Hundreds of writes/minute will kill an SD card in weeks. Default to USB SSD storage. Batch writes in memory and flush on timer (5-10s). Use WAL mode with `PRAGMA synchronous=NORMAL` and capped WAL size.
4. **Claude API cost explosion** -- Full telemetry snapshots (50-100KB JSON for a 50-device network) sent every 15 minutes burn tokens fast. Implement delta-only analysis, tiered model selection, prompt caching for static context, and per-analysis token budgets. Instrument costs from day one.
5. **Firmware updates breaking the API** -- Ubiquiti has zero backward compatibility obligations for the local API. Use Zod schema validation on every response. Gracefully degrade when fields are missing. Decouple polling from processing so one broken endpoint does not take down all monitoring.

## Implications for Roadmap

Based on research, the build order is dictated by hard dependencies: nothing works without auth, nothing is useful without persistence, and the AI agent cannot be meaningfully developed until the data pipeline produces real telemetry.

### Phase 1: Foundation -- Connectivity and Configuration
**Rationale:** Authentication is the highest-risk integration point and the foundation for every other feature. The UniFi API client, config loading, and database schema must exist before any data collection begins. Getting auth right for both controller types eliminates the most dangerous unknowns early.
**Delivers:** Working authenticated connection to UniFi controller(s), YAML config loading with env var secret injection, SQLite database with full schema (Drizzle migrations), project scaffolding (TypeScript, Fastify skeleton, CLI skeleton).
**Addresses:** UniFi API authentication, device inventory (read-only validation), site health endpoint.
**Avoids:** Pitfalls #1 (wrong API surface), #2 (auth divergence), #5 (firmware breakage via defensive Zod parsing), #9 (plaintext credentials), #10 (wrong library choice), #13 (TLS certificate handling).

### Phase 2: Data Pipeline -- Collection and Persistence
**Rationale:** The Collector and WebSocket Listener depend on the Connector from Phase 1. Historical data must accumulate before baselines or AI analysis are meaningful. This phase produces the complete telemetry pipeline that everything downstream depends on. Prometheus export ships here for immediate Grafana value.
**Delivers:** Periodic REST polling of all device/client/RF/DPI endpoints on tiered intervals, WebSocket event stream subscription with heartbeat and exponential backoff reconnection, SQLite write pipeline with memory batching, internal event router with debouncing, Prometheus metrics export.
**Addresses:** Device inventory, client listing/tracking, AP radio metrics, switch port stats, gateway WAN metrics, historical data persistence, real-time event stream, Prometheus/Grafana export.
**Avoids:** Pitfalls #3 (SD card writes via batching and SSD default), #6 (over-polling via 30s minimum), #7 (WebSocket death via heartbeat + backoff + REST fallback), #11 (RPi memory via heap limits and streaming), #12 (query performance via composite indexes from start).

### Phase 3: Intelligence -- Claude Agent Integration
**Rationale:** The Agent Engine needs real telemetry in SQLite to develop and test against. Building tools against mock data risks designing tools that don't match actual API response shapes and data volumes. Baseline profiling needs 1-2 weeks of accumulated telemetry before producing useful comparisons.
**Delivers:** Claude tool-use integration with ~9 tools querying the Telemetry Store, baseline profiling from accumulated data, RF optimization recommendations, anomaly detection, recommendation tracking with content-hash deduplication, cost tracking and token budgets per analysis type.
**Addresses:** AI-powered RF optimization, anomaly detection with baselines, recommendation tracking and outcomes, contextual alert enrichment, basic alerting (threshold + AI-enriched).
**Avoids:** Pitfalls #4 (cost explosion via delta payloads, tiered models, prompt caching, token budgets), #8 (alert fatigue via baseline learning period, consecutive confirmation, severity tiers, recommendation rate limiting).

### Phase 4: Output -- Interfaces and Integration
**Rationale:** The REST API, CLI, and dashboard are presentation layers that depend on both the data pipeline and agent engine being functional. Building them earlier means building against mocked data, which wastes effort and leads to wrong abstractions.
**Delivers:** Full REST API with OpenAPI docs, CLI with natural language queries (Claude tool-use), Preact web dashboard (status page + recommendation feed), webhook integrations (Home Assistant, Slack, Discord), scheduled deep analysis reports.
**Addresses:** Natural language network queries, site health dashboard, scheduled deep analysis reports, Home Assistant/webhook integration, DPI traffic visualization.
**Avoids:** Anti-feature of building a GUI-heavy dashboard. Keep it simple: status, recommendations, and a link to Grafana for detailed metrics.

### Phase 5: Hardening -- Multi-site, Performance, and Polish
**Rationale:** Multi-site support and production hardening are best done after the single-site experience is solid. Performance tuning requires real usage data. Some features (capacity planning, security posture) need weeks of accumulated data to be meaningful.
**Delivers:** Multi-site connection manager with per-site isolation, data retention/compaction background jobs, firmware compatibility matrix, PoE budget monitoring, cost budget management with circuit breakers, performance optimization for larger deployments.
**Addresses:** Multi-site support, PoE budget monitoring, network topology change detection, capacity planning (requires weeks of data by this point).
**Avoids:** Premature optimization, scope creep into write operations or self-hosted LLM support.

### Phase Ordering Rationale

- **Phase 1 before everything:** Auth is the foundation. If auth does not work reliably on both controller types, nothing else matters.
- **Phase 2 before Phase 3:** The Agent Engine needs real telemetry data. Developing tools against mock data leads to poor tool designs.
- **Prometheus export in Phase 2 (not Phase 4):** Grafana users get immediate value from metrics export even before the AI agent exists. This gives Sentinel utility as a "better UnPoller" from day one.
- **Phase 3 before Phase 4:** Output surfaces should display real recommendations, not placeholder content.
- **Phase 5 last:** Multi-site and cost management are important but not blocking for single-site MVP.

### Research Flags

Phases likely needing deeper research during planning:
- **Phase 1:** UniFi auth flow needs hands-on testing against real UDM and self-hosted controllers. Cookie/CSRF behavior varies by firmware version. Plan for integration testing time.
- **Phase 3:** Claude tool-use design is the novel part of the project. The right level of data summarization (too much wastes tokens, too little loses signal) requires iteration. Budget time for prompt engineering. Cost modeling needs validation with real telemetry volumes.
- **Phase 3:** Baseline algorithm design (mean/stddev/percentiles per time-of-day bucket) needs tuning against real network patterns to avoid false positives.

Phases with standard patterns (skip research-phase):
- **Phase 2:** Data collection pipelines, SQLite time-series storage, WebSocket reconnection, and Prometheus export are well-documented patterns with extensive community examples.
- **Phase 4:** REST API with Fastify, CLI with Commander, and SPA dashboards with Preact/Vite are thoroughly standardized.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | All technologies mature, verified for ARM64/RPi. Only MEDIUM item is node-unifi's stale npm release (use git master). |
| Features | HIGH | Feature landscape well-mapped via UnPoller, Community Wiki, and UniFi API endpoint catalog. RF domain knowledge from Cisco, Aruba, and Ubiquiti guides. |
| Architecture | HIGH | Layered event-driven with SQLite is proven for single-process monitoring agents. Claude tool-use patterns documented by Anthropic. Detailed schema and tool definitions provide concrete implementation guidance. |
| Pitfalls | HIGH | Critical pitfalls documented across multiple independent sources with linked issue discussions. MEDIUM confidence only on firmware breakage specifics (Ubiquiti does not announce local API changes). |

**Overall confidence:** HIGH

### Gaps to Address

- **node-unifi version pinning:** npm release (2.5.x) is 2 years stale but git master tracks v9. Decide at project start: pin to git commit, fork, or use npm and patch. Affects dependency management strategy.
- **Anthropic SDK stability:** Version 0.x means API surface may change between minors. Pin to exact version and test upgrades deliberately.
- **UniFi firmware compatibility testing:** No automated way to test against multiple firmware versions. Consider a manual compatibility matrix and community reports. Docker-based UniFi controllers may help for basic endpoint testing.
- **Claude cost modeling:** Actual $/day for various network sizes (10 vs 50 vs 200 devices) needs empirical measurement during Phase 3.
- **RPi 4 vs RPi 5 baseline:** Research focuses on RPi 4 constraints. RPi 5 has significantly better I/O and CPU. Clarify whether RPi 4 remains the minimum target.
- **WebSocket event completeness:** Documented event types (sta:sync, device:sync, alarm) may not be exhaustive. Some events may only appear on certain firmware versions.

## Sources

### Primary (HIGH confidence)
- [Ubiquiti Community Wiki - UniFi Controller API](https://ubntwiki.com/products/software/unifi-controller/api) -- canonical endpoint reference
- [Ubiquiti Official Developer Portal](https://developer.ui.com/) -- Site Manager API docs (evaluated and rejected as primary source)
- [node-unifi GitHub](https://github.com/jens-maus/node-unifi) -- UniFi API client library
- [Anthropic SDK TypeScript](https://github.com/anthropics/anthropic-sdk-typescript) -- official Claude integration
- [SQLite WAL documentation](https://sqlite.org/draft/wal.html) -- write-ahead logging behavior
- [Drizzle ORM docs](https://orm.drizzle.team/docs/get-started-sqlite) -- SQLite integration
- [Fastify](https://www.npmjs.com/package/fastify) -- REST framework (v5.8.2)
- [prom-client](https://github.com/siimon/prom-client) -- Prometheus metrics

### Secondary (MEDIUM confidence)
- [UniFi Best Practices Developer Guide](https://github.com/uchkunrakhimow/unifi-best-practices) -- endpoint reference and WebSocket patterns
- [Home Assistant UniFi WebSocket issues](https://github.com/home-assistant/core/issues/118167) -- real-world WebSocket reliability
- [UnPoller documentation](https://unpoller.com/docs/poller/introduction/) -- polling intervals and metric coverage benchmarks
- [Cisco/Aruba RF design guides](https://documentation.meraki.com/MR/Wi-Fi_Basics_and_Best_Practices/Channel_Planning_Best_Practices) -- RF optimization domain knowledge
- [Optimizing SQLite on Raspberry Pi](https://spin.atomicobject.com/sqlite-raspberry-pi/) -- write performance tuning

### Tertiary (LOW confidence)
- [Bun RPi crash reports](https://github.com/oven-sh/bun/issues/12076) -- runtime elimination rationale (may be resolved in future versions)
- [unifi-client npm](https://www.npmjs.com/package/unifi-client) -- alternative library evaluated but not selected

---
*Research completed: 2026-03-08*
*Ready for roadmap: yes*
