# Database

🇫🇷 [Version française](DATABASE.fr.md)

LogviewR keeps its own data in one SQLite file: users, plugin settings, custom regexes, app settings, the audit log, daily log-analytics rollups and, from versions up to v0.18.16, the ban history of the removed Fail2ban plugin. No external database server is needed. The **Settings > Database** tab (admins only) shows the engine statistics, checks integrity, compacts the file and tunes SQLite.

Log files themselves are **not** stored in the database: LogviewR reads them from disk each time.

## Where the file lives

| Setup | Path |
|---|---|
| Docker (default compose) | `/app/data/dashboard.db` in the container, `./data/dashboard.db` on the host (volume `./data:/app/data`) |
| From source (`npm run dev` / `npm run start`) | `<project root>/data/dashboard.db` |
| Custom | Set `DATABASE_PATH` (see [VARIABLES_ENVIRONNEMENT.md](VARIABLES_ENVIRONNEMENT.md)) |

In WAL mode (the default) SQLite also writes `dashboard.db-wal` and `dashboard.db-shm` next to the main file. Keep the three files together. `secret.key`, in the same folder, encrypts the two-factor secrets and signs the sessions when `JWT_SECRET` is not set: back it up too, apart from the database (see [Security](SECURITY.md#two-factor-sign-in)).

> The **Backups** section of the tab shows `/data/logviewr.db`: that label is wrong, the real file is `dashboard.db` (paths above).

## The Database tab

Open **Settings > Database**. Under the **Information** row (version, SQLite, JWT), the tab has five sections:

| Section | What it does |
|---|---|
| **Default database: SQLite** | Lists the main tables (`users`, `plugin_configs`, `log_sources`, `log_files`, `logs`, `user_plugin_permissions`, `app_config`). Read-only. |
| **Statistics** | **Size (estimate)**, **Journal mode**, **Page size**, **Page count**, **Synchronous**, **Cache**. Loaded when the tab opens. |
| **Health & Integrity** | **Quick check**, **Full integrity** and **VACUUM** buttons. A quick check runs automatically when the tab opens. |
| **Performance** | SQLite tuning (table below), saved with **Save**. |
| **Backups** | **Export .conf** / **Import .conf** of the app settings, and the manual SQLite backup reminder. |

**Size (estimate)** is `page_size × page_count`: it does not include the `-wal` file, so the file on disk can be larger.

### Health & Integrity

- **Quick check** runs `PRAGMA quick_check` (fast). **Full integrity** runs `PRAGMA integrity_check` (slower, reads every page).
- The result shows **Free pages**, **Fragmentation** (free pages / total pages) and **Total pages**.
- Header badge: **OK** when the check passes and fragmentation is 10% or less; **Fragmented N%** above 10%; **Error** when the check fails. Above 10% the tab also shows how much space a VACUUM would recover.
- **VACUUM** asks for confirmation, then rebuilds the file and reports the space recovered (size before and after). It blocks writes for a few seconds and needs free disk space about the size of the database.

### Performance settings

Saved in `app_config` (key `database_performance_config`) and applied immediately with SQLite `PRAGMA`s.

| Setting | Default | Effect |
|---|---|---|
| **Docker optimizations** | On | Runs a WAL checkpoint each time the settings are applied. With **Automatic WAL checkpoint** also on, a checkpoint runs every 5 minutes. |
| **Automatic WAL checkpoint** | On | Enables the 5-minute checkpoint timer (only together with **Docker optimizations**). The timer is set at server start: restart LogviewR after changing either toggle. |
| **WAL mode** | `WAL` | Journal mode: `WAL`, `DELETE`, `TRUNCATE`, `PERSIST`, `MEMORY`, `OFF`. Keep `WAL`: readers do not block the writer. |
| **Synchronous mode** | `1` NORMAL | `0` OFF (fast, data loss possible on power cut), `1` NORMAL, `2` FULL (safest, slowest). |
| **Cache size (KB)** | `-64000` (64 MB) | Negative = KB, positive = pages. |
| **Lock timeout (ms)** | `5000` | How long a query waits for a lock before failing with "database is locked". UI range 1000 to 60000. |

## Retention and purge

LogviewR has **no retention setting** for its own data, in the UI or in the config file. What exists:

| Data | Growth | How to trim it |
|---|---|---|
| Audit log (`logs` table) | One row per logged user/admin action | **Settings > Security > Logs**, button "Effacer tous les logs" (deletes everything), or `DELETE /api/logs/cleanup?daysToKeep=90` (keeps the last N days, admin) |
| Revoked sessions (`revoked_tokens`) | One row per logout | Expired rows are deleted automatically |
| Log analytics rollups (`log_daily_stats`) | One row per day and per plugin | Small, kept on purpose (history beyond log rotation) |
| Fail2ban ban history (`f2b_events`, `f2b_ip_geo`, `f2b_whois_cache`, ...) | No longer grows | Written by the Fail2ban plugin, removed in v0.18.17 (fail2ban now comes from BanviewR, [BANVIEWR.md](BANVIEWR.md)). The `f2b_*` tables are no longer created on a new install, and existing ones are never dropped: their data stays in the file. |

`server/services/databasePurgeService.ts` (retention days, auto purge on a cron schedule, automatic VACUUM after more than 100 deleted rows, at most once a day) only targets the `network_scans` and `network_scan_history` tables. Nothing in LogviewR writes to those tables, the service has no route and no UI, and its auto purge is off by default (`app_config` key `network_scan_retention`). You can ignore it.

After a large deletion, run **VACUUM** to give the space back to the disk.

## Backups

The **Export .conf** button saves the app settings as `logviewr.conf`; it is not a database backup (plugin and app settings only: no users, no audit log, no ban history). For a full backup, copy the database file.

Safe ways, from the host:

```bash
# 1. Online, consistent copy (needs the sqlite3 CLI on the host)
sqlite3 ./data/dashboard.db ".backup './data/dashboard-$(date +%F).db'"

# 2. Offline copy: stop the container, copy the three files, start again
docker compose stop logviewr
cp ./data/dashboard.db* /backup/logviewr/
docker compose start logviewr
```

Do not copy `dashboard.db` alone while LogviewR runs: recent writes may still be in `dashboard.db-wal`.

To restore: stop LogviewR, replace `dashboard.db` (and remove stale `-wal`/`-shm` files), start again.

Since v0.18.17 the **Fail2ban** block of **Backups** is gone: backing up fail2ban is BanviewR's job. The folders the old plugin wrote its snapshots to (`data/f2b-config-backups`, `data/iptables-backups`, `data/ipset-backups`) are left untouched; LogviewR no longer reads them, you can delete them by hand.

## Examples

Run a full check and compact from the command line (admin JWT in `$TOKEN`):

```bash
curl -s -H "Authorization: Bearer $TOKEN" "http://localhost:7500/api/database/health?full=1"
curl -s -X POST -H "Authorization: Bearer $TOKEN" http://localhost:7500/api/database/vacuum
```

Raise the lock timeout to 15 s:

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"busyTimeout":15000}' http://localhost:7500/api/database/config
```

Use your own port and URL (see [API.md](API.md) for how to get a token).

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Badge **Fragmented N%** | Deleted rows left free pages | Click **VACUUM** |
| **Full integrity** shows **Issues detected** | Corrupted file (disk error, container killed during a write, file copied while running) | Stop LogviewR, restore the last backup; or try `sqlite3 dashboard.db ".recover" \| sqlite3 fixed.db` on a copy |
| VACUUM fails with "database or disk is full" | VACUUM writes a full copy of the database | Free disk space on the volume of `./data`, retry |
| "database is locked" in the server logs | A long write holds the lock longer than **Lock timeout (ms)** | Raise **Lock timeout (ms)**; avoid running VACUUM during heavy scans |
| File on disk bigger than **Size (estimate)** | The `-wal` file is not counted | Normal; a checkpoint (every 5 min with the Docker toggles) folds it back |
| Data gone after recreating the container | `./data:/app/data` volume not mounted, or `DATABASE_PATH` points inside the container | Mount the volume; check `DATABASE_PATH` |
| **Backups** shows `/data/logviewr.db` but the file does not exist | Wrong label in the UI | The file is `dashboard.db` (see "Where the file lives") |
| **Statistics not available.** | `/api/database/stats` failed or the session expired | Reload the page and sign in again; check the server logs |

## API

All under `/api/database`, JWT required. No rate limit.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/stats` | auth | Engine stats (page size and count, cache, synchronous, journal mode, size) |
| GET | `/config` | admin | Performance settings |
| POST | `/config` | admin | Save and apply performance settings |
| POST | `/apply-config` | admin | Re-apply the stored settings |
| GET | `/health` | admin | `quick_check`, or `integrity_check` with `?full=1`, plus fragmentation |
| POST | `/vacuum` | admin | Run VACUUM, returns size before/after |

Audit log cleanup lives in `/api/logs`. Full reference: [API.md](API.md#database-apidatabase).
