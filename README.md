<div align="center">

<img src="LogviewR_banner.svg" alt="LogviewR" width="512" height="256" />

**Real-time log viewer and log analytics for Apache, Nginx, Nginx Proxy Manager and system logs,<br>with a read-only fail2ban view through [BanviewR](https://github.com/Erreur32/BanviewR).**

![LogviewR](https://img.shields.io/badge/LogviewR-0.25.6-111827?style=for-the-badge)
![Docker](https://img.shields.io/badge/Docker-Ready-1f2937?style=for-the-badge&logo=docker&logoColor=38bdf8)
![React](https://img.shields.io/badge/React-19-111827?style=for-the-badge&logo=react&logoColor=38bdf8)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-111827?style=for-the-badge&logo=typescript&logoColor=60a5fa)
![License](https://img.shields.io/badge/License-MIT-111827?style=for-the-badge)

[![Build](https://img.shields.io/github/actions/workflow/status/Erreur32/LogviewR/docker-publish.yml?style=flat-square&logo=github&label=Build)](https://github.com/Erreur32/LogviewR/actions/workflows/docker-publish.yml)
[![CodeQL](https://img.shields.io/badge/CodeQL-active-brightgreen?style=flat-square&logo=github)](https://github.com/Erreur32/LogviewR/security/code-scanning)
[![SonarCloud](https://img.shields.io/sonar/quality_gate/Erreur32_LogviewR?server=https%3A%2F%2Fsonarcloud.io&style=flat-square&logo=sonarcloud&label=Sonar)](https://sonarcloud.io/summary/overall?id=Erreur32_LogviewR)

[Français](README.fr.md) · [Quick start](#quick-start) · [Plugins](#plugins) · [Configuration](#configuration) · [Reverse proxy](#reverse-proxy) · [Log access](#host-log-access) · [Docs](#documentation)

</div>

---

## Features

| | |
|---|---|
| **Live logs** | Real-time tail over WebSocket, one table layout for every source (sticky headers, column picker, empty columns hidden), filters by level, date, HTTP code, method, Apache module, dpkg action |
| **Log Analytics** | HTTP codes per domain, top URLs with the vhost and file that served them, 404s, referrers, virtual hosts, source machine |
| **Logs of other machines** | An agent sends them over an encrypted one-way link, signed releases that install by themselves, one secret per machine ([guide](Docs/REMOTE_LOGS.md)) |
| **Several web servers** | Several Apache, Nginx or NPM on the same machine, chosen from the footer ([guide](Docs/LOG_VIEWER.md#several-web-servers)) |
| **Domains** | Domain of each log file read from the Apache / NPM config or the file name, favicons fetched by the server (LAN sites included) |
| **Dashboard** | Statistics per plugin, largest log files, favorites opened in one click, search across all logs |
| **fail2ban** | Read-only view through [BanviewR](Docs/BANVIEWR.md): bans, history, threats, IP panel with whois and web log hits |
| **Integrations** | Read-only MCP server for AI agents, Prometheus, InfluxDB, MQTT / Home Assistant |
| **Security** | Roles, session in an HttpOnly cookie (Bearer token for scripts), two-factor sign-in, login lockout, audit log, host mounted read-only, no root and no sudo in the container |

---

## Screenshots

**Apache error log**

![Apache error log](Docs/images/log-apache.png)

**Nginx Proxy Manager access log**

![Nginx Proxy Manager access log](Docs/images/log-npm.png)

**System log (dpkg)**

![System log (dpkg)](Docs/images/log-system.png)

## Quick start

```bash
mkdir -p /home/docker/logviewr && cd /home/docker/logviewr
echo "JWT_SECRET=$(openssl rand -base64 32)" > .env
wget -O docker-compose.yml https://raw.githubusercontent.com/Erreur32/LogviewR/main/docker-compose.yml
docker compose up -d
```

Open `http://your-ip:7500` right away and create the administrator account: the first one to sign up gets it. The container uses `network_mode: host` and listens on `7500` (set `PORT` in `.env` to change it); put a [reverse proxy](#reverse-proxy) in front of it.

Nothing else is needed for Apache, Nginx, NPM and system logs. fail2ban is optional: connect a [BanviewR](Docs/BANVIEWR.md) instance, nothing to set up on the host.

> **Upgrading from v0.18.16 or older:** `docker-compose.fail2ban.yml` is gone. Old lines such as `cap_add: NET_ADMIN`, the fail2ban socket mount or the rw `/etc/fail2ban` mounts still start but are useless and can be removed.
>
> **Upgrading to v0.24.0:** no change needed in the compose file. `data/secret.key` is new, it encrypts the two-factor secrets: add it to your backups, apart from the database ([details](Docs/SECURITY.md#two-factor-sign-in)).
>
> **Your compose file is older than v0.20.0?** `docker compose pull` does not change it. To receive the logs of other machines, copy the `logviewr-receiver` service from the current [`docker-compose.yml`](docker-compose.yml) into yours.

---

## Plugins

<details>
<summary><strong>Host System</strong>: Linux / Unix system logs</summary>

- Syslog, auth, kernel, daemon, mail and custom logs, RFC 3164 / RFC 5424
- Default files per OS family (Debian / Ubuntu / Mint, RHEL / Fedora, Arch, openSUSE), package, firewall and `fail2ban.log` included; files missing on the machine are greyed out
- Own columns for Nextcloud (`nextcloud.log` JSON and occ scripts), dpkg, apt, unattended-upgrades, php-fpm, Lynis, Redis, MariaDB / MySQL, ClamAV, cloud-init
- Configurable base path (`/var/log`, or `/host/logs` in Docker), Docker environment detected

</details>

<details>
<summary><strong>Apache</strong>: access and error logs</summary>

- Combined, Common and VHost access formats, error logs, `.gz` files, editable default regex
- Domain of each file read from the Apache config (`ServerName`, `ServerAlias`, `CustomLog` / `ErrorLog` in `sites-enabled` or `conf.d`, read-only), else from the file name

</details>

<details>
<summary><strong>Nginx</strong>: access and error logs</summary>

- Combined, Common, Main and Extended formats, error logs, `.gz` files, timezone-aware timestamps
- fail2ban and ELK compatible regex; domain from the file name or the log lines

</details>

<details>
<summary><strong>Nginx Proxy Manager</strong>: proxy host logs</summary>

- 5 formats detected automatically; cache, upstream status, gzip ratio, subdomains; `.gz` files
- Domain of each proxy host from NPM's `database.sqlite`, its generated `proxy_host/*.conf` (MySQL / MariaDB setups), or the log lines

</details>

<details>
<summary><strong>BanviewR</strong>: read-only fail2ban view</summary>

LogviewR reads fail2ban from a [BanviewR](https://github.com/Erreur32/BanviewR) instance; one BanviewR covers every host it watches.

- Tabs: overview, active bans, history, threats, firewall, blocklists, `fail2ban.log`. Any address opens an IP panel (bans, blocklists, whois, hits in your web logs).
- Read-only by design: only `GET` requests from a fixed list of BanviewR routes. Bans, jails and fail2ban config stay in BanviewR. The token stays on the LogviewR server.
- Setup: in BanviewR, *Administration > API tokens*, create a `read` token. In LogviewR, *Settings > Plugins > BanviewR*: address, token, *Test the connection*, then **Enable the BanviewR plugin**. Or set `BANVIEWR_URL` and `BANVIEWR_TOKEN`. Full guide: [Docs/BANVIEWR.md](Docs/BANVIEWR.md).
- `/fail2ban` always shows BanviewR (`/banviewr` redirects to it). The built-in Fail2ban plugin was removed in v0.18.17.

</details>

---

## Configuration

<details>
<summary><strong>Environment variables</strong></summary>

| Variable | Description | Default |
|----------|-------------|---------|
| `JWT_SECRET` | Recommended, 32 characters or more: signs the sessions. Not set: LogviewR makes its own key, in `data/secret.key` | none |
| `TRUSTED_PROXY_IPS` | Reverse proxy on another machine (see [Reverse proxy](#reverse-proxy)); can also be set in the interface | none |
| `PORT` | Listen port on the host (`network_mode: host`) | `7500` (compose), `3000` (image) |
| `DASHBOARD_PORT` | Host port, only with a `ports:` mapping (bridge mode) | none |
| `HOST_IP` | Host machine IP | auto |
| `HOST_ROOT_PATH` | Host root mounted in the container | `/host` |
| `CONFIG_FILE_PATH` | External configuration file | `/app/config/logviewr.conf` |
| `ADM_GID` | GID of the host `adm` group (system logs) | `4` |
| `LOGVIEWR_UID` / `LOGVIEWR_GID` | uid / gid LogviewR runs as (see [Container user](#host-log-access)) | `65532` |
| `RECEIVER_RETENTION_DAYS` | [Logs of other machines](Docs/REMOTE_LOGS.md): days kept | `30` |
| `RECEIVER_MAX_GB_PER_MACHINE` | Same: room per machine, the oldest days go first | `2` |
| `RECEIVER_MIN_FREE_GB` | Same: free disk (GB) under which nothing is received | `10` |
| `BANVIEWR_URL` / `BANVIEWR_TOKEN` | BanviewR address and `read` token (override the UI) | none |
| `TZ` | Must match the host timezone so log timestamps are parsed correctly | `Europe/Paris` |

Full reference: [Docs/VARIABLES_ENVIRONNEMENT.md](Docs/VARIABLES_ENVIRONNEMENT.md).

</details>

<details>
<summary><strong>docker-compose files</strong></summary>

| File | Use |
|------|-----|
| [`docker-compose.yml`](docker-compose.yml) | **Recommended.** `network_mode: host`, port `7500`, `no-new-privileges`, commented examples for BanviewR and MCP. Includes the receiver of the [logs of other machines](Docs/REMOTE_LOGS.md), off by default (port `7501`) |
| [`docker-compose.local.yml`](docker-compose.local.yml) | Development: builds the image locally, port `5175`, bridge mode described in comments |

To change the port, set `PORT=8080` in `.env` and point the reverse proxy to it.

</details>

---

## Reverse proxy

With `network_mode: host` there is no Docker port mapping: the proxy targets `127.0.0.1:7500` (or your `PORT`). WebSocket upgrade headers are required for live logs.

**Proxy on another machine, or in its own Docker network?** Point it to the IP of the LogviewR host instead of `127.0.0.1`, then declare the proxy: *Settings > Security > Network* names it and one click trusts it, no restart (or `TRUSTED_PROXY_IPS` in the compose file). Otherwise every visitor has the address of the proxy, and shares its failed logins.

<details>
<summary><strong>Nginx Proxy Manager</strong></summary>

```
Forward Hostname : 127.0.0.1
Forward Port     : 7500
Websockets Support: on
```

</details>

<details>
<summary><strong>Nginx</strong></summary>

```nginx
server {
    listen 443 ssl;
    server_name logviewr.example.com;

    location / {
        proxy_pass http://127.0.0.1:7500;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

</details>

<details>
<summary><strong>Caddy</strong></summary>

```
logviewr.example.com {
    reverse_proxy 127.0.0.1:7500
}
```

</details>

<details>
<summary><strong>Traefik</strong></summary>

```yaml
http:
  routers:
    logviewr:
      rule: "Host(`logviewr.example.com`)"
      service: logviewr
  services:
    logviewr:
      loadBalancer:
        servers:
          - url: "http://127.0.0.1:7500"
```

</details>

---

## Host log access

LogviewR never needs root on the host. Three things decide what it can open:

1. **Read-only mount:** `- /:/host:ro`, so the host `/var/log` is `/host/var/log` in the container. Nothing can be written or deleted on the host.
2. **Unprivileged user:** the entrypoint prepares groups as root, then runs the app as `node` (uid 65532) with `su-exec`.
3. **Groups:** `node` joins `adm` (`group_add: "${ADM_GID:-4}"`), which reads most Debian / Ubuntu logs (`root:adm 640`), plus the group owning `apache2/`, `httpd/` and `nginx/`. Other files stay closed.

The app only opens files under `/var/log`, the plugin base path or a path added in the plugin settings; symbolic links pointing elsewhere are refused. An unreadable file stays listed in the "Log files" menu with a lock and its cause, and plugin settings show a warning under each path.

<details>
<summary><strong>Give access to a log (the <code>adm</code> group)</strong></summary>

Fix the file **and** its logrotate rule, otherwise access is lost at the next rotation.

```bash
sudo chgrp adm /var/log/<service>/<file>.log && sudo chmod 640 /var/log/<service>/<file>.log
sudo chmod o+x /var/log/<service>              # if the folder cannot be entered
# /etc/logrotate.d/<service>:  create 640 <owner> adm
sudo logrotate -d /etc/logrotate.d/<service>   # dry run
docker exec -u node logviewr head -n 1 /host/var/log/<service>/<file>.log   # check
```

| Log | Usual owner | Durable fix |
|---|---|---|
| `mysql/error.log` | `mysql:mysql 660` | `chgrp adm` + `chmod 640`, `create 640 mysql adm` in the logrotate rule |
| `clamav/freshclam.log` | `clamav:clamav 640` | freshclam resets the group: use ACLs (`setfacl -m g:adm:rx /var/log/clamav`, `setfacl -d -m g:adm:r /var/log/clamav`) |
| `php8.x-fpm.log` | `root 600` | `chgrp adm` + `chmod 640` |
| `rkhunter.log` | `root:root 600` | `chgrp adm` + `chmod 640`, `create 640 root adm` |
| `letsencrypt/` | `root 700` | certbot recreates them in 600 and they hold ACME account data: leave closed |

A log outside `/var/log` (for example Nextcloud's `data/nextcloud.log`): write it under `/var/log`, or add its real path in *Settings > Plugins > Host System*. A symbolic link in `/var/log` is refused on purpose.

Not recommended: adding a service group to the container (`group_add: - "117"`), which gives `node` every right of that group.

Custom `adm` GID: `getent group adm | cut -d: -f3`, then `echo "ADM_GID=<gid>" >> .env`.

</details>

<details>
<summary><strong>Container user (<code>LOGVIEWR_UID</code>)</strong></summary>

Since v0.18.3 the app runs as uid / gid **65532**, a uid no host account normally gets (`useradd` stops at 60000). Before, `node` was uid 1000, usually the first human account on the host.

```yaml
    environment:
      # LOGVIEWR_UID: 1000   # uncomment to keep the behavior before v0.18.3
      # LOGVIEWR_GID: 1000
```

- `0` (root) is refused. Log access does not change: it goes through `adm`, not the uid.
- At startup the container logs its uid and warns if a host account uses the same one.
- Upgrading from v0.18.2 or older: `data/` and `config/` are given to the new uid at first start. A host script reading `data/` as uid 1000 loses access: set `LOGVIEWR_UID: 1000` or read as root.

</details>

---

## Documentation

<details open>
<summary><strong>Guides</strong></summary>

| Guide | Content |
|---|---|
| [fail2ban with BanviewR](Docs/BANVIEWR.md) | Setup in 4 steps, where each old tab went |
| [MCP server](Docs/MCP_SERVER.md) | Read-only tools for AI agents: logs, IP lookup, BanviewR bans ([prompt injection](Docs/MCP_SERVER.md#prompt-injection)) |
| [REST API](Docs/API.md) | Route groups, auth, rate limits, envelope, WebSocket paths |
| [Log viewer](Docs/LOG_VIEWER.md) | Sources, filters, live tail, global search, regex generator, error summary |
| [Log Analytics](Docs/LOG_ANALYTICS.md) | Architecture and data flow of the analytics dashboard |
| [Logs of other machines](Docs/REMOTE_LOGS.md) | Logs of other machines: receiver, agent, limits |
| [Security](Docs/SECURITY.md) | Login lockout, two-factor sign-in, audit log, trusted proxies, reverse proxy, hardening |
| [Exporters](Docs/EXPORTERS.md) | Prometheus, InfluxDB, MQTT / Home Assistant |
| [Database](Docs/DATABASE.md) | Where data lives, vacuum, health, backups |
| [Favicons](Docs/FAVICONS.md) | Domain icons fetched by the server, API and MCP tool |
| [Environment variables](Docs/VARIABLES_ENVIRONNEMENT.md) | Full reference per execution mode |
| [Docker log access](Docs/HOW_LOGS_ACCESS_WORKS.md) · [HOST_ROOT_PATH](Docs/HOST_ROOT_PATH.md) | The `/:/host:ro` mount explained |

</details>

<details>
<summary><strong>Docker, troubleshooting, parsers</strong></summary>

- Docker: [test locally](Docs/TEST_LOCAL_DOCKER.md), [reset a production deployment](Docs/RESET_DOCKER_PROD.md)
- Troubleshooting: [production](Docs/TROUBLESHOOTING_PROD.md), [log permissions](Docs/FIX_LOG_PERMISSIONS.md), [401 errors / JWT secret](Docs/JWT_SECRET_FIX.md), [Docker mount](Docs/DOCKER_MOUNT_FIX.md), [Nginx WebSocket](Docs/NGINX_WEBSOCKET_CONFIG.md)
- Parsers: [all formats](server/plugins/PARSERS_HELP.md), [NPM](server/plugins/npm/NPM_PARSER_HELP.md), [Nginx](server/plugins/nginx/NGINX_PARSER_HELP.md)

</details>

---

<div align="center">

MIT License, see [LICENSE](LICENSE). Contributions welcome.

[Issues](https://github.com/Erreur32/LogviewR/issues) · [Discussions](https://github.com/Erreur32/LogviewR/discussions) · [Wiki](https://github.com/Erreur32/LogviewR/wiki)

</div>
