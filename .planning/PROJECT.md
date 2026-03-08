# UniFi Sentinel

## What This Is

An open-source, agentic monitoring and recommendation engine for the Ubiquiti UniFi ecosystem. UniFi Sentinel connects to UniFi Cloud Gateways (UDM/UDR) and self-hosted Network Applications via REST API and WebSocket events, continuously monitors all network infrastructure, and uses Claude (via the Anthropic SDK with tool-use) to reason over collected telemetry and produce actionable recommendations. It runs on a Raspberry Pi 4/5 and exposes multiple integration surfaces — REST API, CLI, web dashboard, and Grafana-compatible metrics.

## Core Value

The agent continuously watches your entire UniFi network so you don't have to — surfacing RF issues, security gaps, anomalies, and optimization opportunities with specific, actionable recommendations backed by historical context.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] Authenticate to UniFi Cloud Gateway (UDM/UDR) via REST API
- [ ] Poll all device types: gateways, switches, APs, connected clients
- [ ] Subscribe to WebSocket event stream for real-time monitoring
- [ ] Collect RF environment data (channel utilization, interference, noise floor)
- [ ] Collect network topology, VLAN configuration, and client roaming data
- [ ] Collect IDS/IPS events, DPI statistics, and firmware status
- [ ] Persist all telemetry in SQLite with historical retention
- [ ] Build and maintain baseline profiles (normal traffic, client counts, RF conditions per AP)
- [ ] Track network topology changes over time
- [ ] Track anomaly history and resolution status
- [ ] Track past recommendations and their outcomes
- [ ] Claude agent with tool-use: analyze telemetry snapshots and event streams
- [ ] Claude agent produces recommendations for RF optimization, VLAN segmentation, client roaming, firmware risk, bandwidth anomalies, security posture, and capacity planning
- [ ] Event-driven analysis: react to WebSocket events in real-time
- [ ] Periodic deep analysis: scheduled comprehensive network assessment
- [ ] Agent memory/caching: remember context across analysis runs to avoid redundant alerts and build richer understanding
- [ ] REST API for integrations (webhooks to Slack, Discord, Home Assistant, etc.)
- [ ] Terminal/CLI interface for interactive agent queries
- [ ] Simple web dashboard showing status and recommendations
- [ ] Grafana export: Prometheus/InfluxDB-compatible metrics endpoint
- [ ] Multi-site support
- [ ] Fully configurable via YAML
- [ ] Lightweight enough to run on Raspberry Pi 4/5
- [ ] AGPL-3.0 license

### Out of Scope

- UniFi Protect (cameras/NVR) monitoring — defer to v2
- UniFi Access (door locks) monitoring — defer to v2
- UniFi Talk monitoring — defer to v2
- Write operations to UniFi controller — read-only agent, never makes changes
- Mobile app — web dashboard and CLI are sufficient
- Self-hosted Claude/LLM — uses Anthropic API exclusively

## Context

- **Target hardware**: Cloud Gateway (UDM/UDR) as the UniFi controller, Raspberry Pi 4/5 as the Sentinel host
- **Network scale**: Medium (10-50 UniFi devices), typical large home or small office
- **UniFi API**: Undocumented REST API — relies on community reverse-engineering. Authentication differs between Cloud Gateways (local API on port 443) and self-hosted controllers. WebSocket events available for real-time telemetry.
- **Agent architecture**: Event-driven + periodic analysis. WebSocket events trigger immediate analysis for critical events; scheduled runs (e.g., every 15 min) for comprehensive assessment.
- **Cost strategy**: Quality-first Claude usage with intelligent caching — send rich context for better recommendations, but cache agent memory in SQLite so it builds understanding over time without re-analyzing from scratch.
- **Existing community work**: Several community libraries exist for the UniFi API (node-unifi, unifi-client, etc.) — research needed to evaluate their completeness and maintenance status.

## Constraints

- **Tech stack**: TypeScript, Anthropic SDK, SQLite, YAML configuration
- **Runtime**: Must fit in Raspberry Pi 4/5 memory and CPU constraints (~2-4GB RAM, ARM64)
- **API access**: Read-only — the agent must never write to or modify the UniFi controller
- **License**: AGPL-3.0
- **Dependencies**: Minimize heavy dependencies to keep the footprint light

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Read-only agent | Safety — monitoring tool should never risk breaking the network | — Pending |
| Network-only for v1 | Focus on core networking value before expanding to Protect/Access/Talk | — Pending |
| SQLite for persistence | Lightweight, zero-config, fits RPi constraints, sufficient for medium-scale telemetry | — Pending |
| AGPL-3.0 license | Ensures modifications stay open source — aligns with community tool ethos | — Pending |
| Event-driven + periodic hybrid | Real-time responsiveness for critical events + thorough periodic analysis for trends | — Pending |
| Quality-first with caching | Rich Claude context for better recommendations, offset cost with persistent memory | — Pending |
| All four output channels | REST API, CLI, web dashboard, Grafana — maximum flexibility for different workflows | — Pending |

---
*Last updated: 2026-03-08 after initialization*
