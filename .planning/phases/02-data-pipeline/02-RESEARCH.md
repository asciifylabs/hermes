# Phase 2: Data Pipeline - Research

**Researched:** 2026-03-08
**Domain:** UniFi telemetry collection, WebSocket real-time events, Prometheus metrics export
**Confidence:** MEDIUM-HIGH

## Summary

Phase 2 builds the core data pipeline on top of Phase 1's foundation (UniFi API client, SQLite persistence, config system). It has three major sub-domains: (1) polling collectors that fetch telemetry from all UniFi device types on tiered intervals, (2) a WebSocket client that subscribes to the controller's event stream for real-time critical event detection with reconnection and buffering, and (3) a Prometheus metrics endpoint that exposes all collected telemetry for Grafana dashboards.

The UniFi local API exposes telemetry via `GET /api/s/{site}/stat/device` (all devices with radio tables, system stats), `GET /api/s/{site}/stat/sta` (active clients), `GET /api/s/{site}/stat/health` (site health), `GET /api/s/{site}/rest/networkconf` (VLAN/network config), `GET /api/s/{site}/stat/dpi` / `stat/stadpi` (DPI stats), and `GET /api/s/{site}/rest/rogueap` (rogue APs). All responses follow `{"data": [...], "meta": {"rc": "ok"}}` format. The WebSocket endpoint is at `wss://{host}/wss/s/{site}/events` for self-hosted and `wss://{host}/proxy/network/wss/s/{site}/events` for UDM/UniFi OS, requiring session cookies from the authenticated HTTP client.

For Prometheus metrics, `prom-client` is the de facto standard Node.js library. It supports all metric types (Gauge, Counter, Histogram), label-based dimensional metrics, custom registries, and exposes metrics as plain text via `registry.metrics()`. The project already uses axios with cookie jars, so the WebSocket client needs to extract cookies from the jar and pass them as headers when connecting via the `ws` library.

**Primary recommendation:** Build modular collectors per data domain (devices, clients, RF, IDS/IPS, DPI, firmware, VLANs, site health), a WebSocket event listener using `ws` with manual reconnect/backoff/buffering, a scheduler that orchestrates tiered polling intervals, and a Prometheus exporter using `prom-client` with labeled Gauges.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| COLL-01 | Agent polls all device types (gateways, switches, APs) for health, status, firmware, uptime | `GET /api/s/{site}/stat/device` returns all devices with type, model, state, uptime, firmware, system_stats, last_seen |
| COLL-02 | Agent polls connected client list with signal, connection type, bandwidth, AP association | `GET /api/s/{site}/stat/sta` returns active clients with rssi, signal, channel, tx_bytes, rx_bytes, ap_mac, network |
| COLL-03 | Agent collects RF environment data per AP: channel utilization, interference, noise floor, tx/rx rates | `stat/device` response includes `radio_table` and `radio_table_stats` arrays per AP with channel, tx_power, cu_total, cu_self_rx, cu_self_tx, satisfaction fields |
| COLL-04 | Agent detects rogue APs via RF scan data | `GET /api/s/{site}/rest/rogueap` with optional `within` parameter (hours); returns neighboring APs detected by managed APs |
| COLL-05 | Agent collects IDS/IPS events with severity, category, source/destination | `GET /api/s/{site}/stat/alarm` returns recent alarms; IDS/IPS events also arrive via WebSocket as `alert` events |
| COLL-06 | Agent collects DPI statistics by application and category per client | `POST /api/s/{site}/stat/stadpi` with `type: "by_app"` or `"by_cat"` and optional `macs` filter; also `stat/sitedpi` for site-level |
| COLL-07 | Agent checks firmware update availability for all managed devices | `stat/device` response includes `upgrade_to_firmware` field when updates are available; compare `version` vs `upgrade_to_firmware` |
| COLL-08 | Agent collects VLAN configuration and network topology | `GET /api/s/{site}/rest/networkconf` returns all network configurations including VLAN IDs, subnets, DHCP settings |
| COLL-09 | Agent collects site-level system health and resource utilization | `GET /api/s/{site}/stat/health` returns subsystem health (wan, wlan, lan, vpn) with status, num_sta, tx/rx bytes; `stat/sysinfo` for controller info |
| RT-01 | Agent subscribes to UniFi WebSocket event stream | `wss://{host}{apiPrefix}/wss/s/{site}/events` using session cookies; events arrive as JSON with `key` field indicating type |
| RT-02 | Agent triggers immediate analysis for critical events (device down, IDS alert) | Filter WebSocket events by `key`: `EVT_AP_Lost`, `EVT_SW_Lost`, `EVT_GW_Lost`, `EVT_IDS_*` trigger immediate processing |
| RT-03 | Agent runs scheduled comprehensive analysis at configurable intervals | Timer-based scheduler (setInterval or cron-like) with configurable interval, default 15 min |
| RT-04 | Agent reconnects WebSocket with exponential backoff | `ws` library with manual reconnect logic: initial 1s delay, 2x backoff, max 60s, jitter |
| RT-05 | Agent buffers events during brief disconnections and processes on reconnect | In-memory ring buffer with configurable max size; flush on reconnect; drop oldest if full |
| METR-01 | Prometheus /metrics endpoint exposing all collected telemetry | `prom-client` Registry with HTTP server on configurable port; `GET /metrics` returns text/plain Prometheus format |
| METR-02 | Metrics include device health, client counts, RF quality, bandwidth, alert counts | Gauges for device_up, client_count, channel_utilization, noise_floor, bandwidth_bytes, alert_count |
| METR-03 | Custom metric labels for device name, type, site, and AP radio | labelNames: ['device_name', 'device_mac', 'device_type', 'site', 'radio'] on all device metrics |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| ws | ^8.19.x | WebSocket client for UniFi event stream | De facto Node.js WebSocket library; supports custom headers for cookie auth; no dependencies; well-typed with @types/ws |
| prom-client | ^15.x | Prometheus metrics | The only serious Prometheus client for Node.js; supports all metric types, labels, custom registries, default Node.js metrics |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| @types/ws | ^8.x | TypeScript types for ws | Always (dev dependency) |

### Existing (from Phase 1)
| Library | Purpose | Phase 2 Usage |
|---------|---------|---------------|
| axios + cookie jar | HTTP client | Polling collectors use `UnifiClient.get()` for all stat/rest endpoints |
| better-sqlite3 | SQLite | Persist collected telemetry, device inventory, events |
| zod | Schema validation | Defensive parsing of all API responses with `.passthrough()` |
| pino | Logging | All collector/WebSocket/metrics components use child loggers |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| ws | websocket-ts | websocket-ts is browser-focused; ws is the Node.js standard with 30M+ weekly downloads |
| prom-client | @opentelemetry/sdk-metrics | OTel is heavier, more complex; prom-client is purpose-built for Prometheus and sufficient |
| Manual WebSocket reconnect | reconnecting-websocket | Third-party reconnect libs add dependency for ~30 lines of logic; manual gives full control over cookie refresh |
| setInterval scheduler | node-cron | Tiered intervals are simple enough for setInterval; no cron expressions needed |

**Installation:**
```bash
npm install ws prom-client
npm install -D @types/ws
```

## Architecture Patterns

### Recommended Project Structure
```
src/
├── collectors/
│   ├── types.ts             # Collector interfaces (Collector, CollectorResult)
│   ├── device-collector.ts  # Polls stat/device — device health, firmware, system stats
│   ├── client-collector.ts  # Polls stat/sta — connected clients, signal, bandwidth
│   ├── rf-collector.ts      # Extracts RF data from stat/device radio_table/radio_table_stats
│   ├── alarm-collector.ts   # Polls stat/alarm — IDS/IPS events, alerts
│   ├── dpi-collector.ts     # Polls stat/stadpi + stat/sitedpi — DPI stats
│   ├── rogue-collector.ts   # Polls rest/rogueap — rogue AP detection
│   ├── network-collector.ts # Polls rest/networkconf — VLAN topology
│   └── health-collector.ts  # Polls stat/health + stat/sysinfo — site health
├── websocket/
│   ├── listener.ts          # WebSocket client with reconnect, backoff, cookie auth
│   ├── event-buffer.ts      # Ring buffer for events during disconnection
│   └── event-router.ts      # Routes events to handlers by type/key
├── scheduler/
│   └── scheduler.ts         # Tiered interval orchestrator for collectors
├── metrics/
│   ├── registry.ts          # prom-client Registry setup, metric definitions
│   ├── server.ts            # HTTP server for /metrics endpoint
│   └── updater.ts           # Updates Prometheus gauges from collected data
├── pipeline/
│   └── pipeline.ts          # Orchestrates collectors -> persist -> metrics update
```

### Pattern 1: Collector Interface
**What:** Each data domain has a collector that fetches from the UniFi API, validates with Zod, and returns structured results.
**When to use:** Every polling data source.
**Example:**
```typescript
// Source: Project convention from Phase 1 patterns
interface Collector {
  readonly name: string;
  readonly intervalMs: number;
  collect(client: UnifiClient, site: string): Promise<CollectorResult>;
}

interface CollectorResult {
  timestamp: string;
  data: Record<string, unknown>[];
  metrics: MetricUpdate[];  // Pre-computed metric values for Prometheus
}
```

### Pattern 2: Tiered Polling Intervals
**What:** Different data types poll at different frequencies based on their volatility and cost.
**When to use:** Scheduler configuration.
**Example:**
```typescript
// Tiered intervals (configurable via YAML)
const TIERS = {
  fast:   30_000,   // 30s — device health, client list (volatile)
  medium: 120_000,  // 2min — RF stats, site health
  slow:   300_000,  // 5min — DPI stats, firmware checks, VLANs
  rare:   900_000,  // 15min — rogue AP scan, comprehensive analysis
};
```

### Pattern 3: WebSocket with Cookie Authentication
**What:** Extract session cookies from axios cookie jar and pass as headers when opening WebSocket.
**When to use:** Connecting to UniFi event stream.
**Example:**
```typescript
import WebSocket from 'ws';

function connectWebSocket(
  profile: ControllerProfile,
  host: string,
  cookieJar: CookieJar,
): WebSocket {
  const wsUrl = `wss://${host}:${profile.port}${profile.apiPrefix}/wss/s/default/events`;

  // Extract cookies from jar for WebSocket auth
  const cookies = cookieJar.getCookieStringSync(`https://${host}:${profile.port}`);

  return new WebSocket(wsUrl, {
    headers: { Cookie: cookies },
    rejectUnauthorized: false,  // Handle self-signed certs
  });
}
```

### Pattern 4: Prometheus Gauge with Labels
**What:** Define dimensional metrics with device/site labels for Grafana filtering.
**When to use:** All telemetry metrics.
**Example:**
```typescript
import { Registry, Gauge } from 'prom-client';

const registry = new Registry();

const deviceUp = new Gauge({
  name: 'unifi_device_up',
  help: 'Whether the device is online (1) or offline (0)',
  labelNames: ['device_name', 'device_mac', 'device_type', 'site'] as const,
  registers: [registry],
});

// Update from collector result
deviceUp.set(
  { device_name: 'AP-Living-Room', device_mac: 'aa:bb:cc:dd:ee:ff', device_type: 'uap', site: 'default' },
  1,
);
```

### Pattern 5: Event Buffer with Ring Buffer
**What:** Fixed-size in-memory buffer that stores WebSocket events during disconnections.
**When to use:** RT-05 — buffering events during brief disconnections.
**Example:**
```typescript
class EventBuffer<T> {
  private buffer: T[] = [];
  constructor(private maxSize: number = 1000) {}

  push(event: T): void {
    if (this.buffer.length >= this.maxSize) {
      this.buffer.shift(); // Drop oldest
    }
    this.buffer.push(event);
  }

  drain(): T[] {
    return this.buffer.splice(0);
  }

  get size(): number { return this.buffer.length; }
}
```

### Anti-Patterns to Avoid
- **Monolithic collector:** Do not put all API calls in one giant function. Each data domain is a separate collector module for testability and independent error handling.
- **Polling for real-time events:** Do not poll `stat/alarm` every few seconds for new events. Use WebSocket for real-time events and poll alarms only on slow interval for catch-up.
- **Unbounded event buffer:** Always cap the buffer size to prevent memory exhaustion on extended disconnections.
- **Blocking the event loop with SQLite:** Use BatchWriter from Phase 1 for all telemetry persistence. Never do individual INSERTs in a hot path.
- **Global Prometheus registry:** Use a custom Registry instance, not the default global one. This prevents metric conflicts and makes testing easier.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Prometheus text format | Custom text serialization | prom-client Registry.metrics() | Prometheus text format has subtle rules (escaping, timestamp format, TYPE/HELP lines) |
| WebSocket protocol | Raw TCP socket handling | ws library | WebSocket frame parsing, ping/pong, close handshakes are error-prone |
| HTTP server for /metrics | Full Express/Fastify app | Node.js `http.createServer` | Single endpoint does not justify a framework; raw http module is sufficient |
| Cron-like scheduling | Custom cron parser | setInterval with tiered config | Simple interval-based scheduling; no need for cron expression complexity |

**Key insight:** The collector logic and event routing are where custom code adds value. Transport (WebSocket, HTTP, Prometheus format) should use proven libraries.

## Common Pitfalls

### Pitfall 1: WebSocket Authentication Expiry
**What goes wrong:** WebSocket connects fine initially but silently disconnects when the HTTP session expires, and the reconnection attempt fails because cookies are stale.
**Why it happens:** UniFi sessions expire; the WebSocket uses the same session cookies as HTTP but does not benefit from the axios interceptor that auto-refreshes on 401.
**How to avoid:** Before each WebSocket reconnect attempt, call `UnifiClient.get('stat/health')` (or equivalent lightweight endpoint) to trigger the auth interceptor and refresh the session, THEN extract fresh cookies for the WebSocket connection.
**Warning signs:** WebSocket reconnects fail repeatedly with 401 or immediate close after open.

### Pitfall 2: UniFi API Response Schema Drift
**What goes wrong:** A firmware update changes the shape of `stat/device` responses, breaking collectors.
**Why it happens:** The API is undocumented; Ubiquiti changes it without notice.
**How to avoid:** Use Zod schemas with `.passthrough()` (already established in Phase 1). Parse defensively: extract only the fields you need, ignore unknowns. Log `.warn` for unexpected shapes but do not crash.
**Warning signs:** Sudden increase in Zod validation errors after controller firmware update.

### Pitfall 3: Metric Cardinality Explosion
**What goes wrong:** Using client MAC addresses as Prometheus labels creates thousands of time series that overwhelm Prometheus storage.
**Why it happens:** Clients come and go; each unique label combination creates a permanent time series.
**How to avoid:** Use device-level labels (device_name, device_mac, device_type, site, radio) but NOT client-level labels. Aggregate client data per-AP or per-site for Prometheus. Per-client detail stays in SQLite only.
**Warning signs:** Prometheus scrape duration increases, memory usage grows linearly with client count.

### Pitfall 4: Race Between Collectors and WebSocket Events
**What goes wrong:** A collector fetches stale data and overwrites a more recent value that came via WebSocket.
**Why it happens:** Collectors and WebSocket events update the same device/client records concurrently.
**How to avoid:** Use timestamps on all data. When persisting, use `INSERT OR REPLACE` with timestamp comparison or simply allow the poller to be the source of truth for device state while WebSocket triggers event-driven actions (alerts) without overwriting polled data.
**Warning signs:** Device status flickers between states in Grafana dashboards.

### Pitfall 5: Cookie Jar Access for WebSocket
**What goes wrong:** Cannot extract cookies from the tough-cookie jar to pass as WebSocket headers.
**Why it happens:** Cookie jar APIs are async by default; `getCookieStringSync` may not be available in all versions.
**How to avoid:** Use `tough-cookie` v6 which supports sync API. The project already uses tough-cookie v6. Call `jar.getCookieStringSync(url)` to extract cookies synchronously for WebSocket headers.
**Warning signs:** WebSocket connects with empty Cookie header; immediate 401 disconnect.

### Pitfall 6: SQLite Schema Changes for New Data Types
**What goes wrong:** Phase 2 needs new tables/columns for IDS events, DPI data, network config, etc., but the Phase 1 schema only has generic `telemetry_raw` and `devices`.
**Why it happens:** Phase 1 created a generic schema; Phase 2 collects domain-specific data.
**How to avoid:** Add new tables for each data domain (events, dpi_stats, network_config, rogue_aps) rather than cramming everything into `telemetry_raw`. The `telemetry_raw` table remains for numeric time-series metrics; structured data gets its own tables.
**Warning signs:** Overloading the `metric` column with complex prefixes to distinguish data types.

## Code Examples

### UniFi API Endpoint Map (verified from community docs)

```typescript
// Source: ubntwiki.com/products/software/unifi-controller/api + uchkunrakhimow/unifi-best-practices
// All paths are relative to the site prefix: /api/s/{site}/ (appended by buildApiPath)

export const COLLECTION_ENDPOINTS = {
  // Device health, firmware, system stats (COLL-01, COLL-03, COLL-07)
  devices: '/stat/device',

  // Active connected clients (COLL-02)
  clients: '/stat/sta',

  // All clients including historical
  allClients: '/stat/alluser',

  // Rogue AP detection (COLL-04)
  rogueAps: '/rest/rogueap',

  // IDS/IPS events and alarms (COLL-05)
  alarms: '/stat/alarm',

  // Site-level DPI stats (COLL-06)
  siteDpi: '/stat/sitedpi',

  // Per-client DPI stats (COLL-06)
  clientDpi: '/stat/stadpi',

  // Network/VLAN configuration (COLL-08)
  networkConf: '/rest/networkconf',

  // Site health overview (COLL-09)
  health: '/stat/health',

  // Controller system info (COLL-09)
  sysinfo: '/stat/sysinfo',
} as const;
```

### WebSocket Event Key Patterns

```typescript
// Source: Community reverse engineering — oznu/unifi-events + uchkunrakhimow/unifi-best-practices
// Events arrive as JSON: { "meta": { "message": "...", "rc": "ok" }, "data": [...] }
// Each data item has a "key" field indicating the event type

export const CRITICAL_EVENT_KEYS = [
  'EVT_AP_Lost',          // AP went offline
  'EVT_AP_PossibleInterference', // RF interference detected
  'EVT_SW_Lost',          // Switch went offline
  'EVT_GW_Lost',          // Gateway went offline
  'EVT_IDS_IpSpoofing',  // IDS: IP spoofing
  'EVT_IDS_DstPortScan',  // IDS: destination port scan
  'EVT_IDS_SrcPortScan',  // IDS: source port scan
] as const;

export const INFORMATIONAL_EVENT_KEYS = [
  'EVT_AP_Connected',     // AP came online
  'EVT_SW_Connected',     // Switch came online
  'EVT_AP_Upgraded',      // AP firmware upgraded
  'EVT_SW_Upgraded',      // Switch firmware upgraded
  'EVT_LAN_ClientNew',    // New client connected
] as const;
```

### Prometheus Metric Definitions

```typescript
// Source: prom-client documentation + Prometheus naming conventions
import { Registry, Gauge, Counter } from 'prom-client';

const DEVICE_LABELS = ['device_name', 'device_mac', 'device_type', 'site'] as const;
const RADIO_LABELS = [...DEVICE_LABELS, 'radio'] as const;

export function createMetrics(registry: Registry) {
  return {
    // Device health
    deviceUp: new Gauge({
      name: 'unifi_device_up',
      help: 'Device online status (1=up, 0=down)',
      labelNames: DEVICE_LABELS,
      registers: [registry],
    }),
    deviceUptime: new Gauge({
      name: 'unifi_device_uptime_seconds',
      help: 'Device uptime in seconds',
      labelNames: DEVICE_LABELS,
      registers: [registry],
    }),

    // Client counts
    clientCount: new Gauge({
      name: 'unifi_clients_total',
      help: 'Number of connected clients',
      labelNames: ['site', 'device_name', 'device_mac'] as const,
      registers: [registry],
    }),

    // RF quality
    channelUtilization: new Gauge({
      name: 'unifi_radio_channel_utilization_ratio',
      help: 'Channel utilization ratio (0-1)',
      labelNames: RADIO_LABELS,
      registers: [registry],
    }),
    satisfaction: new Gauge({
      name: 'unifi_radio_satisfaction_ratio',
      help: 'Client satisfaction ratio (0-1)',
      labelNames: RADIO_LABELS,
      registers: [registry],
    }),

    // Bandwidth
    txBytes: new Gauge({
      name: 'unifi_device_tx_bytes_total',
      help: 'Total transmitted bytes',
      labelNames: DEVICE_LABELS,
      registers: [registry],
    }),
    rxBytes: new Gauge({
      name: 'unifi_device_rx_bytes_total',
      help: 'Total received bytes',
      labelNames: DEVICE_LABELS,
      registers: [registry],
    }),

    // Alerts
    alertCount: new Counter({
      name: 'unifi_alerts_total',
      help: 'Total alert count by category',
      labelNames: ['site', 'category', 'severity'] as const,
      registers: [registry],
    }),
  };
}
```

### Tiered Scheduler Pattern

```typescript
// Orchestrates collectors at different intervals
interface ScheduledCollector {
  collector: Collector;
  intervalMs: number;
  timer?: ReturnType<typeof setInterval>;
  lastRun?: string;
}

function startScheduler(
  collectors: ScheduledCollector[],
  client: UnifiClient,
  site: string,
  onResult: (name: string, result: CollectorResult) => void,
): () => void {
  for (const sc of collectors) {
    const run = async () => {
      try {
        const result = await sc.collector.collect(client, site);
        sc.lastRun = result.timestamp;
        onResult(sc.collector.name, result);
      } catch (err) {
        // Log error but don't stop scheduler
      }
    };

    // Run immediately, then on interval
    run();
    sc.timer = setInterval(run, sc.intervalMs);
  }

  // Return cleanup function
  return () => collectors.forEach(sc => sc.timer && clearInterval(sc.timer));
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| node-unifi for API access | Custom client with axios (Phase 1 decision) | 2026-03-08 | Full control over auth, CSRF, reconnection; no stale dependency risk |
| Global prom-client registry | Custom Registry per component | prom-client v14+ | Better isolation, testability, no metric conflicts |
| Express for /metrics endpoint | Raw http.createServer | Always valid for single-endpoint | No framework dependency for one route |
| Polling for all events | WebSocket + tiered polling hybrid | UniFi controller WebSocket support | Real-time for critical events, polling for comprehensive snapshots |

**Deprecated/outdated:**
- `unifi-events` npm package: Archived July 2022, do not use
- `node-unifi` WebSocket: Relies on EventEmitter2 internally; the project builds its own WebSocket client for full control

## Open Questions

1. **Exact `radio_table_stats` field names**
   - What we know: Fields like `cu_total`, `cu_self_rx`, `cu_self_tx`, `satisfaction`, `channel`, `tx_power` exist based on community reports
   - What's unclear: Exact field names may vary by firmware version and device model
   - Recommendation: Use `.passthrough()` Zod schemas; log the full response on first collection to discover available fields; build collector defensively

2. **IDS/IPS event detail fields via WebSocket**
   - What we know: IDS events arrive with `EVT_IDS_*` keys and contain source/destination IPs
   - What's unclear: Complete schema of IDS event payloads (severity mapping, category taxonomy)
   - Recommendation: Parse defensively with Zod; collect raw JSON; refine schema after observing real events

3. **DPI stats API method (GET vs POST)**
   - What we know: `stat/stadpi` and `stat/sitedpi` accept `type` parameter ("by_app" or "by_cat")
   - What's unclear: Whether this is a GET query param or POST body on UDM vs self-hosted
   - Recommendation: Try POST first (most community docs show POST), fall back to GET

4. **WebSocket event format for UDM vs self-hosted**
   - What we know: WebSocket path differs (UDM has `/proxy/network` prefix); event format appears consistent
   - What's unclear: Whether there are event format differences between controller types
   - Recommendation: Handle both paths using existing `ControllerProfile.apiPrefix`; parse events generically

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 4.0.18 |
| Config file | vitest.config.ts |
| Quick run command | `npx vitest run --reporter=verbose` |
| Full suite command | `npx vitest run --reporter=verbose` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| COLL-01 | Device collector fetches and parses stat/device | unit | `npx vitest run src/collectors/__tests__/device-collector.test.ts -x` | No - Wave 0 |
| COLL-02 | Client collector fetches and parses stat/sta | unit | `npx vitest run src/collectors/__tests__/client-collector.test.ts -x` | No - Wave 0 |
| COLL-03 | RF collector extracts radio_table data | unit | `npx vitest run src/collectors/__tests__/rf-collector.test.ts -x` | No - Wave 0 |
| COLL-04 | Rogue collector fetches rest/rogueap | unit | `npx vitest run src/collectors/__tests__/rogue-collector.test.ts -x` | No - Wave 0 |
| COLL-05 | Alarm collector fetches stat/alarm | unit | `npx vitest run src/collectors/__tests__/alarm-collector.test.ts -x` | No - Wave 0 |
| COLL-06 | DPI collector fetches stadpi/sitedpi | unit | `npx vitest run src/collectors/__tests__/dpi-collector.test.ts -x` | No - Wave 0 |
| COLL-07 | Device collector identifies firmware updates | unit | `npx vitest run src/collectors/__tests__/device-collector.test.ts -x` | No - Wave 0 |
| COLL-08 | Network collector fetches rest/networkconf | unit | `npx vitest run src/collectors/__tests__/network-collector.test.ts -x` | No - Wave 0 |
| COLL-09 | Health collector fetches stat/health + stat/sysinfo | unit | `npx vitest run src/collectors/__tests__/health-collector.test.ts -x` | No - Wave 0 |
| RT-01 | WebSocket listener connects and receives events | unit | `npx vitest run src/websocket/__tests__/listener.test.ts -x` | No - Wave 0 |
| RT-02 | Event router triggers handlers for critical events | unit | `npx vitest run src/websocket/__tests__/event-router.test.ts -x` | No - Wave 0 |
| RT-03 | Scheduler runs at configurable intervals | unit | `npx vitest run src/scheduler/__tests__/scheduler.test.ts -x` | No - Wave 0 |
| RT-04 | WebSocket reconnects with exponential backoff | unit | `npx vitest run src/websocket/__tests__/listener.test.ts -x` | No - Wave 0 |
| RT-05 | Event buffer stores and drains events | unit | `npx vitest run src/websocket/__tests__/event-buffer.test.ts -x` | No - Wave 0 |
| METR-01 | Metrics endpoint returns Prometheus format | unit | `npx vitest run src/metrics/__tests__/server.test.ts -x` | No - Wave 0 |
| METR-02 | All metric types populated from collector data | unit | `npx vitest run src/metrics/__tests__/updater.test.ts -x` | No - Wave 0 |
| METR-03 | Metrics have correct labels | unit | `npx vitest run src/metrics/__tests__/registry.test.ts -x` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run --reporter=verbose`
- **Per wave merge:** `npx vitest run --reporter=verbose`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `src/collectors/__tests__/` — all collector test files (mock UniFi API responses, verify Zod parsing + metric extraction)
- [ ] `src/websocket/__tests__/` — WebSocket listener, event buffer, event router tests (mock ws)
- [ ] `src/scheduler/__tests__/` — scheduler tests (fake timers)
- [ ] `src/metrics/__tests__/` — metrics registry, server, updater tests (verify Prometheus output format)

## Sources

### Primary (HIGH confidence)
- [Ubiquiti Community Wiki - UniFi Controller API](https://ubntwiki.com/products/software/unifi-controller/api) - Comprehensive endpoint listing, response formats, query parameters
- [unifi-best-practices GitHub](https://github.com/uchkunrakhimow/unifi-best-practices) - API endpoint docs, auth patterns, WebSocket events, code examples
- [prom-client GitHub](https://github.com/siimon/prom-client) - Prometheus client API, Registry, Gauge/Counter/Histogram usage
- [ws GitHub](https://github.com/websockets/ws) - WebSocket client API, custom headers support

### Secondary (MEDIUM confidence)
- [oznu/unifi-events GitHub](https://github.com/oznu/unifi-events) - WebSocket event types and EventEmitter patterns (archived July 2022, patterns still valid)
- [node-unifi GitHub](https://github.com/jens-maus/node-unifi) - API method coverage reference, WebSocket listen implementation
- [NickWaterton/Unifi-websocket-interface](https://github.com/NickWaterton/Unifi-websocket-interface) - WebSocket endpoint paths for UDM vs self-hosted

### Tertiary (LOW confidence)
- Device response field names (radio_table, system_stats internals) — based on community reports, may vary by firmware version. Needs validation against live controller.
- IDS/IPS event payload structure — inferred from event key naming patterns. Needs validation against real events.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - ws and prom-client are well-established, documented, widely used
- Architecture: HIGH - Collector pattern, tiered polling, WebSocket with reconnect are proven patterns
- API endpoints: MEDIUM - Community-documented, verified across multiple sources, but undocumented API may change
- Response field names: LOW-MEDIUM - Based on community reverse engineering; exact fields need live validation
- Pitfalls: HIGH - Cookie auth for WebSocket, cardinality explosion, schema drift are well-known issues

**Research date:** 2026-03-08
**Valid until:** 2026-04-07 (30 days - API is stable but undocumented)
