# REST API reference (index)

This page lists every HTTP route of the LogviewR server, grouped by mount path. It is an index: one line per route, with the authentication and rate limit of each group. For request and response schemas, read the route file named in each section.

🇫🇷 [Version française](API.fr.md)

> **Changes in 0.17.9.** Registration only creates the first admin, then answers 403. Every authenticated request re-reads the account (role from the DB; disabled, deleted or password-changed accounts lose their tokens); `PUT /api/users/:id` returns a fresh `token` after an own password change. Fail2ban plugin raw reads (`filters/:name`, `actions/:name`, `config`, `config/parsed`, `db-export`, backups, `backup/full`) are admin only. `GET /api/plugins[/:id]` hides credential settings from non-admins. `/ws/logs` is admin only. `GET /files/:fileId/logs` and `/files/:id/stats` apply the log directory check. `/api/users/check` no longer returns `userCount`.

> **Changes in 0.17.8.** `GET /api/system/server`, `/network` and `/server/docker` now need auth; `GET /api/system/environment` needs auth (30/min). `GET /api/metrics/prometheus` gives 404 while the export is off, otherwise needs the scrape token (`Bearer lvr_metrics_...`) or a session JWT, 60/min: **existing scrapers must add the token** ([EXPORTERS.md](EXPORTERS.md#scrape-token)). Log viewer reads by path only accept files under the plugin's configured log directories (403 otherwise). Admin only now: log viewer writes to sources, file entries and custom regexes, `POST /api/updates/config`, and every non-GET route of the Fail2ban plugin. `POST /api/system/security` checks its bounds (400). The client IP is read from `X-Forwarded-For` right to left, through trusted proxies only ([SECURITY.md](SECURITY.md#client-ip-and-trusted_proxy_ips)).

## Basics

### Base URL

All routes live on the LogviewR server, under `/api/` (port `3005` in development, the same origin as the web UI in production). WebSocket paths live under `/ws/`, the remote MCP endpoint under `/mcp`.

### Authentication (Bearer JWT)

Most routes need a JWT in the `Authorization` header:

```bash
# 1. Log in: the token is in result.token
curl -s -X POST http://localhost:3005/api/users/login \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"admin\",\"password\":\"$LOGVIEWR_PASSWORD\"}"
# -> { "success": true, "result": { "token": "eyJ...", "user": { ... } } }

# 2. Call any protected route with it
curl -s http://localhost:3005/api/users/me -H "Authorization: Bearer eyJ..."
```

- `POST /api/users/login` takes a JSON body `{ "username", "password" }` (both required). It is limited to 10 requests per minute per IP, and repeated failures lock the account for a while (HTTP 429, code `ACCOUNT_LOCKED`). The client IP comes from the TCP peer, or from `X-Forwarded-For` read right to left when the peer is a trusted proxy (loopback or `TRUSTED_PROXY_IPS`).
- Auth levels used below: **none** (public), **auth** (`requireAuth`: any valid token), **admin** (`requireAuth` + `requireAdmin`: token of an admin user).
- A missing or invalid token gives HTTP 401, a non-admin token on an admin route gives HTTP 403.
- WebSockets cannot send headers: pass the same JWT as `?token=<jwt>` (see [WebSocket](#websocket)).
- The remote MCP endpoint `/mcp` does **not** use the JWT: it takes an MCP access token (`lvr_mcp_...`), see [MCP](#mcp-json-rpc-endpoint-mcp).

### Response envelope

Every JSON route answers with an envelope:

```json
{ "success": true, "result": { ... } }
```

- Many routes report a functional error **inside** the envelope, with HTTP 200: `{ "success": true, "result": { "ok": false, "error": "..." } }`. Always check `result.ok` when it is present, not only the HTTP status.
- Unexpected errors (validation, auth, server error) go through the error handler: HTTP 4xx/5xx with `{ "success": false, "error": { "code": "...", "message": "..." } }`.
- Exceptions: `GET /api/health` (bare JSON), `GET /api/metrics/prometheus` and `/influxdb` (plain text), `GET /api/docs` (HTML), file downloads, `/mcp` (JSON-RPC 2.0).

### OpenAPI spec

A partial OpenAPI 3 spec (about 12 routes: metrics, plugins, config, favicon, users, system) is served by the server itself (admin only):

- `GET /api/docs/openapi.json`: the spec as JSON.
- `GET /api/docs`: Swagger UI page that renders it.

Source: `server/routes/api-docs.ts`. This page covers the other routes.

### Route count

About 262 HTTP routes plus 2 WebSocket paths. 107 of them belong to the deprecated Fail2ban plugin.

## Summary

| Mount path | Routes | Auth | Rate limit | Source |
|---|---|---|---|---|
| `/api/health` | 1 | none | none | `server/index.ts` |
| `/api/users` | 10 | mixed | per route (in-memory) | `server/routes/users.ts` |
| `/api/plugins` | 9 | auth / admin | 30/min on `npm/*` | `server/routes/plugins.ts` |
| `/api/plugins/fail2ban` | 107 | auth (GET) / admin (writes) | 300/min (all routes) | `server/plugins/fail2ban/Fail2banPlugin.ts` (deprecated) |
| `/api/banviewr` | 8 | auth / admin | 240/min | `server/routes/banviewr.ts` |
| `/api/log-viewer` | 41 | auth / admin | 150/min | `server/routes/log-viewer.ts` |
| `/api/logs` | 4 | admin | 30/min | `server/routes/logs.ts` |
| `/api/config` | 4 | admin | none | `server/routes/config.ts` |
| `/api/metrics` | 10 | mixed | 60/min on `prometheus` | `server/routes/metrics.ts` |
| `/api/docs` | 2 | admin | none | `server/routes/api-docs.ts` |
| `/api/database` | 6 | auth / admin | none | `server/routes/database.ts` |
| `/api/info` | 1 | auth | none | `server/routes/info.ts` |
| `/api/system` | 9 | auth / admin | 10/min on `security-status`, 30/min on `environment` | `server/routes/system.ts`, `systemServer.ts` |
| `/api/settings` | 6 | auth / admin | none | `server/routes/settings.ts` |
| `/api/mcp` | 15 | admin | 30/min | `server/routes/mcp.ts` |
| `/mcp` | 3 | MCP token | 60/min | `server/mcp/httpTransport.ts` |
| `/api/notifications` | 8 | auth / admin | none | `server/routes/notifications.ts` |
| `/api/updates` | 3 | auth / admin | none | `server/routes/updates.ts` |
| `/api/debug` | 4 | admin | none | `server/routes/debug.ts` |
| `/api/security` | 6 | admin | none | `server/routes/security.ts` |
| `/api/ip` | 1 | auth | 30/min | `server/routes/ipLookup.ts` |
| `/api/favicon` | 1 | auth | 120/min | `server/routes/favicon.ts` |
| `/api/favorites` | 3 | auth | 60/min | `server/routes/favorites.ts` |
| `/ws/logs`, `/ws/log-viewer` | 2 | JWT in query | none | `server/services/*WebSocket.ts` |

Rate limits are per client IP, over a 1 minute window. Unless stated otherwise they use `express-rate-limit`.

## Health

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | none | Liveness check: `{ status: "ok", timestamp }` (no envelope) |

## Users and sessions: `/api/users`

Rate limit: in-memory limiter per IP and route, values in the table (requests per minute).

| Method | Path | Auth | Limit | Purpose |
|---|---|---|---|---|
| GET | `/check` | none | 20 | Whether a first user exists (setup screen) |
| POST | `/register` | none | 5 | Create the first account (admin); 403 `REGISTRATION_CLOSED` once one exists (v0.17.9) |
| POST | `/login` | none | 10 | Log in, returns `{ token, user }` |
| POST | `/logout` | auth | | Log out (audit entry) |
| GET | `/me` | auth | 30 | Current user |
| GET | `/` | admin | | List users |
| GET | `/:id` | admin | | One user |
| POST | `/` | admin | | Create a user |
| PUT | `/:id` | auth | 10 | Update a user (self, or any user for an admin) |
| DELETE | `/:id` | admin | | Delete a user |

## Plugins: `/api/plugins`

Rate limit: 30/min on the three `npm/*` routes only.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/` | auth | List plugins with their config and status |
| GET | `/stats/all` | auth | Stats of all enabled plugins |
| GET | `/:id` | auth | One plugin |
| GET | `/:id/stats` | auth | Stats of one plugin |
| POST | `/:id/config` | admin | Save a plugin config (enable/disable, settings) |
| POST | `/:id/test` | admin | Test a plugin connection |
| POST | `/npm/detect-db` | admin | Find where NPM domains come from: `database.sqlite`, else `nginx/proxy_host/` (`source`: `sqlite`, `conf`, `none`) |
| POST | `/npm/detect-layout` | admin | Detect the NPM log layout |
| GET | `/npm/domain-map` | auth | NPM proxy host to domain map |

Each plugin can also mount its own router under `/api/plugins/<id>`. Only the Fail2ban plugin does. Note: this router is registered **after** the generic routes above, so a plugin route `GET /stats`, `POST /config` or `POST /test` would be shadowed by `/:id/stats`, `/:id/config` and `/:id/test` (Express: first registered wins). The Fail2ban plugin has none of these three.

## Fail2ban plugin (deprecated): `/api/plugins/fail2ban`

> **Deprecated.** The built-in Fail2ban plugin is replaced by the [BanviewR integration](BANVIEWR.md) and will be **removed in v0.18.0**. Do not build new clients on these routes: use `/api/banviewr` instead.

Auth: `requireAuth` on every route; every non-GET route (ban/unban, jails, filters, actions, config, ipset, iptables, blocklists, backups, restores, `db-import`) also needs **admin** since 0.17.8. `db-import` keeps only the real columns of each table (`PRAGMA table_info`) and quotes them. Rate limit: 300/min per IP across all routes (in-memory), plus 30/min on audit routes and 10/min on some write routes (`express-rate-limit`). 107 routes, by sub-area:

| Sub-area | Routes | What it covers |
|---|---|---|
| `check`, `check-npm`, `status`, `sync-state`, `sync-status`, `events/since`, `history` | 7 | Diagnostics, jail status, sync and ban history |
| `ban`, `unban`, `reload` | 3 | fail2ban-client actions |
| `jails/*` | 5 | Jail params, start, stop, create |
| `filters/*`, `actions/*` | 8 | Read, save and test filters and actions |
| `config/*` | 10 | fail2ban.conf / jail.local read and write, raw edit, vacuum, service, maintenance reset |
| `whitelist/*` | 2 | Whitelist stats, safe IPs that are banned |
| `map/*`, `geo/:ip`, `dns/batch`, `ip/:ip`, `tracker`, `failing-ips`, `bans-today`, `tops/*` | 13 | Map, geolocation, reverse DNS, per IP view, top lists |
| `audit/*`, `app-audit`, `firewall-audit` | 5 | Audit views |
| `iptables/*` | 16 | Rules, tables, ban/unban, backups, rollback |
| `ipset/*` | 14 | Sets, entries, import, history, backups |
| `nftables` | 1 | nftables ruleset |
| `blocklists/*` | 7 | External blocklists: status, refresh, add, remove, test |
| `logs`, `logs/tail` | 2 | fail2ban log |
| `db-export`, `db-import`, `db-snapshot(s)/*`, `backup/*` | 14 | Database export/import, snapshots, full backup and restore |

## BanviewR integration: `/api/banviewr`

Auth: `requireAuth` on the whole router, `requireAdmin` where noted. Rate limit: 240/min (applied before auth). Read only towards BanviewR: see [BANVIEWR.md](BANVIEWR.md).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/config` | admin | BanviewR URL, on/off (the token is write-only) |
| POST | `/config` | admin | Save the settings |
| POST | `/test` | admin | Test the saved settings |
| POST | `/migrate` | admin | Switch from the Fail2ban plugin (test, enable BanviewR, disable Fail2ban) |
| GET | `/status` | auth | Is the integration usable, BanviewR UI URL |
| GET | `/banned-ips` | auth | Active banned addresses (log viewer badges) |
| GET | `/ip/:ip` | auth | History, active bans and blocklists of one address |
| GET | `/api/*path` | auth | Allow-listed BanviewR read routes, forwarded (for example `/api/banviewr/api/all/stats`) |

## Log viewer: `/api/log-viewer`

Auth: `requireAuth` on the whole router, `requireAdmin` where noted. Rate limit: 150/min (applied before auth). 41 routes. Reads by path (marked *guarded*) only accept files under the plugin's configured log directories, else HTTP 403 "This file is outside the log directories configured for this plugin" (see [LOG_VIEWER.md](LOG_VIEWER.md#which-files-can-be-read)). A `basePath` sent to `files`, `scan`, `files-direct` or `detected-files` is only honoured for admins.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/sources` | auth | List log sources |
| POST | `/sources` | admin | Create a source |
| GET | `/sources/:id` | auth | One source |
| PUT | `/sources/:id` | admin | Update a source |
| DELETE | `/sources/:id` | admin | Delete a source |
| GET | `/sources/:id/stats` | auth | Stats of a source |
| GET | `/files` | auth | List registered log files |
| PUT | `/files/:id` | admin | Update a file entry |
| DELETE | `/files/:id` | admin | Delete a file entry |
| GET | `/files/:id/stats` | auth | Stats of a file |
| GET | `/files/:fileId/logs` | auth | Parsed lines of a registered file |
| GET | `/plugins/:pluginId/files` | auth | Files of a plugin |
| POST | `/plugins/:pluginId/scan` | auth | Scan a plugin's log directory |
| GET | `/plugins/:pluginId/files-direct` | auth | List files on disk without the database |
| GET | `/plugins/:pluginId/detected-files` | auth | Files detected for a plugin |
| POST | `/plugins/:pluginId/read-direct` | auth | Read and parse a file by path (guarded) |
| POST | `/plugins/:pluginId/read-raw` | auth | Read raw lines of a file by path (guarded) |
| GET | `/plugins/:pluginId/stats` | auth | Stats of a plugin's files |
| POST | `/plugins/:pluginId/detect-format` | auth | Detect the log format of sample lines (guarded) |
| GET | `/plugins/:pluginId/default-regex` | auth | Default parsing regex |
| GET | `/plugins/:pluginId/regex-config` | auth | Custom regex of a plugin/file |
| PUT | `/plugins/:pluginId/regex-config` | admin | Save a custom regex |
| DELETE | `/plugins/:pluginId/regex-config` | admin | Remove a custom regex |
| GET | `/plugins/:pluginId/custom-regex-count` | auth | Number of custom regexes |
| GET | `/custom-regexes` | auth | All custom regexes |
| POST | `/generate-regex` | auth | Generate a regex from a sample line |
| POST | `/search-all` | auth | Search across all log files |
| GET | `/domains?q=` | auth | Domains (NPM proxy hosts, Apache vhosts) matching `q`: aliases, resolved IP, NPM target, current log files |
| GET | `/error-summary` | auth | Error summary across files |
| GET | `/error-summary/progress` | auth | Progress of the error summary |
| POST | `/error-summary/invalidate` | auth | Clear the error summary cache |
| POST | `/error-summary/analyze-file` | auth | Analyze one file for the summary (guarded) |
| GET | `/largest-files` | auth | Largest log files |
| GET | `/analytics` | auth | Log analytics (see [LOG_ANALYTICS.md](LOG_ANALYTICS.md)) |
| GET | `/analytics/progress` | auth | Analytics computation progress |
| GET | `/analytics/calendar` | auth | Calendar heatmap data |
| GET | `/analytics/rollup` | auth | Pre-aggregated rollups |
| GET | `/os-type` | auth | Host OS detection |
| GET | `/rsyslog-files` | auth | Files declared in rsyslog config |
| GET | `/detect-logging-services` | auth | Detect journald, rsyslog, syslog-ng |
| GET | `/log-rotation-info` | auth | Log rotation detection |
| GET | `/default-log-files` | auth | Default log files for the host OS |

## Application logs: `/api/logs`

Auth: admin. Rate limit: 30/min.

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | Activity log entries (filters, pagination) |
| GET | `/count` | Number of entries |
| DELETE | `/cleanup` | Delete old entries |
| DELETE | `/` | Delete all entries |

## Configuration file: `/api/config`

Auth: admin. Rate limit: none.

| Method | Path | Purpose |
|---|---|---|
| GET | `/export` | Export the configuration (`logviewr.conf` format) |
| POST | `/import` | Import a configuration |
| GET | `/file` | Read the configuration file on disk |
| POST | `/sync` | Sync the file and the database |

## Metrics: `/api/metrics`

Rate limit: 60/min on `/prometheus` only.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/prometheus` | scrape token or auth | Prometheus text export. 404 while the export is off; otherwise `Authorization: Bearer <scrape token>` (`lvr_metrics_...`, from Settings > Metrics > Prometheus) or a session JWT. See [EXPORTERS.md](EXPORTERS.md#scrape-token) |
| GET | `/prometheus/audit` | admin | Self-test of the Prometheus endpoint |
| GET | `/influxdb` | admin | InfluxDB line protocol export |
| GET | `/config` | admin | Metrics export settings |
| POST | `/config` | admin | Save metrics export settings (generates the scrape token when Prometheus is on and the token is empty) |
| GET | `/mqtt/config` | admin | MQTT settings |
| POST | `/mqtt/config` | admin | Save MQTT settings |
| POST | `/mqtt/test` | admin | Test the MQTT broker connection |
| POST | `/mqtt/publish` | admin | Publish now |
| GET | `/mqtt/status` | auth | MQTT connection status |

## API docs: `/api/docs`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/` | admin | Swagger UI page (HTML) |
| GET | `/openapi.json` | admin | Partial OpenAPI 3 spec |

## Database: `/api/database`

Rate limit: none.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/stats` | auth | SQLite page size and count, cache size, synchronous mode, journal mode, database size |
| GET | `/config` | admin | SQLite performance settings (journal mode, synchronous, cache size, page size, busy timeout, temp store, Docker tuning) |
| POST | `/config` | admin | Save SQLite settings |
| POST | `/apply-config` | admin | Apply the settings now |
| GET | `/health` | admin | Integrity and health check |
| POST | `/vacuum` | admin | Run VACUUM |

## Info: `/api/info`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/changelog` | auth | CHANGELOG content (What's new) |

## System: `/api/system`

Two routers share this mount (`system.ts` then `systemServer.ts`); their paths do not overlap.

| Method | Path | Auth | Limit | Purpose |
|---|---|---|---|---|
| GET | `/environment` | auth | 30/min | Runtime environment (npm, Docker dev, Docker prod) |
| GET | `/security-status` | none | 10/min | Whether `JWT_SECRET` is too short (public since v0.17.11: the login screen calls it) |
| GET | `/security` | auth | | Security settings |
| POST | `/security` | admin | | Save security settings (attempts 3 to 10, lockout 5 to 60 minutes, else 400; kept in memory only) |
| GET | `/general` | admin | | General settings |
| PUT | `/general` | admin | | Save general settings |
| GET | `/server` | auth | | Host CPU, memory, disks, uptime |
| GET | `/network` | auth | | Host network traffic |
| GET | `/server/docker` | auth | | Docker containers info |

Since 0.17.8 the three `systemServer.ts` routes need `requireAuth`; the metrics and MQTT exporters read the same data in process (`collectSystemInfo()`, `collectNetworkInfo()`).

## Settings: `/api/settings`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/theme` | auth | Theme settings |
| POST | `/theme` | admin | Save theme settings (global; colors validated, since v0.17.11) |
| GET | `/stats-ui` | auth | Stats display settings |
| POST | `/stats-ui` | auth | Save stats display settings |
| GET | `/analysis` | auth | Analysis settings |
| PUT | `/analysis` | admin | Save analysis settings |

## MCP admin: `/api/mcp`

Auth: admin on the whole router. Rate limit: 30/min. See [MCP_SERVER.md](MCP_SERVER.md).

| Method | Path | Purpose |
|---|---|---|
| GET | `/config` | MCP server settings |
| POST | `/config` | Save MCP settings |
| GET | `/status` | MCP status |
| GET | `/write-config` | Write tools settings |
| POST | `/write-config` | Save write tools settings |
| GET | `/pending` | Write actions waiting for approval |
| POST | `/pending/:id/approve` | Approve a pending action |
| POST | `/pending/:id/reject` | Reject a pending action |
| GET | `/audit` | MCP audit log |
| GET | `/http-config` | Remote HTTP transport settings |
| POST | `/http-config` | Save remote HTTP settings |
| GET | `/tokens` | List MCP access tokens |
| POST | `/tokens` | Create a token (shown once) |
| DELETE | `/tokens/:id` | Revoke a token |
| DELETE | `/tokens/:id/permanent` | Delete a revoked token |

## MCP JSON-RPC endpoint: `/mcp`

Streamable HTTP transport, stateless, only when enabled in Settings > MCP. Auth: `Authorization: Bearer lvr_mcp_...` (MCP token, not the JWT), plus an IP allowlist. Rate limit: 60/min. Full guide: [MCP_SERVER.md](MCP_SERVER.md).

| Method | Path | Purpose |
|---|---|---|
| POST | `/mcp` | JSON-RPC 2.0 MCP requests |
| GET | `/mcp` | 405 (stateless, no SSE stream) |
| DELETE | `/mcp` | 405 (no session to delete) |

## Notifications: `/api/notifications`

Rate limit: none.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/prefs` | auth | Notification preferences |
| POST | `/prefs` | admin | Save preferences |
| GET | `/webhooks` | admin | List webhooks |
| POST | `/webhooks` | admin | Create a webhook |
| PUT | `/webhooks/:id` | admin | Update a webhook |
| DELETE | `/webhooks/:id` | admin | Delete a webhook |
| POST | `/webhooks/:id/test` | admin | Send a test message |
| POST | `/telegram/verify` | admin | Check a Telegram bot token / chat |

## Updates: `/api/updates`

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/check` | auth | Check for a new release (`releaseSummary`: one-line `{ headline, more }` for the banner, v0.18.0) |
| GET | `/config` | auth | Update check settings |
| POST | `/config` | admin | Save update check settings |

## Debug: `/api/debug`

Auth: admin.

| Method | Path | Purpose |
|---|---|---|
| GET | `/config` | Log level settings |
| POST | `/config` | Save log level settings |
| GET | `/logs` | Server log buffer |
| DELETE | `/logs` | Clear the log buffer |

## Security: `/api/security`

Auth: admin.

| Method | Path | Purpose |
|---|---|---|
| GET | `/audit` | Security audit entries |
| GET | `/audit/stats` | Audit stats |
| GET | `/audit/export` | Export the audit log |
| GET | `/notifications` | Security notifications |
| GET | `/blocked` | Blocked users/IPs (brute force protection) |
| POST | `/blocked/:identifier/unblock` | Unblock a user or IP |

## IP lookup: `/api/ip`

Rate limit: 30/min (applied before auth).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/:ip/lookup` | auth | Geolocation, whois, hostname and known provider of an IP |

## Favicons: `/api/favicon`

Rate limit: 120/min (applied before auth). Details: [FAVICONS.md](FAVICONS.md).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/:domain` | auth | Site favicon as a data URI, fetched by the server, cached |

## Favorite log files: `/api/favorites`

Per user (v0.18.0). Rate limit: 60/min. A favorite only stores a reference: opening the file still goes through `/api/log-viewer` and its path guard. Limit: 50 per user.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/` | auth | The caller's favorites `{ favorites: [{ id, pluginId, filePath, logType, createdAt }] }` |
| POST | `/` | auth | Add `{ pluginId, filePath, logType }` (no-op if already there) |
| DELETE | `/?pluginId=...&filePath=...` | auth | Remove one |

## WebSocket

Both endpoints read the JWT from the query string and close with code `4401` when it is missing or invalid.

| Path | Purpose |
|---|---|
| `/ws/logs?token=<jwt>` | Live stream of the application's own logs |
| `/ws/log-viewer?token=<jwt>` | Live tail of log files; client messages `subscribe`, `unsubscribe`, `filter`. `subscribe` only accepts files under the plugin's configured log directories (else an `error` message) |

Behind a reverse proxy, see [NGINX_WEBSOCKET_CONFIG.md](NGINX_WEBSOCKET_CONFIG.md).
