# UniFi Sentinel

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](LICENSE)

An open-source, agentic monitoring and recommendation engine for the Ubiquiti UniFi ecosystem. Sentinel connects to your UniFi Cloud Gateway or self-hosted Network Application, continuously monitors all network infrastructure, and uses Claude to reason over collected telemetry and produce actionable recommendations.

Runs on a Raspberry Pi 4/5. Exposes a REST API, CLI, web dashboard, and Prometheus metrics.

## Architecture

```
                    ┌─────────────┐
                    │  REST API   │  :3000/api
                    │  CLI        │  sentinel <cmd>
                    │  Dashboard  │  :3000/
                    │  Metrics    │  :9090/metrics
                    └──────┬──────┘
                           │
                    ┌──────┴──────┐
                    │  Intelligence│  Claude agent with
                    │  Agent       │  tool-use analysis
                    └──────┬──────┘
                           │
              ┌────────────┼────────────┐
              │            │            │
        ┌─────┴─────┐ ┌───┴────┐ ┌────┴─────┐
        │  Baseline  │ │ SQLite │ │ Anomaly  │
        │  Engine    │ │   DB   │ │ Detector │
        └────────────┘ └───┬────┘ └──────────┘
                           │
              ┌────────────┼────────────┐
              │                         │
        ┌─────┴──────┐          ┌──────┴──────┐
        │ Collectors  │          │  WebSocket  │
        │ (8 types)   │          │  Listener   │
        └─────┬──────┘          └──────┬──────┘
              │                         │
              └────────┬───────────────┘
                       │
                ┌──────┴──────┐
                │    UniFi    │
                │  Controller │
                └─────────────┘
```

**Collectors** poll the UniFi REST API at configurable intervals (30s to 15m) for devices, clients, RF metrics, health, alarms, DPI stats, network config, and rogue APs. The **WebSocket listener** maintains a persistent connection for real-time events. All telemetry is stored in **SQLite** with automatic downsampling and retention. The **baseline engine** builds per-device profiles over time, and the **anomaly detector** flags deviations using z-score analysis. The **intelligence agent** uses Claude with tool-use to analyze telemetry and produce actionable recommendations.

## Quick Start

### Prerequisites

- Node.js 20+
- A UniFi Cloud Gateway (UDM/UDR) or self-hosted Network Application
- An Anthropic API key (optional, for intelligence features)

### Install

```bash
git clone https://github.com/asciifylabs/hermes.git
cd hermes
npm install
npm run build
```

### Configure

```bash
cp config/sentinel.example.yaml config.yaml
```

Edit `config.yaml` with your UniFi controller address and preferences. Set credentials as environment variables:

```bash
export UNIFI_USERNAME=your_admin_username
export UNIFI_PASSWORD=your_admin_password
export ANTHROPIC_API_KEY=sk-...       # optional, enables intelligence features
```

### Run

```bash
npm run dev                           # development with hot reload
node dist/index.js                    # production
```

Sentinel will connect to your UniFi controller and begin collecting telemetry.

## Configuration

See [`config/sentinel.example.yaml`](config/sentinel.example.yaml) for the full annotated config.

| Section | Key Settings |
|---------|-------------|
| `unifi` | `host`, `port`, `site` (or `sites` for multi-site), `verify_ssl` |
| `database` | `path`, `wal_mode`, `batch_size`, retention periods |
| `logging` | `level` (trace/debug/info/warn/error/fatal), `pretty` |
| `collection` | Polling intervals: `fast_ms` (30s), `medium_ms` (2m), `slow_ms` (5m), `rare_ms` (15m) |
| `metrics` | `enabled`, `port` (default 9090) |
| `intelligence` | `enabled`, `model`, `deep_model`, `max_turns`, `anomaly_threshold` |
| `api` | `enabled`, `port` (default 3000), `host` |

### Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `UNIFI_USERNAME` | Yes | UniFi admin username |
| `UNIFI_PASSWORD` | Yes | UniFi admin password |
| `ANTHROPIC_API_KEY` | No | Enables Claude intelligence features |
| `SENTINEL_CONFIG` | No | Config file path (default: `./config.yaml`) |

## CLI

```bash
sentinel status                                    # device overview
sentinel recommendations                           # active recommendations
sentinel recommendations --severity critical       # filter by severity
sentinel ask "Why is the guest WiFi slow?"         # natural language query
sentinel ask "Check security" --type security      # typed analysis
sentinel history --hours 72 --resolution daily     # telemetry trends
sentinel history --device aa:bb:cc:dd:ee:ff        # per-device history
```

| Command | Description | Options |
|---------|-------------|---------|
| `status` | Current network device overview | |
| `recommendations` | Active recommendations | `--severity <level>` |
| `ask <question>` | Ask about your network | `--type` (rf, security, anomaly, capacity, comprehensive) |
| `history` | Historical telemetry trends | `--hours`, `--device`, `--metric`, `--resolution` |

## REST API

Base URL: `http://localhost:3000/api`

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/status` | Device inventory |
| GET | `/recommendations` | Active recommendations (optional `?severity=` filter) |
| POST | `/query` | Natural language query (`{ "question": "...", "analysis_type": "..." }`) |
| GET | `/telemetry` | Historical telemetry (`?start=&end=&device_mac=&metric=&resolution=`) |
| POST | `/webhooks` | Register a webhook (`{ "url": "...", "events": [...] }`) |
| GET | `/webhooks` | List webhooks |
| DELETE | `/webhooks/:id` | Remove a webhook |
| GET | `/events` | Server-Sent Events stream (real-time) |

Interactive API docs available at `http://localhost:3000/docs` (Swagger UI).

## Metrics

Prometheus-compatible endpoint at `http://localhost:9090/metrics`.

Key metrics for Grafana dashboards:

| Metric | Description |
|--------|-------------|
| `unifi_device_up` | Device online status (1/0) |
| `unifi_radio_channel_utilization_ratio` | Channel utilization per radio |
| `unifi_radio_satisfaction_ratio` | Client satisfaction per radio |
| `unifi_clients_total` | Connected clients per device |
| `unifi_device_tx_bytes_total` | Transmitted bytes |
| `unifi_device_rx_bytes_total` | Received bytes |
| `unifi_alerts_total` | Alerts by category and severity |
| `unifi_rogue_aps_total` | Detected rogue access points |
| `sentinel_claude_tokens_total` | Claude API token usage |
| `sentinel_collector_duration_seconds` | Collector execution time |

All UniFi metrics are labeled with `device_mac`, `device_name`, `device_type`, and `site`.

## Contributing

Contributions are welcome. Please:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Write tests for new functionality
4. Ensure `npm test` passes
5. Submit a pull request

## License

This project is licensed under the [GNU Affero General Public License v3.0](LICENSE).

This means you can use, modify, and distribute this software freely, but any modified versions must also be made available under the same license -- including when running as a network service.
