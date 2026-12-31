# Log viewer

🇫🇷 [Version française](LOG_VIEWER.fr.md)

The log viewer reads log files straight from disk (host files, through the read-only `/:/host` mount in Docker), parses each line into columns and lets you filter, follow live, search across every log and summarise errors. Nothing is copied into the database: only settings, custom regexes and the list of known files are stored.

## Turn it on

1. **Settings > Plugins**, sub-tab **Plugin management**: enable the log source plugins you need and set their **Base path**.
2. Open a plugin from its icon in the footer bar (URL `/log/<pluginId>`), then pick a file with the **Log files** button in the header.

| Plugin | Reads | Default base path (server) |
|---|---|---|
| `host-system` | syslog, auth, kern, daemon, mail, journald exports, custom files | `/var/log` (in Docker resolved to `/host/logs` or `/host/var/log`) |
| `apache` | access and error logs, vhosts | `/var/log/apache2` |
| `nginx` | access and error logs | `/var/log/nginx` |
| `npm` | Nginx Proxy Manager proxy-host, default-host, fallback, dead-host, letsencrypt logs | `/var/log/npm` (the plugin form pre-fills `/data/logs`) |

`fail2ban.log` is a normal file of `host-system` and stays viewable, with its parser. The Fail2ban plugin was removed in v0.18.17: bans and jails come from the read-only BanviewR integration ([BANVIEWR.md](BANVIEWR.md)).

### Several web servers

Apache, Nginx and Nginx Proxy Manager can each read several servers of the LogviewR machine. In the settings of the plugin, block **Servers**, click **Add a server**: a name and a logs folder (20 at most besides the first one, which is the **Base path**). In Docker, the folder must be visible to the container, like the base path.

- The icon of the service at the bottom of the page then opens a menu with every server, and the other machines that have the service. A selector at the top of the logs page does the same.
- The logs page shows one server at a time. Search, statistics and analysis cover them all.
- For Nginx Proxy Manager, choose the `logs` folder inside the data folder of each one: its domains are read next to it.
- Servers on another machine need nothing here: its agent sends their logs ([REMOTE_LOGS.md](REMOTE_LOGS.md)).

### Which files can be read

Since v0.17.8 the server only opens files that sit under a log directory configured for the plugin (`server/services/logPathGuard.ts`). This applies to every read by path: `read-direct`, `read-raw`, `error-summary/analyze-file`, `detect-format` and the WebSocket `subscribe` on `/ws/log-viewer`. Allowed roots, per plugin:

- the saved **Base path** of the plugin, and its default base path (table above);
- `/var/log`;
- the folder of each server added in the plugin settings;
- the base path of every log source of that plugin;
- every file or directory listed in the plugin settings (for `host-system`: the configured log files and custom files).

Since v0.18.22 a listed file keeps the target it had when it was added: if it is later replaced by a symbolic link, or if a listed link starts pointing elsewhere, it is refused. An admin removes it from the settings, saves, then adds it again to accept the new target. For a link whose target changes every day (dated logs), list the folder instead.

Paths are compared as host paths: the container prefix (`HOST_ROOT_PATH`, default `/host`) is removed first, so `/host/var/log/syslog` and `/var/log/syslog` are the same file. Any other path gets HTTP 403 "This file is outside the log directories configured for this plugin" (on the WebSocket: an `error` message with the same text). To read a file elsewhere, an admin adds it (or its folder) in the plugin settings.

A `basePath` sent with a file list or a scan (`GET /plugins/:pluginId/files`, `files-direct`, `detected-files`, `POST /plugins/:pluginId/scan`) is only honoured for admins; other users always get the saved servers.

If files do not show up, see [HOW_LOGS_ACCESS_WORKS.md](HOW_LOGS_ACCESS_WORKS.md), [HOST_ROOT_PATH.md](HOST_ROOT_PATH.md) and [FIX_LOG_PERMISSIONS.md](FIX_LOG_PERMISSIONS.md).

## Using the viewer

Header buttons, left to right, once a file is open:

| Button | Effect |
|---|---|
| **Log files** | File picker for the current plugin |
| History icon (**Previously opened log files**) | Reopen a recent file |
| Code icon (**Edit custom regex**) | Regex editor for this file (see below) |
| Play icon (**Start log tracking (Live or Auto refresh)**) | Menu: **Live (real-time)** or **Auto refresh** every 2, 5, 10, 15 or 30 s (default 5 s, remembered by the browser) |
| Refresh icon (**Reload logs from current file**) | Read the file again |
| Mode toggle (**Switch to raw mode (plain text)** / **Switch to parsed mode (structured columns)**) | Raw text or parsed columns |

The search box of the file picker matches the file path and, since v0.17.10, the domains behind it:

- **NPM:** `proxy-host-<id>_*.log` files match every domain of that proxy host (not only the first one shown in the badge), so typing `rss` finds the host serving `rss.example.fr` even when it is a secondary name.
- **Apache:** the vhost in the file name (`access.rss.example.fr.log`, `bzb.lan_access.log`) matches as before; when an NPM proxy host also serves that vhost, its other domains are shown in a cyan badge next to the file and match too.

Both read the proxy host list from NPM's own database (`GET /api/plugins/npm/domain-map`), or from the `nginx/proxy_host/*.conf` files NPM generates when it runs on MySQL/MariaDB (no `database.sqlite`); without a configured NPM plugin, only the file path is searched.

### Table toolbar and filters

Since v0.18.5 every plugin uses the same two-line toolbar above the table:

1. **The file:** plugin icon (the OS logo for System logs), file name, favourite star, NPM domain, then the figures once each: size, number of lines, share of lines read (or the unreadable count), lines hidden by filters, excluded IPs. **Columns** on the right shows or hides each column.
2. **Search and filters**, with the page position ("1 to 50 of 281"), page buttons and lines per page on the right.

The column titles stay on top while the rows scroll. Figures are right-aligned, badges centered. The last column (usually the message) takes the remaining width and ends with "…"; hover it for the full text.

**Empty columns are hidden:** a column with no value on any line of the file (NPM "Upstream", "Cache"... on a default host) is left out and named under the table, with **show** to bring it back. A choice made in **Columns** is kept by the browser for that plugin and log type.

Filters work on the lines already loaded. Each one only offers the values found in the file, and a filter with a single possible value is not shown:

| Filter | Applies to |
|---|---|
| Search box | Text in any column |
| "Date" | Date range picker, limited to the dates found in the file |
| HTTP code | Status codes found (Apache, Nginx, NPM access and error logs) |
| Method | GET, POST, ... (same logs) |
| Level | Severity levels, any log that has one (System, Apache and Nginx error logs...) |
| Module | Apache error log module (`security2`, `authz_core`...) |
| Action | dpkg action (`install`, `configure`, `status installed`...); a list when there are more than 6 values |
| "Unparsed lines hidden" | Shown when unparsed lines are hidden, click to show them again |

**Reset** clears every filter. Module and Action filters are cleared when another file is opened.

Click an IP in the table for **IP actions**: **Exclude from logs** (hides its lines, undo with **Remove from excluded list**) or **IP details**. **IP details** opens the BanviewR IP panel: active bans, history and blocklists from BanviewR (when it is set up), whois and location (`/api/ip/:ip/lookup`), and a search of the IP in your web logs. There is no ban button: bans are done in BanviewR.

### Settings

| Setting | Where | Default | Effect |
|---|---|---|---|
| **Base path** | Settings > Plugins, plugin options | see table above | Folder scanned for log files |
| **Read compressed files (.gz)** | Settings > Plugins, plugin options | Off | Lists and reads `.gz` files of that plugin |
| **Log viewer: maximum lines per file** (shown with a dash in the UI) | Settings > Analysis | 50000 (1000 to 100000) | Lines read per request, parsed and raw views |
| Auto refresh interval | Play menu | 5 s | Stored in the browser (`localStorage`) |

## Live tail (WebSocket)

**Live (real-time)** opens a WebSocket to `/ws/log-viewer?token=<jwt>` and subscribes to the file. The server watches the file (`fs.watch`, falling back to a 1 s poll) and pushes each new line already parsed. Only lines written after you start Live are sent; use the refresh button for history.

- The server pings every 30 s. If the connection drops while Live is on, the browser retries 5 times, 3 s apart.
- Opening another file, switching to Auto refresh or clicking stop ends the subscription.
- Behind a reverse proxy, `/ws/` must forward the WebSocket upgrade: see [NGINX_WEBSOCKET_CONFIG.md](NGINX_WEBSOCKET_CONFIG.md).

**Auto refresh** does not use the WebSocket: it reloads the file over HTTP at the chosen interval.

## Search across all logs

Dashboard card **Search** ("Search across all active logs"). Type a term, open **Filters and options** if needed, click **Search**.

| Option | Default | Effect |
|---|---|---|
| **Plugins to include** | **All** (enabled plugins) | Limit to some plugins |
| **Case sensitive** | Off | Exact case match |
| **Regular expression** | Off | Treat the term as a regex. Unsafe or invalid patterns fall back to a plain text search. |
| **Include .gz files** | Off | Also search `.gz` files, only for plugins where **Read compressed files (.gz)** is on |

Limits (server side): up to 50 files per plugin, the last 5000 lines of each file, 100 results in total. Each result shows the file, line number and, for Apache, Nginx and NPM, the domain; **Open in log viewer** jumps to the file.

## Custom regex per file

Each file can have its own parsing regex, stored in the plugin settings. It is keyed on the base file name, so a regex saved for `access.log` also applies to `access.log.1` and `access.log.2.gz`.

Saving or deleting a custom regex needs an admin account (HTTP 403 otherwise); any signed-in user can read and test them.

- **From the viewer**: code icon **Edit custom regex** opens the **Regex editor**: the **Default regex** of the parser (button **Use** copies it), your regex, a test line and **Test**, then **Save**.
- **From Settings > Plugins > Regex**: **Custom regexes** lists every saved regex per plugin with **Test regex**, **Edit regex** and **Delete regex**.
- Regexes are checked on save: 500 characters at most, patterns at risk of catastrophic backtracking (ReDoS) are rejected.

How a saved regex is used:

| File | Behaviour |
|---|---|
| Apache access log | The regex must have 11 capture groups in this order: timestamp, client IP, X-Forwarded-For, user id, user, vhost, request, status, size, referer, user agent. Lines that do not match are shown as unparsed. |
| Any other file | The line is kept whole as the message; timestamp and level are guessed from the line. Capture groups are not mapped to columns in this version. |

The built-in formats and their regexes are described in [PARSERS_HELP.md](../server/plugins/PARSERS_HELP.md), [NPM_PARSER_HELP.md](../server/plugins/npm/NPM_PARSER_HELP.md) and [NGINX_PARSER_HELP.md](../server/plugins/nginx/NGINX_PARSER_HELP.md).

### Regex generator

**Settings > Plugins > Regex**, section **Regex generator**: **Paste a log line**, click **Generate regex**. You get the **Generated regex** (with a copy button), the **Captured groups** and a **Test result** against your line.

The generator splits the line into tokens and recognises bracketed and ISO timestamps, IPv4 and IPv6, HTTP methods, 3-digit status codes, sizes and numbers, URL paths and quoted strings (request, referer, user agent). Other tokens become `field0`, `field1`, ... The result is anchored (`^...$`) and uses named groups. It is not saved: copy it into the **Regex editor** of the file and adjust it.

## Error summary

**Analysis** page (`/analysis`, shield icon at the bottom left of the footer, next to the Log stats icon; shown only when the analysis is enabled). Until v0.18.7 it was a dashboard card. The scan runs when the page is opened, never on the dashboard. It scans log files of the selected plugins and counts, per file, `[error]` / `[warn]` tags and, for Apache, Nginx and NPM, HTTP 3xx, 4xx and 5xx codes. One row per file (size, name, domain with favicon or machine name, error count); a click on a row opens a window with the unique messages per severity, the top errors and suspicious entries (403/401, injection patterns, brute force).

- Results are cached 5 min (last scan time shown); the refresh button (**Run a new scan (refresh results)**) forces a new scan.
- `.gz`, `.tgz` and rotated `.log.N` files are skipped.
- Files above the size limit appear under **Files not analyzed (too large)**, with **Analyze** (one file) and **Analyze all large files**. Those buttons read the whole file.

Settings in **Settings > Analysis**, section **Analysis page** and **Security check**:

| Setting | Default | Effect |
|---|---|---|
| **Enable error log analysis** | Off (since v0.18.7) | Shows the footer icon and allows the scan |
| **Plugins to include** | `host-system` | Any of `host-system`, `apache`, `nginx`, `npm`; the plugin must also be enabled |
| **Max files per plugin** | 30 (1 to 100) | Error logs are picked before access logs |
| **Max file size (MB)** | 200 (1 to 512) | Bigger files go to the "too large" list |
| **Check depth** | Normal | Lines read from the end of each file: Light 500, Normal 1000, Deep 2000 |
| **Enable suspicious entries detection** | On | Runs the checks below on Apache, Nginx and NPM logs |
| **Flag 403 / 401 (forbidden / unauthorized)** | On | |
| **Flag injection attempts (SQL, XSS, etc.)** | On | XSS, SQLi, path traversal, command injection, sensitive files |
| **Flag brute-force / repetition patterns** | On | |
| **Brute-force attempt threshold** | 5 (3 to 50) | 401/403 from one IP before it is flagged |
| **Excluded IPs** | empty | IPs ignored by all checks (max 200) |

## Compressed files (.gz)

- Only gzip (`.gz`) is read. `.bz2` and `.xz` files are listed but come back empty.
- Turn on **Read compressed files (.gz)** in the plugin options, per plugin.
- A `.gz` file has no random access: LogviewR decompresses it from the start, so large archives are slower. Live mode is pointless on them.
- Search needs **Include .gz files** as well; the error summary never reads them; Log Analytics has its own **Include .gz** option ([LOG_ANALYTICS.md](LOG_ANALYTICS.md)).

## Examples

Search all enabled plugins for an IP (JWT in `$TOKEN`):

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"query":"203.0.113.7","includeCompressed":true}' \
  http://localhost:7500/api/log-viewer/search-all
```

Generate a regex from a line:

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"logLine":"192.168.1.5 - - [10/Dec/2026:10:00:00 +0100] \"GET / HTTP/1.1\" 200 512"}' \
  http://localhost:7500/api/log-viewer/generate-regex
```

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| The file list is empty | Wrong **Base path**, or the container cannot read the folder | Check the path in the plugin options; see [FIX_LOG_PERMISSIONS.md](FIX_LOG_PERMISSIONS.md) |
| `.gz` files are missing or empty | **Read compressed files (.gz)** is off | Turn it on in the plugin options |
| `.bz2` / `.xz` files are empty | Not supported | Recompress with gzip or read the uncompressed file |
| Only recent lines are shown | **Log viewer: maximum lines per file** reached | Raise it in Settings > Analysis (max 100000) |
| Live shows nothing new | No line written since Live started, or the proxy drops the WebSocket | Use the refresh button; configure the proxy ([NGINX_WEBSOCKET_CONFIG.md](NGINX_WEBSOCKET_CONFIG.md)) |
| Live stops after a while | Session expired (close code 4401) or 5 reconnect attempts failed | Sign in again, then restart Live |
| HTTP 403 "This file is outside the log directories configured for this plugin" (or Live shows the same error) | The file is not under the plugin's base path, `/var/log`, a log source base path or a file listed in the plugin settings | Have an admin add the file or its folder to the plugin settings |
| Saving a custom regex, a source or a file entry gives HTTP 403 | Admin only since v0.17.8 | Use an admin account |
| Search misses an old line | Only the last 5000 lines per file and 50 files per plugin are searched | Open the file in the viewer and use its filters |
| A regex search behaves like plain text | The pattern was invalid or rejected as unsafe | Simplify the pattern |
| "Regex rejected: potential catastrophic backtracking (ReDoS)" on save | Nested quantifiers such as `(a+)+` | Rewrite without nested repetition |
| Custom regex saved but columns stay empty | Capture groups are only mapped for Apache access logs | Expected in this version; the regex still marks matching lines |
| **Analysis** icon missing in the footer | **Enable error log analysis** off, or no plugin in **Plugins to include** is enabled | Settings > Analysis |
| Error scan times out | Too many or too big files | Lower **Check depth** or **Max files per plugin** |

## API

`/api/log-viewer` routes need a JWT and are limited to 150 requests per minute. Reads are open to any signed-in user, within the allowed log directories (see [Which files can be read](#which-files-can-be-read)). Writes to sources, file entries and custom regexes are admin only.

| Method | Path | Purpose |
|---|---|---|
| GET | `/machines` | Machines that send their logs (empty until one does) |
| GET | `/plugins/:pluginId/files-direct` | List files on disk, or with `?machine=<id>` the logs received from that machine |
| POST | `/plugins/:pluginId/read-direct` | Read and parse the latest lines of a file (allowed directories only, else 403). `olderCursor` in the answer, sent back as `before`, gives the lines just before; `error: "LOG_CHANGED"` means the log was rotated since |
| POST | `/plugins/:pluginId/read-raw` | Same paging, raw lines (allowed directories only, else 403) |
| POST | `/search-all` | Search across all logs, of one machine only with `machineId` (`local`: the one LogviewR runs on) |
| GET | `/domains?q=` | Domains matching `q` (dashboard search card) |
| GET | `/error-summary` | Error summary (cached 5 min) |
| POST | `/error-summary/invalidate` | Clear the cache |
| POST | `/error-summary/analyze-file` | Analyze one large file (allowed directories only, else 403) |
| GET | `/plugins/:pluginId/regex-config` | Custom regex of a file |
| PUT / DELETE | `/plugins/:pluginId/regex-config` | Save or remove a custom regex (admin) |
| GET | `/custom-regexes` | All custom regexes |
| POST | `/generate-regex` | Regex generator |
| WS | `/ws/log-viewer?token=<jwt>` | Live tail: `subscribe` (allowed directories only), `unsubscribe` |

Analysis settings: `GET/PUT /api/settings/analysis`. Full list: [API.md](API.md#log-viewer-apilog-viewer).
