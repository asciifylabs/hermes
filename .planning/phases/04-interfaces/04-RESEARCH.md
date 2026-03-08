# Phase 4: Interfaces - Research

**Researched:** 2026-03-08
**Domain:** REST API, CLI, Web Dashboard (Fastify, Commander, SSE, Chart.js)
**Confidence:** HIGH

## Summary

Phase 4 exposes the existing telemetry, recommendations, and intelligence agent through three consumer interfaces: a REST API with OpenAPI documentation and webhook support, a CLI with natural language query capability, and a lightweight web dashboard with live-updating charts. The project already has a working HTTP server pattern (metrics server using Node.js `http`), SQLite query handlers (tool-handlers.ts), an intelligence agent with `analyze()`, and a Zod-based config/schema system. The interfaces layer builds on all of these.

The recommended approach uses Fastify as the HTTP framework (replacing the raw `http` server for the API while keeping the metrics server separate), `fastify-type-provider-zod` for schema validation that reuses existing Zod schemas, `@fastify/swagger` + `@fastify/swagger-ui` for OpenAPI docs (API-05), `@fastify/sse` for dashboard auto-refresh (DASH-04), Commander.js for the CLI (zero dependencies, TypeScript support), and vanilla HTML/JS with Chart.js for the dashboard (no build step, served via `@fastify/static`).

**Primary recommendation:** Use Fastify with Zod type provider for the REST API, Commander.js for CLI, and a build-free vanilla HTML + Chart.js dashboard served by `@fastify/static` with SSE for live updates.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| API-01 | REST API exposes current network status and device health | Fastify routes querying existing `devices`, `telemetry_raw` tables via tool-handlers pattern |
| API-02 | REST API exposes active recommendations with severity and details | Fastify route querying `recommendations` table, reuse existing Recommendation type |
| API-03 | REST API exposes historical telemetry data with time-range queries | Fastify route with Zod-validated query params (start, end, device_mac, metric) against telemetry tables |
| API-04 | REST API supports webhook registration for pushing alerts | Webhook registration table in SQLite, POST/DELETE /api/webhooks, fire-and-forget HTTP POST on new recommendations |
| API-05 | REST API documented with OpenAPI/Swagger specification | @fastify/swagger + @fastify/swagger-ui auto-generates from Zod route schemas |
| CLI-01 | CLI displays current network status overview | Commander command hitting local REST API /api/status endpoint |
| CLI-02 | CLI allows natural language queries to Claude agent | Commander command sending query to /api/query endpoint, which invokes agent.analyze() with custom prompt |
| CLI-03 | CLI shows active recommendations and their status | Commander command hitting /api/recommendations endpoint, formatted table output |
| CLI-04 | CLI supports viewing historical data and trends | Commander command hitting /api/telemetry endpoint with time-range params |
| DASH-01 | Dashboard shows real-time network topology and device health | Static HTML page fetching /api/status, rendering device cards/topology view |
| DASH-02 | Dashboard displays active recommendations with severity indicators | Static HTML fetching /api/recommendations, color-coded severity badges |
| DASH-03 | Dashboard shows historical charts for key metrics | Chart.js line/bar charts fetching /api/telemetry with configurable time ranges |
| DASH-04 | Dashboard auto-refreshes with live data | SSE endpoint /api/events pushing updates, EventSource in browser JS |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| fastify | 5.8.2 | HTTP framework for REST API + dashboard serving | 2-3x faster than Express, first-class TypeScript, plugin ecosystem, low memory footprint (RPi-friendly) |
| fastify-type-provider-zod | 6.1.0 | Zod schema validation for Fastify routes | Project already uses Zod v4; this bridges Zod schemas to Fastify validation + OpenAPI generation |
| @fastify/swagger | 9.7.0 | OpenAPI spec generation from route schemas | Fulfills API-05; auto-generates from Zod route schemas |
| @fastify/swagger-ui | 5.2.5 | Swagger UI for API documentation | Serves interactive API docs at /docs |
| @fastify/static | 9.0.0 | Serve dashboard HTML/JS/CSS files | No build step needed; serves vanilla dashboard from src/dashboard/ |
| @fastify/cors | 11.2.0 | CORS headers for API access | Needed for CLI and external consumers hitting the API |
| @fastify/sse | 0.4.0 | Server-Sent Events for live dashboard updates | One-way server-to-client push; simpler than WebSocket for dashboard auto-refresh |
| commander | 14.0.3 | CLI argument parsing | Zero dependencies, TypeScript types, Git-style subcommands, widely adopted |
| chart.js | 4.5.1 | Historical data charting in dashboard | 11KB gzipped, canvas-based, responsive, no build step needed via CDN or bundled |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| @fastify/rate-limit | latest | Rate limiting API endpoints | Protect against abuse, especially the /api/query natural language endpoint |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Fastify | Express | Express is slower, larger memory footprint, less TypeScript-native |
| Fastify | Hono | Hono is lighter but smaller plugin ecosystem, less battle-tested for Node.js |
| Commander | Yargs | Yargs has 16 dependencies vs 0; Commander is lighter for this use case |
| Commander | cmd-ts | Better TypeScript types but much smaller community, fewer examples |
| Chart.js | D3.js | D3 is more powerful but much heavier and complex for simple dashboards |
| Vanilla HTML | React/Preact | Framework adds build step, bundle size; vanilla is lighter for a monitoring dashboard |
| SSE | WebSocket | Dashboard only needs server-to-client push; SSE is simpler, auto-reconnects, no protocol overhead |

**Installation:**
```bash
npm install fastify fastify-type-provider-zod @fastify/swagger @fastify/swagger-ui @fastify/static @fastify/cors @fastify/sse commander chart.js
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  api/                    # REST API layer
    server.ts             # Fastify server setup, plugin registration
    routes/
      status.ts           # GET /api/status (API-01)
      recommendations.ts  # GET /api/recommendations (API-02)
      telemetry.ts        # GET /api/telemetry (API-03)
      webhooks.ts         # POST/GET/DELETE /api/webhooks (API-04)
      query.ts            # POST /api/query (CLI-02 natural language)
      events.ts           # GET /api/events (SSE for DASH-04)
    schemas.ts            # Zod schemas for request/response validation
    webhook-dispatcher.ts # Fire webhooks on new recommendations
  cli/
    cli.ts                # Commander program with subcommands
    formatters.ts         # Terminal output formatting (tables, colors)
  dashboard/
    public/               # Static files served by @fastify/static
      index.html          # Main dashboard page
      app.js              # Dashboard JavaScript (vanilla, no build step)
      style.css           # Dashboard styles
  config/
    schema.ts             # Extended with api section (port, host, webhook config)
```

### Pattern 1: Fastify Server with Zod Type Provider
**What:** Register Zod as Fastify's type provider for automatic validation and OpenAPI generation
**When to use:** Every route definition
**Example:**
```typescript
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler, ZodTypeProvider } from 'fastify-type-provider-zod';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import { z } from 'zod';

export async function createApiServer(deps: ApiDeps) {
  const app = Fastify({ logger: deps.logger }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(fastifySwagger, {
    openapi: {
      info: { title: 'UniFi Sentinel API', version: '1.0.0' },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(fastifySwaggerUi, { routePrefix: '/docs' });

  // Routes use Zod schemas directly
  app.get('/api/status', {
    schema: {
      response: { 200: StatusResponseSchema },
    },
  }, async (req, reply) => {
    // Query devices, return status
  });

  return app;
}
```

### Pattern 2: CLI as API Consumer
**What:** CLI commands call the local REST API rather than importing internal modules directly
**When to use:** All CLI commands
**Why:** Decouples CLI from internals; CLI works against any running Sentinel instance; enables remote monitoring
**Example:**
```typescript
import { Command } from 'commander';

const program = new Command();
program
  .name('sentinel')
  .description('UniFi Sentinel CLI')
  .version('1.0.0');

program
  .command('status')
  .description('Show current network status')
  .option('--host <host>', 'Sentinel API host', 'http://localhost:3000')
  .action(async (opts) => {
    const res = await fetch(`${opts.host}/api/status`);
    const data = await res.json();
    // Format and display
  });

program
  .command('ask <question>')
  .description('Ask the Claude agent a question about your network')
  .option('--host <host>', 'Sentinel API host', 'http://localhost:3000')
  .action(async (question, opts) => {
    const res = await fetch(`${opts.host}/api/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    });
    const data = await res.json();
    console.log(data.answer);
  });
```

### Pattern 3: SSE for Dashboard Auto-Refresh
**What:** Server-Sent Events stream for pushing updates to the dashboard
**When to use:** DASH-04 live data requirement
**Example:**
```typescript
// Server side - SSE endpoint
app.get('/api/events', async (req, reply) => {
  reply.sse({ event: 'status', data: JSON.stringify(currentStatus) });

  // Subscribe to updates from pipeline
  const unsubscribe = eventBus.on('update', (data) => {
    reply.sse({ event: data.type, data: JSON.stringify(data.payload) });
  });

  req.raw.on('close', unsubscribe);
});

// Client side - Dashboard JS
const source = new EventSource('/api/events');
source.addEventListener('status', (e) => {
  const data = JSON.parse(e.data);
  updateStatusPanel(data);
});
source.addEventListener('recommendation', (e) => {
  const data = JSON.parse(e.data);
  updateRecommendationsPanel(data);
});
```

### Pattern 4: Webhook Dispatcher
**What:** Store webhook registrations in SQLite, fire HTTP POST on new events
**When to use:** API-04 webhook support
**Example:**
```typescript
// webhooks table: id, url, events (JSON array), secret, created_at, active
// On new recommendation:
async function dispatchWebhooks(event: string, payload: unknown) {
  const hooks = db.prepare(
    'SELECT url, secret FROM webhooks WHERE active = 1 AND events LIKE ?'
  ).all(`%${event}%`);

  for (const hook of hooks) {
    const body = JSON.stringify({ event, data: payload, timestamp: new Date().toISOString() });
    const signature = createHmac('sha256', hook.secret).update(body).digest('hex');

    // Fire and forget with timeout
    fetch(hook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentinel-Signature': signature,
      },
      body,
      signal: AbortSignal.timeout(10000),
    }).catch(() => {}); // Log failures but don't block
  }
}
```

### Pattern 5: Internal Event Bus
**What:** Simple pub/sub for connecting pipeline events to SSE + webhooks
**When to use:** Bridging pipeline events (new recommendation, status change) to API consumers
**Example:**
```typescript
type EventHandler = (data: { type: string; payload: unknown }) => void;

export function createEventBus() {
  const listeners = new Set<EventHandler>();
  return {
    on(handler: EventHandler) {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    emit(type: string, payload: unknown) {
      for (const listener of listeners) {
        listener({ type, payload });
      }
    },
  };
}
```

### Anti-Patterns to Avoid
- **CLI importing internal modules directly:** Makes CLI tightly coupled; break it by routing through the API
- **Polling for dashboard updates:** Use SSE instead of setInterval + fetch; saves bandwidth and battery
- **Heavyweight frontend framework:** React/Vue/Angular adds build steps, bundle size, and complexity inappropriate for a monitoring dashboard
- **WebSocket for one-way push:** SSE is simpler, auto-reconnects, works through proxies better, and is sufficient for server-to-client updates
- **Blocking webhook dispatch:** Always fire-and-forget with timeout; never let a slow webhook consumer block the pipeline

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| OpenAPI spec generation | Manual OpenAPI YAML/JSON | @fastify/swagger + Zod type provider | Auto-generates from route schemas; always in sync |
| Request validation | Manual if/typeof checks | fastify-type-provider-zod | Reuses existing Zod schemas; type-safe handlers |
| API documentation UI | Custom docs page | @fastify/swagger-ui | Industry-standard Swagger UI, zero config |
| Static file serving | Custom file reader + mime types | @fastify/static | Handles caching, etags, mime types, directory listing |
| CLI argument parsing | Manual process.argv parsing | Commander.js | Subcommands, help text, option parsing, all handled |
| HMAC signature for webhooks | Custom crypto code | Node.js `crypto.createHmac` | Standard library, but use constant-time comparison |

**Key insight:** The Fastify plugin ecosystem covers every infrastructure concern for this phase. The custom code should only be the route handlers, CLI formatters, and dashboard HTML.

## Common Pitfalls

### Pitfall 1: Zod v4 + fastify-type-provider-zod Compatibility
**What goes wrong:** Zod v4 has different API surface than v3; type provider may not fully support v4 features
**Why it happens:** The project uses Zod ^4.3.6, but fastify-type-provider-zod was built against Zod v3
**How to avoid:** Test schema transformation at integration time; may need `zod-to-json-schema` configuration; fall back to explicit JSON schema if needed
**Warning signs:** TypeScript errors on route schema definitions, incorrect OpenAPI output

### Pitfall 2: SSE Connection Limits
**What goes wrong:** Browsers limit SSE connections per domain (6 in HTTP/1.1)
**Why it happens:** Each EventSource uses a persistent connection
**How to avoid:** Use a single SSE endpoint with event types, not multiple endpoints; consider HTTP/2 where possible
**Warning signs:** Dashboard tabs failing to connect to SSE after 6 tabs open

### Pitfall 3: Webhook Reliability Without Queue
**What goes wrong:** Webhooks fail silently, no retry, lost events
**Why it happens:** Fire-and-forget is simple but unreliable
**How to avoid:** Store webhook delivery attempts in SQLite (webhook_deliveries table); retry failed deliveries with exponential backoff on a timer; cap retries at 3 attempts
**Warning signs:** Users report missing webhook notifications

### Pitfall 4: CLI Assumes Running Server
**What goes wrong:** CLI commands fail with connection refused if Sentinel is not running
**Why it happens:** CLI calls the REST API which requires the server process
**How to avoid:** Clear error messages on connection failure; `sentinel status` should gracefully report "not running"
**Warning signs:** Unhelpful ECONNREFUSED errors

### Pitfall 5: Dashboard Served on Same Port as API
**What goes wrong:** Route conflicts between API and static file serving
**Why it happens:** Both use the same Fastify instance
**How to avoid:** Register @fastify/static with `prefix: '/'` and API routes under `/api/`; static falls through when no API route matches
**Warning signs:** 404s on dashboard or API routes

### Pitfall 6: Natural Language Query Cost
**What goes wrong:** CLI `ask` command uses expensive Claude API calls on every invocation
**Why it happens:** Each natural language query starts a new agent analysis
**How to avoid:** The query endpoint should use the existing agent's tool-use loop but with a custom user prompt (not full analysis); use the cheaper haiku model for interactive queries; add rate limiting
**Warning signs:** Unexpected API bills from frequent CLI usage

## Code Examples

### Fastify Server Setup with All Plugins
```typescript
import Fastify from 'fastify';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import fastifyStatic from '@fastify/static';
import fastifyCors from '@fastify/cors';
import { serializerCompiler, validatorCompiler, jsonSchemaTransform, ZodTypeProvider } from 'fastify-type-provider-zod';
import path from 'node:path';

export async function createApiServer(config: ApiConfig, deps: ApiDeps) {
  const app = Fastify({ logger: deps.logger }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(fastifyCors, { origin: true });

  await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: 'UniFi Sentinel API',
        description: 'Network monitoring and intelligence API',
        version: '1.0.0',
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(fastifySwaggerUi, { routePrefix: '/docs' });

  await app.register(fastifyStatic, {
    root: path.join(import.meta.dirname, 'dashboard', 'public'),
    prefix: '/',
    decorateReply: false,
  });

  // Register route plugins
  await app.register(statusRoutes, { prefix: '/api' });
  await app.register(recommendationRoutes, { prefix: '/api' });
  await app.register(telemetryRoutes, { prefix: '/api' });
  await app.register(webhookRoutes, { prefix: '/api' });
  await app.register(queryRoutes, { prefix: '/api' });
  await app.register(eventRoutes, { prefix: '/api' });

  return app;
}
```

### CLI Entry Point with Commander
```typescript
#!/usr/bin/env node
import { Command } from 'commander';

const program = new Command();
program
  .name('sentinel')
  .description('UniFi Sentinel - Network monitoring CLI')
  .version('1.0.0')
  .option('--host <url>', 'Sentinel API URL', 'http://localhost:3000');

program
  .command('status')
  .description('Show current network status overview')
  .action(async (_, cmd) => {
    const host = cmd.parent.opts().host;
    try {
      const res = await fetch(`${host}/api/status`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      formatStatus(data);
    } catch (err) {
      console.error(`Failed to connect to Sentinel at ${host}`);
      console.error('Is the Sentinel service running?');
      process.exit(1);
    }
  });

program.parse();
```

### Webhook SQLite Schema
```sql
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL,
  events TEXT NOT NULL,  -- JSON array of event types
  secret TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  webhook_id INTEGER NOT NULL,
  event TEXT NOT NULL,
  payload TEXT NOT NULL,
  status_code INTEGER,
  attempts INTEGER DEFAULT 0,
  last_attempt TEXT,
  delivered INTEGER DEFAULT 0,
  FOREIGN KEY (webhook_id) REFERENCES webhooks(id)
);
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Express.js for APIs | Fastify 5.x | 2024 | 2-3x faster, TypeScript-native, plugin ecosystem |
| Manual OpenAPI YAML | Auto-generated from Zod schemas | 2024 | Specs always in sync with code |
| Polling for live updates | SSE (Server-Sent Events) | Stable since ~2020 | Lower overhead, auto-reconnect, simpler than WebSocket |
| React/Vue dashboards | Vanilla HTML + SSE + Chart.js | Ongoing trend | Zero build step, lighter for monitoring UIs |
| REST-only webhooks | REST + HMAC signatures | Standard practice | Security against spoofed webhook calls |

**Deprecated/outdated:**
- `fastify-swagger` (unscoped): Use `@fastify/swagger` (scoped package)
- `fastify-static` (unscoped): Use `@fastify/static`

## Open Questions

1. **Zod v4 compatibility with fastify-type-provider-zod**
   - What we know: Project uses Zod ^4.3.6; type provider was originally built for Zod v3
   - What's unclear: Whether v6.1.0 of the type provider fully supports Zod v4 APIs
   - Recommendation: Test during Wave 0; if incompatible, use `@bram-dc/fastify-type-provider-zod` (v7.0.1) or define JSON schemas directly for route validation

2. **API port vs metrics port**
   - What we know: Metrics server runs on port 9090; API needs its own port
   - What's unclear: Whether to consolidate or keep separate
   - Recommendation: Keep separate. API on port 3000 (configurable), metrics stays on 9090. Different concerns, different consumers (Grafana vs browser/CLI)

3. **Natural language query implementation detail**
   - What we know: Agent's `analyze()` method runs a full analysis loop
   - What's unclear: How to run an ad-hoc query with a custom user question vs. scheduled analysis
   - Recommendation: Add a `query(question: string)` method to the Agent that runs the agentic loop with the user's question as the prompt instead of the standard analysis prompt

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 4.0.18 |
| Config file | vitest.config.ts |
| Quick run command | `npx vitest run --reporter=verbose src/api` |
| Full suite command | `npx vitest run --reporter=verbose` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| API-01 | GET /api/status returns device health | integration | `npx vitest run src/api/__tests__/status.test.ts -x` | No - Wave 0 |
| API-02 | GET /api/recommendations returns active recs | integration | `npx vitest run src/api/__tests__/recommendations.test.ts -x` | No - Wave 0 |
| API-03 | GET /api/telemetry returns historical data with time-range | integration | `npx vitest run src/api/__tests__/telemetry.test.ts -x` | No - Wave 0 |
| API-04 | POST/DELETE /api/webhooks CRUD + dispatch | integration | `npx vitest run src/api/__tests__/webhooks.test.ts -x` | No - Wave 0 |
| API-05 | GET /docs serves Swagger UI | integration | `npx vitest run src/api/__tests__/server.test.ts -x` | No - Wave 0 |
| CLI-01 | `sentinel status` displays network overview | unit | `npx vitest run src/cli/__tests__/cli.test.ts -x` | No - Wave 0 |
| CLI-02 | `sentinel ask` sends question to API | unit | `npx vitest run src/cli/__tests__/cli.test.ts -x` | No - Wave 0 |
| CLI-03 | `sentinel recommendations` shows active recs | unit | `npx vitest run src/cli/__tests__/cli.test.ts -x` | No - Wave 0 |
| CLI-04 | `sentinel history` shows historical trends | unit | `npx vitest run src/cli/__tests__/cli.test.ts -x` | No - Wave 0 |
| DASH-01 | Dashboard HTML loads and fetches /api/status | manual-only | Manual browser test | N/A |
| DASH-02 | Dashboard displays recommendations with severity | manual-only | Manual browser test | N/A |
| DASH-03 | Chart.js renders historical data charts | manual-only | Manual browser test | N/A |
| DASH-04 | SSE endpoint streams events, browser reconnects | integration | `npx vitest run src/api/__tests__/events.test.ts -x` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run src/api src/cli --reporter=verbose`
- **Per wave merge:** `npx vitest run --reporter=verbose`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `src/api/__tests__/server.test.ts` -- covers API-05 (Swagger UI served)
- [ ] `src/api/__tests__/status.test.ts` -- covers API-01
- [ ] `src/api/__tests__/recommendations.test.ts` -- covers API-02
- [ ] `src/api/__tests__/telemetry.test.ts` -- covers API-03
- [ ] `src/api/__tests__/webhooks.test.ts` -- covers API-04
- [ ] `src/api/__tests__/events.test.ts` -- covers DASH-04 (SSE)
- [ ] `src/cli/__tests__/cli.test.ts` -- covers CLI-01 through CLI-04
- [ ] `src/api/__tests__/webhook-dispatcher.test.ts` -- covers webhook delivery logic

## Sources

### Primary (HIGH confidence)
- [Fastify official site](https://fastify.dev/) - Framework features, TypeScript support, plugin ecosystem
- [Fastify TypeScript docs](https://fastify.dev/docs/latest/Reference/TypeScript/) - Type provider pattern
- [Fastify Type Providers](https://fastify.dev/docs/latest/Reference/Type-Providers/) - Zod integration pattern
- [@fastify/swagger GitHub](https://github.com/fastify/fastify-swagger) - OpenAPI generation
- [@fastify/swagger-ui GitHub](https://github.com/fastify/fastify-swagger-ui) - Swagger UI serving
- [@fastify/static GitHub](https://github.com/fastify/fastify-static) - Static file serving, SPA support
- [@fastify/sse GitHub](https://github.com/fastify/sse) - SSE plugin for live updates
- [Chart.js official](https://www.chartjs.org/) - Charting library, 11KB gzipped
- npm registry version checks for all packages (2026-03-08)

### Secondary (MEDIUM confidence)
- [fastify-type-provider-zod GitHub](https://github.com/turkerdev/fastify-type-provider-zod) - Zod v4 compatibility unclear
- [Commander.js npm-compare](https://npm-compare.com/commander,yargs) - Dependency count comparison

### Tertiary (LOW confidence)
- Zod v4 + fastify-type-provider-zod compatibility -- needs runtime verification

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - Fastify, Commander, Chart.js are mature, well-documented choices with verified npm versions
- Architecture: HIGH - Patterns follow established Fastify plugin conventions and project's existing factory function style
- Pitfalls: MEDIUM - Zod v4 compatibility is the main uncertainty; other pitfalls are well-documented
- Dashboard approach: MEDIUM - Vanilla HTML + Chart.js is straightforward but less common than framework-based dashboards; appropriate for this use case given RPi constraints

**Research date:** 2026-03-08
**Valid until:** 2026-04-07 (30 days - stable ecosystem)
