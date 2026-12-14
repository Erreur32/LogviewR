# Référence de l'API REST (index)

Cette page liste toutes les routes HTTP du serveur LogviewR, regroupées par point de montage. C'est un index : une ligne par route, avec l'authentification et la limite de débit de chaque groupe. Pour les schémas de requête et de réponse, lire le fichier de routes indiqué dans chaque section.

🇬🇧 [English version](API.md)

> **Changements de la 0.17.9.** L'inscription ne crée que le premier admin, puis répond 403. Chaque requête authentifiée relit le compte (rôle lu en base ; un compte désactivé, supprimé ou dont le mot de passe a changé perd ses jetons) ; `PUT /api/users/:id` renvoie un nouveau `token` après un changement de son propre mot de passe. Les lectures brutes du plugin Fail2ban (`filters/:name`, `actions/:name`, `config`, `config/parsed`, `db-export`, sauvegardes, `backup/full`) sont réservées aux admins. `GET /api/plugins[/:id]` masque les réglages secrets aux non-admins. `/ws/logs` est réservé aux admins. `GET /files/:fileId/logs` et `/files/:id/stats` appliquent le contrôle des répertoires de logs. `/api/users/check` ne renvoie plus `userCount`.

> **Changements de la 0.17.8.** `GET /api/system/server`, `/network` et `/server/docker` demandent désormais une authentification ; `GET /api/system/environment` aussi (30/min). `GET /api/metrics/prometheus` répond 404 tant que l'export est désactivé, et exige sinon le jeton de collecte (`Bearer lvr_metrics_...`) ou un JWT de session, 60/min : **les scrapers existants doivent ajouter le jeton** ([EXPORTERS.fr.md](EXPORTERS.fr.md#jeton-de-collecte)). Les lectures par chemin du visualiseur de logs n'acceptent que les fichiers situés sous les répertoires de logs configurés pour le plugin (403 sinon). Désormais réservés aux admins : les écritures du visualiseur sur les sources, les entrées de fichiers et les regex personnalisées, `POST /api/updates/config`, et toutes les routes autres que GET du plugin Fail2ban. `POST /api/system/security` vérifie ses bornes (400). L'IP du client est lue dans `X-Forwarded-For` de droite à gauche, à travers les seuls proxys de confiance ([SECURITY.fr.md](SECURITY.fr.md#ip-du-client-et-trusted_proxy_ips)).

## Bases

### URL de base

Toutes les routes sont servies par le serveur LogviewR, sous `/api/` (port `3005` en développement, même origine que l'interface web en production). Les WebSockets sont sous `/ws/`, le point d'accès MCP distant sous `/mcp`.

### Authentification (JWT Bearer)

La plupart des routes demandent un JWT dans l'en-tête `Authorization` :

```bash
# 1. Connexion : le jeton est dans result.token
curl -s -X POST http://localhost:3005/api/users/login \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"admin\",\"password\":\"$LOGVIEWR_PASSWORD\"}"
# -> { "success": true, "result": { "token": "eyJ...", "user": { ... } } }

# 2. Appeler n'importe quelle route protégée avec ce jeton
curl -s http://localhost:3005/api/users/me -H "Authorization: Bearer eyJ..."
```

- `POST /api/users/login` prend un corps JSON `{ "username", "password" }` (les deux sont obligatoires). Limite : 10 requêtes par minute et par IP ; des échecs répétés verrouillent le compte un moment (HTTP 429, code `ACCOUNT_LOCKED`). L'IP du client est celle du pair TCP, ou celle lue dans `X-Forwarded-For` de droite à gauche quand ce pair est un proxy de confiance (boucle locale ou `TRUSTED_PROXY_IPS`).
- Niveaux d'accès utilisés ci-dessous : **aucun** (public), **auth** (`requireAuth` : tout jeton valide), **admin** (`requireAuth` + `requireAdmin` : jeton d'un utilisateur admin).
- Jeton absent ou invalide : HTTP 401 ; jeton non admin sur une route admin : HTTP 403.
- Un WebSocket ne peut pas envoyer d'en-tête : passer le même JWT en `?token=<jwt>` (voir [WebSocket](#websocket)).
- Le point d'accès MCP distant `/mcp` n'utilise **pas** le JWT : il prend un jeton d'accès MCP (`lvr_mcp_...`), voir [MCP](#point-daccès-mcp-json-rpc--mcp).

### Enveloppe de réponse

Chaque route JSON répond avec une enveloppe :

```json
{ "success": true, "result": { ... } }
```

- Beaucoup de routes signalent une erreur fonctionnelle **dans** l'enveloppe, avec HTTP 200 : `{ "success": true, "result": { "ok": false, "error": "..." } }`. Toujours vérifier `result.ok` quand il est présent, pas seulement le statut HTTP.
- Les erreurs inattendues (validation, authentification, erreur serveur) passent par le gestionnaire d'erreurs : HTTP 4xx/5xx avec `{ "success": false, "error": { "code": "...", "message": "..." } }`.
- Exceptions : `GET /api/health` (JSON brut), `GET /api/metrics/prometheus` et `/influxdb` (texte), `GET /api/docs` (HTML), les téléchargements de fichiers, `/mcp` (JSON-RPC 2.0).

### Spécification OpenAPI

Une spécification OpenAPI 3 partielle (environ 12 routes : métriques, plugins, configuration, favicon, utilisateurs, système) est servie par le serveur lui-même (admin seulement) :

- `GET /api/docs/openapi.json` : la spécification en JSON.
- `GET /api/docs` : page Swagger UI qui l'affiche.

Source : `server/routes/api-docs.ts`. Cette page couvre les autres routes.

### Nombre de routes

Environ 262 routes HTTP plus 2 chemins WebSocket, dont 107 appartiennent au plugin Fail2ban, obsolète.

## Résumé

| Point de montage | Routes | Accès | Limite de débit | Source |
|---|---|---|---|---|
| `/api/health` | 1 | aucun | aucune | `server/index.ts` |
| `/api/users` | 10 | variable | par route (en mémoire) | `server/routes/users.ts` |
| `/api/plugins` | 9 | auth / admin | 30/min sur `npm/*` | `server/routes/plugins.ts` |
| `/api/plugins/fail2ban` | 107 | auth (GET) / admin (écritures) | 300/min (toutes routes) | `server/plugins/fail2ban/Fail2banPlugin.ts` (obsolète) |
| `/api/banviewr` | 8 | auth / admin | 240/min | `server/routes/banviewr.ts` |
| `/api/log-viewer` | 41 | auth / admin | 150/min | `server/routes/log-viewer.ts` |
| `/api/logs` | 4 | admin | 30/min | `server/routes/logs.ts` |
| `/api/config` | 4 | admin | aucune | `server/routes/config.ts` |
| `/api/metrics` | 10 | variable | 60/min sur `prometheus` | `server/routes/metrics.ts` |
| `/api/docs` | 2 | admin | aucune | `server/routes/api-docs.ts` |
| `/api/database` | 6 | auth / admin | aucune | `server/routes/database.ts` |
| `/api/info` | 1 | auth | aucune | `server/routes/info.ts` |
| `/api/system` | 9 | auth / admin | 10/min sur `security-status`, 30/min sur `environment` | `server/routes/system.ts`, `systemServer.ts` |
| `/api/settings` | 6 | auth / admin | aucune | `server/routes/settings.ts` |
| `/api/mcp` | 15 | admin | 30/min | `server/routes/mcp.ts` |
| `/mcp` | 3 | jeton MCP | 60/min | `server/mcp/httpTransport.ts` |
| `/api/notifications` | 8 | auth / admin | aucune | `server/routes/notifications.ts` |
| `/api/updates` | 3 | auth / admin | aucune | `server/routes/updates.ts` |
| `/api/debug` | 4 | admin | aucune | `server/routes/debug.ts` |
| `/api/security` | 6 | admin | aucune | `server/routes/security.ts` |
| `/api/ip` | 1 | auth | 30/min | `server/routes/ipLookup.ts` |
| `/api/favicon` | 1 | auth | 120/min | `server/routes/favicon.ts` |
| `/api/favorites` | 3 | auth | 60/min | `server/routes/favorites.ts` |
| `/ws/logs`, `/ws/log-viewer` | 2 | JWT dans l'URL | aucune | `server/services/*WebSocket.ts` |

Les limites de débit s'appliquent par IP cliente, sur une fenêtre d'une minute. Sauf mention contraire, elles utilisent `express-rate-limit`.

## Santé

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/api/health` | aucun | Test de vie : `{ status: "ok", timestamp }` (sans enveloppe) |

## Utilisateurs et sessions : `/api/users`

Limite de débit : limiteur en mémoire par IP et par route, valeurs dans le tableau (requêtes par minute).

| Méthode | Chemin | Accès | Limite | Rôle |
|---|---|---|---|---|
| GET | `/check` | aucun | 20 | Indique si un premier utilisateur existe (écran d'installation) |
| POST | `/register` | aucun | 5 | Créer le premier compte (admin) ; 403 `REGISTRATION_CLOSED` dès qu'un compte existe (v0.17.9) |
| POST | `/login` | aucun | 10 | Connexion, renvoie `{ token, user }` |
| POST | `/logout` | auth | | Déconnexion (entrée d'audit) |
| GET | `/me` | auth | 30 | Utilisateur courant |
| GET | `/` | admin | | Liste des utilisateurs |
| GET | `/:id` | admin | | Un utilisateur |
| POST | `/` | admin | | Créer un utilisateur |
| PUT | `/:id` | auth | 10 | Modifier un utilisateur (soi-même, ou n'importe lequel pour un admin) |
| DELETE | `/:id` | admin | | Supprimer un utilisateur |

## Plugins : `/api/plugins`

Limite de débit : 30/min sur les trois routes `npm/*` seulement.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/` | auth | Liste des plugins avec leur configuration et leur état |
| GET | `/stats/all` | auth | Statistiques de tous les plugins actifs |
| GET | `/:id` | auth | Un plugin |
| GET | `/:id/stats` | auth | Statistiques d'un plugin |
| POST | `/:id/config` | admin | Enregistrer la configuration d'un plugin (activation, réglages) |
| POST | `/:id/test` | admin | Tester la connexion d'un plugin |
| POST | `/npm/detect-db` | admin | Trouver la source des domaines NPM : `database.sqlite`, sinon `nginx/proxy_host/` (`source` : `sqlite`, `conf`, `none`) |
| POST | `/npm/detect-layout` | admin | Détecter la disposition des logs NPM |
| GET | `/npm/domain-map` | auth | Correspondance hôtes proxy NPM vers domaines |

Chaque plugin peut aussi monter son propre routeur sous `/api/plugins/<id>`. Seul le plugin Fail2ban le fait. À noter : ce routeur est enregistré **après** les routes génériques ci-dessus, donc une route de plugin `GET /stats`, `POST /config` ou `POST /test` serait masquée par `/:id/stats`, `/:id/config` et `/:id/test` (Express : la première route enregistrée gagne). Le plugin Fail2ban n'a aucune de ces trois routes.

## Plugin Fail2ban (obsolète) : `/api/plugins/fail2ban`

> **Obsolète.** Le plugin Fail2ban intégré est remplacé par l'[intégration BanviewR](BANVIEWR.fr.md) et sera **supprimé en v0.18.0**. Ne pas construire de nouveau client sur ces routes : utiliser `/api/banviewr`.

Accès : `requireAuth` sur chaque route ; depuis la 0.17.8, toute route autre que GET (ban/unban, jails, filtres, actions, config, ipset, iptables, listes de blocage, sauvegardes, restaurations, `db-import`) exige en plus **admin**. `db-import` ne garde que les vraies colonnes de chaque table (`PRAGMA table_info`) et les met entre guillemets. Limite de débit : 300/min par IP sur l'ensemble des routes (en mémoire), plus 30/min sur les routes d'audit et 10/min sur certaines routes d'écriture (`express-rate-limit`). 107 routes, par domaine :

| Domaine | Routes | Contenu |
|---|---|---|
| `check`, `check-npm`, `status`, `sync-state`, `sync-status`, `events/since`, `history` | 7 | Diagnostic, état des jails, synchronisation et historique des bans |
| `ban`, `unban`, `reload` | 3 | Actions fail2ban-client |
| `jails/*` | 5 | Paramètres de jail, démarrage, arrêt, création |
| `filters/*`, `actions/*` | 8 | Lire, enregistrer et tester filtres et actions |
| `config/*` | 10 | Lecture et écriture de fail2ban.conf / jail.local, édition brute, vacuum, service, remise à zéro |
| `whitelist/*` | 2 | Statistiques de liste blanche, IP sûres bannies |
| `map/*`, `geo/:ip`, `dns/batch`, `ip/:ip`, `tracker`, `failing-ips`, `bans-today`, `tops/*` | 13 | Carte, géolocalisation, DNS inverse, vue par IP, classements |
| `audit/*`, `app-audit`, `firewall-audit` | 5 | Vues d'audit |
| `iptables/*` | 16 | Règles, tables, ban/unban, sauvegardes, retour arrière |
| `ipset/*` | 14 | Ensembles, entrées, import, historique, sauvegardes |
| `nftables` | 1 | Règles nftables |
| `blocklists/*` | 7 | Listes de blocage externes : état, rafraîchissement, ajout, retrait, test |
| `logs`, `logs/tail` | 2 | Journal de fail2ban |
| `db-export`, `db-import`, `db-snapshot(s)/*`, `backup/*` | 14 | Export/import de base, instantanés, sauvegarde complète et restauration |

## Intégration BanviewR : `/api/banviewr`

Accès : `requireAuth` sur tout le routeur, `requireAdmin` là où c'est indiqué. Limite de débit : 240/min (appliquée avant l'authentification). Lecture seule côté BanviewR : voir [BANVIEWR.fr.md](BANVIEWR.fr.md).

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/config` | admin | URL de BanviewR, activation (le jeton n'est jamais relu) |
| POST | `/config` | admin | Enregistrer les réglages |
| POST | `/test` | admin | Tester les réglages enregistrés |
| POST | `/migrate` | admin | Passer du plugin Fail2ban à BanviewR (test, activation de BanviewR, désactivation de Fail2ban) |
| GET | `/status` | auth | Intégration utilisable ou non, URL de l'interface BanviewR |
| GET | `/banned-ips` | auth | Adresses bannies actives (badges du visualiseur de logs) |
| GET | `/ip/:ip` | auth | Historique, bans actifs et listes de blocage d'une adresse |
| GET | `/api/*path` | auth | Routes de lecture BanviewR autorisées, relayées (par exemple `/api/banviewr/api/all/stats`) |

## Visualiseur de logs : `/api/log-viewer`

Accès : `requireAuth` sur tout le routeur, `requireAdmin` là où c'est indiqué. Limite de débit : 150/min (appliquée avant l'authentification). 41 routes. Les lectures par chemin (marquées *contrôlé*) n'acceptent que les fichiers situés sous les répertoires de logs configurés pour le plugin, sinon HTTP 403 « This file is outside the log directories configured for this plugin » (voir [LOG_VIEWER.fr.md](LOG_VIEWER.fr.md#quels-fichiers-peuvent-être-lus)). Un `basePath` envoyé à `files`, `scan`, `files-direct` ou `detected-files` n'est pris en compte que pour un admin.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/sources` | auth | Liste des sources de logs |
| POST | `/sources` | admin | Créer une source |
| GET | `/sources/:id` | auth | Une source |
| PUT | `/sources/:id` | admin | Modifier une source |
| DELETE | `/sources/:id` | admin | Supprimer une source |
| GET | `/sources/:id/stats` | auth | Statistiques d'une source |
| GET | `/files` | auth | Liste des fichiers de logs enregistrés |
| PUT | `/files/:id` | admin | Modifier un fichier |
| DELETE | `/files/:id` | admin | Supprimer un fichier |
| GET | `/files/:id/stats` | auth | Statistiques d'un fichier |
| GET | `/files/:fileId/logs` | auth | Lignes analysées d'un fichier enregistré |
| GET | `/plugins/:pluginId/files` | auth | Fichiers d'un plugin |
| POST | `/plugins/:pluginId/scan` | auth | Parcourir le dossier de logs d'un plugin |
| GET | `/plugins/:pluginId/files-direct` | auth | Lister les fichiers sur disque sans la base |
| GET | `/plugins/:pluginId/detected-files` | auth | Fichiers détectés pour un plugin |
| POST | `/plugins/:pluginId/read-direct` | auth | Lire et analyser un fichier par son chemin (contrôlé) |
| POST | `/plugins/:pluginId/read-raw` | auth | Lire les lignes brutes d'un fichier par son chemin (contrôlé) |
| GET | `/plugins/:pluginId/stats` | auth | Statistiques des fichiers d'un plugin |
| POST | `/plugins/:pluginId/detect-format` | auth | Détecter le format de lignes d'exemple (contrôlé) |
| GET | `/plugins/:pluginId/default-regex` | auth | Regex d'analyse par défaut |
| GET | `/plugins/:pluginId/regex-config` | auth | Regex personnalisée d'un plugin ou d'un fichier |
| PUT | `/plugins/:pluginId/regex-config` | admin | Enregistrer une regex personnalisée |
| DELETE | `/plugins/:pluginId/regex-config` | admin | Supprimer une regex personnalisée |
| GET | `/plugins/:pluginId/custom-regex-count` | auth | Nombre de regex personnalisées |
| GET | `/custom-regexes` | auth | Toutes les regex personnalisées |
| POST | `/generate-regex` | auth | Générer une regex à partir d'une ligne d'exemple |
| POST | `/search-all` | auth | Recherche dans tous les fichiers de logs |
| GET | `/domains?q=` | auth | Domaines (proxy hosts NPM, vhosts Apache) contenant `q` : alias, IP résolue, cible NPM, fichiers de logs actuels |
| GET | `/error-summary` | auth | Résumé des erreurs sur l'ensemble des fichiers |
| GET | `/error-summary/progress` | auth | Avancement du résumé des erreurs |
| POST | `/error-summary/invalidate` | auth | Vider le cache du résumé des erreurs |
| POST | `/error-summary/analyze-file` | auth | Analyser un fichier pour le résumé (contrôlé) |
| GET | `/largest-files` | auth | Plus gros fichiers de logs |
| GET | `/analytics` | auth | Analyse des logs (voir [LOG_ANALYTICS.md](LOG_ANALYTICS.md)) |
| GET | `/analytics/progress` | auth | Avancement du calcul des analyses |
| GET | `/analytics/calendar` | auth | Données du calendrier (carte de chaleur) |
| GET | `/analytics/rollup` | auth | Agrégats précalculés |
| GET | `/os-type` | auth | Détection du système de l'hôte |
| GET | `/rsyslog-files` | auth | Fichiers déclarés dans la configuration rsyslog |
| GET | `/detect-logging-services` | auth | Détection de journald, rsyslog, syslog-ng |
| GET | `/log-rotation-info` | auth | Détection de la rotation des logs |
| GET | `/default-log-files` | auth | Fichiers de logs par défaut du système de l'hôte |

## Journal de l'application : `/api/logs`

Accès : admin. Limite de débit : 30/min.

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/` | Entrées du journal d'activité (filtres, pagination) |
| GET | `/count` | Nombre d'entrées |
| DELETE | `/cleanup` | Supprimer les anciennes entrées |
| DELETE | `/` | Supprimer toutes les entrées |

## Fichier de configuration : `/api/config`

Accès : admin. Limite de débit : aucune.

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/export` | Exporter la configuration (format `logviewr.conf`) |
| POST | `/import` | Importer une configuration |
| GET | `/file` | Lire le fichier de configuration sur disque |
| POST | `/sync` | Synchroniser le fichier et la base |

## Métriques : `/api/metrics`

Limite de débit : 60/min sur `/prometheus` seulement.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/prometheus` | jeton de collecte ou auth | Export texte Prometheus. 404 tant que l'export est désactivé ; sinon `Authorization: Bearer <scrape token>` (`lvr_metrics_...`, depuis Paramètres > Métriques > Prometheus) ou un JWT de session. Voir [EXPORTERS.fr.md](EXPORTERS.fr.md#jeton-de-collecte) |
| GET | `/prometheus/audit` | admin | Autotest du point d'accès Prometheus |
| GET | `/influxdb` | admin | Export au format InfluxDB line protocol |
| GET | `/config` | admin | Réglages d'export des métriques |
| POST | `/config` | admin | Enregistrer les réglages d'export (génère le jeton de collecte si Prometheus est activé et le jeton vide) |
| GET | `/mqtt/config` | admin | Réglages MQTT |
| POST | `/mqtt/config` | admin | Enregistrer les réglages MQTT |
| POST | `/mqtt/test` | admin | Tester la connexion au broker MQTT |
| POST | `/mqtt/publish` | admin | Publier tout de suite |
| GET | `/mqtt/status` | auth | État de la connexion MQTT |

## Documentation de l'API : `/api/docs`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/` | admin | Page Swagger UI (HTML) |
| GET | `/openapi.json` | admin | Spécification OpenAPI 3 partielle |

## Base de données : `/api/database`

Limite de débit : aucune.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/stats` | auth | Taille et nombre de pages SQLite, taille du cache, mode synchronous, mode du journal, taille de la base |
| GET | `/config` | admin | Réglages de performance SQLite (mode du journal, synchronous, taille du cache, taille de page, busy timeout, temp store, réglage Docker) |
| POST | `/config` | admin | Enregistrer les réglages SQLite |
| POST | `/apply-config` | admin | Appliquer les réglages tout de suite |
| GET | `/health` | admin | Contrôle d'intégrité et de santé |
| POST | `/vacuum` | admin | Lancer un VACUUM |

## Informations : `/api/info`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/changelog` | auth | Contenu du CHANGELOG (Nouveautés) |

## Système : `/api/system`

Deux routeurs partagent ce point de montage (`system.ts` puis `systemServer.ts`) ; leurs chemins ne se recouvrent pas.

| Méthode | Chemin | Accès | Limite | Rôle |
|---|---|---|---|---|
| GET | `/environment` | auth | 30/min | Environnement d'exécution (npm, Docker dev, Docker prod) |
| GET | `/security-status` | aucun | 10/min | Indique si `JWT_SECRET` est trop court (public depuis la v0.17.11 : l'écran de connexion l'appelle) |
| GET | `/security` | auth | | Réglages de sécurité |
| POST | `/security` | admin | | Enregistrer les réglages de sécurité (tentatives 3 à 10, blocage 5 à 60 minutes, sinon 400 ; gardés en mémoire seulement) |
| GET | `/general` | admin | | Réglages généraux |
| PUT | `/general` | admin | | Enregistrer les réglages généraux |
| GET | `/server` | auth | | CPU, mémoire, disques et uptime de l'hôte |
| GET | `/network` | auth | | Trafic réseau de l'hôte |
| GET | `/server/docker` | auth | | Informations sur les conteneurs Docker |

Depuis la 0.17.8, les trois routes de `systemServer.ts` exigent `requireAuth` ; les exports de métriques et MQTT lisent les mêmes données dans le processus (`collectSystemInfo()`, `collectNetworkInfo()`).

## Réglages : `/api/settings`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/theme` | auth | Réglages du thème |
| POST | `/theme` | admin | Enregistrer le thème (global ; couleurs vérifiées, depuis la v0.17.11) |
| GET | `/stats-ui` | auth | Réglages d'affichage des statistiques |
| POST | `/stats-ui` | auth | Enregistrer l'affichage des statistiques |
| GET | `/analysis` | auth | Réglages d'analyse |
| PUT | `/analysis` | admin | Enregistrer les réglages d'analyse |

## Administration MCP : `/api/mcp`

Accès : admin sur tout le routeur. Limite de débit : 30/min. Voir [MCP_SERVER.md](MCP_SERVER.md).

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/config` | Réglages du serveur MCP |
| POST | `/config` | Enregistrer les réglages MCP |
| GET | `/status` | État du MCP |
| GET | `/write-config` | Réglages des outils d'écriture |
| POST | `/write-config` | Enregistrer les réglages des outils d'écriture |
| GET | `/pending` | Actions d'écriture en attente d'approbation |
| POST | `/pending/:id/approve` | Approuver une action en attente |
| POST | `/pending/:id/reject` | Refuser une action en attente |
| GET | `/audit` | Journal d'audit MCP |
| GET | `/http-config` | Réglages du transport HTTP distant |
| POST | `/http-config` | Enregistrer les réglages HTTP distants |
| GET | `/tokens` | Liste des jetons d'accès MCP |
| POST | `/tokens` | Créer un jeton (affiché une seule fois) |
| DELETE | `/tokens/:id` | Révoquer un jeton |
| DELETE | `/tokens/:id/permanent` | Supprimer un jeton révoqué |

## Point d'accès MCP JSON-RPC : `/mcp`

Transport Streamable HTTP, sans état, actif seulement s'il est activé dans Réglages > MCP. Accès : `Authorization: Bearer lvr_mcp_...` (jeton MCP, pas le JWT), plus une liste d'IP autorisées. Limite de débit : 60/min. Guide complet : [MCP_SERVER.md](MCP_SERVER.md).

| Méthode | Chemin | Rôle |
|---|---|---|
| POST | `/mcp` | Requêtes MCP JSON-RPC 2.0 |
| GET | `/mcp` | 405 (sans état, pas de flux SSE) |
| DELETE | `/mcp` | 405 (aucune session à supprimer) |

## Notifications : `/api/notifications`

Limite de débit : aucune.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/prefs` | auth | Préférences de notification |
| POST | `/prefs` | admin | Enregistrer les préférences |
| GET | `/webhooks` | admin | Liste des webhooks |
| POST | `/webhooks` | admin | Créer un webhook |
| PUT | `/webhooks/:id` | admin | Modifier un webhook |
| DELETE | `/webhooks/:id` | admin | Supprimer un webhook |
| POST | `/webhooks/:id/test` | admin | Envoyer un message de test |
| POST | `/telegram/verify` | admin | Vérifier un jeton de bot / chat Telegram |

## Mises à jour : `/api/updates`

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/check` | auth | Chercher une nouvelle version (`releaseSummary` : résumé `{ headline, more }` sur une ligne pour le bandeau, v0.18.0) |
| GET | `/config` | auth | Réglages de la vérification des mises à jour |
| POST | `/config` | admin | Enregistrer ces réglages |

## Débogage : `/api/debug`

Accès : admin.

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/config` | Réglages du niveau de log |
| POST | `/config` | Enregistrer le niveau de log |
| GET | `/logs` | Tampon des logs du serveur |
| DELETE | `/logs` | Vider le tampon des logs |

## Sécurité : `/api/security`

Accès : admin.

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/audit` | Entrées de l'audit de sécurité |
| GET | `/audit/stats` | Statistiques de l'audit |
| GET | `/audit/export` | Exporter le journal d'audit |
| GET | `/notifications` | Notifications de sécurité |
| GET | `/blocked` | Utilisateurs et IP bloqués (protection anti force brute) |
| POST | `/blocked/:identifier/unblock` | Débloquer un utilisateur ou une IP |

## Recherche d'IP : `/api/ip`

Limite de débit : 30/min (appliquée avant l'authentification).

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/:ip/lookup` | auth | Géolocalisation, whois, nom d'hôte et fournisseur connu d'une IP |

## Favicons : `/api/favicon`

Limite de débit : 120/min (appliquée avant l'authentification). Détails : [FAVICONS.fr.md](FAVICONS.fr.md).

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/:domain` | auth | Favicon du site en data URI, récupérée par le serveur, mise en cache |

## Fichiers de logs favoris : `/api/favorites`

Par utilisateur (v0.18.0). Limite de débit : 60/min. Un favori ne garde qu'une référence : ouvrir le fichier passe toujours par `/api/log-viewer` et son contrôle de chemin. Limite : 50 par utilisateur.

| Méthode | Chemin | Auth | Rôle |
|---|---|---|---|
| GET | `/` | auth | Les favoris de l'appelant `{ favorites: [{ id, pluginId, filePath, logType, createdAt }] }` |
| POST | `/` | auth | Ajouter `{ pluginId, filePath, logType }` (sans effet s'il existe déjà) |
| DELETE | `/?pluginId=...&filePath=...` | auth | Retirer un favori |

## WebSocket

Les deux points d'accès lisent le JWT dans l'URL et ferment la connexion avec le code `4401` s'il est absent ou invalide.

| Chemin | Rôle |
|---|---|
| `/ws/logs?token=<jwt>` | Flux en direct des logs de l'application elle-même |
| `/ws/log-viewer?token=<jwt>` | Suivi en direct des fichiers de logs ; messages client `subscribe`, `unsubscribe`, `filter`. `subscribe` n'accepte que les fichiers situés sous les répertoires de logs configurés pour le plugin (sinon un message `error`) |

Derrière un reverse proxy, voir [NGINX_WEBSOCKET_CONFIG.fr.md](NGINX_WEBSOCKET_CONFIG.fr.md).
