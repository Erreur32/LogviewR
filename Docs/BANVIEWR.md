# Fail2ban in LogviewR with BanviewR

🇫🇷 [Version française](BANVIEWR.fr.md)

Since version 0.17, LogviewR reads fail2ban from **BanviewR**, through the **BanviewR plugin** (Settings → Plugins), a separate app that manages fail2ban on one or several machines. LogviewR shows it **read-only**: bans, history, stats, threats, firewall, blocklists and `fail2ban.log`.

The Fail2ban plugin built into LogviewR still works in 0.17, but **it is deprecated and will be removed in a later version**. This guide explains how to migrate to the BanviewR plugin in a few minutes.

**Where LogviewR offers it** (0.17.1): admins who still run the Fail2ban plugin get a "Migrate the Fail2ban plugin to BanviewR" window when they open LogviewR ("Later" postpones it for a week). It is always available from the **Migrate** button of the Fail2ban card in **Settings → Plugins**, and from the notice on the Fail2ban page.

- [Why this change](#why-this-change)
- [Timeline](#timeline)
- [Setup in 4 steps](#setup-in-4-steps)
- [Which address to use](#which-address-to-use)
- [Where each old tab went](#where-each-old-tab-went)
- [Home Assistant and MQTT](#home-assistant-and-mqtt)
- [Troubleshooting](#troubleshooting)
- [FAQ](#faq)

## Why this change

- **One app manages fail2ban**: BanviewR. Banning, unbanning, jail settings, config editing and blocklists all happen there, with accounts, two-factor sign-in and an audit log.
- **Several machines**: one BanviewR instance follows fail2ban on all your machines (agents). LogviewR sees everything through one address.
- **A safer, lighter LogviewR**: it no longer touches the firewall or fail2ban. Later, its Docker image will no longer need `sudo`, iptables or the `NET_ADMIN` capability.
- **The best of both**: in LogviewR, the panel of an IP shows its bans (BanviewR) **and** what it did in your web logs (targeted domains, requests).

## Timeline

| Version | What happens |
|---|---|
| **0.17.0** | The BanviewR page arrives. The old Fail2ban module stays, with a notice about its removal. |
| **0.17.1** (now) | BanviewR becomes a plugin (Settings → Plugins). The Fail2ban plugin is marked deprecated and LogviewR offers admins a one-click migration. Both can still run side by side. |
| **Next version** | The old Fail2ban module is removed. Its release notes will say so clearly. |

## Setup in 4 steps

The same steps are shown in LogviewR: **Settings → Plugins → BanviewR** (click the card), in the migration window, or on the BanviewR page until it is set up.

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

### 4. Paste it in LogviewR and migrate

In LogviewR: **Settings → Plugins**, click the **BanviewR** card.

1. **BanviewR address**: see [the next section](#which-address-to-use).
2. **API token**: paste the token.
3. Click **Save**, then **Test the connection**.
4. The test shows the BanviewR version and how many machines it sees. Click **Migrate now**: LogviewR enables the BanviewR plugin and disables the Fail2ban plugin (not removed, you can enable it again until it is removed). Without the Fail2ban plugin, the button reads **Enable the BanviewR plugin**.

If BanviewR does not answer, nothing changes: the Fail2ban plugin stays on. The **BanviewR** button appears at the bottom right of LogviewR, in place of the Fail2ban button.

The token stays on the LogviewR server: the browser never sees it. You can also set it from the environment (`BANVIEWR_URL` and `BANVIEWR_TOKEN` in LogviewR's `docker-compose.yml`).

## Which address to use

| Situation | Address |
|---|---|
| BanviewR and LogviewR on **the same machine**, LogviewR in `network_mode: host` (default install) | `http://127.0.0.1:3025` |
| BanviewR on **another machine** | its reverse proxy address, for example `https://banviewr.mydomain.lan` |
| LogviewR in bridge mode (with `ports:`) on the same machine | the machine's LAN address, with BanviewR's `HOST` set to that address (see its README) |

Use the UI address, **without** `/api` at the end.

## Where each old tab went

| Old tab (Fail2ban module) | In LogviewR (read) | In BanviewR (actions) |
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

## Home Assistant and MQTT

- **In 0.17**, nothing changes: the fail2ban sensors LogviewR publishes over MQTT (bans today, unique IPs, active bans, per-jail detail) work as before.
- **BanviewR** can send each new ban and each action to an MQTT broker (**Administration → Notifications**), as events.
- What happens to LogviewR's sensors when the old module is removed will be stated in that version's release notes.

## Troubleshooting

The **Test the connection** button explains the error and what to do. The most common cases:

| Message | What to do |
|---|---|
| LogviewR cannot reach this address | Check the address and port (3025 by default) and that BanviewR runs (`docker compose ps` in its folder). On the same machine, try `http://127.0.0.1:3025`. |
| This address answers, but it is not BanviewR | Use the BanviewR UI address, without `/api`. |
| BanviewR refuses the token | The token is wrong, expired or deleted: create a new one and paste it again. |
| The token lacks rights | Create a token with the `read` scope and no host restriction. |
| Unreachable hosts, figures are partial | A machine followed by BanviewR does not answer (agent or fail2ban stopped): see BanviewR's Instances page. |

## FAQ

**I have only one machine, is BanviewR worth it?**
Yes: installing it takes two commands, and BanviewR brings what the old module lacked (accounts and two-factor sign-in, audit log, read-only mode, notifications).

**I do not want to install BanviewR.**
The old module works until it is removed. After that, LogviewR keeps reading `fail2ban.log` as an ordinary log (System plugin), without the Fail2ban page.

**Do I lose my ban history?**
BanviewR reads fail2ban's database as soon as it is installed, then keeps its own history, even when fail2ban purges its own. The history the old module copied into LogviewR is not transferred.

**Can I ban from LogviewR?**
No, by design: LogviewR reads, BanviewR acts. Every IP panel and every page has an "Open in BanviewR" link.
