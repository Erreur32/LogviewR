🇫🇷 [Version française](LOG_ANALYTICS.fr.md)

# LogAnalytics Page: Architecture

## Overview

This document describes the architecture and data flow of the **LogAnalytics** page, a full-screen log analytics dashboard for Nginx Proxy Manager, Apache, and Nginx access logs.

## Purpose

- Provide a dedicated page for graphical log statistics (KPI, timeline, top panels)
- Accessible via the "Stats Logs" footer button (icon only, next to the "LogviewR" dashboard button)
- Scope configurable by plugin (NPM by default, extensible to Nginx, Apache)
- No external dependencies; native React + backend aggregation

## Components

### Frontend

| File | Role |
|------|------|
| `src/pages/LogAnalyticsPage.tsx` | Main page: KPI cards, timeline histogram, top panels (URLs, IPs, status, UA, referrers) |
| `src/types/analytics.ts` | TypeScript types for overview, timeseries, top items |
| `src/components/layout/Footer.tsx` | "Stats Logs" button (icon only, next to the "LogviewR" dashboard button) |
| `src/App.tsx` | Routing for `currentPage === 'log-analytics'` |
| `src/components/layout/Header.tsx` | Plugin icons and document title for the LogAnalytics page |

### Backend

| File | Role |
|------|------|
| `server/services/logAnalyticsService.ts` | Aggregation logic: collect parsed access logs, compute overview, timeseries, top metrics |
| `server/routes/log-viewer.ts` | `GET /api/log-viewer/analytics` route |

## Data Flow

```
Footer button (Stats Logs)
    → setCurrentPage('log-analytics')
    → App.tsx renders LogAnalyticsPage
    → Page fetches GET /api/log-viewer/analytics?pluginId=&from=&to=&bucket=&topLimit=&fileScope=&includeCompressed=&force=
    → logAnalyticsService.getAllAnalytics()
        → collectParsedEntries() for each plugin (npm, nginx, apache)
        → logParserService.parseLogFile() per access log file
        → computeOverview(), computeTimeseries(), computeTop()
    → Response: { overview, timeseries: { buckets }, top: { urls, ips, status, ua, referrer } }
    → Page renders KPI, MiniBarChart, TopPanel components
```

## API

### GET /api/log-viewer/analytics

**Query parameters:**

| Param | Type | Description |
|-------|------|-------------|
| `pluginId` | string | Optional. Filter by plugin: `npm`, `nginx`, `apache`. Omit or `all` for all plugins. |
| `from` | ISO date | Optional. Start of time window. |
| `to` | ISO date | Optional. End of time window. |
| `bucket` | `minute` \| `hour` \| `day` | Optional. Timeseries bucket size. Default: `hour`. |
| `topLimit` | number | Optional. Max items per top list. Default: 10, max: 50. |
| `fileScope` | `latest` \| `all` | Optional. `latest` reads only the most recent file per plugin, `all` every access log file. Default: `all`. |
| `includeCompressed` | `true` \| `1` | Optional. Also read rotated `.gz`/`.bz2`/`.xz` files, when the plugin has `readCompressed` enabled. Default: false. |
| `force` | `true` \| `1` | Optional. Bypass the result cache and compute again (used by the refresh button). Default: false. |

**Response:**

```json
{
  "success": true,
  "result": {
    "overview": {
      "totalRequests": 1234,
      "uniqueIps": 42,
      "status4xx": 10,
      "status5xx": 2,
      "totalBytes": 5678901,
      "filesAnalyzed": 5
    },
    "timeseries": {
      "buckets": [
        { "label": "2026-02-13T10", "count": 120 },
        { "label": "2026-02-13T11", "count": 95 }
      ]
    },
    "top": {
      "urls": [{ "key": "/api/test", "count": 50, "percent": 4 }],
      "ips": [{ "key": "192.168.1.1", "count": 30, "percent": 2 }],
      "status": [{ "key": "200", "count": 1100, "percent": 89 }],
      "ua": [...],
      "referrer": [...]
    }
  }
}
```

### Other analytics endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/log-viewer/analytics/progress` | Per-file scan progress while `/analytics` is computing (live progress bar). Returns `{ files: [], phase: 'idle' }` when nothing runs. |
| `GET /api/log-viewer/analytics/calendar` | Calendar heatmap, day-of-week and hour x day data. Query: `pluginId?`, `windowDays?` (default 365), `force?`. Since v0.18.8 reads the rollup first: only days it does not hold are read from the raw files (once: past days found that way are written back), and `force=true` also rereads today. Response adds `sources` (`rollupDays`, `rawDays`) and `visitorsApproximate` (visitors summed across plugins on rollup days). |
| `GET /api/log-viewer/analytics/rollup` | DB-first analytics from `log_daily_stats` (see below). Query: `pluginId?`, `from?`/`to?` (ISO dates, default last 30 days, max 400 days), `live?` (re-scan today), `topLimit?` (default 20, max 50). |

## Daily rollup (`log_daily_stats`)

`server/services/logAnalyticsRollupService.ts` writes one row per plugin and per day: request count, unique IPs, bytes, status-code groups, and the top 20 URLs, IPs, referers and user agents. It runs every 15 minutes and recomputes today and yesterday (yesterday absorbs lines written around midnight); older days are never rewritten. Since v0.18.8 each row also stores requests per UTC hour (`hour_counts`, 24 numbers; NULL = written before v0.18.8, `[]` = its raw logs were gone), and the calendar backfills past days it had to read from the raw files (a row written earlier only gets its hourly counts, its totals are never overwritten). Long-term stats no longer depend on rotated log files still being on disk.

`server/services/logAnalyticsHybridService.ts` serves `/analytics/rollup`: days covered by the rollup are read from the database, older days fall back to a raw-log scan, and `live=true` rescans today. It only covers what the rollup stores (overview KPIs, one bucket per day, the 4 top lists). Widgets that need per-line detail (methods and codes by domain, bots, response time) still use the raw-scan `/analytics`.

## Performance Limits

- **MAX_FILES_TOTAL**: 500 files per analysis (`server/services/logAnalyticsService.ts`), split evenly between the selected plugins, each site's newest file first. Memory is bounded by `server/services/scanLimits.ts`, whatever the number of files. When files are left out, the result is marked partial
- Only **non-compressed** access logs are processed (`.gz` excluded unless `readCompressed` is enabled)
- Supported plugins: **npm**, **nginx**, **apache** (host-system logs are syslog, not HTTP access format)

## i18n

Namespace: `logAnalytics` (fr.json, en.json)

Keys: `title`, `subtitle`, `back`, `refresh`, `loading`, `loadError`, `noData`, `allPlugins`, `totalRequests`, `uniqueVisitors`, `status4xx`, `status5xx`, `totalBytes`, `filesAnalyzed`, `requestsOverTime`, `requests`, `topUrls`, `topIps`, `topStatus`, `topUserAgents`, `topReferrers`

Footer tooltip: `footer.logAnalyticsTooltip`
