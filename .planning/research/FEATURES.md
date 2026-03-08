# Feature Landscape

**Domain:** UniFi network monitoring and AI-powered recommendation agent
**Researched:** 2026-03-08

## Table Stakes

Features users expect from any UniFi monitoring tool. Missing = product feels incomplete or pointless.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| UniFi API authentication (UDM/UDR + self-hosted) | Cannot function without it. Cloud Gateways use local API on port 443; self-hosted controllers differ. Cookie-based sessions. | Medium | Auth differs between UDM (local) and self-hosted (remote). Must handle self-signed certs. |
| Device inventory and status | Every monitoring tool shows what's on the network. `stat/device` returns all APs, switches, gateways with state, uptime, firmware version, model. | Low | Base device struct includes State, Uptime, IP, Model, Version, Upgradable, UpgradeToFirmware. |
| Client listing and tracking | Users need to see who/what is connected. `stat/sta` returns MAC, IP, hostname, RSSI, tx/rx bytes, uptime, network, is_wired, is_guest, OUI (manufacturer). | Low | `stat/alluser` gives historical clients too. |
| AP radio metrics collection | Core value of a wireless monitoring tool. RadioTableStats provides Channel, TxPower, CuSelfRx, CuSelfTx, CuTotal (channel utilization), NumSta per radio. | Medium | Per-radio stats (2.4 GHz and 5 GHz separate). VapTable gives per-SSID tx/rx/errors/retries/CCQ. |
| Switch port statistics | Switch monitoring is expected. PortTable provides Speed, FullDuplex, Up, rx/tx bytes/packets/errors/dropped, PoE metrics (power, voltage, current). | Low | STP state also available per port. |
| Gateway WAN metrics | Users want to see internet connectivity health. Wan1/Wan2 uplink info, SpeedtestStatus (download/upload throughput, latency). | Low | Health endpoint gives LAN/WAN/WLAN/VPN/WWW subsystem health. |
| Historical data persistence | Useless without trends. SQLite storage of all polled telemetry with configurable retention. | Medium | UniFi API provides `stat/report/{interval}.{type}` for 5min/hourly/daily historical data natively. |
| Real-time event stream | Users expect live monitoring. WebSocket at `wss://{host}/wss/s/{site}/events` provides sta:sync, device:sync, alarm, speedtest:done, evt, notification. | Medium | Must handle reconnection, backpressure, and event deduplication. |
| Alerting on critical events | Basic threshold alerts (device down, high utilization, client disconnects). | Medium | Must avoid alert fatigue -- smart deduplication and cooldown periods essential. |
| Firmware status monitoring | Users need to know what's outdated. Device struct includes `Version`, `Upgradable`, `UpgradeToFirmware`. | Low | Read-only -- report what's available, never trigger upgrades. |
| Site health dashboard | At-a-glance network status. `stat/health` provides subsystem health for LAN, WAN, WLAN, VPN, WWW. | Low | Foundation for all other views. |
| Multi-site support | Many UniFi users manage multiple sites. `self/sites` lists all accessible sites. | Medium | Must scope all data collection and analysis per-site. |
| Prometheus/InfluxDB metrics export | Users with existing Grafana setups expect this. UnPoller has set the expectation for UniFi-to-Grafana pipelines. | Medium | UnPoller produces 3000+ metrics for a small setup. Match or exceed their metric coverage. |
| DPI traffic statistics | UniFi's built-in DPI is a key feature users want to monitor. `stat/sitedpi` and `stat/stadpi` with by_app/by_cat breakdowns. | Low | Data is already categorized by UniFi. |

## Differentiators

Features that set UniFi Sentinel apart from UnPoller, basic scripts, and the built-in UniFi dashboard. The AI agent is the core differentiator.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| **AI-powered RF optimization recommendations** | Claude analyzes channel utilization (CuTotal), interference patterns, client density per AP, and recommends specific channel changes, power adjustments, and band steering config. No other UniFi tool does this. | High | Requires baseline profiling first. Recommendations must be specific: "Change AP-LivingRoom 5GHz from channel 36 to 149, reduce power to Medium" not "consider changing channels." |
| **Anomaly detection with learned baselines** | Build per-AP, per-timeframe baselines for client counts, traffic volume, RF conditions. Flag deviations. Claude explains WHY something is anomalous with historical context. | High | Statistical baselines (mean/stddev) per time bucket. Claude interprets the anomaly, not just flags it. |
| **Natural language network queries** | "Why is the guest WiFi slow?" or "What changed in the last hour?" -- Claude searches telemetry and answers in plain English. | High | This is the CLI/chat differentiator. Requires good tool-use design for Claude to query SQLite. |
| **Security posture analysis** | Automated VLAN segmentation audit, unknown/rogue client detection (new MACs not seen before), IDS/IPS event correlation and trend analysis. Claude explains security implications. | High | `stat/rogueap` provides neighboring APs. Client OUI + first_seen enables new device detection. IDS events from alarm endpoint. |
| **Proactive capacity planning** | Track client count trends, bandwidth growth, AP load distribution over weeks/months. Claude predicts when APs will be overloaded or when bandwidth will be insufficient. | High | Requires sufficient historical data (weeks minimum). Trend extrapolation + Claude reasoning. |
| **Recommendation tracking and outcomes** | Track what was recommended, whether the user acted on it, and whether metrics improved after changes. Builds institutional memory. | Medium | Unique to an agent architecture. Enables "last time I recommended X, it improved Y by Z%." |
| **Contextual alert enrichment** | Instead of "AP-Patio offline," provide "AP-Patio has been offline for 12 minutes. This AP serves 8 clients on the IoT VLAN. Last firmware update was 3 days ago. Similar outage occurred on Feb 15 lasting 5 minutes." | Medium | Combines real-time events with historical context stored in SQLite. |
| **Client roaming analysis** | Track client movement between APs over time, identify sticky clients, detect roaming failures. Recommend minimum RSSI or BSS transition settings. | Medium | Requires correlating sta:sync events over time per client MAC. |
| **Network topology change detection** | Detect when devices move ports, new VLANs appear, uplinks change. Maintain topology history and alert on unexpected changes. | Medium | Compare current topology snapshots with stored baselines. |
| **Scheduled deep analysis reports** | Periodic comprehensive assessment: "Weekly Network Health Report" with AI narrative summarizing trends, issues, and recommendations. | Medium | Scheduled task that runs Claude over aggregated weekly data. Output to REST API, email, or webhook. |
| **Home Assistant / webhook integration** | Push recommendations and alerts to HA, Slack, Discord via configurable webhooks. | Low | REST API output channel makes this straightforward. |
| **PoE budget monitoring** | Track per-switch PoE consumption vs capacity. Alert before PoE budget exhaustion. | Low | PortTable provides PoePower, PoeVoltage, PoeCurrent per port. Sum vs switch capacity. |

## Anti-Features

Features to deliberately NOT build. These represent scope creep, safety risks, or misaligned effort.

| Anti-Feature | Why Avoid | What to Do Instead |
|--------------|-----------|-------------------|
| **Write operations to UniFi controller** | Safety-critical: a monitoring tool should never risk breaking the network. One bad API call could disable an AP or misconfigure a VLAN. Community trust depends on read-only guarantee. | Provide specific, copy-pastable recommendations. Never auto-apply changes. |
| **Real-time packet capture / deep packet inspection** | Massive resource consumption, privacy concerns, legal issues. UniFi already does DPI -- just consume their summary stats. | Use `stat/sitedpi` and `stat/stadpi` for pre-aggregated DPI data. |
| **Custom ML model training** | Raspberry Pi cannot train models. Adds massive complexity for marginal gain over Claude's reasoning + statistical baselines. | Use simple statistical baselines (mean/stddev/percentiles) + Claude's reasoning for anomaly interpretation. |
| **UniFi Protect / Access / Talk monitoring** | Out of scope for v1. Different API surfaces, different user needs, massive scope expansion. | Defer to v2. Keep architecture extensible for future device types. |
| **GUI-heavy web dashboard** | Building a rich SPA competes with UniFi's own dashboard and existing Grafana dashboards. Not where the value is. | Simple status page + recommendation feed. Push users to Grafana for detailed metrics visualization. |
| **Mobile app** | Huge development effort, app store maintenance, not the core value prop. | Web dashboard is mobile-responsive. Push notifications via webhooks to existing apps (HA, Slack, etc.). |
| **Bandwidth throttling / QoS management** | Write operation. Complex, risky, and varies wildly by network setup. | Recommend QoS changes; never implement them. |
| **Client blocking / network access control** | Write operation. Security-sensitive. Could lock out legitimate users. | Alert on suspicious clients; let the admin decide and act via UniFi dashboard. |
| **Self-hosted LLM support** | RPi cannot run meaningful LLMs. Anthropic API is the correct choice for quality reasoning. Supporting ollama/etc adds complexity for worse results. | Anthropic SDK exclusively. Document API cost expectations clearly. |
| **Historical data migration from UnPoller** | Different data formats, different schemas. Migration complexity is high for low payoff. | Start fresh. Users can run both tools in parallel during transition. |

## Feature Dependencies

```
Authentication ─────┬──> Device Inventory ──> Device Metrics Collection
                    ├──> Client Listing ──> Client Tracking / Roaming Analysis
                    ├──> WebSocket Events ──> Real-time Alerting ──> Contextual Alert Enrichment
                    └──> Site Health ──> Multi-site Support

Device Metrics ─────┬──> Historical Persistence (SQLite) ──┬──> Baseline Profiling ──> Anomaly Detection
                    │                                       ├──> Capacity Planning
                    │                                       ├──> Trend Analysis
                    │                                       └──> Scheduled Reports
                    ├──> Prometheus/InfluxDB Export
                    └──> RF Metrics ──> RF Optimization Recommendations

Historical Persistence ──> Recommendation Tracking ──> Outcome Measurement

Client Listing + OUI ──> Unknown Client Detection ──> Security Posture Analysis
Rogue AP Scan ─────────> Security Posture Analysis
IDS/IPS Events ────────> Security Posture Analysis

All Telemetry + SQLite ──> Natural Language Queries (Claude tool-use)
All Analysis Results ────> REST API ──> Webhook Integrations
```

## MVP Recommendation

**Prioritize (Phase 1-2):**
1. Authentication + device/client/AP polling (foundation -- nothing works without it)
2. SQLite persistence with historical retention (enables all downstream analysis)
3. WebSocket event stream subscription (real-time monitoring)
4. Basic alerting (device down, high utilization thresholds)
5. Prometheus metrics export (immediate value for Grafana users)

**Prioritize (Phase 3):**
6. Baseline profiling from historical data
7. Claude agent with tool-use for telemetry analysis
8. RF optimization recommendations (highest-value AI feature)
9. Natural language queries via CLI

**Defer:**
- Security posture analysis: Requires mature baseline data and well-tested Claude prompts. Phase 4+.
- Capacity planning: Needs weeks of historical data before it's meaningful. Phase 4+.
- Scheduled deep analysis reports: Nice-to-have once the agent is proven. Phase 4+.
- Client roaming analysis: Specialized, needs extensive sta:sync event history. Phase 5+.

## Available UniFi API Telemetry (Reference)

### Device Stats (`stat/device`)
- Identity: ID, MAC, Serial, Model, Name, Type (uap/usw/ugw)
- State: State (connected/disconnected/adopting), Uptime, LastSeen, IP
- Firmware: Version, Upgradable, UpgradeToFirmware
- System: GeneralTemperature, Overheating, HasFan, HasTemperature
- Traffic: Bytes, RxBytes, TxBytes (and deltas)
- SysStats: CPU load, memory usage

### AP Radio Stats (RadioTableStats)
- Channel, TxPower, TxPackets, TxRetries
- CuSelfRx, CuSelfTx, CuTotal (channel utilization percentages)
- NumSta, GuestNumSta, UserNumSta (client counts per radio)

### AP VAP Stats (VapTable)
- Per-SSID: RxBytes, TxBytes, RxPackets, TxPackets
- Errors: RxErrors, TxErrors, RxDropped, TxDropped
- Quality: TxRetries, Ccq (client connection quality)

### Switch Port Stats (PortTable)
- Speed, FullDuplex, Up, Enable
- RxBytes, TxBytes, RxPackets, TxPackets, RxErrors, TxErrors
- PoE: PoeEnabled, PoePower, PoeVoltage, PoeCurrent, PoeMode
- STP: StpState

### Gateway Stats
- WAN: Wan1/Wan2 uplink info
- Speed test: XputDownload, XputUpload, Latency
- Health: LAN/WAN/WLAN/VPN/WWW subsystem health

### Client Stats (`stat/sta`)
- Identity: MAC, IP, Hostname, OUI (manufacturer)
- Connection: IsWired, IsGuest, Network, NetworkID
- Wireless: RSSI, Signal, Channel, TxPower (if wireless)
- Traffic: RxBytes, TxBytes
- Timing: FirstSeen, LastSeen, Uptime, AssocTime
- Location: SwMac, SwPort (if wired)

### Events (WebSocket + `stat/event`)
- sta:sync (client connect/disconnect/update)
- device:sync (device state changes)
- alarm (system alerts, IDS/IPS events)
- speedtest:done, backup:done
- General events (evt) and notifications

### Other Endpoints
- `stat/rogueap` -- neighboring/rogue access points
- `stat/sitedpi` / `stat/stadpi` -- DPI by app or category
- `stat/health` -- site health subsystems
- `stat/report/{interval}.{type}` -- historical 5min/hourly/daily reports
- `rest/networkconf` -- VLAN/network configuration (read for audit)

## RF Optimization Recommendations (Domain Knowledge)

### Channel Selection
- 2.4 GHz: Only channels 1, 6, 11 are non-overlapping (in US)
- 5 GHz: Many non-overlapping channels available; prefer DFS channels when supported to reduce congestion
- Use CuTotal from RadioTableStats to identify congested channels
- Use `stat/rogueap` to see neighboring network channel usage
- Recommend channel changes when CuTotal consistently exceeds 60-70%

### Power Adjustment
- Min/max power difference within same radio band should not exceed 6 dBm
- 5 GHz radios should be at least 6 dBm higher than 2.4 GHz
- Target client RSSI of -65 dBm or better; -70 dBm minimum for stable connections
- Reduce power when clients have RSSI above -50 dBm (too close, causing co-channel interference with other APs)

### Band Steering
- Enable band steering to push 5 GHz capable clients off 2.4 GHz
- Monitor NumSta per radio to check band distribution effectiveness
- 2.4 GHz should primarily serve IoT devices and distant clients

### Channel Width
- 80 MHz default for 5 GHz in most environments
- Reduce to 40 MHz in high-density AP deployments to reduce overlap
- 20 MHz for 2.4 GHz always (only 3 non-overlapping channels)
- 160 MHz only for single-AP environments with top performance needs

## Competitive Landscape

### UniFi Built-in Dashboard
- Real-time device/client status, basic RF environment view
- DPI traffic analysis, IDS/IPS alerts
- No historical analysis beyond ~24 hours, no recommendations, no AI
- **Gap Sentinel fills:** Historical trends, AI reasoning, proactive recommendations

### UnPoller (unpoller.com)
- Golang app, polls every 30 seconds, exports to InfluxDB/Prometheus/Loki
- 3000+ metrics for a small setup, excellent Grafana dashboards
- Supports events, alarms, anomalies, IDS data export
- **Gap Sentinel fills:** UnPoller collects data but provides zero analysis or recommendations. It's a data pipeline, not an agent.

### UISP (formerly UNMS)
- ISP-focused, not for home/SMB UniFi deployments
- Different device ecosystem (airMAX, EdgeRouter)
- Not compatible with UniFi devices
- **Not a competitor** for Sentinel's use case

### Community Scripts / Node-RED Flows
- Fragmented, single-purpose, require manual assembly
- node-red-contrib-unifi-os provides endpoint + websocket access
- unifi-events (Node.js) listens for controller events
- **Gap Sentinel fills:** Unified, opinionated, AI-powered -- no assembly required

## Sources

- [UniFi Community Wiki - API Endpoints](https://ubntwiki.com/products/software/unifi-controller/api)
- [Official UniFi API Getting Started](https://help.ui.com/hc/en-us/articles/30076656117655-Getting-Started-with-the-Official-UniFi-API)
- [UniFi Best Practices - API Guide](https://github.com/uchkunrakhimow/unifi-best-practices)
- [UnPoller / UniFi-Poller](https://github.com/unpoller/unpoller)
- [UnPoller Introduction](https://unpoller.com/docs/poller/introduction/)
- [telunifi/unifi Go Package - Data Structures](https://pkg.go.dev/github.com/telunifi/unifi)
- [Ubiquiti WiFi Optimization Guide](https://help.ui.com/hc/en-us/articles/221029967-Optimizing-WiFi-Connectivity-and-Reducing-Latency)
- [Cisco Meraki Channel Planning Best Practices](https://documentation.meraki.com/MR/Wi-Fi_Basics_and_Best_Practices/Channel_Planning_Best_Practices)
- [Aruba RF Design Guide](https://arubanetworking.hpe.com/techdocs/aos/wifi-design-deploy/design-guides/lpv/rf-planning/)
- [UniFi IDS/IPS Documentation](https://help.ui.com/hc/en-us/articles/360006893234-UniFi-Gateway-Intrusion-Detection-and-Prevention-IDS-IPS)
- [Grafana UniFi Poller Dashboards](https://grafana.com/grafana/dashboards/10414-unifi-poller-network-sites-influxdb/)
- [unifidash - CLI for gateway telemetry/DPI](https://github.com/57/unifidash)
