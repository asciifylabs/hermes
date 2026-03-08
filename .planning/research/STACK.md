# Technology Stack

**Project:** UniFi Sentinel
**Researched:** 2026-03-08

## Recommended Stack

### Runtime

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Node.js | 22 LTS | Application runtime | Proven ARM64/RPi support, largest ecosystem, required by Anthropic SDK (Node 20+). Bun has documented "Illegal instruction" crashes on RPi 4 ([issue #12076](https://github.com/oven-sh/bun/issues/12076), [issue #17460](https://github.com/oven-sh/bun/issues/17460)) -- not worth the risk for a headless monitoring agent. Deno's npm compat layer adds friction for native addon packages like better-sqlite3. | HIGH |
| TypeScript | 5.x | Language | Project constraint. Use strict mode. | HIGH |
| tsx | latest | Dev runner | Fast TypeScript execution without build step for development. Use `tsc` for production builds. | HIGH |

**Do NOT use:**
- **Bun** -- Multiple open issues with crashes on Raspberry Pi 4 ARM64. The performance gains are irrelevant for a polling/event agent that spends most time waiting on I/O.
- **Deno** -- Native addon support (needed for better-sqlite3) requires flags and workarounds. Not worth the friction when Node.js works perfectly.

### UniFi API Client

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| node-unifi | 2.5.x (npm) / git master | UniFi controller API client | Most complete coverage: v4-v9 API support, UDM/UDR/UDM-SE/UDW, WebSocket event stream, 156 GitHub stars, actively maintained (CI runs through 2025). Axios-based, Promise/async-await API. The npm release is 2 years stale but master branch tracks v9. Pin to git master or fork. | MEDIUM |

**Alternatives considered:**

| Library | Why Not |
|---------|---------|
| unifi-client (npm) | TypeScript-native and well-structured, but only 44 stars, WebSocket support marked "experimental", smaller community. Could be a future migration target if node-unifi stalls. |
| unifi-api-ts | TypeScript port of PHP client -- complete API coverage but very new (v1.1.0), minimal adoption, unproven in production. |
| unifi-js (oddbit) | Focused on AP management only, not full controller API coverage. |
| Custom API client | The UniFi API is undocumented and changes between versions. Building from scratch means reverse-engineering auth flows, cookie handling, CSRF tokens, and WebSocket protocols. Use node-unifi as the foundation and extend as needed. |

**Critical note:** The UniFi API is undocumented. ALL community libraries are reverse-engineered. Expect breaking changes with UniFi firmware updates. The agent should wrap the API client in an abstraction layer so the client can be swapped or patched without touching business logic.

### Database

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| better-sqlite3 | 12.x | SQLite driver | Synchronous API (faster for single-connection use), 2M+ weekly downloads, prebuilt ARM64 binaries available, zero-config. The synchronous API is actually an advantage here -- no connection pooling needed for a single-process agent. | HIGH |
| Drizzle ORM | 0.45.x | Query builder + migrations | Type-safe schema definitions, SQL-like query syntax (not abstracted away), built-in migration tooling via drizzle-kit, tiny runtime (~7KB), works directly with better-sqlite3 driver. Drizzle over Kysely because: built-in migrations, schema-as-code, and the agent needs schema management more than complex query composition. | HIGH |
| drizzle-kit | latest | Migration CLI | Generates and runs migrations from Drizzle schema changes. | HIGH |

**Do NOT use:**
- **Prisma** -- Heavy runtime, requires engine binary (~15MB), cold start overhead. Overkill for a monitoring agent on RPi.
- **Kysely** -- Excellent query builder but no built-in migration tooling. Would need a separate migration library. Drizzle gives both.
- **TypeORM/Sequelize** -- Legacy, heavy, decorator-based. Not appropriate for a lightweight agent.
- **Raw better-sqlite3** -- Loses type safety and migration management. Drizzle's overhead is negligible.

### REST API Framework

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Fastify | 5.x | Agent REST API + web dashboard serving | Best Node.js-specific performance (~40K req/s), mature plugin ecosystem (auth, CORS, rate limiting, static file serving, Swagger/OpenAPI), schema-based validation with JSON Schema, built-in TypeScript support, OpenJS Foundation backed. For a long-running Node.js process on RPi, Fastify's deep Node.js optimization wins over Hono's runtime-agnostic approach. | HIGH |

**Alternatives considered:**

| Framework | Why Not |
|-----------|---------|
| Hono | Excellent for edge/serverless and multi-runtime. But this agent runs exclusively on Node.js -- Fastify's Node-specific optimizations, richer plugin ecosystem, and mature static file serving are more valuable. Hono would be the pick if we needed multi-runtime portability. |
| Express | Slower than Fastify, callback-based legacy API, no built-in schema validation. Express 5 has been in alpha for years. |

### CLI Framework

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Commander | 14.x | CLI command parsing | Industry standard (millions of weekly downloads), built-in TypeScript types, `@commander-js/extra-typings` for inferred action handler types. Handles subcommands, options, help generation. | HIGH |
| @clack/prompts | 1.x | Interactive CLI prompts | Beautiful terminal UI for interactive queries (asking Claude questions, selecting devices, confirming actions). 4,500+ dependents, actively maintained, TypeScript-native. Superior UX to Inquirer with less code. | HIGH |

**Do NOT use:**
- **Inquirer** -- Legacy API being deprecated in favor of `@inquirer/prompts`. Clack provides better UX with less boilerplate.
- **oclif** -- Framework-level CLI tool. Overkill for a monitoring agent that has maybe 10-15 commands.

### Web Dashboard

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Vite | 6.x | Build tool | Fast HMR in dev, optimized production builds. Industry standard. | HIGH |
| Preact | 10.x | UI library | 3KB gzipped (vs React's 45KB). Full React API compatibility via `preact/compat`. For a "simple web dashboard showing status and recommendations" on RPi, minimal bundle size matters. The agent serves the dashboard as static files -- smaller = faster load. | HIGH |
| wouter | latest | Routing | ~1KB router with React Router-like API. Perfect for a dashboard with 3-5 pages. | MEDIUM |

**Do NOT use:**
- **React** -- 15x larger than Preact for the same API. No benefit for a simple status dashboard.
- **Svelte** -- Good option but smaller ecosystem for component libraries. Preact lets us use the React ecosystem (charting, etc.) at 1/15th the size.
- **Next.js/Remix/Astro** -- SSR frameworks are wildly overkill. The dashboard is a static SPA served by Fastify.
- **Vanilla JS** -- Loses component composition and reactive state. For a dashboard with live-updating metrics, a reactive library pays for itself.

### Prometheus Metrics

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| prom-client | 15.x | Prometheus metrics export | THE standard Node.js Prometheus client. Officially listed on prometheus.io. Supports all metric types (counter, gauge, histogram, summary), default Node.js metrics (event loop lag, GC, memory), OpenMetrics format, TypeScript types. No real alternative exists. | HIGH |

### WebSocket Client

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| ws | 8.x | WebSocket client for UniFi events | THE Node.js WebSocket library. 75M+ weekly downloads. node-unifi already uses it internally, but we may need direct ws access for custom event handling or reconnection logic. Types via `@types/ws`. | HIGH |

**Note:** node-unifi provides WebSocket event support via its own EventEmitter API built on `ws`. Start with node-unifi's abstraction; drop to raw `ws` only if you need custom reconnection behavior or event filtering the library doesn't support.

### YAML Configuration

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| yaml | 2.x | YAML parsing/serialization | Full YAML 1.2 spec support, zero dependencies, preserves comments (useful for user-edited config files), TypeScript types included. Slightly slower parsing than js-yaml but supports writing back with comments intact -- critical for a config file users will edit by hand. | HIGH |

**Do NOT use:**
- **js-yaml** -- Faster parsing but does NOT preserve comments. When users edit config files by hand, losing their comments on programmatic write-back is unacceptable. js-yaml also only supports YAML 1.1.

### AI/LLM Integration

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| @anthropic-ai/sdk | 0.78.x | Claude API client with tool-use | Official Anthropic SDK. Supports tool-use (function calling), streaming, TypeScript-native. Required by project spec. 3,700+ dependents. Requires Node.js 20+. | HIGH |

**Note:** Version 0.x means the API surface may change. Pin to exact minor version and test upgrades deliberately. The SDK moves fast -- breaking changes between minors are possible.

### Supporting Libraries

| Library | Version | Purpose | When to Use | Confidence |
|---------|---------|---------|-------------|------------|
| zod | 3.x | Runtime validation | Validate YAML config, API inputs, UniFi API responses. Pairs with Fastify via fastify-type-provider-zod. | HIGH |
| pino | 9.x | Structured logging | Fastify's default logger. JSON structured logs, low overhead, child loggers for context. | HIGH |
| node-cron | 3.x | Scheduled tasks | Periodic deep analysis runs (every 15 min). Lightweight cron scheduler. | MEDIUM |
| dotenv | 16.x | Environment variables | Load .env for API keys (Anthropic key). Only for dev -- production should use env vars or YAML config. | HIGH |
| chalk | 5.x | Terminal colors | CLI output formatting. ESM-only in v5. | MEDIUM |
| @fastify/static | latest | Static file serving | Serve the Preact dashboard from Fastify. | HIGH |
| @fastify/cors | latest | CORS headers | Allow dashboard (if served separately in dev) to talk to API. | MEDIUM |
| @fastify/swagger | latest | OpenAPI spec | Auto-generate API docs from Fastify schemas. Nice for integrations. | LOW |

### Dev Dependencies

| Library | Version | Purpose | Confidence |
|---------|---------|---------|------------|
| vitest | 3.x | Testing | Fast, Vite-native test runner. Jest-compatible API. | HIGH |
| tsx | latest | TypeScript execution | Run TS directly in development without compile step. | HIGH |
| eslint | 9.x | Linting | Flat config format. Use @typescript-eslint. | HIGH |
| prettier | 3.x | Formatting | Consistent code style. | HIGH |
| drizzle-kit | latest | DB migrations | CLI for generating/running Drizzle migrations. | HIGH |

## Installation

```bash
# Core runtime
npm install typescript @anthropic-ai/sdk

# UniFi API
npm install node-unifi
# OR for latest: npm install jens-maus/node-unifi

# Database
npm install better-sqlite3 drizzle-orm
npm install -D drizzle-kit @types/better-sqlite3

# REST API
npm install fastify @fastify/static @fastify/cors

# CLI
npm install commander @clack/prompts

# Metrics & monitoring
npm install prom-client ws
npm install -D @types/ws

# Configuration & utilities
npm install yaml zod pino node-cron dotenv chalk

# Dashboard (in dashboard/ subdirectory)
npm install preact wouter
npm install -D vite @preact/preset-vite

# Dev tooling
npm install -D vitest tsx eslint prettier @typescript-eslint/eslint-plugin @typescript-eslint/parser
```

## Version Compatibility Matrix

| Dependency | Min Node.js | Notes |
|------------|-------------|-------|
| @anthropic-ai/sdk | 20.x | Hard requirement |
| Fastify 5 | 20.x | Hard requirement |
| better-sqlite3 12 | 14.x | Prebuilt binaries for LTS |
| Drizzle ORM | 16.x | |
| Commander 14 | 18.x | |

**Conclusion:** Target Node.js 22 LTS. All dependencies support it, and it's the current LTS with the longest support window.

## Sources

- [node-unifi GitHub](https://github.com/jens-maus/node-unifi) -- 156 stars, v4-v9 API support, WebSocket events
- [unifi-client GitHub](https://github.com/thib3113/unifi-client) -- 44 stars, TypeScript native, experimental WebSocket
- [Bun RPi issues](https://github.com/oven-sh/bun/issues/12076) -- Illegal instruction crashes on RPi 4
- [Drizzle ORM docs](https://orm.drizzle.team/docs/get-started-sqlite) -- SQLite + better-sqlite3 integration
- [Fastify npm](https://www.npmjs.com/package/fastify) -- v5.8.2
- [Hono npm](https://www.npmjs.com/package/hono) -- v4.12.5
- [@anthropic-ai/sdk npm](https://www.npmjs.com/package/@anthropic-ai/sdk) -- v0.78.0
- [prom-client GitHub](https://github.com/siimon/prom-client) -- Official Prometheus Node.js client
- [yaml npm](https://www.npmjs.com/package/yaml) -- v2.8.x, comment preservation
- [@clack/prompts npm](https://www.npmjs.com/package/@clack/prompts) -- v1.1.0
- [Commander npm](https://www.npmjs.com/package/commander) -- v14.0.3
- [Preact](https://preactjs.com/) -- 3KB gzipped
- [better-sqlite3 npm](https://www.npmjs.com/package/better-sqlite3) -- v12.6.2, ARM64 prebuilts available
