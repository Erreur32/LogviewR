# Notifications and webhooks

🇫🇷 [Version française](NOTIFICATIONS.fr.md)

LogviewR has two kinds of notifications:

- **Internal notifications**: small cards in the app's central bar (browser only).
- **Webhooks**: messages pushed by the LogviewR server to **Discord**, **Telegram** or any **generic HTTP endpoint**.

> **Deprecation notice.** Every event on this page comes from the deprecated **Fail2ban plugin**: `ban` events from its ban sync, `action` events from its manual ban/unban buttons. The read-only **BanviewR** integration that replaces it ([BANVIEWR.md](BANVIEWR.md)) sends no webhook. Once you migrate to BanviewR, these notifications stop, and **v0.18.0** removes the Fail2ban plugin with its `ban` webhook events. The same applies to the fail2ban MQTT sensors and Prometheus metrics.

## Turn it on

Admin only. Open **Settings > Notifications**. The tab has two sub-tabs:

1. **Internal notifications**: three toggles, saved at once.
2. **Webhooks**: click **Discord**, **Telegram** or **Générique** (label not translated) to open the form, fill it, click **Add**. A new webhook is enabled right away.

In the webhook list, each entry has a toggle (enable/disable), a **Test** button, an edit button and a delete button. Badges show the selected events (**Ban**, **Attempt**, **Action**) and the delivery mode (**Immediate** or **Grouped /N min**).

## Internal notifications

| Setting | Default | Effect |
|---|---|---|
| **IP bans** | on | Card when an IP is banned by Fail2ban (Fail2ban page open) |
| **Login attempts** | on | Card when new failed attempts are detected on a jail |
| **Action feedback** | on | Confirmation or error after an action (manual ban, config, etc.) |

**IP bans** and **Login attempts** are produced by the Fail2ban page only (deprecated, see above). **Action feedback** covers all LogviewR actions and stays.

## Webhook settings

### Common fields

| Setting | Default | Effect |
|---|---|---|
| **Name** | (required) | Label shown in the list |
| **Discord webhook URL** / **Endpoint URL** | (required for Discord and Générique) | Target URL. Discord must start with `https://discord.com/api/webhooks/` |
| **Trigger events** | **IP bans** only | Which events are sent (see [Event types](#event-types)) |
| **Delivery grouping** | **Immediate, 1 message per event** | Or group every 5, 15 or 30 minutes (server clock, `*/N` minutes) |
| **Maximum ... events per message** | 10 | Events per grouped message; the rest wait for the next tick |

Generic webhooks also have a `method` field (`POST` by default, `PUT` allowed); it is set through the API only.

### Trigger filters

| Setting | Default | Effect |
|---|---|---|
| **Jails covered** | empty (all) | Comma-separated jail names. `ban` events only |
| **Minimum failures** | 0 (all) | Skip bans with fewer failures. `ban` events only |
| **Limit / hour** | 0 (unlimited) | Max notifications per webhook in a rolling hour. All events |
| **IP cooldown (min)** | 0 (none) | Skip a new ban for the same IP within N minutes. `ban` events only |
| **Active hours window** | off | Send only **From** X h **to** Y h **(server time)**. Overnight ranges work (22 to 6). All events |

All filters are fail2ban specific and go away with the Fail2ban plugin.

### Discord options

| Setting | Default | Effect |
|---|---|---|
| **Bot display name** | Discord default | Overrides the webhook username |
| **Avatar URL** | Discord default | Overrides the webhook avatar |
| **Thread / Forum ID** | empty | Adds `?thread_id=<id>` to post into a thread |
| **Mention** | empty | `@here`, `@everyone` or a numeric role ID, added to the message |
| **Embed colors** | Auto ban red `#e74c3c`, Manual ban orange `#e67e22`, Unban green `#2ecc71` | Embed side color per event |

### Telegram options

| Setting | Default | Effect |
|---|---|---|
| **Bot Token** | (required) | Token from `@BotFather`, format `123456789:AA...` |
| **Chat ID** | (required) | Numeric chat or group ID (groups start with `-100`). `@userinfobot` gives it |
| **Silent notification** | off | Sends with `disable_notification` (no sound) |
| **Disable link preview** | off | Sends with `disable_web_page_preview` |
| **Topic ID (supergroup)** | empty | Sends into a supergroup topic (`message_thread_id`) |

### Customize messages (Discord and Telegram)

Leave empty to keep the default format. Discord accepts Markdown, Telegram accepts HTML (`<b>`, `<code>`, `<i>`). Generic webhooks ignore templates.

| Template | Variables |
|---|---|
| **Solo ban (automatic)** | `{{ip}}` `{{jail}}` `{{bantime}}` `{{failures}}` `{{domain}}` `{{date}}` `{{time}}` |
| **Grouped summary** | `{{count}}` `{{list}}` |
| **Manual action (ban / unban)** | `{{ip}}` `{{jail}}` `{{action}}` `{{by}}` `{{date}}` `{{time}}` |

Dates and times use the French format (`fr-FR`). `{{bantime}}` is in minutes or `Permanent`. Missing values render as a long dash. An unknown variable is left as is.

## Telegram setup

1. In Telegram, talk to `@BotFather`, run `/newbot`, copy the token.
2. Add the bot to your group (or start a chat with it), then get the chat ID with `@userinfobot`.
3. In **Settings > Notifications > Webhooks**, click **Telegram**, paste the token and click **Verify**. LogviewR calls Telegram `getMe`; on success it shows **Bot: <name>**. This checks the token only, not the chat ID.
4. Fill **Chat ID**, click **Add**, then click **Test** in the list (or **Send a test** in the edit form).

## Event types

| Event | UI label | Source | Sent when |
|---|---|---|---|
| `ban` | **IP bans** | Fail2ban plugin ban sync | A new ban is found in the fail2ban database (not on the first full import) |
| `action` | **Action feedback** | Fail2ban plugin `/ban` and `/unban` routes | An admin bans or unbans an IP from the Fail2ban page |
| `attempt` | **Login attempts** | none | Can be ticked in the form but is never dispatched to webhooks |

### Generic payload

The generic sender always posts one JSON object with an `events` array (one item when immediate, several when grouped). Header: `Content-Type: application/json`.

`ban` event:

```json
{
  "source": "LogviewR",
  "count": 1,
  "timestamp": "2026-12-10T14:03:12.000Z",
  "events": [
    {
      "type": "ban",
      "ip": "203.0.113.45",
      "jail": "sshd",
      "timeofban": 1796911380,
      "bantime": 600,
      "failures": 5,
      "timestamp": "2026-12-10T14:03:00.000Z"
    }
  ]
}
```

`timeofban` is a Unix time in seconds, `bantime` in seconds (`null` if unknown), `failures` can be `null`. The item `timestamp` is the ban time.

`action` event:

```json
{
  "source": "LogviewR",
  "count": 1,
  "timestamp": "2026-12-10T14:05:40.000Z",
  "events": [
    {
      "type": "action",
      "action": "unban",
      "ip": "203.0.113.45",
      "jail": "sshd",
      "username": "admin",
      "timestamp": "2026-12-10T14:05:40.000Z"
    }
  ]
}
```

`action` is `ban` or `unban`; `username` is the logged-in user.

Test message (**Test** button):

```json
{
  "source": "LogviewR",
  "test": true,
  "timestamp": "2026-12-10T14:00:00.000Z",
  "message": "Test webhook notification"
}
```

### Discord and Telegram messages

- **Discord**: one embed. Ban: title `🔴 Nouveau ban Fail2ban`, fields IP, Jail, Durée, Échecs, Domaine. Action: `🔨 Ban manuel` or `✅ Débannissement`, fields IP, Jail, Par. Grouped: `📋 N événements regroupés` with up to 15 lines and a per-jail count.
- **Telegram**: `sendMessage` with `parse_mode: HTML`, same content as text.

Default texts are in French whatever the UI language; use templates to change them.

### Retries

There are **no retries**. A failed send (HTTP error, timeout, Telegram `ok: false`) is written to the server log (`WebhookDispatch ... send failed`) and the event is dropped. Grouped events are taken off the queue before sending, so a failed batch is lost too. Queues live in memory and are lost on restart.

## Examples

Generic webhook to an ntfy-like service, created with the API (admin JWT in `$LOGVIEWR_TOKEN`):

```bash
curl -X POST https://logviewr.example.com/api/notifications/webhooks \
  -H "Authorization: Bearer $LOGVIEWR_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Alerts","type":"generic","url":"https://hooks.example.com/logviewr",
       "events":{"ban":true,"attempt":false,"action":true},"batchWindow":15,"maxPerBatch":20}'
```

Telegram webhook, sshd bans only, quiet at night:

```json
{
  "name": "Telegram sshd",
  "type": "telegram",
  "token": "<your-bot-token>",
  "chatId": "<your-chat-id>",
  "events": { "ban": true, "attempt": false, "action": false },
  "jailFilter": ["sshd"],
  "activeHours": { "from": 8, "to": 23 },
  "telegramSilent": true
}
```

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Save fails with `Private/internal IP addresses are not allowed` or `Localhost URLs are not allowed` | SSRF guard rejects `localhost`, `127.0.0.1`, `0.0.0.0`, `10.x`, `172.16-31.x`, `192.168.x`, `169.254.x` written as an IP | Use a hostname (for example a LAN DNS name) or a public URL |
| `Invalid URL, must start with https://discord.com/api/webhooks/` | The form only accepts the official Discord domain | Copy the URL from Discord: Server Settings, Integrations, Webhooks |
| **Verify** shows `Unauthorized` or **Invalid token** | Wrong or revoked bot token | Get a new token from `@BotFather` |
| Telegram test fails with `chat not found` | Wrong chat ID, or the bot is not in the group / never received a message | Add the bot to the group, send it `/start`, check the ID (`-100...` for supergroups) |
| Test works but no real alert arrives | Fail2ban plugin disabled or migrated to BanviewR, or event not ticked | Expected after migration. Otherwise tick **IP bans** / **Action feedback** and check the filters |
| No alert after the first start | The first full fail2ban import never sends webhooks (avoids a flood) | Wait for the next new ban |
| Some bans are missing | **Jails covered**, **Minimum failures**, **IP cooldown (min)**, **Limit / hour** or **Active hours window** filtered them | Relax the filters; the hour window uses the server time zone |
| `{{domain}}` always shows a long dash | The ban sync does not pass the domain to webhooks | Known limitation |
| Changing **Delivery grouping** has no effect | The batch timer is created once per webhook and kept until restart | Restart LogviewR after changing the interval |
| Message lost | No retries; see [Retries](#retries) | Check the server log for `WebhookDispatch` errors |

## API

Base path `/api/notifications`. All routes need a logged-in session; "admin" means the admin role. No rate limit.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/prefs` | auth | Read internal notification toggles |
| POST | `/prefs` | admin | Save internal notification toggles (`ban`, `attempt`, `action`) |
| GET | `/webhooks` | admin | List webhooks (tokens included) |
| POST | `/webhooks` | admin | Create a webhook |
| PUT | `/webhooks/:id` | admin | Update fields present in the body |
| DELETE | `/webhooks/:id` | admin | Delete a webhook |
| POST | `/webhooks/:id/test` | admin | Send a test message (HTTP 502 with the remote error on failure) |
| POST | `/telegram/verify` | admin | Check a bot token with Telegram `getMe`, body `{ "token": "<your-bot-token>" }` |

Webhooks are stored as JSON in the app config table (key `notification_webhooks`). See [API.md](API.md) for the other routes.
