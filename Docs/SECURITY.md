# Security settings and protections

🇫🇷 [Version française](SECURITY.fr.md)

This page covers what LogviewR does to protect its own login and API: brute-force protection on the login form, blocked IPs and accounts, the security audit log, security notifications, session lifetime, the JWT secret, the suspicious-entry detection on your web logs (with its excluded IPs), the reverse proxy setup, and the access rules of sensitive routes. It ends with a hardening checklist.

Everything here is on by default. There is nothing to install.

## Where to find it

| Place | What is there |
|---|---|
| **Settings → Security → Users** | **Authentication** section: **Session expiration delay** (admin only) |
| **Settings → Security → Protection** | **Attack protection** (login lockout) and **Blocked IPs and accounts** |
| **Settings → Security → Network** | **CORS configuration** |
| **Settings → Security → Logs** | Event journal of the application (`/api/logs`), filtered by level |
| **Settings → Analysis** | **Security check** column: suspicious entries detection and **Excluded IPs** |

The Security tab needs an admin account to change anything. Click **Save settings** at the bottom of the Protection and Users sub-tabs after a change (an **Unsaved changes** banner reminds you). The Analysis tab saves by itself a moment after each change (**Saving…**).

## Brute-force protection on the login

### How it works

Every failed login, wrong password or wrong two-factor code, adds one to each of three counters (since v0.24.0):

| Counter | Lock after | What is refused | Name in the list |
|---|---|---|---|
| An account from one address | 5 failures (**Maximum login attempts**) | this account from this address | `login:<address> <username>` |
| An address, all accounts together | 20 failures | every login from this address | `ip:<address>` |
| An account from everywhere | 100 failures | this account | `user:<username>` |

1. A counter lives for the **tracking window**: 30 minutes from its first failure. A lock lasts **Lockout duration** minutes, then the count starts again from zero.
2. While locked, a login is refused with HTTP 429 before the password is even checked: `ACCOUNT_LOCKED` or `IP_BLOCKED`.
3. An attempt is counted before it is checked, and taken back when it was right: requests sent together cannot slip under the limit.
4. A complete sign-in clears the counters of the account, never the one of the address. With two-factor, the right password alone clears nothing.
5. An IPv6 client counts by its /64 network.
6. Independently, the login route accepts at most 10 requests per minute per IP (HTTP 429 `RATE_LIMITED`). Registration is limited to 5 per minute.

Counters and locks are kept **in the database**: a restart lifts nothing.

Behind a reverse proxy on another machine, declare it ([how](#client-ip-and-trusted_proxy_ips)): otherwise every visitor has the address of the proxy, and shares its counter.

Since v0.17.11:

- The lock of a whole **account** does not hold back the address it last signed in from (that address keeps its own two limits). Before, anyone could keep the admin locked out just by failing logins with the admin username.
- An unknown username and a wrong password get the same answer (`Invalid credentials`) in the same time; "account disabled" is only told when the password is right. The login form no longer reveals which usernames exist.

### Settings

**Settings → Security → Protection → Attack protection**

| Setting | Default | Effect |
|---|---|---|
| **Maximum login attempts** | 5 | Failures allowed for one account from one address, and wrong two-factor codes of an account. The field accepts 3 to 10. The limits of 20 per address and 100 per account do not change. |
| **Lockout duration** | 15 minutes | How long a lock lasts. The field accepts 5 to 60. |
| **Tracking window** | 30 minutes | Period over which failures are counted. Shown **(read-only)**: it cannot be changed. |

The green **Protection active** box sums up the values in use.

Both values are kept in the database (since v0.24.0; before, a restart put them back to 5 and 15).

The server checks the same bounds as the fields: `POST /api/system/security` with fewer than 3 or more than 10 attempts, or a lockout outside 5 to 60 minutes, is refused with HTTP 400 ("Login attempts must be 3 to 10 and lockout duration 5 to 60 minutes") and nothing is changed.

### Blocked IPs and accounts

**Settings → Security → Protection → Blocked IPs and accounts** lists every lock right now, named as in the table above, with the number of failures and the remaining time (**Blocked for:**). Click **Refresh** to reload the list.

To lift a lock, click **Unblock** on its line. The counter is erased, so the next failure starts again from 1. When several lines concern the same person, unblock each of them.

### Example

With the defaults, someone tries 5 wrong passwords for `admin` from `203.0.113.7` within 30 minutes:

- the list shows one line, `login:203.0.113.7 admin`, with 5 attempts and about 15 minutes left;
- for 15 minutes, `admin` cannot log in from `203.0.113.7`, but can from anywhere else;
- with other usernames, `203.0.113.7` is locked as a whole at 20 failures;
- an admin already logged in can click **Unblock** to end it early.

## Two-factor sign-in

Since v0.24.0, each account can ask for a 6 digit code after the password. It is off by default and changes nothing until it is turned on.

**Turn it on:** profile page, **Two-factor sign-in**. Type the password, scan the QR code with an authenticator app (Aegis, Google Authenticator, Bitwarden...), type the code it shows, then write down the ten recovery codes, shown once. The other sessions of the account are closed.

- **Recovery codes:** each one replaces a code of the app once. New ones, or turning two-factor off, need the password and a code. Those made before v0.24.1 are shorter: they still work, but make new ones, the profile page reminds you.
- **Wrong codes:** counted like wrong passwords, and also per account, whatever the address, with **Maximum login attempts**. That lock (`code:<account number>` in the list of blocked accounts) holds from every address, and typing the right password does not reset the count. A code works only once.
- **Lost phone and recovery codes:** an admin removes it from **Settings → Security → Users**. If you are the only admin, run this on the server; the password stays the same:

```bash
docker exec -u node logviewr node_modules/.bin/tsx server/cli/disableTwoFactor.ts <username>
```

The QR code is drawn by LogviewR: the secret is never sent to another service. It is kept encrypted in the database (AES-256-GCM). The key is a file of its own next to it, `data/secret.key`, made at the first start and readable by LogviewR only.

- **Back up `secret.key`, apart from the database:** a copy of the database alone does not give the codes, a copy of the whole `data` folder does.
- **Key lost:** the sign-in says so. Use a recovery code, turn two-factor off with another one, then turn it on again. Putting the file back works at once, without a restart.

 MCP and Prometheus tokens do not use it.

## Session lifetime

**Settings → Security → Users → Authentication**

| Setting | Default | Effect |
|---|---|---|
| **Session expiration delay** | 168 hours (7 days) | Lifetime of the login token, 1 to 168 hours. Stored in the database and wins over the `JWT_EXPIRES_IN` variable. Only new logins get the new value; open sessions keep their original expiry. |

The browser keeps the session in a cookie that no script of the page can read (`HttpOnly`), so an injected script cannot carry it away. It is never sent in clear once you come through HTTPS (`Secure`), and LogviewR only accepts it from its own pages: another site, even on the same domain, gets 403 `CROSS_ORIGIN`. Until v0.24.1 the session was a token in the browser storage: it is ended at the first visit, and everyone signs in again once. Scripts keep their Bearer token, see [API.md](API.md#authentication).

Over plain HTTP, a cookie is sent to every service of the same host name, whatever its port: prefer HTTPS with a name of its own for LogviewR.

Logging out revokes the session on the server side.

Since v0.17.9 every request also checks the account behind the token: the role is read from the database (a demotion applies at once), and a token stops working when its account is disabled or deleted, or when its password changes (the session that changed the password gets a fresh token; every other session is logged out). Open WebSockets re-check this every 30 seconds.

## Account creation

On a fresh install the first account created becomes admin. Since v0.17.9 registration then **closes**: `POST /api/users/register` answers 403 `REGISTRATION_CLOSED` as soon as one account exists, and only an admin can add accounts (**Settings → Security → Users**). Before, anyone reaching the login page could create a `user` account and read logs.

## JWT secret

Login tokens are signed with `JWT_SECRET`.

- **Not set, or set to a known placeholder** (`change-me-in-production-please-use-strong-secret`, `dev_secret_change_in_production`): LogviewR derives a strong secret from `data/secret.key`, the same across restarts. Before v0.24.0 a generated secret was in the database, where a copy of it was enough to open a session: the update ends those sessions once, and everyone signs in again.
- **Set to your own value**: that value is used. Changing it later logs out every user (all existing tokens become invalid). If it is shorter than 32 characters, a warning is logged at startup, sent as a security notification, and shown as **JWT_SECRET too short** on the login screen and in the Security tab.

Generate one and put it in the `.env` next to your compose file:

```bash
echo "JWT_SECRET=$(openssl rand -base64 32)" >> .env
docker compose up -d
```

Never commit `.env`. For 401 errors after a restart, see [JWT_SECRET_FIX.md](JWT_SECRET_FIX.md).

## Security audit log and notifications

### Security notifications

LogviewR raises a security notification on these events: failed login, successful login, account or IP locked, IP unblocked, security settings changed, refused MCP HTTP access (missing or bad token, IP not allowed, foreign Origin), and default JWT secret at startup.

Each notification is:

- written to the server log with the `Security` tag (`docker logs logviewr`), as info, warning or error;
- kept in memory (last 1000, cleared on restart), readable with `GET /api/security/notifications`;
- counted in the Prometheus metrics (see below).

There is no screen for them in the UI, and they are **not** sent by email, webhook or MQTT.

### Audit log

`GET /api/security/audit` returns the security entries stored in the database (application log, `resource = security`). Today only events tied to a user ID are stored: **successful logins** and **security settings changes** (lockout values, session lifetime). Failed logins, locks and MCP refusals appear only in the server log and in the in-memory notifications.

- `GET /api/security/audit/stats`: counts over the last 24 hours, plus the current blocked list.
- `GET /api/security/audit/export?format=csv` (or `json`): downloads up to 10000 entries, optional `startDate` and `endDate` (milliseconds since epoch).

These entries also show in **Settings → Security → Logs** (the event journal), mixed with the other application events. That journal keeps everything until you delete it (**Effacer tous les logs**) or call `DELETE /api/logs/cleanup?daysToKeep=90`.

Example, export the audit log as CSV (the token comes from `POST /api/users/login`, see [API.md](API.md)):

```bash
curl -s -H "Authorization: Bearer $LOGVIEWR_TOKEN" \
  "http://127.0.0.1:7500/api/security/audit/export?format=csv" -o audit.csv
```

### Prometheus metrics

`GET /api/metrics/prometheus` includes LogviewR's own security counters: `logviewr_auth_login_success_total`, `logviewr_auth_login_failed_total` (currently always 0: failures are not counted there), `logviewr_auth_login_blocked_total`, `logviewr_auth_ip_blocked_total`, `logviewr_security_events_total{level=...}`, `logviewr_security_settings_changed_total` and the gauge `logviewr_security_blocked_ips_count`. These are not fail2ban metrics and stay after the BanviewR migration.

## Suspicious entries in your web logs

This is a different feature: it does not block anything. During the error analysis (**Analysis** page, shield icon in the footer), LogviewR scans the last lines of your Apache, Nginx and NPM access logs and flags suspicious entries. Files with findings get a **Suspicious** badge with the count.

**Settings → Analysis → Security check**

| Setting | Default | Effect |
|---|---|---|
| **Enable suspicious entries detection** | on | Turns the whole pass on or off. |
| **Flag 403 / 401 (forbidden / unauthorized)** | on | Counts 403 and 401 responses. |
| **Flag injection attempts (SQL, XSS, etc.)** | on | Looks for known attack patterns (XSS, SQLi, path traversal, command injection, sensitive-file probing) in URLs. |
| **Flag brute-force / repetition patterns** | on | Flags an IP with too many 401/403 responses. |
| **Brute-force attempt threshold** | 5 | Number of 401/403 from one IP before it is flagged (3 to 50). |
| **Excluded IPs** | empty | IPs ignored by all checks above (your scanner, WAF, healthcheck). One per line or comma-separated, up to 200. |
| **Check depth** | Normal | Lines read per file: Light = 500, Normal = 1000, Deep = 2000. |

Notes on **Excluded IPs**:

- The detection compares exact addresses: write `192.168.1.10`, not a range like `192.168.1.0/24`.
- This list used to also guard the `f2b_ban_ip` MCP tool. That tool was removed in v0.18.16 (LogviewR's MCP server is read-only, bans are handled by BanviewR, see [BANVIEWR.md](BANVIEWR.md)).

## HTTPS and reverse proxy

LogviewR serves plain HTTP. The default compose files use `network_mode: host`, so it listens on every interface of the host on `PORT` (7500 by default). TLS must be done by a reverse proxy in front (Nginx, Nginx Proxy Manager, Caddy, Traefik): see [nginx.example.conf](nginx.example.conf) and [NGINX_WEBSOCKET_CONFIG.md](NGINX_WEBSOCKET_CONFIG.md) for WebSocket headers.

`REQUIRE_HTTPS=true` (since v0.17.11) refuses plain HTTP: page loads are redirected to `https://`, API calls get 403 `HTTPS_REQUIRED`. A request counts as HTTPS when a trusted proxy (loopback or `TRUSTED_PROXY_IPS`) sends `X-Forwarded-Proto: https`; local calls without that header (Docker healthcheck) still pass. Check that your proxy sends the header before turning it on (Nginx: `proxy_set_header X-Forwarded-Proto $scheme;`, NPM does it by default).

CORS: since v0.17.11 an origin `*` is ignored (with a warning in the logs); list the origins that need the API.

### Client IP and `TRUSTED_PROXY_IPS`

Since v0.17.8 these places use the same rule (`clientIpFromChain` in `server/utils/clientIp.ts`): login lockout, the `/api/users` rate limits (login, register...), audit log IP, the log viewer, BanviewR and MCP admin rate limits, and the `/mcp` rate limit and IP allowlist. The other per-IP rate limits (`/api/system`, `/api/metrics/prometheus`, `/api/ip`, `/api/favicon`, `/api/logs`, `/api/plugins/npm/*`) use it too: nothing keys on Express `req.ip` any more.

1. Start from the real TCP peer. If it is not a trusted proxy, it is the client IP and `X-Forwarded-For` is ignored.
2. If it is a trusted proxy, read `X-Forwarded-For` **from right to left**. Proxies such as Nginx and NPM append the address they saw (`$proxy_add_x_forwarded_for`), so the rightmost entries were written by your proxies.
3. Skip every entry that is a trusted proxy; the first one that is not is the client IP. The left part of the header, which the client can write, is never reached.

Trusted proxies are loopback (`127.0.0.1`, `::1`) plus the two lists below (for `/mcp`: `MCP_TRUSTED_PROXY_IPS` only), as IPs or CIDR ranges. `X-Real-IP` is no longer read.

Only a reverse proxy that runs on another machine has to be declared, in one place or the other (the lists add up):

- **In the interface** (since v0.24.0): **Settings → Security → Network → Trusted reverse proxy**. The card shows the address LogviewR sees for you. When you come through a proxy that is not trusted yet, it names it and one button adds it. Used at once, no restart.
- **In `docker-compose.yml`**: `TRUSTED_PROXY_IPS: 10.0.0.5`, then recreate the container. The interface shows these addresses but cannot remove them. See [VARIABLES_ENVIRONNEMENT.md](VARIABLES_ENVIRONNEMENT.md).

The interface refuses a range wider than /8 (IPv6: /16): it would let clients choose their own address. With `REQUIRE_HTTPS=true` it also refuses to remove the proxy you come through, as nobody could open LogviewR any more. In that case, or if the proxy was never declared, use `docker-compose.yml`.

Both proxy styles work: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` (the example file) or `proxy_set_header X-Forwarded-For $remote_addr;`. A forged `X-Forwarded-For` sent by a client cannot choose the IP that the login lockout counts.

## Route access control

Changes in v0.17.8 (full list per route in [API.md](API.md)):

| Area | Access |
|---|---|
| `GET /api/system/server`, `/api/system/network`, `/api/system/server/docker` | Login required (they used to be public). The metrics and MQTT exporters read the same data in process. |
| `GET /api/system/environment` | Login required, 30 requests per minute; the web UI loads it after login. |
| `GET /api/metrics/prometheus` | `404` while the export is off; otherwise the scrape token (`Authorization: Bearer lvr_metrics_...`) or a session JWT, 60 requests per minute. See [EXPORTERS.md](EXPORTERS.md#scrape-token). |
| Log viewer file reads (`read-direct`, `read-raw`, `error-summary/analyze-file`, `detect-format`, WebSocket `subscribe`) | Only files under the plugin's configured log directories, else HTTP 403 "This file is outside the log directories configured for this plugin". See [LOG_VIEWER.md](LOG_VIEWER.md). |
| Log viewer writes (sources, file entries, custom regex) | Admin only. A `basePath` sent with a file list or scan is only honoured for admins. |
| `POST /api/updates/config` | Admin only. |
| `POST /api/users/register` (v0.17.9) | Only while no account exists (first admin); 403 `REGISTRATION_CLOSED` afterwards. |
| `GET /api/plugins`, `/api/plugins/:id` (v0.17.9) | Credential settings (keys ending in pass, password, secret, token, apiKey, such as `npmMysqlPass`) are only sent to admins. |
| `/ws/logs` (v0.17.9) | Admin only, like `GET /api/debug/logs`. |
| `/ws/log-viewer` (v0.18.15) | At most 4 active subscriptions and 60 messages per 10 s per socket (close code 4429 beyond); each live tail releases its file watcher on unsubscribe, disconnect or session end; a `fromLine` backlog is capped at 10,000 lines. |
| `POST /api/log-viewer/plugins/host-system/detect-format` (v0.18.15) | `sampleSize` clamped to 1 to 1000 lines (50 by default). |

The Fail2ban plugin routes (`/api/plugins/fail2ban/*`: ban/unban, jail, filter, action and config editing, firewall, backups) are gone since v0.18.17, so none of them can be reached any more. LogviewR only reads BanviewR, with `GET` requests.

The Prometheus scrape token and the InfluxDB password are not written to the action log.

## Docker image hardening

- **No sudo, no firewall tools** (v0.18.17). The image no longer contains `sudo`, fail2ban, iptables, ipset or nftables, nor the `/usr/local/sbin/logviewr-net` root wrapper and its sudoers rule (used by the firewall tabs from v0.17.10 to v0.18.16). The container needs no `NET_ADMIN` capability.
- **`no-new-privileges`** (v0.18.17). `docker-compose.yml` and `docker-compose.local.yml` set `security_opt: no-new-privileges:true`: no process in the container can gain privileges (setuid binaries included). The entrypoint starts as root only to set up groups and ownership, then drops to `node` with `su-exec`.
- **Read-only code** (v0.17.10). `/app` (server code, `node_modules`, built UI) belongs to root; only `/app/data` and `/app/config` are writable by `node`, so a compromised process cannot rewrite the application.
- **Private data** (v0.17.10). `/app/data` is reset to directories `750` and files `640` at each start, and the app runs with `umask 027`: the database (password hashes, JWT secret, plugin credentials) is no longer readable by other users of the container.

An old compose file with `cap_add: NET_ADMIN` or the fail2ban socket mount still starts; remove those lines, they give the container access it no longer uses.

## Hardening checklist

- [ ] Optional: set your own `JWT_SECRET` in `.env` (`openssl rand -base64 32`), at least 32 characters; otherwise the generated one is used. No **JWT_SECRET too short** warning must show.
- [ ] Create the admin account right after the first start: the first account registered becomes admin, then registration closes (since v0.17.9) and only an admin can add accounts.
- [ ] Turn on two-factor sign-in for every account, first of all the admins.
- [ ] Put LogviewR behind a reverse proxy with HTTPS; do not publish port 7500 on the Internet.
- [ ] Firewall port 7500 (`PORT`) so that only the proxy (or localhost) can reach it, since `network_mode: host` binds every interface.
- [ ] Make the proxy set `X-Forwarded-For` (`$proxy_add_x_forwarded_for` or `$remote_addr`); it is read right to left, through trusted proxies only.
- [ ] Proxy on another machine: declare it in **Settings → Security → Network** or in `TRUSTED_PROXY_IPS` (and in `MCP_TRUSTED_PROXY_IPS` if you use `/mcp`).
- [ ] Prometheus: leave the export off if you do not use it (`404`); otherwise add the scrape token to every scrape job (required since v0.17.8) and regenerate it if it leaks.
- [ ] Leave **Settings → Security → Network → CORS configuration** empty unless a separate frontend needs it; never use `*`. CORS changes need a restart.
- [ ] Lower **Session expiration delay** if the app is reachable from outside your LAN.
- [ ] Give the admin role only to people who must change sources, regexes or update settings; plain users can read logs only under the configured log directories.
- [ ] Watch `logviewr_auth_login_blocked_total` and `logviewr_security_blocked_ips_count`, or `docker logs logviewr | grep Security`.
- [ ] Upgrading from v0.18.16 or older: remove `cap_add: NET_ADMIN`, the fail2ban socket mount and the rw `/etc/fail2ban` / `/var/lib/fail2ban` mounts from your compose file, and add `security_opt: no-new-privileges:true`. Use BanviewR ([BANVIEWR.md](BANVIEWR.md)) for fail2ban.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Login refused with "Too many failed login attempts" | The username is locked. | Wait the lockout time, or have another admin click **Unblock**. If you are the only admin, sign in from another address. A restart no longer clears the locks (since v0.24.0). |
| "IP address blocked due to too many failed attempts" | Your IP is locked (maybe by someone else behind the same NAT or proxy). | **Unblock** the IP line, or wait the lockout time. |
| Every user is locked at once, the list shows the proxy IP | The proxy does not send `X-Forwarded-For`, or it runs on another machine that is not in `TRUSTED_PROXY_IPS`, so all logins share its address. | Add the header in the proxy, or declare the proxy in Settings → Security → Network, or in `TRUSTED_PROXY_IPS` (see above). |
| "Too many requests, please try again later" on login | More than 10 login requests per minute from one IP. | Wait one minute. |
| `POST /api/system/security` answers 400 | Attempts outside 3 to 10, or lockout outside 5 to 60 minutes. | Send values inside these bounds. |
| HTTP 403 "This file is outside the log directories configured for this plugin" | The file is not under the plugin's base path, `/var/log`, a log source base path or a file listed in the plugin settings. | Add the directory or file in the plugin settings (admin). |
| "Replaced by a link" on a logs folder or a file in the plugin settings | It leads elsewhere than when an admin chose it, so LogviewR refuses to read it. | If the change is yours: save another folder then this one again, or remove the file and add it back. Otherwise, find out who replaced it. |
| HTTP 403 on a log source or regex write | Admin only since v0.17.8. | Use an admin account. |
| **JWT_SECRET too short** | `JWT_SECRET` is set to fewer than 32 characters. | Replace it in `.env` (`openssl rand -base64 32`), recreate the container. |
| Everyone logged out after an update | `JWT_SECRET` changed (or the database with the generated secret was reset). | Expected; log in again. Keep the same `JWT_SECRET`. See [JWT_SECRET_FIX.md](JWT_SECRET_FIX.md). |
| `CROSS_ORIGIN` on every action, over plain HTTP behind a proxy | The proxy does not pass on the address of the page, or drops its port. | Send `Host` with the port (`proxy_set_header Host $http_host;`), or use HTTPS. |
| New session lifetime ignored | It applies to new logins only. | Log out and in again. |
| Failed logins missing from `/api/security/audit` | Only successful logins and settings changes are stored there. | Read the server log (`Security` tag) or `/api/security/notifications`. |
| A scanner keeps showing as **Suspicious** | Its IP is not excluded, or a range was entered. | Add its exact IP to **Excluded IPs**. |
| CORS errors after editing CORS | CORS is read at startup. | Restart the container. |

## API

All routes need a session (cookie of the interface, or Bearer token). Full reference: [API.md](API.md).

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/system/security` | user | Lockout values, session lifetime, JWT secret status |
| POST | `/api/system/security` | admin | Save `maxLoginAttempts` (3 to 10), `lockoutDuration` (5 to 60 minutes), `sessionTimeoutHours`; out of range gives 400 |
| GET | `/api/system/security-status` | user (10/min) | JWT secret status only |
| GET | `/api/security/blocked` | admin | Locked usernames and IPs |
| POST | `/api/security/blocked/:identifier/unblock` | admin | Unlock a username or IP (URL-encoded) |
| GET | `/api/security/audit` | admin | Audit entries (`limit`, `offset`, `action`, `userId`, `level`, `startDate`, `endDate`) |
| GET | `/api/security/audit/stats` | admin | Last 24 hours counts |
| GET | `/api/security/audit/export` | admin | Download as `json` or `csv` |
| GET | `/api/security/notifications` | admin | In-memory notifications (`limit`, `type`, `severity`) |
| GET | `/api/settings/analysis` | user | Analysis settings, including **Excluded IPs** |
| PUT | `/api/settings/analysis` | admin | Save analysis settings |
