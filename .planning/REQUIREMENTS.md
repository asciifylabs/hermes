# Requirements: UniFi Sentinel

**Defined:** 2026-03-08
**Core Value:** Continuously watches your entire UniFi network so you don't have to — surfacing RF issues, security gaps, anomalies, and optimization opportunities with specific, actionable recommendations backed by historical context.

## v1 Requirements

### Authentication

- [x] **AUTH-01**: Agent can authenticate to UDM/UDR via local REST API (cookie-based with CSRF tokens)
- [x] **AUTH-02**: Agent auto-detects controller type (UDM vs self-hosted) from connection endpoint
- [x] **AUTH-03**: Agent automatically refreshes expired sessions without manual intervention
- [x] **AUTH-04**: Agent reconnects gracefully after network interruptions or controller reboots
- [x] **AUTH-05**: Agent handles self-signed TLS certificates on local controllers

### Data Collection

- [x] **COLL-01**: Agent polls all UniFi device types (gateways, switches, APs) for health, status, firmware, and uptime
- [x] **COLL-02**: Agent polls connected client list with signal strength, connection type, bandwidth usage, and AP association
- [x] **COLL-03**: Agent collects RF environment data per AP: channel utilization, interference, noise floor, tx/rx rates
- [x] **COLL-04**: Agent detects rogue APs via RF scan data
- [x] **COLL-05**: Agent collects IDS/IPS events with severity, category, and source/destination
- [x] **COLL-06**: Agent collects DPI statistics by application and category per client
- [x] **COLL-07**: Agent checks firmware update availability for all managed devices
- [x] **COLL-08**: Agent collects VLAN configuration and network topology
- [x] **COLL-09**: Agent collects site-level system health and resource utilization

### Real-Time Monitoring

- [x] **RT-01**: Agent subscribes to UniFi WebSocket event stream for real-time events
- [x] **RT-02**: Agent triggers immediate analysis when critical events arrive (device down, IDS alert, new unknown client)
- [x] **RT-03**: Agent runs scheduled comprehensive network analysis at configurable intervals (default 15 min)
- [x] **RT-04**: Agent automatically reconnects WebSocket with exponential backoff on disconnection
- [x] **RT-05**: Agent buffers events during brief disconnections and processes on reconnect

### Baseline & Memory

- [x] **BASE-01**: Agent learns normal traffic patterns per AP over a configurable observation period
- [x] **BASE-02**: Agent establishes baseline client counts, bandwidth, and RF conditions per time-of-day/week
- [x] **BASE-03**: Agent stores past recommendations with timestamps and tracks whether they were acted on
- [x] **BASE-04**: Agent tracks network topology changes over time (new devices, removals, moves, config changes)
- [x] **BASE-05**: Agent tracks anomaly history and resolution status to suppress known issues
- [x] **BASE-06**: Agent runs in observation-only mode during initial baseline period (no recommendations)

### Intelligence

- [x] **INTL-01**: Claude agent analyzes RF environment and recommends channel selection, power adjustments, and band steering
- [x] **INTL-02**: Claude agent analyzes security posture: VLAN segmentation gaps, unknown/unauthorized clients, IDS/IPS event patterns
- [x] **INTL-03**: Claude agent detects anomalies: bandwidth spikes, unusual client behavior, topology changes, device health degradation
- [x] **INTL-04**: Claude agent provides capacity planning: AP load distribution, bandwidth trends, growth projections
- [x] **INTL-05**: Claude agent uses tool-use to query telemetry store, fetch device details, and compare against baselines
- [x] **INTL-06**: Claude agent sends delta-only payloads (changes since last analysis) to manage API costs
- [x] **INTL-07**: Claude agent produces recommendations with severity, confidence, affected devices, and specific action items
- [x] **INTL-08**: Claude agent uses prompt caching for static context (network topology, device inventory)

### Persistence

- [x] **PERS-01**: All telemetry stored in SQLite with WAL mode enabled
- [x] **PERS-02**: Agent memory (baselines, recommendations, anomalies) persisted in SQLite
- [x] **PERS-03**: Configurable data retention periods per data type
- [x] **PERS-04**: Automatic downsampling of old telemetry data (5-min → hourly → daily aggregates)
- [x] **PERS-05**: Write batching to minimize disk I/O on SD card / SSD

### Output — REST API

- [x] **API-01**: REST API exposes current network status and device health
- [x] **API-02**: REST API exposes active recommendations with severity and details
- [x] **API-03**: REST API exposes historical telemetry data with time-range queries
- [x] **API-04**: REST API supports webhook registration for pushing alerts to external services
- [x] **API-05**: REST API documented with OpenAPI/Swagger specification

### Output — CLI

- [x] **CLI-01**: CLI displays current network status overview
- [x] **CLI-02**: CLI allows natural language queries to the Claude agent ("why is the bedroom AP slow?")
- [x] **CLI-03**: CLI shows active recommendations and their status
- [x] **CLI-04**: CLI supports viewing historical data and trends

### Output — Web Dashboard

- [x] **DASH-01**: Dashboard shows real-time network topology and device health
- [x] **DASH-02**: Dashboard displays active recommendations with severity indicators
- [x] **DASH-03**: Dashboard shows historical charts for key metrics (bandwidth, client count, RF quality)
- [x] **DASH-04**: Dashboard auto-refreshes with live data

### Output — Metrics

- [x] **METR-01**: Prometheus-compatible metrics endpoint (/metrics) exposing all collected telemetry
- [x] **METR-02**: Metrics include device health, client counts, RF quality, bandwidth, and alert counts
- [x] **METR-03**: Custom metric labels for device name, type, site, and AP radio

### Operations

- [x] **OPS-01**: All configuration via YAML file with sensible defaults
- [x] **OPS-02**: Support monitoring multiple UniFi sites from one Sentinel instance
- [x] **OPS-03**: Agent monitors its own health: memory, CPU, API error rates, Claude token usage
- [x] **OPS-04**: Agent continues monitoring if Claude API is unavailable (raw alerts only, queues for analysis)
- [x] **OPS-05**: Credentials stored via environment variables, not in config file
- [x] **OPS-06**: Structured logging with configurable levels

## v2 Requirements

### Authentication

- **AUTH-V2-01**: Full self-hosted controller authentication support
- **AUTH-V2-02**: UniFi Cloud account (SSO) authentication

### Ecosystem

- **ECO-01**: UniFi Protect (cameras/NVR) monitoring and analysis
- **ECO-02**: UniFi Access (door locks) monitoring
- **ECO-03**: UniFi Talk monitoring

### Intelligence

- **INTL-V2-01**: Firmware risk assessment with community regression reports
- **INTL-V2-02**: Client roaming path optimization recommendations
- **INTL-V2-03**: Automated network topology diagrams

### Output

- **OUT-V2-01**: InfluxDB metrics export (in addition to Prometheus)
- **OUT-V2-02**: Email digest of weekly network health summary

## Out of Scope

| Feature | Reason |
|---------|--------|
| Write operations to UniFi controller | Read-only agent — safety constraint, never modify network |
| Mobile app | Web dashboard + CLI sufficient for v1 |
| Self-hosted LLM support | Uses Anthropic API exclusively; local LLM quality insufficient for network analysis |
| Real-time chat UI | CLI natural language queries cover this need |
| UniFi Protect/Access/Talk | Deferred to v2 — focus on networking first |
| Docker container | Package later — direct Node.js execution first |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| AUTH-01 | Phase 1 | Complete |
| AUTH-02 | Phase 1 | Complete |
| AUTH-03 | Phase 1 | Complete |
| AUTH-04 | Phase 1 | Complete |
| AUTH-05 | Phase 1 | Complete |
| PERS-01 | Phase 1 | Complete |
| PERS-02 | Phase 1 | Complete |
| PERS-03 | Phase 1 | Complete |
| PERS-04 | Phase 1 | Complete |
| PERS-05 | Phase 1 | Complete |
| OPS-01 | Phase 1 | Complete |
| OPS-05 | Phase 1 | Complete |
| OPS-06 | Phase 1 | Complete |
| COLL-01 | Phase 2 | Complete |
| COLL-02 | Phase 2 | Complete |
| COLL-03 | Phase 2 | Complete |
| COLL-04 | Phase 2 | Complete |
| COLL-05 | Phase 2 | Complete |
| COLL-06 | Phase 2 | Complete |
| COLL-07 | Phase 2 | Complete |
| COLL-08 | Phase 2 | Complete |
| COLL-09 | Phase 2 | Complete |
| RT-01 | Phase 2 | Complete |
| RT-02 | Phase 2 | Complete |
| RT-03 | Phase 2 | Complete |
| RT-04 | Phase 2 | Complete |
| RT-05 | Phase 2 | Complete |
| METR-01 | Phase 2 | Complete |
| METR-02 | Phase 2 | Complete |
| METR-03 | Phase 2 | Complete |
| BASE-01 | Phase 3 | Complete |
| BASE-02 | Phase 3 | Complete |
| BASE-03 | Phase 3 | Complete |
| BASE-04 | Phase 3 | Complete |
| BASE-05 | Phase 3 | Complete |
| BASE-06 | Phase 3 | Complete |
| INTL-01 | Phase 3 | Complete |
| INTL-02 | Phase 3 | Complete |
| INTL-03 | Phase 3 | Complete |
| INTL-04 | Phase 3 | Complete |
| INTL-05 | Phase 3 | Complete |
| INTL-06 | Phase 3 | Complete |
| INTL-07 | Phase 3 | Complete |
| INTL-08 | Phase 3 | Complete |
| API-01 | Phase 4 | Complete |
| API-02 | Phase 4 | Complete |
| API-03 | Phase 4 | Complete |
| API-04 | Phase 4 | Complete |
| API-05 | Phase 4 | Complete |
| CLI-01 | Phase 4 | Complete |
| CLI-02 | Phase 4 | Complete |
| CLI-03 | Phase 4 | Complete |
| CLI-04 | Phase 4 | Complete |
| DASH-01 | Phase 4 | Complete |
| DASH-02 | Phase 4 | Complete |
| DASH-03 | Phase 4 | Complete |
| DASH-04 | Phase 4 | Complete |
| OPS-02 | Phase 5 | Complete |
| OPS-03 | Phase 5 | Complete |
| OPS-04 | Phase 5 | Complete |

**Coverage:**
- v1 requirements: 60 total
- Mapped to phases: 60
- Unmapped: 0

---
*Requirements defined: 2026-03-08*
*Last updated: 2026-03-08 after roadmap creation*
