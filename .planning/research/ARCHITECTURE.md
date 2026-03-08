# Architecture Patterns

**Domain:** Agentic network monitoring with LLM integration (UniFi ecosystem)
**Researched:** 2026-03-08

## Recommended Architecture

UniFi Sentinel uses a layered, event-driven architecture with five major subsystems connected through an internal event bus. The system runs as a single long-lived Node.js process on a Raspberry Pi, with SQLite as the sole persistence layer.

```
                         +------------------+
                         |   Output Layer   |
                         | REST / CLI / Web |
                         | Grafana metrics  |
                         +--------+---------+
                                  |
                         +--------+---------+
                         |  Agent Engine    |
                         | Claude tool-use  |
                         | Analysis + Recs  |
                         +--------+---------+
                                  |
                    +-------------+-------------+
                    |                           |
           +--------+--------+        +--------+--------+
           | Telemetry Store |        |   Event Router   |
           |    (SQLite)     |<-------| Internal pub/sub |
           +--------+--------+        +--------+--------+
                    |                           |
           +--------+--------+        +--------+--------+
           |  Collector Layer |        | WebSocket Listener|
           |  (REST polling)  |        | (real-time events)|
           +--------+--------+        +--------+--------+
                    |                           |
                    +-------------+-------------+
                                  |
                         +--------+---------+
                         |  UniFi Connector |
                         | Auth + Session   |
                         | Multi-site mgmt  |
                         +------------------+
```

### Component Boundaries

| Component | Responsibility | Communicates With |
|-----------|---------------|-------------------|
| **UniFi Connector** | Authentication, session management, CSRF tokens, multi-site connection pooling, API path normalization (UDM vs self-hosted) | Collector, WebSocket Listener |
| **Collector** | Periodic REST API polling on configurable intervals; fetches devices, clients, stats, DPI, IDS/IPS, RF data | UniFi Connector, Telemetry Store, Event Router |
| **WebSocket Listener** | Maintains persistent WSS connections per site; parses event stream; emits typed events | UniFi Connector, Event Router |
| **Event Router** | Internal pub/sub (EventEmitter); routes events from Collector and WebSocket to subscribers (Agent Engine, Telemetry Store) | All components |
| **Telemetry Store** | SQLite persistence layer; writes telemetry, reads historical data, manages retention/compaction, provides query interface for Agent tools | Collector, Agent Engine |
| **Agent Engine** | Orchestrates Claude tool-use loops; defines tools, builds context, sends analysis requests, parses recommendations, manages agent memory/caching | Telemetry Store, Event Router, Output Layer |
| **Output Layer** | REST API server, CLI interface, web dashboard, Prometheus/InfluxDB metrics exporter | Agent Engine, Telemetry Store |

### Data Flow

**Periodic Collection Flow (every 5-15 min):**
```
UniFi REST API --> Collector --> Telemetry Store (write)
                           \--> Event Router --> Agent Engine (if thresholds crossed)
```

**Real-Time Event Flow:**
```
UniFi WSS --> WebSocket Listener --> Event Router --> Agent Engine (immediate analysis)
                                                 \--> Telemetry Store (persist event)
```

**Analysis Flow (scheduled or triggered):**
```
Agent Engine --> reads from Telemetry Store (historical context)
            --> builds tool definitions + context
            --> calls Claude API (messages.create with tools)
            --> Claude calls tools (query telemetry, compare baselines, etc.)
            --> Agent Engine executes tool calls, returns results
            --> Claude produces recommendations
            --> Agent Engine --> Output Layer (notifications, dashboard update)
                           \--> Telemetry Store (persist recommendations + outcomes)
```

**Query Flow (user-initiated):**
```
CLI/REST/Web --> Output Layer --> Agent Engine (if analysis needed)
                             \--> Telemetry Store (if data query)
```

---

## UniFi Connector: Authentication Architecture

The UniFi API landscape has two distinct authentication paths that must be handled transparently.

### Authentication Paths

**Path 1: UniFi OS Devices (UDM, UDM Pro, UDM SE, UDR, UCG)**
- Login: `POST https://{host}/api/auth/login` with `{"username": "...", "password": "...", "remember": true}`
- Returns session cookie + `X-CSRF-Token` header
- All Network API calls prefixed with `/proxy/network`
- Example: `GET https://{host}/proxy/network/api/s/{site}/stat/device`
- Self endpoint: `/api/users/self`
- CSRF token must be captured from login response and included as `X-CSRF-Token` header on subsequent requests (especially state-changing operations)

**Path 2: Self-Hosted Controller (Network Application on Linux/Windows/CloudKey Gen1)**
- Login: `POST https://{host}:8443/api/login` with `{"username": "...", "password": "..."}`
- Returns session cookie (typically `unifises` + `csrf_token`)
- No `/proxy/network` prefix needed
- Example: `GET https://{host}:8443/api/s/{site}/stat/device`
- Self endpoint: `/api/self`

**Confidence:** HIGH -- multiple community sources, libraries, and reverse-engineering efforts confirm this consistently.

### Session Management Strategy

```typescript
// Connector must handle:
interface UniFiConnection {
  host: string;
  port: number;
  type: 'unifi-os' | 'self-hosted';  // determines auth path + URL prefix
  siteId: string;                      // typically "default"

  // Session state
  cookies: string[];                   // session cookies from login
  csrfToken: string | null;           // X-CSRF-Token (UniFi OS only)
  lastActivity: number;               // for session refresh timing
}
```

Key implementation details:
- **SSL:** All connections use HTTPS with self-signed certs. Must disable strict TLS verification (`rejectUnauthorized: false`) or accept the controller's cert.
- **Session timeout:** Sessions expire after ~30 min of inactivity. The Connector should proactively refresh by hitting a lightweight endpoint (e.g., `/api/s/{site}/self`) every 10 minutes.
- **CSRF tokens:** UniFi OS returns updated CSRF tokens in response headers (`X-Updated-CSRF-Token` or `X-CSRF-Token`). The Connector must capture and update these on every response.
- **Auto-detection:** On first connect, try the UniFi OS login endpoint. If it fails with 404, fall back to self-hosted. Alternatively, check for `X-CSRF-Token` in response headers as a UniFi OS indicator.
- **`remember: true`:** Include this in UniFi OS login to get longer-lived sessions.

### Official API (Cloud)

Ubiquiti now offers an official Site Manager API at `https://api.ui.com/v1/` with API key authentication (`X-API-KEY` header). This is cloud-only, read-only, and limited to high-level data (hosts, sites, devices, ISP metrics, SD-WAN). Rate limit: 10,000 req/min (stable), 100 req/min (EA).

**Recommendation:** Do NOT use the official cloud API as the primary data source. It lacks the depth needed for monitoring (no RF data, no client details, no DPI, no events, no WebSocket). However, it could serve as a supplementary source for multi-site discovery. The local API is the correct choice for this project.

---

## WebSocket Event Stream Architecture

### Endpoint

- **UniFi OS:** `wss://{host}/proxy/network/wss/s/{site}/events`
- **Self-hosted:** `wss://{host}:8443/wss/s/{site}/events`

Authentication: Pass session cookies via the `Cookie` header during WebSocket upgrade handshake.

### Message Format

Messages arrive as JSON with a consistent envelope:

```json
{
  "meta": {
    "rc": "ok",
    "message": "events"      // or "device:sync", "sta:sync", "speed-test:update", etc.
  },
  "data": [
    {
      "key": "EVT_WU_Connected",
      "subsystem": "wlan",
      "time": 1709913600000,
      "msg": "User[aa:bb:cc:dd:ee:ff] has connected to AP[MyAP]",
      // ... event-specific fields
    }
  ]
}
```

### Event Categories

| meta.message | Description | Monitoring Value |
|---|---|---|
| `events` | General system events (EVT_*) | Client connects/disconnects, AP events, WAN events |
| `device:sync` | Device state change | AP/switch goes offline, firmware update, config change |
| `device:update` | Device property update | Load, memory, uptime changes |
| `sta:sync` | Client/station sync | Client roaming, signal changes, association |
| `user:sync` | User database change | New client seen |
| `speed-test:update` | Speed test progress/completion | WAN performance |
| `alarm` | System alarms | IDS/IPS alerts, connectivity issues |

### Connection Management

```typescript
// WebSocket listener must implement:
// 1. Auto-reconnect with exponential backoff (1s, 2s, 4s, 8s, max 60s)
// 2. Ping/pong keepalive (server may close idle connections)
// 3. Session cookie refresh before reconnect (re-auth if expired)
// 4. Parse meta.message to route to appropriate handlers
// 5. Graceful degradation if WebSocket unavailable (fall back to polling-only)
```

**Confidence:** HIGH -- confirmed across node-unifi, unifi-events, Unifi-websocket-interface, and multiple community implementations.

---

## UniFi REST API Endpoint Map (Read-Only)

All endpoints below are prefixed with `/api/s/{site}` (self-hosted) or `/proxy/network/api/s/{site}` (UniFi OS).

### Device & Client Data

| Endpoint | Method | Returns | Poll Interval |
|----------|--------|---------|---------------|
| `/stat/device` | GET | All devices with full stats (APs, switches, gateway) | 5 min |
| `/stat/device-basic` | GET | Devices with minimal fields (lighter) | 1 min (health check) |
| `/stat/sta` | GET | All active clients with signal, TX/RX, channel | 5 min |
| `/rest/user` | GET | All known clients (including offline) | 30 min |
| `/stat/health` | GET | Site health summary per subsystem | 2 min |
| `/stat/sysinfo` | GET | Controller version, uptime | 30 min |

### RF & Wireless

| Endpoint | Method | Returns | Poll Interval |
|----------|--------|---------|---------------|
| `/stat/current-channel` | GET | Available RF channels per radio | 30 min |
| `/stat/spectrumscan` | GET | RF scan results (after triggering scan) | On-demand |
| `/stat/rogueap` | GET/POST | Neighboring APs detected | 15 min |
| `/rest/wlanconf` | GET | WLAN configurations | 30 min |

### Statistics & DPI

| Endpoint | Method | Returns | Poll Interval |
|----------|--------|---------|---------------|
| `/stat/sitedpi` | GET/POST | Site-wide DPI stats (by app or category) | 15 min |
| `/stat/stadpi` | POST | Per-client DPI stats (filter by MAC) | 15 min |
| `/stat/report/{interval}.{type}` | POST | Historical reports (hourly/daily/monthly) | 1 hour |
| `/stat/dynamicdns` | GET | DDNS status | 30 min |

### Security & Events

| Endpoint | Method | Returns | Poll Interval |
|----------|--------|---------|---------------|
| `/stat/event` | GET | Recent events (max 3000) | Via WebSocket primarily |
| `/stat/alarm` | GET | Active alarms | Via WebSocket primarily |
| `/rest/firewallrule` | GET | Firewall rules | 30 min |
| `/rest/firewallgroup` | GET | Firewall groups | 30 min |
| `/stat/routing` | GET | Active routing table | 15 min |

### Network Configuration (read-only snapshots)

| Endpoint | Method | Returns | Poll Interval |
|----------|--------|---------|---------------|
| `/rest/networkconf` | GET | VLANs, network definitions | 30 min |
| `/rest/portconf` | GET | Switch port profiles | 30 min |
| `/rest/setting` | GET | All site settings | 30 min |

### Site Management

| Endpoint | Method | Returns | Notes |
|----------|--------|---------|-------|
| `/api/self/sites` (no site prefix) | GET | All sites | For multi-site discovery |
| `/api/stat/sites` (no site prefix) | GET | Sites with health data | Richer than self/sites |

**Confidence:** HIGH -- the Ubiquiti Community Wiki endpoint list has been maintained since controller v4 and is used by all major community libraries (node-unifi, Art-of-WiFi PHP client, unifi-client).

---

## Agent Engine: Claude Tool-Use Architecture

The Agent Engine uses the Anthropic SDK (`@anthropic-ai/sdk`) with the Messages API and tool-use, NOT the Claude Agent SDK (which is designed for code-execution agents with filesystem access -- overkill for this use case).

### Why Anthropic SDK, Not Agent SDK

The Agent SDK provides Claude with bash, file, and web access -- it is a general-purpose autonomous agent runtime. UniFi Sentinel needs Claude to reason over structured telemetry data and produce recommendations, not execute arbitrary code. The standard Messages API with custom tool definitions gives full control over:
- Exactly which data Claude can access (via tool definitions)
- Cost (no runaway tool loops)
- Security (read-only, no side effects)
- Deterministic tool execution (we implement the tools)

### Tool Definitions

Define tools that give Claude access to network telemetry:

```typescript
const tools: Anthropic.Tool[] = [
  {
    name: "get_device_status",
    description: "Get current status of all UniFi network devices (APs, switches, gateway) including uptime, firmware, load, memory, connected clients",
    input_schema: {
      type: "object",
      properties: {
        device_type: {
          type: "string",
          enum: ["all", "ap", "switch", "gateway"],
          description: "Filter by device type"
        },
        mac: {
          type: "string",
          description: "Specific device MAC address (optional)"
        }
      }
    }
  },
  {
    name: "get_client_list",
    description: "Get all connected clients with signal strength, TX/RX rates, connected AP, VLAN, and connection duration",
    input_schema: {
      type: "object",
      properties: {
        ap_mac: { type: "string", description: "Filter clients by AP MAC" },
        network: { type: "string", description: "Filter by network/VLAN name" },
        sort_by: {
          type: "string",
          enum: ["signal", "tx_bytes", "rx_bytes", "satisfaction"],
          description: "Sort clients by metric"
        }
      }
    }
  },
  {
    name: "get_rf_environment",
    description: "Get RF environment data: channel utilization, interference, noise floor, neighboring APs per radio on each AP",
    input_schema: {
      type: "object",
      properties: {
        ap_mac: { type: "string", description: "Specific AP MAC (optional)" },
        band: { type: "string", enum: ["2.4GHz", "5GHz", "6GHz"], description: "Filter by band" }
      }
    }
  },
  {
    name: "get_historical_metrics",
    description: "Query historical telemetry from database. Returns time-series data for trend analysis.",
    input_schema: {
      type: "object",
      properties: {
        metric: {
          type: "string",
          enum: ["client_count", "wan_throughput", "ap_load", "channel_utilization", "client_signal", "dpi_traffic"],
          description: "Metric to query"
        },
        entity_id: { type: "string", description: "MAC or device ID to scope the query" },
        hours_back: { type: "number", description: "Hours of history to retrieve (default: 24)" }
      },
      required: ["metric"]
    }
  },
  {
    name: "get_baseline_comparison",
    description: "Compare current metrics against established baselines (normal operating ranges). Returns deviations.",
    input_schema: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          enum: ["site", "device", "network"],
          description: "Baseline scope"
        },
        entity_id: { type: "string", description: "Entity to compare (optional for site scope)" }
      }
    }
  },
  {
    name: "get_network_topology",
    description: "Get network topology: VLANs, switch port assignments, inter-VLAN routing, firewall rules summary",
    input_schema: { type: "object", properties: {} }
  },
  {
    name: "get_security_events",
    description: "Get IDS/IPS alerts, rogue AP detections, and security-relevant events",
    input_schema: {
      type: "object",
      properties: {
        hours_back: { type: "number", description: "Hours of history (default: 24)" },
        severity: { type: "string", enum: ["all", "critical", "warning", "info"] }
      }
    }
  },
  {
    name: "get_dpi_summary",
    description: "Get deep packet inspection summary: top applications/categories by bandwidth, per-client or site-wide",
    input_schema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["site", "client"] },
        client_mac: { type: "string", description: "Client MAC (required if scope=client)" }
      }
    }
  },
  {
    name: "get_previous_recommendations",
    description: "Retrieve previous recommendations and their status to avoid repeating advice and track resolution",
    input_schema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["all", "open", "acknowledged", "resolved"] },
        category: { type: "string", description: "Filter by recommendation category" }
      }
    }
  }
];
```

### Agent Loop Pattern

The Agent Engine implements a "poll-analyze-recommend" loop using standard Anthropic tool-use:

```typescript
async function runAnalysis(trigger: 'scheduled' | 'event', context?: EventContext): Promise<Recommendation[]> {
  // 1. Build system prompt with agent role + memory summary
  const systemPrompt = buildSystemPrompt(agentMemory);

  // 2. Build initial user message describing what to analyze
  const userMessage = buildAnalysisRequest(trigger, context);

  // 3. Enter tool-use loop
  let messages = [{ role: 'user', content: userMessage }];

  while (true) {
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-20250514',  // Sonnet for cost efficiency on routine analysis
      max_tokens: 4096,
      system: systemPrompt,
      tools,
      messages,
    });

    // 4. If Claude wants to use tools, execute them and continue
    if (response.stop_reason === 'tool_use') {
      const toolResults = await executeToolCalls(response.content);
      messages.push({ role: 'assistant', content: response.content });
      messages.push({ role: 'user', content: toolResults });
      continue;
    }

    // 5. Claude has finished reasoning -- extract recommendations
    return parseRecommendations(response.content);
  }
}
```

### Model Selection Strategy

| Analysis Type | Model | Rationale |
|---|---|---|
| Routine periodic analysis | Sonnet | Cost-effective for pattern-matching on structured data |
| Deep comprehensive assessment | Opus | Better reasoning for complex multi-factor analysis |
| Event-triggered triage | Haiku | Fast + cheap for "is this worth escalating?" decisions |
| User-initiated queries | Sonnet | Good balance for interactive use |

### Agent Memory Architecture

Agent memory lives in SQLite, not in-context. Each analysis run receives a condensed memory summary:

```
Memory → SQLite tables:
  - recommendations (id, timestamp, category, severity, text, status, resolution_notes)
  - baselines (entity_id, metric, avg, stddev, p95, last_updated)
  - agent_observations (timestamp, observation_type, summary, details_json)
  - analysis_runs (id, timestamp, trigger, model, tokens_in, tokens_out, cost, duration)
```

The system prompt includes a summary: "You have made N previous recommendations, M are still open. Last analysis was at {time}. Key ongoing issues: {list}." This gives Claude continuity without expensive context windows.

---

## SQLite Schema Design for Time-Series Telemetry

### Design Principles for RPi Constraints

1. **Write-optimized:** Use WAL mode for concurrent reads during writes
2. **Time-partitioned queries:** All telemetry tables indexed on `(entity_id, timestamp)`
3. **Retention-aware:** Background job compacts old data (5-min granularity -> hourly -> daily)
4. **Bounded growth:** Hard limits on row counts per table with oldest-first eviction

### Core Schema

```sql
-- WAL mode for concurrent read/write
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;  -- safe with WAL, better performance
PRAGMA cache_size=-64000;   -- 64MB cache (fits in RPi RAM budget)

-- Device snapshots (polled every 5 min)
CREATE TABLE device_telemetry (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  device_mac TEXT NOT NULL,
  device_type TEXT NOT NULL,  -- 'ap', 'switch', 'gateway'
  timestamp INTEGER NOT NULL, -- unix epoch seconds
  data_json TEXT NOT NULL,    -- full device stat blob (compressed with relevant fields)
  -- Extracted columns for indexed queries:
  cpu_load REAL,
  mem_used REAL,
  num_clients INTEGER,
  uptime INTEGER,
  satisfaction REAL           -- AP experience score
);
CREATE INDEX idx_device_ts ON device_telemetry(device_mac, timestamp);
CREATE INDEX idx_device_site_ts ON device_telemetry(site_id, timestamp);

-- Client snapshots
CREATE TABLE client_telemetry (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  client_mac TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  ap_mac TEXT,
  signal INTEGER,             -- dBm
  tx_rate INTEGER,            -- Kbps
  rx_rate INTEGER,
  channel INTEGER,
  satisfaction REAL,
  data_json TEXT NOT NULL
);
CREATE INDEX idx_client_ts ON client_telemetry(client_mac, timestamp);
CREATE INDEX idx_client_ap_ts ON client_telemetry(ap_mac, timestamp);

-- RF environment snapshots
CREATE TABLE rf_telemetry (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  ap_mac TEXT NOT NULL,
  radio TEXT NOT NULL,         -- 'ng' (2.4GHz), 'na' (5GHz), '6e' (6GHz)
  timestamp INTEGER NOT NULL,
  channel INTEGER,
  channel_utilization REAL,   -- 0-100%
  interference REAL,
  noise_floor INTEGER,        -- dBm
  num_rogue_aps INTEGER,
  data_json TEXT NOT NULL
);
CREATE INDEX idx_rf_ts ON rf_telemetry(ap_mac, radio, timestamp);

-- Events from WebSocket + polling
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  event_type TEXT NOT NULL,    -- 'client_connect', 'device_offline', 'ids_alert', etc.
  subsystem TEXT,              -- 'wlan', 'lan', 'wan', 'ips'
  severity TEXT DEFAULT 'info', -- 'critical', 'warning', 'info'
  entity_mac TEXT,
  summary TEXT NOT NULL,
  data_json TEXT
);
CREATE INDEX idx_events_ts ON events(timestamp);
CREATE INDEX idx_events_type_ts ON events(event_type, timestamp);
CREATE INDEX idx_events_severity ON events(severity, timestamp);

-- DPI statistics (aggregated)
CREATE TABLE dpi_stats (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  scope TEXT NOT NULL,          -- 'site' or client MAC
  app_id INTEGER,
  category_id INTEGER,
  app_name TEXT,
  category_name TEXT,
  tx_bytes INTEGER,
  rx_bytes INTEGER
);
CREATE INDEX idx_dpi_ts ON dpi_stats(scope, timestamp);

-- Agent recommendations
CREATE TABLE recommendations (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  category TEXT NOT NULL,       -- 'rf', 'security', 'vlan', 'firmware', 'capacity', 'anomaly'
  severity TEXT NOT NULL,       -- 'critical', 'warning', 'info'
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  affected_entities TEXT,       -- JSON array of MACs/IDs
  status TEXT DEFAULT 'open',   -- 'open', 'acknowledged', 'resolved', 'dismissed'
  resolution_notes TEXT,
  analysis_run_id INTEGER,
  hash TEXT NOT NULL            -- content hash to deduplicate same recommendation
);
CREATE INDEX idx_rec_status ON recommendations(status, timestamp);
CREATE UNIQUE INDEX idx_rec_dedup ON recommendations(hash, status)
  WHERE status IN ('open', 'acknowledged');

-- Baselines (rolling averages)
CREATE TABLE baselines (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,      -- device MAC, 'site', network name
  metric TEXT NOT NULL,
  hour_of_day INTEGER,          -- 0-23, for time-of-day baselines
  day_of_week INTEGER,          -- 0-6, for day-of-week baselines
  avg_value REAL,
  stddev_value REAL,
  p95_value REAL,
  sample_count INTEGER,
  last_updated INTEGER
);
CREATE UNIQUE INDEX idx_baseline ON baselines(site_id, entity_id, metric, hour_of_day, day_of_week);

-- Agent memory / observations
CREATE TABLE agent_observations (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  observation_type TEXT NOT NULL, -- 'trend', 'anomaly', 'pattern', 'topology_change'
  summary TEXT NOT NULL,
  details_json TEXT
);
CREATE INDEX idx_obs_ts ON agent_observations(timestamp);

-- Analysis run tracking (cost management)
CREATE TABLE analysis_runs (
  id INTEGER PRIMARY KEY,
  site_id TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  trigger TEXT NOT NULL,         -- 'scheduled', 'event', 'user_query'
  model TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_usd REAL,
  duration_ms INTEGER,
  tool_calls INTEGER,
  recommendation_count INTEGER
);
CREATE INDEX idx_runs_ts ON analysis_runs(timestamp);
```

### Retention Strategy

```
Raw telemetry:     Keep 7 days at full resolution
Hourly aggregates: Keep 90 days
Daily aggregates:  Keep 1 year
Events:            Keep 30 days (critical: 90 days)
Recommendations:   Keep indefinitely (small volume)
Baselines:         Rolling update, never purged
```

A background compaction job runs daily during low-activity hours (e.g., 3 AM). On a typical medium network (30 devices, 50 clients), this produces roughly 50-100MB/month at full retention -- well within RPi SD card constraints.

---

## Event-Driven Pipeline Architecture

### Event Router (Internal Pub/Sub)

Use Node.js `EventEmitter` (or `EventEmitter2` for wildcard support) as the internal event bus. This avoids external message queue dependencies (Redis, RabbitMQ) which are inappropriate for RPi deployment.

```typescript
// Event taxonomy
type InternalEvent =
  | { type: 'unifi:device:status'; siteId: string; device: DeviceSnapshot }
  | { type: 'unifi:client:connect'; siteId: string; client: ClientInfo }
  | { type: 'unifi:client:disconnect'; siteId: string; client: ClientInfo }
  | { type: 'unifi:client:roam'; siteId: string; client: ClientInfo; fromAp: string; toAp: string }
  | { type: 'unifi:alarm'; siteId: string; alarm: AlarmData }
  | { type: 'unifi:ids_alert'; siteId: string; alert: IDSAlert }
  | { type: 'unifi:device:offline'; siteId: string; deviceMac: string }
  | { type: 'collector:snapshot_complete'; siteId: string; timestamp: number }
  | { type: 'agent:analysis_complete'; siteId: string; recommendations: Recommendation[] }
  | { type: 'agent:anomaly_detected'; siteId: string; anomaly: AnomalyInfo };
```

### Event Processing Rules

Events flow through a priority-based processing pipeline:

| Priority | Trigger | Response | Latency Target |
|----------|---------|----------|----------------|
| P0 Critical | Device offline, IDS critical alert | Immediate notification + Haiku triage | < 30 seconds |
| P1 Important | Multiple client disconnects, WAN failover | Queue for Sonnet analysis within 2 min | < 2 minutes |
| P2 Normal | Client roam, new client, config change | Batch for next scheduled analysis | < 15 minutes |
| P3 Telemetry | Routine stat updates | Persist only, no analysis trigger | N/A |

### Debouncing and Batching

The event router implements debouncing to prevent analysis storms:
- **Client connect/disconnect:** Batch within 30-second windows (avoids triggering on DHCP renewal churn)
- **Device sync:** Deduplicate within 10-second windows (controllers often send multiple syncs)
- **Analysis cooldown:** No more than 1 event-triggered analysis per 5 minutes per site (scheduled analyses exempt)

---

## Multi-Site Architecture

### Connection Manager

```typescript
interface SiteConfig {
  id: string;                  // user-defined site label
  host: string;
  port: number;
  username: string;
  password: string;            // from YAML config or env var
  controllerType: 'unifi-os' | 'self-hosted' | 'auto';
  sites: string[];             // UniFi site IDs (default: ['default'])
  pollingIntervals: {
    devices: number;           // seconds
    clients: number;
    rf: number;
    dpi: number;
    config: number;
  };
  analysisSchedule: string;    // cron expression
}
```

### Per-Site Isolation

Each configured controller gets its own:
- **UniFi Connector instance:** Independent auth session, cookies, CSRF token
- **WebSocket Listener instance:** Independent WSS connection per site
- **Collector instance:** Independent polling timers
- **Event Router subscriptions:** Events tagged with `siteId` for routing

All sites share:
- **Single SQLite database:** Site-scoped via `site_id` column
- **Single Agent Engine:** Analyzes one site at a time (serialized to avoid API cost explosion)
- **Single Output Layer:** Aggregates across sites

### Connection Lifecycle

```
Startup:
  For each site in config:
    1. Create UniFi Connector
    2. Authenticate (with retry + backoff)
    3. Auto-detect controller type if 'auto'
    4. Discover available sites (if sites=['*'])
    5. Start WebSocket Listener (per discovered site)
    6. Start Collector polling loops
    7. Register with Event Router

Runtime:
  - Session refresh timer (every 10 min)
  - WebSocket auto-reconnect (exponential backoff)
  - Health check endpoint per connection

Shutdown:
  - Graceful WebSocket close
  - Logout from controllers (POST /api/logout)
  - Flush pending writes to SQLite
```

---

## Patterns to Follow

### Pattern 1: Adapter Pattern for UniFi API Differences

Normalize the API differences between UniFi OS and self-hosted behind a unified interface.

```typescript
interface UniFiApiAdapter {
  // Auth
  login(): Promise<void>;
  logout(): Promise<void>;
  isSessionValid(): Promise<boolean>;

  // All methods return normalized types regardless of controller type
  getDevices(siteId: string): Promise<Device[]>;
  getClients(siteId: string): Promise<Client[]>;
  getRfEnvironment(siteId: string): Promise<RfSnapshot[]>;
  // ...
}

class UniFiOsAdapter implements UniFiApiAdapter {
  private buildUrl(path: string): string {
    return `https://${this.host}/proxy/network${path}`;
  }
  // ...
}

class SelfHostedAdapter implements UniFiApiAdapter {
  private buildUrl(path: string): string {
    return `https://${this.host}:${this.port}${path}`;
  }
  // ...
}
```

### Pattern 2: Tool Executor with Typed Results

Tools return structured data that Claude can reason over, not raw API responses.

```typescript
// Bad: passing raw UniFi JSON to Claude (huge, inconsistent, wastes tokens)
// Good: pre-processed, normalized summaries with relevant metrics extracted

interface ToolResult {
  success: boolean;
  data: unknown;       // structured, relevant data
  metadata: {
    recordCount: number;
    timeRange?: { from: number; to: number };
    truncated?: boolean; // if results were capped to save tokens
  };
}
```

### Pattern 3: Cost-Aware Analysis Scheduling

Track API costs and implement circuit breakers.

```typescript
interface CostBudget {
  dailyLimitUsd: number;      // e.g., 5.00
  currentDaySpendUsd: number;
  analysisQueue: AnalysisRequest[];
  // If budget exhausted, queue analyses and batch them
  // Critical P0 events always bypass budget (with a separate emergency budget)
}
```

---

## Anti-Patterns to Avoid

### Anti-Pattern 1: Passing Raw API Responses to Claude

**What:** Sending full UniFi API JSON blobs as tool results.
**Why bad:** UniFi device stats can be 5-10KB per device. A 30-device network = 150-300KB of JSON per tool call. This burns tokens ($$$) and degrades analysis quality (signal buried in noise).
**Instead:** Pre-process in tool executors. Extract relevant metrics, compute summaries, flag outliers. Send Claude 500 bytes instead of 10KB.

### Anti-Pattern 2: Stateless Agent (No Memory)

**What:** Each analysis run starts from scratch with no context about previous analyses.
**Why bad:** Claude will repeatedly flag the same known issues, waste tokens re-discovering the network topology, and cannot track whether recommendations were acted on.
**Instead:** Persist agent memory in SQLite. Include condensed memory summary in system prompt. Track recommendation status.

### Anti-Pattern 3: Synchronous Analysis on WebSocket Events

**What:** Blocking the WebSocket event handler while waiting for Claude API response.
**Why bad:** Claude API calls take 5-30 seconds. WebSocket events arrive continuously. Blocking causes event loss and connection timeout.
**Instead:** WebSocket handler emits to Event Router (async). Event Router queues analysis requests. Agent Engine processes queue with concurrency of 1.

### Anti-Pattern 4: Polling Everything at Same Interval

**What:** Fetching all endpoints every 5 minutes regardless of data volatility.
**Why bad:** Config endpoints change rarely (hours/days). Client stats change constantly. Same interval wastes API calls on config and misses fast client changes.
**Instead:** Tiered polling intervals (see endpoint map above).

---

## Scalability Considerations

| Concern | 1 site, 10 devices | 3 sites, 50 devices | 10 sites, 200 devices |
|---------|--------------------|-----------------------|------------------------|
| SQLite writes | ~50/min, trivial | ~200/min, fine with WAL | ~800/min, may need write batching |
| Memory (Node.js) | ~100MB | ~200MB | ~400MB, tight on 2GB RPi |
| Claude API cost | ~$1-3/day | ~$3-10/day | ~$10-30/day, needs aggressive caching |
| WebSocket connections | 1 | 3-5 | 10-15, watch file descriptor limits |
| Polling HTTP requests | ~200/hr | ~600/hr | ~2000/hr, watch controller load |

For 10+ sites, consider: running multiple Sentinel instances (one per controller), or moving to a beefier host than RPi.

---

## Suggested Build Order

Dependencies between components dictate build order:

```
Phase 1: Foundation (no external deps between items)
  |- UniFi Connector (auth, session, API normalization)
  |- SQLite schema + Telemetry Store (persistence layer)
  |- YAML config loader

Phase 2: Data Collection (depends on Phase 1)
  |- Collector (REST polling, depends on Connector + Store)
  |- WebSocket Listener (depends on Connector)
  |- Event Router (depends on Collector + WebSocket)

Phase 3: Intelligence (depends on Phase 2)
  |- Agent Engine + tool definitions (depends on Store + Event Router)
  |- Baseline builder (depends on Store having data)
  |- Recommendation persistence + deduplication

Phase 4: Output (depends on Phase 3)
  |- REST API server
  |- CLI interface
  |- Web dashboard
  |- Prometheus/InfluxDB metrics exporter

Phase 5: Polish (depends on Phase 4)
  |- Multi-site connection manager
  |- Cost tracking + budget management
  |- Data retention / compaction
  |- Notification integrations (webhooks)
```

**Key dependency insight:** The Agent Engine cannot be meaningfully developed until the Telemetry Store has real data. The Collector must work first. The WebSocket Listener and Collector can be developed in parallel since both depend only on the UniFi Connector.

---

## Sources

- [Ubiquiti Community Wiki - UniFi Controller API](https://ubntwiki.com/products/software/unifi-controller/api) -- HIGH confidence, canonical community reference
- [UniFi Best Practices Developer Guide](https://github.com/uchkunrakhimow/unifi-best-practices) -- HIGH confidence, well-documented endpoint reference
- [node-unifi (jens-maus)](https://github.com/jens-maus/node-unifi) -- HIGH confidence, actively maintained JS library with WebSocket support
- [Unifi-websocket-interface (NickWaterton)](https://github.com/NickWaterton/Unifi-websocket-interface) -- MEDIUM confidence, Python reference for WebSocket message format
- [unifi-events (oznu)](https://github.com/oznu/unifi-events) -- MEDIUM confidence, Node.js WebSocket event listener
- [Nikhil's Unifi Notes](https://wiki.nikhil.io/Unifi_Notes/) -- MEDIUM confidence, practical auth flow documentation
- [gethomepage CSRF discussion](https://github.com/gethomepage/homepage/discussions/1007) -- MEDIUM confidence, real-world CSRF token handling
- [Ubiquiti Official Developer Portal](https://developer.ui.com/) -- HIGH confidence, official cloud API docs
- [Ubiquiti Site Manager API Getting Started](https://developer.ui.com/site-manager-api/gettingstarted) -- HIGH confidence, official
- [Anthropic SDK TypeScript](https://github.com/anthropics/anthropic-sdk-typescript) -- HIGH confidence, official
- [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-typescript) -- HIGH confidence, official (evaluated and rejected for this use case)
- [SQLite Time-Series Best Practices](https://moldstud.com/articles/p-handling-time-series-data-in-sqlite-best-practices) -- MEDIUM confidence
- [High-Performance Time Series on SQLite](https://dev.to/zanzythebar/building-high-performance-time-series-on-sqlite-with-go-uuidv7-sqlc-and-libsql-3ejb) -- MEDIUM confidence
