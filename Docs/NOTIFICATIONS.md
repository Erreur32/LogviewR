# Notifications and webhooks (removed)

🇫🇷 [Version française](NOTIFICATIONS.fr.md)

The Notifications tab (*Settings → Notifications*: Discord, Telegram and generic webhooks, plus the in-app ban, attempt and action alerts) and the `/api/notifications/*` routes were removed in **v0.18.17**. They only received events from the built-in Fail2ban plugin, which was removed in the same version.

Settings saved by older versions stay in the database but are no longer read.

Fail2ban and bans are now handled by [BanviewR](https://github.com/Erreur32/BanviewR): set up alerts there. To show BanviewR's data in LogviewR, see [BANVIEWR.md](BANVIEWR.md).
