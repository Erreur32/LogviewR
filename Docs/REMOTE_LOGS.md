# Logs of other machines

[Français](REMOTE_LOGS.fr.md)

A small agent on each machine sends a copy of its logs to LogviewR. You read, search and count them like local logs, even while the machine is off.

- The link goes one way: the agent sends, and LogviewR can only ask it to update (to a signed release, never an older one). Nothing listens on the machine.
- The agent does not run as root, and only reads the logs listed in its settings.
- The link is encrypted. The agent accepts one server only, known by its certificate, which is in the install command.
- Each machine has its own secret, that you can refuse at any time.

## 1. Start the receiver

It is a second container, off by default. Your compose file must hold the `logviewr-receiver` service: if it is older than v0.20.0, copy this service from the current [`docker-compose.yml`](../docker-compose.yml). Then, on the LogviewR server:

```bash
docker compose --profile agents up -d
```

Once it is used, keep `--profile agents` when you update too: `docker compose --profile agents pull`, then the command above. Without it, the receiver stays on the old version.

It listens on port 7501. Keep this port on your local network or a VPN, never open to the Internet. If you changed `LOGVIEWR_UID`, put the same value in `user:` of `logviewr-receiver`.

## 2. Add a machine

1. In LogviewR, open **Administration > Machines**, then **Add a machine**. Type a name, then **Make a code**.
2. Check the address of LogviewR as the machine sees it. Give the log folders if the usual ones are not enough.
3. On the machine, as root, paste the command. When it asks for the code, paste the code, valid once for 15 minutes.

The window says when the machine is allowed. **Change**, on the line of a machine, opens the same window: name, new code, refusal, removal.

The machine needs systemd, OpenSSL 3, `curl` and an Intel/AMD or ARM 64-bit processor (Debian 12, Ubuntu 22.04 or later). The agent takes about 120 MB on disk.

The machine then appears in the selector of the Dashboard, the Log Viewer and Log Analytics. The Dashboard can also show all the machines at once.

The domains of the Nginx Proxy Manager logs of another machine are read from these logs: a site without any visit has no name yet.

## Choosing the logs

The agent always sends the systemd journal and the usual system logs of `/var/log` that it finds: `syslog`, `messages`, `user.log`, `cron.log`, `auth.log`, `secure`, `kern.log`, `daemon.log`, `mail.log`, `maillog`, `fail2ban.log` and `dpkg.log`. To stop these files, put `"systemLogs": false` in `/etc/logviewr-agent/agent.json`.

Without any choice, it also sends every access and error log of `/var/log/nginx`, `/var/log/apache2` and `/var/log/httpd`. To choose others, add a folder or a file to the command, as many as you want:

```bash
sh install-agent.sh ... --folder npm:/opt/npm/data/logs --log host-system:custom:/var/log/backup.log
```

- `--folder plugin:/path`: every log directly inside, those created later too. In a web folder, access and error logs only: others, such as `modsec_audit.log`, may hold whole requests with their passwords. Rotated files and logs untouched for 30 days are left out.
- `--log plugin:type:/path`: one file.

Or edit `/etc/logviewr-agent/agent.json` on the machine, then `systemctl restart logviewr-agent`. A log is always a precise file: a symbolic link is refused.

The agent reads what the `adm` group can read. The installer names the files it cannot read and never changes their rights.

## Limits

| Limit | Value | Setting (`.env` of LogviewR) |
|---|---|---|
| Days kept | 30 | `RECEIVER_RETENTION_DAYS` |
| Room per machine, the oldest days go first | 2 GB | `RECEIVER_MAX_GB_PER_MACHINE` |
| Free disk under which nothing is received | 10 GB | `RECEIVER_MIN_FREE_GB` |
| Per log and per day, the rest comes the next day | 200 MB | |
| Per machine and per day, the rest comes the next day | 512 MB, of which 384 MB at most for the web logs (the rest is kept for the system logs) | a quarter of `RECEIVER_MAX_GB_PER_MACHINE` |
| First copy of a file: its end | 50 MB | |
| First copy of the journal | 10,000 entries | |

Past days are compressed two days later, and read as before. The room per machine counts the files as they are on disk.

Where lines are missing, a line starting with `[logviewr-agent]` says so.

Days are cut at midnight UTC, when the lines are received.

## Secrets in the logs

Before sending, the agent hides the usual shapes: `token=`, `password=`, `api_key=` and similar, `Bearer` and `Basic` headers, JSON web tokens, passwords in addresses. A secret written in another way is sent as it is.

## Update, remove

- **Update:** nothing to do. Every night (from 02:30), the agent installs the latest release by itself. To do it at once, click **Update** in the warning shown by LogviewR on the dashboard and in **Administration > Machines**.
  - Only a release signed by the author is installed, never an older one. If the new version does not stay up, the previous one comes back.
  - LogviewR can only say "look for an update": it chooses neither the version nor the files. The machine downloads them from GitHub, so it must be able to reach it.
  - No update at night: `sh install-agent.sh --version X.Y.Z --upgrade --no-auto-update`. The next updates keep this choice, and the button still works.
  - Messages: `journalctl -u logviewr-agent-update`.
- **Agents older than 0.25.4** cannot update by themselves: run one last command on the machine, as root. LogviewR gives it in **Administration > Machines**, **Change**, **Update the agent**, no new code needed.
- **Refuse a machine:** **Administration > Machines**, **Change**, then **Refuse**. Its logs stay.
- **Remove the agent:** `sh install-agent.sh --uninstall`. Its settings are set aside, not deleted.

Back up `data/remote/tls/receiver.pem`: without it, every agent has to be enrolled again.

The files of a release are signed. The installer checks the signature before installing, and the command shown by LogviewR checks the installer itself.

## When it does not work

`journalctl -u logviewr-agent -n 20` on the machine:

| Message | Meaning |
|---|---|
| `This is not the expected server` | Wrong address, or the receiver has a new certificate |
| `Timeout` | Address or port 7501 not reachable. Agent on the LogviewR machine itself: use the installer of v0.20.1 or later |
| `HTTP 401` | Machine refused, or a new code was made: install again with a code |
| `HTTP 507 DISK_FULL` | Not enough free disk on the LogviewR server |
| `EACCES` | The agent may not read this file |
