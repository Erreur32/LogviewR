# Environment Variables

> 🇫🇷 [Lire en français](./VARIABLES_ENVIRONNEMENT.fr.md)

LogviewR reads its environment variables from the process (`process.env`) at startup. In Docker, they come from the `environment:` block of the compose file, which itself substitutes `${VAR:-default}` from your shell or from a `.env` file next to the compose file. Most settings (public URL, JWT lifetime, MCP, BanviewR, plugins) can also be changed from the web UI and are stored in SQLite; when a variable and a UI value both exist, the table says which one wins. Defaults below are the ones in the code, not in the compose files (those are listed in [Which compose file sets what](#which-compose-file-sets-what)).

## Server and network

| Variable | Default | Effect |
|---|---|---|
| `PORT` | `3000` if `NODE_ENV=production`, else `3005` (`server/config.ts`). The Docker image sets `3000`. | Port the Express server (API, WebSocket, built frontend) listens on, bound to `0.0.0.0`. In dev, Vite also proxies `/api` and `/ws` to it. |
| `NODE_ENV` | unset (`npm run dev:server` sets `development`, `npm start` and the Docker image set `production`) | `production`: serves the built frontend from `dist/`, same-origin CORS only, HSTS header, debug logs off by default. Anything else: dev CORS list (localhost/192.168.x.x on 5175 and 3000, any 127.0.0.1 port), debug logs on. |
| `TZ` | `Europe/Paris` in the compose files | Process time zone (standard Node behavior) and the `timezone=` value written in the `[app]` section when LogviewR exports `logviewr.conf`. |
| `PUBLIC_URL` | none | Public URL (e.g. `https://logs.example.com`) used in the startup banner and generated links. The value saved in Administration wins over this variable. |
| `DASHBOARD_URL` | none | Legacy alias of `PUBLIC_URL`, read only when `PUBLIC_URL` is unset. |
| `DASHBOARD_PORT` | `PORT` in production, `VITE_PORT` or `5175` in dev | Display only: port shown in the startup banner URLs when no public URL is set (set it only with a bridge `ports:` mapping), and in dev the port the browser uses for Vite HMR. It does not change the listening port (use `PORT`). Since v0.17.11 the production default follows `PORT` (was a fixed 7500) and the Docker dev default is the Vite port (was 3777, from a removed compose file). |
| `SERVER_PORT` | `3779` (Docker dev banner) | Display only in the Docker dev banner. In `vite.config.ts` it is a fallback proxy target when `PORT` is unset. |
| `VITE_PORT` | `5175` | Port of the Vite dev server (`vite.config.ts`), also shown in the npm dev banner. |
| `HOST_IP` | none | Host IP shown in the startup banner when running in Docker. Without it, LogviewR guesses from `/host/proc/net/route`, which may return the Docker gateway. |
| `CORS_ORIGIN` | none (same-origin only) | Production only: an extra origin allowed by CORS, for a frontend served from another host. Ignored in dev. |
| `TRUSTED_PROXY_IPS` | none (loopback `127.0.0.1`, `::1` always trusted) | Comma-separated IPs/CIDRs of reverse proxies whose `X-Forwarded-For` is trusted when resolving the client IP (rate limits, allowlists outside `/mcp`). |
| `GITHUB_TOKEN` | none | Optional token for the GitHub API in the update checker (`server/routes/updates.ts`), raises the rate limit. `scripts/check-docker-build.js` also accepts `GH_TOKEN`. |
| `BANVIEWR_URL` | none | BanviewR base URL for the read-only fail2ban view. Wins over the value set in Administration > BanviewR. See [BANVIEWR.md](./BANVIEWR.md). |
| `BANVIEWR_TOKEN` | none | BanviewR token with the `read` scope. Wins over the value set in Administration. |

## Security and auth

| Variable | Default | Effect |
|---|---|---|
| `JWT_SECRET` | none | Secret used to sign login tokens. If unset (or set to a known placeholder such as `change-me-in-production-please-use-strong-secret`), LogviewR generates a random secret and stores it in the database, so sessions survive restarts; a warning is logged and the security panel reports it. Set your own to control token invalidation: generate it with `openssl rand -base64 32` and put it in `.env`. Never commit it. |
| `JWT_EXPIRES_IN` | `7d` | Login token lifetime. The value saved in Administration (`jwt_expires_in` in the database) wins over this variable. |
| `REQUIRE_HTTPS` | `false` | Only `true` is recognized. Since v0.17.11 it is enforced: plain HTTP page loads are redirected to `https://`, API calls get 403 `HTTPS_REQUIRED`. HTTPS means a TLS socket, or `X-Forwarded-Proto: https` set by a trusted proxy (loopback or `TRUSTED_PROXY_IPS`); local calls without that header (Docker healthcheck) still pass. Make sure your proxy sends `X-Forwarded-Proto` before turning it on. |

## Paths and Docker

| Variable | Default | Effect |
|---|---|---|
| `DATABASE_PATH` | `<project root>/data/dashboard.db` (in Docker: `/app/data/dashboard.db`) | SQLite file. `:memory:` is accepted (used by tests). |
| `CONFIG_FILE_PATH` | `config/logviewr.conf` at the project root (in Docker: `/app/config/logviewr.conf`) | INI file LogviewR imports from and exports to. |
| `HOST_ROOT_PATH` | `/host` | Where the host filesystem is mounted inside the container. Host logs, `/proc`, `/sys`, os-release and fail2ban files are read under this prefix when running in Docker. See [HOST_ROOT_PATH.md](./HOST_ROOT_PATH.md). |
| `ADM_GID` | `4` | Compose only (`group_add`), not read by the app: GID of the host `adm` group, so the container can read `/var/log`. Change it if your host uses another GID. |
| `CONTAINER_NAME` | container hostname, else `LogviewR` | Name shown in the startup banner and system info when running in Docker. |
| `DOCKER`, `DOCKER_CONTAINER` | unset | Setting either to `true` forces Docker mode (host paths under `HOST_ROOT_PATH`). Usually not needed: Docker is also detected from `/proc/self/cgroup` and `/.dockerenv`. |
| `DOCKER_IMAGE` | none | Image name shown in the system info panel. |

## MCP

Details, client setup and security model: [MCP_SERVER.md](./MCP_SERVER.md).

| Variable | Default | Effect |
|---|---|---|
| `LOGVIEWR_MCP_ACTOR` | `unknown-mcp-agent` | stdio transport: actor name recorded in the audit trail for write actions. HTTP calls use `http:<token name>` instead. |
| `LOGVIEWR_MCP_SCOPE` | `read` | stdio transport: only `read_write` enables write tools (ban/unban, start/stop jail); any other value means read-only. Write actions also need to be enabled in Settings > MCP. |
| `LOGVIEWR_MCP_WRITE_RATE_LIMIT` | `5` | Max confirmed write actions per 60 s window. |
| `LOGVIEWR_MCP_TOKEN` | none | Not read by LogviewR: client-side variable used in the MCP client config examples to hold the HTTP bearer token. |
| `MCP_HTTP_ALLOWED_IPS` | none (private LAN ranges and loopback when no allowlist exists at all) | Comma-separated IPs/CIDRs allowed on `/mcp`, merged with the allowlist set in Settings > MCP (cannot be relaxed from the UI). Has no effect while the HTTP transport is disabled (default). |
| `MCP_HTTP_ALLOWED_ORIGINS` | none | Comma-separated `Origin` values accepted on `/mcp`, only for browser-based clients (DNS rebinding protection). Native clients send no `Origin`. |
| `MCP_TRUSTED_PROXY_IPS` | none (loopback always trusted) | Comma-separated IPs/CIDRs of reverse proxies whose `X-Forwarded-For` is honored on `/mcp`. Needed only when the proxy runs on another machine. |

## Debug

| Variable | Default | Effect |
|---|---|---|
| `DEBUG` | unset | `true` enables verbose logs in the system/server routes. The host-system plugin and rsyslog parser log extra details for any non-empty value. |
| `DEBUG_VERBOSE` | unset | `true`: same effect as `DEBUG=true` for the system/server routes. |
| `DEBUG_SYSTEM` | unset | `true`: same effect as `DEBUG=true` for the system/server routes. |
| `DEBUG_PARSER` | unset | `true`: logs parsing details in the Nginx and Apache parsers. |
| `DEBUG_UPGRADE` | unset | `true`: logs every HTTP upgrade (WebSocket) request. |

## UI defaults

These three are only written into the `[app]` section when LogviewR exports `logviewr.conf`; the live UI language and theme are chosen in the app, not from these variables.

| Variable | Default | Effect |
|---|---|---|
| `LANGUAGE` | `fr` | `language=` value in the exported config. Note: `LANGUAGE` is also a standard locale variable on many Linux systems (e.g. `en_US:en`), which then ends up in the file. |
| `THEME` | `dark` | `theme=` value in the exported config. |
| `TZ` | `Europe/Paris` | `timezone=` value in the exported config (see Server and network). |

## Removed

No longer read anywhere in the code: `FREEBOX_HOST` (Freebox plugin removed), `VITE_ANALYTICS_HOST` and `VITE_ANALYTICS_SITE_ID` (Rybbit analytics plumbing removed; delete them from old `.env` files). `docker-compose.dev.yml` no longer exists.

## Which compose file sets what

All three files use `network_mode: host`, so `PORT` is the port reachable on the host (no port mapping).

| File | Image | `environment:` set | Defaults |
|---|---|---|---|
| `docker-compose.yml` | `ghcr.io/erreur32/logviewr:latest` | `JWT_SECRET`, `PORT`, `HOST_IP`, `HOST_ROOT_PATH`, `CONFIG_FILE_PATH`, `TZ`; `ADM_GID` via `group_add` | `PORT=7500`, `HOST_ROOT_PATH=/host`, `CONFIG_FILE_PATH=/app/config/logviewr.conf`, `TZ=Europe/Paris`, `ADM_GID=4`; data in `./data` |
| `docker-compose.fail2ban.yml` | same as above | same as above, plus commented examples for `BANVIEWR_URL`, `BANVIEWR_TOKEN`, `MCP_HTTP_ALLOWED_IPS`, `MCP_HTTP_ALLOWED_ORIGINS`, `MCP_TRUSTED_PROXY_IPS` | same as above |
| `docker-compose.local.yml` | built from the local `Dockerfile` | same list as `docker-compose.yml` | `PORT=5175`; data in the `logviewr_data_local` volume |

`NODE_ENV=production` and `PORT=3000` come from the `Dockerfile`; the compose `PORT` overrides the latter. `DATABASE_PATH` is never set by compose, so the database is `/app/data/dashboard.db`.

## Dev mode ports

`npm run dev` starts two processes:

- **Vite** (`vite.config.ts`) on port `5175` (`VITE_PORT`). Open `http://localhost:5175`.
- **Backend** (`tsx watch server/index.ts`, `NODE_ENV=development`) on port `3005` (`PORT`, default from `server/config.ts`).

Vite proxies `/api` and `/ws` to `http://127.0.0.1:${PORT || SERVER_PORT || 3005}`, so the browser only talks to 5175. If you change the backend port, export the same `PORT` for both processes (for example in `.env` loaded by your shell), otherwise the proxy targets the wrong port.
