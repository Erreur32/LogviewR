# Notifications et webhooks (retirés)

🇬🇧 [English version](NOTIFICATIONS.md)

L'onglet Notifications (*Réglages → Notifications* : webhooks Discord, Telegram et génériques, plus les alertes de ban, de tentative et d'action dans l'application) et les routes `/api/notifications/*` ont été retirés en **v0.18.17**. Ils ne recevaient que les événements du plugin Fail2ban intégré, retiré dans la même version.

Les réglages enregistrés par les anciennes versions restent dans la base, mais ne sont plus lus.

fail2ban et les bannissements sont désormais gérés par [BanviewR](https://github.com/Erreur32/BanviewR) : réglez les alertes là-bas. Pour afficher les données de BanviewR dans LogviewR, voir [BANVIEWR.fr.md](BANVIEWR.fr.md).
