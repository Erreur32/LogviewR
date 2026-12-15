# Fail2ban in LogviewR with BanviewR

🇫🇷 [Version française](BANVIEWR.fr.md)

Since version 0.17, LogviewR reads fail2ban from **BanviewR**, through the **BanviewR plugin** (Settings → Plugins), a separate app that manages fail2ban on one or several machines. LogviewR shows it **read-only**: bans, history, stats, threats, firewall, blocklists and `fail2ban.log`.

The Fail2ban plugin that was built into LogviewR was **removed in v0.18.17** (it was deprecated since 0.17). This guide explains how to set up the BanviewR plugin in a few minutes.

- [Why this change](#why-this-change)
- [Timeline](#timeline)
- [Setup in 4 steps](#setup-in-4-steps)
- [Which address to use](#which-address-to-use)
- [Where each old tab went](#where-each-old-tab-went)
- [What the BanviewR plugin shows](#what-the-banviewr-plugin-shows)
- [Home Assistant and MQTT](#home-assistant-and-mqtt)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)

## Why this change

- **One app manages fail2ban**: BanviewR. Banning, unbanning, jail settings, config editing and blocklists all happen there, with accounts, two-factor sign-in and an audit log.
- **Several machines**: one BanviewR instance follows fail2ban on all your machines (agents). LogviewR sees everything through one address.
- **A safer, lighter LogviewR**: it no longer touches the firewall or fail2ban. Since v0.18.17 its Docker image has no `sudo`, fail2ban, iptables, ipset or nftables, and the container needs no `NET_ADMIN` capability.
- **The best of both**: in LogviewR, the panel of an IP shows its bans (BanviewR) **and** what it did in your web logs (targeted domains, requests).

## Timeline

| Version | What happens |
|---|---|
| **0.17.0** | The BanviewR page arrives. The old Fail2ban module stays, with a notice about its removal. |
| **0.17.1** | BanviewR becomes a plugin (Settings → Plugins). The Fail2ban plugin is marked deprecated and LogviewR offers admins a one-click migration. Both can still run side by side. |
| **0.17.3** | Once the Fail2ban plugin is off, `/fail2ban` is served by BanviewR. Old `/banviewr` links redirect there. |
| **0.17.4, 0.17.5** | BanviewR icon in the header (24 h summary), BanviewR card on the dashboard, "Bans over time" chart. |
| **0.17.6** | Flags shown as images, one color per machine, the token must start with `bvr_`. |
| **0.18.16** | The `f2b_*` MCP write tools (ban, unban, jail start/stop) are removed: MCP is read-only. |
| **0.18.17** | The Fail2ban plugin is removed, with its page, the migration wizard, the Notifications tab (webhooks), its MQTT sensors, Prometheus metrics and `f2b_*` MCP read tools. `/fail2ban` always shows BanviewR. New read-only `banviewr_*` MCP tools read BanviewR. |

## Setup in 4 steps

The same steps are shown in LogviewR: **Settings → Plugins → BanviewR** (click the card), or on the `/fail2ban` page until BanviewR is set up.

### 1. Install BanviewR

On the machine running fail2ban, with Docker:

```bash
git clone https://github.com/Erreur32/BanviewR.git && cd BanviewR
docker compose up -d
```

Detailed installation, network access and several machines: [BanviewR README](https://github.com/Erreur32/BanviewR#installation).

> To try it safely, BanviewR has a read-only mode: `READ_ONLY: "true"` in its `docker-compose.yml`.

### 2. Create the administrator account

Open `http://127.0.0.1:3025` on that machine (or your reverse proxy address), create the first account, then turn on two-factor sign-in in **Preferences**.

### 3. Create a token for LogviewR

In BanviewR: **Administration → API tokens → New token**.

- **Scope: `read`** (read-only). LogviewR needs nothing more and cannot change anything.
- **No host restriction**: otherwise bans no longer say which machine they come from.
- Copy the token: BanviewR shows it only once.

### 4. Paste it in LogviewR and enable the plugin

In LogviewR: **Settings → Plugins**, click the **BanviewR** card.

1. **BanviewR address**: see [the next section](#which-address-to-use).
2. **API token**: paste the token.
3. Click **Save**, then **Test the connection**.
4. The test shows the BanviewR version and how many machines it sees. Click **Enable the BanviewR plugin**.

If BanviewR does not answer, the plugin is not enabled. Once it is, the **BanviewR** button appears at the bottom right of LogviewR.

The token stays on the LogviewR server: the browser never sees it. You can also set it from the environment (`BANVIEWR_URL` and `BANVIEWR_TOKEN` in LogviewR's `docker-compose.yml`).

## Which address to use

| Situation | Address |
|---|---|
| BanviewR and LogviewR on **the same machine**, LogviewR in `network_mode: host` (default install) | `http://127.0.0.1:3025` |
| BanviewR on **another machine** | its reverse proxy address, for example `https://banviewr.mydomain.lan` |
| LogviewR in bridge mode (with `ports:`) on the same machine | the machine's LAN address, with BanviewR's `HOST` set to that address (see its README) |

Use the UI address, **without** `/api` at the end.

## Where each old tab went

| Old tab (Fail2ban module, until v0.18.16) | In LogviewR (read) | In BanviewR (actions) |
|---|---|---|
| Jails | Overview (jail table) | Jails: settings, start, stop |
| IP Tracker | Active bans, History, IP panel | Live, Addresses |
| Map, Stats | Overview (countries, operators, top IPs) | Stats (map, cities) |
| Ban Manager | IP panel (read) | Ban, unban, My list |
| IPTables, IPSet, NFTables, Audit | Firewall (audit and sets) | Firewall |
| Blocklists | Blocklists (read) | Blocklists (add, enable) |
| Filters, Actions, Config | Not shown (the config can hold keys) | Configuration |
| Coherence | | Diagnostics (admin) |
| Backup | | Back up BanviewR's `./data` folder |
| fail2ban logs | fail2ban.log tab, and the System plugin that reads `fail2ban.log` as a log | Log |

The log viewer's "banned IP" badges come from BanviewR as soon as the integration is set up.

## What the BanviewR plugin shows

- **Address**: the page is `/fail2ban`, always served by BanviewR. Old `/banviewr` links redirect there, and the footer BanviewR button opens it. Without BanviewR set up, `/fail2ban` shows a "not configured" screen with the setup steps.
- **Header icon**: its tooltip shows the last 24 h (bans, unique IPs), the bans active now and the most active jails. The red badge counts the bans of the last 24 h. A click opens `/fail2ban`.
- **Dashboard**: a BanviewR card in **Quick plugin stats** (bans and IPs over 24 h, active bans, top jails, **Open** link).
- **Bans over time**: chart in the Overview tab. One bar per hour over 24 h, per 6 h over 7 days, per day over 30 days. Hover a bar to see its bans and top jails. The 365-day window has no chart.
- **Flags**: country flags are images, so they also show on Windows.
- **Machines**: each machine has its own color. In the multi-host view, jails carry a colored badge with the machine name.
- **MCP**: the read-only `banviewr_*` tools of the [MCP server](MCP_SERVER.md) use the same connection and token.

## Home Assistant and MQTT

- Since v0.18.17, LogviewR publishes no fail2ban sensor over MQTT any more (bans today, unique IPs, active bans, per-jail detail): at startup it sends an empty retained discovery config so Home Assistant deletes them. Its Prometheus and InfluxDB exports have no fail2ban metric any more either.
- **BanviewR** handles that itself: it can send each new ban and each action to an MQTT broker (**Administration → Notifications**), as events.
- LogviewR keeps its own sensors and stats (database size, system load, log stats): they do not change.

## Troubleshooting

The **Test the connection** button explains the error and what to do. The most common cases:

| Message | What to do |
|---|---|
| LogviewR cannot reach this address | Check the address and port (3025 by default) and that BanviewR runs (`docker compose ps` in its folder). On the same machine, try `http://127.0.0.1:3025`. |
| This address answers, but it is not BanviewR | Use the BanviewR UI address, without `/api`. |
| BanviewR refuses the token | The token is wrong, expired or deleted: create a new one and paste it again. |
| "Authentication required" on every read, or save refused ("not a BanviewR API token") | A password or the short token prefix shown in BanviewR's token list was pasted. Since 0.17.6, LogviewR refuses any token that does not start with `bvr_`. Create an API token in BanviewR and paste the full `bvr_...` value shown at creation. |
| The token lacks rights | Create a token with the `read` scope and no host restriction. |
| Unreachable hosts, figures are partial | A machine followed by BanviewR does not answer (agent or fail2ban stopped): see BanviewR's Instances page. |

## FAQ

**I have only one machine, is BanviewR worth it?**
Yes: installing it takes two commands, and BanviewR brings what the old module lacked (accounts and two-factor sign-in, audit log, read-only mode, notifications).

**I do not want to install BanviewR.**
LogviewR keeps reading `fail2ban.log` as an ordinary log (System plugin). There is no Fail2ban page without BanviewR since v0.18.17.

**Do I lose my ban history?**
BanviewR reads fail2ban's database as soon as it is installed, then keeps its own history, even when fail2ban purges its own. The history the old module copied into LogviewR (`f2b_*` tables) is not transferred; it stays in LogviewR's database, unused.

**Can I ban from LogviewR?**
No, by design: LogviewR reads, BanviewR acts. Every IP panel and every page has an "Open in BanviewR" link.
