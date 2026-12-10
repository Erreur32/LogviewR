# Notifications et webhooks

🇬🇧 [English version](NOTIFICATIONS.md)

LogviewR propose deux sortes de notifications :

- **Notifications internes** : petites cartes dans la barre centrale de l'interface (navigateur uniquement).
- **Webhooks** : messages envoyés par le serveur LogviewR vers **Discord**, **Telegram** ou tout **endpoint HTTP générique**.

> **Avis d'obsolescence.** Tous les événements de cette page viennent du **plugin Fail2ban**, obsolète : les événements `ban` de sa synchronisation des bans, les événements `action` de ses boutons de ban/débannissement manuels. L'intégration **BanviewR** en lecture seule qui le remplace ([BANVIEWR.fr.md](BANVIEWR.fr.md)) n'envoie aucun webhook. Une fois la migration vers BanviewR faite, ces notifications s'arrêtent, et la **v0.18.0** supprime le plugin Fail2ban avec ses événements webhook `ban`. Il en va de même pour les capteurs MQTT et les métriques Prometheus de fail2ban.

## Activer

Réservé aux administrateurs. Ouvrez **Paramètres > Notifications**. L'onglet contient deux sous-onglets :

1. **Notifications internes** : trois interrupteurs, enregistrés aussitôt.
2. **Webhooks** : cliquez **Discord**, **Telegram** ou **Générique** pour ouvrir le formulaire, remplissez-le, cliquez **Ajouter**. Un nouveau webhook est actif tout de suite.

Dans la liste, chaque webhook a un interrupteur (activer/désactiver), un bouton **Tester**, un bouton de modification et un bouton de suppression. Des badges indiquent les événements choisis (**Ban**, **Tentative**, **Action**) et le mode d'envoi (**Immédiat** ou **Regroupé /N min**).

## Notifications internes

| Réglage | Défaut | Effet |
|---|---|---|
| **Bannissements IP** | activé | Carte quand une IP est bannie par Fail2ban (page Fail2ban ouverte) |
| **Tentatives de connexion** | activé | Carte quand de nouvelles tentatives échouées sont détectées sur un jail |
| **Retours d'actions** | activé | Confirmation ou erreur après une action (ban manuel, config, etc.) |

**Bannissements IP** et **Tentatives de connexion** ne sont produits que par la page Fail2ban (obsolète, voir plus haut). **Retours d'actions** couvre toutes les actions de LogviewR et reste en place.

## Réglages des webhooks

### Champs communs

| Réglage | Défaut | Effet |
|---|---|---|
| **Nom** | (obligatoire) | Libellé affiché dans la liste |
| **URL Webhook Discord** / **URL Endpoint** | (obligatoire pour Discord et Générique) | URL cible. Pour Discord, elle doit commencer par `https://discord.com/api/webhooks/` |
| **Événements déclencheurs** | **Bannissements IP** seulement | Événements envoyés (voir [Types d'événements](#types-dévénements)) |
| **Regroupement d'envoi** | **Immédiat, 1 message par événement** | Ou regrouper toutes les 5, 15 ou 30 minutes (horloge du serveur, minutes `*/N`) |
| **Maximum ... événements par message** | 10 | Événements par message groupé ; le reste attend le passage suivant |

Les webhooks génériques ont aussi un champ `method` (`POST` par défaut, `PUT` accepté), réglable par l'API seulement.

### Filtres de déclenchement

| Réglage | Défaut | Effet |
|---|---|---|
| **Jails concernés** | vide (tous) | Noms de jails séparés par des virgules. Événements `ban` seulement |
| **Échecs minimum** | 0 (tous) | Ignore les bans avec moins d'échecs. Événements `ban` seulement |
| **Limite / heure** | 0 (illimitée) | Nombre maximal de notifications par webhook sur une heure glissante. Tous les événements |
| **Cooldown IP (min)** | 0 (aucun) | Ignore un nouveau ban de la même IP pendant N minutes. Événements `ban` seulement |
| **Plage horaire active** | désactivée | Envoie seulement **De** X h **à** Y h **(heure serveur)**. Les plages de nuit marchent (22 à 6). Tous les événements |

Tous ces filtres sont propres à fail2ban et disparaissent avec le plugin Fail2ban.

### Options Discord

| Réglage | Défaut | Effet |
|---|---|---|
| **Nom d'affichage du bot** | celui de Discord | Remplace le nom du webhook |
| **URL avatar** | celui de Discord | Remplace l'avatar du webhook |
| **ID Thread / Forum** | vide | Ajoute `?thread_id=<id>` pour poster dans un fil |
| **Mention** | vide | `@here`, `@everyone` ou un ID numérique de rôle, ajouté au message |
| **Couleurs des embeds** | Ban auto rouge `#e74c3c`, Ban manuel orange `#e67e22`, Débannissement vert `#2ecc71` | Couleur latérale de l'embed selon l'événement |

### Options Telegram

| Réglage | Défaut | Effet |
|---|---|---|
| **Token du Bot** | (obligatoire) | Token donné par `@BotFather`, format `123456789:AA...` |
| **Chat ID** | (obligatoire) | ID numérique du chat ou du groupe (les groupes commencent par `-100`). `@userinfobot` le donne |
| **Notification silencieuse** | désactivée | Envoie avec `disable_notification` (aucun son) |
| **Désactiver l'aperçu des liens** | désactivé | Envoie avec `disable_web_page_preview` |
| **ID du topic (supergroupe)** | vide | Envoie dans un topic de supergroupe (`message_thread_id`) |

### Personnaliser les messages (Discord et Telegram)

Laissez vide pour garder le format par défaut. Discord accepte le Markdown, Telegram le HTML (`<b>`, `<code>`, `<i>`). Les webhooks génériques ignorent les modèles.

| Modèle | Variables |
|---|---|
| **Ban solo (automatique)** | `{{ip}}` `{{jail}}` `{{bantime}}` `{{failures}}` `{{domain}}` `{{date}}` `{{time}}` |
| **Résumé groupé** | `{{count}}` `{{list}}` |
| **Action manuelle (ban / débannissement)** | `{{ip}}` `{{jail}}` `{{action}}` `{{by}}` `{{date}}` `{{time}}` |

Dates et heures sont au format français (`fr-FR`). `{{bantime}}` est en minutes ou vaut `Permanent`. Une valeur absente s'affiche comme un tiret long. Une variable inconnue est laissée telle quelle.

## Configurer Telegram

1. Dans Telegram, écrivez à `@BotFather`, lancez `/newbot`, copiez le token.
2. Ajoutez le bot à votre groupe (ou ouvrez une conversation avec lui), puis récupérez le Chat ID avec `@userinfobot`.
3. Dans **Paramètres > Notifications > Webhooks**, cliquez **Telegram**, collez le token et cliquez **Vérifier**. LogviewR appelle `getMe` chez Telegram ; si tout va bien, il affiche **Bot : <nom>**. Seul le token est vérifié, pas le Chat ID.
4. Remplissez **Chat ID**, cliquez **Ajouter**, puis **Tester** dans la liste (ou **Envoyer un test** dans le formulaire de modification).

## Types d'événements

| Événement | Libellé dans l'interface | Source | Envoyé quand |
|---|---|---|---|
| `ban` | **Bannissements IP** | Synchronisation des bans du plugin Fail2ban | Un nouveau ban apparaît dans la base fail2ban (pas lors du premier import complet) |
| `action` | **Retours d'actions** | Routes `/ban` et `/unban` du plugin Fail2ban | Un administrateur bannit ou débannit une IP depuis la page Fail2ban |
| `attempt` | **Tentatives de connexion** | aucune | Peut être coché dans le formulaire mais n'est jamais envoyé aux webhooks |

### Contenu générique

L'envoi générique poste toujours un objet JSON avec un tableau `events` (un élément en mode immédiat, plusieurs en mode groupé). En-tête : `Content-Type: application/json`.

Événement `ban` :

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

`timeofban` est un temps Unix en secondes, `bantime` en secondes (`null` si inconnu), `failures` peut valoir `null`. Le `timestamp` de l'élément est l'heure du ban.

Événement `action` :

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

`action` vaut `ban` ou `unban` ; `username` est l'utilisateur connecté.

Message de test (bouton **Tester**) :

```json
{
  "source": "LogviewR",
  "test": true,
  "timestamp": "2026-12-10T14:00:00.000Z",
  "message": "Test webhook notification"
}
```

### Messages Discord et Telegram

- **Discord** : un embed. Ban : titre `🔴 Nouveau ban Fail2ban`, champs IP, Jail, Durée, Échecs, Domaine. Action : `🔨 Ban manuel` ou `✅ Débannissement`, champs IP, Jail, Par. Groupé : `📋 N événements regroupés` avec jusqu'à 15 lignes et un décompte par jail.
- **Telegram** : `sendMessage` avec `parse_mode: HTML`, même contenu sous forme de texte.

Les textes par défaut sont en français quelle que soit la langue de l'interface ; utilisez les modèles pour les changer.

### Nouvelles tentatives

Il n'y a **aucune nouvelle tentative**. Un envoi raté (erreur HTTP, délai dépassé, `ok: false` de Telegram) est écrit dans le journal du serveur (`WebhookDispatch ... send failed`) et l'événement est perdu. Les événements groupés sont retirés de la file avant l'envoi, donc un lot raté est perdu lui aussi. Les files sont en mémoire et se vident au redémarrage.

## Exemples

Webhook générique vers un service de type ntfy, créé par l'API (JWT administrateur dans `$LOGVIEWR_TOKEN`) :

```bash
curl -X POST https://logviewr.example.com/api/notifications/webhooks \
  -H "Authorization: Bearer $LOGVIEWR_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Alertes","type":"generic","url":"https://hooks.example.com/logviewr",
       "events":{"ban":true,"attempt":false,"action":true},"batchWindow":15,"maxPerBatch":20}'
```

Webhook Telegram, bans sshd seulement, silencieux la nuit :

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

## Dépannage

| Symptôme | Cause | Solution |
|---|---|---|
| L'enregistrement échoue avec `Private/internal IP addresses are not allowed` ou `Localhost URLs are not allowed` | La protection SSRF refuse `localhost`, `127.0.0.1`, `0.0.0.0`, `10.x`, `172.16-31.x`, `192.168.x`, `169.254.x` écrits sous forme d'IP | Utilisez un nom d'hôte (par exemple un nom DNS du réseau local) ou une URL publique |
| `URL invalide, doit commencer par https://discord.com/api/webhooks/` | Le formulaire n'accepte que le domaine officiel de Discord | Copiez l'URL depuis Discord : Paramètres du serveur, Intégrations, Webhooks |
| **Vérifier** affiche `Unauthorized` ou **Token invalide** | Token du bot faux ou révoqué | Demandez un nouveau token à `@BotFather` |
| Le test Telegram échoue avec `chat not found` | Chat ID faux, ou le bot n'est pas dans le groupe / n'a jamais reçu de message | Ajoutez le bot au groupe, envoyez-lui `/start`, vérifiez l'ID (`-100...` pour les supergroupes) |
| Le test marche mais aucune vraie alerte n'arrive | Plugin Fail2ban désactivé ou migré vers BanviewR, ou événement non coché | Normal après la migration. Sinon cochez **Bannissements IP** / **Retours d'actions** et vérifiez les filtres |
| Aucune alerte après le premier démarrage | Le premier import complet de fail2ban n'envoie jamais de webhook (évite un déluge) | Attendez le prochain nouveau ban |
| Des bans manquent | **Jails concernés**, **Échecs minimum**, **Cooldown IP (min)**, **Limite / heure** ou **Plage horaire active** les ont filtrés | Assouplissez les filtres ; la plage horaire suit le fuseau du serveur |
| `{{domain}}` affiche toujours un tiret long | La synchronisation des bans ne transmet pas le domaine aux webhooks | Limite connue |
| Changer le **Regroupement d'envoi** n'a aucun effet | Le minuteur de regroupement est créé une fois par webhook et gardé jusqu'au redémarrage | Redémarrez LogviewR après avoir changé l'intervalle |
| Message perdu | Aucune nouvelle tentative ; voir [Nouvelles tentatives](#nouvelles-tentatives) | Cherchez les erreurs `WebhookDispatch` dans le journal du serveur |

## API

Chemin de base `/api/notifications`. Toutes les routes demandent une session ouverte ; « admin » signifie le rôle administrateur. Pas de limite de débit.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/prefs` | auth | Lire les interrupteurs des notifications internes |
| POST | `/prefs` | admin | Enregistrer les interrupteurs des notifications internes (`ban`, `attempt`, `action`) |
| GET | `/webhooks` | admin | Lister les webhooks (tokens compris) |
| POST | `/webhooks` | admin | Créer un webhook |
| PUT | `/webhooks/:id` | admin | Modifier les champs présents dans le corps |
| DELETE | `/webhooks/:id` | admin | Supprimer un webhook |
| POST | `/webhooks/:id/test` | admin | Envoyer un message de test (HTTP 502 avec l'erreur distante en cas d'échec) |
| POST | `/telegram/verify` | admin | Vérifier un token de bot avec `getMe` de Telegram, corps `{ "token": "<your-bot-token>" }` |

Les webhooks sont stockés en JSON dans la table de configuration de l'application (clé `notification_webhooks`). Voir [API.fr.md](API.fr.md) pour les autres routes.
