# Domain Pitfalls

**Domain:** UniFi network monitoring agent with Claude-powered analysis
**Researched:** 2026-03-08

## Critical Pitfalls

Mistakes that cause rewrites or major issues.

### Pitfall 1: Two Incompatible UniFi API Surfaces (Local vs Site Manager)

**What goes wrong:** Developers conflate the new official Site Manager API (developer.ui.com, API key auth, cloud-routed via unifi.ui.com) with the undocumented local REST API (cookie/session auth, direct to UDM on port 443). They are completely different: different auth, different endpoints, different response formats, different rate limits (Site Manager: 100 req/min; Cloud V1: 10,000 req/min). Building against one and assuming compatibility with the other causes a full rewrite of the API layer.

**Why it happens:** Ubiquiti launched the official API (Site Manager) around early 2025 (Network Application 9.1+). Most community libraries (node-unifi, unifi-client) still target the undocumented local API. Blog posts and guides mix them freely.

**Consequences:** If you build on the Site Manager API expecting local-level detail, you get only aggregated site-level data (Internet Health Metrics, device status summaries) -- not the per-AP RF stats, per-client roaming data, DPI stats, or WebSocket events that Sentinel needs. If you build on the local API expecting official stability guarantees, you get none.

**Prevention:**
- Use the **local/undocumented API** for Sentinel. It is the only API surface that exposes the telemetry depth required (RF environment, client details, IDS/IPS events, WebSocket stream).
- Explicitly design the API client as an abstraction layer that encapsulates all endpoint paths, auth logic, and response parsing behind a clean interface. When (not if) endpoints change, only this layer needs updating.
- Keep the Site Manager API as a future option for multi-site discovery only.

**Detection:** If you find yourself authenticating with an API key via `X-API-Key` header to `unifi.ui.com`, you are on the wrong API for this project.

**Confidence:** HIGH -- verified via official Ubiquiti help docs and developer.ui.com documentation.
**Phase:** Phase 1 (API client foundation). Get this decision right on day one.

---

### Pitfall 2: UDM vs Self-Hosted Controller Authentication Divergence

**What goes wrong:** Authentication works on one controller type but breaks on the other. The differences are not cosmetic -- they are structural:

| Aspect | Cloud Gateway (UDM/UDR/UCG) | Self-Hosted Controller |
|--------|------------------------------|----------------------|
| Login endpoint | `POST /api/auth/login` | `POST /api/login` |
| API path prefix | `/proxy/network/api/s/{site}/...` | `/api/s/{site}/...` |
| CSRF tokens | Required for some operations via `X-CSRF-Token` header | May not be required |
| Cookie handling | `TOKEN` cookie | `unifises` + `csrf_token` cookies |
| TLS | Self-signed cert on local IP | Variable (self-signed or user-provided) |
| 2FA | Supported on local accounts | Depends on controller version |

**Why it happens:** Ubiquiti never published a compatibility matrix. The community reverse-engineered these differences through trial and error. The node-unifi library abstracts some of this, but issues like "Login token not found in cookies" on self-hosted controllers persist.

**Consequences:** Users report auth working and then silently failing after firmware updates, or working on UDM but breaking entirely on self-hosted setups. Session cookies expire without warning, causing cascading failures in long-running monitoring processes.

**Prevention:**
- Build a controller-type detection mechanism at startup (probe both login endpoints, check response headers for UnifiOS indicators).
- Implement separate auth strategies for UDM vs self-hosted, behind a common interface.
- Use a dedicated local admin account (not a Ubiquiti cloud account) to avoid MFA complications with automated access.
- Implement proactive session refresh -- do not wait for a 401 to re-authenticate. Re-login on a timer (e.g., every 30 minutes) or when the session cookie is nearing expiry.
- Handle self-signed TLS certificates explicitly (allow user to provide CA cert or disable verification via config, with a clear warning).

**Detection:** Integration tests that authenticate against both controller types. If you only test against one, you will ship a broken experience for the other.

**Confidence:** HIGH -- multiple community sources confirm, node-unifi issue tracker validates.
**Phase:** Phase 1. Auth is the foundation. Test both controller types before building anything on top.

---

### Pitfall 3: SQLite Write Amplification Destroying SD Cards

**What goes wrong:** Continuous telemetry writes to SQLite on an SD card cause premature card failure. One documented case: writing to SQLite ~10 times/day killed an SD card in 10 months. Sentinel polls every 30 seconds + receives WebSocket events -- potentially hundreds of writes per minute. An SD card can fail in weeks under this load.

**Why it happens:** SD cards have limited write endurance (especially cheap ones). SQLite's WAL mode helps batch writes but still performs checkpoint operations that flush the WAL to the main database file, causing large sequential writes. Each checkpoint can take 4.5+ seconds on RPi, during which read performance degrades because readers must scan the growing WAL file.

**Consequences:** Corrupted database, data loss, unbootable Raspberry Pi if the root filesystem is on the same card.

**Prevention:**
- **Default to external USB SSD storage** for the database. Document this as the recommended setup. USB 3.0 SSDs on RPi 4/5 are cheap and handle write loads easily.
- **If SD card is unavoidable:** Use WAL mode with `PRAGMA synchronous=NORMAL` (not FULL). Batch inserts into transactions (never single-row inserts in a loop). Set a WAL checkpoint threshold and run checkpoints during low-activity periods.
- **Implement write batching:** Buffer telemetry in memory and flush to SQLite on a timer (e.g., every 5-10 seconds), not on every event.
- **Add data retention/pruning:** Auto-delete telemetry older than a configurable threshold (e.g., 90 days). Without this, the database grows unbounded and eventually exhausts storage.
- **Use `PRAGMA journal_size_limit`** to cap WAL file size and prevent unbounded WAL growth that degrades read performance.
- **Mount with `noatime`** to avoid unnecessary write-on-read operations.

**Detection:** Monitor database file size growth rate during development. If it grows faster than ~1MB/hour for a 30-device network, the write strategy needs tuning.

**Confidence:** HIGH -- well-documented across Raspberry Pi forums and SQLite documentation.
**Phase:** Phase 2 (data persistence). Design the storage layer with write minimization from the start.

---

### Pitfall 4: Claude API Cost Explosion from Naive Telemetry Payloads

**What goes wrong:** Sending full telemetry snapshots (all devices, all clients, all stats) to Claude on every analysis cycle burns through API credits rapidly. A 50-device network with 200 clients can easily produce 50-100KB of JSON per snapshot. At 15-minute intervals with full context, you are sending ~400KB/hour of input tokens. With cached context, uncached deltas, and tool-use overhead, costs compound quickly. Requests exceeding 200K tokens are automatically charged at 2x input pricing.

**Why it happens:** The instinct is to give Claude "all the data" for better recommendations. But most telemetry is unchanged between cycles -- the same APs are on the same channels with the same clients.

**Consequences:** Monthly API costs of $50-200+ for a home network monitoring tool. Users abandon the project.

**Prevention:**
- **Delta-only analysis:** Compute diffs between telemetry snapshots. Only send changed data + a compact summary of unchanged state to Claude.
- **Tiered analysis strategy:**
  - Real-time (WebSocket events): Send only the event + relevant device context (not the full network state).
  - Periodic (15-min): Send a compact summary with anomalies highlighted, not raw telemetry.
  - Deep analysis (daily/weekly): This is the only time to send comprehensive data.
- **Agent memory in SQLite:** Store Claude's accumulated understanding (baseline profiles, known issues, past recommendations) in the database. Inject this as compact context instead of re-analyzing from scratch.
- **Prompt caching:** Use Anthropic's prompt caching for the system prompt and static context (network topology, device inventory). Only uncached input tokens count toward ITPM rate limits.
- **Token budgets:** Set per-analysis token limits in config. Log actual token usage per analysis type for cost monitoring.
- **Compaction:** For long-running agent sessions, use the API's built-in compaction feature to condense earlier context into summaries.

**Detection:** Instrument token usage from day one. If a single analysis cycle exceeds 10K input tokens for a small network, the payload strategy needs rethinking.

**Confidence:** HIGH -- Anthropic pricing documentation confirms the cost structure.
**Phase:** Phase 3 (Claude integration). But design the data layer in Phase 2 with delta computation in mind.

---

### Pitfall 5: Firmware Updates Breaking the Undocumented API

**What goes wrong:** A UniFi firmware update changes API endpoint paths, response schemas, or authentication behavior. Your monitoring tool silently starts returning empty data or crashes. Since the local API is undocumented, Ubiquiti has zero obligation to maintain backward compatibility.

**Why it happens:** Ubiquiti ships firmware updates frequently (sometimes weekly in EA channels). The internal API evolves to support new features. Community tools like homebridge-unifi-protect have documented breaking changes in Protect v6 requiring minimum firmware versions. The Network Application API follows the same pattern.

**Consequences:** Tool breaks for users who auto-update firmware. Support burden explodes. Users blame your tool, not the firmware update.

**Prevention:**
- **Version detection at startup:** Query the controller version and store it. Log warnings if the version is untested.
- **Defensive response parsing:** Never assume response shape. Use schema validation (e.g., Zod) on every API response. Gracefully degrade when fields are missing rather than crashing.
- **API response fingerprinting:** On first connection, probe key endpoints and record the response structure. Detect when a firmware update has changed the shape.
- **Maintain a compatibility matrix:** Document which firmware versions have been tested. Surface this in the web dashboard.
- **Warn against EA firmware:** Early Access firmware is especially volatile. Document this prominently.
- **Decouple polling from processing:** If an API call fails, continue polling other endpoints. Do not let one broken endpoint take down all monitoring.

**Detection:** Automated integration tests against multiple firmware versions (if feasible via Docker-based UniFi controllers). At minimum, structured error logging that distinguishes "network error" from "unexpected response shape."

**Confidence:** MEDIUM -- based on community reports and analogous Protect API breakage. Specific Network API breakage examples are harder to document because they are not announced.
**Phase:** Phase 1 (API client). Build defensive parsing from the start. Revisit compatibility testing in Phase 4 (hardening).

---

## Moderate Pitfalls

### Pitfall 6: Polling Faster Than the API Updates

**What goes wrong:** Polling the UniFi API more frequently than it actually refreshes data wastes resources and can trigger rate limiting. The UniFi API only updates statistics approximately every 30 seconds. Polling at 5-second intervals (as some tools default to) gets stale data 5 out of 6 times and increases load on the controller.

**Prevention:**
- Default polling interval: 30 seconds (aligned with UniFi's stat refresh rate). This is what UniFi Poller (unpoller) uses and is well-validated by the community.
- Make the interval configurable but warn users against intervals below 15 seconds.
- Use WebSocket events for real-time responsiveness instead of aggressive polling. Events are pushed instantly -- no polling delay.
- For the UDM controller itself: be aware that aggressive API polling adds CPU load to the gateway, which also handles routing/firewall duties. A struggling UDM is worse than slightly stale metrics.

**Confidence:** HIGH -- confirmed by unpoller documentation and GitHub issue discussions.
**Phase:** Phase 1 (polling implementation) and Phase 2 (WebSocket integration).

---

### Pitfall 7: WebSocket Connection Silently Dying

**What goes wrong:** The WebSocket connection to the UniFi controller drops without a clean close frame. Your tool thinks it is still listening for events but receives nothing. Critical events (rogue APs, IDS alerts, device failures) go undetected.

**Prevention:**
- Implement a **heartbeat/ping mechanism** (every 30 seconds) and treat missed pongs as connection death.
- Set a **connection timeout** (10 seconds for initial connect).
- Implement **exponential backoff reconnection** (start at 5 seconds, cap at 5 minutes) -- not fixed-interval retry, which can hammer a recovering controller.
- **Track last-event timestamp.** If no events arrive for an abnormally long period (e.g., 5 minutes on a busy network), proactively reconnect.
- **Log reconnection events** with timestamps so users can correlate monitoring gaps with connection instability.
- **Do not rely solely on WebSocket.** The periodic REST poll (every 30s) serves as a fallback data source. If WebSocket dies, REST polling continues to provide baseline visibility.
- **Re-authenticate before reconnecting** -- the WebSocket connection is tied to the HTTP session. A stale session cookie means the WebSocket reconnect will also fail.

**Confidence:** HIGH -- Home Assistant core issues #114196 and #118167 document exactly this pattern of periodic unavailability from WebSocket drops.
**Phase:** Phase 2 (WebSocket integration). Build reconnection logic before relying on events for alerting.

---

### Pitfall 8: Alert Fatigue Rendering the Tool Useless

**What goes wrong:** The agent generates too many recommendations, most of which are noise. Users disable notifications within a week. Studies show IT teams face ~4,484 alerts/day with up to 90% being false positives. A monitoring tool that cries wolf is worse than no monitoring tool.

**Prevention:**
- **Baseline learning period:** Run for 2-4 weeks in observation mode before generating recommendations. Collect normal traffic patterns, client counts, RF conditions per AP, and time-of-day variations.
- **Consecutive confirmation:** Never alert on a single anomalous reading. Require 2-3 consecutive observations before escalating. A brief WiFi blip is not a recommendation.
- **Severity tiers with different thresholds:**
  - Critical (IDS alert, device offline): Alert immediately.
  - Warning (channel congestion, elevated latency): Alert after sustained pattern (e.g., 15+ minutes).
  - Info (firmware available, optimization opportunity): Include in daily/weekly digest only.
- **Deduplication:** If the agent already recommended "Switch AP-Living-Room to channel 6" and nothing has changed, do not recommend it again. Track recommendation state in SQLite (pending/acknowledged/resolved/dismissed).
- **User feedback loop:** Let users dismiss or snooze recommendations. Feed this back to Claude as context so it learns what the user considers actionable.
- **Rate limiting on recommendations:** Cap the number of new recommendations per analysis cycle (e.g., max 3 new recommendations per 15-min cycle).

**Confidence:** HIGH -- well-established in monitoring tool design literature.
**Phase:** Phase 3 (Claude analysis) and Phase 4 (alerting/notifications). Design the recommendation state machine early.

---

### Pitfall 9: Credential Storage in Plaintext Config

**What goes wrong:** UniFi controller username/password and the Anthropic API key are stored in plaintext in a YAML config file. The YAML file gets committed to git, backed up to cloud storage, or read by other users on a shared RPi.

**Prevention:**
- **Separate secrets from config:** YAML config references secrets but does not contain them. Support environment variables (`UNIFI_PASSWORD`, `ANTHROPIC_API_KEY`) as the primary mechanism.
- **Support `.env` file** for convenience, but ensure `.env` is in `.gitignore` by default.
- **Restrictive file permissions:** If secrets are in files, set `chmod 600` on the config. Check permissions at startup and warn if too permissive.
- **Never log credentials.** Sanitize config objects before logging. A common mistake is logging the full config object during startup for debugging.
- **Document security posture clearly.** Users need to understand that the UniFi credentials grant full read access to their network configuration. The Anthropic key has billing implications.

**Confidence:** HIGH -- standard security practice.
**Phase:** Phase 1 (configuration). Get this right before anyone installs a beta.

---

## Minor Pitfalls

### Pitfall 10: Choosing the Wrong Community Library

**What goes wrong:** You pick a UniFi client library that is unmaintained, incomplete, or poorly typed. The main candidates:

| Library | TypeScript | WebSocket | UDM Support | Last Active | Notes |
|---------|-----------|-----------|-------------|-------------|-------|
| node-unifi | No (JS) | Yes | Yes | Active | Most complete, well-maintained, battle-tested |
| unifi-client | Yes | Partial | Yes | Active | TypeScript native, supports 2FA, cloud accounts |
| unifi-api-ts | Yes | Unknown | Unknown | Newer | TypeScript port of PHP client, less battle-tested |
| unifi-js | Yes | No | Partial | Low activity | Minimal, TypeScript-first but limited scope |

**Prevention:** Start with `node-unifi` for its completeness and community validation, or `unifi-client` if TypeScript types are a hard requirement. Either way, wrap the library behind your own abstraction layer so you can swap implementations if the library stalls. Do not scatter direct library calls throughout the codebase.

**Confidence:** MEDIUM -- library landscape can shift; verify current maintenance status at project start.
**Phase:** Phase 1 (API client selection).

---

### Pitfall 11: RPi Memory Pressure from Node.js + SQLite + WebSocket

**What goes wrong:** Node.js default heap (1.5GB on 64-bit) plus SQLite page cache plus WebSocket buffers plus in-memory telemetry batches exceed the RPi 4's 2GB (or even 4GB) RAM, causing OOM kills.

**Prevention:**
- Set explicit V8 heap limits: `--max-old-space-size=512` for 2GB RPi, `--max-old-space-size=1024` for 4GB.
- Configure SQLite page cache size explicitly: `PRAGMA cache_size = -2000` (2MB).
- Stream large API responses rather than buffering entire JSON payloads in memory.
- Monitor RSS (Resident Set Size) and log warnings when approaching 75% of available RAM.
- Avoid loading entire telemetry history into memory for Claude analysis -- query SQLite with time-bounded queries and aggregate in SQL, not JS.

**Confidence:** MEDIUM -- depends on actual network scale and data volumes.
**Phase:** Phase 2 (data layer) and Phase 5 (performance optimization).

---

### Pitfall 12: Time-Series Query Performance Degradation

**What goes wrong:** SQLite queries over months of telemetry data become progressively slower. A naive `SELECT * FROM telemetry WHERE device_id = ? ORDER BY timestamp DESC LIMIT 100` on a table with millions of rows without proper indexing takes seconds instead of milliseconds.

**Prevention:**
- Create composite indexes: `(device_id, timestamp)` for device-scoped time queries.
- Use `WITHOUT ROWID` tables for time-series data if the primary key is `(device_id, timestamp)`.
- Implement table partitioning by time (e.g., one table per month) if single-table performance degrades.
- Run `ANALYZE` periodically to keep query planner statistics current.
- Design retention policies early: auto-aggregate old data (e.g., keep 5-second granularity for 7 days, 5-minute averages for 90 days, hourly averages for 1 year).

**Confidence:** HIGH -- standard SQLite performance patterns.
**Phase:** Phase 2 (schema design). Get indexes and retention right from the start.

---

### Pitfall 13: Self-Signed TLS Certificate Handling

**What goes wrong:** All UniFi controllers use self-signed TLS certificates by default. Node.js rejects these with `UNABLE_TO_VERIFY_LEAF_SIGNATURE` or `SELF_SIGNED_CERT_IN_CHAIN`. Developers set `NODE_TLS_REJECT_UNAUTHORIZED=0` globally, which disables TLS verification for ALL connections including the Anthropic API.

**Prevention:**
- Never disable TLS globally. Use per-request agent configuration with `rejectUnauthorized: false` only for the UniFi controller connection.
- Better: allow users to provide the controller's CA certificate in config and use it for verification.
- Document why this is necessary and what the security implications are.

**Confidence:** HIGH -- extremely common issue in all UniFi API integrations.
**Phase:** Phase 1 (HTTP client setup).

---

## Phase-Specific Warnings

| Phase Topic | Likely Pitfall | Mitigation |
|-------------|---------------|------------|
| Phase 1: API Client | Auth divergence between UDM and self-hosted (#2) | Build controller-type detection and dual auth strategies |
| Phase 1: API Client | Firmware breaking API responses (#5) | Defensive parsing with Zod schema validation on every response |
| Phase 1: API Client | TLS certificate rejection (#13) | Per-connection TLS override, not global disable |
| Phase 1: Config | Plaintext credentials (#9) | Environment variables + .env from day one |
| Phase 1: Library | Wrong library choice (#10) | Wrap behind abstraction layer regardless of choice |
| Phase 2: Data Layer | SD card death from writes (#3) | Default to SSD, batch writes, WAL mode with tuned checkpointing |
| Phase 2: Data Layer | Query performance degradation (#12) | Composite indexes and retention policies in initial schema |
| Phase 2: WebSocket | Silent connection death (#7) | Heartbeat + exponential backoff + REST fallback |
| Phase 2: Polling | Over-polling (#6) | 30-second default, never below 15 seconds |
| Phase 2: Memory | RPi OOM kills (#11) | Explicit heap limits, bounded SQLite cache, streaming responses |
| Phase 3: Claude | Cost explosion (#4) | Delta-only payloads, tiered analysis, prompt caching, token budgets |
| Phase 3: Claude | Alert fatigue (#8) | Baseline learning period, consecutive confirmation, severity tiers |
| Phase 4: Hardening | Firmware compatibility (#5) | Compatibility matrix, structured error logging |

## Sources

- [Ubiquiti Community Wiki - UniFi Controller API](https://ubntwiki.com/products/software/unifi-controller/api)
- [Getting Started with the Official UniFi API - Ubiquiti Help Center](https://help.ui.com/hc/en-us/articles/30076656117655-Getting-Started-with-the-Official-UniFi-API)
- [UniFi Site Manager API - developer.ui.com](https://developer.ui.com/site-manager-api/gettingstarted)
- [node-unifi - GitHub](https://github.com/jens-maus/node-unifi)
- [unifi-client - npm](https://www.npmjs.com/package/unifi-client)
- [UniFi API Rate Limiting Discussion](https://github.com/Art-of-WiFi/UniFi-API-client/issues/194)
- [Unpoller - How It Works](https://unpoller.com/docs/poller/howitworks/)
- [Prometheus exporter polling frequency - unpoller#264](https://github.com/unpoller/unpoller/issues/264)
- [Home Assistant UniFi WebSocket disconnects - #118167](https://github.com/home-assistant/core/issues/118167)
- [Home Assistant UniFi periodic unavailability - #114196](https://github.com/home-assistant/core/issues/114196)
- [UniFi best practices - WebSocket patterns](https://github.com/uchkunrakhimow/unifi-best-practices)
- [Optimizing SQLite on Raspberry Pi](https://spin.atomicobject.com/sqlite-raspberry-pi/)
- [SQLite WAL documentation](https://sqlite.org/draft/wal.html)
- [Faraday-Software SQLite WAL fix for RPi - #272](https://github.com/FaradayRF/Faraday-Software/issues/272)
- [SD Card corruption prevention - Raspberry Pi Forums](https://forums.raspberrypi.com/viewtopic.php?t=112712)
- [Claude API Context Windows documentation](https://docs.claude.com/en/docs/build-with-claude/context-windows)
- [Claude API Rate Limits](https://platform.claude.com/docs/en/api/rate-limits)
- [LogicMonitor - 5 Ways to Avoid Alert Fatigue](https://www.logicmonitor.com/blog/network-monitoring-avoid-alert-fatigue)
- [ilert - 6 Best Practices for Tuning Monitoring Alerts](https://www.ilert.com/blog/6-best-practices-for-tuning-network-monitoring-alerts)
- [UDM API authentication differences - Ubiquiti Community](https://community.ui.com/questions/UDM-Pro-Unifi-API-Question/14e5fa72-4364-4958-b81f-fdded9e71a94)
- [CSRF token issues - gethomepage#1007](https://github.com/gethomepage/homepage/discussions/1007)
- [UniFi local admin for API - Art of WiFi](https://artofwifi.net/blog/use-local-admin-account-unifi-api-captive-portal)
- [Change API rate limit UDM Pro - Ubiquiti Community](https://community.ui.com/questions/Change-API-rate-limit-UDM-Pro/6db5f968-6d7c-4552-831c-6f933a763bcc)
