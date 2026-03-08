# Phase 1: Foundation - Research

**Researched:** 2026-03-08
**Domain:** UniFi API authentication, SQLite persistence, YAML configuration, TypeScript project scaffolding
**Confidence:** MEDIUM-HIGH

## Summary

Phase 1 establishes the three foundational pillars of UniFi Sentinel: (1) authenticated, resilient connectivity to UniFi controllers, (2) SQLite-based persistence with WAL mode, write batching, and tiered data retention, and (3) externalized YAML configuration with structured logging. The UniFi local API is undocumented by Ubiquiti (the official API is cloud-only via Site Manager), so we rely on community-reverse-engineered endpoints. The critical complexity lies in handling the authentication differences between UDM/UDR devices (UniFi OS) and self-hosted controllers -- different login endpoints, different API path prefixes, different ports, and CSRF token handling.

The `node-unifi` library (v2.5.1) is the most established community library but its npm release is 2 years stale. The `unifi-client` library is TypeScript-native and more actively maintained but has experimental WebSocket support. Given the project's need for defensive parsing (Zod), full control over reconnection logic, and long-term maintainability, the recommendation is to build a thin custom HTTP client using `axios` with the well-documented API patterns, rather than depending on either community library. This avoids inheriting staleness risk and gives full control over session management, CSRF handling, and reconnection -- all core Phase 1 requirements.

**Primary recommendation:** Build a custom UniFi API client with axios, using Zod for response validation, better-sqlite3 for persistence, pino for logging, and js-yaml for configuration.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| AUTH-01 | Agent authenticates to UDM/UDR via local REST API (cookie-based with CSRF tokens) | UDM login at `/api/auth/login`, self-hosted at `/api/login`; cookie + X-CSRF-Token header pattern documented |
| AUTH-02 | Agent auto-detects controller type (UDM vs self-hosted) | Detection via `GET /status` (no auth needed) or probing login endpoints; UDM uses `/proxy/network` prefix |
| AUTH-03 | Agent automatically refreshes expired sessions | Re-login on 401 response; store credentials in memory for automatic re-authentication |
| AUTH-04 | Agent reconnects after network interruptions or controller reboots | Exponential backoff retry pattern; health-check via `GET /status` endpoint |
| AUTH-05 | Agent handles self-signed TLS certificates | axios `httpsAgent` with `rejectUnauthorized: false`; configurable per-deployment |
| PERS-01 | All telemetry stored in SQLite with WAL mode | better-sqlite3 `db.pragma('journal_mode = WAL')` at database creation |
| PERS-02 | Agent memory persisted in SQLite | Schema design for baselines, recommendations, anomalies tables |
| PERS-03 | Configurable data retention periods per data type | Per-table retention config in YAML; periodic cleanup job |
| PERS-04 | Automatic downsampling of old telemetry (5-min to hourly to daily) | Scheduled aggregation job; summary tables for hourly/daily rollups |
| PERS-05 | Write batching to minimize disk I/O | better-sqlite3 `db.transaction()` wrapping batch inserts; 50x faster than individual writes |
| OPS-01 | All configuration via YAML file with sensible defaults | js-yaml parsing with Zod schema validation; deep-merge with defaults |
| OPS-05 | Credentials from environment variables | `process.env` for UNIFI_USERNAME, UNIFI_PASSWORD; never in config file |
| OPS-06 | Structured logging with configurable levels | pino with JSON output; log level from config; pino-pretty for development |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| better-sqlite3 | ^11.x | SQLite database access | Synchronous API (simpler, faster), WAL mode support, built-in transaction batching, 50x faster batch writes vs async alternatives |
| axios | ^1.7.x | HTTP client for UniFi API | Cookie jar support, interceptors for auth refresh, configurable HTTPS agent for self-signed certs |
| zod | ^3.23.x | Schema validation | Defensive parsing of undocumented UniFi API responses; runtime type safety |
| pino | ^9.x | Structured logging | Fastest Node.js logger, JSON output by default, child loggers for component context |
| js-yaml | ^4.1.x | YAML config parsing | Most widely used, YAML 1.2 support, well-typed with @types/js-yaml |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| pino-pretty | ^13.x | Human-readable log output | Development only (never production) |
| @types/better-sqlite3 | ^7.x | TypeScript types for better-sqlite3 | Always (dev dependency) |
| @types/js-yaml | ^4.x | TypeScript types for js-yaml | Always (dev dependency) |
| tough-cookie | ^5.x | Cookie jar for axios | Managing session cookies across requests |
| axios-cookiejar-support | ^5.x | Cookie jar integration for axios | Automatic cookie persistence for UniFi sessions |
| tsx | ^4.x | TypeScript execution | Development runner, scripts |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Custom API client | node-unifi (v2.5.1) | npm release 2 years stale; JS-only; limited reconnection control; STATE.md flags this risk |
| Custom API client | unifi-client | TypeScript-native but WebSocket is experimental; less control over auth flow |
| better-sqlite3 | node:sqlite (built-in) | Node.js built-in SQLite is very new (experimental in Node 22); not production-ready |
| js-yaml | yaml (eemeli) | Either works; js-yaml has larger ecosystem, more proven |
| pino | winston | Winston is slower and heavier; pino is the performance standard |
| axios | node-fetch / undici | axios has better cookie jar support, interceptors for auth refresh patterns |

**Installation:**
```bash
npm install better-sqlite3 axios zod pino js-yaml tough-cookie axios-cookiejar-support
npm install -D typescript @types/node @types/better-sqlite3 @types/js-yaml pino-pretty tsx vitest
```

## Architecture Patterns

### Recommended Project Structure
```
src/
├── config/
│   ├── schema.ts          # Zod schema for config validation
│   ├── loader.ts          # YAML loading + env var merging + defaults
│   └── defaults.ts        # Default configuration values
├── unifi/
│   ├── client.ts          # Core HTTP client (axios + cookie jar)
│   ├── auth.ts            # Login, session refresh, CSRF management
│   ├── detector.ts        # Controller type auto-detection (UDM vs self-hosted)
│   ├── endpoints.ts       # API path builders (with/without /proxy/network)
│   └── types.ts           # Zod schemas for API responses
├── db/
│   ├── connection.ts      # Database initialization, WAL mode, pragmas
│   ├── schema.ts          # Table creation / migration
│   ├── batch-writer.ts    # Write batching with configurable flush intervals
│   ├── retention.ts       # Data cleanup by age per table
│   └── downsampler.ts     # Aggregation from raw -> hourly -> daily
├── logging/
│   └── logger.ts          # Pino setup with configurable levels
├── index.ts               # Application entry point
└── types.ts               # Shared type definitions
config/
└── sentinel.example.yaml  # Example configuration file
```

### Pattern 1: Controller Type Auto-Detection
**What:** Probe the UniFi controller to determine if it is UniFi OS (UDM/UDR) or self-hosted, then configure API paths accordingly.
**When to use:** On every fresh connection or reconnection.
**Example:**
```typescript
// Source: Community wiki + community library patterns
interface ControllerProfile {
  type: 'unifi-os' | 'self-hosted';
  loginPath: string;
  apiPrefix: string;
  port: number;
}

const PROFILES: Record<string, ControllerProfile> = {
  'unifi-os': {
    type: 'unifi-os',
    loginPath: '/api/auth/login',
    apiPrefix: '/proxy/network',
    port: 443,
  },
  'self-hosted': {
    type: 'self-hosted',
    loginPath: '/api/login',
    apiPrefix: '',
    port: 8443,
  },
};

async function detectControllerType(host: string): Promise<ControllerProfile> {
  // Try UDM-style auth endpoint first (more common target hardware)
  try {
    const res = await axios.get(`https://${host}:443/api/users/self`, {
      validateStatus: (s) => s === 401 || s === 200,
      httpsAgent: new https.Agent({ rejectUnauthorized: false }),
    });
    if (res.status === 401) return PROFILES['unifi-os'];
  } catch { /* fall through */ }

  // Try self-hosted
  try {
    const res = await axios.get(`https://${host}:8443/status`, {
      httpsAgent: new https.Agent({ rejectUnauthorized: false }),
    });
    if (res.status === 200) return PROFILES['self-hosted'];
  } catch { /* fall through */ }

  throw new Error(`Cannot detect controller type at ${host}`);
}
```

### Pattern 2: Cookie-Based Auth with CSRF Token
**What:** Authenticate, extract session cookie and CSRF token, attach both to all subsequent requests.
**When to use:** Every authentication and session refresh.
**Example:**
```typescript
// Source: Community wiki (ubntwiki.com/products/software/unifi-controller/api)
import axios from 'axios';
import { wrapper } from 'axios-cookiejar-support';
import { CookieJar } from 'tough-cookie';

interface AuthState {
  csrfToken: string | null;
  authenticated: boolean;
}

async function login(
  client: AxiosInstance,
  profile: ControllerProfile,
  username: string,
  password: string,
): Promise<AuthState> {
  const url = `${profile.loginPath}`;
  const res = await client.post(url, { username, password });

  // Extract CSRF token from response headers (UDM only)
  const csrfToken =
    res.headers['x-updated-csrf-token'] ||
    res.headers['x-csrf-token'] ||
    null;

  if (csrfToken) {
    client.defaults.headers.common['X-CSRF-Token'] = csrfToken;
  }

  return { csrfToken, authenticated: true };
}
```

### Pattern 3: Automatic Session Refresh via Axios Interceptor
**What:** Intercept 401 responses, re-login transparently, retry the failed request.
**When to use:** Always -- handles token expiry without caller awareness.
**Example:**
```typescript
// Source: Standard axios interceptor pattern
client.interceptors.response.use(
  (response) => {
    // Update CSRF token if rotated
    const newToken = response.headers['x-updated-csrf-token'];
    if (newToken) {
      client.defaults.headers.common['X-CSRF-Token'] = newToken;
    }
    return response;
  },
  async (error) => {
    const originalRequest = error.config;
    if (error.response?.status === 401 && !originalRequest._retried) {
      originalRequest._retried = true;
      await login(client, profile, username, password);
      return client(originalRequest);
    }
    return Promise.reject(error);
  },
);
```

### Pattern 4: Write Batching with Flush Timer
**What:** Buffer writes in memory, flush to SQLite in a single transaction on interval or buffer-full.
**When to use:** All telemetry inserts to minimize SD card / SSD I/O.
**Example:**
```typescript
// Source: better-sqlite3 transaction API
class BatchWriter<T> {
  private buffer: T[] = [];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private db: Database,
    private insertStmt: Statement,
    private batchSize: number = 100,
    private flushIntervalMs: number = 5000,
  ) {
    this.timer = setInterval(() => this.flush(), flushIntervalMs);
  }

  add(item: T): void {
    this.buffer.push(item);
    if (this.buffer.length >= this.batchSize) {
      this.flush();
    }
  }

  flush(): void {
    if (this.buffer.length === 0) return;
    const items = this.buffer.splice(0);
    const insertMany = this.db.transaction((rows: T[]) => {
      for (const row of rows) {
        this.insertStmt.run(row);
      }
    });
    insertMany(items);
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    this.flush();
  }
}
```

### Pattern 5: Tiered Downsampling
**What:** Periodically aggregate raw data into hourly and daily summary tables, then purge raw data beyond retention window.
**When to use:** Scheduled job (e.g., hourly).
**Example:**
```typescript
// Downsampling strategy:
// Raw data (5-min intervals) -> kept for N days (configurable, default 7)
// Hourly aggregates -> kept for N days (configurable, default 90)
// Daily aggregates -> kept for N days (configurable, default 365)

const downsampleToHourly = db.transaction(() => {
  db.exec(`
    INSERT OR REPLACE INTO telemetry_hourly (device_mac, metric, hour, avg_value, min_value, max_value, sample_count)
    SELECT device_mac, metric,
           strftime('%Y-%m-%d %H:00:00', timestamp) as hour,
           AVG(value), MIN(value), MAX(value), COUNT(*)
    FROM telemetry_raw
    WHERE timestamp < datetime('now', '-${retentionDays} days')
      AND NOT EXISTS (
        SELECT 1 FROM telemetry_hourly h
        WHERE h.device_mac = telemetry_raw.device_mac
          AND h.metric = telemetry_raw.metric
          AND h.hour = strftime('%Y-%m-%d %H:00:00', telemetry_raw.timestamp)
      )
    GROUP BY device_mac, metric, hour
  `);

  db.exec(`
    DELETE FROM telemetry_raw
    WHERE timestamp < datetime('now', '-${retentionDays} days')
  `);
});
```

### Anti-Patterns to Avoid
- **Disabling TLS globally via NODE_TLS_REJECT_UNAUTHORIZED=0:** This affects ALL connections including outbound API calls to Anthropic. Use a per-request `httpsAgent` with `rejectUnauthorized: false` scoped only to the UniFi controller connection.
- **Storing credentials in the YAML config file:** Always use environment variables for UNIFI_USERNAME, UNIFI_PASSWORD. Config file should reference that credentials come from env vars.
- **Individual INSERT statements without transactions:** Each write is its own transaction in SQLite; 1000 individual inserts take ~500ms vs ~10ms in a single transaction.
- **Polling for session expiry:** Use axios response interceptors to detect 401 and re-authenticate transparently. Do not implement timers to pre-emptively refresh sessions.
- **Hardcoding API paths:** Always derive paths from the detected controller profile. UDM needs `/proxy/network` prefix, self-hosted does not.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| HTTP cookie management | Custom cookie parsing/storage | tough-cookie + axios-cookiejar-support | Cookie spec is complex (domain, path, expiry, secure flags); libraries handle edge cases |
| YAML parsing | Custom parser | js-yaml | YAML spec is large and subtle; anchors, aliases, multiline strings all need handling |
| JSON structured logging | Custom log formatter | pino | Performance-critical; pino uses C++ bindings and worker threads for async I/O |
| SQLite connection management | Custom pooling | better-sqlite3 (single connection) | SQLite is single-writer; better-sqlite3's synchronous API is the correct model |
| Config validation | Manual if-checks | Zod schemas | Zod gives you TypeScript types AND runtime validation from a single definition |

**Key insight:** The UniFi API itself is the "hand-roll" risk in this phase. Community libraries exist but are stale or incomplete. Building a thin, focused client with axios (handling only the auth patterns we need) is safer than depending on a library that may not handle new firmware changes.

## Common Pitfalls

### Pitfall 1: CSRF Token Rotation
**What goes wrong:** UDM controllers return `X-Updated-CSRF-Token` headers on some responses, rotating the token. If you only capture the token at login, subsequent POST/PUT/DELETE requests fail with 403.
**Why it happens:** UniFi OS rotates CSRF tokens as a security measure.
**How to avoid:** Install an axios response interceptor that checks every response for `X-Updated-CSRF-Token` and updates the stored token.
**Warning signs:** Intermittent 403 errors on POST requests that worked moments earlier.

### Pitfall 2: Self-Signed Certificate Scope
**What goes wrong:** Setting `NODE_TLS_REJECT_UNAUTHORIZED=0` disables TLS verification for ALL outbound connections, including Anthropic API calls in later phases.
**Why it happens:** Developers use the environment variable as a quick fix for self-signed certs.
**How to avoid:** Create a dedicated `https.Agent({ rejectUnauthorized: false })` and attach it only to the axios instance that talks to the UniFi controller.
**Warning signs:** Security warnings in production, or TLS errors when the env var is not set.

### Pitfall 3: SQLite WAL Mode on Network Filesystems
**What goes wrong:** WAL mode does not work on network filesystems (NFS, SMB). The database file must be on a local filesystem.
**Why it happens:** WAL uses shared-memory mapping that requires local filesystem semantics.
**How to avoid:** Document that the database path must be a local filesystem path. Validate this at startup if possible.
**Warning signs:** "database is locked" errors, corruption, or WAL file not being created.

### Pitfall 4: UniFi API Response Shape Changes
**What goes wrong:** Firmware updates change the shape of API responses without warning. If you rely on TypeScript interfaces alone (compile-time only), runtime crashes occur on shape mismatches.
**Why it happens:** The UniFi local API is undocumented and Ubiquiti makes no stability guarantees.
**How to avoid:** Use Zod schemas with `.safeParse()` for all API responses. Log warnings for unexpected shapes but do not crash -- degrade gracefully.
**Warning signs:** Sudden undefined values after a controller firmware update.

### Pitfall 5: SD Card Write Amplification
**What goes wrong:** Frequent small writes to SQLite on a Raspberry Pi's SD card cause premature card failure.
**Why it happens:** Each write triggers WAL flushes and filesystem journaling, amplifying actual writes.
**How to avoid:** Write batching (Pattern 4 above), longer flush intervals (5-10 seconds), and WAL checkpoint tuning (`PRAGMA wal_autocheckpoint`).
**Warning signs:** Slow write performance, increasing I/O wait times.

### Pitfall 6: Port Confusion Between Controller Types
**What goes wrong:** Connecting to port 443 on a self-hosted controller, or port 8443 on a UDM, results in connection refused or TLS errors.
**Why it happens:** UDM uses port 443, self-hosted uses port 8443 by default, and UniFi OS Server uses port 11443.
**How to avoid:** Auto-detection should try ports in order, or allow explicit port configuration in YAML.
**Warning signs:** ECONNREFUSED or TLS handshake failures during initial connection.

## Code Examples

### Configuration Schema with Zod
```typescript
// Source: Zod documentation + project requirements
import { z } from 'zod';

export const SentinelConfigSchema = z.object({
  unifi: z.object({
    host: z.string().min(1),
    port: z.number().int().positive().optional(), // Auto-detected if omitted
    site: z.string().default('default'),
    verify_ssl: z.boolean().default(false), // Default false for local self-signed certs
  }),
  database: z.object({
    path: z.string().default('./data/sentinel.db'),
    wal_mode: z.boolean().default(true),
    batch_size: z.number().int().positive().default(100),
    flush_interval_ms: z.number().int().positive().default(5000),
    retention: z.object({
      raw_days: z.number().int().positive().default(7),
      hourly_days: z.number().int().positive().default(90),
      daily_days: z.number().int().positive().default(365),
    }).default({}),
  }).default({}),
  logging: z.object({
    level: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
    pretty: z.boolean().default(false), // Only for development
  }).default({}),
});

export type SentinelConfig = z.infer<typeof SentinelConfigSchema>;
```

### Database Initialization
```typescript
// Source: better-sqlite3 documentation
import Database from 'better-sqlite3';

function initDatabase(dbPath: string, walMode: boolean): Database.Database {
  const db = new Database(dbPath);

  if (walMode) {
    db.pragma('journal_mode = WAL');
  }

  // Performance pragmas for Raspberry Pi / SD card
  db.pragma('synchronous = NORMAL');     // Safe with WAL mode
  db.pragma('cache_size = -64000');       // 64MB cache
  db.pragma('temp_store = MEMORY');       // Temp tables in memory
  db.pragma('mmap_size = 268435456');     // 256MB memory-mapped I/O
  db.pragma('wal_autocheckpoint = 1000'); // Checkpoint every 1000 pages

  return db;
}
```

### Config Loading with Environment Variable Merge
```typescript
// Source: Standard pattern for YAML + env var configuration
import yaml from 'js-yaml';
import fs from 'node:fs';

function loadConfig(configPath: string): SentinelConfig {
  let rawConfig: Record<string, unknown> = {};

  if (fs.existsSync(configPath)) {
    const fileContent = fs.readFileSync(configPath, 'utf-8');
    rawConfig = yaml.load(fileContent) as Record<string, unknown>;
  }

  // Validate and apply defaults
  const config = SentinelConfigSchema.parse(rawConfig);

  return config;
}

function getCredentials(): { username: string; password: string } {
  const username = process.env.UNIFI_USERNAME;
  const password = process.env.UNIFI_PASSWORD;

  if (!username || !password) {
    throw new Error(
      'UNIFI_USERNAME and UNIFI_PASSWORD environment variables are required'
    );
  }

  return { username, password };
}
```

### Pino Logger Setup
```typescript
// Source: Pino documentation
import pino from 'pino';

function createLogger(level: string, pretty: boolean): pino.Logger {
  const options: pino.LoggerOptions = {
    level,
    // Redact sensitive fields
    redact: ['password', 'credentials', 'cookie', 'csrf_token'],
  };

  if (pretty) {
    return pino({
      ...options,
      transport: {
        target: 'pino-pretty',
        options: { colorize: true },
      },
    });
  }

  return pino(options);
}

// Usage with child loggers for component context
const logger = createLogger('info', false);
const authLogger = logger.child({ component: 'unifi-auth' });
const dbLogger = logger.child({ component: 'database' });
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| node-unifi (community JS lib) | Custom axios client with Zod | 2024-2025 | node-unifi npm v2.5.1 is 2 years stale; GitHub has activity but no release |
| Ubiquiti undocumented API only | Official Site Manager API (cloud) + undocumented local API | 2024 | Official API is cloud-only, read-only, uses API keys; local API still undocumented |
| node-sqlite3 (async) | better-sqlite3 (sync) | 2020+ | Sync API is simpler and faster; standard for new Node.js SQLite projects |
| winston logging | pino logging | 2022+ | pino is the performance standard; winston still works but heavier |
| Manual config validation | Zod schema validation | 2023+ | Zod gives TypeScript types + runtime validation from single source |

**Deprecated/outdated:**
- `node-sqlite3`: Still maintained but better-sqlite3 is the modern standard for performance
- `NODE_TLS_REJECT_UNAUTHORIZED=0`: Never use; per-connection agent is the correct approach
- UniFi Controller API v4.x paths: Current controllers use v6+ API patterns

## Open Questions

1. **Official UniFi Local API Scope**
   - What we know: Ubiquiti has released an official API at developer.ui.com, and there is a local API accessible via Settings > Control Plane > Integrations
   - What's unclear: Whether the official local API exposes enough endpoints for our needs (device health, RF data, clients, etc.) or if we still need the undocumented API
   - Recommendation: Build against the undocumented API (proven, comprehensive) but structure the client so it could switch to official endpoints if they become sufficient

2. **node-unifi Git vs npm**
   - What we know: npm is v2.5.1 (2 years old), but GitHub shows activity through 2025 with UniFi API v1.1.82 adaptations
   - What's unclear: Whether the git master is stable and production-ready
   - Recommendation: Do not depend on either; build custom client. The API surface we need is well-understood from community documentation.

3. **CSRF Token Behavior Across Firmware Versions**
   - What we know: UDM returns X-CSRF-Token and X-Updated-CSRF-Token headers; self-hosted controllers may not use CSRF
   - What's unclear: Exact firmware versions that changed CSRF behavior; whether all endpoints require it
   - Recommendation: Always capture and send CSRF tokens when present; do not require them (graceful handling)

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^3.x |
| Config file | none -- Wave 0 |
| Quick run command | `npx vitest run --reporter=verbose` |
| Full suite command | `npx vitest run --coverage` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AUTH-01 | Authenticates to UDM/UDR via cookie + CSRF | unit | `npx vitest run src/unifi/__tests__/auth.test.ts -t "login"` | Wave 0 |
| AUTH-02 | Auto-detects controller type | unit | `npx vitest run src/unifi/__tests__/detector.test.ts` | Wave 0 |
| AUTH-03 | Refreshes expired sessions automatically | unit | `npx vitest run src/unifi/__tests__/auth.test.ts -t "refresh"` | Wave 0 |
| AUTH-04 | Reconnects after network interruptions | unit | `npx vitest run src/unifi/__tests__/client.test.ts -t "reconnect"` | Wave 0 |
| AUTH-05 | Handles self-signed TLS certificates | unit | `npx vitest run src/unifi/__tests__/client.test.ts -t "self-signed"` | Wave 0 |
| PERS-01 | SQLite with WAL mode | unit | `npx vitest run src/db/__tests__/connection.test.ts` | Wave 0 |
| PERS-02 | Agent memory persisted | unit | `npx vitest run src/db/__tests__/schema.test.ts` | Wave 0 |
| PERS-03 | Configurable data retention | unit | `npx vitest run src/db/__tests__/retention.test.ts` | Wave 0 |
| PERS-04 | Automatic downsampling | unit | `npx vitest run src/db/__tests__/downsampler.test.ts` | Wave 0 |
| PERS-05 | Write batching | unit | `npx vitest run src/db/__tests__/batch-writer.test.ts` | Wave 0 |
| OPS-01 | YAML config with defaults | unit | `npx vitest run src/config/__tests__/loader.test.ts` | Wave 0 |
| OPS-05 | Credentials from env vars | unit | `npx vitest run src/config/__tests__/loader.test.ts -t "credentials"` | Wave 0 |
| OPS-06 | Structured logging | unit | `npx vitest run src/logging/__tests__/logger.test.ts` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run --reporter=verbose`
- **Per wave merge:** `npx vitest run --coverage`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `vitest.config.ts` -- Vitest configuration with TypeScript support
- [ ] `tsconfig.json` -- TypeScript configuration
- [ ] `package.json` -- Project initialization with all dependencies
- [ ] `src/unifi/__tests__/auth.test.ts` -- AUTH-01, AUTH-03
- [ ] `src/unifi/__tests__/detector.test.ts` -- AUTH-02
- [ ] `src/unifi/__tests__/client.test.ts` -- AUTH-04, AUTH-05
- [ ] `src/db/__tests__/connection.test.ts` -- PERS-01
- [ ] `src/db/__tests__/schema.test.ts` -- PERS-02
- [ ] `src/db/__tests__/retention.test.ts` -- PERS-03
- [ ] `src/db/__tests__/downsampler.test.ts` -- PERS-04
- [ ] `src/db/__tests__/batch-writer.test.ts` -- PERS-05
- [ ] `src/config/__tests__/loader.test.ts` -- OPS-01, OPS-05
- [ ] `src/logging/__tests__/logger.test.ts` -- OPS-06

## Sources

### Primary (HIGH confidence)
- [Ubiquiti Community Wiki](https://ubntwiki.com/products/software/unifi-controller/api) -- Complete API endpoint documentation, login differences, CSRF handling
- [better-sqlite3 GitHub](https://github.com/WiseLibs/better-sqlite3) -- WAL mode, transaction API, performance characteristics
- [Pino GitHub](https://github.com/pinojs/pino) -- Structured logging API, TypeScript support

### Secondary (MEDIUM confidence)
- [node-unifi GitHub](https://github.com/jens-maus/node-unifi) -- Library status, UDM support, feature set; verified with npm page
- [unifi-client GitHub](https://github.com/thib3113/unifi-client) -- TypeScript UniFi client, UDM support, WebSocket status
- [Ubiquiti Developer Portal](https://developer.ui.com/) -- Official API (cloud Site Manager only, not local)
- [UniFi community forum posts](https://community.ui.com/) -- CSRF token behavior, API path differences, port numbers

### Tertiary (LOW confidence)
- Official UniFi Local API via Settings > Control Plane > Integrations -- exists but scope/coverage unverified

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries are well-established, widely used, and verified via official sources
- Architecture: MEDIUM-HIGH -- patterns derived from community library source code and API documentation; untested against latest firmware
- Pitfalls: HIGH -- sourced from multiple community reports and verified across several implementations
- UniFi API behavior: MEDIUM -- API is undocumented; community knowledge is comprehensive but firmware updates may change behavior

**Research date:** 2026-03-08
**Valid until:** 2026-04-07 (30 days -- stable libraries, but UniFi firmware may change API behavior)
