# Changelog

All notable changes to LogviewR will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.25.6] - 2027-01-01

### For users

- **MCP, three read-only tools for dashboards such as MyServices:** `log_error_summary` (errors, warnings, 4xx and 5xx per log file on every machine, never their text), `log_machines` (last logs received, agent version, services) and `web_stats` (Nginx Proxy Manager and Apache traffic per machine, query strings removed).

### Technical

- `server/mcp/tools/monitoringTools.ts`, on top of the existing error summary, machines and daily statistics services.
- Dependencies: `@modelcontextprotocol/sdk` 1.32.3.

## [0.25.5] - 2026-12-31

### For users

- **Commands to copy:** the copy button now has an icon and a label, and says "Copied!" or "Copy failed" (update and installation of an agent, BanviewR guide).
- **Agent:** its systemd files are now readable by all (they hold no secret). On machines with a strict umask, systemd repeated "marked world-inaccessible" in the journal.

## [0.25.4] - 2026-12-31

### For users

- **Several web servers:** Apache, Nginx and Nginx Proxy Manager can each read the logs of several servers of the LogviewR machine. Add them in **Administration > Plugins**, block **Servers**: a name and a logs folder. The current folder becomes the first server, nothing to redo. The machines with an agent are listed there too.
- **Footer:** when several servers or machines have a service, a click on its icon opens a menu to choose which one. With a single one, its logs open at once. A selector at the top of the logs page changes the server too.
- **Agents update by themselves:** every night, signed releases only, and back to the previous version if the new one does not stay up. A one-line warning on the dashboard and in **Administration > Machines** also has an **Update** button. Agents older than 0.25.4 need one last command, shown there.
- **Administration > Machines:** version of each agent, and whether it is online or silent.
- **Search, statistics and analysis** cover every server. Each Nginx Proxy Manager keeps its own domains.
- **Nginx in Docker:** a logs folder outside `/var/log` is now read, as for Apache.
- **Messages** of the app now appear right under the header, whatever its height.
- **Configuration file:** the export now keeps the lists of the settings (servers, log files), which were lost before.

### Technical

- `servers` and `serverName` plugin settings (`server/services/localServers.ts`), checked when saved and imported. Each folder is watched like the main one: replaced by a link, it is left out.
- `GET /api/log-viewer/machines/services` also returns `servers`, `files-direct` the server of each file when there are several, and `GET /api/plugins/npm/domain-map` takes `?dir=`.
- Agents send `x-agent-version`, and `/v1/append` may answer `update: true` once: the agent leaves a file that systemd watches, root then installs the latest signed release. New route `POST /api/machines/:id/update`, units `logviewr-agent-update.{service,timer,path}`, installer options `--auto-update` and `--no-auto-update`.
- Dependencies: `ws` 8.23.4 (two denial of service flaws of WebSocket connections), `hono` 4.13.28, `postcss-selector-parser` 7.2.1.

## [0.25.3] - 2026-12-31

### For users

- **No more false update alerts:** the `latest` Docker image now changes only when a version is fully released, and never goes back to an older one. The image of a version number stays as released. The `main` image tag is no longer updated: use `latest` or a version number.
- **Update banner:** a new version is announced only once its release is published and `docker compose pull` really brings it, no longer as soon as its tag exists.
- **Logs:** every active service stays in the menu at the top and at the bottom of the page, System included, whatever the machine chosen. Opening one that this machine does not have goes to a machine that has it.
- **Agent, system logs:** `syslog`, `auth.log`, `kern.log`, `mail.log`, `fail2ban.log`, `dpkg.log` and the other usual ones are now always sent. Before, choosing a folder (Nginx Proxy Manager for example) left them out without notice. Update the agents to get them, nothing else to change: **Administration > Machines**, **Change**, **Update the agent**. To keep them on the machine, put `"systemLogs": false` in `/etc/logviewr-agent/agent.json`.

### Technical

- Screenshots in the README, with example names and addresses.
- CI: `docker-publish.yml` still builds on every pull request and merge to `main`, but signs in to GHCR and pushes only on a `v*` tag, under the version number. The build of a version already released is refused.
- CI: new `docker-latest.yml` moves `latest` to the image of the highest stable version when a GitHub release is published.
- CI: Snyk is removed (`snyk.yml`, `.snyk`, README badges), its free plan is too limited. CodeQL, SonarCloud, Dependabot security updates and `npm run security:cve` remain.
- `GET /api/updates/check` reads the published GitHub releases only (`server/utils/latestRelease.ts`, with tests): the fallbacks on tags and on the image list are removed.
- `dockerReady` is true once `latest` on GHCR has the digest of the new version (`server/utils/latestImage.ts`, with tests). The banner waits for it. Until then the answer is cached for 10 minutes only, and an answer cached by another version is ignored.

## [0.25.2] - 2026-12-21

### For users

- **Statistics of machines with many logs:** a scan read at most 100 files (50 per plugin), so on a machine with many sites some were left out without notice. It now reads up to 500, the newest file of every site first, and the page says the result is partial when some files still had to be left out.
- **Old recovery codes:** the reminder on the profile page is now a framed warning that says why to renew them and the three steps to do it.

### Technical

- CI: the Claude Code security review on pull requests (`security-review.yml`) is removed. CodeQL, SonarCloud and Snyk already cover it, and it needed a paid API key.
- `MAX_FILES_TOTAL` 100 to 500: memory is bounded by the scan room (`scanLimits.ts`), the count only bounds the time.
- `planFilesToScan` returns `{ files, completeAfter }`; `selectFilesRoundRobin` gives the last modification of the newest file left out, which marks the statistics and the daily rollup partial.
- The second cut after the size sort is removed: with a rounded share per plugin it could drop the largest files.

## [0.25.1] - 2026-12-21

### For users

- **Largest files card:** the files of all the machines are mixed by their real size, largest first (before, each machine got an equal share of the 10 lines). A selector in the card shows the files of one machine only. Every column sorts on a click, a second click reverses it. The filter switches are thinner.

### Technical

- `src/utils/fileSort.ts` sorts the table (with tests); `shareOfEach` is removed.

## [0.25.0] - 2026-12-20

### For users

- **Sign in again once:** the session moves to a cookie that no script of the page can read, so an injected script can no longer copy it. The old one is ended at your first visit.
- **Sign-out:** a message tells when the server could not confirm it. A restart of the server no longer signs you out.

### Technical

- `POST /api/users/login` and `/login/code` take `session: "cookie"`: the session goes in `__Host-logviewr_session` (HTTPS) or `logviewr_session` (HTTP), `HttpOnly`, `SameSite=Strict`, and the answer has no `token`. Nothing changes for scripts and their Bearer token.
- The cookie only counts for requests of LogviewR's own pages (`Sec-Fetch-Site`, or `Origin` against the address asked): 403 `CROSS_ORIGIN` otherwise.

## [0.24.1] - 2026-12-20

Fixes of a full security audit of v0.24.0. Nothing to change in your `docker-compose.yml`.

### For users

- **Statistics of busy logs:** a log file with more than about 125,000 lines over the period was silently left out of the statistics. It is counted.
- **Partial result:** when the logs of a period are too large for the memory of the server, the newest lines are counted and the page says "Partial result". A partial count never replaces a better one already stored.
- **Recovery codes:** new ones are longer (16 characters). The old ones still work, once each, but are easier to guess for someone who holds a copy of the database: make new ones on your profile page, which reminds you.
- **Two-factor setup:** it must be finished within 10 minutes, and its wrong codes count like those of a sign-in.
- **Logs of other machines:** web logs take at most three quarters of the daily limit of a machine (384 MB of 512 by default). The rest is kept for its system logs, so that a flood of web requests no longer hides the sign-ins.
- **Icon of the browser tab:** the one of LogviewR is shown again.
- **Going back to an older version:** the new recovery codes are not recognized there. The codes of the app still work.

### Technical

- Request bodies: 100 KB at most and never compressed, except for three routes that need more, read after the session is checked.
- NPM, Apache and rsyslog parsers: crafted lines or includes can no longer block the server. Site icons: bounded page search, four icons at most, 12 s in all.
- `scanLimits.ts`: entries, characters and file sizes follow the heap limit of Node; each file and each machine gets a fair share. Statistics run one scan at a time, identical ones are shared, 503 `TOO_MANY_SCANS` beyond 12. Searches read at most 16 MB per file.
- `log_daily_stats` has a `partial` column (added at startup). `partial` is in the answers of `/analytics`, `/analytics/rollup` and `/analytics/calendar`.
- Sign-in: the account is read again after the check of the password, so two-factor turned on meanwhile is asked.
- `GET /api/two-factor` has `oldRecoveryCodes`.
- Receiver: beyond the share of an address, a connection that did not sign in is closed, never one that did. An enrollment has 10 s to send its code.

## [0.24.0] - 2026-12-20

Updating from an older version? Nothing to change in your `docker-compose.yml`, unless you want the logs of other machines or already receive them: see "Before you update" in 0.23.1 below.

### For users

- **Two-factor sign-in:** each account can ask for a 6 digit code after the password. Profile page, **Two-factor sign-in**: type your password, scan the QR code with an authenticator app (Aegis, Google Authenticator, Bitwarden...), type the code, and write down the ten recovery codes, shown once. Off by default: nothing changes until you turn it on.
- **Phone lost:** a recovery code replaces the app, once. An admin can remove two-factor from someone else's account (Settings, Security, Users), and a command on the server does it for a lone admin: see [Security](Docs/SECURITY.md#two-factor-sign-in).
- **Login:** a wrong password, or a disabled account, is named as such. The screen said that the server could not be reached.
- **Failed logins:** an account is locked from one address after 5 failures, an address after 20, an account from everywhere after 100. Someone failing with your name no longer locks you out. Wrong two-factor codes count too, a restart no longer lifts the locks, and the two settings of the Protection tab are kept.
- **Password change:** a wrong current password counts as a failed login too, so a session left open is not enough to guess it.
- **Live view during a log rotation:** the lines written while the web server still uses the renamed file are shown, they were lost. A line is shown once it is whole, no longer in two pieces.
- **Logs of other machines:** past days are compressed two days later, so the same room keeps more of them. They are read and searched as before, whatever the setting for compressed files.
- **Two-factor secrets are encrypted:** the key is a new file, `data/secret.key`. Back it up, apart from the database.
- **`JWT_SECRET` not set:** the key of the sessions leaves the database for that same file. Everyone signs in again once after the update. Nothing changes when `JWT_SECRET` is set.
- **Reverse proxy on another machine:** LogviewR must know its address, otherwise all the visitors share the one of the proxy, and its failed logins. New in Settings, Security, Network: it names the proxy you come through, one click trusts it, without a restart. `TRUSTED_PROXY_IPS` in `docker-compose.yml` still works, the two lists add up.
- **Footer:** the number of files and their size are shown on the log pages only, for the chosen machine, instead of every page for all the machines.
- **Custom log formats:** without groups, a date without a year (`Dec 19 10:00:00`) is read with the right year instead of 2001.
- **System logs:** dates written with a time zone (`2026-12-20T10:00:00Z`, `+02:00`) are no longer shifted when the server is not in UTC.
- **Logs folder replaced by a link:** LogviewR refuses to read or list a logs folder that leads elsewhere than when it was chosen, and the plugin settings say so. If you moved the folder yourself, save another one, then this one again. A folder that was a link from the start works as before, and `/var/log` is not concerned.
- **Plugin options:** the logs folder is saved when you leave the field, or press Enter: no scan of a half written path while typing.
- **Messages:** saved, refused, failed... they now show in the administration and on the profile page too, and long ones are no longer cut.
- **Administration:** a page opened by its address (`/settings/security`, a bookmark, a new tab) is no longer empty.

### Technical

- `POST /api/users/login` returns `{ challenge }` instead of a token for an account with two-factor; the code goes to the new `POST /api/users/login/code`. New routes `/api/two-factor/*`. Accounts have a `totp` field.
- A wrong password answers 401 `INVALID_CREDENTIALS`, a disabled account 403 `ACCOUNT_DISABLED` (both were 500).
- TOTP is written on `node:crypto` and checked against the RFC 6238 vectors; the QR code is drawn on the server (`uqr`, no dependency of its own). Same design as BanviewR.
- `listedFileTargets.ts` also keeps the target of the plugin base path and of the log sources. `POST /api/plugins/path-status` takes an optional `pluginId` and has a new status, `replaced`. Listing a replaced folder answers 403.
- `POST /api/log-viewer/sources` always failed (a boolean given to SQLite): fixed.
- `loginGuard.ts`, `bruteForceProtection.ts`: attempts counted before they are checked, in the new table `login_failures`; IPv6 by /64. Keys of `GET /api/security/blocked`: `login:`, `ip:`, `user:`, `code:`.
- Express `trust proxy` is the declared list instead of `true`; the WebSocket logs show the real client address.
- New routes `GET` and `PUT /api/security/trusted-proxies` (admin). Ranges wider than /8 (IPv6: /16) are refused, and so is the removal of the proxy in use when `REQUIRE_HTTPS=true`.
- `fieldEncryption.ts`: AES-256-GCM, bound to the account; secrets in clear are encrypted at startup. New error `TWO_FACTOR_KEY_LOST` (503).
- Receiver: wrong codes from an address no longer keep a good installation code out.
- `followedFile.ts`: a live tail keeps the renamed file open until nothing was added to it for 30 s.
- `remoteLogStore.compressPastDays()`, run every hour by the receiver: `<day>.log` becomes `<day>.log.gz`, except today, yesterday and the newest day of each log. The references of the logs do not change.
- `.dockerignore`: `mnt/` is left out, and the exceptions (`!`) are gone: with them Docker walks through every folder, so `docker build .` failed on the logs mounted there.
- New columns in `users` and new table `recovery_codes`, added at startup. Turning two-factor on or off ends the older sessions of the account.

## [0.23.7] - 2026-12-19

Updating from an older version? Nothing to change in your `docker-compose.yml`, unless you want the logs of other machines or already receive them: see "Before you update" in 0.23.1 below.

### For users

- **Machine tag:** the logs of the machine LogviewR runs on have one too (favorites, recent logs, search, largest files), as soon as another machine sends its logs.
- **Recent logs:** every log displayed counts, however it was opened, and the first time counts for one. With a machine chosen on the dashboard, its 10 latest logs are listed, instead of its share of the 10 latest of all the machines.
- **Largest files:** with all the machines, each one has its share of the list, so a busy machine no longer hides the others. The machine tag is in front of the path.
- **MQTT settings:** a test, a save or a publication that fails now says so. The screen showed "success" in every case.
- **Password change:** a wrong current password is named as such. The screen said that the server could not be reached.
- **English:** about 200 texts that stayed in French are translated (log viewer, date filter, charts, account creation, profile, plugin options, animation settings, error messages, messages of the server), and the dates follow the language chosen. The names of the MQTT sensors in Home Assistant do not change.

### Technical

- `src/utils/dateLocale.ts`: locale of the dates shown. `src/utils/__tests__/locales.test.ts`: French and English must have the same keys and the same values to fill in.
- `GET /api/log-viewer/largest-files`: `limit` applies to each machine.
- Errors of the server: the interface translates `error.code` (`serverErrors` in the locales) and fills in `error.params`. An unknown code shows the message of the server, in English. New codes for account fields (`USERNAME_TOO_SHORT`, `PASSWORD_TOO_LONG`, `WRONG_PASSWORD`...) replace `WEAK_PASSWORD` and some of the `INVALID_*` ones.
- `GET /api/log-viewer/error-summary/progress`: steps are `{ step, pluginId, filePath, size, count }` instead of a French `message`.
- 28 files that no page displayed any more are removed (network, server and speed test widgets, old plugin window, old WebSocket hook), about 5,500 lines.

## [0.23.6] - 2026-12-19

Updating from an older version? Nothing to change in your `docker-compose.yml`, unless you want the logs of other machines or already receive them: see "Before you update" in 0.23.1 below.

### For users

- **Logs:** only the services of the chosen machine are offered, at the top and at the bottom of the page. A service counts when one of its logs has lines and changed in the last 30 days: old files left by a stopped Apache no longer make it appear.
- **Logs:** choosing a machine that does not have the current service opens one it has. Opening a service that the last machine does not have goes to a machine that has it. A favorite or a recent log still opens, even when its service is stopped.
- **Logs, top bar:** the service and log buttons keep the same width, and the others are greyed out instead of removed: nothing moves when you go from Apache to NPM or to the system logs.

### Technical

- New route `GET /api/log-viewer/machines/services` (`server/services/machineServices.ts`): enabled plugins with recent logs, by machine id, kept for a minute.

## [0.23.5] - 2026-12-19

Updating from an older version? Nothing to change in your `docker-compose.yml`, unless you want the logs of other machines or already receive them: see "Before you update" in 0.23.1 below.

### For users

- **Logs, statistics:** when you change machine or log quickly, a late answer of the previous one is no longer shown under the new name.
- **Favorites and last log opened:** a log of another machine opens on its latest day, instead of the day it was kept. Recent logs do the same, unless you had opened a past day.
- **Custom regexes:** each machine has its own, even when two logs have the same path. Your current ones still apply to every machine: changing the one of a machine no longer changes the others. The live view of a log of another machine now uses its regex too.
- **Footer:** the files and their size are counted on all the machines.
- **IP details:** each line found says which machine it comes from.
- **Administration > General:** the log opened by default can be one of another machine.

### Technical

- New `server/services/fileRegexes.ts`: a regex of another machine is kept under `/@remote/<machine><path>`. An entry without `localOnly` was made before this version and is shared; the machines that use it get a copy before it is changed or removed.
- `src/utils/logPath.ts`: `logKey`, `findLog` and `lastingPath` name a received log whatever the day.

## [0.23.4] - 2026-12-19

Updating from an older version? Nothing to change in your `docker-compose.yml`, unless you want the logs of other machines or already receive them: see "Before you update" in 0.23.1 below.

### For users

- **Analysis:** a machine selector at the top of the page (all the machines by default). The files with errors, their totals and the files too large to analyze follow it, without a new scan.

### Technical

- The server still analyzes all the machines at once; the page filters the result (`isOnMachine` in `machinesStore.ts`).

## [0.23.3] - 2026-12-19

Updating from an older version? Nothing to change in your `docker-compose.yml`, unless you want the logs of other machines or already receive them: see "Before you update" in 0.23.1 below.

### For users

- **Agent: much less processor.** On a machine where a log is always being written, it read all its logs again without a pause. Same traffic, 166 logs: 4.7 % of a core instead of 31.8 %. Lines may arrive up to about 2 seconds later. To benefit from it, update the agents: **Administration > Machines**, **Change**, **Update the agent**.

### Technical

- The agent pauses 2 s between two rounds, unless it is catching up (large blocks). A log with nothing new is not opened again, and the memory taken for a read is no larger than what there is to read.

## [0.23.2] - 2026-12-19

Updating from an older version? Nothing to change in your `docker-compose.yml`, unless you want the logs of other machines or already receive them: see "Before you update" in 0.23.1 below.

### For users

- **Logs of other machines** are shown by their name and day, `access.log (2026-12-19)`, instead of a long internal path: largest files, history, search, error summary, log header. In the largest files, the tooltip gives the path on the machine that sent the log.
- **Largest files:** today's log of another machine is no longer marked as a rotated copy, nor hidden with them.

### Technical

- `src/utils/logPath.ts` writes every log path shown on screen. `GET /api/log-viewer/largest-files` also returns `originPath` for received logs.

## [0.23.1] - 2026-12-19

### ⚠️ Before you update: check your `docker-compose.yml`

Updating the image does not change your compose file. This version asks for nothing new in it, but the recent ones did. Compare yours with the [`docker-compose.yml`](docker-compose.yml) of this version, and keep a copy of your old file.

- **You come from a version before 0.18.17:** LogviewR no longer controls fail2ban. Remove `cap_add: NET_ADMIN`, the `fail2ban.sock` volume and the fail2ban folders mounted for writing, and add `security_opt: no-new-privileges:true`.
- **You come from a version before 0.19.0:** the database is changed at the first start, and a copy is kept as `data/dashboard.db.before-v0.19.0`. You need that copy to go back to an older version.
- **You want the logs of other machines (0.20.0 and later):** your file must hold the `logviewr-receiver` service, and port 7501 must be reachable from your local network only. If you set `LOGVIEWR_UID`, give the receiver the same `user:`.
- **You already use the receiver:** update both containers together, or the receiver stays on the old version: `docker compose --profile agents pull && docker compose --profile agents up -d`. Then update the agents.
- **You have a single machine:** nothing to add, the receiver stays off.

### For users

- **Administration > Machines, Change:** command to update the agent of a machine; it checks the installer before running it.
- **Security:** review of all the routes and of what another machine can send. Nothing let anyone in or mixed two machines, but a machine taken over by an attacker could slow LogviewR down or fill the room of the others. Agents should be updated too.

### Technical

- A very long line no longer blocks the parsers (Apache mostly): longer than 64 KB, it is shown but not parsed. The error summary reads a limited size per file.
- Receiver: 512 MB a day per machine, one block at a time per machine, 20 connections per address, and wrong sign-ins no longer keep out a known machine at the same address. Logs with nothing left give their place back.
- A forbidden path is answered 403 instead of 500, an unknown plugin 404. `POST /api/settings/stats-ui`, a setting shared by everyone, is for administrators only.
- Ids read from the shared database are checked before they become a path.
- Agent: a folder it cannot search no longer stops it, a journal entry that is too large is skipped, refused blocks are not kept in memory, faster masking of JSON web tokens.
- Release: the agent is built without cache, and the attestation must name the commit of the tag.

## [0.23.0] - 2026-12-19

### For users

- **Dashboard:** a machine selector (all the machines by default). Search, quick access, largest files and plugin statistics follow it.
- **Largest files** and **plugin statistics** now count the logs of the other machines too, not only those of the machine LogviewR runs on.
- **Domains and favicons are back** for the Nginx Proxy Manager logs of another machine: in the list of files, above the log, in the largest files, the error summary and the search by domain.

### Technical

- The NPM database of another machine is not sent: the domain of each proxy host is read from its logs (`remoteNpmDomains.ts`), kept for 5 minutes.
- `machine` parameter on `GET /api/plugins/npm/domain-map`, and on `stats`, `largest-files` and `domains` of `/api/log-viewer`. Without it, `stats`, `largest-files` and `domain-map` answer as before; `domains` now covers all the machines.

## [0.22.1] - 2026-12-19

### For users

- **Log Viewer and Log Analytics** open on the last machine chosen, kept by the browser. Before, they always came back to the machine LogviewR runs on.
- **Machine selector:** the machine LogviewR runs on is shown by its name instead of "This machine".

### Technical

- `GET /api/log-viewer/machines` also returns `localName`.

## [0.22.0] - 2026-12-19

### For users

- **Administration > Machines:** one window to add a machine or to change it: name, code, install command, refusal, removal. The command and the code are shown one after the other, and the window says when the machine is allowed.
- **Administration > Machines:** a machine can be renamed, and the log folders to send (Nginx Proxy Manager for example) can be typed: they are added to the command.
- **Copy buttons** of commands and codes now work when LogviewR is opened by its IP, over HTTP.

### Technical

- `PUT /api/machines/:id` renames a machine. Adding a machine with a name already used is refused: it would have stopped the access of the known one.
- The install command works in a folder of its own.

## [0.21.0] - 2026-12-19

### For users

- **Agent: whole folders.** `--folder apache:/var/log/apache2` sends every access and error log of a folder, those created later too. By default the agent now takes the whole Nginx and Apache folders, not only `access.log` and `error.log`. In a web folder, other logs such as `modsec_audit.log` are never sent: they may hold passwords. An agent already installed keeps its settings.
- **Analysis:** the logs of other machines are now part of the error summary, with the name of the machine.
- **Analysis:** errors of the systemd journal are told by their priority, no longer by a word of the message.
- **Administration > Machines:** clearer message when the receiver is off, which is normal without other machines.

### Technical

- `server/agent/folders.ts`: folders read again every 30 s, 199 logs at most, unreadable files named once. A deleted log is closed after 2 minutes, so it no longer holds disk space.
- Error summary: limit of files per plugin applied to each machine; a local scan that fails no longer hides the other machines.

## [0.20.1] - 2026-12-19

### For users

- **Administration > Machines:** when the receiver is not started, the page now says that your `docker-compose.yml` must hold the `logviewr-receiver` service first. An older compose file does not have it, and the command shown started nothing.
- **Agent on the same machine as LogviewR:** it installed but sent nothing (`Timeout` in its messages), its network limit blocked the receiver container. Reinstall, or run the new installer with `--upgrade`.
- **Documentation:** how to add the receiver to your own compose file, how to update it, and its settings in the README.

### Technical

- `scripts/release-agent.sh` checks where the agent binaries were built with Sigstore (`scripts/verify-attestation.mjs`), without a recent `gh`.

## [0.20.0] - 2026-12-19

### For users

- **Logs of other machines:** a small agent sends a copy of the logs of a machine to LogviewR, where you read, search and count them like local ones. Off until you start the receiver. Guide: `Docs/REMOTE_LOGS.md`.
- **Administration > Machines:** add a machine with a one-time code, see when it last sent something and the room it takes, refuse it or delete it.
- **To use it:** take the new `docker-compose.yml` (service `logviewr-receiver`), then `docker compose --profile agents up -d`. Keep port 7501 on your local network.

### Security

- The link goes one way: LogviewR cannot ask an agent anything. The agent trusts one certificate only, given in its install command, does not run as root, and hides the usual secrets of log lines before sending them.
- The receiver is a separate container: it sees the received logs only, neither the host files nor the LogviewR database.
- The agent files of a release are signed (Ed25519) with a key kept outside GitHub. The installer checks them and refuses an older version.

### Technical

- New `server/agent/` (one executable file, `scripts/build-agent.mjs`), `server/receiver/` (`POST /v1/enroll`, `POST /v1/append`) and `/api/machines` routes (administrators).
- Machines and received logs have their own database, `data/remote/remote.db`. The `machines` and `remote_streams` tables that v0.19.0 made in the main database stay there, unused.
- Live tail of a received log goes on with the next day. The statistics of the days a machine was cut off are counted again when it is back.
- Releases are made by `scripts/release-agent.sh`, after the `Build log agent` workflow.
- Tests: `agent`, `receiver`, `machines`, `remoteLogs`.

## [0.19.0] - 2026-12-19

Prepares LogviewR to gather the logs of several machines. The agent that sends them is not available yet: until then, nothing changes on screen.

### For users

- **Update:** the daily statistics table is rebuilt at the first start. The database is copied first, next to it, as `dashboard.db.before-v0.19.0`. To go back to an older version, stop LogviewR and put this copy back in place of `dashboard.db`. Once the new version runs well, you can delete it.
- **Statistics:** a request logged exactly at midnight (UTC) was counted on two days. It now counts on its own day only.

### Technical

- Logs received from other machines are stored in `data/remote/<machine>/<stream>/<day>.log` and named by a reference, `/@remote/<machine>/<stream>/<name>.<day>`, used wherever a local log uses its path. Only `remoteLogStore.ts` turns a reference into a file, from stored values; the file really opened is checked as for local logs.
- Log viewer, live tail, search, file analysis, favorites, history, statistics and MCP tools read these logs. A machine selector appears once a machine is known.
- New `GET /api/log-viewer/machines`; `machine` on `files-direct` and the analytics routes; `machineId` on `search-all` and the MCP tool `log_search`.
- `log_daily_stats` has one row per day, plugin and machine.
- Tests: `remoteLogs`, `dailyStatsMigration`. `domainSearchService` no longer opens the development database.

## [0.18.22] - 2026-12-19

### For users

- **Big logs show their latest lines:** past the line limit (50,000 by default, 10,000 in the raw view), the Log Viewer read the start of the file, so the newest lines stayed hidden. It now loads the latest ones, and "Load older lines" goes back further, page by page.

### Security

- **Files listed in the plugin settings:** a listed log replaced by a symbolic link made the target of that link readable by signed-in users. Each listed path now keeps the target it had when it was added (for existing settings: at the first read after this update) and is refused when it changes. For a link whose target changes every day, list its folder instead.

### Technical

- `logReaderService.readLogPage` reads a page backward from the end, or from the `before` cursor (file and position). `read-direct`, `read-raw` and `GET /files/:fileId/logs` return `olderCursor`; they no longer accept `fromLine`, and parsed lines no longer carry `lineNumber`.
- New `server/services/listedFileTargets.ts`. Tests: `logReaderPage`, `logViewerRead` (routes), `logPathGuard`.

## [0.18.21] - 2026-12-19

Closes the two points left open by the last security review.

### For users

- **Live tail on a slow connection:** the server now waits for the browser instead of disconnecting it when many lines arrive at once (for example after a log rotation).

### Security

- **Log reads:** the log viewer, raw view, search, file analysis, log analytics, statistics, domain and format detection checked the path of a log, then opened it by name. A log replaced by a symbolic link in between could be read outside the log directories. The file really opened is now checked, as the live tail does since v0.18.20.
- **WebSocket, outgoing data:** a signed-in client that stopped reading could make the server queue answers without limit, as only log lines were counted. Every message now counts on `/ws/log-viewer` and `/ws/logs`: at most about 4 MB waits per connection (16 MB before, for log lines only), and a client that reads nothing for 60 seconds while lines wait is disconnected.
- **Log source statistics:** stored files outside the log directories are no longer opened.

### Technical

- `openedPathCheck(pluginId)` (`logPathGuard.ts`) builds the check passed as `isAllowedPath` to every log reader; `LogFileRefusedError` is answered with 403.
- New `server/utils/wsBackpressure.ts` (`sendBounded`, `clientReady`), shared by both WebSocket services. The follow reader waits for its callback.
- Tests: `logReadOpenedFile`, `wsBackpressure`.

## [0.18.20] - 2026-12-19

Update recommended: this version closes a way to stop LogviewR from the network without an account.

### For users

- **Live tail shows its lines again:** the server sent new lines under a name the page did not know, so the live view stayed still. New lines now appear, in small groups. Leaving the page ends the live tail.
- **Error summary:** several people opening the dashboard at the same time share one scan, and "Refresh" keeps a result less than 15 seconds old.
- **MCP IP allowlist:** an IPv6 range such as `::/0` no longer admits IPv4 clients (add `0.0.0.0/0` if you relied on it), and an IPv4-mapped range such as `::ffff:192.0.2.0/120` now works. A malformed prefix matches nothing.

### Security

- **WebSocket, high:** a malformed frame sent to `/ws/log-viewer` or `/ws/logs` without signing in stopped the whole server. It now only closes that connection, and client messages are limited to 64 KB (100 MB before).
- **Live tail, medium:** the log path was checked once, then reopened by name. A file replaced by a symbolic link during a live tail was followed outside the log directories. Each file opened is now checked, and the live tail stops with an error.
- **Error summary, low:** two detection patterns were slow on very long URLs, which anyone can write in an access log. Their cost is now linear.
- **.gz logs, low:** reading a damaged archive left its file open at each request, and an error on the source file was not caught. Both are handled; folders and special files are no longer read as logs.
- **MCP, low:** one request carries at most 10 messages (100 before), so the rate limit also bounds tool calls.
- **Live tail limits:** 20 open connections per user, slow clients are paused or disconnected, and a closed or expired session releases its files at once.

### Technical

- `logReaderService`: files are opened once and checked through `/proc/self/fd` (`isAllowedPath`, `LogFileRefusedError`); `readLastLinesFromEnd` keeps at most about 1 MB of a line and no longer copies it again for each block; the initial read stops when the subscription ends; a new inode is also detected in polling mode.
- `generate-regex` answers its errors in the usual envelope, without the internal message; `error-summary/invalidate` returns `{ refreshed }`.
- Removed console output written for every timestamp and hostname cell of the log table.
- Tests: `errorSummaryCache`, `logReaderGzip`, `logViewerWebSocketLimits`, `httpBatch`, and new cases for the live tail, long lines, IP allowlist and attack patterns.

## [0.18.19] - 2026-12-19

### For users

- **Live tail keeps going after a log rotation:** when a followed log was rotated (renamed, then replaced by a new file), the live view stopped receiving lines without any message. It now reopens the new file and shows it from its first line, even if that file is created a little later.

### Security

- **Vite 6.4.6, critical, development only** ([GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)): a Vite development server reachable from the network, as `npm run dev` starts it here, allowed remote code execution. The published Docker image does not run this server. If you run LogviewR from source, update before starting `npm run dev` again.
- **semver 7.8.6 / 6.3.2, moderate** ([GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)): slow regular expression in range parsing, an indirect dependency. `npm audit` reports 0 vulnerabilities.

### Technical

- `logReaderService.followFile` handles the `rename` event of `fs.watch`: it watches the path again (retry every second while the file is missing or unreadable) and restarts at byte 0 when the inode changed. Lines a service still writes to the renamed file after the rotation are not shown.
- Tests: two rotation cases in `server/services/__tests__/logReaderFollow.test.ts`.

## [0.18.18] - 2026-12-15

### Technical

- Removed dead code left after v0.18.17: the `server/plugins/notification/` plugin (never registered since the Notifications settings tab replaced it, webhooks removed in v0.18.17) and the front `historyStore`, which polled `/api/notifications`, `/api/calls` and `/api/connection/logs` (routes that do not exist in LogviewR) and was never read. The matching `API_ROUTES` constants are gone too. No visible change.

## [0.18.17] - 2026-12-15

### For users

- **The built-in Fail2ban plugin is removed.** BanviewR manages fail2ban: LogviewR reads it through the read-only BanviewR integration, and `/fail2ban` now always shows the BanviewR page (`/banviewr` redirects to it). Without BanviewR set up, that page explains how to connect it. Every `/api/plugins/fail2ban/*` route, the legacy fail2ban page with its tabs (jails, firewall, IPSet, NFTables, blocklists, config editing, backups) and the Fail2ban plugin card are gone. Viewing `fail2ban.log` in System logs is unchanged.
- **Log viewer, IP click:** opens the BanviewR IP panel (active bans, history and blocklists from BanviewR, plus whois, location and a search of the IP in your web logs). There is no ban button any more: bans are done in BanviewR. Banned-IP badges come from BanviewR only.
- **Notifications tab removed:** the webhooks (Discord, Telegram, generic) and in-app ban alerts only ever received fail2ban events. Stored settings stay in the database.
- **MQTT / Prometheus / InfluxDB (breaking):** the Home Assistant sensors `bans_today`, `unique_ips`, `active_bans` and the jails payload are removed (LogviewR sends an empty discovery message so Home Assistant deletes them); every `logviewr_fail2ban_*` metric is removed. Database size and system load stay.
- **MCP:** the `f2b_*` read tools and the threats resource are replaced by read-only BanviewR tools (`banviewr_list_jails`, `banviewr_get_stats`, `banviewr_get_active_bans`, `banviewr_get_ban_history`, `banviewr_get_threats`, `banviewr_ip_summary`) and `ip_lookup` (geo, whois, reverse DNS; works without BanviewR).
- **Settings:** the default Fail2ban tab setting, the Fail2ban row of Database backups and the BanviewR migration wizard are gone (BanviewR settings keep an "Enable" button).
- **Docker (breaking for custom compose files):** the image no longer has fail2ban-client, iptables, ipset, nftables or sudo. `docker-compose.yml` drops `cap_add: NET_ADMIN` and the fail2ban socket mount, and adds `no-new-privileges`. `docker-compose.fail2ban.yml` and `scripts/setup-fail2ban-access.sh` are removed. An old compose file still starts; its fail2ban lines are just unused.
- **Data:** the `f2b_*` tables are no longer created but never dropped; `data/f2b-config-backups`, `data/iptables-backups` and `data/ipset-backups` are left as they are and can be deleted by hand.

### Security

- The container can no longer gain root: no sudo rule, no root wrapper (`logviewr-net`), no `NET_ADMIN`, and `no-new-privileges` in the compose files. The rw `/etc/fail2ban` and `/var/lib/fail2ban` mounts and the fail2ban socket (root-level control of the host firewall) are no longer used.
- About 30,000 lines of code that wrote to the host (fail2ban, firewall, config files) are gone, with the attack surface the run-2 to run-5 audits kept finding there.

### Technical

- Removed `server/plugins/fail2ban/`, `server/services/{fail2banSyncService,WebhookDispatchService,attackCorrelationService}.ts`, `server/routes/notifications.ts`, `server/mcp/tools/fail2banReadTools.ts`, `src/pages/Fail2banPage.tsx`, `src/pages/fail2ban/`, `src/components/{BanviewrMigration,NotificationsSection}.tsx`, `src/components/log-viewer/BanIpModal.tsx`, `docker/logviewr-net`; dependencies `leaflet`, `leaflet.markercluster`, `mysql2` and their types; about 1,900 locale keys per language.
- Moved: `DomainInitial` to `src/components/ui/`, `F2bTooltip`/`TT` to `src/components/ui/InfoTooltip.tsx` (`InfoTooltip`), `known-ip-ranges.json` to `server/data/`, `fail2ban.timeAgo` to `common.timeAgo`.
- New: `server/mcp/tools/banviewrReadTools.ts`; `IpPanel` takes `baseUrl: null` when BanviewR is not set up and shows `/api/ip/:ip/lookup`.

## [0.18.16] - 2026-12-15

### For users

- **MCP is now read-only:** the MCP write tools (`f2b_ban_ip`, `f2b_unban_ip`, `f2b_jail_start`, `f2b_jail_stop`, `mcp_pending_status`) are removed. Bans are handled by BanviewR; an AI agent connected to LogviewR can still read logs, jails, ban history and threats, but can no longer ban, unban or stop a jail. Settings > MCP loses the "Actions d'écriture" card and the "Approbations" tab; new MCP tokens are always read-only. The MCP audit history is kept.
- **Log analysis of a very large file:** "Analyze" on a file excluded from the batch now reads its last 200,000 lines (the details window says so) instead of the whole file, and runs one file at a time.

### Security

Fixes from the run-5 security audit (static review of v0.18.15):

- **Open files left behind, medium:** a capped read of a log with short lines (for example the 10,000-line backlog of the live tail, or format detection) stopped early without closing the file, leaking one descriptor per request until the server ran out of them. Every early stop now closes the file (and the gzip stream).
- **Regex generator, medium:** `POST /api/log-viewer/generate-regex` had no size limit and its work grew with the square of the number of fields, so one large request could block the server. Lines are now limited to 8192 characters and 256 fields.
- **Single-file analysis, low:** `analyze-file` read the whole file into memory, and several requests on large files could run at once. It now keeps the last 200,000 lines (read backwards), runs one analysis at a time and shares a running analysis of the same file.
- **Daily statistics (hardening):** the rollup cache copies the trimmed fields (a slice could keep the whole log line in memory) and holds at most 1,000,000 entries across all days and files.
- **MCP write tools removed:** the run-5 findings on them (rate limit race, jail name read as a fail2ban option) no longer apply.

### Technical

- `logReaderService.readLogFile` destroys its streams in a `finally`; `readLastLinesStreaming` trims its window in batches. `regexGeneratorService`: `MAX_GENERATE_REGEX_CHARS`, `MAX_GENERATE_REGEX_TOKENS` (RangeError, 400 from the route). `errorSummaryService.analyzeSingleFile`: `ANALYZE_FILE_MAX_LINES`, queue + in-flight map, `analyzedLastLines`. `incrementalDayReader`: `MAX_CACHED_ENTRIES_TOTAL`, `entryCount`.
- Removed `server/mcp/auditGate.ts`, `pendingApproval.ts`, `writeActions.ts`, `tools/fail2banWriteTools.ts`, `database/models/McpPendingAction.ts`, `src/components/McpApprovalsTab.tsx`, routes `/api/mcp/write-config` and `/api/mcp/pending*`; `mcp_pending_actions` is no longer created (an existing table is kept). `LOGVIEWR_MCP_SCOPE` and `LOGVIEWR_MCP_WRITE_RATE_LIMIT` have no effect.
- Tests: `server/services/__tests__/v01816Caps.test.ts` (fd release on early stop, regex generator bounds).

## [0.18.15] - 2026-12-15

### For users

- **Live log tail no longer piles up file watchers:** each time "Follow" was turned on, a file was changed or the socket reconnected, the server kept watching the file forever and reread every new line once per old watcher, until it restarted. Watchers are now released on unsubscribe, disconnect and sign-out.
- **Very large or odd log lines:** a journald JSON line with an unusual field no longer stops the live tail of its file, and very long Apache client fields are matched in constant time.

### Security

Fixes from the run-4 security audit (static review of v0.18.14):

- **Live tail (`/ws/log-viewer`), medium:** any signed-in user could open unlimited file watchers that survived unsubscribe and disconnect, each rereading and parsing the log on every write. Watchers are now owned by their subscription and released; a socket holds at most 4 subscriptions and 60 messages per 10 seconds; a `fromLine` backlog is capped at 10,000 lines (it used to read the whole file).
- **Format detection, low:** `detect-format` passed the requested `sampleSize` through, so `-1` parsed a whole host log in one go. It is now 1 to 1000 lines (50 by default).
- **Fail2ban audit rate limits, low:** the audit (30/min) and write (10/min) limits counted requests by Express `req.ip`, which any caller sets with `X-Forwarded-For`. A caller who is not signed in could fill another user's quota and block their audit views. They now use the same client IP rule as every other limit, so a caller only ever spends its own quota.
- **Fail2ban `logtarget` (hardening):** the runtime and persisted log target were free text, and fail2ban (root) opens any path with a chosen line format. Only the standard targets and `/var/log/fail2ban*` files are accepted now, also in a raw `fail2ban.local` save.
- **Parsers (hardening):** the IPv6 part of the Apache access and Grok patterns is bounded (a long run of `:` cost about 70 ms per line); journald `PRIORITY`, `_PID` and `__REALTIME_TIMESTAMP` are only read as strings or numbers; the live tail keeps an unparsable line raw instead of stopping.
- **Daily statistics (hardening):** the incremental reader keeps at most 200,000 entries per day and file, reads at most 32 MB per pass and trims client-written fields to 512 characters, so a flood of requests to a monitored site cannot grow its memory without bound.

### Technical

- `logReaderService.followFile` rewritten: per-call watcher and poll timer released by an `AbortSignal` (`ReadLogOptions.signal`), one read at a time, the old shared `stopFollowing(filePath)` maps removed; `STREAM_BACKLOG_MAX_LINES`. `logViewerWebSocket` keeps an `AbortController` per subscription.
- `server/plugins/fail2ban/logtarget.ts` (`isAllowedLogtarget`, `disallowedLogtargets`); `detectSampleSize` in `server/utils/queryParams.ts`.
- Tests: `server/services/__tests__/logReaderFollow.test.ts`, `server/plugins/host-system/__tests__/parserHardening.test.ts`, run-4 cases in `server/utils/__tests__/securityInputs.test.ts`.

## [0.18.14] - 2026-12-15

### For users

- **Live log tail works again:** the "Follow" mode of the log viewer never connected. Two WebSocket servers shared the HTTP server, and the first one refused every connection meant for the second (`/ws/log-viewer`). New lines now arrive live as intended.
- **Log Analytics, HTTP tab:** "HTTP codes by domain" now comes before "HTTP methods distribution"; the panel title and its menu entry follow the same order.
- **System logs in journald JSON format:** the IP column no longer shows bits of words (for example `a` taken from "Started Daily apt upgrade"); only real addresses are kept. A line whose message is not plain text (journalctl writes some as byte lists) no longer makes the whole file fail to open: it is decoded, and any line that cannot be parsed is shown as is.

### Security

- **Session token no longer in the WebSocket URL:** the browser used to open the live log socket with its 7-day session token in the address (`?token=`), where a reverse proxy access log could keep it, and those logs can be readable by any LogviewR user. It now asks for a single-use ticket valid 30 seconds (`POST /api/users/ws-ticket`) and opens the socket with `?ticket=`. Breaking for custom scripts: `/ws/logs` and `/ws/log-viewer` no longer accept `?token=`; fetch a ticket first.
- **IPv6 extraction in mail and journald parsers:** a crafted line with a long run of `:` after `[` could block the server for about 0.9 s per line while a log file was opened. The pattern is now bounded (under 1 ms).

### Technical

- `server/services/wsTicketService.ts` (issue, redeem once, 30 s, at most 1000 kept); `server/utils/wsUpgrade.ts` (`routeWebSocketUpgrades`, `handleUpgradeWith`): both WebSocket servers use `noServer`, one `upgrade` dispatcher by path, unknown paths closed.
- `server/plugins/host-system/ipv6Extract.ts` (`firstIpv6`, bounded candidates checked with `isIP`), used by `JournaldJsonParser` and `MailLogParser`; journald `MESSAGE` decoded when it is a byte array or another non-string value; `logParserService.parseLogFile` keeps an unparsable line raw instead of failing the file.
- Tests: `server/services/__tests__/wsTicketService.test.ts`, `server/plugins/host-system/__tests__/ipv6Extract.test.ts`.

## [0.18.13] - 2026-12-15

### For users

- **Faster pages over the network:** the server now compresses its answers (JSON and the web app files). The log analysis result goes from about 85 KB to 8 KB, and every page downloads less, most visibly on a remote or mobile connection.
- **Fewer requests at start-up and when changing page:** the theme colors were loaded twice after each sign-in, the plugin list was asked for twice when the dashboard opened, and the footer asked for the statistics of every log plugin again (2 requests per plugin) on each page change. Each is now loaded once; the footer totals are reused for 60 seconds, like the server cache behind them.

### Technical

- `server/middleware/responseCompression.ts` (`compression` package, 1 KB threshold); the MCP transport (`/mcp`) and `text/event-stream` answers are never compressed, so SSE frames are not held back. Test: `server/middleware/__tests__/responseCompression.test.ts`.
- `pluginStore.fetchPlugins` shares the request in flight; `themeManager.initTheme` reads the server colors once per session token (retried after a failure); `Footer` keeps its totals in a 60 s module cache.

## [0.18.12] - 2026-12-15

### For users

- **Correct line counts in large log files:** when a log file over 64 KB was read from its end (log table, search, statistics), its first part could be read twice and lines crossing a 64 KB boundary were cut in two. Statistics counted those duplicates (up to twice the real number of requests on some files), and the log table could show broken lines. Fixed: every line is now read once, whole.
- **Lighter background statistics:** the daily summary refreshed every 15 minutes reread all active log files each time (about 2 s for NPM and Apache). It now reads only the lines added since the previous pass: about 0.1 s after the first pass. The first pass after a start reads up to the last 32 MB of each file, so very busy days are counted in full.

### Security

- **Fail2ban statistics routes:** a negative `limit` (`/tracker`, `/map/events`, `/audit`, `/audit/attempts`, `/audit/internal`) removed the row cap, because SQLite reads `LIMIT -1` as no limit; limits are now bounded on both sides. The `days` value of `/status`, `/history`, `/tops` and `/tops/domains` is normalized (0 = all time, also for negative values or more than 10 years), so random values can no longer fill the route cache.

### Technical

- `logReaderService.readLastLinesFromEnd` rewritten on bytes (each chunk read once, lines and UTF-8 characters joined across chunks); new `readCompleteLines(path, from, to, skipFirst)`.
- `server/services/incrementalDayReader.ts`: per-day, per-file cache (inode, size, offset, compact entries) used by `logAnalyticsRollupService`; `parsePlannedFile` split into `fileHostFor` + `accessEntriesFromLines`.
- `server/utils/queryParams.ts`: `intQuery`, `daysQuery`, `MAX_PERIOD_DAYS`.
- Tests: `server/services/__tests__/logReaderService.test.ts`, query bound cases in `securityInputs.test.ts`.

## [0.18.11] - 2026-12-15

### For users

- **Security fixes** from the third security audit. Nothing changes in normal use; see Security below. Visible effects: a regex search that is too slow now stops after a few seconds with the message "Regular expression too slow" instead of freezing LogviewR for everyone; when 4 regex searches already run, a fifth one asks to retry. Logging out now ends the session on the server too. In Administration > Security, blocked entries now read `user:<name>` or `ip:<address>`.

### Security

- **Search regexes (web search and MCP `log_search`):** the v0.18.10 limit was not enough: some patterns it allowed (`(.|.)*Z`, large bounded repeats such as `.{0,9999}`, or three `.*`) still froze the whole server from one request by any signed-in user. Matching now runs in a worker thread with a 2 s limit per batch and 10 s per search, at most 4 at once, so the server keeps answering; a pattern over the limit stops the search.
- **Login lockout:** usernames and client addresses shared one counter table, so 5 failed logins with the username `192.0.2.10` blocked logins from that address. Counters are now kept apart (`user:` and `ip:` keys).
- **Reverse DNS (`GET /api/plugins/fail2ban/dns/batch`):** any string was looked up and kept in a cache that never shrank, so a signed-in user could grow the server memory. Only IP addresses are looked up now, and the cache holds at most 5000 entries.
- **Logout:** the logout button only cleared the browser storage; a copied token stayed valid up to 7 days. It now revokes the token on the server.
- **MCP unban of IPv6 addresses** (regression from v0.18.10): the canonical form was written uncompressed, which fail2ban does not recognise for an unban. It now uses the compressed form fail2ban stores (RFC 5952).

### Technical

- `server/utils/regexWorker.ts`: `RegexMatcher` (eval worker, per-batch timeout, total budget, `MAX_CONCURRENT_REGEX_WORKERS`), `RegexTimeoutError`. `logSearchService.ts` tests lines in batches (`MatchFn`); results carry `regexTimedOut` or `regexBusy`.
- `bruteForceProtection.ts`: `userLockKey` / `ipLockKey`; its cleanup interval is `unref()`'d.
- `ipLookupService.ts`: `isIP` check, bounded `dnsCache` (`DNS_CACHE_MAX`), timeout timer cleared.
- `userAuthStore.logout()` calls `POST /api/users/logout`; `canonicalizeIp` compresses IPv6.
- Tests: new run-3 cases in `server/utils/__tests__/securityInputs.test.ts` and `ipAllowlist.test.ts`.

## [0.18.10] - 2026-12-15

### For users

- **Security fixes** from the second security audit (API, login, MCP). Nothing changes in normal use; see Security below. Two visible effects: a search in regex mode with more than 3 open-ended repeats (`*`, `+`, `{n,}`) or longer than 200 characters now runs as a plain-text search (use bounded repeats such as `\d{1,3}`), and the fail2ban jail settings window (gear icon) is for admins only, like saving them: other users no longer see the gear.

### Security

- **Login:** a username or password sent as a JSON array or object is refused (400). An array username got a new brute-force counter on every attempt, so the per-account lockout never engaged. Username and password are capped at 30 and 72 characters, like account creation.
- **Users routes rate limit:** the in-house limiter was keyed by the request path and never purged, so random URLs under `/api/users` grew the server memory without authentication. It is now `express-rate-limit` keyed by route name + client IP, which also keeps memory bounded on `GET /me` and `PUT /:id` (the limiter runs before authentication there).
- **File listing patterns:** glob patterns sent to `/api/log-viewer/plugins/:id/files`, `/scan` and `/files-direct` could compile into regexes that froze the server (any signed-in user). Only admins may send patterns now (other users get the plugin's own), at most 20 patterns of 200 characters and 4 wildcards each, and runs of `*` collapse into one.
- **Search regexes:** stacked `.*` passed the ReDoS check and could freeze search-all. Search regexes (web and MCP `log_search`) now allow at most 3 open-ended quantifiers and 200 characters; rejected ones fall back to a plain-text search.
- **MCP ban guardrail:** IPv6 literals with an embedded dotted IPv4 (`0:0:0:0:0:ffff:192.168.1.1`, `::0.0.0.1`, `fd12::1.2.3.4`) slipped past the never-ban ranges and the trusted allowlist. The IP is now put in canonical form once, refused if it cannot be parsed, and the same string is checked and sent to fail2ban.
- **Favicon fetcher:** short or numeric IPv4 forms (`127.0.1`, `2130706433`) reached loopback without the DNS guard. Any domain the URL parser turns into an IP is refused, and IP-literal hosts (redirects included) are checked before connecting.
- **MCP resource `logviewr://mcp/audit/recent`:** returned every token's write history to any token, read-only ones included. It now lists only the caller's own entries.
- **Fail2ban `GET /jails/:name/params`** (raw `jail.d/<name>.local`, ignoreip lists) is admin only, like its POST.
- **Live tail WebSocket:** paths with `..` segments are refused outright, like the HTTP routes.

### Technical

- `server/utils/loginInput.ts` (`parseLoginCredentials`); `users.ts` `rateLimit(name, max, windowMs)` wraps `express-rate-limit`.
- `server/utils/globToRegex.ts`: `sanitizeClientPatterns`, `MAX_CLIENT_PATTERN*`; `log-viewer.ts` `getRequestedPatterns` (admin only).
- `compileSafeRegex(pattern, flags, { maxLength, maxUnboundedQuantifiers })` + `countUnboundedQuantifiers`; `SEARCH_REGEX_LIMITS` in `logSearchService.ts`. Other callers (admin parsing regexes, fail2ban filters) keep the old limits.
- `server/mcp/ipAllowlist.ts`: dotted IPv4 tails parsed in any IPv6 form, `canonicalizeIp`; `pickWriteParams` stores the canonical IP.
- Tests: `server/utils/__tests__/securityInputs.test.ts`, more cases in `ipAllowlist.test.ts` and `faviconService.test.ts`.

## [0.18.9] - 2026-12-15

### For users

- **Faster page loads:** the plugin stats shown in the header and the dashboard took about 2 s for NPM on every page load (one line was read from each of its ~1500 log files). They now check read access only and are cached 60 s: about 0.17 s, then a few ms. Saving a plugin's settings refreshes them.
- **More complete log statistics:** the daily summary and the period scans read at most 100 files, smallest first, so with many NPM proxy-host files the busiest sites could be left out. Files not modified since the start of the period are now skipped before that limit (they cannot hold lines of it), so the files that matter are always read.
- **Less background work:** yesterday's summary was recomputed every 15 minutes all day long; it now stops once it has been written well after midnight.
- **Fewer requests:** the OS type was asked by 8 parts of the page on each load; it is now asked once (dashboard: 30 requests down to 25 in development).
- **Log table:** URL, Referer, User-Agent, host, user and upstream cells no longer show the browser's grey tooltip on top of the app tooltip; long values wrap in the app tooltip.

### Technical

- `server/services/pluginStatsCache.ts` (60 s, cleared by `POST /api/plugins/:id/config`); `/plugins/:pluginId/stats` uses `fs.access(R_OK)` instead of reading one line per file; `force=true` bypasses the cache.
- `collectParsedEntries` / `planFilesToScan`: files whose mtime is before `dateFrom` minus 1 h are dropped before the per-plugin cap.
- `LogAnalyticsRollupService.isFinal`: yesterday is skipped once its row was written 30 min after the day ended.
- `src/utils/osType.ts` (`fetchOsType`, one shared request); `LogTable` `HAS_OWN_TOOLTIP`.

## [0.18.8] - 2026-12-15

### For users

- **Log stats calendar opens in an instant:** the calendar (heatmap, day of week, hour x day) used to reread every log file of the year, compressed ones included (about 2 s and 130 files on a small server). It now reads the daily summary saved in the database: about 5 ms. Only days the summary does not hold are read from the files, once: past days found that way are saved, so days whose log files were later rotated away stay on the calendar. The refresh button also rereads today from the files.
- **Days back on the calendar:** days that were missing because their log files had been rotated or compressed come back as soon as the summary has them.
- **New look for every Administration screen and the dashboard:** General, Plugins (cards, options, Regex, BanviewR), Analysis, Notifications, Theme, Security (Users, Protection, Network, Logs), Metrics, Database, MCP and Info, plus the `/profile` and `/users` pages and the dashboard widgets now share one layout: one card per topic with a lighter header, every setting on one row with its control in a right column (all fields line up), numbers with their unit, switches instead of checkboxes, the same sub-tab bar everywhere. All settings and behaviors are kept.
- **Plugin options open in a window:** clicking a plugin card opens its options in a large window over the page (closed with X, Escape or a click outside) instead of a long panel pushing the page down. Changes are still saved automatically, also when the window closes; `/settings/plugins/<plugin>` still opens it directly.
- **Theme screen reorganized:** sub-tabs (Themes, Colors and display, Animation), a theme gallery with previews, and custom colors and animation settings edited in a window with live preview.
- **These screens follow the theme:** cards, headers, borders and fields take the colors of the selected theme and the custom colors of the Theme screen (they were fixed to the Dark colors).
- **MCP tab moved before Info** in the Administration tabs. `/settings/regex` opens the Regex sub-tab directly.
- **Number fields:** a value can be typed freely (for example 10 in a field whose minimum is 3); it is checked when leaving the field.
- **General settings** are no longer saved again just by opening the screen.
- **Administration > Analysis redesigned:** the master switch on top with the auto-save state, a line telling when the scan runs (only when the Analysis page is opened or with "Rescan", result kept 5 min, nothing runs in the background), then two cards side by side, "Files scanned" and "Security check". Every setting is one row with its control in a right column, so all fields line up; numbers show their unit (files, MB, attempts); plugins are picked with buttons; options that depend on another one are indented and greyed when it is off.
- **Analysis page:** the scan result is now kept 5 minutes instead of 60 s ("Rescan" still reads the files right away), and the page shows the time of the last scan ("Last scan at 16:42") instead of "Cache (42 s ago)".
- **Plugin settings, host system files:** a default file missing on the machine (for example `/var/log/mail.err`, which only exists with a mail server such as Postfix) is now greyed with "not on this system" and no longer counts in the "N files unreachable" warning under the logs folder, even when it was enabled before. That count line is gone: the warning is now written on the file row itself, next to the icon ("Not found", "Not readable (permissions)"...), with the full cause on hover.
- **Update check no longer burns the GitHub quota:** a successful check was never cached, so every app load and every visit to the settings asked GitHub again (2 or 3 requests), and the anonymous quota (60 per hour, shared by every machine behind the same IP) ran out. Results are now cached for the chosen frequency, and when GitHub says the quota is spent, LogviewR waits for its reset time instead of asking again.

### Security

- `GET /api/settings/analysis` returned the whole analysis configuration (IP allowlist included) to any signed-in user. Non-admins now only get `errorSummaryEnabled`, which the footer needs.

### Technical

- `log_daily_stats.hour_counts` (new column, JSON array of 24 UTC hours; NULL = row written before v0.18.8, `[]` = checked, raw logs gone). `logAnalyticsRollupService`: hourly counts in `aggregateEntries`, `backfillDay` (inserts a missing past day; on an older row only fills `hour_counts`, never the totals), `getCalendarRows`.
- `server/services/logAnalyticsCalendarService.ts` (calendar moved out of `logAnalyticsService.ts`): rollup first, raw scan plugin by plugin for missing days, 60 s cache; response adds `sources` (`rollupDays`, `rawDays`) and `visitorsApproximate`. Pure merge helpers in `calendarSources.ts`, with tests.
- `src/components/settings/SettingsUi.tsx`: shared blocks of the Administration screens and dashboard (`SettingsCard`, `CollapsibleCard`, `SettingRow`, `SettingBlock`, `NumberField`, `Switch`, `SaveStatus`, `MasterBar`, `SubTabBar`, `RowValue`, `SettingsModal`). Plain `<div>`s: themes style every `<header>` element, which broke the card corners. Colors through `.lv-card`, `.lv-card-head`, `.lv-muted`, `.lv-inset`, `.lv-border`, `.lv-divide` (theme variables, `styles/themes.css`).
- `SettingsPage.tsx` (about 4150 lines down to about 370): screens moved to `GeneralSection`, `DatabaseSection`, `NotificationsSection`, `InfoSettingsSection`, `UsersManagementSection`, `AnalysisSettingsSection`; dead `UserProfileSection`, `PluginPrioritySection` and orphan state removed. `ThemeSection` split under `components/theme/`, plugin panel blocks in `components/plugins/PluginPanelUi.tsx`.
- Toasts above windows (`z-[10001]`); plugin panel "saved" bubbles positioned in viewport coordinates.
- `AnalysisSettingsSection.tsx` (out of `SettingsPage.tsx`). `PathAccessBadge` gets a `short` label (`logAccess.short.*`).
- `updates.ts`: every answer of `/api/updates/check` goes through one `reply()` that caches successful results; in-memory pause until `x-ratelimit-reset` after a 403/429.
- i18n: `analysis.loadFailed`, `saveFailed`, `autoSave`, `whenScanRuns`, `cardScanTitle`, `unitFiles`, `unitMb`, `unitAttempts`, `logAccess.short.*`; unused `analysis.errorSummarySection`, `errorSummaryDesc`, `save`, `saved` removed.

## [0.18.7] - 2026-12-15

### For users

- **Log analysis has its own page:** the "Analysis / Error logs" card left the dashboard for a dedicated **Analysis** page (`/analysis`). Open it with the new shield icon at the bottom left of the footer, next to the Log stats icon. The icon only shows when the analysis is enabled in **Administration > Analysis**. Admins get a **Settings** button on the page that opens that tab.
- **Full-page layout, details in a window:** no folding frame any more, the page grows with the results (no inner scroll bar). Each file is one compact row: size first, file name, then the site domain with its favicon (Apache, Nginx, NPM; Apache ServerAlias count) or the machine name (System logs), error count and the open button. Clicking a row opens a window (modal, closed with X, Escape or a click outside) with the counts, top errors, suspicious entries and messages by severity, one log line per row across almost the whole screen width (cut with … only past it, full text on the line title). The expand chevron is gone.
- **Dashboard:** the search comes first, then the **Quick access** card (favorites / recent files).
- **Faster dashboard:** the error scan (up to 30 files per plugin, read from the end) used to start on every dashboard load, even with the card folded. It now runs only when the Analysis page is opened (results still cached 60 s, refresh button unchanged).
- **Off by default on new installs:** the server enabled the analysis by default while the settings said "Off by default". It is now really off on a fresh install. **Upgrade note:** an install that never saved the Analysis settings had it on through that default and now has it off; turn it back on in Administration > Analysis.
- **Analysis settings cleaned up:** the "Analyze archives (tar.gz)" and "Use external bases" switches did nothing and are gone. Setting texts now talk about the Analysis page instead of the dashboard card.

### Technical

- `src/pages/AnalysisPage.tsx` shows `ErrorFilesCard` as a flat page body (no folding frame, no duplicated title); `src/stores/analysisStore.ts` holds `errorSummaryEnabled` for the footer, updated by the settings tab on save. `App.tsx`: page type `analysis`, `/analysis` route, shared `renderMainHeader` for the Log analytics and Analysis pages.
- `errorAnalysisConfig.ts`: `errorSummaryEnabled` defaults to `false`; unused `linesPerFile` (the check depth sets the lines read), `analyzeArchives` and `useExternalSecurityBases` removed (stored values are ignored on read).
- `server/services/logFileDomainEnrich.ts`: NPM / Apache / Nginx domain, log-content fallback and machine name, moved out of the `/largest-files` route and now also applied to `/error-summary` and `/error-summary/analyze-file` files (`domain`, `aliases`, `machine`; the cached summary is not modified).
- `ErrorFileDetails.tsx`: details modal (96 % of the screen width, one log line per row) opened by a click on a row (stays open until X, Escape or a click outside); `ErrorFilesCard` rows no longer expand in place.
- Removed the dead `server/plugins/analysis/` prototype (never registered) and its commented import.
- i18n: `analysisPage.*`, `footer.analysisTooltip`, `analysis.savedNextScan` (was `savedRefreshDashboard`); unused `analysis.inDev*`, `autoAnalysis*`, `anomalyDetection*`, `smartAlerts*`, `analyzeArchives*`, `useExternalBases*`, `linesPerFile` removed.
- Docs: LOG_VIEWER and SECURITY (EN/FR) describe the Analysis page and the new default.

## [0.18.6] - 2026-12-15

### For users

- **cloud-init logs parsed:** `cloud-init.log` used to show every line with no date and as "info", the date and level staying inside the message. Lines now get their date, their level (debug, info, warning, error) and a **Module** column (`main.py`, `util.py`...), so the date and Level filters work on it. cloud-init writes its dates in UTC: they are shown in the server's time like other logs (20:17 UTC reads 21:17 in Paris).
- **`cloud-init-output.log`:** the "Cloud-init ... running 'init' at ..." lines are dated, with a **Stage** column (`init-local`, `init`, `modules:config`, `modules:final`, `finished`), which gives the boot history. Command output lines (`ci-info` tables) keep their text, with a level when they say WARNING or ERROR.
- **Lines without a date no longer jump to the top:** when sorting by date (or by any column), lines without a value now stay after the others, in file order, whatever the sort direction. Before, sorting newest first put all of them on the first pages.
- The dashboard "Largest log files" card shows the "Cloud-init" type.

### Technical

- `ServiceLogParsers.parseCloudInitLine`; host-system type `cloud-init` (file names starting with `cloud-init`, also when added by hand), columns `timestamp, level, module, stage, message`.
- `LogTable` sort: entries without a value for the sorted column are kept apart and appended in their original order.
- i18n: `logTypes.cloudInit`, `logViewer.table.columns.stage`.
- Tests: cloud-init cases in `ServiceLogParsers.test.ts` (UTC dates, levels, stage lines, undated output lines, file type detection).

## [0.18.5] - 2026-12-15

### For users

- **One log table layout for every plugin:** the toolbar above the table now has two lines everywhere. Line 1 is the file: name, favourite star, NPM domain, then size, number of lines and share of lines read, each shown once (the coloured "total lines" / "valid lines" badges and the repeated size are gone), with **Columns** on the right. Line 2 holds the search box and the filters of the plugin, all on the same line, with the page position ("1 to 50 of 281"), page buttons and lines per page on the right.
- **Column titles stay in view:** the rows scroll inside the table, so the titles no longer disappear on long pages. Titles are in French (in English with the English interface), always on one line (NPM "Response time" and "Upstream status" used to wrap), and the sort arrow only shows on the sorted column or on hover.
- **Aligned columns:** sizes and times right-aligned, status, method and level badges centered, titles aligned like their cells.
- **Empty columns hidden:** a column with no value in the file (on a default NPM host: Referer, Upstream, Time, Cache, Upstream status) is left out and named under the table, with **show** to bring it back. The new **Columns** menu shows or hides any column; the choice is kept by the browser per plugin and log type, and **Reset to default** undoes it.
- **Long messages end with "…"** and use the free width of the table, instead of being cut sharply at a fixed width; hovering shows the whole text.
- **New filters:** **Level** for every log that has one (Apache and Nginx error logs, not only System logs), **Module** for the Apache error log, **Action** for dpkg (as a list when there are more than 6 values). A filter offering a single value is no longer shown, and the values offered no longer shrink to the selected one once a filter is active.
- **Fixed:** the "Level" filter of System logs sat lower than the other filters under a stray line; System logs now show the OS logo next to the file name like in the header.
- **Fixed plural texts:** "38602 ligne au total", "1 lignes illisibles" and the same mistake in the regex count, the login attempts of the Security settings, the debug log count and the Fail2ban IP tracker row count.

### Technical

- `src/components/log-viewer/logColumns.ts`: column label keys (`logViewer.table.columns.*`), alignment, `findEmptyColumns`, per plugin + log type overrides in `localStorage` (`logviewr.columns.<plugin>.<logType>`), `resolveVisibleColumns`; replaces the daemon-only empty `pid` rule.
- `ColumnsMenu.tsx`: column picker. `LogTable`: two-line toolbar, sticky `thead` inside a scroll box (`max-height: calc(100vh - 340px)`), last column `width: 100%; max-width: 0` with an ellipsis, new props `allLogs` (filter values and empty columns come from every line, not the filtered ones) and `osType`.
- `LogFilters` rewritten as a compact row only (its only use): `ChipGroup`, `FieldSelect`, `LogFilters.fields` (`Record<column, values[]>`, applied in `LogViewerPage`, cleared on file change); its unused search box, mobile modal and expanded block are gone.
- i18n: `logViewer.table.*` in en/fr; every `_plural` key renamed `_one` / `_other` (i18next v21+ format; `_plural` was ignored, so the singular showed for any count).
- Tests: `src/components/log-viewer/__tests__/logColumns.test.ts`, now run by `npm test` and the CI with the server tests.

## [0.18.4] - 2026-12-15

### For users

- **Unreachable log files are no longer hidden silently:** a file added in the plugin settings that LogviewR cannot open (missing, folder not traversable, file not readable) used to vanish from the "Log files" menu with no message. It now stays listed, greyed with a lock, and hovering the lock gives the cause and the fix (adm group or ACL, see the README).
- **Warning in the plugin settings** (Host System, Apache, Nginx, NPM): a ⚠ under the logs folder field and next to each configured file says at once why a path cannot be read; a counter shows how many files are affected. Checked again on every change, so the warning goes away by itself once the permissions are fixed.
- A file added by hand in a subfolder of `/var/log` that the scan skips (for example `/var/log/myapp/app.log`) is now listed too.
- **Plugin settings easier to read:** sections start folded, and unfolding one opens all its sub-sections. Opening "Files detected with regex" refreshes the list (no more scan when the page loads). For the System plugin, "Default files" (tick boxes) and "Added by hand" (your own files) replace the old "Configured files" list, which showed the same files twice.
- **Default system files missing on this machine are greyed out** with "not on this system" (for example `syslog` and `auth.log` on a Debian with journald only), instead of being ticked for nothing. The default list now also offers the most common logs: `dpkg.log`, `apt/history.log`, `apt/term.log`, `unattended-upgrades.log`, `alternatives.log`, `ufw.log`, `fail2ban.log` (Debian family), `dnf.log` (RHEL family), `pacman.log` (Arch), `zypper.log` (openSUSE). Only syslog/messages and auth/secure are enabled by default, as before.
- **"Files detected with regex" no longer empty for the System plugin:** detected files that were neither system, rotation nor hand-added files were hidden; they now show under "Supplementary".
- **Same header on every page:** the settings header now has the size of the others, with the LogviewR logo on the left (click: back to the dashboard), the page title, the active plugin icons, then the clock and the user menu on the right.
- **Domain favicons in Log Analytics:** "HTTP codes by domain", "Referring sites", "Virtual hosts" and "Referrer URLs" show the favicon of each domain, fetched by the LogviewR server from the site itself (LAN sites work too).
- **Where a URL was requested:** "Requested files" and "Top 404" show under each URL the domain (with favicon) and the log file that saw it most, and "+N" when other domains or files saw it too.
- **Log Analytics names the machine** the logs come from, next to the page subtitle.
- **Dashboard, "Largest log files":** new Domain column with favicon for web logs (Apache, Nginx, NPM) and the machine name for system logs. The Type column shows readable labels grouped by colour (Access, Errors, System, Kernel, Logins, Packages, PHP, Database...) and marks compressed or rotated copies, often safe to delete.
- **Apache domains read from the Apache configuration:** the `ServerName` (and `ServerAlias`) of the vhost that writes a log file names its domain, even when the file name carries none. Used by the dashboard card and by Log Analytics for Apache lines without a virtual host field. Apache file names like `access.example.fr.log` are recognised too, and NPM files get their domain from their own lines when NPM's database and proxy host configs are not reachable (NPM on MySQL/MariaDB, logs mounted alone).

### Technical

- `server/services/logFileAccess.ts`: `checkLogFileAccess` / `checkLogDirAccess` classify a path (`ok`, `missing`, `folder-blocked`, `unreadable`, `not-a-file` / `not-a-folder`).
- `LogFileInfo.access`; `HostSystemLogPlugin.listConfiguredFilesOutside` keeps unreachable files with their cause (missing ones only for hand-added files: the OS-detected lists name files that do not exist on every host); `files-direct` returns `access` with `readable`.
- New route `POST /api/plugins/path-status` (admin, rate-limited, at most 100 paths): status of log files and folders, `outside` when not under an allowed root.
- Front: `usePathAccess` hook, `PathAccessBadge`, `utils/logAccess.ts`; i18n `logAccess.*` in en/fr. A readable empty file is no longer described as "not accessible", and an unreachable one no longer as "(empty)".
- Tests: `server/services/__tests__/logFileAccess.test.ts` (the permission case runs as a non-root user, skipped as root).
- `server/services/apacheVhosts.ts`: `parseApacheVhostConfig` / `apacheVhostsByLogFile` read `<VirtualHost>` blocks of `/etc/apache2/sites-enabled` or `/etc/httpd/conf.d` (through `/host` in Docker, absolute symlinks resolved inside it, files over 512 KB skipped, cached one minute).
- `server/services/logFileDomain.ts`: `extractVhostFromLogPath` (domain before or after `access`/`error`), `hostFromLogLine` (NPM access and nginx error lines), `domainFromLogContent` (last 16 KB of the current file, or the first 16 KB of a `.gz` when the current file is empty).
- `server/utils/hostHostname.ts`: `readHostHostname` (host name through `/host` in Docker), shared with `/api/system/server`; `largest-files` returns `machine` and `aliases`, `/analytics` returns `machine`.
- Log analytics entries keep their log `file`; `urlsWithExtras` and `notFoundUrls` items carry `host`, `hostCount`, `file`, `fileCount`; Apache/Nginx lines without a host get the vhost of their file.
- `OSDetector.getDefaultLogFiles` lists per OS family; default files are checked through `/api/plugins/path-status` to grey out missing ones.
- Front: `HeaderLogo` and `ActivePluginIcons` shared by the main and settings headers; `DualBarChart` `renderKeyIcon` / `renderKeySub`; `domainKeyIcon`, `UrlOrigin` in `log-analytics/shared.tsx`; i18n `logTypes.*`.
- Dev: `npm run dev` watches every `server/**/*.ts` file and no longer clears the screen on reload (`tsx watch --clear-screen=false --include`).
- Tests: `apacheVhosts.test.ts`, `logFileDomain.test.ts`, `logAnalyticsUrlOrigin.test.ts`.

## [0.18.3] - 2026-12-15

### For users

- **LogviewR no longer runs as uid 1000 in the container:** the image's `node` user was uid 1000, which on most hosts is the first human account, so through the read-only host mount LogviewR could read that account's private files. It now runs as uid/gid **65532** by default, a uid no host account normally gets (`useradd` stops at 60000, systemd dynamic users use 61184-65519, `nobody` is 65534). Reading logs does not change: it goes through the `adm` group.
- **New variables `LOGVIEWR_UID` / `LOGVIEWR_GID`** to choose the uid/gid. `LOGVIEWR_UID: 1000` keeps the old behavior; the line is in every docker-compose example, commented out. `0` (root) is refused.
- **Startup message:** the container logs the uid it runs as, and warns when a host account has the same uid.

### Upgrade note

- Nothing to change in your compose. At the first start, `data/` and `config/` are given to uid 65532: on the host, `ls -l` shows `65532` as owner.
- A host script or backup that reads `data/` **as the uid 1000 user** loses access (root is not affected). Read it as root, or set `LOGVIEWR_UID: 1000`.
- Going back to v0.18.2 gives the files back to uid 1000 at its first start.

### Technical

- `docker-entrypoint.sh`: `LOGVIEWR_UID` (default 65532) and `LOGVIEWR_GID` (default: the uid) validated (numbers, not 0, not already another user or group of the image); the `node` lines of `/etc/passwd` and `/etc/group` are rewritten (busybox has no `usermod`), `/home/node` re-owned, then the existing `chown -R` of `/app/data` and `/app/config` applies the new owner. Everything keyed on the name `node` (sudoers `logviewr-net`, `adm` and fail2ban groups, `su-exec node`) is unchanged.
- Host account check against `${HOST_ROOT_PATH}/etc/passwd` (directory-only accounts such as LDAP cannot be seen).
- Docs: README EN/FR (environment table, "Container user" section), the three docker-compose files.

## [0.18.2] - 2026-12-15

### For users

- **More system logs read field by field:** packages (`dpkg.log`, `alternatives.log`, `apt/history.log`, `apt/term.log`, `unattended-upgrades/`), php-fpm (`php*-fpm.log`), Lynis (`lynis.log`) and Redis (`redis/redis-server.log`). Each gets its date and level, plus its own columns: action, package and version for packages, pool for php-fpm, test id for Lynis (suggestions shown as notice, warnings as warn), pid and role for Redis. Also MariaDB/MySQL (`mysql/error.log`: level, component such as InnoDB, thread) and ClamAV (`freshclam.log`, `clamav.log`: WARNING/ERROR and FOUND set the level). Lines that are free command output (dpkg messages inside `apt/term.log`) stay raw.
- **`messages` is listed** on Debian, Ubuntu and Mint: it was readable but missing from the file list.
- **README, "System Log Access" rewritten:** how the container reads the host logs (read-only mount, `node` user, `adm` group, path guard), how to give access to a log that stays closed (recommended: `adm` group plus the logrotate rule, or an ACL for freshclam, which resets its log group at every start; MariaDB, freshclam, php-fpm, rkhunter and letsencrypt cases), how to check it from the container, and the other ways with their drawbacks. Same in French.
- **Nextcloud logs in System logs:** `nextcloud.log` is now read field by field: level (debug, info, warn, error, crit), app, user, IP, method, URL and message, with the exception class and message added when Nextcloud logged one. Before, these JSON lines were shown raw or read as journald entries.
- **Nextcloud maintenance scripts:** lines such as `2026-07-09 13:30:47 [INFO] message`, written by scripts around `occ`, get their date and level. Indented lines (the state block printed by `occ status`) stay as they are.
- **`/var/log/nextcloud/`, `apt/`, `unattended-upgrades/`, `redis/`, `mysql/`, `mariadb/` and `clamav/` are listed:** the System plugin still skips the other subfolders of `/var/log`.
- **Files added in the System plugin settings are listed:** a log added by hand outside `/var/log` (for example Nextcloud's `data/nextcloud.log`) was saved but never shown in the "Log files" menu, so it could not be opened. It is now listed, and a file with a dedicated parser gets its type from its name (`nextcloud.log` is read as Nextcloud), unless you set your own regex. `nextcloud.log` placed directly in `/var/log` is read as Nextcloud too.
- **Other script logs:** any file of an unknown type that uses the same `date [LEVEL] message` format now shows its date and level too.

### Technical

- New `server/plugins/host-system/NextcloudLogParser.ts` (`parseNextcloudJsonLine`, `parseScriptLogLine`, `parseNextcloudLine`), log type `nextcloud` (files named `nextcloud*`), columns `timestamp, level, app, user, ipAddress, method, url, message`.
- `HostSystemLogPlugin`: journald JSON auto-detection skipped for `nextcloud`; `custom` and unknown types try the script format before syslog; `KNOWN_APP_LOG_DIRS` (`nextcloud`) scanned one level deep, exclude filters still applied. Symbolic links are still not listed and the log path guard is unchanged: a `nextcloud.log` linked outside `/var/log` must be added to the plugin settings. `listConfiguredFilesOutside()`: enabled files of `logFiles`, `customFiles`, `autoDetectedFiles`, `systemBaseFiles` outside the scanned folder are appended to the scan (regular files only, no duplicates); `NAME_DETECTED_TYPES` sets their type from the name unless a custom regex is set.
- New `server/plugins/host-system/ServiceLogParsers.ts` (`parsePackageLine`, `parsePhpFpmLine`, `parseLynisLine`, `parseRedisLine`, `parseMariadbLine`, `parseClamavLine`), log types `packages`, `php-fpm`, `lynis`, `redis`, `mariadb`, `clamav`, chosen by file name or parent folder before the generic syslog-like names. `KNOWN_APP_LOG_DIRS` also holds `apt`, `unattended-upgrades`, `redis`, `mysql`, `mariadb`, `clamav`. `messages*` added to the Debian/Ubuntu and Mint patterns.
- `LogTable.tsx`: header labels for the new columns (App, Package, Version, Pool, Test, Role, Thread).
- Tests: `NextcloudLogParser.test.ts` (15), `ServiceLogParsers.test.ts` (19). Checked on the last 400 lines of each real file: dpkg, alternatives, php-fpm, lynis, unattended-upgrades and redis 100% dated. Checked on a real Nextcloud 35 log: 628 of 628 JSON lines parsed. Docs: README (EN/FR), `PARSERS_HELP` (EN/FR).

## [0.18.1] - 2026-12-14

### For users

- **NPM on MySQL/MariaDB:** when Nginx Proxy Manager keeps its data in MySQL or MariaDB, there is no `database.sqlite`, so `proxy-host-12` logs showed a number instead of their domain and the dashboard search did not find NPM hosts. LogviewR now reads the domains from the `nginx/proxy_host/*.conf` files NPM writes whatever its database is. No database access, no credentials, nothing to change in the docker compose.
- **NPM settings:** the "Detect database.sqlite" button becomes "Detect the domain source": it shows `database.sqlite`, or `nginx/proxy_host` for NPM on MySQL/MariaDB. "Discover" also accepts an NPM folder without `database.sqlite`.

### Technical

- New `server/plugins/npm/npmProxyHostConf.ts`: parses `<id>.conf` (`server_name`, `set $forward_scheme/$server/$port`, `ssl_certificate`, `force-ssl.conf`); a disabled host (header comment only) keeps its domains and is reported disabled; `<id>.conf.err` is used only without `<id>.conf`; files over 1 MB skipped.
- `server/routes/plugins.ts`: one `loadNpmProxyHosts()` (SQLite first, then the configs) feeds `readNpmProxyHosts()` (dashboard domain search) and `/npm/domain-map` (`source: 'sqlite' | 'conf' | 'none'`). `/npm/detect-db` returns `source`; `/npm/detect-layout` returns `confFound` / `confPath` and is found with logs plus either source.
- Legacy Fail2ban plugin: the NPM id to domain map uses the same fallback.
- Tests: `npmProxyHostConf.test.ts`. Docs: README (EN/FR), `LOG_VIEWER`, `API` (EN/FR).

## [0.18.0] - 2026-12-11

### For users

- **Favorite log files:** click the star next to the file name of an open log, or next to a recent file on the dashboard, to add it to your favorites; click it again to remove it. Favorites are saved per account on the server, so they follow you on every browser.
- **Dashboard "Quick access" card** (was "Log viewer history"): two tabs, Favorites (opened by default when you have some) and Recent (the history, unchanged). One click opens the file.
- **BanviewR footer button:** shows BanviewR's real icon, like the header and the plugin list.
- **Clearer update banner:** it shows "Update available", the version change (`v0.17.15 → v0.18.0`), the main change in one line with the number of other changes, and a link to the release notes. It used to show the first raw line of the notes (`### For users`).

### Technical

- New table `log_favorites` (user, plugin, path, log type; unique per user and file; deleted with the user), `LogFavoriteRepository` (max 50 per user).
- `GET/POST/DELETE /api/favorites` (`server/routes/favorites.ts`, auth, 60/min, validated plugin id, absolute path and log type). Only a reference is stored: reading the file still goes through the log-viewer path guard.
- `favoritesStore` (Zustand, one shared load request, emptied on logout), `FavoriteStar` component, `LogHistoryCard` with tabs.
- `GET /api/updates/check` also returns `releaseSummary: { headline, more }` (`server/utils/releaseNotes.ts`: first "For users" bullet, markdown removed, other bullets counted).
- Tests: `logFavorites.test.ts`, `releaseNotes.test.ts`. Docs: `API.md` / `API.fr.md`.

## [0.17.15] - 2026-12-11

### For users

- **BanviewR icon:** the header, the plugin list and the dashboard cards now show BanviewR's real favicon (the 3x3 grid with one red "banned" square) instead of the red shield.

## [0.17.14] - 2026-12-11

### For users

- **Log search no longer clears itself** ([#47](https://github.com/Erreur32/LogviewR/issues/47)): typing in the search field of a log (host system, Apache, NPM, Nginx) showed the matching lines for about a second, then the field emptied and the full list came back. The search now stays active until you clear or change it, with or without live mode and auto-refresh.

### Technical

- `LogFilters.tsx`: the filter panel is rendered with `hideSearch` next to the pagination-bar search input. Its own `searchValue` stayed `''`, so its 300 ms debounce saw a mismatch with `filters.search` and sent `search: undefined`. The debounce and the outside-clear sync are now skipped when `hideSearch` is set.

## [0.17.13] - 2026-12-10

### Technical

- CodeQL fixes found on `main` after v0.17.11: the Fail2ban geolocation routes (`/map/resolve/:ip`, `/geo/:ip`, `/ip/:ip`) check the characters of the IP again before `isIP()` (js/request-forgery); `GET` and `POST /api/system/security` are rate limited with `express-rate-limit`, which replaces the in-house limiter of `system.ts` (js/missing-rate-limiting).

## [0.17.12] - 2026-12-10

### For users

- **Dashboard search also finds domains:** type part of a name (e.g. `theme`) and the search card lists the matching NPM proxy hosts and Apache vhosts above the log results, each with its favicon, other names, resolved IP, NPM target (`http://host:port`), SSL and disabled badges, and one button per current log file (NPM / Apache, access / error) that opens it. Not shown in regex mode.

### Technical

- `GET /api/log-viewer/domains?q=` (auth, log-viewer rate limit): `server/services/domainSearchService.ts` (`searchDomains()`, `apacheVhost()`), max 20 hits, DNS lookup with a 1.5 s timeout.
- `readNpmProxyHosts()` in `server/routes/plugins.ts`: proxy hosts read once from NPM's database (read-only).
- Tests: `domainSearchService.test.ts`.

## [0.17.11] - 2026-12-10

### For users

- **Login:**
  - Failing logins with the admin username no longer locks the admin out from the address they last signed in from (that address keeps its own IP lock).
  - An unknown username and a wrong password get the same answer in the same time; "account disabled" is only shown when the password is right. The login form no longer tells which usernames exist.
  - The "new address" login notification works again (it compared the address with itself).
- **JWT secret warning:** shown only when `JWT_SECRET` is set to fewer than 32 characters. An unset secret is replaced by a strong random one, so the old "Default JWT secret detected" warning was a false alarm. The login screen warning now actually loads (the route needed a session the screen did not have yet).
- The theme (global for every user) can only be changed by an admin, and its custom colors are checked.
- Content-Security-Policy: no inline scripts, no more `way.myoueb.fr` (the removed analytics), `frame-ancestors 'none'`.
- A fresh install no longer logs `no such table: app_config` errors at first start, and applies the database performance settings right away.
- MCP: `mcp_pending_status` only shows the caller's own queued actions.
- **`REQUIRE_HTTPS=true` now works:** plain HTTP page loads are redirected to `https://`, API calls get 403 `HTTPS_REQUIRED` (HTTPS = TLS, or `X-Forwarded-Proto: https` from a trusted proxy; local healthchecks pass). Before, it was only displayed.
- `DASHBOARD_PORT` defaults: the startup banner follows `PORT` in production (was a fixed 7500) and the Vite port in Docker dev (was 3777); its WebSocket URL shows `/ws/log-viewer`.
- CORS: an origin `*` is ignored (warning in the logs); list the allowed origins instead.

### For developers

- `authService.login()`: bcrypt compare against a cached dummy hash for unknown users, disabled checked after the password. `users.ts` reads `lastLoginIp` before login (lock exception, `isNewIp`).
- `authService.isJwtSecretWeak()` (`MIN_JWT_SECRET_LENGTH = 32`, env secret only) used by `/api/system/security-status` (now public, rate limited), `/api/system/security` and the startup notification.
- `settings.ts`: `POST /theme` admin only, `cleanCustomColors()`. `index.ts`: CSP without `'unsafe-inline'` in `script-src`; CORS `*` ignored.
- Fail2ban plugin `/geo/:ip`, `/ip/:ip`, `/map/resolve/:ip` validate with `isIP()`.
- `connection.ts`: perf config applied after the schema on a fresh DB. `DEBUG` read as `=== 'true'` everywhere.
- MCP allowlist comment and docs: env and admin lists are a union (behavior unchanged).
- `server/middleware/requireHttps.ts` (`classifyTransport()`), mounted before the routes; `getTrustedProxyIps()` exported from `clientIp.ts`. `express-rate-limit` on `/api/settings` (120/min).
- Tests: login enumeration cases in `authSession.test.ts`, `requireHttps.test.ts`.

## [0.17.10] - 2026-12-10

### For users

- **Docker image hardening:**
  - The `node` user can only run one root helper, `logviewr-net`, which allows the firewall commands LogviewR uses and refuses the options that would give root access (`iptables --modprobe`, `ipset -file`, `nft -f`). Before, sudo allowed `iptables`, `ipset`, `nft`, `iptables-save` and `iptables-restore` with any argument.
  - The application code in the image belongs to root and cannot be modified by the running app; only `/app/data` and `/app/config` are writable.
  - `/app/data` (database, backups) is private to the app: directories 750, files 640, `umask 027` (was 755/644).
- Log file search: NPM files match every domain of their proxy host (typing `rss` finds a host whose secondary name is `rss.example.fr`). Apache files show and match the other domains of the NPM proxy host serving the same vhost.

### For developers

- `docker/logviewr-net` (POSIX sh wrapper, copied to `/usr/local/sbin`), sudoers reduced to it; `server/plugins/fail2ban/privExec.ts`: shared `priv()` (root: direct; wrapper present: `sudo -n logviewr-net`; else `sudo -n <cmd>`), replacing three local copies and two inline sudo calls.
- Blocklist refresh feeds `ipset restore` through stdin instead of a temp file (`-f`).
- Dockerfile: `COPY` without `--chown` (root-owned code), `mkdir /app/data /app/config` owned by node; entrypoint chmod 750/640 and `umask 027`.
- `GET /api/plugins/npm/domain-map` also returns `names` (id to every domain of the host). `LogFileSelector`: `apacheVhost()`, `fileDomains()`, NPM alias index.
- Tests: `logviewrNet.test.ts` (runs the real wrapper against fake binaries). Image built and checked locally: health 200, wrapper allows the used commands, refuses `--modprobe` and direct `sudo iptables`, `/app/server` not writable.

## [0.17.9] - 2026-12-10

### For users

- **Security audit fixes** (API, login, MCP; the Fail2ban plugin stays):
  - **Registration closes after the first admin.** Before, anyone who could reach the login page could create a `user` account and read logs, server info and fail2ban data. Now only an admin adds accounts (Settings > Security > Users).
  - **Sessions follow the account.** A demoted admin loses admin rights at once; a disabled or deleted account, or a password change, logs out every other session of that account (yours gets a fresh token and stays open). Live log streams re-check this every 30 seconds.
  - Raw Fail2ban files (filters, actions, `fail2ban.conf`/`jail.local`, exports, backups) are admin only: they can hold API keys.
  - Plugin credentials (such as the NPM MySQL password) are no longer sent to non-admin accounts.
  - The live application log stream (`/ws/logs`) is admin only, like the Logs page.
  - Two log viewer routes that read a stored file entry now apply the log directory check added in v0.17.8.
  - Favicons: a domain resolving to the LogviewR host itself, a link-local address (cloud metadata) or multicast is refused, checked at connect time. LAN sites keep working.
  - MCP: an IPv4 address written in IPv6 hex form (`::ffff:c0a8:101`) no longer slips past the never-ban ranges.
  - Profile: username, email and avatar are validated like at account creation.

### For developers

- `authService.authenticateSession()` (token + DB account: exists, enabled, same password; role from the DB) used by `requireAuth`, `optionalAuth` and both WebSockets; `issueToken()` embeds `pwv`, a SHA-256 fingerprint of the password hash. Tokens issued before 0.17.9 carry no `pwv`: **everyone logs in again once after the update.**
- `server/utils/wsSession.ts`: `recheckSocketSession()` on every WebSocket ping.
- `UserRepository.count()` / `createFirst()` (atomic `INSERT ... WHERE NOT EXISTS`), `authService.registerFirstAdmin()`; `/api/users/check` returns `hasUsers` only.
- `PUT /api/users/:id` returns `token` after an own password change; `userAuthStore.setToken()`; Profile and Settings pages store it.
- `plugins.ts`: `settingsForRole()` strips keys matching `/(pass(word)?|secret|token|api_?key)$/i` for non-admins.
- `faviconService`: `isBlockedAddress()` and a guarded `lookup` on every request.
- `ipAllowlist.normalize()` unwraps hex IPv4-mapped IPv6.
- `config.ts` import path check requires the directory separator.
- Tests: `authSession.test.ts`, `ipAllowlist.test.ts`, `isBlockedAddress` cases (162 tests).

## [0.17.8] - 2026-12-10

### For users

- **Breaking, Prometheus:** `/api/metrics/prometheus` is no longer public. It answers 404 while the export is off, and otherwise needs the new **scrape token** (Settings > Metrics > Prometheus: copy it, or regenerate it) or a LogviewR session. Add to your `scrape_configs`: `authorization: { type: Bearer, credentials: '<scrape token>' }`. The **Test** button now uses the token. See [Docs/EXPORTERS.md](Docs/EXPORTERS.md).
- Security hardening (the Fail2ban plugin stays available for the migration to BanviewR):
  - The log viewer only reads files under the log directories configured for each plugin (base path, `/var/log`, files listed in its settings), over HTTP and over the live WebSocket. Before, any logged-in user could read any file the container can see.
  - Admin only: log sources, file and regex settings, the update-check settings, and every write of the legacy Fail2ban plugin (ban/unban, jails, config files, ipset/iptables, backups, restores, imports). Other users keep read access.
  - Server info (CPU, memory, disks, network, Docker) and the environment/version route need a login.
  - The login lockout and every per-IP limit read the client address safely: a forged `X-Forwarded-For` can no longer dodge the lockout or lock someone else out.
  - Fail2ban database import: SQL injection through crafted column names fixed.
  - Login lockout settings are checked on the server (3 to 10 attempts, 5 to 60 minutes).
- New guides (English and French): [log viewer](Docs/LOG_VIEWER.md), [security](Docs/SECURITY.md), [notifications](Docs/NOTIFICATIONS.md), [metrics exporters](Docs/EXPORTERS.md), [database](Docs/DATABASE.md); French versions of the MCP and Log Analytics guides.
- Log file picker (NPM): the search box also matches the domain shown next to each `proxy-host-<id>` file. Before, searching a domain found nothing, since NPM file names only carry the proxy host number (Apache file names already contain the vhost).
- Settings > Database shows the real database file (`/app/data/dashboard.db`); the Metrics tab shows the real default ports (3005 in dev, 7500 in Docker).

### For developers

- `server/services/logPathGuard.ts`: `allowedLogRoots()`, `isPathUnderRoots()` (maps `/host` back, never allows `/`), `isLogSourcePlugin()`; used by `read-direct`, `read-raw`, `error-summary/analyze-file`, `detect-format` and `LogViewerWebSocket.handleSubscribe`. `getEffectiveBasePath()` ignores a request basePath for non-admins.
- `systemServer.ts`: `collectSystemInfo()` / `collectNetworkInfo()` exported; routes behind `requireAuth`; `metricsService` and `MqttService` call them directly (a loopback HTTP call cannot prove it is internal with `network_mode: host` and a local reverse proxy).
- `metrics.ts`: `requireScrapeAuth` (404 when off, `lvr_metrics_` token compared with `timingSafeEqual`, else `requireAuth`), 60/min rate limit, token generated on save, token and InfluxDB password dropped from the action log; audit self-test forwards the admin's session.
- `clientIp.ts`: `clientIpFromChain()` walks `X-Forwarded-For` right to left through trusted proxies; used by `resolveClientIp`, the MCP HTTP auth, `getClientIp` (now a wrapper) and every per-IP rate limiter (`keyGenerator`), so nothing keys on `req.ip` any more.
- Fail2ban plugin: router-level `requireAuth` + `requireAdmin` on every non-GET route; `/db-import` filters columns with `PRAGMA table_info` and quotes identifiers.
- `express-rate-limit` (keyed on `resolveClientIp`) on `/api/system/*` server routes (240/min), `/api/updates/*` (60/min), `/api/system/environment` (30/min); the Fail2ban plugin's hand-written limiter is replaced by `express-rate-limit` (300/min).
- `useLogViewerWebSocket`: dev backend port 3005 (was 3004). Tests: `clientIp.test.ts`, `logPathGuard.test.ts`.

## [0.17.7] - 2026-12-10

### For users

- Domain icons (NPM hosts in the file list, BanviewR and fail2ban pages, IP panel) now show the real favicon of LAN-only domains (`nas.home`, `grafana.lan`, NPM hosts on private IPs). The LogviewR server fetches the icon from the site itself; DuckDuckGo and Google are no longer called, so no domain name leaves your network. A site without an icon shows the colored letter right away instead of a grey placeholder. See [Docs/FAVICONS.md](Docs/FAVICONS.md).
- MCP: new read-only tool `favicon_get` (up to 50 domains per call), so dashboards such as MyServices can reuse the same icons.
- Prometheus and InfluxDB exports: network download/upload were always missing. The exporter called a route that does not exist (`/api/system/server/network`) and read the wrong fields; it now reads `/api/system/network`.
- Documentation: README install and docker-compose sections match the real files (`network_mode: host`, port 7500, no more "standard bridge" mode); new [API index](Docs/API.md); environment variable reference rewritten (correct dev ports 5175/3005, about 20 variables added, Freebox removed); BanviewR guide updated for 0.17.3 to 0.17.6; Log Analytics doc covers the daily rollup and the real 100-file limit.
- Documentation clean-up: docs about removed features (UniFi plugin, `docker-compose.dev.yml`, MynetworK theme sync) moved to `Docs/archive/`; UniFi, Freebox and MynetworK leftovers removed from the troubleshooting, reset, Nginx WebSocket and HOST_ROOT_PATH guides (real WebSocket paths `/ws/logs` and `/ws/log-viewer`); internal release notes removed from the README.

### For developers

- `server/services/faviconService.ts`: home page `<link rel="icon">` / `apple-touch-icon`, then `/favicon.ico`, https then http; redirects kept within the same base domain (last two labels, 3 max), 3 s timeout, 200 KB icon cap, image type sniffed from content (SVG only when declared), certificates verified (a failing host is retried over http); in-memory cache 7 days hit / 1 day miss (`''`), 1000 entries and 20 MB max, in-flight dedup.
- `GET /api/favicon/:domain` (`server/routes/favicon.ts`, auth, 120/min): `{ ok, domain, dataUri | null }`. JSON + data URI because `<img>` cannot send the Bearer token. Added to the OpenAPI spec (tag Favicons).
- `DomainInitial` loads through the API with a module-level promise cache (one request per domain per page load), letter avatar while loading and on miss. CSP `img-src` drops `icons.duckduckgo.com` and `www.google.com`.
- MCP tool in `server/mcp/tools/faviconTools.ts`, documented in `Docs/MCP_SERVER.md`. Tests: `server/services/__tests__/faviconService.test.ts`.
- Internal self-calls (metrics, MQTT, metrics test, OpenAPI server URL) use `config.port` instead of `process.env.PORT || 3003` (wrong in dev: 3005, and in the image: 3000).
- `docker-compose.local.yml` healthcheck uses `${PORT:-5175}` (was hard-coded to 3000, so the local container was always unhealthy).
- OpenAPI: `/api/system/server/network` corrected to `/api/system/network`.

## [0.17.6] - 2026-12-10

### For users

- BanviewR page (`/fail2ban`): country flags are real images in every list (active bans, history, threats, top countries, top addresses, IP panel). Emoji flags showed as two letters on Windows.
- BanviewR page: each machine has its own color. In the multi-host view, jails show a colored badge with the machine name (active bans, history, threats, top jails, jails table), so bans of each server stand out.
- BanviewR settings: saving a token that is not a BanviewR API token (it must start with `bvr_`) is refused with a clear message. Before, a wrong value (a password, or the short prefix shown in BanviewR's token list) was saved and every read failed with "Authentication required".

### For developers

- `FlagImg` moved from `src/pages/fail2ban/` to `src/components/ui/FlagImg.tsx` (kept when the Fail2ban plugin is removed in v0.18.0).
- `src/pages/banviewr/common.tsx`: `CountryFlag`, `JailLabel` (splits `<host>/<jail>`), `buildHostColors()` + `HostColorsProvider` (colors by host id order, hash fallback before the host list loads); `flagEmoji()` removed.
- `POST /api/banviewr/config` answers `{ ok: false, code: 'BAD_TOKEN' }` when the token fails `isBanviewrToken()` (`bvr_` + at least 20 base64url characters). i18n: `banviewr.settings.hint.BAD_TOKEN`.

## [0.17.5] - 2026-12-09

### For users

- Dashboard **Quick plugin stats**: the BanviewR card now looks like the log plugin cards (grey frame, icon in a cyan chip, status badge, compact figure tiles, top jails as rows, **Open** link in the footer). Bans and active bans turn red or yellow only when there are some.

### For developers

- `widgets/BanviewrStatsCard.tsx` follows the `LogPluginStatsCard` layout (same loading box, header, tiles and footer); no new i18n key (reuses `pluginCard.statusOk`/`statusError` and `header.pluginTt.bvr.topJails`).

## [0.17.4] - 2026-12-08

### For users

- The BanviewR icon is back in the header when the BanviewR plugin is on (dashboard, web stats and fail2ban pages). Its tooltip shows the last 24 h (bans, unique IPs), the bans active right now and the most active jails; the red badge counts the bans of the last 24 h. Clicking it opens `/fail2ban`.
- BanviewR overview: new **Bans over time** chart (one bar per hour over 24 h, per 6 h over 7 days, per day over 30 days); hovering a bar shows its bans and top jails. The 365-day window keeps the figures without the chart.
- Dashboard **Quick plugin stats**: a BanviewR card (bans and IPs over 24 h, active bans, top jails, **Open** button) when the BanviewR plugin is on.

### For developers

- `src/components/layout/BanviewrSummary.tsx`: `useBanviewrSummary()` (reads `/all/stats?days=1&slots=false` and `/all/jails` through the proxy, at most every 30 s) and `BanviewrSummaryBody`. Used by the header and by `widgets/BanviewrStatsCard.tsx`.
- `Header.tsx`: plugin icons driven by `PLUGIN_ICON_PAGES`, `PLUGIN_ICON_ORDER` and `PLUGIN_TOOLTIP` instead of chained conditions; `banviewr` included. `App.tsx`: one `openPluginPage()` replaces three copies of the header click handler.
- `src/pages/banviewr/BanTimeline.tsx`: `timelineStep()` and `buildBars()` group BanviewR's hourly `slots` in local time; `OverviewTab` asks for `slots` up to 30 days.
- i18n: `header.pluginTt.banviewr`, `header.pluginTt.bvr.*`, `banviewr.overview.timeline*`, `banviewr.statsCard.*`.

## [0.17.3] - 2026-12-08

### For users

- BanviewR plugin options: **Test the connection** works again. The result (green or red box) and a notification now show up; before, the settings refresh closed and reopened the panel, so the answer was lost.
- The **Setup** section of the BanviewR options can be folded, and starts folded once BanviewR answers (live status or a successful test).
- After the migration, the fail2ban page keeps its address: **/fail2ban** is served by BanviewR as soon as the Fail2ban plugin is off. Old `/banviewr` links redirect there, and the footer BanviewR button opens it. While both plugins run, `/fail2ban` stays the old page and `/banviewr` the BanviewR one.
- Default page **Fail2ban** stays valid after the migration (shown as "Fail2ban (BanviewR)"); the default-tab choice only applies to the old plugin.
- The migration window now says what really stops: LogviewR's fail2ban MQTT sensors, Prometheus metrics and ban webhooks (BanviewR handles them), and the fail2ban MCP tools only see the history already imported. LogviewR's log stats (MQTT, API) do not change.
- Dashboard global search no longer searches the fail2ban history once the Fail2ban plugin is off (it is not updated any more).

### For developers

- `PluginsManagementSection`: the full-page spinner shows on first load only (`isLoading && plugins.length === 0`), so `fetchPlugins(true)` no longer unmounts an open options panel and its in-flight state.
- `App.tsx`: `effectivePage` picks `BanviewrPage` for `/fail2ban` when the `fail2ban` plugin is off; `/banviewr*` is replaced by `/fail2ban*` in that case. `BanviewrPage` builds its tab URLs from the current base path.
- `BanviewrSection`: fetches the BanviewR status on mount; the setup `Section` is `collapsible`, keyed on the setup state so `defaultCollapsed` applies when it changes.
- i18n: `banviewr.migration.changeUnchanged` rewritten (en, fr).

## [0.17.2] - 2026-12-07

### For users

- Security: `i18next` is updated to 26.7.2, which fixes GHSA-6jcc-5g8w-32mx (Dependabot alert #89, medium): `deepExtend` could recurse into inherited built-ins and corrupt shared built-in objects (denial of service). No functional change. Pull the new image and recreate the container to get the fix.

### For developers

- `i18next` 25 → 26 (major). None of its breaking changes apply here: no `initImmediate`, no legacy `interpolation.format`, no `simplifyPluralSuffix`. `react-i18next` 16.5.4 stays (peer `i18next >= 25.6.2`). Plurals (`_one`/`_other`), interpolation and language switching checked against both locales.
- `npm audit --omit=dev` and `npm run security:cve`: 0 vulnerabilities.

## [0.17.1] - 2026-12-07

> **Fail2ban plugin users:** LogviewR now offers the migration itself. Admins who still run the Fail2ban plugin get a "Migrate the Fail2ban plugin to BanviewR" window when they open LogviewR, also reachable from the **Migrate** button of the Fail2ban card in **Settings → Plugins**. Guide: [Docs/BANVIEWR.md](Docs/BANVIEWR.md) ([français](Docs/BANVIEWR.fr.md)).

### For users

- BanviewR is now a plugin, like the log sources: a **BanviewR** card in Settings → Plugins, with its on/off toggle, its connection status and its options (address, API token, connection test, setup guide). The separate Administration → BanviewR tab is gone; old links open the plugin options. Settings from 0.17.0 are kept, including the on/off state.
- The Fail2ban plugin card is marked **Deprecated** and has a **Migrate** button. The migration window explains what changes (read-only view of every machine in LogviewR, actions and configuration in BanviewR, Fail2ban plugin disabled but not removed, MCP tools and MQTT sensors unchanged), shows the steps, and switches in one click: LogviewR tests BanviewR with the saved settings, enables the BanviewR plugin and disables the Fail2ban plugin. If BanviewR does not answer, nothing changes.
- Admins who still run the Fail2ban plugin are asked once per session; "Later" postpones it for a week. The notice on the Fail2ban page opens the same window.
- After a successful connection test, the BanviewR options show **Migrate now** (or **Enable the BanviewR plugin** when the Fail2ban plugin is off).
- Switching on a plugin that is not configured yet now opens its options.

### For developers

- `server/plugins/banviewr/BanviewrPlugin.ts`, registered in `pluginManager`. On/off is the `plugin_configs` row (`banviewr`), read by `getBanviewrConfig()`; the address and token stay in `app_config` (`banviewr_config`), because `GET /api/plugins` sends plugin settings to the browser. On first start the row takes the 0.17.0 flag (or the `BANVIEWR_URL` + `BANVIEWR_TOKEN` default).
- `IPlugin.isConfigured?()`: optional; `GET /api/plugins` and `GET /api/plugins/:id` use it for `configured` (BanviewR: address and token set). `testConnection()` throws with the BanviewR error code so the toggle toast says why.
- New `POST /api/banviewr/migrate` (admin, existing BanviewR rate limit): tests the saved settings, then `updatePluginConfig('banviewr', enabled)` and `updatePluginConfig('fail2ban', disabled)`.
- Frontend: `src/components/BanviewrMigration.tsx` (rendered once in `App`), `useBanviewrMigrationStore`, `runBanviewrMigration()` and `banviewrHintKey()` in `banviewrStore.ts`, BanviewR options panel in `PluginsManagementSection`, `/settings/plugins/<id>` opens a plugin's options, `src/icons/banviewr.svg`. The `enabled` checkbox left `BanviewrSection`. i18n: `banviewr.migration.*`, `banviewr.notice.migrate`, `banviewr.settings.migrateNow|enableNow|enabledOk`; removed `admin.tabs.banviewr`, `banviewr.settings.enabled|enabledDesc`.
- Tests: plugin row as the on/off source, token never in the plugin row.

## [0.17.0] - 2026-12-07

> **To do before the next version:** the built-in Fail2ban module will be removed and replaced by [BanviewR](https://github.com/Erreur32/BanviewR). Install BanviewR, create a `read` API token, then paste it in **Administration → BanviewR**. Step-by-step guide: [Docs/BANVIEWR.md](Docs/BANVIEWR.md) ([français](Docs/BANVIEWR.fr.md)). Nothing breaks in 0.17.0: both work side by side.

### For users

- New read-only BanviewR page (footer button "BanviewR", or `/banviewr`): LogviewR can now read fail2ban from a [BanviewR](https://github.com/Erreur32/BanviewR) instance, for every host it watches. Tabs: Overview (bans, unique IPs, active bans, failing IPs over 24 h to 1 year, busiest jails, countries, operators, most banned IPs, jail table), Active bans, History, Threats, Firewall (audit and ipset/nftables sets), Blocklists and fail2ban.log. Each page links to the matching BanviewR page.
- IP panel: click any address to see its active bans, ban history and the blocklists holding it, then search the same address in your web logs (NPM, Apache, Nginx) to see which domains it targeted.
- Nothing can be changed from LogviewR through BanviewR: banning, unbanning, jail changes and the fail2ban configuration stay in BanviewR. The configuration is not shown in LogviewR at all (it can hold API keys), a link opens BanviewR's configuration page instead.
- The "banned IP" badges of the log viewer come from BanviewR once the integration is set up, and from the built-in Fail2ban plugin otherwise.
- New settings tab Administration → BanviewR: address, API token (`read` scope, no host restriction), on/off and a connection test. The token stays on the LogviewR server and is never sent to the browser. `BANVIEWR_URL` and `BANVIEWR_TOKEN` can set both from the environment.
- The built-in Fail2ban page shows a notice: the module will be removed in a later release, with buttons to the guide and to the BanviewR settings (admins). The notice goes away once BanviewR is set up. The module itself is unchanged in this version.
- Setup guide in the app (BanviewR page until it is set up, and Administration → BanviewR): four steps with the install command to copy and which address to use. The connection test now says in plain words what is wrong and what to do (unreachable address, not BanviewR, refused token, missing rights...).
- New guide `Docs/BANVIEWR.md` / `Docs/BANVIEWR.fr.md`: why, timeline, setup, which address, where each old tab went, Home Assistant / MQTT, troubleshooting, FAQ.
- Security: dependencies updated for advisories published since 0.16.4. `mysql2` 3.26.1 (critical SQL injection), `ws` 8.23.1, `react-router-dom` 7.18.7 (ReDoS), `tar-fs` 2.1.6 and `cross-spawn` 7.1.2 (through overrides), `hono` 4.13.23. `bcrypt` 6.0.0 removes `tar` (about 20 high advisories, only fixed in `tar` 8) and the `node-pre-gyp` install chain; existing password hashes keep working.

### For developers

- `server/services/banviewrClient.ts`: read-only BanviewR client. Only `GET` requests, only to a fixed allow-list of BanviewR read routes (`READ_ROUTES`), dot segments and non-IP address segments refused, query keys and values filtered, no redirects followed, 8 s timeout. Answers (errors included) are cached per route: 60 s for the live reads (`/all/bans`, `/all/jails`, firewall), 30 s for BanviewR's own SQLite reads, 15 s for fail2ban.log.
- `server/routes/banviewr.ts`, mounted at `/api/banviewr`: `GET/POST config` and `POST test` (admin), `GET status`, `GET banned-ips`, `GET ip/:ip`, `GET api/*path` (allow-listed forward). Own rate limit (240/min) placed before `requireAuth`. Errors use the `{ success: true, result: { ok: false, code, error } }` envelope, like BanviewR. Blocklist URLs are dropped before reaching the browser. `POST test` only tests the saved settings (the UI saves the form first), so no route fetches an address taken from a request (CodeQL `js/request-forgery`).
- Config stored in `app_config` (`banviewr_config`), environment variables win.
- Frontend: `src/pages/BanviewrPage.tsx` and `src/pages/banviewr/*`, `src/stores/banviewrStore.ts`, `src/components/BanviewrSection.tsx`, `src/components/BanviewrSetupGuide.tsx`, `src/pages/fail2ban/BanviewrNotice.tsx` (goes away with the module); new `banviewr` page type (shares the full-screen layout of the fail2ban page). New i18n namespace `banviewr.*` plus `admin.tabs.banviewr` and `footer.banviewrTitle`, in both locales.
- Tests: `server/services/__tests__/banviewrClient.test.ts` (allow-list, envelope handling, token on public routes, cache, redaction).
- MCP tools, REST routes and MQTT sensors are unchanged.
- `bcrypt` 5 → 6 checked against a hash made by 5.1.1 (`compareSync` true for the right password, false otherwise). `overrides`: `tar` dropped (no longer in the tree), `tar-fs: ^2.1.6` and `cross-spawn: ^7.1.2` added. Still reported by `npm audit`: `i18next` < 26.3.4 (moderate, needs a major), left for a separate change.
- SonarCloud cleanups on the new code: unhandled promises, nested ternaries, regex backtracking on trailing slashes, the IP panel now uses a `<dialog>` with a real close button as backdrop.

## [0.16.4] - 2026-11-04

### For users

- Security: `fast-uri` is updated to 3.1.9 (dependency of the MCP SDK through `ajv`), which fixes four URI parsing and normalization advisories: scheme spoofing through percent-encoded schemes (GHSA-w74x-v6f9-j3xg, CVE-2026-110306), host confusion during domain canonicalization (GHSA-wjr9-j795-jxcr), incorrect relative-reference normalization (GHSA-xhq7-xmqj-769h, CVE-2026-110095) and scheme injection in suffix references (GHSA-333x-w4r6-6crp, CVE-2026-110725). `@hono/node-server` is updated to 2.1.6 (GHSA-rmxm-3fg6-px4f, `serveStatic` path decoded twice; LogviewR does not use `serveStatic`). No functional change. Pull the new image and recreate the container to get the fixes.

### For developers

- Dependabot PR #44 (fast-uri) merged, `@hono/node-server` bumped with `npm audit fix` (lockfile only).
- Still reported by `npm audit` (moderate, install-time only): `minimatch`/`glob`/`rimraf` pulled by `bcrypt` 5 through `@mapbox/node-pre-gyp`. The fix needs `bcrypt` 6 (major), left for a separate change.

## [0.16.3] - 2026-10-23

### For users

- Security: `zod` is updated to 4.6.7, which fixes SNYK-JS-ZOD-20510278 (unbounded memory allocation when parsing a very large array). `ip-address` is updated to 10.7.4 (GHSA-rxp7-6hxx-x8q5, quadratic-time zone identifier matching). `body-parser` is updated to 2.4.0, which fixes SNYK-JS-BODYPARSER-21431495 (a compressed request body with trailing bytes could crash the server process). No functional change. Pull the new image and recreate the container to get the fixes.

### For developers

- `vite` 6.4.3 → 6.4.5 (dev server only, not shipped in the image): fixes the Dependabot alerts on custom middleware cross-origin script execution, `server.fs.allow` bypass and the bundled `launch-editor` issues.
- `overrides.ip-address` raised to `>=10.7.4`.
- `.snyk`: the temporary zod ignore is removed, a fixed version now exists.

## [0.16.2] - 2026-10-22

### For users

- Security: the Docker image is rebuilt on Node.js 22.23.4, which fixes CVE-2026-111497 (out-of-bounds write in the Brotli decoder, reachable through `fetch()` and the Express 5 JSON body parser). No functional change. Pull the new image and recreate the container to get the fix.

### For developers

- No code change. `Dockerfile` still uses `node:22-alpine` (builder and runtime), which now resolves to 22.23.4; this release only triggers a fresh image build. `.nvmrc` (`22`) and CI `node-version-file` do not pin a vulnerable patch version, and `package.json` has no `engines` field.

## [0.16.1] - 2026-10-22

### For users

- Settings → Plugins: every change in the plugin editor is now saved automatically, including the base path, the access/error log patterns and the excluded IPs (they used to wait for the "Sauvegarder" button). A status line shows when changes are being saved, saved, or not saved. Regexes still have their own "Sauvegarder" button.
- The "Sauvegarder" button only appears while a change is waiting to be saved or after a failed save. A pending change is also saved when the panel is closed.

### For developers

- `PluginOptionsPanel.tsx`: the five copied debounce/save blocks are replaced by `scheduleSave()` + `saveNow()` + `buildSettings()`. The latest form, log files and exclude filters are read from refs, so a debounced save never sends stale state. Excluded IPs are always sent as an array (the old toggle auto-save sent the raw string). `enabled` is no longer sent with settings saves, the server keeps the current value.
- The form is initialized once per plugin, so the store refresh after an auto-save no longer overwrites what is being typed.
- New i18n keys `pluginConfig.autoSaving`, `autoSaved`, `autoSaveError`, `autoSaveHint`.

## [0.16.0] - 2026-10-18

### For users

- New read-only MCP tool `log_list_files`: lists log files with their size, largest first. Optional filters: one plugin, minimum size, result limit (default 20, max 100).

### For developers

- `server/services/logFileListService.ts`: scan + compressed-file filter extracted from `GET /api/log-viewer/plugins/:pluginId/files`, now shared with the route (same sizes, no content read).
- `server/mcp/tools/logFileTools.ts`: `log_list_files`, behind `withMcpGuard` like the other read tools. Tests in `server/mcp/__tests__/logFileTools.test.ts` (sort, limit, minSizeBytes, unknown plugin, merge). `Docs/MCP_SERVER.md` updated.

## [0.15.5] - 2026-10-13

### For users

- Settings → MCP → Jetons d'accès: a revoked token now shows a "Supprimer" button that removes it for good. Active tokens still have to be revoked first.
- The secret of a newly created MCP token is masked by default, an eye button shows or hides it. "Copier" works in both states. Existing tokens cannot be shown again (only a hash is stored).
- Settings → MCP: the "Menaces actives" sub-tab is removed. Agents still get the same detection through the `f2b_get_active_threats` tool and the `logviewr://mcp/threats/{windowHours}` resource.

### For developers

- `McpApiTokenRepository.deleteRevoked(id)` + `DELETE /api/mcp/tokens/:id/permanent`: deletes only rows with `revoked_at` set, answers `{ ok: false, error }` otherwise.
- Removed `GET /api/mcp/threats` (only used by the removed sub-tab) and the `mcp.threats` / `mcp.subTabs.threats` i18n keys.
- `McpSection.tsx`: revoke and delete share one `removeToken(id, permanent)` handler.
- Test: `deleteRevoked` refuses an active token and removes a revoked one. `Docs/MCP_SERVER.md` updated.

## [0.15.4] - 2026-10-13

### For users

- The MCP server now reports the real LogviewR version to MCP clients (it always announced `1.0.0`). Dashboards that read it, such as MyServices, show the correct version.

### For developers

- `server/mcp/buildServer.ts`: `serverInfo.version` is read once from `package.json` at module load (fallback `0.0.0`, silent so the stdio transport never writes to stdout), instead of the hardcoded `'1.0.0'`. Checked with an in-memory MCP client: `{"name":"logviewr","version":"0.15.3"}` before the bump.

## [0.15.3] - 2026-10-12

### For users

- Security update of the Docker image and dependencies: `zlib` (out-of-bounds write, Alpine runtime packages) and the MCP SDK (credential leak in the client OAuth flow, not used by LogviewR). No behavior change.

### For developers

- `Dockerfile` runtime stage: `apk upgrade --no-cache zlib` in the same layer as the package install, brings `zlib` 1.3.2-r1 (SNYK-ALPINE324-ZLIB-20541555) until the `node:22-alpine` base image ships it.
- `@modelcontextprotocol/sdk` 1.30.0 → 1.32.1 (CVE-2026-104850, SNYK-JS-MODELCONTEXTPROTOCOLSDK-20579853, client OAuth `fetchToken` issuer check). LogviewR only uses the server side, MCP stdio smoke test OK (initialize + 13 tools).
- Security: `shell-quote` 1.10.0 → 1.12.0 (GHSA-pqg4-j6r4-53mv, critical, command injection in `quote()`), dev-only via `concurrently` (bumped to 9.2.5). The `overrides` entry is raised from `>=1.9.0` to `>=1.11.0` so the vulnerable range can't come back.
- `.snyk`: removed the temporary ignores for the zlib and MCP SDK advisories added in v0.15.2. Only the zod ignore remains (no fixed version yet, expires 2026-11-05).
- Known, not fixed here: the `braces`/`micromatch`/`chokidar`/`fast-glob` advisories from `tailwindcss` 3 (build-time only, Tailwind v4 migration).

## [0.15.2] - 2026-10-12

### For users

- Settings → MCP → Jetons d'accès: when token creation fails, the actual reason is now shown (in the toast and in red under the form) instead of a generic "Erreur lors de la création du jeton".
- New "Illimité" checkbox when creating an MCP access token: the token never expires and only a manual revocation disables it. Off by default, with a warning when checked. Unlimited tokens show "Expire le : jamais" in the list.

### For developers

- `POST /api/mcp/tokens`: validation errors now answer `200` + `{ success: true, result: { ok: false, error } }` (they used to be `400`, whose `result.error` the API client drops), and a database failure during creation is caught, logged and returned the same way. Success now returns `result.ok: true`.
- `McpApiTokenRepository.create()`: new `neverExpires` option, stored as `expires_at = 0` (column stays `NOT NULL`, no migration). `verifyToken()` already treated `0` as no expiry. `McpApiTokenRecord.expiresAt` is now `number | null`.
- Test: unlimited token stored with `expires_at = 0` and still verifies.
- `Docs/MCP_SERVER.md`: token creation step mentions the unlimited option.

## [0.15.1] - 2026-10-06

### For developers

- Security: `source-map-js` 1.2.1 → 1.2.2 (CVE-2026-93749, denial of service from malicious indexed source maps), lockfile only, transitive dependency of `postcss`. Replaces Dependabot PR #30, which also jumped `tailwindcss` from v3 to v4 and broke the Docker build.
- `.github/dependabot.yml`: Dependabot security PRs no longer propose a `tailwindcss` major version (v4 is a migration, not a bump). Routine version-update PRs stay disabled (`open-pull-requests-limit: 0`).
- Security: `postcss-selector-parser` 6.1.4 → 7.1.6 (CVE-2026-104844, quadratic parsing of flat selectors), via the `overrides` entry in `package.json`. Tailwind 3 works with v7: the generated CSS is byte-identical.
- Known, not fixed here: `braces`, `micromatch`, `chokidar`, `fast-glob` and `postcss-nested` advisories, all pulled in by `tailwindcss` 3. Build-time only (devDependencies, removed from the Docker image by `npm prune --production`), and the only way to clear them is the Tailwind v4 migration. `braces` has no fixed version at all.

## [0.15.0] - 2026-10-06

### For users

- MCP security hardening against indirect prompt injection (a malicious User-Agent, URL or whois record read by an AI agent, asking it to unban an IP or stop a jail).
- **Behavior change:** MCP write actions (ban/unban, start/stop jail) are now **off by default**. Turn them on in Settings → MCP → "Actions d'écriture". Over stdio, the client config must also set `LOGVIEWR_MCP_SCOPE=read_write` (stdio sessions are now read-only by default).
- New **Approbations** tab in Settings → MCP: by default, unban and jail-stop requests from an agent are queued and only run once an admin approves them there (badge with the number of pending requests, 30-minute expiry). The approval mode can be set to "weakening actions" (default), "all writes" or "none".
- Guardrails on agent actions: an agent can no longer ban a private/LAN/loopback IP or an IP from your trusted list, nor unban an IP that is part of an active attack in the last 24h. Bans still run without approval in the default mode: if you reach your server from outside, add your public IP to the trusted list (Settings → Analysis) or choose the "all writes" approval mode (see the README and `Docs/MCP_SERVER.md`).
- **Behavior change:** the remote `/mcp` endpoint with an empty IP allowlist now only accepts local and private networks (it used to accept any IP). Add explicit IPs for a remote client.
- `/mcp` now rejects requests sent by a web browser unless their origin is explicitly allowed (DNS rebinding protection). Regular MCP clients are not affected.

### For developers

- `server/mcp/writeActions.ts`: write-tool param guardrails (`net.isIP`, jail name regex, never-ban ranges, trusted allowlist, active-threat check before unban) and a single executor registry shared by the MCP tools and the approval route.
- `mcp_pending_actions` table + `McpPendingActionRepository` (lazy expiry, atomic `pending → executing` claim against double execution, duplicate-request dedupe, max 20 open). `server/mcp/pendingApproval.ts` executes approved actions in the Express process with the stored params, re-checking guardrails first. New admin routes `GET/POST /api/mcp/write-config`, `GET /api/mcp/pending`, `POST /api/mcp/pending/:id/approve|reject`. New read tool `mcp_pending_status`, there is deliberately no MCP tool able to approve.
- `auditGate.ts`: new layers (`mcp_write_enabled`, guardrails, approval queue) and audit results `rejected_write_disabled`, `rejected_guardrail`, `rejected_pending_limit`, `rejected_by_admin`, `pending_approval`. `requestContext.ts`: stdio scope from `LOGVIEWR_MCP_SCOPE`, `read` by default.
- `buildServer.ts`: one McpServer factory for stdio and HTTP, with server `instructions` warning that log content is untrusted. `log_search`, `f2b_lookup_ip` and `f2b_get_active_threats` prefix their JSON with an untrusted-data notice. IP params validated as IP literals in the tool schemas.
- `httpAuth.ts`: any `Origin` header must be listed in `MCP_HTTP_ALLOWED_ORIGINS` (an Origin/Host comparison would not stop rebinding) and default private-range allowlist (`MCP_DEFAULT_PRIVATE_RANGES`) when none is configured.
- `ipLookupService.ts`: `runWhois`/`fetchGeo` refuse non-IP input (blocks `whois` option injection and request-path injection), path segment URL-encoded.
- `log_search.pluginIds` bounded (max 20 entries of 64 chars), mitigation for SNYK-JS-ZOD-20510278 (zod array validation without limit, all versions affected, no fix released yet).
- `/api/mcp/*` admin rate limiter now keyed on `resolveClientIp()` instead of the spoofable default `req.ip`.
- Tests: `auditGate.test.ts` rewritten (scope default, write kill switch, guardrails, approval queue, expiry, reject-once, claim-once), `httpAuth.test.ts` +4 (private-range default, foreign Origin, rebinding with matching Host, allowed Origin).
- `Docs/MCP_SERVER.md`: new "Prompt injection and write actions" section, gate order, Approvals tab, troubleshooting.

## [0.14.10] - 2026-10-02

### For users

- Security update of several third-party dependencies: `ip-address` (IPv6 NAT64 range not recognized, could allow SSRF/trust-boundary bypass, GHSA-2vr4-cq9g-pvrc), `brace-expansion` (CPU/stack denial of service), `fast-uri` (inconsistent host normalization) and `hono` (XSS in JSX boundary components). No behavior change.

### For developers

- `package.json` override for `ip-address` raised from `>=10.3.1` to `>=10.5.1`, so a vulnerable version can't come back through a transitive dependency. Lockfile now resolves `ip-address` 10.7.2, `brace-expansion` 1.1.21, `fast-uri` 3.1.8, `hono` 4.13.12 (`npm audit`: 0 vulnerabilities).
- CI: the `sonarcloud`, `snyk-deps`, `snyk-docker` and `security` (Claude security review) jobs are now skipped on Dependabot PRs (`if: github.actor != 'dependabot[bot]'`). Dependabot PRs get no Actions secrets, so these jobs always failed with an empty token instead of reporting anything useful. CI tests, Docker build and CodeQL still run on them.

## [0.14.9] - 2026-09-22

### For users

- The fail2ban "Événements" (events) table was missing the gear icon to open a jail's configuration — present on the jails table view but forgotten here. Added as a new column on the far right, same as the jails table.

### For developers

- Extracted the gear-icon button (`JailConfigModal` trigger) into a shared `JailConfigGearButton` component (`helpers.tsx`), reused by `JailsTableView` and the new `TabJailsEvents` column instead of duplicating the button markup.

## [0.14.8] - 2026-09-22

### For users

- Fixed dates on the fail2ban backup panels, jails log file list and ban timestamps, which could show a comma and US-style ordering (e.g. `09/22, 06:49`) depending on the server's locale support.

### For developers

- Same root cause across 3 spots, all switched from `Date.prototype.toLocaleString` (unreliable across Node/Docker runtimes) to manual `DD/MM HH:MM` string building: `TabBackup.tsx` (`SnapshotTable.fmtDate`), `helpers.tsx` (`fmtTs`, shared by several fail2ban tabs), `TabJails.tsx` (new local `fmtFileDate`, log file mtimes).

## [0.14.7] - 2026-09-22

### For users

- Security fix: the fail2ban map's IP popup could render unescaped geo-IP data (city, region, country, organization, jail names) as raw HTML instead of plain text. It's now built safely and can no longer inject markup.
- Several fail2ban screens (iptables rollback, backup panels, filter/jail editors) now show an error message instead of silently doing nothing when an action fails.
- Fixed a French label that was displayed as literal `{t(...)}` text instead of being translated on the fail2ban map.

### For developers

- Code-quality pass across `src/pages/fail2ban/`: removed dead code, deduplicated several near-identical components (backup panels, DB vacuum alerts, iptables/nftables color helpers), fixed unsafe non-null assertions and a couple of `any` casts, extracted ~72 nested ternaries into named helpers, translated a few hardcoded French strings, and bounded the previously-unbounded module-level UI caches (`cacheUtils.ts`, max 200 entries with FIFO eviction). Bulk ban/ipset operations (`TabBanManager.tsx`) now run with bounded concurrency (5 at a time) instead of one request at a time.
- Adopted a mandatory pull-request workflow going forward — no more direct pushes to `main`.

## [0.14.6] - 2026-09-22

### For users

- Fail2ban "Historique des bans" chart (jails tab + stats tab): removed the buggy curve display, now bars-only. The line/bar toggle button is gone since there's only one mode left.

### For developers

- `BanHistoryChart.tsx`: removed the `LineChart` sub-component, the `mode` state, and the associated `chartLine`/`chartLineDesc`/`chartBar`/`chartBarDesc` i18n keys (fr/en) — `BarChart` is now rendered unconditionally.

## [0.14.5] - 2026-09-16

### For users

- `/log-analytics` reorganized into 3 tabs: "Vue d'ensemble" (was "Graphiques"), "Top / Classements" (unchanged), "HTTP / Sécurité" (was "HTTP").
- The KPI stats bar now only appears on "Vue d'ensemble" instead of on every tab.
- "Distribution temporelle", "Visiteurs uniques" and "Requêtes dans le temps" — 3 widgets that plotted the same data — are now one widget with a bar/curve toggle and an optional "afficher visiteurs" line.
- "Tendance des codes HTTP" and "Codes HTTP" — 2 views of the same status breakdown — are now one widget with an instant-snapshot/trend toggle.
- Dropped the small "Top URLs"/"Top Référents" panels on "Top / Classements" (they duplicated the more detailed "Fichiers demandés"/"URLs référentes" tables just below). Top 404 moved from "HTTP / Sécurité" to "Top / Classements".
- Day of Week / Calendar Heatmap / Hour×Day Heatmap now sync their window with the period selector when it's 7 jours/30 jours, instead of always showing a fixed 12 months; the group label now says whether the window is aligned with your selection or a fallback (period too short).

### For developers

- `LogAnalyticsPage.tsx` (1927 lines, cognitive complexity ~37 — the last Critical SonarCloud issue on this file) split into `src/pages/log-analytics/{OverviewTab,TopsTab,HttpSecurityTab}.tsx`, with shared presentational components and pure helpers extracted to `shared.tsx`/`utils.ts`. Parent keeps all fetch/state logic unchanged; each tab receives data via props only.
- Removed the now-dead `top.urls`/`top.referrer` computation from the full-scan service (`server/services/logAnalyticsService.ts`) — was only feeding the now-removed duplicate panels; the DB-first rollup's own `urls`/`referrer` fields are untouched.
- `GET /analytics/calendar`: `windowDays` floor lowered from 30 to 7; cache key now includes the window (was keyed on plugin only).

## [0.14.4] - 2026-09-16

### For users

- `/log-analytics`: the "Graphes" tab now also loads instantly from the daily rollup; the full raw-log scan only kicks in when you actually open the "HTTP" or "Top" tab (or click "Refresh"), instead of running on every page load regardless of which tab you look at.
- New compact progress bar (below the header) while "Refresh" or "Live" is working, so there's visual feedback beyond the button's own spinner.
- The "Refresh" button now pulses when the full data for the current view hasn't loaded yet, and both "Refresh" and "Live" have clearer tooltips explaining the difference (full raw-log scan vs. a fast today-only database read).
- Redesigned the "Top / Classements" and "HTTP" tabs: numbered rank badges (gold/silver/bronze for the top 3), gradient bars, monospace text for URLs/IPs/UAs, zebra-striped tables, and an HTTP-method color badge on the requested-files table.
- Fixed horizontal scrolling and misaligned progress bars on the Referring Sites / Virtual Hosts / Referrer URLs / HTTP Codes / HTTP codes by domain / Top 404 tables.
- Added a clickable legend on the "Status Trends" chart (HTTP tab) to filter 2xx/3xx/4xx/5xx in/out of the graph.
- Loading indicators (spinners, skeletons) added throughout the Graphs/HTTP/Top tabs so sections that are still loading no longer show a confusing "no data" flash.
- `/log/*` pages: file size now also shown next to the "lines per page / total lines" line in the pagination bar, not just the header stats bar.

### For developers

- New `server/services/logAnalyticsHybridService.ts` wired into `LogAnalyticsPage.tsx` via `fetchQuickAnalytics()`; `fullDataArrivedRef` guards against the fast preview overwriting a full-scan result that already landed.
- Lazy per-tab full-scan loading: `hasRequestedFullDataRef`/`isInitialMountRef` defer `fetchAnalytics()` until a tab that needs it (not covered by the rollup) is actually opened, instead of firing eagerly on mount for every tab.
- Security review on the new `/analytics/rollup` route: date range capped at 400 days (`enumerateDays`/`groupConsecutiveDays` had no bound of their own), `topLimit` now falls back to its default instead of propagating `NaN`/negative values.
- `server/routes/log-viewer.ts` (all 41 routes) now has `express-rate-limit` (150 req/min) — it was the only route file with authenticated endpoints missing it. Limit set higher than the project's usual 30 req/min because two 800ms progress-polling loops (analytics + error-summary) already use ~75 req/min each on their own.
- New shared `RankBadge` component (`src/components/widgets/RankBadge.tsx`) used across `TopPanel`, `DualBarChart`, the HTTP distribution chart, and the requested-files/top-bots lists.

## [0.14.3] - 2026-09-16

### For users

- Removed the Rybbit analytics tracking script entirely — its endpoints had gone silently dead (404), so it was just dead weight; nothing is loaded or tracked anymore.
- Fail2ban: the remaining hardcoded French tooltips (sync status, Netfilter firewall checks, NPM log files list, and the "Bans" mini-card) are now fully translated when English is selected.
- Settings → Analysis: new "Excluded IPs" field lets you exclude specific IPs (internal scanners, WAF, healthchecks) from all suspicious-activity checks (403/401, injection, brute-force), avoiding recurring false positives.
- `/log-analytics` now shows an instant preview (KPIs, charts, top lists) from the daily rollup while the full scan is still loading, and a new "Live" button refreshes just today's data on demand instead of forcing a full raw-log scan.

### For developers

- Removed `VITE_ANALYTICS_*` build-arg plumbing from `Dockerfile`, `.github/workflows/docker-publish.yml`, `docker-compose.local.yml`, and the injection block in `src/main.tsx`.
- `server/config/errorAnalysisConfig.ts`: new `suspiciousIpAllowlist: string[]` field (sanitized, deduped, capped at 200 entries). `server/services/suspiciousActivityDetector.ts` now skips any log line whose IP is allowlisted before applying the 403/401, injection, or brute-force checks.
- Fixed a test-isolation bug in `server/services/__tests__/logParserService.test.ts`: ESM import hoisting froze `connection.ts`'s DB path to the real dev database before the test's `DATABASE_PATH=':memory:'` override could run, so `npm run test:run` was silently wiping the real `plugin_configs` table. Switched to the dynamic-`import()` pattern already used in `server/mcp/__tests__/*.test.ts`.
- New `log_daily_stats` table + `server/services/logAnalyticsRollupService.ts`: persists a daily summary (count, unique IPs, bytes, status-code groups) per log-source plugin every 30 min, so long-term stats stop depending on raw log files still being present on disk. No retroactive backfill — accumulates going forward only. Not yet wired into `/log-analytics`; groundwork for the upcoming `LogAnalyticsPage` refactor.
- Extracted `resolveLogSourcePluginIds()` in `logAnalyticsService.ts`, deduplicating plugin-filter logic previously copy-pasted in `getAllAnalytics`/`getCalendarAnalytics`.
- Fixed a latent bug in `authService.ts`: the token-blacklist cleanup `setInterval` (every 10 min) was missing `.unref()`, so any process importing it transitively (e.g. a test reaching into the plugin manager) would hang indefinitely instead of exiting once its work was done.
- `log_daily_stats` now also stores top-20 URLs/IPs/referers/user-agents as JSON per day, and the rollup cycle dropped from 30 to 15 min for fresher "today" data.
- New `server/services/logAnalyticsHybridService.ts` (`getHybridAnalytics()`): DB-first read path for `/log-analytics`, serving from `log_daily_stats` for covered dates and automatically falling back to a raw-log scan (grouped into contiguous ranges) for dates the rollup doesn't cover yet; a `live` option re-scans today instead of trusting its up-to-15-min-stale rollup row. New route `GET /api/log-viewer/analytics/rollup`.
- `LogAnalyticsPage.tsx`: wired onto the new hybrid read path via `fetchQuickAnalytics()`, with a `fullDataArrivedRef` guard preventing the fast preview from overwriting data once the full raw-scan fetch resolves.

## [0.14.2] - 2026-09-15

### For developers

- `src/components/widgets/HeatmapChart.tsx` / `HourDayHeatmap.tsx`: extracted the duplicated container-width `ResizeObserver` logic and cell-size clamp formula (introduced in v0.14.1 to match the two charts' heights) into shared `useContainerWidth` (`src/hooks/`) and `fitHeatmapCellSize` (`src/components/widgets/heatmapCellSize.ts`) — fixes the SonarCloud quality gate failure (new code duplication 10.5%, threshold 3%). Also extracted the two charts' near-identical legend and follow-mouse tooltip markup into `HeatmapLegend`/`HeatmapTooltip` (`src/components/widgets/HeatmapShared.tsx`).

## [0.14.1] - 2026-09-15

### For users

- Fail2ban → Cohérence: all audit issue and fix-command messages are now fully translated (previously hardcoded in French regardless of the selected UI language).
- Log Analytics: the "12 mois / 24H" and "12 mois / SEMAINE" window filters on the Day-of-week and Hour×Day heatmap charts now behave as a proper exclusive toggle — clicking one greys out the other, instead of both appearing selected at once.
- Log Analytics: the calendar heatmap and Hour×Day heatmap charts are now rendered at a consistent height for a cleaner side-by-side layout.

### For developers

- `server/plugins/fail2ban/FirewallAuditService.ts`: `FirewallIssue.message`/`.fix` replaced with `messageKey`/`messageParams` and `fixKey`/`fixParams`; `src/pages/fail2ban/TabCoherence.tsx` renders them via `t(...)`. New keys under `fail2ban.coherence.issues.*` / `fail2ban.coherence.fixes.*` in `en.json`/`fr.json` (with `_one`/`_other` plural forms for entry counts).
- `src/pages/LogAnalyticsPage.tsx`: replaced the `FixedWindowBadge` + `LiveToggle` pair with a new `WindowSwitch` component (two mutually-exclusive buttons) for the day-of-week and hour×day heatmap sections.
- `src/components/widgets/HourDayHeatmap.tsx`: row height is now computed from container width using the same ~52-column reference divisor as `HeatmapChart`'s cell-size formula (previously `aspect-ratio: 1` over 24 columns, which produced much taller cells).

## [0.14.0] - 2026-09-15

### For users

- Fail2ban: the sync/geo progress banner at the top of the page could get stuck on screen forever after a sync completed, instead of disappearing a few seconds later.
- Fail2ban: the same banner now has an opaque background instead of a translucent one, so page content behind it no longer shows through.
- Fail2ban → Cohérence: the info message shown for jails using an nftables ban action ("vérification automatique limitée") is now clearer and includes a copyable command to verify the ban manually.

### For developers

- `src/pages/fail2ban/SyncProgressBanner.tsx`: `poll()` read the `visible` state from a stale closure captured once at mount, so the hide branch (`else if (visible)`) never ran once the banner had been shown. Tracked visibility via a ref (`visibleRef`) instead. Also replaced the low-alpha `rgba(...)` backgrounds with a solid `#161b22` across all phases.
- `server/plugins/fail2ban/FirewallAuditService.ts`: the `nftables` mechanism info issue now names the expected table/set (`f2b-table` / `addr-set-<jail>`) and sets a `fix` field (`nft list table inet f2b-table` + `fail2ban-client status <jail>`) so it renders with the same copy-to-clipboard UI as other issues.

## [0.13.0] - 2026-09-15

### For users

- Fail2ban: new "Cohérence" tab audits consistency between fail2ban, iptables and ipset (detects jails with active bans missing their firewall rule, orphaned firewall rules, and ipset mismatches). Diagnostics only — no command is executed automatically, fix suggestions are shown as copyable commands.
- Fail2ban: the stat chips (failed attempts, bans/day, top jail, active jails, banned/DB totals) now only appear on the Stats tab instead of on every tab's header.

### For developers

- `server/plugins/fail2ban/FirewallAuditService.ts`: new read-only audit service comparing jail.conf/jail.local/jail.d state against live `iptables`/`ipset` output, with unit tests (`__tests__/FirewallAuditService.test.ts`).
- `server/plugins/fail2ban/jailConfigParser.ts`: new parser for fail2ban jail config files (`%(key)s` interpolation) and action.d templates (`<tag>` substitution).
- `src/pages/fail2ban/TabCoherence.tsx`: new tab UI for the audit, following the existing dark-theme card/tooltip conventions.
- `src/pages/fail2ban/TabStats.tsx`: added `HeaderStatsChips`, reusing the shared `Badge` component instead of the page-local `Chip`.
- `src/pages/Fail2banPage.tsx`: removed the now-unused `Chip`/`CHIP_COLORS` header chip block.

## [0.12.5] - 2026-09-14

### For users

- Security: fixed CI Snyk security scans failing due to an expired token, then addressed the vulnerabilities they surfaced (dependency and Docker image hardening). No user-visible behavior change.

### For developers

- `package-lock.json`: bumped `fast-uri` (transitive dep via `@modelcontextprotocol/sdk` → `ajv`) from 3.1.6 to 3.1.7, fixing two high-severity CVEs (authority injection via `recomposeAuthority`, host confusion in `parse()`).
- `Dockerfile`: removed `npm`/`npx`/`corepack` from the final runtime image. They were never invoked at runtime (`CMD` runs `tsx` directly) but shipped their own vulnerable bundled dependencies (`tar`, `sigstore`, `@sigstore/verify`, `brace-expansion`), flagged by Snyk Container scans.
- CI: `SNYK_TOKEN` GitHub Actions secret regenerated (previous token expired, causing all three `snyk-*` jobs to fail with `SNYK-0005 Authentication error`).

## [0.12.4] - 2026-09-14

### For users

- Fail2ban → Carte (Map): fixed the map rendering entirely black after the v0.12.3 update. The Content-Security-Policy `img-src` directive still only allowed the old CARTO tile domain and blocked the new Esri tile domain, silently dropping every tile image.

### For developers

- `server/index.ts`: updated the CSP `img-src` directive, replacing `https://*.basemaps.cartocdn.com` with `https://services.arcgisonline.com` to match the tile provider switched in v0.12.3.

## [0.12.3] - 2026-09-14

### For users

- Fail2ban → Carte (Map): fixed the basemap tiles displaying an "API key required" watermark. CARTO deprecated free/anonymous access to its `dark_all` basemap tiles; switched to Esri's free `World_Dark_Gray_Base` tile service (no API key required). This is a separate, second fix on top of v0.12.2's geolocation-provider migration.

### For developers

- `src/pages/fail2ban/TabMap.tsx`: replaced the Leaflet `L.tileLayer` CARTO URL (`basemaps.cartocdn.com/dark_all`) with Esri ArcGIS REST (`services.arcgisonline.com/.../World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, note y-before-x tile order) and updated attribution.

## [0.12.2] - 2026-09-14

### For users

- Fail2ban → Carte (Map): fixed the map not displaying — the geolocation provider (`ipwho.is`) was returning `429 Rate limit exceeded` for this server's IP. Switched to `freeipapi.com`.

### For developers

- `server/services/ipLookupService.ts`, `server/services/fail2banSyncService.ts`, `server/plugins/fail2ban/Fail2banPlugin.ts`: migrated all geo lookups (`/map/resolve/:ip`, `/map/server-geo`, `/geo/:ip`, background sync resolver) from `ipwho.is` to `https://free.freeipapi.com/api/json/{ip}` (HTTPS, no key).
- `fail2banSyncService.ts`: bumped `GEO_REQ_DELAY` from 200ms to 1100ms — `freeipapi.com`'s free tier caps at 60 req/min, unlike `ipwho.is`'s more permissive limit.
- Response field mapping updated for the new provider's shape (`countryName`/`countryCode`/`cityName`/`regionName`/`asnOrganization` instead of `country`/`country_code`/`city`/`region`/`connection.org`).
- i18n: updated `ipwho.is` references in `fr.json`/`en.json` tooltips and footer strings to `freeipapi.com`.

## [0.12.1] - 2026-09-04

### For users

- No user-visible change.

### For developers

- Security: bumped `mysql2` to `^3.24.3` (fixes GHSA-3f6p-5ww8-9rcr auth-downgrade plaintext-credential leak and GHSA-rgwj-5xj2-c3m3 decompression-bomb DoS).
- Security: forced `browserslist` >=4.28.7 (GHSA-73wf-gq98-2v4g), `qs` >=6.16.0 (GHSA-4mjr-xmp4-gh2g, GHSA-x5fp-wj9c-mxmx) and `postcss-selector-parser` >=6.1.4 <7 (GHSA-w9m9-85wc-3x92) via `package.json` `overrides`, closing all 6 open Dependabot alerts without a major-version jump.
- CI: removed the OpenSSF `Scorecard analysis` workflow — it was permanently failing because its Docker image pull from `gcr.io` now requires GCP billing on OpenSSF's project, unrelated to this repo. Also dropped the corresponding badge from `README.md`/`README.fr.md`.

## [0.12.0] - 2026-09-04

### For users

- Dashboard → Fichiers d'erreurs: the "Détection d'entrées suspectes" toggles in Settings ("Marquer 403/401", "Marquer tentatives d'injection", "Marquer schémas brute-force") are now fully functional — they were previously disabled placeholders with no backend logic. Suspicious findings (403/401 responses, XSS/SQLi/path-traversal/etc. payloads in URLs, repeated 401/403 from a single IP) now appear as a "Suspect" badge and a detail breakdown on Apache/Nginx/NPM access log entries.
- New numeric setting for the bruteforce threshold (default 5, 3-50 range), only editable when the bruteforce toggle is on.

### For developers

- `server/utils/attackPatterns.ts`: new canonical, categorized injection-pattern module (path traversal, XSS, SQLi, code/command injection, sensitive-file, admin-probe), promoted from the previously dead-code prototype in `AnalysisService.ts` (left untouched, out of scope).
- `server/services/suspiciousActivityDetector.ts`: new `analyzeSuspiciousActivity()`, a single pass over already-loaded access log lines (via `plugin.parseLogLine()`), gated per-category by the 3 config toggles, with an in-memory per-IP counter for bruteforce detection. Runs independently of the error/warn line classification, since a malicious payload can ride on a 200 response.
- `server/config/errorAnalysisConfig.ts`: 4 new clamped config fields (`suspiciousDetect403`, `suspiciousDetectInjection`, `suspiciousDetectBruteforce`, `suspiciousBruteforceThreshold`), all subordinate to the existing `securityCheckEnabled` master toggle.
- `server/services/errorSummaryService.ts`: wired into `processOneFile()`/`analyzeSingleFile()`; also gained per-file unique-error aggregation/dedup (`normalizeErrorMessage()` in new `server/utils/errorMessageNormalizer.ts`) and restricted HTTP-status-code parsing to access-log plugins (`apache`/`nginx`/`npm`) to stop host-system logs from misreading arbitrary 3-digit numbers as status codes.
- `src/components/widgets/ErrorFilesCard.tsx`: "Suspect" badge + per-category finding list (samples truncated to 200 chars).
- `src/pages/SettingsPage.tsx`: the 3 toggles + threshold field now read/write real state instead of being hardcoded off.
- New tests: `server/services/__tests__/suspiciousActivityDetector.test.ts`, `server/utils/__tests__/`.
- `server/routes/log-viewer.ts`: added a missing `validatePathSafe()` call on `POST /error-summary/analyze-file`.
- i18n: new/updated keys in `analysis.*` and `dashboard.suspiciousCategory.*` (both `fr.json` and `en.json`, parity verified).

## [0.11.0] - 2026-08-31

### For users

- MCP server: added a remote HTTP transport, so agents running outside the container (e.g. opencode) can connect to the MCP server over the network, not just via local stdio. Off by default.
- Settings → MCP: new "Accès distant HTTP" toggle and IP allowlist field (Vue d'ensemble tab), and a new "Jetons d'accès" tab to create, list, and revoke the bearer tokens (`read` or `read_write` scope) required to authenticate remote agents.

### For developers

- `server/mcp/httpTransport.ts`: new `/mcp` route mounted in the main Express app, using the MCP SDK's `StreamableHTTPServerTransport` in stateless mode (fresh `McpServer` per request, no session to hijack or replay).
- `server/mcp/httpAuth.ts`: new `requireMcpToken` middleware, in order: `mcp_enabled` + `mcp_http_enabled` gate (503/`-32001`), IP allowlist (403/`-32002`), bearer token validity (401/`-32003`). Dedicated rate limit (60 req/min/IP).
- `server/mcp/ipAllowlist.ts`: dependency-free IPv4/IPv6 CIDR matcher for the allowlist.
- `server/database/models/McpApiToken.ts`: new `mcp_api_tokens` table/repository, `lvr_mcp_...` tokens shown once at creation, stored as SHA-256 hash, verified with `crypto.timingSafeEqual`, default 90-day expiry (max 365).
- `server/mcp/requestContext.ts`: `AsyncLocalStorage`-based per-request actor/scope, so `auditGate.ts` records `http:<token name>` as the actor for HTTP calls (vs the existing `LOGVIEWR_MCP_ACTOR` env var for stdio), and rejects write tools called with a `read`-scoped token before they run (`rejected_insufficient_scope`).
- Security hardening: `/mcp`'s IP allowlist and rate limiter resolve the caller's IP via `resolveClientIp()` instead of Express's `req.ip`, which would otherwise trust a client-supplied `X-Forwarded-For` header (the app sets `trust proxy: true` globally for unrelated reasons) and let a remote attacker spoof their way past the allowlist. `X-Forwarded-For` is now only honored when the direct TCP peer is itself a trusted reverse proxy (loopback by default, extendable via `MCP_TRUSTED_PROXY_IPS`); a caller not behind a trusted proxy has its own real socket address checked instead.
- `docker-compose.yml`: documented `MCP_HTTP_ALLOWED_IPS` and `MCP_TRUSTED_PROXY_IPS` env vars.
- `Docs/MCP_SERVER.md`: new sections covering the HTTP transport architecture, connecting from Claude Code/Desktop and opencode, the security checklist, and troubleshooting.

## [0.10.9] - 2026-08-31

### For users

- Home page: History bloc is now collapsible (collapsed by default).

### For developers

- `LogHistoryCard.tsx`: added collapsible header with `ChevronUp`/`ChevronDown` icon, new `defaultExpanded` prop (default: `false`).

## [0.10.8] - 2026-08-30

### For developers

- `Fail2banPage.tsx`: replaced all remaining hardcoded French strings in the stats strip chips/tooltips with `t()` calls (bans/jour, bans depuis minuit, IPs uniques, IP actuellement bannie, refresh toutes les 60s, Top jail, bans actifs, actif/BDD labels, tab badge tooltips).
- `TabStats.tsx`: replaced remaining hardcoded French strings (ipsAtRisk, noLegitimateBanned, blockedUpstream, ipsRefusedKernel, failingJailTooltip, HeatmapSection labels) with `t()` calls.
- Added ~30 new `fail2ban.stats.*` and `fail2ban.views.*` translation keys to both `fr.json` and `en.json`.

## [0.10.7] - 2026-08-30

### For users

- Added plugin icons (Apache, Nginx, Fail2ban) to Fail2ban page header, matching the home page header. Icons are visible when the corresponding plugin is enabled.

### For developers

- `Header.tsx`: extended active plugin icons row to also display on `fail2ban` page type (was only on `dashboard` and `log-analytics`).
- `Fail2banPage.tsx`: replaced all hardcoded French strings in the mini stat card tooltips and labels (Jails actifs, Échecs actifs, Tot. échecs, IPs uniques, Expirés, IPs bannies) with `t()` calls. Added 37 new translation keys.
- `TabStats.tsx` (`StatsSummaryBanner`): replaced hardcoded French strings (`Total bloqué`, `jail(s) actifs`, `bans cumulés BDD`, `Sur {period}`, `bans`, `IPs uniques`, `tentatives`, `Top jail`, `bans expirés`, `vs période préc.`) with `t()` calls.
- Added ~74 new `fail2ban.stats.*` translation keys to both `fr.json` and `en.json` covering stats strip labels, tooltip descriptions, and meta text.

## [0.10.6] - 2026-08-30

### For developers

- Added 203 missing `fail2ban.*` translation keys to both `fr.json` and `en.json`. Previously untranslated keys (history, stats, map, backup, ipModal, jails, aide, fbActions, iptables, pathConfig) are now available in both languages.

## [0.10.5] - 2026-08-30

### For developers

- Extracted duplicated module-level cache pattern (`_cache`, `getCached`, `setCached`) from 6 fail2ban tab components into `src/pages/fail2ban/cacheUtils.ts`. Affected files: `TabFiltres`, `TabActions`, `TabFileList`, `TabBanManager`, `TabIPSet`. `TabJails`, `TabStats`, and `TabTracker` retain custom TTL logic and are excluded.
- Added `deleteCached()` utility to `cacheUtils.ts` for cache invalidation.
- Fixed TypeScript errors: added missing `useTranslation()` in `TabFiltres`, fixed `count` prop cast in `TabStats` and `TabBackup`.

## [0.10.4] - 2026-08-30

### For users

- Fail2ban page is now fully internationalized: all tooltips, button labels, status messages, section headers, confirmation dialogs, and fallback/empty states display correctly in both French and English. Previously hardcoded French strings in the Config, Backup, Filters, Stats, Jails, and Actions tabs are now translated.

### For developers

- `TabConfig.tsx`: replaced all hardcoded French text in `F2bTooltip` components (service status, database size/fragmentation tooltips, sync status, netfilter check tooltips) with `t()` calls. Added i18n keys for `serviceOkTitle`, `checksOkSection`, `checksFailedSection`, `dbSizeTitleF2b`, `dbFragTitleF2b`, `dbFragMeasure`, `dbFragLevel`, `dbFragHealthy`, `dbFragModerate`, `dbFragHigh`, `dbSizeTitleDash`, `dbFragTitleDash`, and others.
- `TabBackup.tsx`: replaced all hardcoded French in `F2bTooltip` components (download/restore/delete actions, snapshot descriptions) and confirmation dialogs with `t()` calls. Added i18n keys under `fail2ban.backup.*`.
- `TabFiltres.tsx`: `FilterModal` component now uses `useTranslation()` — `Chargement`, `Annuler`, `Modifier` labels are now translated via `common.loading`, `common.cancel`, `common.edit`.
- `TabStats.tsx`: replaced hardcoded French in IPSet section (`IPs en jail`, `entrées`, `autres sets`, `IPs bloquées en amont`), ban counter info block, and `clickToHide` tooltip with `t()` calls. Fixed `TT.row()` calls that had been incorrectly wrapped in JSX braces (`{t(...)}` → `t(...)`). Added keys: `ipsInJail`, `entries`, `otherSets`, `blockedUpstream`, `jailBanInfo.*`, `dbDataSince`, `clickToHide`.
- `TabJails.tsx`: `title=` attributes on Bantime, Findtime, Maxretry badges now use `t('fail2ban.labels.bantime')`, `t('fail2ban.labels.findtime')`, `t('fail2ban.labels.maxretry')`.
- Added all missing translation keys to `src/locales/en.json` and `src/locales/fr.json` under the appropriate `fail2ban.*` namespaces.
- Fixed TypeScript error in `FilterModal` (`TabFiltres.tsx`) caused by missing `useTranslation()` hook in the component's scope.

## [0.10.3] - 2026-08-30

### For users

- Fixed internationalization of tooltips on the Fail2ban page: tooltips now properly display in the user's selected language instead of defaulting to French.

### For developers

- `src/pages/Fail2banPage.tsx`: All tooltip titles on the Fail2ban page now use translation keys instead of hardcoded strings.
- Added missing translation keys for fail2ban tooltips in `src/locales/en.json` and `src/locales/fr.json`.
- `fail2ban.stats.tooltips` namespace fully implemented with keys: `dailyBans`, `activeJails`, and `bannedIps`.

## [0.10.2] - 2026-08-29

### For users

- Fixed missing translations on the Administration page: the Notifications tab, the Exporter tab's MQTT section, the Security tab (CORS hint, custom method/header fields), and the Users management tab now fully respect the selected language instead of showing French text when English is selected.

### For developers

- `SettingsPage.tsx`: `NotificationsSection` and `UsersManagementSection` fully routed through `t()` (loading/error states, delete confirmation, empty states). No new `useTranslation()` hooks needed, both components already had the import.
- `src/components/ExporterSection.tsx`: `MqttSection` fully routed through `t()` (labels, hints, save/test/publish messages, stat descriptions). Added `useTranslation()` to the sub-component; `STAT_LABELS` renamed to `STAT_LABEL_KEYS` to reference i18n keys instead of literal strings.
- `src/components/SecuritySection.tsx`: fixed an em-dash in the tracking-window description (replaced with parentheses per project style), segmented the CORS public-URL hint sentence and the MQTT HA auto-discovery description into semantically-named locale keys (`corsPublicUrlHint{Intro,UrlPhrase,Scope,Action}`, `haDiscovery{Intro,OnStartup}`) around their embedded `<span>`/`<em>`/`<code>` markup — this codebase has no `Trans` component usage, so inline markup is handled by splitting the sentence around literal JSX rather than introducing one. Translated the two custom method/header input placeholders.
- Extended `admin.general.users.*`, `exporter.mqtt.*`, and `security.*` locale namespaces in `en.json`/`fr.json`.

## [0.10.1] - 2026-08-29

### For users

- Fixed a bug where re-enabled IP blocklists (Fail2ban Blocklists) could fail to refresh after the first run, with an "ipset destroy" error in the logs. Blocklist updates now apply reliably even while the list is actively blocking traffic.

### For developers

- `BlocklistService.ts` (`refresh()`): the pre-swap maxelem check used a regex (`/Maxelem:\s*(\d+)/i`) that never matched real `ipset list -t` output (the value appears as `maxelem N` inside the `Header:` line, no colon, lowercase, as already handled correctly in `Fail2banClientExec.ts`). This made `currentMaxelem` always resolve to 0, so the "mismatch" branch fired on every refresh once the set already existed, attempting `ipset destroy` on the production set. That destroy fails with EBUSY whenever an iptables rule still references the set (the normal case after the list has been enabled once).
- Removed the destroy-and-recreate step entirely instead of fixing the regex: `ipset swap` (already used to promote the freshly-populated `-new` set) exchanges the full set header, including `maxelem`/`hashsize`, so the production set's maxelem is corrected on every refresh regardless. The `create` call now only needs to tolerate "already exists" and otherwise propagate real errors.

## [0.10.0] - 2026-08-29

### For users

- Removed the `/analytics` page. Its "quick plugin stats" section now lives on the home page (dashboard), alongside search, largest log files, and log history, so everything is in one place.
- The plugin stats section on the home page is collapsed by default and only loads data the first time you expand it, instead of always loading on every visit, so the dashboard opens faster.
- Renamed the "Log history" card on the home page to "Log viewer history" for clarity.
- Fixed missing translations on the Administration page: the Database tab (Performance, Backups, Health & Integrity sections) and the profile menu in the header (role label, "My Profile", "Administration", "User management", "Log out") now fully respect the selected language instead of showing French text when English is selected.

### For developers

- Deleted `src/pages/AnalyticsPage.tsx`. Its "Plugin Statistics" section was extracted into a new `src/components/widgets/QuickPluginStatsCard.tsx`, added to the dashboard render in `App.tsx`. The rest of the old page (database stats, user info blocks) was dead code: state existed (`databaseStats`, `isUserExpanded`) but was never rendered in JSX, so nothing was migrated for it.
- `QuickPluginStatsCard` only fetches plugin stats on first expand (`isExpanded && !hasFetched`), unlike the old page which fetched unconditionally on mount regardless of the section's collapsed state. Results are cached via a new module-level TTL cache (`src/utils/pluginStatsCache.ts`, same pattern as `logAnalyticsCache.ts`) so collapsing/re-expanding within 10 minutes skips the refetch.
- Removed the `'analytics'` route/page entirely: `App.tsx` (`pageToPath`/`pathToPage`, lazy import, render block), `Footer.tsx` (`PageType` union, `allTabs` entry, `BarChart2` import), `Header.tsx` (three `pageType === 'analytics'` checks folded into the `'dashboard'` case), `src/pages/index.ts` export.
- Removed dead i18n keys tied only to the deleted page: `analytics.title`/`subtitle`, `analytics.dbStats*`, `analytics.userInfo*`, `analytics.roles.*`, `footer.analyticsTooltip` (en.json + fr.json). Kept `analytics.pluginStats*`/`analytics.largestFiles*` keys, still used by `QuickPluginStatsCard`/`LargestFilesCard`.
- Renamed `dashboard.logHistoryTitle`/`logHistoryModalTitle` to "Log viewer history" / "Historique du visualiseur de logs" (en.json + fr.json).
- `SettingsPage.tsx`: added `t()` calls to `DatabasePerformanceSection`, `BackupSection` (new `useTranslation()` hook, previously had none), and `DatabaseSection`. Extended the `database.*` locale namespace with `perf.*`, `backups.*`, and health/VACUUM keys in `en.json`/`fr.json`.
- `src/components/ui/UserMenu.tsx` (header profile dropdown): added `useTranslation()` (previously had none) and translated role label, "My Profile", "Administration", "User management", and "Log out". Reused existing `admin.general.myProfile`/`settings.administration`/`admin.general.userManagement` keys; added new `header.userMenu.{roleAdmin,roleUser,roleViewer,logout}` keys.
- Added a "Known TODO" section to `README.md`: hover/tooltip text on `/fail2ban` (`F2bTooltip`, `TT` helpers in `src/pages/fail2ban/helpers.tsx`) still needs an i18n review, deferred to a future pass.

## [0.9.29] - 2026-08-29

### For users

- Fixed `/log-analytics` reloading everything on every page visit instead of using the cache: coming back to the page even a few seconds after leaving it triggered a full reload, when it should have stayed cached for up to 10 minutes.

### For developers

- `src/pages/LogAnalyticsPage.tsx`: `fetchAnalytics()`'s cache key included `fromStr`/`toStr` derived from `resolveDateRange()`. For relative ranges (1h/24h/7d/30d), that function resolves `to` as `new Date()`, so the timestamp differs on every single call by definition, making the cache key never match between mounts and defeating the TTL cache in `logAnalyticsCache.ts`. The key now uses the stable `timeRange` selector for relative ranges, and only falls back to the exact `fromStr`/`toStr` bounds for `custom` ranges (which don't change between calls).

## [0.9.28] - 2026-08-29

### For users

- Fixed Docker console log timestamps ignoring the container's timezone: they always showed UTC time regardless of the `TZ` environment variable, off by up to a few hours from local time.
- Removed the now-unnecessary `FAIL2BAN_GID` step from the fail2ban Docker setup: the container already auto-detects and joins the fail2ban socket's owning group at startup, so nothing needs to be written to `.env` for it anymore. `ADM_GID` is unchanged (still required as a manual override on hosts where the `adm` group's GID isn't 4).

### For developers

- `server/utils/logger.ts`: `formatMessage()`/`success()` built their timestamp via `new Date().toISOString().split('T')[1].split('.')[0]`, which is always UTC. Replaced with a new private `getTimestamp()` using `getHours()/getMinutes()/getSeconds()` (local-time getters, honor `TZ`).
- `docker-compose.yml` / `docker-compose.fail2ban.yml` / `docker-compose.local.yml`: dropped `FAIL2BAN_GID` from `group_add` (redundant with the dynamic `join_owning_group()` socket join added in v0.9.27); kept `ADM_GID` since `docker-entrypoint.sh` hardcodes GID 4 for `adm` and never reads that variable itself. `README.md`/`README.fr.md` updated to match (setup script description, install note).

## [0.9.27] - 2026-08-29

### For users

- Fixed Apache access log parsing: all built-in formats (standard Combined/Common Log Format, and the vhost-prefixed and custom variants) were misaligning fields after the IP address, since a shared internal regex fragment was not capturing the IP into its own group. Client IP, user, timestamp, request, status and size are now parsed correctly again.
- More robust automatic detection of Apache/nginx log directory permissions inside the Docker container: if the host resets ownership of the log directory later, the container now re-detects and rejoins the owning group at startup instead of silently losing read access.

### For developers

- `server/plugins/apache/ApacheParser.ts`: `IP_PATTERN` changed from a non-capturing `(?:...)` group to a capturing `(...)` group at its single declaration, since every consumer (`vhostCombined`, `vhostCommon`, `vhostSimple`, `combined`, `common`, and the custom format) destructures it as the `ip` field. Removed the now-redundant manual `(${IP_PATTERN})` wrapping at each of the 8 call sites — fixing the bug at its source instead of patching every usage.
- `docker-entrypoint.sh`: added a `join_owning_group()` helper (GID lookup via `stat`, group create-if-missing, `addgroup node`) shared between the existing fail2ban socket logic and a new startup loop over `/host/var/log/{apache2,httpd,nginx}` that joins whichever group owns each directory. Falls through to a warning with the host-side fix command (`chgrp adm ... && chmod g+rx ...`) when the directory is still unreadable or owned by gid 0.

## [0.9.26] - 2026-08-29

### For users

- `/log-analytics` now stays cached for 10 minutes instead of 1 (both the loading path and the instant "revisit within X" reload), so switching tabs and coming back no longer re-triggers a full rescan as often.
- The first-load progress indicator now shows a progress bar per log file being scanned, with the file's size and its current status (waiting / reading / done / error), instead of a plain text list. Files are processed smallest-first so the bars start filling in immediately instead of stalling on the first large file.

### For developers

- `server/services/logAnalyticsService.ts`: `ANALYTICS_CACHE_TTL_MS` 60s → 10min (shared by `analyticsCache`/`calendarCache`). Replaced the flat progress-message ring buffer with a structured `LogAnalyticsProgressEvent`/`LogAnalyticsProgressFile` model tracked in a `Map` keyed by `pluginId/fileName` (was an `Array.find()` scan per update). `collectParsedEntries()` now builds a `planned` list across all plugins and sorts it by file size ascending before reading (selection order via `fileScope`/`MAX_FILES_TOTAL` is unchanged, only processing order changes). Added a monotonic `scanToken` (returned by `clearLogAnalyticsProgress()`) so progress events from a superseded/concurrent scan are dropped instead of corrupting the shared progress state.
- `src/utils/logAnalyticsCache.ts`: `CACHE_TTL_MS` 60s → 10min, mirroring the backend.
- `src/pages/LogAnalyticsPage.tsx`: `progressSteps` (flat message list) replaced by `progressFiles`/`progressPhase`; new per-file progress-bar rendering with `formatBytes()`, a status icon (`CheckCircle2`/`XCircle`/`FileText`), and a translated status label.
- 6 new i18n keys under `logAnalytics.*` (`scanningFiles`, `scanStatusPending`/`Reading`/`Done`/`Error`, `aggregatingResults`) in `en.json`/`fr.json`.

## [0.9.25] - 2026-08-29

### For users

- `/log-analytics` now loads faster on repeat visits and shows real progress instead of a bare spinner: the first load displays a step-by-step list of what's being read/aggregated, and revisiting the page within a minute with the same filters shows the previous results instantly (no network call, no spinner). Changing filters or clicking "Refresh" keeps the previous results visible while the new data loads in the background, instead of blanking the page.

### For developers

- `server/services/logAnalyticsService.ts`: added `getAllAnalyticsWithMeta`/`getCalendarAnalyticsWithMeta` (60s single-slot TTL cache, same pattern as `errorSummaryService.ts`), a capped progress-message ring buffer (`PROGRESS_MAX=15`) pushed from `collectParsedEntries()`, and a `force` param to bypass the cache.
- `server/routes/log-viewer.ts`: `GET /analytics` and `GET /analytics/calendar` now use the `*WithMeta` functions; new `GET /analytics/progress` mirrors `GET /error-summary/progress`.
- New `src/utils/logAnalyticsCache.ts`: module-level TTL cache (survives component unmount, since `LogAnalyticsPage` uses hash-based navigation rather than React Router) for the main and calendar analytics responses.
- `src/pages/LogAnalyticsPage.tsx`: `fetchAnalytics`/`fetchCalendar` check the cache before fetching and accept a `force` param wired to the "Refresh" button; `isCalendarLoading` split from `isLoading`; stale-while-revalidate keeps previously loaded data visible during refetches (full-page spinner gated on `overview === null` instead of a tracked "has loaded" flag); progress steps polled via the existing `usePolling` hook while the first load is in flight.

## [0.9.24] - 2026-08-29

### For users

- MCP is now disabled by default: on a fresh install (or any instance that never touched the toggle), the LogviewR MCP server refuses tool calls until you explicitly enable it from Settings → MCP. Previously, absence of the setting was treated as enabled.
- Settings → MCP now shows an explanatory panel when MCP is off, describing what enabling it allows an AI agent to do, why it is opt-in, and how to wire it into your MCP client (config snippet + link to `Docs/MCP_SERVER.md`).
- README.md/README.fr.md: added a "Guides / Docker / Troubleshooting / Parsers & Internals" documentation index linking every existing `Docs/` guide (MCP server, log analytics, environment variables, UniFi setup, Docker comparisons, production troubleshooting, permission and JWT fixes, etc.), previously not linked from the README.

### For developers

- `server/mcp/mcpConfig.ts`: `isMcpEnabled()` now requires the `mcp_enabled` key to equal `'true'` explicitly instead of only checking `!== 'false'`. `MCP_DISABLED_MESSAGE` is exported and reused by `auditGate.ts` (previously duplicated there with different wording).
- `server/mcp/__tests__/auditGate.test.ts`: `beforeEach` now calls `setMcpEnabled(true)` since these tests exercise the confirm/audit gate, not the enabled gate; added coverage for the `rejected_disabled` path.
- `src/components/McpSection.tsx`: new info block (shown only while `status.enabled === false`) with 4 new i18n keys under `mcp.overview.*` in both `en.json` and `fr.json`.

## [0.9.23] - 2026-08-29

### For users

- Added an MCP (Model Context Protocol) admin panel under Settings → MCP: enable/disable the LogviewR MCP server from the web UI, view its live status (last activity, action counts), browse the write-action audit trail, and see currently active fail2ban threat clusters (IP escalation across jails, coordinated ASN campaigns).
- The LogviewR MCP server now exposes fail2ban read/write tools, generic log search tools, and MCP Resources for AI agents (e.g. Claude Code/Desktop) — see `Docs/MCP_SERVER.md`. All write actions (ban/unban IP, start/stop jail) require explicit confirmation, are rate-limited, and are fully audited.

### For developers

- New backend: `server/mcp/` (stdio MCP server entrypoint, `auditGate.ts` confirm+rate-limit+audit gate for write tools, `mcpConfig.ts` centralized `mcp_enabled` guard + heartbeat, `tools/fail2banReadTools.ts`, `tools/fail2banWriteTools.ts`, `tools/logSearchTools.ts`, `resources.ts`), `server/database/models/McpActionAudit.ts` (new `mcp_action_audit` table), `server/services/attackCorrelationService.ts` (IP escalation / ASN campaign detection), `server/routes/mcp.ts` (5 admin-gated REST endpoints: `GET/POST /config`, `GET /status`, `GET /audit`, `GET /threats`).
- New frontend: `src/components/McpSection.tsx` (Overview/Audit/Threats sub-tabs), wired into `SettingsPage.tsx` as a new "MCP" admin tab.
- New deps: `@modelcontextprotocol/sdk@1.30.0`, `zod@4.5.2` — audited clean (`npm audit --audit-level=high`, `npm run security:cve`).
- Write-tool gate order in `runGatedAction()`: `mcp_enabled` check → `dryRun` short-circuit → `confirm` check → rate-limit (5 confirmed actions / 60s, `LOGVIEWR_MCP_WRITE_RATE_LIMIT`) → execution. Every branch writes an audit entry.
- `Fail2banClientExec.ts` write paths use `execFile` exclusively (never shell-interpolated) — structurally immune to command injection via `jail`/`ip`/`reason` params.
- Fixed a real test-hang bug found while verifying this feature: `dbConfig.ts`'s periodic `setInterval` was missing `.unref()`, keeping the Node process alive after tests completed.

## [0.9.22] - 2026-08-29

### For developers

- `LogTable.tsx`: extracted the first/prev/next/last pagination button group into a shared `PaginationNav` component, used by both the main table and raw-view pagination bars. The `safePage` clamp added in 0.9.21 made those two blocks byte-for-byte identical, which tripped SonarCloud's duplicated-lines quality gate (19.2% vs 3.0% allowed). Fixes a latent inconsistency as a side effect: the top bar's "last page" button was still checking `currentPage` instead of `safePage`.

## [0.9.21] - 2026-08-29

### For users

- Fixed: clicking "next page" in the log table would briefly show page 2, then snap back to page 1 after about a second. Pagination now stays put when you navigate.
- Fixed: if an active search or filter narrowed the results so the current page no longer existed, the table could get stuck showing an empty page instead of snapping back to the last valid page.

### For developers

- `LogFilters.tsx`: the debounced search `useEffect` compared `searchValue` (defaults to `''`) against `filters.search` (defaults to `undefined`) without normalization, so it fired `onFiltersChange` — and the parent's page reset — on every unrelated re-render, not just on an actual search change. Fixed by normalizing both sides before comparing.
- `LogViewerPage.tsx`: `onFiltersChange`/`onPageSizeChange` were passed to `LogTable` as new inline closures on every render, which retriggered `LogFilters`' debounce effect (a dependency) on any parent re-render, including a plain page-change click. Replaced with `useCallback`-memoized `handleLogTableFiltersChange`/`handleLogTablePageSizeChange`. Also removed two dead `setTimeout(() => loadRawLogs(...), 100)` reload calls left over from before pagination went client-side, and trimmed `loadLogs`'s dependency array (`pageSize`/`currentPage` no longer belong there since reloads must not reset the page).
- `LogTable.tsx`: added a `safePage = Math.min(currentPage, totalPages)` clamp used for both slicing and pagination-bar rendering, plus a corrective `useEffect` that calls `onPageChange(totalPages)` when `currentPage` exceeds `totalPages` (e.g. after a filter shrinks the result set) — prevents the "stuck on an empty page" state.
- `logViewerStore.ts`: `clearLogs()` no longer resets `currentPage` — page resets are now handled explicitly by the call sites that change file/plugin/filters/page size, not implicitly on every log clear (which was also firing on plain reloads).

## [0.9.20] - 2026-08-15

### For developers

- SonarCloud still flagged `Fail2banHostLogParser.ts`'s regexes as super-linear (S5852) after the v0.9.19 bounding fix — bounding quantifier widths didn't change the structural shape the analyzer flags. Rewrote `parseFail2banLine()` to only regex-match the fixed-digit timestamp header (no backtracking ambiguity possible); logger name, pid, level, message, and the optional `[jail]` prefix are now located with plain `indexOf`/`slice`. Output verified unchanged against real log lines.

## [0.9.19] - 2026-08-15

### For developers

- Fixed a ReDoS-prone regex flagged by static analysis on `Fail2banHostLogParser.ts`: `LINE_REGEX` and `FALLBACK_LINE_REGEX` chained unbounded `\S+`/`\d+` quantifiers separated by `\s+`, which backtracks polynomially on non-matching input (SonarCloud S5852). Bounded each field to a realistic max width — superseded in v0.9.20, see below.

## [0.9.18] - 2026-08-15

### For users

- Fixed: fail2ban.log lifecycle lines (e.g. "Added logfile: ...", emitted by fail2ban's own filter/server loggers, not the actions logger) showed a blank timestamp and forced "info" level in the host-system log viewer. These lines legitimately have no jail/action/IP, but their real timestamp and level are now parsed and displayed correctly instead of falling back to raw text.
- Fixed: hovering the IP address column in the log table could show two tooltips at once (the full IP value and, separately, the banned-jails shield tooltip or the native browser title). The IP tooltip and the fail2ban badge tooltip are now independent, non-overlapping elements.
- Fixed: the "Exclude from logs" action in the IP address context menu did nothing when opened from the host-system (fail2ban.log) log viewer. The button is now hidden entirely for log sources where the exclude feature isn't wired up, instead of appearing clickable but silently no-op.

### For developers

- `Fail2banHostLogParser.parseFail2banLine()`: added a fallback regex (`FALLBACK_LINE_REGEX`) for lines matching fail2ban's log header but missing the `[jail]` prefix (only `fail2ban.actions` lines carry one). Extracts timestamp/level, leaves jail/action/ipAddress undefined.
- `LogTable.tsx` (`ip` column renderer): removed the outer `Tooltip` that wrapped both the IP span (which also had a native `title` attribute) and the nested banned-jails `Tooltip`. React's synthetic `onMouseEnter` fires per nested trigger, so hovering the shield icon showed both tooltips simultaneously. The IP tooltip now wraps only the IP span (content includes the click hint when a menu is available) and sits as a sibling to the badge's own tooltip.
- `IpContextMenu.tsx`: added a `canExclude?: boolean` prop (default `true`) gating the Exclude/Unexclude button. `LogTable.tsx` now passes `canExclude={!!onAddIpToFilter}` — `onAddIpToFilter` is only wired for plugins in `LogViewerPage.tsx`'s `LOG_PLUGINS_WITH_IP_FILTER` (`apache`, `npm`, `nginx`), so `host-system` correctly hides the action instead of rendering a no-op button.

## [0.9.17] - 2026-08-15

### For developers

- **Fixed SonarCloud `new_reliability_rating` quality gate failure on v0.9.16** (`Reliability Rating on New Code` dropped to B). Two `.sort()` calls on date-key arrays (`TabStats.tsx`, `HeatmapChart.tsx`) lacked an explicit compare function; added `.localeCompare()` per SonarCloud rule `S2871`.
- **Added `.prettierignore`** (`*`) so the global Prettier PostToolUse hook no longer reformats this project's files at all — LogviewR's hand-formatted style (manual alignment, non-standard spacing) can't be reliably reproduced by an automated formatter, and full-file reformats were inflating diffs and pushing pre-existing, unrelated issues into SonarCloud's "new code" window on every push.

## [0.9.16] - 2026-08-15

### For users

- **Fixed hardcoded French strings on the fail2ban stats page.** Section titles, tooltips and empty-state messages in "Top Domaines", "Types d'attaque", "Bans à vérifier", "Protection IPSet", "Tentatives en hausse", "État actuel" and the ban history chart mode toggle now switch language correctly when the UI is set to English (they were previously stuck in French regardless of locale).

### For developers

- **`TabStats.tsx` / `BanHistoryChart.tsx` / `Fail2banPage.tsx`:** replaced ~15 hardcoded French JSX literals with `t('fail2ban.stats.*')` calls; added the corresponding keys to both `en.json` and `fr.json` (`topDomainsBans/Fails`, `domainsEmptyBans/Fails`, `bansToCheck`, `ipsetProtection`, `attemptsRising`, `attemptsRisingDelta`, `currentState`, `bansByHour`, `attemptsByHour`, `chartLine/LineDesc/Bar/BarDesc`, `activeFailures/Desc`). Removed the `TODO(i18n)` comment this closes.
- **Added `.prettierrc`** (4-space indent, single quotes, printWidth 120) so the global Prettier PostToolUse hook stops defaulting to 2-space/double-quote formatting on this project. Files touched by this release carry a one-time full reformat; Prettier can't fully preserve pre-existing hand-alignment (compact imports, aligned ternaries), so some formatting noise remains in the diff beyond the semantic i18n change.

## [0.9.15] - 2026-08-15

### For users

- **fail2ban.log now has a structured table in the system log viewer** (`/log/host-system`). Previously every line fell back to a plain `timestamp/level/message` view; the parser now recognizes fail2ban's own log format and adds `jail`, `action` and `ip` columns, with the same color-coded action badges (ban/unban/found/ignore) and banned-IP tooltip used elsewhere in the app. Uncompressed rotated files (`fail2ban.log.1`, etc.) are picked up automatically; gzipped rotations are not (consistent with every other system log type).
- **Fixed a silent failure on "Top Domaines" when NPM's database is unreadable.** If the app's OS user can't read NPM's `database.sqlite` (a host permissions issue), the fail2ban stats page used to show "0 bans" — indistinguishable from a correctly configured setup with genuinely no matches. It now surfaces a specific "Base NPM illisible — vérifiez les droits de lecture" warning instead.

### For developers

- **New parser (`Fail2banHostLogParser.ts`):** follows the existing `AuthLogParser`/`MailLogParser` static-class pattern, with the same `MAX_LINE_LENGTH` ReDoS guard and IPv4 octet validation (0-255) as its siblings.
- **`HostSystemLogPlugin.ts`:** wired `'fail2ban'` through `determineLogType()`, `parseLogLine()`, `getColumns()` and `validateConfig()`. Extracted the previously ~13-times-duplicated inline union types into exported `SystemBaseFileType`/`AutoDetectedFileType` aliases; while doing so, found and fixed a bug where `validateConfig()`'s whitelist arrays for `systemBaseFiles`/`autoDetectedFiles`/legacy `logFiles` had never been updated to accept `'fail2ban'`, which would have silently rejected any config trying to enable it.
- **`LogTable.tsx`:** action-badge color map hoisted to a module-level constant (was being reallocated on every cell render) and extended with fail2ban actions.
- **`Fail2banPlugin.ts`:** the `/tops/domains` route's `getNpmDomainMap()` call now has its own try/catch, returning `{ ok: false, warning }` immediately on a DB read failure instead of falling through to the ambiguous `{ ok: true, topDomains: [] }` catch-all.
- **`TabStats.tsx`:** added a `TODO(i18n)` comment documenting ~12 hardcoded French strings that bypass `t()`/locale files — tracked for a future i18n pass, not fixed in this release.

## [0.9.14] - 2026-08-15

### For users

- **Fixed misleading "Top Domaines" empty message on the fail2ban stats page.** When NPM (Nginx Proxy Manager) domain matching found zero bans/attempts, the page always showed a static "configure NPM data path" message, even when NPM was already correctly configured and there simply was nothing to show for the selected period. The message now reflects the real situation: a specific configuration warning when NPM's data path or database is genuinely misconfigured, or a neutral "nothing this period" message when NPM is set up correctly.

### For developers

- **Backend (`Fail2banPlugin.ts`):** the `/api/plugins/fail2ban/tops/domains` route's default/SQLite branch (no `npmDataPath` configured) now returns `{ ok: false, warning: '...' }` like its two sibling misconfiguration branches (MySQL mode with missing path/incomplete credentials), instead of the ambiguous `{ ok: true, topDomains: [] }` it shared with the "configured, nothing found" case.
- **Frontend (`TabStats.tsx`):** `TopsData` gained a `domainsWarning` field; `TopsSection`'s two domain `TopCard`s now derive their `emptyMsg` from it instead of a hardcoded string. The Phase-3 domains fetch merges `ok`/`warning` into state on every poll but skips the update when nothing actually changed, to avoid redundant re-renders while NPM stays unconfigured.

## [0.9.13] - 2026-08-15

### For users

- **Security dependency bumps (23 Dependabot alerts closed).** Fixes a critical `tar` decompression DoS, five high-severity React Router issues (CSRF bypass, inefficient route matching DoS), high-severity SSRF bypasses in `ip-address`, a `brace-expansion` ReDoS, and several `postcss`/`vite`/`shell-quote` issues. No behavioral change to the app.

### For developers

- **Direct/parent bumps:** `postcss` `^8.5.10` to `^8.5.23`, `vite` `^6.2.0` to `^6.4.3`, `concurrently` `^9.2.1` to `^9.2.4`, `express-rate-limit` `^8.3.2` to `^8.5.1`, `react-router-dom` `^7.16.0` to `^7.18.2` — closes the high-severity postcss path-traversal, vite `server.fs.deny` bypass, and the react-router CSRF/DoS/open-redirect/XSS alerts.
- **Overrides raised:** `tar` `>=7.5.10` to `>=7.5.21` (closes the critical decompression DoS, transitive via `bcrypt` → `@mapbox/node-pre-gyp`), `ip-address` `>=10.1.1` to `>=10.3.1` (closes the SSRF trust-boundary bypasses, transitive via `express-rate-limit`), `shell-quote` `>=1.8.4` to `>=1.9.0` (closes the quadratic-complexity DoS, transitive via `concurrently`).
- **Lockfile refresh** picked up `nanoid` 3.3.11 to 3.3.18 (via `postcss`), `brace-expansion` 1.1.13 to 1.1.18 (via `concurrently`), `@babel/core` 7.28.5 to 7.29.6 and `body-parser` 2.2.1 to 2.3.0 (via `express`). `npm audit` and `npm run security:cve` are both clean.

## [0.9.12] - 2026-06-14

### For users

- **Security dependency bumps (5 Dependabot alerts closed).** Fixes a critical command-injection vector in `shell-quote`, two high-severity React Router issues (a turbo-stream deserialization RCE and a `__manifest` DoS) plus a medium open-redirect, and a low-severity esbuild dev-server file read. No behavioral change to the app.

### For developers

- **react-router-dom `^7.14.0` to `^7.16.0`** (resolves to 7.17.0) — closes Dependabot alerts #23 (high, turbo-stream RCE, GHSA via `<7.14.2`), #25 (high, `__manifest` DoS, `<7.15.0`) and #24 (medium, protocol-relative open redirect, `<7.14.1`). Supersedes Dependabot PR #16, which only covered react-router and missed the critical `shell-quote`.
- **`shell-quote` override `>=1.8.4`** — closes alert #26 (CRITICAL, `quote()` newline escaping). Transitive via `concurrently@9.2.1`; pinned through `overrides` to mirror the existing `tar`/`ip-address` entries rather than forcing a `concurrently` major bump.
- **tsx `^4.21.0` to `^4.22.4`** — pulls `esbuild` 0.27.3 to 0.28.1, closing alert #27 (low, Windows dev-server arbitrary file read, `>=0.27.3 <0.28.1`). vite keeps its own esbuild 0.25.12 (out of that alert's range).
- **Known residual:** `npm audit` still flags vite's bundled `esbuild` 0.25.12 under GHSA-gv7w-rqvm-qjhr (Deno-only `NPM_CONFIG_REGISTRY` vector). Not a Dependabot alert for this repo, dev/build-only and not exploitable here; left untouched to avoid forcing a vite 6 incompatibility. Revisit when bumping vite.

## [0.9.11] - 2026-05-25

### For users

- **Security hardening on fail2ban creation endpoints.** The `POST /jails` and `POST /filters` routes are now rate-limited to 10 requests per minute per IP, on top of authentication. Legitimate use (single jail/filter creation from the UI) is unaffected.
- **Vulnerability fixes via dependency bumps.** `qs` 6.14.2 to 6.15.2 (fixes a remotely triggerable DoS in `qs.stringify`, GHSA-q8mj-m7cp-5q26). `ws` 8.20.0 to 8.21.0 (fixes uninitialized memory disclosure, GHSA-58qx-3vcg-4xpx). `npm audit` is now clean.

### For developers

- **Rate limiting (CodeQL alerts #343 to #346 closed).** New `writeRateLimit` middleware in `server/plugins/fail2ban/Fail2banPlugin.ts` (`expressRateLimit`, 60s window, max 10 requests). Applied to `POST /jails` (line 1540) and `POST /filters` (line 1589). Pattern mirrors the existing `auditRateLimit` (30/min) used on audit endpoints. Defense in depth: these routes were already behind `requireAuth`, so rate-limit blocks abuse from authenticated callers.
- **Dependency-only lockfile bumps (Dependabot alert #22 closed).** `package-lock.json` regenerated via `npm audit fix --package-lock-only --ignore-scripts`. `package.json` direct dependencies untouched; both bumps are transitive (qs is pulled by express/body-parser, ws by other deps). No code change required.

### For developers

- **SonarCloud cleanup on fail2ban creation modals** — no user-visible change. `POST /jails` in `Fail2banPlugin.ts` was split into `validateJailPayload()` + `buildJailIniBlock()` + `clampJailInt()` to drop the route handler's cognitive complexity from 20 to under 15, and the consecutive `lines.push(...)` calls were replaced with a single array literal + conditional spread.
- **Shared modal building blocks** — extracted `src/pages/fail2ban/modalParts.tsx` exporting `F2bModalShell`, `F2bModalHeader`, `F2bCancelButton`, `F2bSaveButton`, `ResultBanner`, `NameInvalidHint` and the `inputStyle`/`labelStyle`/`hintStyle` constants. `NewFilterModal.tsx` and `NewJailModal.tsx` now consume these — duplicated-lines-on-new-code dropped from 22.2% to under 3%.
- **Native `<dialog>` + accessibility** — the two creation modals now render a real `<dialog>` element opened via `showModal()`; backdrop styling lives in `src/index.css` (`dialog.f2b-modal::backdrop`). Click/cancel/close listeners are attached via `addEventListener` inside a `useEffect` cleanup so `jsx-a11y` rules have no static handlers to flag.
- **Misc** — `isJailFormValid` now takes a single `JailFormDraft` object (S107 fix), `isJailNameValid` extracted, `useMemo(() => filters, [filters])` no-ops removed, sorted lists use `localeCompare`, nested ternary on the success banner unwound.

## [0.9.9] - 2026-05-09

### For users

- **Create a new fail2ban jail from the app** — Jails tab now has a green `+ Nouveau jail` button that opens a wizard: name, filter (dropdown of existing `filter.d/` files), logpath, port, maxretry, findtime, bantime, action and an "enable immediately" checkbox. The jail is written to `/etc/fail2ban/jail.d/<name>.local` and a `fail2ban-client reload` is triggered automatically.
- **Create a new fail2ban filter from the app** — Filtres tab now has a `+ Nouveau filtre` button. Start from a blank template (`[Definition]` / `failregex` / `ignoreregex`) or duplicate an existing filter as the starting point. Always writes to `filter.d/<name>.local` (never overwrites a shipped `.conf`). No reload — the filter is dormant until a jail uses it.
- **Activate an orphan filter in one click** — In the Filtres tab (vue "Tous"), filters that are not used by any jail now show a green `Activer` button. Clicking it opens the Jail wizard with the filter pre-selected and a sanitized jail name pre-filled — review the timings and validate.

### For developers

- New backend route `POST /api/plugins/fail2ban/jails` (Fail2banPlugin.ts). Strict name validation `^[a-z0-9_-]{1,32}$`, rejects `default`/`includes`, refuses overwrite if `jail.d/<name>.local|.conf` exists or the section is already parsed in the merged config. Numeric bounds for `maxretry` (1–1000), `findtime` (1–31536000), `bantime` (-1 permanent allowed, up to 31536000). Falls back to `client.reload()` (full reload) instead of per-jail reload because fail2ban does not yet know about the new jail at write time.
- New backend route `POST /api/plugins/fail2ban/filters` (Fail2banPlugin.ts). Always writes `<name>.local` (never `.conf`) to keep shipped filters intact. Refuses if either `filter.d/<name>.local` or `filter.d/<name>.conf` already exists. Skips reload — a filter without a jail reference is inert.
- New components `src/pages/fail2ban/NewJailModal.tsx` and `NewFilterModal.tsx` — inline styles + PHP palette, live form validation, optional `prefilledFilter` prop on `NewJailModal` so `TabFiltres` can reuse the wizard with a pre-selected filter.
- `TabJails` and `TabFiltres` now expose an `onJailCreated?: () => void` prop wired to `fetchStatus` from `Fail2banPage` so the jail list refreshes after a successful creation.
- New i18n sections `fail2ban.newJail.*` and `fail2ban.newFilter.*` in both `fr.json` and `en.json` (button, title, field labels, hints, validation errors, success/reload feedback).

## [0.9.8] - 2026-05-05

- **SonarCloud** — removed unused `getDatabase` import in `server/index.ts` (refactored shutdown handler now uses `closeDatabase()` directly).

## [0.9.7] - 2026-05-05

### For users

- **Displayed paths without `/host` prefix** — file paths shown in the Largest Files table, Error Files card, Plugin Config modal, and Host System Files manager now strip the Docker-internal `/host` prefix (e.g., `/host/home/docker/...` → `/home/docker/...`). The full `/host` path is still used internally for API calls and file access.
- **Oversize file alerts** — the "Largest Files" card now shows a red warning badge `⚠️ X > 50 MB` in the header (visible even when collapsed) whenever files exceed the threshold. Oversized rows also get a red left border, red size text, and a warning icon.
- **Graceful shutdown reliability** — `Ctrl+C` (SIGINT) now triggers the same graceful shutdown as SIGTERM, with a forced WAL checkpoint to flush SQLite writes to the main DB file. Reduces risk of lost plugin configuration between dev restarts.

### For developers

- New `displayPath()` helper in `src/utils/constants.ts` — strips `/host` prefix from displayed file paths.
- `server/index.ts` — shutdown handler refactored into `gracefulShutdown()` covering both SIGTERM and SIGINT; calls `checkpointWAL()` + `closeDatabase()` before exit.
- `server/services/pluginManager.ts` — checkpoints WAL after first-time plugin config creation.

## [0.9.6] - 2026-05-02

### For users

- **Security** — bumped `postcss` to `^8.5.10` (installed: 8.5.13) to address GHSA-qx2v-qp2m-jg93 (XSS via unescaped `</style>` sequences when stringifying CSS ASTs). PostCSS is only used at build time (Tailwind/Vite) so runtime exposure was nil, but the alert is now resolved.

### For developers

- `package.json` — direct `postcss` dependency moved from `^8.4.47` → `^8.5.10`. `package-lock.json` regenerated; all transitive consumers (autoprefixer, tailwindcss/postcss-\*, vite) dedupe to 8.5.13.

## [0.9.5] - 2026-04-21

### For users

- **Firehol Level 1 blocklist removed** — the list silently bundled Team Cymru's `fullbogons` which includes RFC1918 private ranges (10/8, 172.16/12, 192.168/16), loopback, link-local and multicast. Applied as an iptables `INPUT -src DROP` rule, it killed LAN traffic, Docker bridge traffic (172.17/16) and loopback — effectively blacking out the host from its own network. Now gone from the built-in lists.
- **Zero-touch upgrade** — one-shot migration runs at boot: if the list was previously enabled, the lingering iptables DROP rule and `firehol-l1` / `firehol-l1-new` ipsets are auto-removed from the host kernel. Just `docker compose pull && up -d` — no manual cleanup needed.

### For developers

- `server/plugins/fail2ban/BlocklistService.ts` — `firehol-l1` entry deleted from `LISTS`, replaced by an explanatory comment (same pattern used for the earlier `bitwire-in/out` removal).
- New module-level `REMOVED_LISTS` registry (`id`, `ipsetName`, `direction`) centralizes the legacy cleanup list for future retirements.
- New private `_migrateRemovedLists()` method — awaited first in `restoreOnStartup()`. Attempts `iptables -D <direction-chain>` + `ipset destroy <name>` and `<name>-new` per entry; silent on absent resources, `info`-logs only when cleanup actually occurs. Idempotent — safe on every boot.

## [0.9.4] - 2026-04-20

### For users

- **Stale chunk recovery after deploy** — long-lived tabs opened before a new build would fail with `Failed to fetch dynamically imported module: .../Fail2banPage-<hash>.js` when switching tabs, because Vite regenerates hashed filenames on each rebuild. The tab now reloads itself automatically (once per session) when it detects the error, so you no longer need to press `Ctrl+Shift+R` manually after a release.

### For developers

- New `src/utils/chunkReload.ts` — shared helpers `isChunkLoadError(unknown)`, `reloadIfNotAttempted()`, and `initChunkReloadHandler()`.
- `main.tsx` calls `initChunkReloadHandler()` at boot; it listens to Vite's native `vite:preloadError` event and to `unhandledrejection` so `React.lazy()` failures that don't reach the error boundary are still recovered. A one-shot 10s timer clears the session flag so a second deploy in the same tab can still trigger another reload.
- `ErrorBoundary.componentDidCatch` now delegates to the shared helpers (removes the previously-inlined duplicate).
- SonarCloud cleanup in the same module: `globalThis` over `window` (es2020/portability), dropped a pointless `String(error)` that would have produced `"[object Object]"` for non-Error/non-string inputs.

## [0.9.3] - 2026-04-19

### For users

- **Shared Changelog viewer with version dropdown** — the Info tab's "Latest / Full" toggle is replaced by a dropdown listing every `## [x.y.z] - date` section from `CHANGELOG.md`, with the latest version selected by default. The markdown is now rendered with color-coded syntax: H3 cyan, H4 emerald, inline `code` in a teal chip, ``` fenced blocks with a teal left border, **bold** in amber. Scrolls inside a fixed-height pane so long histories don't push the page.
- **Changelog available under "Mises à jour"** — same component added as a collapsible sub-section under the General tab's update check (closed by default, lazy-fetched on first expand). The current release notes are one click away right next to the "Check now" button.

### For developers

- New `src/components/ChangelogBlock.tsx` (shared between InfoSection and UpdateCheckSection). Prop `collapsible?: boolean` toggles the clickable header + chevron. Lazy fetch on first expand. No new npm dependencies — markdown is rendered by a hand-rolled `renderLineNode()` + `renderInline()` pair.
- Dropped ~93 lines of duplicated state / memo / markdown helper from `InfoSection`; `SettingsPage.tsx` imports the shared component in both tabs.
- New i18n key: `info.changelogHistoryTitle` (fr / en).

### Security & quality

- **CodeQL js/path-injection (#339) — NPM detect routes hardened.** New `sanitizeInputPath()` rejects null bytes and non-absolute paths at the request boundary; `containedHostPath()` canonicalizes with `path.resolve` and applies a `path.relative` / `startsWith` containment check against `HOST_ROOT_PATH` in Docker or against an allowlist (`/home /var /opt /srv /data /mnt`) on the host. Both `fs.accessSync` and `new Database(...)` sinks route through the sanitizer.
- **CodeQL missing-rate-limiting (#334, #335, #336) — fixed.** New `npmRouteRateLimit` (30 req/min/IP) on `/npm/detect-db`, `/npm/detect-layout`, and `/npm/domain-map`.
- **SonarCloud S3776 (cognitive complexity) — fixed.** `/npm/domain-map` split into `locateNpmDatabase()` + `readDomainMap()` helpers (25 → <15). `renderBody()` in `ChangelogBlock.tsx` split into `renderLineNode()` (16 → <15).
- **SonarCloud S7790 — fixed.** `sections[sections.length - 1]` replaced by `sections.at(-1)` in the changelog parser.

## [0.9.2] - 2026-04-19

### For users

- **Header notifications — solid backgrounds, no more overlap** — action/success/error toasts were translucent and could stack behind each other at the center of the header. They now render as a fixed vertical column in the top-right corner, all with solid `#161b22` backgrounds and a color-coded left stripe (green/red/orange). Ban, attempt and action notifications share the same shape.
- **Max 4 notifications visible at once** — older notifications drop when a 5th one arrives (FIFO) so the stack stays readable under burst activity (ban floods, attempt spikes).
- **"Dismiss all" button** — appears in the top-right corner as soon as 2 or more notifications are stacked; clears the whole column in one click.
- **`docker-compose.yml` is now the Fail2ban + Firewall flavor by default** — the root `docker-compose.yml` ships with the full setup (Fail2ban socket mount, `network_mode: host`, `NET_ADMIN` capability) so the IPTables / IPSet / NFTables tabs and Fail2ban ban/unban commands work out of the box. Prerequisites: create `.env` with `JWT_SECRET`, then run `scripts/setup-fail2ban-access.sh` to provision the `fail2ban` group and populate `FAIL2BAN_GID`. `DASHBOARD_PORT` is renamed to `PORT` (host listen port, default 7500). Reverse-proxy snippets (NPM / Nginx / Caddy / Traefik) are included in the file header.

### For developers

- `NotifCard` now delegates its shell (container + stripe + close button) to a shared `NotifFrame` component — the three variants (ban/attempt/action) each contribute only their body content.
- `notificationStore` enforces a hard cap (`MAX_VISIBLE = 4`) via a `pushCapped()` helper; `setTimeout` auto-dismiss still owns per-notification TTL.
- `NotificationZone` moved from `position: absolute` (centered inside `<header>`) to `position: fixed; top: 60; right: 16; z-index: 60` — no longer competes with header layout.
- Slide-in keyframe changed from `translateY(-6px)` to `translateX(12px)` to match the new right-edge origin.
- `docker-compose.yml` drops `security_opt: no-new-privileges` (incompatible with `sudo`, required by the firewall tabs), removes the `ports:` mapping (incompatible with `network_mode: host`), adds the `fail2ban.sock` bind mount and two optional commented mounts for `/var/lib/fail2ban` (VACUUM) and `/etc/fail2ban` (config edit from the UI). Healthcheck now targets `${PORT:-7500}`.

## [0.9.1] - 2026-04-18

### For users

- **NPM log viewer — domain + favicon next to filename** — in the file selector modal and in the stats bar above the log table, the active proxy-host file (`proxy-host-N_access.log`) now shows a badge with the favicon and primary domain (e.g. `st3ve.eu`). Fetched from NPM's `database.sqlite` via the new `/api/plugins/npm/domain-map` route.
- **NPM plugin config — "NPM root path" auto-discover** — new field above basePath in the plugin config. Enter the NPM root (e.g. `/home/docker/nginx_proxy`) and click **Discover** — basePath (logs dir) is auto-filled and, if fail2ban is enabled, its `npmDataPath` is propagated too. A notification reminds you to save.
- **Fail2ban Top Domaines tooltips — file list** — each Top Domain row now lists the `proxy-host-N_access.log` file scanned (and its companion `_error.log` if present), grouped under the NPM logs directory. Informative; the ban detection still runs on access logs only.
- **Excluded IPs — new "Remove" action from the IP context menu** — when viewing with "Show excluded IPs" active, clicking an already-excluded IP now offers **Remove from excluded list** (no confirmation modal, instant toggle). Persisted to the plugin config in DB.
- **Excluded IPs badge renamed and fixed** — used to show the count of _lines_ hidden (duplicating the yellow `filtered` badge). Now shows the count of **unique IPs** actually hidden in the current log — e.g. `42 IP exclues`. The line count stays in the tooltip for context.
- **Stats bar — badge reordering** — `unreadable` moved right after `valid` (before `filtered`) for cleaner visual grouping of parsing quality vs. user-applied filtering.
- **Search input moved to pagination bar** — centered between the page-size selector and the pagination buttons. Stats bar is now tighter; HTTP Code and HTTP Method filters render inline with the rest of the stats badges instead of on a second row.
- **HTTP filters on a single line** — `Code HTTP | 200 301 404 …` and `Méthode HTTP | GET POST HEAD` now render inline in the stats row (was two stacked rows below).
- **NPM log cells — slim horizontal scrollbar** — long URLs / user-agents no longer inflate row height. Global 4 px scrollbar with a subtle thumb — applies to all log viewer tables.
- **Excluded IPs config — format hint** — the textarea in Advanced Options now shows an info box listing accepted separators (newline, comma, semicolon) and supported formats (single IP, CIDR).
- **Log file selector modal — opacity removed** — header and backdrop are now fully opaque so the modal reads cleanly over any background.

### Technical

- **`server/routes/plugins.ts`** — fixed the `/npm/detect-db` endpoint: used a phantom `HOST_PATH` env var that was never defined (everywhere else the project uses `HOST_ROOT_PATH`). Detection now works in Docker and in dev mode. Docker detection reused across all three NPM endpoints (`.dockerenv` / env vars / `/proc/self/cgroup`).
- **New endpoint `POST /api/plugins/npm/detect-layout`** — accepts any anchor path (NPM root, `data/`, or `logs/`) and returns `{ dataPath, logsPath, dbPath, logsFound, dbFound }`. Admin-only, returns the same `{ success, result }` envelope.
- **New endpoint `GET /api/plugins/npm/domain-map`** — reads NPM's `proxy_host` table (via the plugin's `basePath` → derived DB path) and returns `{ [id]: domain }`. Used by the log viewer + file selector.
- **`server/plugins/fail2ban/Fail2banPlugin.ts` — `/tops/domains` response** — each `topDomains` entry now carries `files: { path, name, kind: 'access' | 'error' }[]` listing the logs actually scanned (access) + companion files (error).
- **`src/components/log-viewer/LogFilters.tsx`** — new `hideSearch` prop to render the component without the search input. HTTP Code / Method filters moved from the bottom "Expanded Filters" section into the top inline row so they align with the stats badges.
- **`src/components/log-viewer/LogTable.tsx`** — new `onRemoveIpFromFilter` + `excludedIpsSet` props. Search input rendered inline in the pagination bar. Stats bar `py-3` → `pt-0 pb-2` (removes the unwanted top margin). Cell inner-wrapper gets `className="log-cell-scroll"` for the slim scrollbar.
- **`src/components/log-viewer/IpContextMenu.tsx`** — new `isExcluded` + `onUnexclude` props. Renders "Remove from excluded list" with a green `ShieldCheck` icon when the IP is already in the exclude list.
- **`src/pages/LogViewerPage.tsx`** — new `handleRemoveIpFromFilter` (no confirmation modal, direct DB update). New `hiddenUniqueIpCount` (Set-based) memo used for the badge label; `hiddenByIpCount` now powers only the tooltip.
- **`src/pages/fail2ban/DomainInitial.tsx`** — `alt={domain}` → `alt=""`. Prevents the domain text from visibly duplicating when the favicon URL fails to load (the `title=` still provides the a11y label).
- **`src/index.css`** — new `.log-cell-scroll` utility: `scrollbar-width: thin` (Firefox) + `::-webkit-scrollbar { height: 4px }` (Chromium). Cells with `overflow-x: auto` no longer add scrollbar height to the row.
- **i18n** — new keys in both `en.json` and `fr.json`: `excludedIpsSeparators`, `removeIpFromFilterTitle/Message/Confirm`, `ipMenu.unexclude`. `ipFilterBadgeHidden` + `ipFilterBadgeAll` rewritten to reflect unique-IP semantics (`"42 IP exclues"` instead of `"Filtrées: 42"`).

---

## [0.9.0] - 2026-04-18

### For users

- **Page rename: `Stats Logs` → `LogAnalytics`** — the URL changes from `/goaccess` to `/log-analytics`. Old bookmarks will land on the dashboard. The page no longer carries the `GoAccess` naming since it never used the external GoAccess binary (pure custom React + backend aggregator).
- **LogAnalytics Graphs tab — 2 new fixed 12-month charts** — "Request heatmap" (calendar, GitHub-contributions style) and "Traffic by day of week" now always show the last 12 months, independent of the period selector at the top. Cells in the calendar heatmap auto-resize to fit your screen width (no more horizontal scroll). A `12 MOIS` badge flags these charts so you know they ignore the selector.
- **Hour × Day heatmap — also fixed 12-month** (with `SEMAINE` toggle for last-7-days live view). Always filled with data if logs go back at least a year.
- **Peak Hours chart — now works on 7d / 30d periods** — previously showed a single bar at midnight on those ranges because the timeline bucket was `day` and the chart extracted hours from day-level labels. A dedicated hour-of-day aggregation is now computed server-side.
- **Toggle `24H LIVE` on Peak Hours and Day-of-Week charts** — instantly swap to the last-24h slice (derived from the same 12-month fetch, no extra round-trip). Badges show `LIVE 24H` / `LIVE SEMAINE` when active.
- **HTTP Codes panel — more readable when values span orders of magnitude** — when one code (e.g. 200 with 200k hits) dwarfs others (e.g. 500 with 100 hits), bars now use a square-root scale so the small ones remain visible. Hit/visitor counts are moved outside the colored bar so they're always readable, even on tiny bars. A discreet `√` badge indicates when the adaptive scale is active.
- **Dashboard log search — finds recent IPs again** — the search was reading the first 5000 lines of each log file; on busy sites this missed everything after ~1 hour of traffic. Now tail-reads (last N lines, scaled with the chosen period: 10k / 50k / 200k / 500k) and auto-includes rotated `.gz` files for periods > 24h. Results now also show the plugin icon and — for Apache/NPM — the matched vhost/domain.
- **Dashboard log search — clear button (×)** inside the input, visible only when there's text.
- **LogAnalytics plugin selector — smarter** — auto-selects the first enabled log-source plugin if the current one is disabled. The "All" label now lists actually-enabled plugins (e.g. `Tous (NPM)` instead of the hard-coded `Tous (NPM + Apache)`).
- **Log search is ~3-5× faster on large setups** — plugins now scan in parallel and Fail2ban ban lookups go through an indexed SQL WHERE (instead of loading 50 000 rows and filtering in JS).

### Technical

- **URL / routing** — `pathToPage()` now matches `/log-analytics` _before_ `/log` (prefix collision bug — `/log-analytics`.startsWith(`/log`) was eating it and routing to the log-viewer page).
- **New endpoint `GET /api/log-viewer/analytics/calendar`** — returns 365-day day-bucket data + 7×24 hour-day grid + last-24h slice + last-7d hour-day grid in a single pass. Forces `includeCompressed=true` to include rotated `.gz` files. Uses `{ success, result }` envelope (with `{ ok: false, error }` on failure, not bare 500).
- **`server/services/logAnalyticsService.ts`** — `collectParsedEntries()` now uses `logReaderService.readLastLines()` + per-line `parseLogLine()` instead of `parseLogFile({fromLine:0})` (was reading from the wrong end of the file). Per-file tail cap scales with the requested period: 10k / 50k / 200k / 500k. `getCalendarAnalytics()` aggregates `fullHourDayGrid`, `live7dHourDayGrid`, `live24hHourOfDay`, `live24hDayOfWeek` in a single loop over entries (was 7 separate passes). `computeCalendarStats` split into `summarizeBuckets` + `emptyCalendarStats` + `dayOfWeekIdx` helpers (cognitive complexity 17 → ~8).
- **`server/services/logSearchService.ts`** — plugins run in parallel via `Promise.all`. Fail2ban literal queries use `WHERE ip LIKE ? OR jail LIKE ? LIMIT 50000` (was a full 50k scan in JS). Per-plugin config cached once per search. Extracted `buildTestFn`, `searchFail2ban`, `resolveFilesForPlugin`, `searchOneFile`, `searchLogSourcePlugin`, `resolveTargetPlugins`. New `LogSearchMatch.domain` optional field populated via the plugin's own `parseLogLine()` for Apache vhost / NPM host.
- **`server/plugins/fail2ban/Fail2banPlugin.ts`** — regex construction in the `failregex` test endpoint now uses `compileSafeRegex()` (rejects ReDoS via `safe-regex2`) and is compiled once per pattern instead of once per line × pattern. `[0-9]` → `\d` for conciseness (CodeQL S6353).
- **`src/pages/LogAnalyticsPage.tsx`** — renamed from `GoAccessStyleStatsPage.tsx`. `fetchAnalytics` complexity 23 → ~12 via extracted `resetAnalyticsState` helper (was duplicated across 3 branches) + module-level `resolveDateRange` + `bucketForCustomRange`. Component badges (`SectionHeading`, `SourceBadge`, `PeriodBadge`, `FixedWindowBadge`, `LiveToggle`) moved out of the parent component (no more re-creation on every render). New `useEffect` that auto-selects a valid plugin when the current one becomes disabled. `TimeRangeKey` + `BucketKey` type aliases extracted. Calendar fetch uses `api.get` with the shared envelope (was raw `fetch`).
- **`src/components/widgets/HeatmapChart.tsx`** — `ResizeObserver` → dynamic cell size (clamp 4-14 px) so the 12-month grid fits any container width. rAF-coalesced updates + 2 px threshold to avoid re-render storms during window drag. `onMouseMove` callback chain unnested from 5 levels deep to 3 (extracted `cellFill` / `buildCellTooltip` / `renderCell` helpers).
- **`src/components/widgets/DualBarChart.tsx`** — single-pass `useMemo` computing scale + totals + `useSqrtScale` (was recomputed on every hover). Count/visitors text rendered outside the colored bar with a minimum text-column width, so the number stays readable even at 1 px bar width.
- **i18n** — entire `goaccessStats.*` namespace (~100 keys) renamed to `logAnalytics.*` in `fr.json` and `en.json`. `pluginAll` reduced to just `"Tous"` / `"All"` (the dynamic `(NPM + Apache)` suffix is now computed client-side from the actually-enabled plugins). Added `common.clear`.
- **`Doc_Dev/` cleanup** — removed 24 obsolete documents (legacy ViewerLog era: Freebox / UniFi / network-scan / MAC-vendor / dated audit snapshots / cursor chat dumps / port-drift docs superseded by current ones). 13 remaining docs updated for the current project naming (viewerlog → logviewr) and ports (3003/5173 → 3005/5175).

---

## [0.8.56] - 2026-04-17

### For users

- **Log table layout overhaul** — columns now pack tightly on the left based on content, the last column absorbs any remaining horizontal space (no more dead gap on the right). Long cells (URL, user-agent, message…) get a cap that scales with your screen resolution (`clamp()`), and content that still overflows scrolls **inside the cell** — no text is ever cut or wrapped onto multiple lines. Denser vertical padding (`py-1.5`) and subtle zebra striping for easier scanning.
- **Fail2ban → Jails → Events: unbans now visible** — 1551 unban events were already stored in DB but never surfaced (the API query returned only bans). Each ban with a recorded `unban_at` is now rendered as a separate `🔓 unban` row, sortable and filterable like bans.
- **Fail2ban → Jails → Events: "tentatives" filter now works** — the regex parsing `fail2ban.log` `Found` lines was matching the PID bracket instead of the jail bracket → always 0 results. Fixed. Tentatives are fetched once on load (for the badge count) and re-used from cache when you click the filter.
- **Fail2ban left menu: IPTables / IPSet tooltips are reactive** — orange "required NET_ADMIN" warning was shown even when access was working fine. Now probes the endpoint on mount: green "✓ Accessible" when OK, orange warning only when actually inaccessible.
- **Fail2ban: fix orphan background jobs after disabling the plugin** — disabling the plugin in the UI left the 60s sync timer and the 6h blocklist auto-refresh running. Added a proper `stop()` that clears both.

### Technical

- **`src/components/log-viewer/LogTable.tsx`** — dropped the `COLUMN_WIDTHS` px-map + `colgroup` absorbing hack. Table now uses `table-auto` + `w-full`; every cell gets `width: 1px` (content-hug) via tbody td style, last column is `auto` (absorber). Long-text columns (`message`, `url`, `useragent`, `referer`, `tag`) have a `clamp(min, vw, max)` max-width on an inner wrapper div (not the td — table-layout:auto ignores max-width on td) that triggers `overflow-x: auto` when content exceeds the cap. Module-level style constants + memoized per-column wrapper style so cell render doesn't allocate a new `CSSProperties` object on every row.
- **`server/plugins/fail2ban/Fail2banPlugin.ts`** — added `stop()` override that stops `syncService` and `blocklistService.stopAutoRefresh()`. `/audit` SELECT now returns `unban_at`. New `GET /audit/attempts?days=&limit=` endpoint that parses `fail2ban.log` Found lines (cached 30 s, bounded to 50 k lines of tail). Shared `parseFoundLines()` helper between `/audit/attempts` and `/failing-ips` (the 2 endpoints had duplicate regex + parse loops).
- **Fix: regex in `/failing-ips` and `/audit/attempts`** — previous regex `\s+\S+\s+\[(...)\]\s+Found` captured `[PID]` (first bracket) but PID is followed by `:` not `Found`, so the match always failed. Replaced with `.*?\[(...)\]\s+Found` non-greedy to skip past the PID bracket and land on the jail bracket.
- **`src/pages/fail2ban/TabJails.tsx`** — new `expandedBans` useMemo synthesizes `{eventType: 'ban'|'unban'}` rows from `BanEntry.unban_at`. Lazy fetch of `/audit/attempts` on mount (for the badge count); cached 30 s in the same `_cache` store as bans. Type column rendered from explicit `eventType`, no longer guessed from `bantime`/`failures`.
- **`src/pages/Fail2banPage.tsx`** — new `fwOk` state probes `/iptables` + `/ipset/info` on mount. Extracted `fwAccessLine(ok)` helper to remove near-duplicate tooltip JSX for the iptables/ipset nav items.
- **`src/pages/fail2ban/types.ts`** — `BanEntry.unban_at` added (nullable unix seconds). New `AttemptEntry` type for the tentatives endpoint response.

---

## [0.8.55] - 2026-04-16

### For users

- **Fix Apache/Nginx log timestamps shifted by your local TZ offset** — the container now defaults to `Europe/Paris` (was UTC); override via `TZ=...` in `.env`. Without this, `[Thu Apr 16 22:25 2026]` from Apache (written in host local time, no TZ info) was rendered as `17/04 00:25` (+2h shift, next day). Pull the new image and recreate the container to apply.
- **Fix oversized "Time" column on access logs** — on access logs (apache/nginx/npm) the `timestamp` column was inflated on wide screens because no column absorbed the leftover space. The widest text column now absorbs it (priority `message > userAgent > referer > url > last`), keeping `timestamp` at its declared 185 px.
- **Show all NPM log files** — `letsencrypt.log` (+ rotated `.1`…`.N`) and `fallback_http_*` / `fallback_stream_*` files were silently filtered out. Patterns broadened so they now appear in the file selector. Letsencrypt files are typed as `error` (certbot operation log).
- **Raw view: pagination at the top + far more visible at the bottom** — added prev/next/first/last controls in the top header and restyled the bottom bar (cyan accent, shadow, brighter counter). Useful when a file has many pages — easier to jump to the end.

### Technical

- **`Dockerfile`** — added `tzdata` package to the runtime stage so `TZ=Europe/Paris` (etc.) is actually honored; without it Alpine knows only UTC.
- **`docker-compose.yml` / `docker-compose.fail2ban.yml` / `docker-compose.local.yml`** — added `TZ: ${TZ:-Europe/Paris}` env var.
- **`README.md`** — documented `TZ` in the env vars table.
- **`src/components/log-viewer/LogTable.tsx`** — colgroup now picks one absorbing column with `width: auto` so leftover space goes to that column instead of being distributed proportionally across all (which inflated `timestamp` under `table-fixed` + `w-full`). Global fix — applies to every plugin/logType.
- **`server/plugins/npm/NpmLogPlugin.ts`** — patterns broadened: `fallback_*.log*` (covers `_http_`, `_stream_` variants) and `letsencrypt*.log*` (covers `letsencrypt.log` + rotated). `determineLogType()` classifies `letsencrypt*` as `error`.
- **`src/pages/LogViewerPage.tsx`** — extracted `goToRawPage` + `rawPaginationControls` (« ← page X/Y → ») reused in top header and bottom bar (no JSX duplication).

---

## [0.8.54] - 2026-04-16

### For users

- **Fix Docker startup crash** — `docker compose up` failed with "Unable to find group" when fail2ban was not installed. The `FAIL2BAN_GID` (empty default) and fail2ban socket mount are now commented out by default.
- **Setup script auto-configures docker-compose.yml** — `setup-fail2ban-access.sh` now writes `FAIL2BAN_GID` to `.env` and uncomments fail2ban lines in `docker-compose.yml` automatically (no manual editing needed).
- **Renamed container** — `logviewr-dev` → `logviewr` (production name).

### Technical

- **`docker-compose.yml`** — `FAIL2BAN_GID` group_add and socket mount commented by default; container renamed.
- **`scripts/setup-fail2ban-access.sh`** — section 7 rewritten: auto-patches `.env` + `docker-compose.yml`, idempotent, respects `--check` mode.
- **`README.md` / `README.fr.md`** — installation steps reordered (`.env` + compose first, then optional fail2ban script), added wget alternative.

---

## [0.8.53] - 2026-04-15

### Technical

- **SonarCloud cleanup (~60 issues)** - sanitize log injection in API client, replace regex with string literals in `replaceAll`, add `role`/`tabIndex`/`onKeyDown` accessibility on interactive elements, associate form labels with controls via `htmlFor`/`id`, fix identical conditional branches, fix async Promise executor in MqttService, use `Number.isFinite`/`codePointAt` over globals, add `tabIndex={-1}` on `aria-hidden` canvas elements. Files: `client.ts`, `AnimatedBackground.tsx`, `ExporterSection.tsx`, `ThemeSection.tsx`, `PluginsManagementSection.tsx`, `SettingsSection.tsx`, `Header.tsx`, `DownloadDetails.tsx`, `LogsManagementSection.tsx`, `GrokPatterns.ts`, `HostSystemLogPlugin.ts`, `WebhookService.ts`, `MqttService.ts`, `metricsService.ts`, `updates.ts`, `index.ts`, `Fail2banPlugin.ts`.

---

## [0.8.52] - 2026-04-15

### For users

> Fixes rate limiting that blocked the UI after navigating between tabs, and stops the sync-status banner from polling every 2 seconds permanently.

- **Fix 429 rate limit blocking UI** - rate limit increased from 60 to 300 requests/min for fail2ban routes. Navigating between tabs no longer causes "Too Many Requests" errors.
- **Fix sync-status polling storm** - the sync progress banner now polls every 30s when idle (was 2s permanently), speeding up to 2s only during active sync.
- **Docker local build** - `docker-compose.local.yml` now mirrors production with MODE A/B comments, `security_opt`, and optional volume mounts.

### Technical

- **`server/plugins/fail2ban/Fail2banPlugin.ts`** - rate limiter raised from 60 to 300 req/min per IP.
- **`src/pages/fail2ban/SyncProgressBanner.tsx`** - adaptive polling: 30s idle, 2s during sync. Removed `visible` from useEffect deps to prevent interval re-creation loops.
- **`docker-compose.local.yml`** - added MODE B (network_mode: host + NET_ADMIN) commented, `security_opt`, optional VACUUM/config bind mounts.

---

## [0.8.51] - 2026-04-15

### For users

> Fixes fail2ban socket saturation that caused all tabs to fail after ~220 seconds, requiring a Docker restart.

- **Fix fail2ban socket crash** - all fail2ban-client commands are now rate-limited to 3 concurrent executions max, preventing socket saturation from parallel polling.
- **Status cache extended** - `/status` endpoint cache increased from 8s to 15s to reduce redundant fail2ban-client calls.

### Technical

- **`server/plugins/fail2ban/Fail2banClientExec.ts`** - added `Semaphore` class limiting concurrent `execFile` calls to 3. All `fail2ban-client` invocations now queue through the semaphore instead of running unbounded in parallel.
- **`server/plugins/fail2ban/Fail2banPlugin.ts`** - `/status` route cache TTL increased from 8s to 15s.

---

## [0.8.50] - 2026-04-15

### For users

> Live map now shows your server position with a green pulsing marker, attack arcs stay visible longer, and replay works smoothly with animated panning.

- **Server marker on live map** - green pulsing dot shows your server's location with a "Your server" popup on click.
- **Attack arcs stay visible** - arcs now remain visible at 35% opacity after animation (were disappearing completely after 4s).
- **Smooth replay** - clicking an event now uses animated panning (`flyToBounds`) instead of instant jump, with arc drawn after pan completes.

### Technical

- **`TabMap.tsx`** - added `serverMarkerRef` + `addServerMarker()` with `f2b-server-pulse` CSS animation. Changed `fitBounds` to `flyToBounds` with 1.2s duration in `replayEvent`. Attack-fly animation ends at `opacity: 0.35` instead of `0`. Server marker lifecycle tied to live mode toggle.

---

## [0.8.49] - 2026-04-15

### For users

> Security hardening: revoked JWT tokens now survive container restarts, WebSocket connections are rate-limited, and SonarCloud accessibility issues are fixed.

- **JWT revocation persists across restarts** - logging out or banning a user now permanently invalidates their token, even if the container is restarted.
- **WebSocket rate limiting** - protection against message flooding on WebSocket connections (60 msgs / 10s window).

### Technical

- **`server/database/connection.ts`** - added `revoked_tokens` table (token TEXT PK, expires_at INTEGER).
- **`server/services/authService.ts`** - `revokeToken()` now persists to SQLite. Added `loadRevokedTokens()` on startup. `cleanupRevokedTokens()` cleans both memory and database.
- **`server/services/logsWebSocket.ts`** - per-connection rate limiter (60 msgs / 10s), closes with code 4429 on exceed.
- **`src/pages/fail2ban/TabMap.tsx`** - fixed SonarCloud issues: added `role="button"` + `tabIndex` + `onKeyDown` for accessibility, added braces to conditional statements, extracted `mergeLiveEvents()` to reduce nesting depth.

---

## [0.8.48] - 2026-04-15

### For users

> Fail2ban navigation reorganized, NFTables merged into IPTables with sub-tabs, blocklist tab fixed, and live map attacks are now visible much longer with replay support.

- **Blocklist tab fix** - clicking the Blocklists tab now correctly shows blocklists instead of jails.
- **NFTables merged into IPTables** - the IPTables tab now has sub-tabs (IPTables / NFTables) instead of two separate top-level tabs.
- **Navigation reorganized** - Fail2ban category now contains only core views (Jails, Filters, Actions). New "Analysis" category for Tracker, Map, Stats. Ban Manager moved to "Firewall" category alongside IPTables, IPSet, and Blocklists.
- **Live map attack arcs last longer** - attack arcs now stay visible for 10 seconds (was 2.7s), pulsing dots for 15 seconds (was 6s), with a slower animation for better visibility.
- **Replay attacks on map** - click any event in the live sidebar to replay its attack arc. A "Replay last attack" button appears at the top of the sidebar.
- **Live mode pre-loads recent bans** - activating live mode immediately loads the 10 most recent bans from the database, so the list is never empty.

### Technical

- **`Fail2banPage.tsx`** - removed `nftables` from `NAV_GROUPS`, `VALID_TABS`, `TabId` type, and tooltip map. Added `blocklists` to `VALID_TABS`. Reorganized nav groups into 4 categories (Fail2ban, Analysis, Firewall, Tools). Removed unused `Server` icon import.
- **`TabIPTables.tsx`** - renamed main component to `IPTablesContent`, added `TabNFTables` import and sub-tab selector with `FirewallSubTab` type.
- **`TabMap.tsx`** - increased arc timeout (2.7s to 10s), dot timeout (6s to 15s), CSS animation (2.5s to 4s). Added `replayEvent()` with `fitBounds`. Pre-loads last 10 bans on live mode activation. Sidebar events are clickable for replay.
- **`types.ts`** - removed `nftables` from `TabId` union.
- **`en.json` / `fr.json`** - added `fail2ban.tabs.analysis` key.

---

## [0.8.45] - 2026-04-13

### For users

> Badges in the log viewer are now visually distinct per column - each column type has its own color palette and shape, making logs easier to scan at a glance.

- **Distinct badge styles per column** - Method (solid filled), Status (bordered, 3xx now violet), Level (8 severity shades), Response Time (teal for fast), Size (outline only), Gzip (minimal flat), Upstream (purple bordered).
- **IP vs Username differentiation** - IP badges use cool tones (blue/cyan/indigo) with solid dark fill; Username badges use warm tones (orange/pink/amber) with left-border accent. No more identical colors.
- **Hostname badges** - pastel tones with dashed border, visually distinct from both IP and Username.
- **Timestamp day/night cycle** - timestamps now show a subtle dark-to-slate-blue gradient matching time of day (near-black at night, faded blue at noon), replacing the previous vivid rainbow colors.

### Technical

- **`src/utils/badgeColors.ts`** - rewritten: IP restricted to hue 170-270 (cool), Username to hue 0-60/320-360 (warm) with left-border style, Hostname pastel with dashed border, Timestamp uses single neutral hue (220) with lightness 11-48% day/night cycle.
- **`src/components/log-viewer/LogBadge.tsx`** - rewritten with inline styles per type instead of shared Badge variants: solid methods, bordered status codes, teal response time, outline sizes, minimal gzip.
- **`src/components/log-viewer/LogTable.tsx`** - cleaned unused color function imports, updated user/hostname badge classNames to match new style system.

---

## [0.8.44] - 2026-04-13

### For users

> Click any IP in the log viewer → "Details" now shows full network information (WHOIS, geolocation, hostname, known provider) - and if fail2ban is active, also ban status, history, and actions.

- **IP detail modal from LogViewer** - now displays geo (country, city, flag), WHOIS (org, ASN, CIDR, netname), reverse DNS hostname, and known cloud provider detection for any IP address.
- **Fail2ban integration in LogViewer** - when fail2ban plugin is enabled, the IP detail modal also shows ban status, jail info, timeline, actions (ban/unban), and source log activity.
- **Fail2ban activation fix** - the plugin toggle in Settings was stuck (deadlock: test required enabled, enable required test). Now works in both Docker and dev mode.

### Technical

- **`server/services/ipLookupService.ts`** - new shared service: `runWhois`, `reverseDns`, `fetchGeo`, `checkKnownProvider`, `lookupIp` extracted from Fail2banPlugin to avoid duplication.
- **`server/routes/ipLookup.ts`** - new route `GET /api/ip/:ip/lookup` with rate limiting, independent of fail2ban plugin.
- **`server/plugins/fail2ban/Fail2banPlugin.ts`** - `testConnection()` no longer requires `isEnabled()`, fixing the activation deadlock; imports shared IP lookup functions; added direct DB fallback when reader not yet initialized.
- **`src/pages/fail2ban/IpModal.tsx`** - hybrid mode: always fetches generic IP lookup, attempts fail2ban endpoints gracefully; sections auto-hide when fail2ban is unavailable.

---

## [0.8.43] - 2026-04-12

### Technical

- **`src/components/log-viewer/LogTable.tsx`** - Level/severity column widths increased from 56px to 72px to fix missing right padding on badge text.

---

## [0.8.42] - 2026-04-12

### Technical

- **`src/components/log-viewer/LogTable.tsx`** - IP column widths increased from 114px to 145px (`ip`, `ipaddress`, `clientip`, `remoteip`) to accommodate ShieldAlert banned-IP icon without overflowing into the next column.
- **`src/components/ui/Badge.tsx`** - Badge background opacity increased from 10% to 30% and text colors lightened (`text-*-400` to `text-*-300`) for better readability on dark backgrounds.

---

## [0.8.41] - 2026-04-12

### For users

> Right-click any IP in the log viewer to exclude it from results or ban it via fail2ban.

- **IP context menu** - Click any IP address in log tables to open a menu with "Exclude from logs" and "Ban with fail2ban" options.
- **Ban IP modal** - Select a jail, see if the IP is already banned, and ban directly from the log viewer.
- **Banned IP indicator** - A red shield icon appears next to IPs currently banned by fail2ban.

---

### Technical

- **`src/components/log-viewer/IpContextMenu.tsx`** - New dropdown component on IP cell click (Exclude / Ban).
- **`src/components/log-viewer/BanIpModal.tsx`** - Modal with jail selector, already-banned detection, inline fail2ban palette.
- **`src/components/log-viewer/LogTable.tsx`** - ShieldAlert icon on banned IPs, `bannedIpsMap` prop, IP cell click handler.
- **`src/pages/LogViewerPage.tsx`** - Fetches banned IPs map from `/api/plugins/fail2ban/status` on mount.
- **Code quality (SonarCloud)** - `ParserUtils.ts` extraction, regex backtracking elimination, rate limiting on `/api/logs` (CodeQL), a11y keyboard listeners, `node:` prefix on built-in imports.

---

## [0.8.40] - 2026-04-10

### For users

> Code quality & security hardening - no visible changes, same features.

- **Security audit clean** - All SonarCloud security issues resolved (was D, now A). All CodeQL alerts resolved.
- **Reliability improvements** - 500+ code modernizations (ES2015+ methods) reducing reliability issues by 63%.

---

### Technical

- **SonarCloud security hotspots** - Regex DoS fix in ApacheParser (split instead of backtracking regex), HTTPS for blocklist URLs, `crypto.randomBytes()` replacing `Math.random()`.
- **CodeQL fixes** - `safe-regex2` for user-controlled regex validation, `express-rate-limit` on user routes, `globToRegex` utility with full regex escaping (replaces 8 duplicated inline implementations).
- **ES2015+ migration** - `parseInt`→`Number.parseInt`, `parseFloat`→`Number.parseFloat`, `isNaN`→`Number.isNaN`, `.replace(/g)`→`.replaceAll(/g)` across 77 files.
- **Code deduplication** - `shouldExcludeByFilters()` and `ExcludeFilters` type extracted to BasePlugin, `globToLogRegex()` utility for rotation-aware log matching. Net -200 lines removed from plugin files.
- **Version script** - `sonar-project.properties` added as 7th versioned file in `update-version.sh`.

---

## [0.8.39] - 2026-04-10

### For users

> Security hardening based on SonarCloud hotspot review - no functional changes.

- **Regex DoS fix** - Apache log parser no longer uses a backtracking-vulnerable regex; replaced with linear-time string splitting.
- **HTTPS blocklist** - BruteForceBlocker blocklist now fetched over HTTPS instead of plain HTTP.

---

### Technical

- **`server/plugins/apache/ApacheParser.ts`** - Replaced `(.+?)\s+(\S+)$` regex in `parseRequest()` with `split(/\s+/)` to eliminate super-linear backtracking risk (SonarCloud S5852).
- **`server/plugins/fail2ban/BlocklistService.ts`** - Upgraded `danger.rulez.sk` URLs from `http://` to `https://` (SonarCloud S5332).
- **`server/plugins/notification/NotificationService.ts`** - Replaced `Math.random()` with `crypto.randomBytes()` for notification IDs (SonarCloud S2245).
- **`server/services/MqttService.ts`** - Replaced `Math.random()` with `crypto.randomBytes()` for MQTT client IDs (SonarCloud S2245).

---

## [0.8.38] - 2026-04-09

### For users

> Navigation now uses clean URLs - bookmarkable, refreshable, and tracked by Rybbit analytics.

- **Clean URL navigation** - Pages now use proper URLs (`/fail2ban/stats`, `/settings/security/users`, `/log/nginx?file=...`) instead of hash fragments (`#fail2ban/stats`). Refreshing the browser keeps you on the same page and tab.
- **Rybbit analytics** - Opt-in pageview tracking via self-hosted Rybbit (Umami clone). Each page and tab is tracked individually. Disabled by default - requires `VITE_ANALYTICS_HOST` and `VITE_ANALYTICS_SITE_ID` in `.env`.
- **Favicon** - Browser tab now shows the LogviewR icon instead of a 404.

---

### Technical

#### Frontend

- **React Router migration** - Replaced hash-based navigation (`window.location.hash` + `parseHashNav()`) with `react-router-dom` v7 (`BrowserRouter`, `useLocation`, `useNavigate`). `currentPage` derived from `location.pathname` via `pathToPage()` helper. All `setCurrentPage()` calls replaced with `navigate()`.
- **`src/App.tsx`** - Removed 165 lines: `parseHashNav()`, `HashNav` type, `VALID_FAIL2BAN_TABS`, `isSafeFilePath()`, hash sync useEffects, `hashchange` listener, sessionStorage deep link stashing. Added `pageToPath()`/`pathToPage()` helpers, URL-derived state via `useMemo`.
- **`src/pages/Fail2banPage.tsx`** - Tab derived from `useLocation().pathname.split('/')[2]` with `VALID_TABS` validation. `setTab()` wrapped in `useCallback` calling `navigate()`.
- **`src/pages/SettingsPage.tsx`** - Tab/subtab derived from `useLocation().pathname.split('/')`. Removed hash sync useEffect and `#admin` hash check.
- **`src/main.tsx`** - Wrapped `<App>` with `<BrowserRouter>`. Added Rybbit script tag injection (opt-in, `disableSessionReplay=true`).
- **`src/components/widgets/LargestFilesCard.tsx`** - Converted last hash link to Router URL.
- **`index.html`** - Added `<link rel="icon">` pointing to existing SVG favicon.

#### Backend

- **`server/index.ts`** - Added `https://way.myoueb.fr` to CSP `script-src` and `connect-src` for Rybbit analytics. SPA fallback already existed.

---

## [0.8.37] - 2026-04-08

### For users

- **Update check - clearer error** - When GitHub API rate limit is hit, the error now says so instead of the misleading "Package not found". Suggests setting `GITHUB_TOKEN` in `.env` for higher limits (5000 req/h vs 60).

---

### Technical

- **`server/routes/updates.ts`** - Method 2 (packages API) now checks `x-ratelimit-remaining` header on 401/403 and returns a specific rate-limit message instead of generic "requires authentication".

---

## [0.8.36] - 2026-04-08

### For users

- **Favicons restored** - Domain favicons (DuckDuckGo, Google) were blocked by the new CSP header added in v0.8.34. Now allowed.

---

### Technical

- **CSP fix** - Added `icons.duckduckgo.com` and `www.google.com` to `img-src` directive.
- **OpenSSF Scorecard** - Added workflow (weekly scan), badge on both READMEs.
- **CodeQL badge** - Fixed URL for dynamic default setup (uses workflow ID).
- **Docker Build badge** - Added to both READMEs.

---

## [0.8.35] - 2026-04-08

### For users

> Dependency cleanup and GitHub CodeQL security alerts resolved - no UI changes.

- **Zero vulnerabilities** - all npm audit and GitHub Dependabot/CodeQL alerts resolved.
- **Lighter install** - removed vitest (27 packages), unused dependencies, cleaned devDependencies.

---

### Technical

#### Dependencies

- **Removed vitest** - tests migrated to Node.js built-in `node:test` runner (zero dependency, 12 tests pass).
- **Removed `brace-expansion`** (unused direct dep), stale npm overrides (tough-cookie, esbuild, minimatch).
- **Moved to devDependencies**: `concurrently`, `cross-env`, `@types/leaflet`, `@types/leaflet.markercluster`.
- Deleted `vitest.config.ts` and test setup file.

#### CodeQL fixes (30 alerts → 0)

- **Regex injection** - added ReDoS validation (length cap, nested quantifier rejection) before all user-supplied `new RegExp()` calls in logSearchService, Fail2banPlugin, and log-viewer.
- **Rate limiting** - added per-IP rate limiter (60 req/min) on all fail2ban plugin routes via `router.use()`, plus explicit rate limits on `GET /me` (30/min) and `GET /security-status` (10/min).
- **ReDoS** - rewrote IPv6 regex in regexGeneratorService to avoid polynomial backtracking; added line length cap (4096) in Fail2banPlugin config parser.
- **CORS** - DB config fallback now defaults to `false` (same-origin) instead of `true` (wildcard).
- **URL substring** - `IpModal.tsx` bot detection uses `endsWith('.msn.com')` instead of `includes('msn.com')`.

#### Other

- **`.gitignore`** - consolidated all AI/dev tool patterns (Copilot, Gemini, Aider, Bolt, Codeium, etc.), removed duplicates.
- **GitHub repo** - added 15 SEO topics, disabled unused Projects tab.

---

## [0.8.34] - 2026-04-08

### For users

> Security hardening release - no UI changes, no new features.

- **JWT security** - Tokens are now pinned to HS256 algorithm, preventing `alg: "none"` bypass attacks.
- **Logout endpoint** - `POST /api/users/logout` now revokes the current token server-side (previously only cleared localStorage).
- **Security headers** - Added HSTS (production) and Content-Security-Policy to all responses.
- **Login rate limiting** - Login endpoint now has a 10 req/min rate limit as defense-in-depth.
- **Webhook URL validation** - Webhook URLs are now checked against private/internal IP ranges (SSRF protection).

---

### Technical

#### Backend - Security fixes

- **`authService.ts`** - `jwt.verify()` now uses `{ algorithms: ['HS256'] }` to prevent algorithm confusion attacks. `jwt.sign()` also explicitly pins `algorithm: 'HS256'`. Added in-memory token blacklist with periodic cleanup (10 min interval) for logout/revocation.
- **`users.ts`** - Added `POST /logout` route that calls `authService.revokeToken()`. Added `rateLimit(10, 60_000)` to `POST /login`.
- **`index.ts`** - Added `Strict-Transport-Security` (production only) and `Content-Security-Policy` headers. CSP allows Leaflet tiles (`*.basemaps.cartocdn.com`, `*.tile.openstreetmap.org`), GitHub API, WebSocket, and inline styles/scripts.
- **`system.ts`** - `GET /security-status` now requires authentication (was public, disclosed whether JWT secret was default).
- **`log-viewer.ts`** - `validatePathSafe()` now also blocks null bytes. Added path validation to `read-direct` and `read-raw` endpoints. User-supplied regex patterns are rejected if they contain nested quantifiers (ReDoS) or exceed 500 chars.
- **`notifications.ts`** - Added `validateWebhookUrl()` that blocks localhost, private IPs (10.x, 172.16-31.x, 192.168.x), and cloud metadata (169.254.x) for SSRF protection.
- **`systemServer.ts`** - Quoted `HOST_ROOT_PATH` in `chroot` shell commands to prevent injection with special characters.

#### Dependencies

- **Vite** updated from 6.2.0 → 6.4.2 (fixes GHSA-4w7w-66w2-5vf9 path traversal and GHSA-p9ff-h696-f583 arbitrary file read).

#### Other

- **`.gitignore`** - Added `CLAUDE.md`, `resume_claude*.txt`, `data-test/`, `.planning/`; removed tracked `resume_claude_last.txt`.

---

## [0.8.33] - 2026-04-06

### For users

> Removed a false version mismatch warning in the Fail2ban configuration panel.

- **Fail2ban config - version check removed** - The red "Version mismatch" warning (container vs host fail2ban versions) no longer appears. The check was a false alarm: the socket protocol is compatible across 1.0.x/1.1.x versions and everything works correctly.

---

### Technical

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- **Version check removed from `/check` endpoint** - Dropped the `version` entry from the `checks` object in the diagnostic route. Also removed the `versions()` call and the `versionInfo` variable from the ping block - they no longer serve any purpose.

---

## [0.8.32] - 2026-04-05

### For users

> Live attack map improvements: toast alerts on new bans, fixed live mode conflicts, and a cleaner IP details modal.

- **Live map - toast on new ban** - When Live mode is active on the map tab, each newly detected ban triggers a notification toast in the header so you know when to look at the map, even from another tab.
- **Live map - source buttons now always work** - Clicking "Bans actifs" or "Historique" while Live mode is on now switches the source and disables Live mode directly, without having to click Live first.
- **Live map - accurate status bar** - The "88 IPs on map" counter is replaced by "⚡ Mode Live" and a live event counter while Live mode is active. The geo-resolution progress badge is hidden during Live mode.
- **IP modal - Actions rapides redesigned** - Each action (Recidive, Débannir, IPSet) now has its own labelled block with full-width buttons. The IPSet select is on its own line, with Add/Remove side by side below. Feedback messages appear in a coloured banner.
- **IP modal - Blocklist header** - When the IP is not found in any active blocklist, the message moves to the card header and the body collapses. When the IP is detected, a warning icon appears in the header.

---

### Technical

#### Frontend - `src/pages/fail2ban/TabMap.tsx`

- **Toast on live events** - `pollLiveEvents` now calls `useNotificationStore.getState().addBan()` for each new event, reusing the existing ban toast TTL (10s).
- **Source buttons** - Removed `pointerEvents: none` / `opacity` dimming on the source toggle when Live mode is on. Both buttons call `setLiveMode(false)` alongside `setMapSource(...)`. Active button highlight also checks `!liveMode` so neither appears selected during Live.
- **Live mode header** - Title shows `"⚡ Mode Live"` instead of IP count. Geo-resolution progress badge conditionally hidden (`!liveMode`). New live event counter badge added.
- **Live mode marker bleed fix** - The `points` useEffect that populates cluster markers now early-returns when `liveMode` is true, preventing ban markers from reappearing after a background refresh cycle (~10–15 s).
- **Live loading spinner** - Fixed `transform-origin` mismatch: spinner SVG resized from 16×16 (cx=8) to 11×11 (cx=5.5) to match the existing `f2b-geo-spin` CSS `transform-origin: 5.5px 5.5px`.

#### Frontend - `src/pages/fail2ban/IpModal.tsx`

- **Actions rapides** - Replaced flat `label + row` layout with vertical blocks per action. Each block has an uppercase label, then full-width button(s) or `select + button` row. IPSet gets a full-width select then a two-column button row. `actionMsg` displayed in a tinted bordered banner.
- **Blocklist card** - When no hits: body hidden, "Non présente dans les blocklists actives" moved to `cardH` as italic grey trailing text, shield icon dimmed. When hits present: `AlertTriangle` icon added to header alongside the existing hit count badge.

## [0.8.31] - 2026-04-04

### For users

> The stats summary banner now shows IPs that are currently attempting connections (not yet banned) in the "En cours" section.

- **Failing IPs in "En cours"** - Red monospace chips appear for each IP that has generated `Found` log entries in the last 5 minutes but has not yet been banned. Each chip shows the IP address, the jail it was found in, and a ×N attempt count. A tooltip gives the full details. If more than 6 are active, the overflow is shown as "+N autres". The list refreshes every 20 seconds.

---

### Technical

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- **`GET /failing-ips`** - New endpoint: reads the last 2000 lines of `fail2ban.log` (via `readLogTail`), filters to entries within the past 5 minutes, parses `[<jail>] Found <ip>` lines, excludes IPs that are currently banned (cross-referenced against `f2b_events`), groups by `jail:ip`, returns sorted by most recent first. TTL cache: 15s.

#### Frontend - `src/pages/fail2ban/TabStats.tsx`

- **`StatsSummaryBanner`** - Added `failingIps` state + `useEffect` polling `/failing-ips` every 20s. The "En cours" row now renders up to 6 failing IP chips (red) alongside the existing jail-pressure badges. Overflow count shown as "+N autres".

## [0.8.30] - 2026-04-04

### For users

> Fix: the "Bans actifs" stat card in the État actuel panel is no longer smaller than its siblings.

- **Stat card alignment** - The "Bans actifs" card had a tooltip wrapper with `display: inline-flex` that caused it to shrink relative to the other three cards (Jails actifs, Échecs en cours, Total bans). All four cards now align uniformly.

---

### Technical

#### Frontend - `src/pages/fail2ban/TabStats.tsx`

- **`F2bTooltip` on Bans actifs** - Added `block` prop so the wrapper renders as `display: block` instead of `display: inline-flex`, matching plain `<div>` siblings in the `repeat(4,1fr)` grid.

## [0.8.29] - 2026-04-04

### For users

> The Fail2ban map gets a live attack mode with animated arcs, a monthly bar chart is added below each heatmap, and the map no longer double-scrolls in history mode.

- **Live attack mode** - A new "⚡ Live" toggle on the map activates real-time tracking. New bans are polled every 5 seconds. For each ban with a known geo location, an animated arc draws itself from the attacker's location toward your server, with an arrowhead at the tip. A double pulsing ring marks the source.
- **Live feed panel** - When live mode is on, a dedicated left panel lists incoming bans in real time: IP, jail, city, flag, attempt count, and time since ban. The most recent entries (< 10s) are highlighted in red.
- **Source buttons disabled in live mode** - The "Bans actifs" and "Historique" toggles and country filters are grayed out and non-clickable while live mode is on. Existing ban markers are cleared from the map; they are restored when live mode is turned off.
- **Monthly bar chart** - Each "Bans per hour" and "Attempts per hour" heatmap card now includes a bar chart by month (Jan–Déc) below the weekly grid. Hover a bar to see the exact count and share of total. Only shown when data exists for the period.
- **Map double-scroll fixed** - In history mode with many banned IPs, the map container no longer produces a second vertical scrollbar.

---

### Technical

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- **`GET /map/server-geo`** - Resolves the server's own public IP via `ip-api.com/json/` (no IP = caller's IP). Result cached in `f2b_ip_geo` with key `_server_geo_` for 24h. Falls back to Paris coordinates if resolution fails.
- **`GET /map/events?since=<ts>&limit=<n>`** - Returns recent ban events from `f2b_events` since the given Unix timestamp, joined with cached geo from `f2b_ip_geo`. Only events with known geo are returned (no network calls - keeps the endpoint fast). Used by the live mode poll.
- **Monthly heatmap data** - `/tops` now computes `heatmapMonth` and `heatmapFailedMonth` via `strftime('%m', timeofban, 'unixepoch')` GROUP BY queries. Included in both `phase=fast` and `phase=full` responses.

#### Frontend - `src/pages/fail2ban/TabMap.tsx`

- **`LiveEvent` interface** - New type for live attack events with embedded geo.
- **`liveMode` state** - Boolean toggle; when true starts polling `/map/events` every 5s via `setInterval`. Cleaned up on toggle-off (lines removed, interval cleared).
- **`drawAttackArc()`** - Creates `L.polyline` from source to server geo with `stroke-dasharray: 8 6` and CSS `f2b-attack-fly` animation (2.2s ease-out, fades out). Adds a pulsing `L.divIcon` marker at source. Both auto-removed after 3s.
- **`serverGeo` state** - Fetched once from `/map/server-geo` on first live activation; cached in React state for subsequent polls.
- **CSS keyframes** - `f2b-attack-fly` (stroke-dashoffset 300→0, opacity 0→0.9→0) and `f2b-pulse-ring` (scale 1→2.5, opacity fade) injected in the existing style block.
- **Left live panel** - 220px aside prepended to map row when `liveMode` is true. Shows scrollable event list with IP, jail, city, flag, attempts × count. Recent entries (< 10s) highlighted.
- **Double-scroll fix** - Added `overflow: hidden` to the outer `height: calc(100vh - 165px)` container.

#### Frontend - `src/pages/fail2ban/TabStats.tsx`

- **`TopsData`** - Added optional `heatmapMonth` and `heatmapFailedMonth` fields (`{ month: number; count: number }[]`).
- **`HeatmapSection`** - Added `monthKey` prop (`'heatmapMonth' | 'heatmapFailedMonth'`). Monthly bar chart rendered below weekly heatmap legend: 12 columns, hover tooltip, peak month outlined, hidden when all zeros.
- **`MONTHS_FR`** - `['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Jun', 'Jul', 'Aoû', 'Sep', 'Oct', 'Nov', 'Déc']`

## [0.8.28] - 2026-04-04

### For users

> The Fail2ban Stats tab now shows a smart summary banner at the top with a real-time security situation overview, total blocked IPs (fail2ban + IPSet), period comparison, and alerts for jails under pressure.

- **Stats summary banner** - A contextual banner appears at the top of the Stats tab. It shows: current security status based on live fail2ban bans only (Calm / Normal / Moderate / High), total IPs blocked combining fail2ban and IPSet, and active jail count.
- **IPSet framed as protection** - IPSet entries are now displayed as "X IPs blocked upstream" with a tooltip listing each set and explaining they are kernel-level filters applied before fail2ban - not a threat indicator. This prevents the banner from showing false "High activity" when blocklists are well populated.
- **Period comparison with trends** - The banner shows bans, unique IPs, and attempts for the selected period with ▲/▼/= trend badges compared to the previous equivalent period.
- **Jails under pressure** - Jails with `currentlyFailed > 0` are listed in orange with their attempt count. If `currentlyFailed ≥ maxretry − 1`, a "→ ban imminent" warning is shown.
- **Attempt trend alert** - If attempts increased vs the previous period, an orange alert badge appears with the delta and a tooltip explaining possible causes (service not covered by fail2ban, `maxretry` too high).

---

### Technical

#### Frontend - `src/pages/fail2ban/TabStats.tsx`

- **`StatsSummaryBanner`** - New component inserted between the `<h2>` title and `IpSetsSection`. Four rows: live status + protection totals; period stats with `TrendBadge`; active bans by jail + top domain; attempt pressure row.
- **`TrendBadge`** - Reuses the existing component (line ~676) with `curr`/`prev` props for all three period metrics (bans, unique IPs, attempts).
- **Status logic** - Based solely on `totalBanned` (fail2ban live count): 0 → Calm (green), 1–5 → Normal (blue), 6–20 → Moderate (orange), >20 → High (red). IPSet entry count no longer influences status.
- **IPSet fetch** - Reads from `_cache['ipset:info']` first (populated by `IpSetsSection`); falls back to `/api/plugins/fail2ban/ipset/info` on cold load. No duplicate network request.
- **`jailsUnderPressure`** - Derived from `jails.filter(j => j.currentlyFailed > 0)` sorted descending, top 4 shown.
- **`failuresDelta`** - Computed from `summary.totalFailures − prevSummary.totalFailures`; row 4 only renders when delta > 0 or jails have active failures.

## [0.8.27] - 2026-04-03

### For users

> The Fail2ban audit check now shows all failing components correctly, and the IPSet stats section is redesigned with shared colors across bars, pie chart, and history graph.

- **Audit fix** - The status badge in the "Fail2ban - Vérifications" panel now correctly reflects all checks. Previously it could show red while all visible rows were green, because the `fail2ban-client` binary check was counted but not displayed. The client check now appears as its own row.
- **IPSet bars - multi-column layout** - The bar list automatically switches from 1 to 2 to 3 columns (max) depending on how many sets are present (≤ 4 → 1 col, ≤ 8 → 2 cols, 9+ → 3 cols). Columns fill top-to-bottom so the largest sets are always in the first column.
- **IPSet - consistent colors** - Each IPSet now uses the same color across the bar list, the pie chart, and the historical line graph. Previously each view assigned colors independently.
- **IPSet pie - two-sided legend** - The pie chart legend is now split: largest sets on the left, smallest on the right, with the pie in the center. The history graph legend is sorted largest-first.
- **IPSet - empty sets hidden from graph** - IPSets with 0 current entries are no longer shown as lines in the historical chart.

---

### Technical

#### Frontend - `src/pages/fail2ban/TabAudit.tsx`

- **`checkF2b`** - Changed `allOk` from `Object.values(checks).every(c => c.ok)` to `res.result.ok` (uses the backend-computed field, avoiding spurious red from `version` and `dropin` keys not included in backend `allOk`).
- **`f2bChecks`** - Added `client` entry (fail2ban-client binary check) between `daemon` and `socket`, using `FileText` icon. Title badge and visible rows are now consistent.

#### Frontend - `src/pages/fail2ban/TabStats.tsx`

- **`IpSetsSection`** - `barSets` derived as `sets.filter(s => s.entries > 0)` for `maxEntries` calculation.
- **Bar grid** - Replaced `flex-direction: column` (fixed width 340 px) with CSS grid (`grid-auto-flow: column`, `grid-template-rows: repeat(ceil(n/cols), auto)`). Column count: 1 / 2 / 3 based on `sets.length`. `marginTop: .5rem` added.
- **`colorMap`** - `Record<string, string>` built from `slices` after pie computation; shared via prop to `HistChart` and used inline in bar rows. All three views now use the same color per ipset name.
- **`HistChart`** - Added `nonEmptyNames?: Set<string>` prop: filters `ipset_names` from backend to exclude sets with 0 current entries. Added `colorMap?: Record<string, string>` prop used for both line colors and legend colors. Legend sorted by `colorMap` key order (largest → smallest).
- **Pie layout** - Legend split into `leftSlices` (first half) and `rightSlices` (second half) with pie SVG centered between them. `alignItems: flex-start`, `marginTop: .5rem` on both legend columns, bottom padding removed from wrapper.

## [0.8.23] - 2026-04-03

### For users

> Activating a blocklist that contains your own IP now shows a warning instead of instantly locking you out.

- **Self-ban protection** - Before applying any blocklist to iptables, LogviewR checks whether your current IP is inside the list. If it is, a warning modal appears showing your IP and the list name, and the activation is blocked. You can still force-activate if you know what you are doing (e.g. you have physical or out-of-band access), but the accidental self-ban scenario is prevented by default.

---

### Technical

#### Backend - `server/plugins/fail2ban/BlocklistService.ts`

- **`enable(id, callerIp?, force?)`** - Signature extended with optional `callerIp` and `force` parameters. After the ipset is populated (refresh if needed), runs `ipset test <setname> <callerIp>`. Exit 0 (IP present) returns `{ ok: false, selfBan: true, error: "Votre IP (<ip>) est dans cette liste…" }` without touching iptables. Exit 1 (IP absent) falls through normally. `force: true` bypasses the check entirely. Return type extended with `selfBan?: boolean`.

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- **`POST /blocklists/toggle`** - Now accepts optional `force: boolean` in the request body. Extracts the caller IP from `req.ip ?? req.socket.remoteAddress`, strips the `::ffff:` IPv4-mapped prefix, and passes both to `enable()`.

#### Frontend - `src/pages/fail2ban/TabBlocklists.tsx`

- **`handleToggle(id, currentEnabled, force?)`** - Intercepts `selfBan: true` in the API response: extracts the IP from the error message via regex, reverts the `updating` spinner, and opens the warning modal instead of proceeding.
- **Self-ban warning modal** - Fixed overlay with danger border. Shows caller IP (orange) and list name. "Annuler" closes the modal; "Forcer l'activation" retries with `force: true`.

## [0.8.22] - 2026-04-03

### For users

> The Blocklists tab gets 11 new built-in lists with direction (IN/OUT) support, a compact card layout, and a force-reset button for stuck lists. The IP modal now shows which active blocklists contain a clicked IP. The IPSet tab gains a destroy button per set and a "FULL" indicator.

- **11 new built-in blocklists** - TOR Exit Nodes, BruteForceBlocker, Spamhaus DROP (CIDRs), CINS Army, Blocklist.de All, GreenSnow, Firehol Level 1 (CIDRs), Stopforumspam 7d, Russia CIDRs, China CIDRs. All disabled by default; source repository links shown on each card.
- **IN/OUT direction support** - Each blocklist targets either INPUT (inbound, default), OUTPUT (outbound), or both chains. An ⚠ badge appears on enabled outbound lists as a reminder.
- **Compact blocklist cards** - Cards are now a single horizontal row (toggle, name, count, age, direction badge, source link, refresh, delete) instead of tall stacked blocks. Errors appear inline below the row with a "🔄 Reset ipset" button.
- **Force-reset button** - When a list fails to load (e.g. after a kernel ipset conflict), a "🔄 Reset ipset" button appears. It removes iptables rules, destroys the corrupted ipset, and triggers a clean rebuild from scratch.
- **IP modal - blocklist membership** - Clicking an IP now shows a "Blocklists" card listing which active lists contain that IP (tested in O(1) via `ipset test`), with direction badge per list.
- **IPSet tab - destroy button** - Each set in the IPSet list panel now has a trash icon to permanently destroy it from the kernel. A "⚠ PLEIN" badge appears when a set is at 100% capacity.
- **Nav badges** - The Blocklists tab badge shows the number of active (enabled) lists. The IPSet tab badge shows the total number of kernel sets. Both update live.
- **Fix: update notification** - The update banner now shows the git commit title (e.g. "feat: … (v0.8.21)") when the GitHub release has no description, via a fallback to the tag's commit message.
- **Fix: ipset kernel limit guard** - Lists exceeding ~520 000 entries (hard kernel limit for hash:ip sets in most Docker environments) now fail early with a clear message instead of crashing mid-load and leaving orphaned temp sets.
- **Fix: settings page** - Clicking "Check for updates" no longer shows a duplicate toast when an update is already available (the header banner already signals it).

---

### Technical

#### Backend - `server/plugins/fail2ban/BlocklistService.ts`

- **`ListDirection` / `IpsetType` types** - `'in' | 'out' | 'both'` and `'hash:ip' | 'hash:net'`; added to `BuiltinListDef` and `CustomListDef`.
- **`iptablesChainsFor(direction)`** - Returns `[chain, matchFlag][]` pairs: `INPUT/src` for `'in'`, `OUTPUT/dst` for `'out'`, both for `'both'`. Used by `enable()`, `disable()`, `restoreOnStartup()`, `startAutoRefresh()`.
- **`refresh()` - explicit -new set creation** - The temp `<name>-new` set is now created explicitly via `ipset create` (with computed `hashsize` and `maxelem`) before writing the restore file. The restore file contains only `add` lines, eliminating the risk of a stale `-new` set with wrong maxelem silently absorbing entries.
- **Dynamic `hashsize`** - Computed as the next power of 2 above `maxelem / 4`, so the kernel hash table never needs to grow past its initial allocation for expected list sizes.
- **Kernel limit guard** - `entries.length > 520 000` throws immediately with an explicit message instead of running `ipset restore` and failing deep in the kernel.
- **`forceReset(id)`** - Removes iptables rules, destroys main set and `-new` orphan, calls `refresh()`, then re-adds rules if the list was enabled. Exposed via `POST /blocklists/force-reset`.
- **maxelem bumps** - CINS Army 30 K → 60 K; GreenSnow 100 K → 200 K. Bitwire IN/OUT removed (3.3 M entries exceeds kernel limit).

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- **`POST /blocklists/force-reset`** - Delegates to `blocklistService.forceReset(id)`.
- **`DELETE /ipset/destroy/:setName`** - Sanitises set name; runs `ipset destroy`; used by the IPSet tab trash button.
- **`GET /blocklists/test/:ip`** - Runs `ipset test <setName> <ip>` in parallel across all lists with `count > 0`; returns `{ id, name, direction, present }[]`. Used by IpModal.

#### Backend - `server/routes/updates.ts`

- **Commit message fallback** - When the latest GitHub release has no body and the CHANGELOG doesn't contain the version, the tag's commit message (first line) is fetched and used as release notes.

#### Frontend - `src/pages/fail2ban/TabBlocklists.tsx`

- **Compact card layout** - Single flex row per list; error row spans full width with inline "🔄 Reset ipset" button.
- **`handleForceReset(id)`** - Posts to `/blocklists/force-reset`, sets `updating: true` while in-flight.
- **`newMaxelem` presets** - 65 K / 150 K / 500 K / 1 M dropdown when adding a custom list.
- **`newDirection`** - IN / OUT / BOTH selector in the add form.
- **Info note** - Outbound warning reworded: lists can target OUTPUT but require care.

#### Frontend - `src/pages/fail2ban/IpModal.tsx`

- **`blocklistHits` state** - Fourth parallel fetch on IP modal open: calls `/blocklists/test/:ip`; renders a "Blocklists" card with ✓/○ per list and a direction badge.

#### Frontend - `src/pages/fail2ban/TabIPSet.tsx`

- **Destroy button** - Trash2 icon per set; calls `DELETE /api/plugins/fail2ban/ipset/destroy/:name`; invalidates set cache and refreshes list.
- **"⚠ PLEIN" badge** - Shown when `set.entries >= set.maxelem`.

#### Frontend - `src/pages/Fail2banPage.tsx`

- **`ipsetCount` state** - Fetched from `/ipset/info` on mount; used for the IPSet nav badge (purple `#bc8cff`).
- **Blocklists badge** - Active (enabled) list count; red `#e86a65`.

#### Frontend - `src/pages/SettingsPage.tsx`

- **No duplicate toast** - `handleCheckNow` no longer adds an action toast when an update is available; the header banner is sufficient.

## [0.8.21] - 2026-04-02

### For users

> The Fail2ban blocklist manager now supports custom public lists alongside the built-in Data-Shield lists, and the IPSet tab lets you import bulk IPv4 addresses from a .txt file.

- **Custom blocklists** - Add any public IPv4 blocklist by URL directly from the Blocklists tab. Each custom list has its own ipset and iptables DROP rule, and can be enabled, refreshed, or deleted independently of the built-in lists.
- **Bulk IPSet import** - Upload a `.txt` file (one IPv4 address per line) to populate any existing ipset in one click. The interface shows how many IPs were added and how many were skipped.
- **Fix: page reload after deployment** - After a server update, the app now automatically reloads when it detects a stale cached bundle instead of showing a blank error screen.
- **Fix: blocklist persistence after restart** - Enabled blocklists are now automatically restored (ipset + iptables rule) when the Docker container restarts, without requiring a manual disable/re-enable cycle.

---

### Technical

#### Backend - `server/plugins/fail2ban/BlocklistService.ts`

- **Dynamic list registry** - `LISTS` constant replaced by `_allLists()` helper merging built-in entries with user-defined `CustomListDef` records loaded from `data/blocklist-custom.json`.
- **`addCustomList()`** - Validates name, URL, ipset name format (`/^[a-z0-9][a-z0-9-]*$/`), and uniqueness against both map keys and `ipsetName` values of existing lists. Creates disabled status entry; no kernel calls on add.
- **`removeCustomList()`** - Guards against removing built-in lists; checks `_refreshInProgress` to prevent concurrent remove/refresh race; calls `disable()`, then `ipset destroy`, then removes from both maps.
- **`restoreOnStartup()`** - Called once at boot (fire-and-forget) to re-populate ipsets and re-add iptables DROP rules for all enabled lists after a container restart.
- **`startAutoRefresh()`** - After each successful refresh, re-adds the iptables DROP rule if it has disappeared (e.g. after `iptables -F`).

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- **`POST /blocklists/add`** - Accepts `{ name, url, ipsetName, description?, maxelem? }`, delegates to `addCustomList()`.
- **`DELETE /blocklists/remove/:id`** - Delegates to `removeCustomList()`; async with await.
- **`POST /ipset/import`** - Accepts `{ set, ips[] }`; validates set existence via `ipsetEntries()`; server-side IPv4 re-validation with type guard; loops `ipsetAdd()` per IP; counts added/skipped (including duplicates)/errors; early bail if `this.client` is null.

#### Frontend - `src/pages/fail2ban/TabBlocklists.tsx`

- **`ListState.builtin`** - New boolean flag; card border switches `#e86a65` (built-in) vs `#58a6ff` (custom).
- **Add form** - Collapsible form with name, URL, ipset name (real-time uniqueness + format hint), description fields. Submit disabled when fields empty or ipset name already in use.
- **Delete button** - Shown on custom list cards only; surfaces API error via `setGlobalError` if deletion fails.
- **Source badge** - Shows "jsDelivr CDN" for built-in lists and "URL personnalisée" for custom lists.

#### Frontend - `src/pages/fail2ban/TabIPSet.tsx`

- **File import** - Hidden `<input type="file" accept=".txt">` triggered by "↑ Importer .txt" button inside `EntriesPanel`. Parses IPv4 lines client-side, posts to `/ipset/import`, shows "✓ N ajoutées" feedback. `importResult` cleared on set switch.

#### Frontend - `src/components/ErrorBoundary.tsx`

- **Chunk reload** - `componentDidCatch` detects "Failed to fetch dynamically imported module" errors and reloads once (guarded by `sessionStorage` to prevent reload loops after deployment.

## [0.8.20] - 2026-04-01

### For users

> The largest log files table now shows the domain name for NPM and Apache files, each path is clickable and opens the file directly in the log viewer.

- **Domain in largest files table** - NPM log files now display the associated domain name (read from NPM's SQLite/MySQL database). Apache log files show the virtual host when it can be inferred from the filename (e.g. `example.com-access.log`) or the parent directory.
- **Clickable paths** - Each file path in the table is now a link that opens the log viewer with that file pre-selected. Hover over the path for a tooltip showing the full path, plugin, type, size, last modified date, and domain.
- **Clean navigation URLs** - Log viewer deep links now use readable URLs (`#log/nginx/var/log/nginx/access.log`) instead of percent-encoded paths (`%2Fvar%2Flog%2F...`). Old bookmarked links continue to work.

---

### Technical

#### Backend - `server/routes/log-viewer.ts`

- **`extractApacheVhost()`** - New helper: extracts virtual host from filename prefix (`example.com-access.log`) or parent directory name; skips generic names like `apache2`, `logs`, etc.
- **NPM domain enrichment** - After scanning files, builds proxy-host ID → domain map by reading `database.sqlite`; tries 4 path candidates: inferred from file path (`../database.sqlite`), same directory, raw `fail2ban.npmDataPath`, and Docker-resolved `HOST_ROOT + npmDataPath`.
- **Apache vhost enrichment** - Calls `extractApacheVhost()` for each Apache file after scan.
- **Response** - `domain?: string` added to each file entry in `/api/log-viewer/largest-files`.

#### Frontend - `src/components/widgets/LargestFilesCard.tsx`

- **`LargestFileEntry`** - Added `domain?: string` field.
- **Clickable path** - Path cell replaced by `<a href="#log/{pluginId}{filePath}">` using clean URL format.
- **Structured tooltip** - `F2bTooltip` + `TT` helpers wrap the path link; shows full path, plugin, type, size, modification date, and domain.
- **Domain display** - Domain shown in small italic text below the path when available.

#### Frontend - `src/App.tsx`

- **`parseHashNav()`** - Now handles both clean (`var/log/file.log`) and legacy (`%2Fvar%2Flog%2Ffile.log`) hash formats; prepends `/` when missing.
- **Hash sync** - Log-viewer URL hash now uses clean format `#log/{pluginId}{filePath}` (no `encodeURIComponent`).
- **`hashchange` listener** - New `useEffect` (runs when authenticated): listens for hash navigation clicks in-session and triggers `setSelectedPluginId` + `setDefaultLogFile` + `setCurrentPage('log-viewer')`.

---

## [0.8.19] - 2026-04-01

### For users

> IP Tracker table improvements: all badges visible, layout fixed, better pagination.

- **Active/History toggle** - The two buttons no longer overlap when the label is long.
- **All jail and IPSet badges visible** - Badges in the Jail(s) and IPSet(s) columns now show every entry instead of truncating after 2–3 items.
- **Pagination at the bottom** - Page controls (‹ › and rows-per-page) now appear below the table as well, so you don't have to scroll back to the top to navigate.
- **Per-page options simplified** - Options are now 16, 32, and All (50/100 removed).
- **Table no longer clipped** - Selecting 32 rows or more now correctly expands the card; rows are no longer cut off by the layout.

---

### Technical

#### Frontend - `src/pages/fail2ban/TabTracker.tsx`

- **Active/history toggle** - Removed fixed `width: 118px` on toggle buttons; replaced with `minWidth: 0` + auto width so long labels like "Historique des bans" don't overflow.
- **Jail(s) column** - Removed `slice(0, 3)`, `+N` overflow badge, `flexWrap: nowrap`, `overflow: hidden`, and `maxWidth: 320`. All jail badges now render with `flexWrap: wrap`. Header changed from `width: 320` to `minWidth: 180`.
- **IPSet(s) column** - Same treatment: removed `slice(0, 2)`, `+N` badge, `flexWrap: nowrap`, `overflow: hidden`, and `maxWidth: 180`. All IPSet badges render with `flexWrap: wrap`. Header changed from `width: 180` to `minWidth: 160`.
- **Hostname column** - Reduced to `width: 120 / maxWidth: 120` with `textOverflow: ellipsis` to give space back to IPSet/Jail columns.
- **IP column** - Reduced from `width: 130` to `width: 110`.
- **Bottom pagination bar** - Added a second pagination row below `</table>` (same prev/next buttons + per-page selector).
- **Per-page options** - Array changed from `[16, 32, 50, 100]` to `[16, 32]` at both render sites (top bar and bottom bar).
- **Flex layout fix** - Added `flexShrink: 0` to the card wrapper (`{ ...card, flexShrink: 0 }`). Root cause: the card was a flex child with default `flex-shrink: 1` inside a `flex-direction: column / overflow-y: auto` container; the flex algorithm was shrinking the card to the viewport height and `overflow: hidden` on the card clipped the remaining rows silently.

---

## [0.8.18] - 2026-04-01

### Fixed

- Version numbers (header logo, tab info, server fallback) were frozen at 0.8.14 - now correctly updated to 0.8.18.

---

## [0.8.17] - 2026-04-01

### For users

> Deep links for settings tabs, cleaner Security page, and unified log files table.

- **Settings deep links** - Each settings tab now updates the URL (`#config/general`, `#config/security/protection`, etc.). You can copy the URL and share a direct link to any tab - the recipient lands exactly on the right page after login.
- **CORS - preset buttons** - HTTP methods (GET, POST, PUT…) and common headers (Content-Type, Authorization…) are now clickable chips. Click to add/remove. A custom input remains for non-standard values. Fields are greyed out until at least one allowed origin is configured.
- **Security page cleanup** - Removed two inactive sections: "Sécurité réseau" (disabled checkboxes, not implemented) and "Fonctionnalités actives" (static text only).
- **Protection fields alignment** - The three editable fields in the Attack Protection tab are now aligned to the same right column.
- **Log files table** - The "Largest log files" table is now identical in the Dashboard and the Statistics page: colored type badges, full path (no truncation), and filter toggles (show all / hide .gz / hide .log.1).

---

### Technical

#### Frontend - `src/App.tsx`

- `HashNav` type extended with `config` variant; `parseHashNav()` handles `#config/TAB[/SUBTAB]`; stores `_hashNavConfig` in sessionStorage; passes `initialSecuritySubTab` to `SettingsPage`

#### Frontend - `src/pages/SettingsPage.tsx`

- New `initialSecuritySubTab` prop; `securitySubTab` state initialized from prop; `useEffect` calls `history.replaceState` on every tab/subtab change; hash cleared on unmount

#### Frontend - `src/components/SecuritySection.tsx`

- `toggleMethod` / `toggleHeader` helpers for preset chip toggle
- Preset chips for 7 HTTP methods and 8 common headers (blue/cyan active state, grey inactive)
- Credentials + Methods + Headers wrapped in `opacity-40 pointer-events-none` when no origins configured
- Removed "Sécurité réseau" section (2 disabled checkboxes) and "Fonctionnalités actives" section
- Protection fields: `w-44` on right container for column alignment; `readOnly` label moved to `description`

#### Frontend - `src/components/SettingsSection.tsx`

- `SettingRow.description` prop type widened to `string | React.ReactNode`

#### Frontend - `src/components/widgets/LargestFilesCard.tsx`

- Full rewrite: `limit` prop, `Toggle` sub-component, `showAll` / `hideGz` / `hideRotated` filters, `TypeBadge` colored inline styles, `break-all` full path, "+ N more" row when not expanded

#### Frontend - `src/pages/AnalyticsPage.tsx`

- Inline largest files section (~150 lines) replaced by `<LargestFilesCard limit={50} />`; related state and fetch removed

#### Backend - `server/routes/updates.ts`

- `updateAvailable` decoupled from `dockerReady` - update is detected as soon as `latestVersion > currentVersion`; Docker status shown separately in UI
- `getReleaseNotesFromChangelog`: strips `> ` blockquote markers for clean display

---

## [0.8.16] - 2026-04-01

### For users

> Session expiry now shows a re-login prompt, and attempt notifications display the jail name.

- **Automatic re-login on session expiry** - If your session expires while the page is open, a login modal appears automatically so you can re-authenticate without refreshing the page.
- **Jail name in attempt notifications** - The header notification for login attempts now always shows the jail name (e.g. `sshd`, `nginx-http-auth`). The associated domain is shown alongside when available.
- **Profile page navigation** - The LogviewR logo on the Profile page links back to the dashboard, and the User Menu highlights the active page (Profile vs Administration) correctly.

---

### Technical

#### Frontend - `src/api/client.ts`

- Dispatches `auth:session-expired` custom event on HTTP 401 or `error_code: auth_required` responses - skipped for `/api/users/login` to avoid false triggers on wrong password

#### Frontend - `src/App.tsx`

- Listens for `auth:session-expired` event in the auth `useEffect` → calls `userLogout()` → sets `isAuthenticated: false` → `UserLoginModal` renders automatically

#### Frontend - `src/components/layout/Header.tsx`

- `NotifCard` attempt branch: added `{n.jail}` badge (always visible, yellow monospace) before the domain; domain demoted to secondary grey text

#### Frontend - `src/components/layout/Header.tsx`, `src/pages/ProfilePage.tsx`

- ProfilePage header: LogviewR logo replaces back button (same style as dashboard)
- `UserMenu`: `activePage` prop highlights "Mon Profil" vs "Administration" depending on current page

---

## [0.8.15] - 2026-03-31

### For users

> Active bans synchronized with fail2ban in real time, improved ban chart, enriched notifications and more compact Config UI.

- **Reliable active ban counter** - The "active bans" badge in the menu and IP Tracker now shows exactly the same count as fail2ban. Unbans are detected automatically on every refresh (every 30s) and recorded in history.
- **Grouped bar chart** - In "Bars" mode, each jail is displayed side by side (instead of stacked), sorted from highest to lowest for each day.
- **Accurate Y-axis** - The axis maximum matches the actual peak of the visible data, with no artificial rounding.
- **Enriched attempt notifications** - The domain associated with the IP is shown in the notification (when available), in addition to the IP and attempt count. The active jails badge and "+N attempts" text were removed to reduce clutter.
- **Top Domains** - Counting now covers all jails combined (not per jail), which better reflects real traffic. An explanatory tooltip on the title details the calculation method and the case of Access List IP-protected domains.
- **Fail2ban Config - collapsed cards more compact** - The Runtime, Database and Config Files cards now have the same height when collapsed, with no visible residual border.

---

### Technical

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- `_syncUnbans(liveBannedIps: Set<string>)`: new private method - compares active IPs in DB (`unban_at IS NULL`) with live fail2ban; marks absent IPs with `unban_at = now` without ever deleting historical rows
- Called in `GET /status` route after fetching `jailsWithMeta` - synced on every 30s poll
- All "active bans" queries migrated from `bantime=-1 OR (timeofban+bantime) > ?` to `unban_at IS NULL` (lines 910, 1172, 1876, 1914) - `now` parameter removed from these `.all()` calls
- Top domains: replaced `jailBannedIps` (per-jail) with `allBannedIps` (union of all jails) as candidate set

#### Backend - `server/database/connection.ts`

- Migration: `ALTER TABLE f2b_events ADD COLUMN unban_at INTEGER` (try/catch)
- Index: `CREATE INDEX IF NOT EXISTS idx_f2b_events_unban ON f2b_events(unban_at)`
- Backfill on startup: expired bans older than 60s (`bantime > 0`) receive `unban_at = timeofban + bantime`

#### Frontend - `src/pages/fail2ban/BanHistoryChart.tsx`

- Removed `niceMax()` - Y-axis max = raw maximum of visible values
- `effectiveMax`: removed `sliceMax` floor when jails are visible
- `BarChart`: grouped bars side by side; `sortedJails` sorted by descending value per date; proportional `groupW` / `subBarW` / `groupGap` calculation

#### Frontend - `src/pages/fail2ban/TabStats.tsx`

- `TopCard`: new prop `titleTooltip?: { bodyNode, color?, width? }` - wraps the title in an `F2bTooltip` with `help` cursor and dotted underline
- `domainTitleTooltip` (360px, cyan): 4 explanatory sections (counting method, all jails, Access List domains, reading results) passed to both domain TopCards

#### Frontend - `src/pages/fail2ban/TabConfig.tsx`

- Conditional `alignSelf` per card (`start` when collapsed and neighbor is open, `stretch` otherwise) - removes ghost space below collapsed cards
- Conditional `borderBottom`: `none` when card is collapsed, `1px solid #30363d` when open

#### Frontend - `src/pages/Fail2banPage.tsx`

- Fetch `/api/plugins/fail2ban/tracker` on mount → `trackerActive` state
- IP Tracker badge uses `trackerActive ?? totalBanned` (DB-based) - no longer `bannedIps.length` from fail2ban-client
- `jailDomainsRef`: lazy fetch `/jails/enrichment` once after first status load
- Passes `onActiveChange={setTrackerActive}` to `TabTracker`

#### Frontend - `src/pages/fail2ban/TabTracker.tsx`

- Prop `onActiveChange?: (n: number) => void` - called from `activeCount` useMemo to bubble the DB count up to the parent

#### Frontend - `src/components/layout/Header.tsx`

- Attempt notification: removed jail badge and `{n.total} actives` text
- Added domain badge (orange, monospace, maxWidth 160px) when `n.domain` is present

#### Frontend - `src/stores/notificationStore.ts`

- `AppNotification`: added `domain?: string` field
- `addAttempt` signature extended with `domain`

---

## [0.8.13] - 2026-03-31

### For users

> After a VACUUM or a configuration change, the UI updates immediately without needing to clear the cache.

- **VACUUM dashboard.db** - The fragmentation badge disappears instantly after VACUUM, with no manual reload.
- **Fail2ban config** - Changes to `fail2ban.local` (loglevel, logtarget, dbpurgeage…) and raw edits are reflected immediately in the UI.

---

### Technical

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- `POST /config/dashboard-vacuum`: added `_routeCache.delete('config/parsed')` after VACUUM - the fragmentation cache was kept for 60s, causing stale display
- `POST /config/write`: invalidates `config/parsed` cache if at least one key was written to `fail2ban.local`
- `POST /config/write-raw`: invalidates `config/parsed` cache after successful write of `fail2ban.local` / `jail.local`

---

## [0.8.12] - 2026-03-31

### For users

> Several visual improvements in the fail2ban Configuration tab and ban statistics chart.

- **Ban Statistics chart** - The Y-axis now adapts to the actual data scale: bars correctly fill the chart area, and labels show round numbers (20, 50, 100…).
- **Fail2ban Config** - The "fail2ban ↔ dashboard.db Synchronization" card now appears first, before "Internal database (dashboard.db)".

---

### Technical

#### Frontend - `src/pages/fail2ban/BanHistoryChart.tsx`

- `niceMax(raw)`: new function - rounds up to the next "nice" number (e.g. 13→20, 47→50, 130→200)
- `yTicks(max)`: for max ≤ 5, generates a tick per integer (avoids duplicates); for max > 5, 4 ticks at 25/50/75/100%
- `effectiveMax`: fallback replaced - uses `sliceMax` (max of the visible slice) instead of global `histMax`; `niceMax()` applied to output; `Math.max(byJailMax, sliceMax)` avoids underestimation if `byJail` is incomplete

#### Frontend - `src/pages/fail2ban/TabConfig.tsx`

- "fail2ban ↔ dashboard.db Synchronization" card moved before "Internal database (dashboard.db)" in the Application column

---

## [0.8.11] - 2026-03-31

### For users

> Fix for the NPM panel in MySQL mode: the panel no longer shows the "not configured" warning when MySQL is properly configured.

- **NPM MySQL integration** - The Integrations panel turns green as soon as the MySQL fields (host, user, database) are filled in, even without a log path.

---

### Technical

#### Frontend - `src/pages/fail2ban/TabConfig.tsx`

- `npmMysqlOk`: removed `&& s.npmDataPath` from the detection condition - MySQL is considered configured as soon as host + user + db are present

#### Frontend - `src/pages/Fail2banPage.tsx`

- `npmMysqlConfigured`: new state, fetches `npmDbType`/`npmMysqlHost`/`npmMysqlUser`/`npmMysqlDb` on mount
- `npmMissing`: `npmDataPath === '' && !npmMysqlConfigured` (was just `npmDataPath === ''`)
- `onNpmDataPathChange`: re-fetches full settings after save to update `npmMysqlConfigured`

---

## [0.8.10] - 2026-03-31

### For users

> The fail2ban menu now shows blocklist status directly in the navigation tooltip.

- **Blocklists tooltip** - Hovering over the "Blocklists" tab in the menu shows each list with its status (active / inactive) and last update date.

---

### Technical

#### Frontend - `src/pages/Fail2banPage.tsx`

- `blocklistsStatus` state + `useEffect`: fetch `GET /api/plugins/fail2ban/blocklists/status` on mount to populate the navigation tooltip
- `navTt.blocklists`: new entry `color: 'red'`, bodyNode with ● ○ per list, name, and duration since `lastUpdate` (format "Xh Ym ago" or "Never")

---

## [0.8.9] - 2026-03-31

### For users

> The change summary is now displayed in the administration update panel.

- **Update panel (Administration → General)** - The "Update available" section now shows the change summary (extracted from CHANGELOG) above the docker command, just like the dashboard banner.

---

### Technical

#### Frontend - `src/pages/SettingsPage.tsx`

- "Update available" block: added `{updateInfo.releaseNotes && <p>…</p>}` between the version title and docker command (`line-clamp-3`, `whitespace-pre-wrap`)

---

## [0.8.8] - 2026-03-31

### For users

> Fix for NPM MySQL configuration: the log path is now correctly saved and required, making Top Domains functional in MySQL mode.

- **Top Domains MySQL** - The NPM domain top worked with SQLite but returned empty with MySQL. Cause: the log path (`/data/logs/`) was not saved during MySQL configuration. The config form now shows this field in MySQL mode and saves it correctly.
- **NPM config panel** - The Integrations panel stayed yellow even after a complete MySQL configuration. It now turns green as soon as MySQL + log path are configured.

---

### Technical

#### Frontend - `src/pages/fail2ban/Fail2banPathConfig.tsx`

- `saveNpmConfig()`: `npmDataPath` always included in saved settings (SQLite and MySQL mode)
- `onNpmDataPathChange` called in both modes (was only called in SQLite)
- Load effect: restores `s.npmDataPath` from API settings in MySQL mode
- MySQL section: added "NPM log path" field to enter the NPM root folder (`logs/` required for Top Domains)

#### Frontend - `src/pages/fail2ban/TabConfig.tsx`

- `npmMysqlOk`: extended condition - now requires `s.npmDataPath` in addition to MySQL credentials (green badge only if config is complete)
- Integrations card `borderColor`: `(npmDataPath || npmMysqlOk)` instead of `npmDataPath` alone

---

## [0.8.7] - 2026-03-31

### For users

> New Blocklists tab in Fail2ban: enable malicious IPv4 lists (~100k IPs) in one click. The update banner now shows the change summary.

- **IP Blocklists (Fail2ban → Firewall → Blocklists)** - New tab to enable/disable Data-Shield lists: malicious IPv4 addresses updated every 6h. Two sources available: Prod (web apps, WordPress, Nginx) and Critical (DMZ, APIs). Each enabled list injects IPs into a dedicated ipset with an iptables DROP rule on incoming traffic.
- **Enriched update banner** - The new version notification now shows a change summary extracted from CHANGELOG.md, in addition to the version number.

---

### Technical

#### Backend - `server/plugins/fail2ban/BlocklistService.ts` (new)

- Download from jsDelivr CDN with 30s timeout, redirect following, 50 MB limit
- Atomic ipset swap via `ipset restore` + `ipset swap` (no protection interruption)
- `INPUT DROP` iptables rule per list, `-C` check before insertion
- Race condition guard (`_refreshInProgress` Set), strict IPv4 regex (octets 0–255), empty list guard
- Status persisted in `data/blocklist-status.json` with crash recovery on startup
- Auto-refresh every 6h for enabled lists via `setInterval`

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- `BlocklistService` instantiated at plugin init
- New routes: `GET /blocklists/status`, `POST /blocklists/refresh`, `POST /blocklists/toggle`

#### Backend - `server/routes/updates.ts`

- Added `getReleaseNotesFromChangelog(version)`: parses local `CHANGELOG.md`, extracts the `## [x.y.z]` section, strips technical subsections (`####`), truncates to 400 chars
- Fallback called in all 4 version fetch methods when GitHub Releases API returns empty or 404

#### Frontend - `src/pages/fail2ban/TabBlocklists.tsx` (new)

- Per-list cards: Active/Inactive toggle, Refresh button, IP counter, last update date, per-list error display
- Inline styles, design system palette (security red `#e86a65`, count purple `#bc8cff`)

#### Frontend - `src/pages/Fail2banPage.tsx` + `types.ts` + i18n

- New `blocklists` tab in the Firewall group (after NFTables)
- `TabId` extended, i18n key `fail2ban.tabs.blocklists` added in `en.json` and `fr.json`

---

## [0.8.6] - 2026-03-30

### Fix

- **Top Domains - critical fix**: NPM domains were never displayed (always empty) because the Stats tab was not calling the dedicated `/tops/domains` route. The route has existed since v0.8.3 but the frontend fetch was missing. Now `/tops/domains` is called in parallel with the main fetch (phase 3) and the result is merged into the tab data.

---

## [0.8.5] - 2026-03-30

### Fix

- **Update banner** - Removed the "Docker image ready" text and `docker compose` command from the new version notification. The banner now only shows the version number and release notes summary.

---

## [0.8.4] - 2026-03-30

### For users

> Enriched dashboard: full fail2ban tooltip, type badges, full paths, GoAccess branding removed.

- **Fail2ban tooltip** - The fail2ban icon tooltip in the header now shows: bans since midnight, bans yesterday, unique IPs today, currently blocked IPs, all-time total, and active jails. Each section is clearly labelled.
- **Fail2ban badge** - The red badge shows today's bans (since midnight), consistent with the fail2ban page header.
- **Large files table** - Full path displayed (no more truncation). Type shown as a colored badge: access (green), error (red), syslog (blue), auth (orange), system (cyan), kernel (purple).
- **GoAccess branding removed** - The Stats page and its tooltips no longer reference GoAccess; the text now describes statistics generated from web server logs.

---

### Technical

#### Frontend - `src/components/layout/Header.tsx`

- **`fetchF2bSummary`** - Third `Promise.all` fetch added: `/api/plugins/fail2ban/history?days=2` to extract yesterday's ban count.
- **`f2bSummary`** - Extended state: `bansYesterday: number | null`, `totalAllTimeBans: number` (sum of `totalBannedSqlite` per jail), removed `expiredLast24h` (unused in tooltip).
- **Tooltip bodyNode** - Reorganized into three sections (`Today` / `Global` / `Jails - active bans`) with uppercase muted headers.

#### Frontend - `src/components/widgets/LargestFilesCard.tsx`

- **Path column** - `truncate max-w-[280px]` → `break-all`: full path always visible.
- **`TypeBadge`** - New component + `TYPE_STYLE` map: inline colored badge by log type.

#### Frontend - `src/locales/en.json` + `src/locales/fr.json`

- Removed "GoAccess" from `goaccessStats.subtitle` and `footer.goaccessStatsTooltip` keys.

---

## [0.8.3] - 2026-03-30

### For users

> Statistics performance, enriched tooltips, live fail2ban badge, and NPM MySQL fixes.

- **Statistics - instant period filters** - Changing the period (1d / 7d / 30d…) now shows charts in ~150ms (fast phase) then tables in ~400ms (full phase), instead of waiting 1–10s. Previous data stays visible during reload.
- **Adaptive cache** - Long periods (30d, 90d) are cached for 10min server-side and frontend; recent data (1d) stays at 30s. A second click on the same period within 2 minutes is instant.
- **Period prewarm** - After loading a period, other periods are silently preloaded in the background.
- **Fail2ban badge** - The fail2ban icon in the header shows a red badge with the number of currently banned IPs, updated automatically.
- **Fail2ban tooltip** - Hovering the fail2ban icon shows live stats: banned IPs, expired bans (24h), top jails.
- **Enriched tooltips** - All header and footer tooltips have been rewritten in the fail2ban style: colored title, icons, structured descriptions.
- **Footer - screen-edge icons** - On large screens, icons are now pinned to the left and right edges.
- **Footer - badges without background** - The size/files badges in the center of the footer no longer have a colored background (border only).
- **Update notification** - The new version banner now shows the GitHub release notes summary.
- **NPM MySQL - clear message** - If NPM is configured in MySQL mode but `npmDataPath` (log path) is missing, an explicit message is shown instead of a silent empty result.

---

### Technique

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- **SQLite composite index** - `idx_f2b_events_type_time ON f2b_events(event_type, timeofban)` added: eliminates full-table-scans on all `/tops` queries (×3 to ×5 speedup).
- **`_adaptiveTtl(days)`** - New method: 30s for ≤2d, 2min for ≤7d, 10min for ≥30d. Applied on `/tops`, `/history`, `/ipset/info`, `/ipset/history`.
- **`/tops?phase=fast`** - New parameter: returns only `summary` + `heatmaps` (~6 queries, ~150ms) by skipping slow topIps/topJails/topRecidivists queries. Separate cache key `tops:fast:{days}`.
- **`/tops/domains`** - NPM scan extracted from `/tops` into a dedicated route. Cache STORE_LIMIT=100, sliced in response only.
- **`/ipset/info` and `/ipset/history`** - TTL cache added (60s and adaptive).
- **NPM MySQL + npmDataPath** - `/tops/domains` returns an explicit `warning` if MySQL is configured without `npmDataPath`.

#### Backend - `server/routes/updates.ts`

- **Release notes** - `/api/updates/check` now fetches the body of the matching GitHub Release and returns it in `releaseNotes` (max 400 chars).

#### Frontend - `src/pages/fail2ban/TabStats.tsx`

- **`getCacheTtl(days)`** - Replaces the fixed `CACHE_TTL = 60_000`. Adaptive TTL aligned with backend.
- **Stale data UX** - On period change, previous data stays displayed with an "updating" badge instead of a blank spinner.
- **Progressive loading** - `fetchTops` fires `phase=fast` then `phase=full` with the same `AbortController`. Fast phase enriches partial state, full phase completes it.
- **Prewarm** - `useEffect` triggers a silent prefetch of adjacent periods 2s after full load, with stored AbortControllers for cleanup.
- **`topsRefreshing` + elapsed badge** - New state + `useElapsed` hook to display "updated Xs ago".

#### Frontend - `src/components/layout/Header.tsx`

- **Fail2ban icon** - Added to the plugin icons area (dashboard/analytics).
- **Enlarged icons** - `w-4 h-4` → `w-6 h-6`, reduced padding.
- **Logo** - `w-6 h-6` → `w-8 h-8`.
- **Live badge** - Red dot top-right on the fail2ban icon with `currentlyBanned`. Fetched on mount, 30s cache.
- **Fail2ban tooltip** - Live stats: banned IPs, 24h expired, top jails breakdown.
- **Plugin tooltips** - Replace native `title=` with rich `<Tooltip>`.

#### Frontend - `src/components/layout/Footer.tsx`

- **Screen edge** - `max-w-[1920px] mx-auto` removed, `w-full` used.
- **Badges without background** - `bg-*/10` removed from the 3 stats badges.
- **Enriched tooltips** - Title + structured bodyNode on files, size, gz, timer (adaptive timer green/orange/red).

#### Frontend - `src/components/ui/Tooltip.tsx`

- **Full rewrite** - F2bTooltip style: `#161b22` background, colored left accent border, accent title, `pre-wrap` body, arrow portal. Props: `title?`, `content?`, `bodyNode?`, `color?`, `width?`.

#### Frontend - `src/stores/updateStore.ts`

- **`releaseNotes?`** - Field added to `UpdateInfo`.

---

## [0.8.1] - 2026-03-30

### For users

> Fix for period filter freeze in the Statistics tab, and new "Retry" button when fail2ban is unreachable.

- **Period filters - no more freeze** - Changing the period (1d / 7d / 30d…) in the Statistics tab could freeze the page on instances with many jails or a large history. Data would stop refreshing even after multiple clicks. Fixed.
- **Socket banner - "Retry" button** - When the "Source unavailable - fail2ban daemon not responding" banner appears (socket inaccessible after a fail2ban restart), a **Retry** button appears on the right. One click immediately re-runs the check after fixing permissions (`sudo chmod 660 /var/run/fail2ban/fail2ban.sock`), with no page reload.

---

### Technical

#### Bug context (for future debugging)

The period filter freeze was caused by an accumulation of concurrent requests without cancellation. Each period change triggered ~6 simultaneous API requests (`/status`, `/history`, `/tops`, `/ipset/history`, `/tops?compare=1`, `/tops/prev`). The browser limits HTTP/1.1 connections to 6 per origin - beyond that, new requests are queued. Server calls use `fail2ban-client` with a 10s timeout: on a loaded instance (many jails, large SQLite), each request can take several seconds. By changing the period 2-3 times quickly, 12-18 requests accumulate and the queue stays blocked for 30s+.

The bug existed from the start but only manifested when the data volume / number of jails exceeded a threshold. The other Docker instance "that worked" simply had less load.

#### Frontend - `src/pages/Fail2banPage.tsx`

- **`fetchStatusAbortRef`** - New `useRef<AbortController | null>(null)` added after `hasBootstrappedRef`. Cancels any previous wave at the start of each `fetchStatus()` call.
- **`fetchStatus` - AbortController** - `fetchStatusAbortRef.current?.abort()` + new `AbortController ac` created at function start. Signal passed to both `api.get()` calls: `/status?days=X` and `/history?days=X` via `{ signal: ac.signal }`.
- **`fetchStatus` - guard in `waveDone`** - `if (ac.signal.aborted) return;` added as first line of `waveDone()`. Prevents a cancelled wave from calling `setRefreshBusy(false)` and resetting `hasBootstrappedRef` / `lastRefreshed` while a new wave is in progress.
- **"Source unavailable" banner - Retry button** - `<button onClick={fetchStatus}>Retry</button>` added to the right of the error text. Orange inline style consistent with the banner (`border: rgba(227,179,65,.4)`, `background: rgba(227,179,65,.12)`). `flex: 1` added to the text `<div>` to push the button to the right.

#### Frontend - `src/pages/fail2ban/TabStats.tsx`

- **`HistChart` extracted to module level** - Was defined as a component inside `IpSetsSection`, forcing React to unmount/remount it on every parent render (losing `hiddenLines` + `svgW` state, ResizeObserver needlessly recreated). Moved before `IpSetsSection` at module level. `IpSetHist` type alias introduced for `hist` type. Signature: `React.FC<{ hist: IpSetHist; days: number; onDaysChange: (d: number) => void }>`. Call site updated: `<HistChart hist={hist} days={days} onDaysChange={onDaysChange} />`. `hiddenLines` and `svgW` state now persistent across parent re-renders.
- **`topsAbortRef`** - New `useRef<AbortController | null>(null)` in `TabStats`. Cancels the previous `/tops` request at the start of each `fetchTops()`.
- **`fetchTops` - AbortController** - `topsAbortRef.current?.abort()` + new `AbortController ac`. Signal passed to `api.get('/tops?...')`. Guards added: `if (ac.signal.aborted) return;` in `.then()` and `.finally()` to prevent state updates on cancelled requests (setTopsData, setTopsLoading, dispatchTabLoaded).
- **`useEffect([days, fetchTops])` - cleanup** - `return () => { clearInterval(id); topsAbortRef.current?.abort(); }` - abort added to cleanup to cancel in-flight requests when component unmounts or `days` changes.
- **`IpSetsSection` - history effect AbortController** - `useEffect([days])` fetching `/ipset/history?days=X` had no cleanup. Replaced with a local `AbortController ac`: signal passed to `api.get()`, `!ac.signal.aborted` guard in `.then()`, `return () => ac.abort()` as cleanup. `IpSetHist` type used for `getCached<IpSetHist>`.

---

## [0.8.0] - 2026-03-30

### For users

> The Fail2ban button moves to the plugins area at the bottom right of the footer, with text and colored icon. Load time now also appears when navigating to the dashboard.

- **Footer - Fail2ban button** - Moved from the left navigation bar to the right plugins area. Shows the Fail2ban icon + "Fail2ban" text, with a red color when the tab is active - consistent with other plugin buttons.
- **Load time** - The time badge was not shown when navigating to the dashboard via the header logo. Fixed.

---

### Technical

#### Frontend

- **`Footer.tsx`** - Fail2ban button removed from the left navigation area and added to the right plugins section (`enabledLogPlugins`); active color red (`text-red-400 / bg-red-500/15`); removed unused `Shield` import.
- **`App.tsx`** - `handleHomeClick` and the log-viewer inline `onHomeClick` now call `handlePageChange('dashboard')` instead of `setCurrentPage` directly, which activates the `timedNavRef` timer and triggers the `tab-loaded` dispatch.

---

## [0.7.7] - 2026-03-29

### Fixed

- **bantime / findtime validation**: regex now accepts all fail2ban time suffixes - `w`/`week`/`weeks`, `mo`/`month`/`months`, `y`/`yr`/`year`/`years` - values like `6months` or `1y` no longer trigger a false validation error
- **Config file viewer**: `jail.local` is now the default tab when opening the file editor (was `fail2ban.conf`)

---

## [0.7.6] - 2026-03-29

### Fixed

- **`parseJailIniFile` - multi-line values**: continuation lines (indented with whitespace) were silently dropped; the parser now detects them before trimming and appends them to the previous key's value - `ignoreip` with 20+ IPs spread across multiple lines is now fully read
- **Syntax highlighter - continuation lines**: indented value lines in `fail2ban.conf` / `jail.local` were rendered as plain gray; they are now coloured green like regular values

---

## [0.7.5] - 2026-03-29

### Added

- **Telegram webhook - bot verification**: new "Vérifier" button calls `POST /api/notifications/telegram/verify` (Telegram `getMe`) and displays the bot username inline; token and Chat ID are now validated client-side before save
- **Discord webhook - URL validation**: URL must match `https://discord.com/api/webhooks/…` format; shown as inline field error
- **Generic webhook - URL validation**: must start with `http://` or `https://`
- **Webhook form - required field markers**: name field marked `*` required across all webhook types
- **Fail2ban Config - Application section**: collapsible frame with green `✓ OK` badge when `dashboard.db` exists and fragmentation ≤ 20%; expanded by default
- **Fail2ban Config - NPM integration badge**: green `✓ NPM SQLite` or `✓ NPM MySQL` badge in the Integrations card header when NPM is configured; auto-opens and shows warning when not configured
- **NPM plugin - SQLite auto-detect**: "Détecter database.sqlite" button in PluginOptionsPanel probes `basePath/../database.sqlite` and neighbouring paths; shows green badge with resolved path on success
- **`POST /api/plugins/npm/detect-db`**: new backend endpoint that resolves `database.sqlite` from a given `basePath` using three candidate paths
- **`POST /api/notifications/telegram/verify`**: new backend endpoint proxying Telegram `getMe` to validate a bot token server-side

### Fixed

- **JailConfigModal - ignoreip**: `addIgnoreip()` now validates IP/CIDR format before adding to whitelist; invalid entries show an error message instead of silently adding bad values
- **TabJails - banIp** (×2 components): ban form validates IP/CIDR format before submit; button disabled and inline error shown for invalid input
- **Fail2banPathConfig - MySQL save**: host, user, and db fields are required; port validated as integer 1–65535 before calling the API; port field border turns red for out-of-range values
- **TabConfig - fmPurgeage**: changed from free-text to `type="number" min=0`; `persistDb()` blocks save if value is not a non-negative integer
- **JailConfigModal - port**: `handleSave()` validates port field accepts only `22`, `http`, `80,443`, or `80:443` formats
- **SettingsPage - publicUrl**: `handleSave()` validates URL starts with `http://` or `https://` before calling the API
- **SettingsPage - username**: added forbidden-characters check (`[\w.\-]` only) on top of existing min-3 length check; input border turns red inline

---

## [0.7.4] - 2026-03-29

### Added

- **NPM - MySQL / MariaDB backend support**: Fail2ban top-domains stats now work when NPM runs with a MySQL/MariaDB database; configure via a new toggle (SQLite file / MySQL) in Fail2ban > Config tab with host, port, user, password, and database fields
- **NPM integration - auto-check badge**: on page load the NPM integration frame automatically runs a connection check if a config is already saved; shows a green badge (domain count + source) or red error without requiring a manual click
- **`getNpmDomainMap()` helper**: internal async helper in `Fail2banPlugin` that abstracts SQLite vs MySQL access for the `/check-npm` and `/tops` routes; MySQL mode uses `mysql2/promise` with a 5-second connect timeout

### Changed

- **NPM config path**: SQLite path (`npmDataPath`) and MySQL credentials stored together under `npmDbType` selector; both saved via `POST /api/plugins/fail2ban/config` in a single settings object

---

## [0.7.3] - 2026-03-29

### Added

- **Plugins - test button per card**: each plugin card in Administration now has a visible `⚡ Test` button that calls the connection test and fires a toast notification (green = OK, red = error message)
- **Plugins - activation guard**: enabling a plugin now runs `testConnection()` first; if the test fails, activation is blocked and a red toast explains why - no more silent broken activations
- **Plugins - activation notifications**: every toggle (enable/disable) fires a toast via `notificationStore` with the result
- **Plugins - toggle spinner**: the toggle button shows a spinner while the connection test + activation is in progress
- **PluginOptionsPanel - save/test toasts**: saving or testing a plugin config from the options panel now also triggers a global `notificationStore` toast (in addition to the inline result)
- **Webhook test in edit form**: when editing an existing webhook, a `✉ Envoyer un test` button appears in the form footer; result displayed inline + as a global toast
- **Webhook test button in list**: the small invisible `RefreshCw` icon is replaced by a visible `⚡ Test` button with label
- **Discord/Telegram SVG icons**: logos now appear in webhook type badges and add-buttons (`public/icons/services/telegram.svg`, `src/icons/telegram.svg`)
- **Security > Protection - collapsible sections**: Attack Protection, Blocked IPs, and Active Features are collapsible frames (Active Features collapsed by default)
- **host-system plugin enabled by default**: on first start (no DB config), the host-system log plugin is auto-enabled since system logs are always present

### Changed

- **Fail2ban config split**: SQLite DB path is now only in Administration > Plugins (plugin options), NPM data path is only in Fail2ban > Config tab - no more duplication
- **`Fail2banPathConfig`**: each section (SQLite / NPM) renders only when the corresponding callback is provided - clean separation of concerns

### Fixed

- **`Fail2banPlugin.testConnection()`**: was using `existsSync` (existence only) with OR logic - now tests socket with `R_OK|W_OK` permissions AND SQLite readability; both required; detailed warnings logged
- **`NginxLogPlugin.testConnection()`**: empty catch block replaced with proper error logging (path + error code)
- **`HostSystemLogPlugin.testConnection()`**: journald bypass (was returning `true` unconditionally when journald enabled) now actually checks journal directory accessibility
- **`PluginsManagementSection`**: `!plugin.configured` guard now also fires a notification instead of only showing a temporary status badge

---

## [0.7.2] - 2026-03-29

### Added

- **Settings > Metrics - sub-tabs**: Prometheus, InfluxDB, and MQTT (Home Assistant) each have their own tab; MQTT is first
- **Settings > Metrics - MQTT toggles**: all checkboxes replaced with modern slide toggles (teal theme); each tab has its own save button and unsaved-changes banner
- **Settings > Notifications - sub-tabs**: split into "Notifications internes" and "Webhooks" tabs, each with a framed content area
- **Settings > Notifications - Webhook event triggers**: per-webhook toggle to select which events trigger a dispatch (ban auto, tentative, action manuelle)
- **Settings > Notifications - Webhook batching**: per-webhook batch window (0–60 min) and max-per-batch (1–50) configuration stored in `AppConfig`
- **Webhook dispatch service** (`WebhookDispatchService`): singleton service that actually fires webhooks on ban/action events - Discord (rich embeds), Telegram (HTML), generic HTTP (JSON); supports immediate and cron-batched delivery
- **Automatic ban webhooks**: `fail2banSyncService` dispatches a `ban` event for every new ban detected during non-initial sync
- **Manual action webhooks**: Fail2ban ban/unban API routes dispatch an `action` event with username attribution
- **Settings > Security - sub-tabs**: Protection, Utilisateurs, Réseau, Journaux; Auth settings moved to Utilisateurs; Network + CORS grouped under Réseau
- **Settings > Security > Protection - collapsible sections**: Attack Protection, Blocked IPs, and Active Features are now collapsible frames (Active Features collapsed by default)
- **Telegram SVG icon**: added to `public/icons/services/telegram.svg` and `src/icons/telegram.svg`; Discord and Telegram logos now appear in webhook type badges and add-buttons in the UI

### Changed

- Webhook route (`server/routes/notifications.ts`) extended to persist `events`, `batchWindow`, `maxPerBatch` fields
- Removed placeholder warning "Le déclenchement automatique sera actif dans une prochaine mise à jour" - webhook dispatch is now fully implemented

---

## [0.7.1] - 2026-03-29

### Added

- **Fail2ban > Backup - local snapshots**: config and DB snapshots stored in-app, auto-pruned (max 10 for config, max 5 for DB), with per-row download / restore / delete actions
- **Fail2ban > Backup - per-row download**: IPTables and IPSet backup entries now have a download button to save files locally
- **Fail2ban > Backup - DB export/import**: export only the 6 `f2b_*` tables as JSON; import with merge or replace mode
- **Fail2ban > Config - integration panel**: button order fixed (Test before Save for both SQLite and NPM fields); Save buttons changed from red to blue
- **Fail2ban > Backup - color unification**: backup/save actions = green, restore/import actions = orange, delete actions = red; section header badges keep distinct identity colors

### Changed

- `TabBackup` refactored into self-contained sub-components: `ConfigSnapshotPanel`, `ConfigRestorePanel`, `DbSnapshotPanel`, `DbImportPanel`, `IptBackupPanel`, `IpsetBackupPanel`
- All backup section grids use `alignItems: stretch` with sticky action buttons at card bottom

---

## [0.6.9] - 2026-03-28

### Fixed

- fix: replace `sudo bash <(curl ...)` with `curl ... | sudo bash` everywhere - process substitution fails when `/dev/fd` is unavailable (TabConfig UI, TabAudit UI, README.md, README.fr.md, docker-compose.yml, docker-compose.local.yml)

---

## [0.6.8] - 2026-03-28

### Docs

- docs: fix VACUUM docker-compose example - short-form mount `- /var/lib/fail2ban:/host/var/lib/fail2ban` cannot override a `:ro` parent mount; correct syntax uses `type: bind` with `propagation: shared`
- docs: update `docker-compose.yml`, `README.md`, `README.fr.md` with working VACUUM override and explanation

---

## [0.6.7] - 2026-03-28

### Fixed

- fix: `TypeError: ae.flatMap is not a function` on Fail2ban page in Docker - fallback SQLite path in `/status` route returned `jails` as a Record object instead of an array; changed to `Object.values(jailsMap)`

---

## [0.6.6] - 2026-03-28

### Fixed

- fix: Fail2ban SQLite VACUUM fails in Docker when host filesystem is mounted `:ro` - backend now detects EROFS/SQLITE_READONLY and returns `dockerReadOnly: true`; UI shows the exact docker-compose volume override to enable VACUUM

### Improved

- style: unify input field appearance across all Fail2ban tabs (`#161b22` background + 3-layer inset shadow + `borderBottom: #555`)
- style: convert Fail2banPathConfig.tsx from Tailwind classes to inline styles matching the PHP-palette design system

### Docs

- docs: document `:ro` vs VACUUM trade-off in `docker-compose.yml`, `README.md`, and `README.fr.md` - add commented-out rw override line for enabling VACUUM

---

## [0.6.5] - 2026-03-28

### Performance

- perf: add TTL route cache to Fail2banPlugin for slow endpoints (/status 8s, /history 30s, /tops 30s, /bans-today 5s, /config/parsed 60s)
- perf: /tops always computes 100 items (STORE_LIMIT) regardless of `limit` param - deduplicates concurrent TabStats (limit=100) and BanHistoryChart (limit=1) requests via shared cache key
- perf: delay initial checkConfigWarnings() call by 4s so /config/parsed (~6s) does not compete with /status+/history during first-load wave

---

## [0.6.4] - 2026-03-28

### Added

- **README.fr.md** - French mirror of the main README; link added at the top of `README.md`
- **i18n: `common` namespace** - shared keys for loading, saving, error, close, cancel, hide, refresh, save, edit, delete and their variants; used across all pages
- **i18n: `header` namespace** - all Header.tsx button titles, page titles, live/auto-refresh labels, update badge
- **i18n: `logViewer.types` namespace** - log file type labels (auth, daemon, access, error, syslog, subdomain…) now translated instead of hardcoded
- **i18n: `permissions` namespace** - Freebox permission labels and error messages
- **i18n: `fail2ban` namespace** - 150+ strings across 11 files now fully translated (tabs, status, actions, labels, tooltips, placeholders, errors, periods, attack categories, time-ago, views, config, jails, tracker, map, backup, stats)

### Changed

- **README.md** - fully translated to English (was French/English mix); French version moved to `README.md.fr`
- **CHANGELOG.md** - all French-language entries translated to English
- **`Header.tsx`** - 20+ hardcoded French strings replaced with `t()` calls; `useTranslation` added
- **`LogFileSelector.tsx`** - static `TYPE_LABELS` constant replaced with dynamic `t('logViewer.types.*')` calls
- **`permissions.ts`** - `PERMISSION_LABELS` replaced with i18n key lookups; `getPermissionErrorMessage` and `getPermissionShortError` now accept `TFunction` parameter
- **`PermissionBanner.tsx`** - uses `useTranslation`; hardcoded French string replaced
- **`SettingsPage.tsx`** - error/loading messages in 4 sub-components replaced with `common.errors.*` keys
- **`LogViewerPage.tsx`** - loading and error strings replaced with `common.*` keys
- **Fail2ban - `Fail2banPage.tsx`** - tab labels, time-ago strings, period labels migrated to i18n
- **Fail2ban - `TabJails.tsx`** - filter placeholders, view toggles, status labels, tooltips migrated
- **Fail2ban - `TabStats.tsx`** - stat card labels, section titles, loading states migrated
- **Fail2ban - `TabBackup.tsx`** - backup/import/export labels and error messages migrated
- **Fail2ban - `TabConfig.tsx`** - config labels, error messages migrated
- **Fail2ban - `TabMap.tsx`** - map loading, country filter labels migrated
- **Fail2ban - `IpModal.tsx`** - attack categories, geo labels, table headers migrated
- **Fail2ban - `TabTracker.tsx`** - DNS mode, geo, column headers migrated
- **Fail2ban - `TabBanManager.tsx`** - placeholders and error messages migrated
- **Fail2ban - `TabIPTables.tsx`** - chain/rule labels migrated
- **Fail2ban - `JailConfigModal.tsx`** - error and loading strings migrated
- **Fail2ban - `helpers.tsx`** - `StatusDot` status strings migrated

---

## [0.5.7] - 2026-03-27

### Fixed

- **IP modal log display** - filter out `/api/plugins/fail2ban/` lines from log entries (self-generated API calls were appearing as duplicates); log file sections with no remaining lines are hidden; line count badge reflects filtered count

---

## [0.5.6] - 2026-03-27

### Fixed

- **CI: upgrade GitHub Actions to Node.js 24** - updated all actions to latest versions (`actions/checkout@v6`, `docker/*@v4`/`v6`/`v7`) to eliminate Node.js 20 deprecation warnings before the June 2026 forced migration

---

## [0.5.5] - 2026-03-27

### Fixed

- **Docker build warnings** - suppressed deprecated transitive dependency warnings (`rimraf@3`, `glob@7`, `npmlog`) during `npm ci`; these come from `bcrypt` → `@mapbox/node-pre-gyp` build tools only, not runtime
- **CI: Docker Hub login** - added Docker Hub authentication before QEMU/buildx setup to avoid anonymous pull rate limits on GitHub Actions runners
- **Firewall tabs: `no-new-privileges` incompatibility** - `security_opt: no-new-privileges:true` prevents `sudo` from running, breaking `iptables-save`/`ipset list`/`nft`; commented out in firewall mode with clear explanation in all compose files and README

---

## [0.5.4] - 2026-03-27

### Fixed

- **Firewall tabs (IPTables / IPSet / NFTables) now work correctly in Docker** - `network_mode: host` is required (not just `cap_add: NET_ADMIN`) to share the host network namespace; without it the container saw its own empty namespace instead of the host rules
- **`security_opt: no-new-privileges:true` incompatible with firewall tabs** - this flag prevents `sudo` from elevating privileges, breaking `iptables-save`, `ipset list`, and `nft` commands; must be removed when using firewall tabs
- **JWT tokens invalidated on container restart** - JWT secret is now persisted in the SQLite `app_config` table on first start; subsequent restarts reuse the same secret instead of generating a new one
- **WebSocket endpoints unauthenticated** - `/ws/log-viewer` and `/ws/logs` now require a valid JWT token passed as `?token=` query parameter; connections without a valid token are rejected with code 4401
- **CORS misconfigured in production** - default changed from `true` (all origins) to `false` (same-origin only); set `CORS_ORIGIN` env var to allow a specific origin if needed
- **Path traversal in log viewer** - user-supplied `basePath` values containing `..` are now rejected
- **Path traversal in config import** - uploaded file paths are validated against the allowed config directory using `path.resolve()`
- **Public endpoints unprotected** - `/api/users/check` (20 req/min) and `/api/users/register` (5 req/min) are now rate-limited per IP

### Changed

- **`docker-compose.yml`** - clarified MODE A (bridge, default) vs MODE B (host network, firewall tabs) with inline examples; documented `PORT` vs `DASHBOARD_PORT` distinction; added reverse proxy examples (NPM, Nginx, Caddy, Traefik)
- **`docker-compose.test.yml`** - `security_opt: no-new-privileges` commented out (incompatible with firewall tabs in host network mode)
- **README** - firewall tabs section updated with all three incompatibilities (`ports:`, `no-new-privileges`, port change workflow); reverse proxy configuration examples added
- **Security headers** - added `X-Content-Type-Options`, `X-Frame-Options: DENY`, `X-XSS-Protection`, `Referrer-Policy`, `Permissions-Policy`; removed `X-Powered-By`

---

## [0.4.9] - 2026-03-26

### For users

> Real-time 24h chart, functional Domain column, and automatic refresh of Fail2ban events.

- **Rolling 24h chart** - The chart no longer shows fixed 24-hour slots (00h–23h) but always displays the **last 24 hours** from now, with data points every 30 minutes. The X axis shows exact times (e.g. `14:00`, `15:00`…) and updates continuously.
- **Domain column in Events** - The "Domain" column of the Events table (Jails tab) now displays the domain name of the attacked site for jails linked to Nginx Proxy Manager. Resolution uses the NPM database directly - more reliable than config files that may not exist.
- **Automatically refreshed events** - The Fail2ban events table reloads every 30 seconds in the background (paused when the tab is hidden).
- **Fixed double scrollbar** - The Jails page sometimes displayed two simultaneous scrollbars; this is now fixed.

---

### Technical

#### Backend - Fail2ban

- **`Fail2banPlugin.ts`** - Strategy 3 domain replaced: reads `<npm_base>/database.sqlite` (`proxy_host.domain_names`) via `better-sqlite3` in read-only mode, instead of nginx `.conf` files that may not exist for deleted hosts. `better-sqlite3` import added. `_debug_domains` field removed from `/audit` response.
- **`Fail2banSqliteReader.ts`** - `SLOT_SECS = 1800` (30 min). For `days=1`, `since` aligned to the 30-min boundary (`Math.floor(rawSince / 1800) * 1800`), slots indexed by `CAST((timeofban - since) / 1800 AS INTEGER)`, labels `HH:MM`. `slotBase` returned in response for frontend synchronization.

#### Frontend - Fail2ban

- **`BanHistoryChart.tsx`** - `buildHourlySlots()` replaced by `buildRollingSlots(history, slotBase)`: 48 slots of 30 min from `slotBase` to now, recalculated in real time via a 5s ticker. X labels displayed only on `:00` slots (one label per hour). Vertical "now" line removed.
- **`Fail2banPage.tsx`** - `slotBase` state added, fed from `fetchStatus`, passed to `BanHistoryChart`.
- **`TabJails.tsx`** - `AuditEnrichment._debug_domains` removed; debug panel removed. `fetchAudit` re-polls every 30s with `document.hidden` guard. Domain resolution via `enrichment.jail_domains[b.jail]`.

#### Frontend - Global

- **`App.tsx`** - `wrapWithBackground(content, fullscreen=true)`: `h-screen overflow-hidden` variant without `pb-20` for the Fail2ban page → removes the double scrollbar.
- **`TabAudit.tsx`** - Simplified: the Events/Logs sub-tab switcher removed; the Audit tab now only shows `TabJailsFiles` (Events have their own nav entry).
- **`TabBanManager.tsx`** - `FileBtn` component (styled file button hiding the native `<input type="file">`); responsive grid `minmax(min(100%,420px),1fr)`.
- **`TabConfig.tsx`** - `local_exists` field in `GlobalConfig`; extended DB stats (`bans`, `jails`, `logs`); `resetting` state for the maintenance button.

---

## [0.4.8] - 2026-03-25

### For users

> Refined Fail2ban interface: more compact header, 24h chart by hour, bantime and map fixes.

- **More compact header** - The main navigation bar is slimmer; the Clock and User badges take up less space to leave more room for content.
- **Wider Fail2ban menu** - The left sidebar of the Fail2ban plugin is slightly wider to display tooltips in full; the collapse arrow is always positioned on the right.
- **Centered ban notifications** - Ban alerts now appear at the top center of the screen, clearly visible without obstructing navigation.
- **24h chart: axis by hour** - In "24h" filter mode, the X axis displays all 24 hours (00h–23h) to see precisely what time bans occurred. Other periods automatically adapt the number of labels (7d → 7 labels, 1yr → ~13 labels…).
- **Fixed chart legend** - Clicking a jail name in the legend now actually hides its curve/bar and recalculates the Y scale accordingly.
- **Colored bantime** - The Bantime column in the Jails tab displays a color based on duration: green (< 1h), blue (1h–24h), orange (1d–30d), red (≥ 30d or permanent).
- **Exact bantime for all jails** - Jails whose ban duration was not present in config files (e.g. `recidive`, `apache-shellshock`) now retrieve the actual value via the Fail2ban socket.
- **Regex sections collapsed by default** - The two regex management sections in Settings are now closed on load to lighten the page; a badge shows the number of configured regexes.
- **Map: crash on first load fixed** - The Leaflet map no longer crashes on first display in development mode (Leaflet/MarkerCluster race condition resolved).

---

### Technical

#### Frontend - Fail2ban

- **`BanHistoryChart.tsx`** - `isHourly` prop passed to `BarChart`/`LineChart` sub-components; `effectiveMax` recalculated from visible jails only (legend fix); `labelCountForDays()` adapts label count by period; `buildHourlySlots()` generates 24 slots "00"–"23" for `days=1`.
- **`Fail2banPage.tsx`** - `granularity` state passed to `BanHistoryChart`; ban toasts recentered (`position:fixed, top:5rem, left:50%, transform:translateX(-50%)`); sidebar widened to 220px; `›`/`‹` button always aligned to the right.
- **`TabJails.tsx`** - Colored bantime badge: `bantime < 0 || >= 2592000` → red, `>= 86400` → orange, `>= 3600` → blue, otherwise green.
- **`TabMap.tsx`** - `loadScript()` fixed for React Strict Mode: if the `<script>` is already in the DOM, waits for the `load` event (via `_loaded` flag) instead of resolving immediately → fixes `L.markerClusterGroup is not a function`.

#### Backend - Fail2ban

- **`Fail2banPlugin.ts`** - `parseNum()`: regex `^(-?\d+...)` handles negative bantimes (`-1` = permanent) and the `w` unit (weeks); for jails whose `bantime/findtime/maxretry` is absent from config files, `getJailParam()` is called as fallback via the socket.
- **`Fail2banClientExec.ts`** - New method `getJailParam(jail, param)`: executes `fail2ban-client get <jail> <param>` and parses the returned numeric value.
- **`Fail2banSqliteReader.ts`** - `getBanHistoryByJail()` and `getBanHistory()`: when `days=1`, SQL query uses `strftime('%H', timeofban, 'unixepoch')` for hourly grouping; returns `granularity: 'hour' | 'day'`.

#### Frontend - Global

- **`Header.tsx`** - Reduced padding (`p-4` → `px-4 py-2`), logo `w-8 h-8` → `w-6 h-6`, plugin icons `w-5 h-5` → `w-4 h-4`.
- **`Clock.tsx`** - Container `px-4 py-2` → `px-2.5 py-1.5`, LED dot `w-2 h-2` → `w-1.5 h-1.5`, time text `text-sm` → `text-xs`.
- **`UserMenu.tsx`** - Button `px-3 py-2` → `px-2 py-1.5`, avatar `w-10 h-10` → `w-6 h-6`.
- **`SettingsSection.tsx`** - `collapsible`, `defaultCollapsed`, `badge` props added to `<Section>` with chevron animation.
- **`RegexManagementSection.tsx`** - Both sections (`customTitle`, `generatorTitle`) pass `collapsible defaultCollapsed`; counter badge on the custom section.
- **`SettingsPage.tsx`** - Removed redundant `<Section>` wrapper around `<RegexManagementSection />`.

#### Documentation

- **`README.md`** - Simplified: quick install section at the top, Fail2ban section with a single curl command, cleaned env table.

---

## [0.4.7] - 2026-03-25

### For users

> The Fail2ban plugin now works automatically in Docker, without manual group configuration.

- **Automatic Fail2ban socket access** - The container now detects Fail2ban socket permissions at startup and adapts automatically. No longer need to configure `FAIL2BAN_GID` in the `.env` file: the plugin activates as soon as `setup-fail2ban-access.sh` has been run once on the host.

---

### Technical

#### Docker - `docker-entrypoint.sh`

- **Dynamic GID detection** - Replaces the old static `chmod 660`. On each container start: `stat -c "%g"` reads the real GID of the socket, creates the corresponding group in Alpine (`addgroup -g $SOCK_GID fail2ban`), then adds `node` to that group. Works regardless of the GID used on the host, without any environment variable.
- **Explicit log message** - If `gid=0` (socket still `root:root`), displays a message pointing to `setup-fail2ban-access.sh`.

#### Docker - `docker-compose.yml`

- **Removal of `FAIL2BAN_GID` from `group_add`** - This `group_add` mechanism was inoperative because the `fail2ban` group does not exist in the base Alpine image (Docker silently ignores GIDs absent from `/etc/group`). The entry has been removed; the entrypoint now handles everything dynamically.

---

## [0.4.3] - 2026-03-25

### What's new for users

> Fail2ban plugin configuration check: clearer diagnostics and accurate status indicators.

- **Fail2ban check panel** - All status indicators (socket, daemon, SQLite, drop-in) now reflect the real state correctly. The daemon was previously shown as red even when Fail2ban was running - this is fixed.
- **Fix instructions hidden when OK** - The "See how to fix" button is now hidden for checks that pass. Only failed checks show repair instructions.
- **Paths displayed in full** - File paths (socket, SQLite database) are now shown on their own line, never truncated.
- **README** - Added Fail2ban plugin documentation section.

---

### Technical

#### Backend - `server/plugins/fail2ban/Fail2banPlugin.ts`

- **Daemon check**: was using `this.client?.ping()` which is only initialized when the plugin is already enabled → always null/false before first enable. Now creates a temporary `new Fail2banClientExec()` instance so the check works before the plugin is enabled.
- **Socket fix message**: updated to recommend `chmod 666` (instead of 660) to ensure Docker container access regardless of group. Includes drop-in file path and corrected content.
- **Drop-in fix**: removed the spurious `fix` message that appeared when `dropin.ok=true` but socket was inaccessible - that case now only appears in `socket.fix`.
- **SQLite path in response**: now returns `rawDbPath` (user-facing path, e.g. `/var/lib/fail2ban/fail2ban.sqlite3`) instead of the Docker-resolved internal path (`/host/var/lib/...`).
- **Daemon fix message**: now shows a clear "cannot check - socket inaccessible" message instead of silently returning red with no explanation.

#### Frontend - `src/components/PluginOptionsPanel.tsx`

- **"Voir comment corriger" hidden when `c.ok=true`**: changed `{hasFix && ...}` to `{hasFix && !c.ok && ...}`.
- **Path display**: moved from inline truncated `max-w-[200px]` to a dedicated sub-line with `break-all` so full paths are always visible.
- **Hardcoded helper text**: fixed `/host/var/lib/fail2ban/fail2ban.sqlite3` → `/var/lib/fail2ban/fail2ban.sqlite3`.

#### Documentation - `README.md`

- Added Fail2ban plugin entry in the Plugins section (features, tabs, requirements, configuration).

---

## [0.4.2] - 2026-03-25

### What's new for users

> Automatic update notifications and configurable default page on login.

- **Automatic update check** - LogviewR can now check whether a new version is available and notify you directly in the UI. A dismissable banner appears at the top of the screen when an update is ready (Docker image built on GHCR), with the exact command to run. Check frequency and enable/disable are configurable in Administration → General.
- **Configurable default page** - Choose which page opens after login: dashboard, log viewer, or the Fail2ban page with a specific tab pre-selected.
- **Reminder - Fail2ban plugin** _(available since v0.4.0)_ - If you run a server with Fail2ban, the dedicated plugin provides full monitoring: active jails, banned IPs, ban history, attack map, IP tracker, statistics, and ban management. Enable it in Administration → Plugins.

---

### Technical

#### Administration - Update checker

- **`server/routes/updates.ts`** - New version check module: primary method via GitHub Tags API, Docker image availability verified on GHCR (anonymous Bearer token + HEAD manifest check) before reporting an update; `dockerReady: boolean` field separate from `updateAvailable`.
- **`src/stores/updateStore.ts`** - Zustand store: `checkForUpdates`, `loadConfig`, `setConfig(enabled, frequency)`; `UpdateInfo` interface with `dockerReady` field.
- **`src/pages/SettingsPage.tsx` - `UpdateCheckSection`** - Enable toggle + frequency selector (1h/6h/12h/24h/7d); current version / latest version / GHCR build status display; conditional `docker compose pull && docker compose up -d` command block.
- **`src/App.tsx`** - Sticky dismissable banner (amber) shown only when `updateAvailable && dockerReady`; dismissal persisted per version in `localStorage['logviewr-dismissed-version']`; periodic polling based on configured frequency.

#### Administration - General tab

- **Default page** - Added `fail2ban` as a startup page option with tab selector (12 tabs), conditioned on plugin being enabled.
- **`server/routes/system.ts`** - Bug fix: `defaultPage`, `defaultPluginId`, `defaultLogFile` were never written in `PUT /api/system/general` (silent bug since initial implementation). Added `defaultFail2banTab`. Validation against `VALID_PAGES = ['dashboard', 'log-viewer', 'fail2ban']`.
- **`src/App.tsx`** - Effective navigation to configured default page on login (fetch `GET /api/system/general` in `useEffect([isUserAuthenticated])`).
- **DefaultPageSection flicker fix** - General tab no longer unmounts its content on tab switch (`display:none` instead of `&&`); module-level cache for fetched values; inline save indicator (12px spinner in title) with no layout shift.

#### Administration - UI

- **Notifications tab → Webhooks** - Renamed in `en.json` and `fr.json`.
- **Exporter - Removed "Log overview stats" card** - Stats block (files, .gz, active plugins, errors) removed from Exporter tab; related state and `useEffect` removed from `ExporterSection.tsx`.

#### Server log cleanup

- All non-essential `console.log` calls migrated to `logger.debug()` (gated, debug mode only) in: `BasePlugin`, `Fail2banPlugin`, `NotificationPlugin`, `AnalysisPlugin`, `HostSystemLogPlugin`, `fail2banSyncService`, `configService`, `routes/updates.ts`.
- `console.error` → `logger.error()` throughout; no sensitive data (tokens, API keys, full responses) appears in logs.

---

## [0.4.1] - 2026-03-25

### Fixed

- **BanHistoryChart** - Removed `overflow: hidden` on the card wrapper that was masking the SVG chart on view changes.
- **BanHistoryChart** - Clicking the card header no longer accidentally collapses the chart; the collapse toggle is now only on the dedicated `▾/▸` button.
- **Fail2ban - Scrolling** - Switching main tab (Fail2banPage) and switching view in TabJails (Cards/Table/Events) now automatically scrolls back to the top of the page; the chart was invisible because it was hidden above the viewport.
- **Search bars** - Correct centering in the toolbars of TabJails, TabJailsEvents, TabFiltres, TabActions, TabTracker, TabStats (pattern `flex:1; justify-content:center`).
- **Jails tables** - Removed `overflowX: auto` and excessive `minWidth` on the Events and Table tables to avoid unwanted horizontal scroll.

### Added

- **Shared IpModal** (`src/pages/fail2ban/IpModal.tsx`) - New IP detail modal shared across all tabs:
    - Header: IP (red monospace), recidivist badge if present in `recidive` jail, flag + city/country + organization.
    - 2-column block: Statistics (total bans, jail(s), last ban, first ban, attempts) | Whois/Network (country, organization, ASN, ISP, city).
    - **Ban in recidive** button (hidden if already a recidivist), with success/error visual feedback.
    - Scrollable history table (date, jail, duration, attempts) with sticky headers.
    - Auto-fetch geolocation if not provided by the calling context.
    - Exports: `IpModal`, `GeoInfo`, `toFlag`, `fmtBantime`.
- **Clickable IPs - TabTracker** - Updated to use the new shared `IpModal` (local component removed); known jails passed to the modal.
- **Clickable IPs - TabJailsEvents** - IPs in the Events table now open the detail modal.
- **Clickable IPs - JailCard (Cards view)** - Banned IPs in the jail card table now open the detail modal.
- **Clickable IPs - JailExpandedGrid (Table view)** - IPs in the "Bans < 5 min" and "Active banned IPs" columns open the detail modal.

---

## [0.4.0] - 2026-03-25

### Added

#### Fail2ban Plugin - Full integration

New Fail2ban monitoring plugin with a complete multi-tab interface, visually aligned with the PHP reference project `fail2ban-web`.

**Backend (`server/plugins/fail2ban/`)**

- `Fail2banPlugin.ts` - Express plugin with 20+ REST routes covering status, history, jails, bans, filters, actions, tracker, map, IPTables, IPSet, NFTables, configuration, audit.
- `Fail2banSqliteReader.ts` - Direct read of the fail2ban SQLite database (`fail2ban.sqlite3`) in read-only mode; active stats, daily history, top IPs/jails, hourly heatmap, unique IPs, expired bans.
- `Fail2banClientExec.ts` - Execution of `fail2ban-client` commands via Unix socket (ban, unban, reload, status) and system utilities (iptables, ipset, nftables).
- `fail2banSyncService.ts` - Periodic synchronization service SQLite → application DB.
- `f2b_ip_geo` table in application SQLite DB: IP geolocation cache with 30-day TTL.

**Frontend (`src/pages/Fail2banPage.tsx` + `src/pages/fail2ban/`)**

- **TabJails** - Table/cards/events/log files view of active jails; inline expansion with detailed config (bantime, findtime, maxretry, filter, actions, banned IPs); Active/All toggle to show configured but stopped jails (semi-transparent); integrated search filter; ban/unban/reload actions per jail.
- **TabStats** - Global statistics: top IPs, top jails, ban/attempt heatmap by hour, jail distribution, jail summary, period summary, attack types, latest events, IPSets.
- **TabTracker** - Table of currently banned IPs enriched with: reverse DNS resolution (with 10-min cache), IPSet membership per IP, on-demand geolocation (ip-api.com), IP detail modal with ban history.
- **TabMap** - Leaflet map (CDN, dark CartoCDN tile) with MarkerCluster clustering; progressive geolocation; country/region filter side panel with heat-colors; IP popup with link to Tracker.
- **TabBanManager** - Manual ban/unban interface with jail selection + IP input.
- **TabFiltres / TabActions** - View of filters and actions configured per jail with colored badges.
- **TabConfig** - Fail2ban configuration editor (jail.conf, jail.local, jail.d/) with visual diff and reload.
- **TabAudit** - Real-time tail of fail2ban.log with syntax highlighting.
- **TabNetworkRaw** - Raw IPTables / IPSet / NFTables display.
- **TabAide** - Integrated documentation.
- **BanHistoryChart** - Shared chart (bars or curves) displayed once for the Jails and Stats tabs; selectable period (24h, 7d, 30d, 6m, 1yr, All).
- **Topbar chips** - Real-time badges: active jails (blue), banned (red), failures (orange), active (green).
- **Toast notifications** - Automatic detection of new bans on each poll (every 30s) with animated toast.
- **Refresh badge** - Exact time of last refresh + relative age in the title bar.
- **Collapsible sidebar** - Left menu collapsible (icons only) with toggle in header and at bottom of menu.
- **Mini stat cards** - 6 cards (Active Jails, Active Bans, Active Failures, Total cumulative bans, Unique IPs, Expired 24h) with sparklines and ↑/↓ trend indicators.
- **Variable interpolation** - Resolution of `%(__name__)s` and `%(var)s` in filter/banaction badges of inactive jails.
- **JailConfigModal** - Quick edit modal for bantime / findtime / maxretry parameters with slider and step buttons.

**Design**

- Exact PHP palette: `bg0=#0d1117`, `bg1=#161b22`, `bg2=#21262d`, `border=#30363d`, `green=#3fb950`, `blue=#58a6ff`, `red=#e86a65`, `orange=#e3b341`, `purple=#bc8cff`, `cyan=#39c5cf`.
- PHP-style pills `.jdp-pill` (`border-radius: 6px`) in the expanded jail view.
- PHP-style chips `.chip` (`border-radius: 20px`, transparent background) in the topbar.

**Infrastructure**

- Unix socket `/var/run/fail2ban/fail2ban.sock` mounted RW in docker-compose.
- `docker-entrypoint.sh`: automatic `chmod 660` on socket at startup.
- Fail2ban SVG icon (`src/icons/fail2ban.svg`).

---

## [0.3.8] - 2026-03-13

### Added

#### Log Viewer – IP Filter (Apache, NPM, Nginx)

- **IPs or ranges to hide**: Option in plugin configuration (Settings > Plugins and config modal) to define IPs or CIDRs to exclude from display (one per line or separated by comma/semicolon).
- **Hidden by default**: Lines whose IP (columns ip, ipaddress, clientip, remoteip) matches the list are hidden; click the "Filtered: N" badge to show or hide these lines.
- **Badge in stats bar**: "Filtered: {{count}}" badge (or "Filtered: {{count}}") next to total/valid/filtered/unreadable indicators; the number indicates how many lines are currently hidden by the IP filter (0 when everything is shown).
- **Click on IP → modal**: Clicking an IP cell in the table, a modal offers to add this IP to the excluded IPs list; confirmation saves the plugin config and refreshes the list.
- **Utility**: `src/utils/ipFilterUtils.ts` (parseExcludedIps, isIpInExcludedList, isLogExcludedByIp, IPv4 and CIDR support).

#### Translations (i18n)

- Keys `excludedIpsLabel`, `excludedIpsPlaceholder`, `excludedIpsHelp` (pluginConfig); `ipFilterBadgeHidden`, `ipFilterBadgeAll`, `ipFilterTooltipShow`/`Hide`, `addIpToFilterTitle`/`Message`/`Confirm`/`Cancel` (logViewer).

---

## [0.3.5] - 2026-03-10

### Security

- **`tar` dependency**: Override updated `>=7.5.9` → `>=7.5.10` to fix the path sanitization vulnerability (Dependabot PR #6, `isaacs/node-tar@7bc755d`). Closed PR #6 (fixed directly via override).

---

## [0.3.4] - 2026-02-13

### Added

#### Log Stats – New charts and visualizations

- **Monthly heatmap**: `HeatmapChart` component (GitHub contributions style) to visualize request density by day over the month, displayed at day granularity.
- **Peak Hours**: `PeakHoursChart` component – request distribution by hour of day (bars, hour/minute granularity only).
- **Traffic by Day of Week**: `DayOfWeekChart` component – traffic distribution by day of the week.
- **Hour × Day Heatmap**: `HourDayHeatmap` component – hour/day cross heatmap to identify activity peaks (hour/minute granularity).
- **HTTP Status Trends**: `StatusTrendsChart` component – stacked area chart with monotone spline interpolation, SVG gradients, time X axis, value Y axis, detailed tooltip (time, values per code, percentage, total).
- **Bandwidth Over Time**: Bandwidth timeline chart cumulated per bucket via `totalBytes` in timeseries.
- **Bot vs Human Traffic**: `DonutChart` component + backend bot/human detection (`computeBotVsHuman`), displayed first in the HTTP tab.
- **Top 404 URLs**: Backend `computeTop404Urls` function + DualBarChart panel in the HTTP tab.
- **Response Time Distribution**: `ResponseTimeChart` component (avg, p50, p95, p99, max, buckets) + `computeResponseTimeDistribution` on backend.

#### Log Stats – Organization by tabs

- **Charts / HTTP / Top & Rankings tabs**: Tab navigation (TrendingUp, Shield, Trophy icons) to group content by category.
- **Floating navigation menu**: Updated dynamically based on active tab.

#### Log Stats – Source indicator

- **Source badge per section**: Each chart, table and TopPanel displays a colored badge indicating the data source (Apache = red, NPM = green, All = blue).
- **`SourceBadge` and `SectionHeading` components**: Reusable components to standardize source badge display across all sections.

#### Backend – Analytics enrichment

- **`statusGroups` per bucket**: `computeTimeseries` aggregates HTTP codes (s2xx, s3xx, s4xx, s5xx) per time slot.
- **`totalBytes` per bucket**: Cumulated bandwidth per bucket in timeseries.
- **`computeTop404Urls`**: Aggregation of URLs returning a 404 code.
- **`computeBotVsHuman`**: User-agent classification (bot/human) with percentage and top bots.
- **`computeResponseTimeDistribution`**: Calculation of avg, percentiles (p50, p95, p99), max and distribution buckets of response times.
- **Types**: New types `AnalyticsStatusGroups`, `AnalyticsBotVsHuman`, `AnalyticsResponseTimeBucket`, `AnalyticsResponseTimeDistribution`.

### Changed

#### Log Stats – Unified KPIs

- **Single KPI block**: Merged two KPI sections into a single block with source badge, colored date range (blue/amber), and hide/show button integrated in the header.
- **KPI tooltip**: The "Stats KPI" title shows an explanation of what KPIs are on hover (text from `kpiModalIntro`).
- **Removed "Understanding the numbers" modal** and the expandable help section (state, localStorage, API).

#### Log Stats – Section grouping

- **HTTP Codes + Methods**: The 3 old HTTP sections consolidated into 2 panels (HTTP Codes with table + distribution, Methods + Codes by domain).
- **Day of Week + Hour/Day Heatmap**: Grouped in the same frame (2-column grid).
- **Colored dates**: The dates in the range (KPI bar) are sky blue (start) and amber (end).

#### Log Stats – Improved HTTP Status Trends

- **Modern colors**: 2xx emerald green, 3xx bright blue, 4xx amber, 5xx bright red with vertical gradients.
- **Spline curves**: Monotone cubic interpolation instead of straight lines.
- **Time and value axes**: X axis with formatted labels (6 ticks), Y axis with scale (K/M), horizontal and vertical grid.
- **Enriched tooltip**: Time in blue, total, value per code + percentage, white dot and dashed line on hover.

#### Translations (i18n)

- Added all keys for new charts, tabs, days of the week, bot/human metrics, response times, navigation, and source.

---

## [0.3.3] - 2026-02-13

### Added

#### Dashboard – Global search

- **Active plugin filters**: Filter buttons only show plugins enabled in the application.
- **Results by category**: Grouped display by plugin (Host System, Apache, NPM, Nginx).
- **Declared host-system paths**: Uses configured files (systemBaseFiles, autoDetectedFiles, customFiles) in addition to scanning, aligned with the Log Viewer.
- **Count per file**: Colored badge (green/orange/red) for the number of occurrences per file; a single example line per file.
- **`.gz` files option**: "Include .gz files" checkbox (unchecked by default) to exclude or include compressed files in the search.
- **API**: `includeCompressed` parameter for `POST /api/log-viewer/search-all`; enriched response (`filesWithMatches`, `matchCountPerFile`, `matchesByPlugin`).

### Changed

#### Dashboard – Global search

- **Occurrence badges**: Only the number is colored (green ≤3, orange ≤10, red >10), the rest of the badge remains neutral.
- **Explicit plugin search**: When one or more plugins are selected, the search runs even if the plugin is disabled in config.

#### Build

- **Vite chunks**: Removed `vendor-icons` and `vendor-state` chunks to eliminate "Circular chunk" warnings (merged into `vendor`).
- **Dependencies**: `npm audit fix` – fix minimatch and rollup vulnerabilities (0 vulnerabilities).

### Fixed

#### Dashboard – Global search

- **includeCompressed**: Missing variable in the search service options destructuring.

---

## [0.3.2] - 2026-02-13

### Changed

#### Dashboard – Analysis / Error logs card

- **Collapsed by default**: only the header line visible (title + error count); click to expand.
- **Scan results**: folding removed, results always shown when the card is expanded.
- **Unanalyzed files (too large)**: folding kept.

#### Log Viewer – IPv6 in tables

- **IPv6 truncation**: "start…end" display to fit in cells (e.g. `2001:0db8:85…0370:7334`).
- **Tooltip**: Full IP on hover (columns ip, ipaddress, clientip, remoteip, upstream).
- **Utility**: `src/utils/ipUtils.ts` (isIPv6, truncateIPv6ForDisplay).

---

## [0.3.1] - 2026-02-13

### Added

#### Dashboard – Global search

- **Search frame**: New "Search" block at the top of the dashboard to search across all active plugin logs.
- **Plugin filters**: Buttons to limit the search to specific plugins (Host System, Apache, NPM, Nginx) or all.
- **Options**: Case sensitive, regular expression (regex).
- **Results**: Display of matches with plugin, file, line number and excerpt; click to open in the log viewer.
- **API**: `POST /api/log-viewer/search-all` (query, pluginIds, caseSensitive, useRegex, maxResults).
- **Compact UX**: Only the search bar visible by default (no empty frame); search icon on the left; content (filters, results) shown only when relevant.

### Changed

#### Administration – Tab reorganization

- **Regex tab**: moved into the Plugins tab as a separate category (section "Regex").
- **Debug tab**: moved into the Info tab as a separate category (sections App Logs, Log Levels, Diagnostics).
- **New tab order**: General, Plugins, Analysis, Notification, Theme, Security, Exporter, Database, Info.
- **Redirect**: old URLs/links to `adminTab=regex` or `adminTab=debug` automatically redirect to Plugins or Info.

#### Dashboard – Unanalyzed files (too large)

- **Enriched display**: Plugin (Host System, Apache, NPM, Nginx), size, full path; grouping by distinct plugin category.
- **Analyze button**: Success/error notification; "Analyzing…" indication during execution; explanatory tooltip; automatic expansion of results; file removed from the list once analyzed.

---

## [0.3.0] - 2026-02-13

### Security

- **Dependencies (npm overrides)**: Fix vulnerabilities reported by Dependabot and `npm audit`.
    - **minimatch**: override `>=10.2.1` to fix ReDoS (CVE, patterns with repeated wildcards). Transitive dependency via bcrypt → node-pre-gyp → rimraf → glob → minimatch.
    - **tar**: override `>=7.5.9` to fix arbitrary file read/write via hardlink (CVE). Transitive dependency via bcrypt → node-pre-gyp → tar.
    - After `npm install`, `npm audit` shows 0 vulnerabilities.

---

## [0.2.8] - 2026-02-13

### Added

#### Analysis / Error logs – System log integration (host-system)

- **Include host-system in scan**: host-system plugin files (syslog, auth.log, kern.log, daemon.log, mail.log, etc.) are scanned when the plugin is checked in Settings > Analysis. See [Doc_Dev/AUDIT_ERROR_SUMMARY_HOST_SYSTEM.md](Doc_Dev/AUDIT_ERROR_SUMMARY_HOST_SYSTEM.md).
- **Error/warn search for system logs**: Detection extended to syslog/journald formats (whole words `error`, `err`, `warn`, `warning`) in addition to `[error]`/`[warn]` tags (Apache/Nginx/NPM).

#### Analysis / Error logs – Access files and HTTP codes

- **Access files included**: For Apache, Nginx and NPM, access files (in addition to error files) are scanned; 3xx, 4xx, 5xx HTTP code counts.
- **4xx/5xx and error/warn badges**: Per plugin column (Apache/Nginx/NPM: 4xx, 5xx; NPM/Nginx/Host: error, warn). On clicking a file, details "Breakdown for this file" (4xx, 5xx, 3xx, error, warn).

#### Analysis / Error logs – UX and rescan

- **Results per plugin in columns**: Grid display (host-system, apache, npm, nginx) with collapsible "Scan results" section (collapsed by default).
- **Plugin order**: System, Apache, NPM, Nginx (results and Settings > Analysis options).
- **Explicit rescan**: `POST /api/log-viewer/error-summary/invalidate`; the card's Refresh button invalidates the cache and restarts a scan. Message after saving Analysis inviting to refresh the card.

#### Settings > Analysis

- **Explanatory text**: "Current search" (error + access files, [error]/[warn] and 3xx/4xx/5xx); description under "Security check". Two-column layout (Error summary | Security check).
- **Plugins to include**: Plugin icons (host-system, apache, npm, nginx) next to toggles. Note on Apache/Nginx (plugin enabled + path containing error logs).

#### Administration

- **User management**: Frame moved from General tab to Security tab (displayed first, admin only).
- **Security**: "Blocked IPs and accounts" and "CORS configuration" sections displayed in two columns (grid `lg:grid-cols-2`).

#### Documentation

- **Audits**: [Doc_Dev/AUDIT_ERROR_SUMMARY_HOST_SYSTEM.md](Doc_Dev/AUDIT_ERROR_SUMMARY_HOST_SYSTEM.md), [Doc_Dev/AUDIT_ADMIN_OPTIONS.md](Doc_Dev/AUDIT_ADMIN_OPTIONS.md). README: Analysis / Error logs section, host-system audit link; Documentation > Audits and design.

### Changed

#### Analysis / Error logs

- **Backend**: Per-file counts with detail `count4xx`, `count5xx`, `count3xx`, `countErrorTag`, `countWarnTag`; `countLevelFromRawLineBreakdown()` for tags and HTTP codes.

---

## [0.2.7] - 2026-02-13

### Fixed

#### Log Viewer – Large files

- **Stack overflow on large files**: with logs of 45 MB or more, the date range calculation (`logDateRange`) caused "Maximum call stack size exceeded" due to `Math.min(...timestamps)`. Replaced by a `for` loop to avoid stack overflow.

### Added

#### Log Viewer – Default file on first use

- **Automatic selection**: for NPM, Nginx and Apache, a default access log file is selected when the user opens the viewer for the first time (without a last file or custom setting).
- **Priority by plugin**: NPM → `default-host_access.log` or first `proxy-host-*_access.log`; Nginx/Apache → `access.log`.

#### File selector – "Hide empty" option

- **"Hide empty" toggle**: replaces the "Hide empty files" checkbox with a modern toggle (Log Stats style).
- **Default value**: enabled by default (hides .gz files and 0-byte files).
- **Persistence**: user preference saved in `localStorage` (`logviewr_hide_empty_files`).

### Changed

#### Log Viewer – UX

- **Shortened label**: "Sans vides" (FR) / "Hide empty" (EN) instead of "Masquer fichiers vides".

---

## [0.2.6] - 2026-02-13

### Added

#### Log Stats – Stats KPI and explanatory modal

- **"What is a KPI?" modal**: Info button next to the Stats KPI title opens an explanatory modal (definition, HTTP log context, use cases). Closed by clicking outside, Escape key or Close button.
- **Translations**: `kpiModalTitle`, `kpiModalIntro`, `kpiModalLogs`, `kpiModalUse`, `kpiModalClose` (fr/en).

### Changed

#### Log Stats – Display and UX

- **Improved Stats KPI**: each indicator in a card with border, icons (Activity, Globe, AlertTriangle, FileText, HardDrive), 2/3/5-column grid based on screen, values in `text-lg`.
- **Requests over time**: default display in **curve** mode instead of bars (TimelineChart).

---

## [0.2.5] - 2026-02-13

### Added

#### Log Stats – Tooltips and panels

- **Portal tooltips**: all tooltips (Top URLs, Top Referrers, Top IPs, Top HTTP codes, Top Browsers, Top User-Agents, Referrer URLs, HTTP Status Codes, Requested Files) are rendered via `createPortal` in `document.body` to avoid any masking by overflow or z-index.
- **Always-visible tooltips**: z-index 99999, fixed position, opaque background (`rgb(17, 24, 39)`) to avoid transparency imposed by the theme (`themes.css` replaces `bg-gray-900` with `var(--bg-tertiary)`).
- **View toggle button**: Maximize2/Minimize2 icon in each Top panel to display 5 results or the full list.
- **Translations**: `showAllItems` (Show all), `showLimitedItems` (Limited view (5)).

### Changed

#### Log Stats – Layout and display

- **HTTP Status / Methods distribution**: thinner bars (`h-3`), count and percentage on a single line (`whitespace-nowrap`), bar alignment with fixed count column (`min-w-[5.5rem] text-right`), adapted label (4rem for codes, 7rem for methods).
- **Top panels**: Top URLs and Top Referrers on the first row (2 columns); Top IPs, Top Status, Top Browsers on the second row; Top User-Agents on a dedicated row (same width as Top Referrers).
- **Default TopPanel**: display of 5 results without scroll; click the icon to show all.
- **Extracted TopPanel**: component moved to module level to avoid resetting `showAll` state on each parent render.
- **Enriched tooltips**: content (Hits, Total %), separator, improved padding and borders.

---

## [0.2.4] - 2026-02-13

### Added

#### Log Stats (GoAccess style)

- **Full-screen page**: Graphical log statistics (KPI, Stats KPI, timeline, Time Distribution, Unique Visitors, HTTP Status Codes, Referring Sites, Virtual Hosts, Referrer URLs, Requested Files, top panels), inspired by [GoAccess for Nginx Proxy Manager](https://github.com/xavier-hernandez/goaccess-for-nginxproxymanager).
- **Footer button**: Access to Log Stats page next to Analytics.
- **Analytics API**: Endpoint `GET /api/log-viewer/analytics` with `pluginId`, `from`, `to`, `bucket`, `topLimit`, `fileScope`, `includeCompressed`.
- **Plugin filter**: All (NPM + Apache), NPM or Apache.
- **Time range**: 1h, 24h, 7d, 30d + custom (datetime-local).
- **File scope**: Last file only or all files (access.log, .1, .2, etc.).
- **.gz option**: Include compressed files (if enabled in Settings > Plugins).
- **Requests over time**: Toggle Bars / Curve + X axis with spaced date/time labels.
- **Readable X axes**: Time markers (6 graduations) and vertical grid on Time Distribution and Unique Visitors.
- **Dual curves**: Time Distribution and Unique Visitors (DualLineChart).
- **Table panels**: HTTP Status Codes, Referring Sites, Virtual Hosts, Referrer URLs (left label, right bars).
- **HTTP codes by domain**: Detailed host + status panel.
- **Extended Stats KPI**: valid requests, failed requests, not found, static files.
- **Info and tooltips**: "Understanding the numbers" section + tooltips on badges.
- **Documentation**: `Doc_Dev/LOG_ANALYTICS_GRAPHS_GOACCESS.md`.

---

## [0.2.3] - 2026-02-10

### Fixed

#### Header – Log selector icon flickering

- **Hover flicker**: buttons (Files, History, Regex, Play, Stop, Refresh, Parsed/Raw mode) were wrapped in a `Tooltip` component (inline-flex span), causing hover enter/exit events and flickering. Replaced with native `title` attribute on buttons. Removed `fadeInDown` animation from plugin dropdown and `transition-transform` from chevron.

#### Changelog in Docker version

- **Changelog unavailable in Admin > Info**: `CHANGELOG.md` was not copied into the final Docker image. Added a `COPY` in the Dockerfile to include `CHANGELOG.md` at the container root (`/app/CHANGELOG.md`), so the `GET /api/info/changelog` route returns content in Docker.

#### Raw logs view – Frame height

- **Frame too small**: the scrollable raw logs area had a fixed height `max-h-[600px]`. Replaced with `min-h-[400px] h-[calc(100vh-15rem)]` to adapt height to viewport while keeping the "Lines per page" choice and pagination.

### Changed

#### Admin > Info – "About" text

- **Tagline and description (EN/FR)**: wording updated to clarify that LogviewR **reads local log files** (machine or container) and that **no outbound connection** to servers is required, which is preferable for security. The `tagline` and `aboutDescription` keys were modified in `en.json` and `fr.json`.

#### Apache – Custom regexes and option display

- **Custom regex used for parsing**: when a custom regex is saved for an Apache file (access), the backend was using `CustomLogParser` without column mapping. Now, for the Apache plugin and the access type, the custom regex is passed to `ApacheParser.parseAccessLineWithCustomRegex()`: columns (ip, vhost, method, url, status, size, referer, userAgent) are correctly populated.
- **Default access regex**: the default regex for Apache access (editor and default-regex API) is now `APACHE_ACCESS_VHOST_COMBINED_REGEX` (vhost_combined format with `%t` first).
- **Regex options: 3 generic entries + Custom**: in "Files detected with regex" (Settings > Plugins > Apache), display of only **access.log**, **error.log** and **access\_\*.log** (generic editing). Files whose regex was edited via the viewer header appear as **Custom**; a Custom entry replaces the corresponding generic entry (no duplicate). **Reset** button shown for any Custom entry or when the regex differs from the default.
- **access.\*.log recognition**: files of type `access.home32.myoueb.fr.log` or `access.ip.myoueb.fr.log` are now assigned to the **access\_\*.log** slot for applying the vhost_combined regex (fix for VIRTUAL HOST / STATUS / METHOD / URL display).

#### NPM – Regex option grouping

- **Regex options: 10 generic entries + Custom**: in "Files detected with regex" for NPM, display of **proxy-host-\*\_access.log**, **proxy-host-\*\_error.log**, **dead-host-\*\_access/error**, **default-host_access/error**, **fallback_access/error**, **letsencrypt-requests_access/error**. A regex saved for an entry applies to all matching files. Same Custom logic as Apache (replace generic, no duplicate). Regex resolution by key via `getNpmRegexKeyForPath()`.

#### Nginx – Regex option grouping

- **Regex options: 2 generic entries + Custom**: for Nginx, display of **access.log** and **error.log** only; one regex per type applies to all access/error files. Resolution via `getNginxRegexKeyForPath()`.

#### i18n

- **Regex option hints**: added `apacheRegexHint`, `npmRegexHint` and `nginxRegexHint` in locales (fr/en), displayed above the list in the "Files detected with regex" section for Apache, NPM and Nginx.

---

## [0.2.2] - 2026-02-10

### Changed

#### Script update-version.sh

- **Integration of `commit-message.txt` in `--tag-push`**: the `--tag-push` mode now uses `git commit -F commit-message.txt` instead of the generic message `"release: v$NEW"`. If the file is absent or does not mention the version, automatic fallback with warning.
- **Addition of `server/routes/system.ts`** (step 5): the `appVersion` fallback in `system.ts` is now automatically updated by the script (it was previously forgotten).
- **Intelligent detection of commit-message.txt**: after the bump, the script checks if `commit-message.txt` exists and mentions the correct version (green check / yellow warning / template generation).
- **Improved output**: numbered commands 1-2-3 at the end of the script, option "re-run with --tag-push", all-in-one with `git commit -F commit-message.txt`.
- **Flexible argument parsing**: the order of `--tag-push` / version no longer matters.

---

## [0.2.1] - 2026-02-10

### Fixed

#### NPM Plugin – error.log file parsing

- **`proxy-host-*_error.log` files not shown in table**: the `determineLogType()` method in `NpmLogPlugin.ts` checked `proxy-host` before `error` in the filename. A `proxy-host-12_error.log` file was classified as `access` instead of `error`, the access parser failed on Nginx error lines, and all lines remained unparsed. The check order is now reversed: `error` is tested first.
- **NPM error parser without PID/TID support**: `NpmParser.parseErrorLine()` had only one basic regex that didn't handle the `497#497:` (PID/TID) format ubiquitous in Nginx error logs. Added the PID/TID format as in `NginxParser`, with extraction of `pid` and `tid`.
- **Missing `pid`/`tid` columns for NPM error logs**: `getColumns('error')` returned `['timestamp', 'level', 'message']`. Aligned with Nginx with `['timestamp', 'level', 'pid', 'tid', 'message']`.

#### LogTable – Timestamp badge overflow

- **Timestamp badge overflowing the column**: timestamp width was 146px (access) and 158px (error), insufficient for the mono fr-FR badge "08/02/2026 13:30:06" (~149px badge + 32px cell padding = 181px minimum). Width unified to 185px for all plugins and logTypes.

### Changed

#### LogTable – Column unification

- **Centralized column widths**: replacement of ~110 lines of duplicated `if/else` (error vs non-error branch) in `colgroup` by a single `COLUMN_WIDTHS` object (single source of truth for 30+ columns). Any common column now has the same width regardless of plugin or logType.
- **Unified cell padding**: removed special `px-5` padding for error logs. All cells and headers use `px-4 py-3` uniformly.
- **Completed `getColumnType`**: added `port` in numeric columns, `action` in badge columns.
- **Completed `getColumnDisplayName`**: added missing display names (`tid` → TID, `protocol` → Protocol) and defensive aliases (`severity`, `statuscode`, `httpcode`, `urlpath`, `user-agent`).
- **`COLUMN_WIDTHS` with defensive aliases**: added column name variants (`severity`, `statuscode`, `httpcode`, `urlpath`, `user-agent`) to ensure correct widths even with custom parsers.

---

## [0.2.0] - 2026-02-08

### Added

#### Internationalization (i18n)

- **Complete administration translation**: namespaces and keys for all tabs (Exporter, Database, Analysis, Notifications, Debug, Info). All texts use `t()` with `fr.json` / `en.json`.
- **Analytics page**: `analytics` namespace (titles, plugin sections, largest files, database, user info, roles). `AnalyticsPage` component fully translated.
- **Log View (LogTable)**: `logViewer` namespace for pagination (lines per page, page X of Y), stats (total/valid/filtered/unreadable lines), cell tooltips (HTTP codes, size, GZIP, upstream, response time, level, HTTP method). Applies to Apache, Nginx, NPM and System.
- **Footer**: `footer` namespace for Analytics and Administration button tooltips, and detailed tooltips for stats badges (readable files, total size, .gz size).

#### Footer – UX

- **Button tooltips**: hover tooltips for Analytics button ("Statistics and detailed info") and Administration button ("Settings and administration"). Detailed tooltips for stats badges (files, size, .gz).
- **Icon-only buttons**: Analytics and Administration buttons displayed as icon only (no text) for a more compact footer.
- **Click effect**: visual feedback on click for navigation buttons (Analytics, Administration, plugins) via `active:brightness-90`, without shifting other buttons.

#### Tooltip component

- **Reliable display**: tooltip rendered in a portal (`createPortal` to `document.body`) to avoid any masking by the footer (overflow, z-index). Z-index raised to 10000.
- **Position**: position calculated in `useLayoutEffect` before display to avoid a flash at (0,0). Constraints to stay within viewport.
- **`wrap` option**: long tooltips (stats badges) with line wrapping and `max-w-sm`.

### Changed

#### License

- **Project license**: display in the Info tab changed from "Private" to "Public, MIT" (fr.json / en.json, key `info.licenseValue`).

#### Versions

- **Server version fallback**: default value in `server/index.ts` and `server/routes/system.ts` aligned on `0.2.0` when `package.json` is not readable.

---

## [0.1.16] - 2026-02-08

### Fixed

#### Dashboard / Footer – Plugin stats in Docker

- **Stats at 0 in Docker**: the `GET /plugins/:pluginId/stats` routes and the "all plugins" aggregation were using `getDefaultBasePath()` instead of the saved path in database. They now use `getEffectiveBasePath()`: statistics (Total, Readable, Size) in the dashboard and footer reflect the configured path (e.g. `/home/docker/nginx_proxy/data/logs` for NPM).

#### Theme – Live animation settings

- **Sliders without effect**: by passing a second instance of the settings (`animationParametersForBackground`) to the background, sliders (speed, colors, etc.) were only updating the context, not the displayed animation. When a single animation is selected, the background now receives the same parameters as the Settings panel (`backgroundParams` = context parameters), so settings apply in real time.
- **Speed and animation out of sync (same tab)**: `StorageEvent` does not fire in the tab that modifies `localStorage`. Custom events added (`logviewr_animation_speed_sync`, `logviewr_full_animation_id_sync`) so that all instances of the `useBackgroundAnimation` hook (App + Settings) receive speed and animation selection changes in real time.

### Added

#### Theme – Animations

- **"Reset" button**: next to the "Animation settings" title, a button resets all current animation parameters to their default (ideal) values.
- **Stars animation**: **Star color (palette)** parameter (`starColor`, color type, default `#6eb5ff`); if set, gradient and background use this color (with `hexToDarkHsl` helper for dark tones).
- **Sidelined animation**: **Line color (palette)** parameter (`lineColor`, color type, default `#a78bfa`); if set, strokes and glow use this color.

### Changed

#### Theme – Particle waves

- **Max speed and responsiveness**: Speed parameter extended (max 8 → 15, default 0.5 → 0.8); time divisor 5000 ms → 1500 ms; wave phase amplified (`phaseSpeed = waveSpeed * 2.5`) for a visible effect at max speed. The Speed slider (and global multiplier) has a clear impact on the animation.

---

## [0.1.15] - 2026-02-08

### Fixed

#### Docker – NPM plugin and custom path

- **Empty file list in Docker**: when the Log Viewer page calls the API without sending the `basePath` parameter (`files-direct` route), the backend was always using the plugin's default path (`/var/log/npm`) instead of the saved path in database (e.g. `/home/docker/nginx_proxy/data/logs`). A `getEffectiveBasePath()` function has been added: priority 1) request value, 2) saved path in database (plugin config), 3) plugin default. The `files`, `files-direct`, `scan` and `detected-files` routes now use this effective path. The path configured in Settings → NPM plugin is thus respected in Docker without having to declare an additional volume.

### Changed

#### Theme – Background animation

- **"Speed" slider (All cycle)**: display of value with multiplier unit (×), range 0.3× to 3.0×; explanatory label and tooltip (slow/fast); use of `speedToMultiplier` from `useBackgroundAnimation`.

#### Docker

- **docker-compose.yml**: comment added clarifying that the custom NPM path (e.g. `/home/docker/nginx_proxy/data/logs`) does not need to be declared as a volume: the `/: /host:ro` mount already exposes the entire host, the app resolves the path automatically.

---

## [0.1.10] - 2026-02-08

### Fixed

#### Docker – Plugin paths

- **Absolute host paths in options**: in Docker, any absolute path entered in a plugin's options (e.g. `/home/docker/nginx_proxy/data/logs`) is now prefixed by `HOST_ROOT_PATH` (`/host` by default). The container thus accesses the correct directory (e.g. `/host/home/docker/nginx_proxy/data/logs`), notably when `/var/log/npm` on the host is a symlink to another directory.
- **NPM plugin**: use of `resolveDockerPathSync` (testing both variants `/host/logs/npm` and `/host/var/log/npm`) and diagnostic logs on `testConnection` or `scanLogFiles` failure (tested path + `docker exec` command to verify).

### Changed

#### Apache and NPM plugins

- **Apache / NPM alignment**: Apache now uses `resolveDockerPathSync` and the same diagnostic messages as NPM on connection or scan failure. Both plugins share the same path resolution logic and regex for files (rotation `.log.1`, compression `.gz`/`.bz2`/`.xz`).
- **BasePlugin**: `resolveDockerPathSync` extended to handle any absolute host path (not just `/var/log`) by prefixing it with `/host` when the app runs in Docker.

---

## [0.1.9] - 2026-02-08

### Added

#### Docker

- **HOST_IP indication at startup**: in Docker, if `HOST_IP` is not defined, a message in the logs reminds to define `HOST_IP` in the `.env` (e.g. `HOST_IP=192.168.32.150`) to display the host machine's IP in the banner instead of the Docker gateway

### Fixed

#### NPM Plugin (Docker)

- **NPM files visible in Docker**: the NPM plugin now applies `convertToDockerPath()` on the `basePath` (like Apache and Nginx), so that `/var/log/npm` is converted to `/host/logs/npm` or `/host/var/log/npm` and NPM log files display correctly

### Changed

#### Docker

- **docker-compose.yml**: reinforced comments for `HOST_IP` (recommendation and example 192.168.32.150)

---

## [0.1.8] - 2026-02-08

### Added

#### Log Viewer – Live mode and Auto-refresh

- **Play button in header**: once a file is selected, display a Play button opening a menu
    - **Live (real-time)**: existing WebSocket follow (tail -f)
    - **Auto-refresh**: periodic HTTP reload with chosen interval (2s, 5s, 10s, 15s, 30s)
- **Square button (Stop)**: stops Live mode or Auto-refresh
- **Persistence**: the chosen interval for Auto-refresh is saved in `localStorage` (`logviewer_auto_refresh_interval_ms`)
- Constants `AUTO_REFRESH_INTERVALS_MS`, `AUTO_REFRESH_DEFAULT_MS` and `AUTO_REFRESH_STORAGE_KEY` in `src/utils/constants.ts`
- Compatible with parsed mode and raw mode: auto-refresh uses the same logic as the Refresh button

### Changed

#### Dependency security

- **npm overrides**: `tar` >= 7.5.7 and `esbuild` >= 0.25.0 to fix vulnerabilities (Dependabot) without upgrading to bcrypt 6 or vitest 4

---

## [0.1.7] - 2026-02-08

### Added

#### Footer

- **`.gz` size badge**: New badge displaying the total size of compressed log files (.gz)
    - Displayed only if at least one plugin has .gz files (and "Read .gz" option enabled)
    - Green style (emerald), Archive icon, explanatory tooltip
    - Calculation via double stats call (quick=true for non-.gz, without quick for total) then difference

#### Scripts

- **update-version.sh**: Version update script adapted for the LogviewR project
    - Updates `package.json`, `src/constants/version.ts` and `README.md` (badge, release link, text)
    - Reads current version from `package.json`; suggests patch version if no argument
    - Reminder to add an entry in `CHANGELOG.md` and suggested git commands
    - Portable macOS/Linux (sed in-place), ANSI colors if TTY

### Changed

#### Header / Clock

- **Clock LED indicator**: Color and animation aligned with theme
    - Fixed yellow color replaced by `var(--accent-primary)` (follows theme)
    - New `clockLedGlow` animation (2s breathing): opacity and halo (box-shadow) in loop
    - Animation defined in `src/index.css`, applied on the Clock component dot

#### Footer

- **Stats badge labels**: "size" badge tooltip clarified: "Total size of uncompressed log files"
    - Stats state extended with `totalSizeGz` for the new .gz badge

---

## [0.1.4] - 2026-01-03

### Fixed

#### Plugin Options Panel

- **Auto-refresh issue**: Fixed automatic refresh that was overwriting user input when editing `basePath` field
    - Added debounce (500ms) for `basePath` field auto-save
    - Added debounce (1s) for detected files reload after `basePath` changes
    - Prevents file list from reloading while user is typing
    - User modifications are no longer overwritten during editing

#### Docker Path Conversion

- **Apache and Nginx plugins**: Fixed Docker path conversion for log files
    - Added `convertToDockerPath()` method in `BasePlugin` for automatic path conversion
    - Converts `/var/log/apache2` to `/host/logs/apache2` (or `/host/var/log/apache2` as fallback)
    - Converts `/var/log/nginx` to `/host/logs/nginx` (or `/host/var/log/nginx` as fallback)
    - Handles all paths starting with `/var/log` automatically
    - Works correctly even when `/host/logs` symlink doesn't exist

#### Host System Plugin

- **Docker path fallback**: Improved fallback mechanism for log base path
    - Uses `/host/var/log` directly when `/host/logs` symlink doesn't exist
    - Prevents "Connection failed" errors when symlink creation fails
    - Better compatibility with read-only filesystems

#### HTML Validation

- **Nested buttons**: Fixed React hydration error caused by nested `<button>` elements
    - Replaced parent buttons with `<div>` elements using `role="button"` and `tabIndex={0}`
    - Added keyboard navigation support (Enter and Space keys)
    - Applied to "Fichiers de logs système" and "Fichiers détectés avec regex" sections
    - Maintains full functionality and accessibility

#### TypeScript Errors

- **Type conversions**: Fixed TypeScript errors for `HostSystemPluginConfig` type conversions
    - Added `as unknown as` intermediate conversion for safe type casting
    - Fixed type mapping for 'user' and 'cron' log types in auto-detected files
    - Improved type safety in plugin configuration handling

### Added

#### Log File Permissions

- **Docker permissions**: Added automatic configuration for reading system log files
    - Container automatically adds `node` user to `adm` group (GID 4)
    - Allows reading files owned by `root:adm` with permissions `640`
    - Configurable via `ADM_GID` environment variable for custom GID
    - Supports reading auth.log, cron.log, daemon.log, syslog, and other system logs

#### Documentation

- **README updates**: Added comprehensive documentation for log file permissions
    - Section explaining Docker permissions configuration
    - Instructions for handling files with restrictive permissions (600)
    - Examples for fixing permissions on php8.0-fpm.log and rkhunter.log.1
    - Security notes about adm group usage

### Changed

#### Docker Configuration

- **docker-compose.yml**: Added `group_add` configuration for adm group
    - Automatically adds container to adm group for log file access
    - Configurable via `ADM_GID` environment variable (default: 4)

#### docker-entrypoint.sh

- **Group management**: Enhanced entrypoint script to add node user to adm group
    - Creates adm group with standard GID 4 if it doesn't exist
    - Adds node user to adm group for log file access
    - Works seamlessly with Docker volume mounts

---

## [0.1.3] - 2026-01-03

---

## [0.1.2] - 2025-01-28

### Changed

#### UI/UX Improvements

- **Header file selector**: Removed file count badge from "Fichiers de logs" button - count now only displayed on plugin icon badge
    - Cleaner header interface
    - File count remains visible on plugin icon for quick reference
- **Log table statistics**: Improved statistics badges display
    - Added file size badge (displayed first, before other badges)
    - Removed "Statistiques :" label text - only badges are now displayed
    - File size badge uses purple color scheme to differentiate from other badges
    - File size formatted automatically (B, KB, MB, GB)
- **Filter badges layout**: Enhanced filter badges display for better readability
    - Filter titles and badges now displayed on a single line with separator "|"
    - Applied to "Niveau", "Code HTTP", and "Méthode HTTP" filters
    - More compact and consistent layout
    - Better use of horizontal space

### Technical Details

- **Frontend**:
    - Updated `Header.tsx` to remove file count from file selector button
    - Updated `LogTable.tsx` to add file size badge and remove statistics label
    - Updated `LogFilters.tsx` to display filter titles and badges on single line
    - Added `fileSize` prop to `LogTable` component
    - Updated `LogViewerPage.tsx` to pass file size from `availableFiles` to `LogTable`

## [0.1.1] - 2025-01-28

### Added

#### Log Viewer Improvements

- **Automatic log loading**: Logs are now automatically loaded when a file is selected, eliminating the need to click "Refresh"
    - Automatic loading triggered when `selectedFilePath` or `selectedLogType` changes
    - Seamless user experience with immediate log display
- **Custom regex editor**: New modal for editing custom regex patterns for log files
    - `RegexEditorModal` component with full regex editing capabilities
    - Display of default regex pattern (if available) for the selected log type
    - Real-time regex testing with sample log lines
    - Visual feedback showing capture groups and matches
    - Validation of regex syntax before saving
- **Regex editor button in header**: Quick access to regex editor from the log viewer header
    - Button with `Code` icon next to the file selector
    - Only visible when a log file is selected
    - Opens the regex editor modal for the current file
- **Backend API for custom regex**: New API endpoints for managing custom regex patterns
    - `GET /api/log-viewer/plugins/:pluginId/default-regex` - Get default regex for a log type
    - `GET /api/log-viewer/plugins/:pluginId/regex-config` - Get custom regex for a file
    - `PUT /api/log-viewer/plugins/:pluginId/regex-config` - Save custom regex for a file
    - Custom regexes stored in plugin configuration via `PluginConfigRepository`
- **Custom regex display in plugin settings**: List of custom regexes in plugin configuration modal
    - New "Regex personnalisées" section in `PluginConfigModal`
    - Displays all custom regexes with file path, log type, modification date, and full regex pattern
    - Available for all log source plugins (host-system, nginx, apache, npm)
    - Helpful message explaining how to configure regexes from the log viewer

### Changed

- **Log file selection behavior**: File selection now automatically triggers log loading
    - Removed manual "Refresh" requirement after file selection
    - Improved user experience with immediate feedback
- **Header component**: Enhanced with regex editor button
    - Added `Code` icon button for regex editing
    - Integrated `RegexEditorModal` component
    - Conditional rendering based on file selection

### Technical Details

- **Frontend**:
    - New `RegexEditorModal.tsx` component with regex editing and testing
    - Updated `Header.tsx` with regex editor button and modal integration
    - Updated `LogViewerPage.tsx` with automatic log loading on file selection
    - Updated `PluginConfigModal.tsx` with custom regex display section
- **Backend**:
    - New routes in `log-viewer.ts` for regex management
    - Integration with `PluginConfigRepository` for persistent storage
    - Default regex patterns for common log types (NPM, Nginx, Apache, Host System)

## [0.1.0] - 2024-01-15

### Added

#### User Management

- **Automatic default admin user creation**: On first application startup, a default admin user is automatically created
    - Default username: `admin`
    - Default password: `admin123`
    - Default email: `admin@localhost`
    - Default role: `admin`
    - Credentials can be customized via environment variables:
        - `DEFAULT_ADMIN_USERNAME`
        - `DEFAULT_ADMIN_PASSWORD`
        - `DEFAULT_ADMIN_EMAIL`
- **JWT-based authentication system**: Secure user authentication using JSON Web Tokens
    - Token stored in browser localStorage
    - Automatic token validation on application startup
    - Automatic reconnection if valid token exists
    - Configurable token expiration (default: 7 days)
- **User login modal**: Automatic display of login modal when user is not authenticated
- **Password security**: Passwords are hashed using bcrypt (10 rounds)
- **Brute force protection**: Account lockout after multiple failed login attempts
- **User roles**: Support for three roles (`admin`, `user`, `viewer`)
- **User management**: Full CRUD operations for user accounts
    - User registration
    - User login/logout
    - User profile management
    - Password change functionality
    - User enable/disable
    - Role management

#### Log Source Plugin System

- **Plugin architecture**: New plugin system for log sources
    - `LogSourcePlugin` interface for implementing log source plugins
    - Support for multiple log source types (Apache, Nginx, NPM, Host System)
    - Plugin registration and management system
- **Host System Log Plugin**: Default plugin for reading system logs
    - Automatic detection of Docker environment
    - Reads logs from `/host/logs` in Docker or `/var/log` locally
    - Support for multiple log types:
        - Syslog
        - Auth logs
        - Kernel logs
        - Daemon logs
        - Mail logs
        - Custom logs
- **Log file scanning**: Automatic detection and scanning of log files
    - Pattern-based file matching
    - Support for rotated log files
    - Compressed file support (gzip)
- **Log parsing**: Specialized parsers for different log formats
    - Syslog parser
    - Nginx access/error log parser
    - Apache access/error log parser
    - NPM log parser
    - Auth log parser
    - Kernel log parser
    - Daemon log parser
    - Mail log parser
    - Custom log parser
- **Log reading service**: Efficient log file reading with streaming support
    - Configurable line limits
    - Support for reading from specific line numbers
    - Handling of large log files
- **Log parser service**: Coordinates log reading and parsing using registered plugins
    - Dynamic column detection based on log type
    - Parsed log entry structure
- **WebSocket streaming**: Real-time log streaming via WebSocket
    - `/ws/log-viewer` WebSocket endpoint
    - Real-time log updates
    - Automatic reconnection on disconnect
    - Follow mode for live log monitoring
- **REST API routes**: Complete API for log viewer functionality
    - `GET /api/log-viewer/plugins/:pluginId/files` - List available log files
    - `POST /api/log-viewer/plugins/:pluginId/scan` - Scan for log files
    - `GET /api/log-viewer/files/:fileId/logs` - Read logs from a file
    - `POST /api/log-viewer/plugins/:pluginId/read-direct` - Read logs directly (bypass DB)
    - `GET /api/log-viewer/plugins/:pluginId/files-direct` - List files directly (bypass DB)
    - `GET /api/log-viewer/sources` - List log sources
    - `POST /api/log-viewer/sources` - Create log source
    - `GET /api/log-viewer/sources/:id` - Get log source
    - `PUT /api/log-viewer/sources/:id` - Update log source
    - `DELETE /api/log-viewer/sources/:id` - Delete log source
    - `GET /api/log-viewer/files` - List log files
    - `PUT /api/log-viewer/files/:id` - Update log file
    - `DELETE /api/log-viewer/files/:id` - Delete log file
- **Database models**: New database models for log management
    - `LogSource` model for managing log sources
    - `LogFile` model for managing individual log files
    - Database tables with proper indexes

#### Frontend Log Viewer

- **LogViewerPage**: Complete log viewer page component
    - Plugin selection
    - File selection
    - Log display with dynamic columns
    - Real-time log streaming support
- **LogTable component**: Structured table for displaying logs
    - Dynamic columns based on log type
    - Colored badges for log levels, HTTP codes, methods
    - Responsive design with horizontal scrolling on mobile
- **LogBadge component**: Colored badges for log entries
    - Level badges (INFO, WARN, ERROR, DEBUG, etc.)
    - HTTP code badges (2xx, 3xx, 4xx, 5xx)
    - HTTP method badges (GET, POST, DELETE, etc.)
    - Response time badges
- **LogFilters component**: Advanced filtering system
    - Text search with debounce (300ms)
    - Level filtering
    - HTTP code filtering
    - HTTP method filtering
    - Date range filtering
    - IP source filtering
    - Active filter count badge
    - Reset filters button
    - Responsive modal on mobile
- **WebSocket hook**: React hook for WebSocket connection
    - `useLogViewerWebSocket` hook
    - Automatic connection management
    - Automatic reconnection on disconnect
    - Subscribe/unsubscribe to log files
    - Real-time log updates
- **Log viewer store**: Zustand store for log viewer state management
    - Selected plugin and file state
    - Log entries state
    - Filter state
    - WebSocket connection state
    - Loading and error states
- **Dashboard integration**: Button in dashboard to navigate to log viewer
- **TypeScript types**: Complete type definitions for log viewer
    - `LogEntry` interface
    - `LogFilters` interface
    - `LogFileInfo` interface

### Changed

- **Project name**: Changed from "MyNetwork" to "LogviewR"
- **Project version**: Set to `0.1.0`
- **Removed Freebox/UniFi/Scanner**: All Freebox, UniFi, and network scanner code has been removed
    - Freebox API routes removed
    - Freebox services removed
    - UniFi plugin removed
    - Network scanner plugin removed
    - Freebox-specific WebSocket removed
    - Freebox-specific configuration removed

### Removed

- Freebox API integration
- UniFi plugin
- Network scanner plugin
- Freebox WebSocket service
- Latency monitoring system
- All Freebox-specific routes and services

### Security

- JWT-based authentication
- Password hashing with bcrypt
- Brute force protection
- Token expiration management
- Secure token storage

### Technical Details

- **Backend**: Node.js with Express.js
- **Frontend**: React with TypeScript
- **Database**: SQLite with WAL mode
- **WebSocket**: ws library for real-time communication
- **Authentication**: JWT tokens
- **Password hashing**: bcrypt

---

## Future Plans

### Planned Features

- **Additional log source plugins**:
    - Apache log plugin (in progress)
    - Nginx log plugin (in progress)
    - NPM log plugin (in progress)
- **Dashboard page**: Summary dashboard with plugin statistics
- **Export functionality**: Export logs in multiple formats (CSV, JSON, TXT, Excel, PDF)
- **Advanced filtering**: Server-side filtering for better performance
- **Log statistics**: Statistics and analytics for log sources
- **Plugin icon buttons**: Footer integration with plugin icons
- **Clock component**: Real-time clock in header
- **Header improvements**: Adaptive header with file selector

---

[0.3.8]: https://github.com/Erreur32/LogviewR/releases/tag/v0.3.8
[0.3.5]: https://github.com/Erreur32/LogviewR/releases/tag/v0.3.5
[0.3.4]: https://github.com/Erreur32/LogviewR/releases/tag/v0.3.4
[0.3.3]: https://github.com/Erreur32/LogviewR/releases/tag/v0.3.3
[0.3.2]: https://github.com/Erreur32/LogviewR/releases/tag/v0.3.2
[0.3.1]: https://github.com/Erreur32/LogviewR/releases/tag/v0.3.1
[0.3.0]: https://github.com/Erreur32/LogviewR/releases/tag/v0.3.0
[0.2.7]: https://github.com/Erreur32/LogviewR/releases/tag/v0.2.7
[0.2.6]: https://github.com/Erreur32/LogviewR/releases/tag/v0.2.6
[0.2.5]: https://github.com/Erreur32/LogviewR/releases/tag/v0.2.5
[0.2.2]: https://github.com/Erreur32/LogviewR/releases/tag/v0.2.2
[0.2.1]: https://github.com/Erreur32/LogviewR/releases/tag/v0.2.1
[0.2.0]: https://github.com/Erreur32/LogviewR/releases/tag/v0.2.0
[0.1.0]: https://github.com/Erreur32/LogviewR/releases/tag/v0.1.0
