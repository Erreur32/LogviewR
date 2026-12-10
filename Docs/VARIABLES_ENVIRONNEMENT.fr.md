# Variables d'environnement

> 🇬🇧 [Read in English](./VARIABLES_ENVIRONNEMENT.md)

LogviewR lit ses variables d'environnement dans le processus (`process.env`) au démarrage. Sous Docker, elles viennent du bloc `environment:` du fichier compose, qui substitue lui-même les `${VAR:-défaut}` depuis votre shell ou depuis un fichier `.env` placé à côté du fichier compose. La plupart des réglages (URL publique, durée du JWT, MCP, BanviewR, plugins) se modifient aussi depuis l'interface web et sont enregistrés dans SQLite ; quand une variable et une valeur de l'interface coexistent, le tableau indique laquelle l'emporte. Les valeurs par défaut ci-dessous sont celles du code, pas celles des fichiers compose (celles-ci sont listées dans [Quel fichier compose définit quoi](#quel-fichier-compose-définit-quoi)).

## Serveur et réseau

| Variable | Défaut | Effet |
|---|---|---|
| `PORT` | `3000` si `NODE_ENV=production`, sinon `3005` (`server/config.ts`). L'image Docker définit `3000`. | Port d'écoute du serveur Express (API, WebSocket, frontend compilé), lié à `0.0.0.0`. En dev, Vite y relaie aussi `/api` et `/ws`. |
| `NODE_ENV` | non définie (`npm run dev:server` met `development`, `npm start` et l'image Docker mettent `production`) | `production` : sert le frontend compilé depuis `dist/`, CORS limité à la même origine, en-tête HSTS, logs de débogage coupés par défaut. Autre valeur : liste CORS de dev (localhost et 192.168.x.x sur 5175 et 3000, tout port de 127.0.0.1), logs de débogage actifs. |
| `TZ` | `Europe/Paris` dans les fichiers compose | Fuseau horaire du processus (comportement standard de Node) et valeur `timezone=` écrite dans la section `[app]` quand LogviewR exporte `logviewr.conf`. |
| `PUBLIC_URL` | aucune | URL publique (ex. `https://logs.example.com`) utilisée dans le bandeau de démarrage et les liens générés. La valeur enregistrée dans Administration l'emporte sur cette variable. |
| `DASHBOARD_URL` | aucune | Ancien alias de `PUBLIC_URL`, lu seulement si `PUBLIC_URL` est absente. |
| `DASHBOARD_PORT` | `PORT` en production, `VITE_PORT` ou `5175` en dev | Affichage seulement : port montré dans les URL du bandeau de démarrage quand aucune URL publique n'est définie (à définir seulement avec un mappage `ports:` en mode bridge), et en dev le port qu'utilise le navigateur pour le HMR de Vite. Ne change pas le port d'écoute (utiliser `PORT`). Depuis la v0.17.11, la valeur par défaut en production suit `PORT` (avant, 7500 fixe) et celle du Docker dev est le port de Vite (avant, 3777, venu d'un fichier compose supprimé). |
| `SERVER_PORT` | `3779` (bandeau Docker dev) | Affichage seulement dans le bandeau Docker dev. Dans `vite.config.ts`, cible de proxy de repli quand `PORT` est absente. |
| `VITE_PORT` | `5175` | Port du serveur de dev Vite (`vite.config.ts`), aussi affiché dans le bandeau npm dev. |
| `HOST_IP` | aucune | IP de l'hôte affichée dans le bandeau de démarrage sous Docker. Sans elle, LogviewR la devine depuis `/host/proc/net/route`, ce qui peut renvoyer la passerelle Docker. |
| `CORS_ORIGIN` | aucune (même origine seulement) | Production seulement : une origine supplémentaire autorisée par CORS, pour un frontend servi depuis un autre hôte. Ignorée en dev. |
| `TRUSTED_PROXY_IPS` | aucune (boucle locale `127.0.0.1`, `::1` toujours de confiance) | IP ou CIDR, séparés par des virgules, des reverse proxies dont le `X-Forwarded-For` est cru pour trouver l'IP du client (limites de débit, listes d'autorisation hors `/mcp`). |
| `GITHUB_TOKEN` | aucune | Jeton facultatif pour l'API GitHub du vérificateur de mises à jour (`server/routes/updates.ts`), relève la limite de requêtes. `scripts/check-docker-build.js` accepte aussi `GH_TOKEN`. |
| `BANVIEWR_URL` | aucune | URL de base de BanviewR pour la vue fail2ban en lecture seule. L'emporte sur la valeur saisie dans Administration > BanviewR. Voir [BANVIEWR.fr.md](./BANVIEWR.fr.md). |
| `BANVIEWR_TOKEN` | aucune | Jeton BanviewR avec la portée `read`. L'emporte sur la valeur saisie dans Administration. |

## Sécurité et authentification

| Variable | Défaut | Effet |
|---|---|---|
| `JWT_SECRET` | aucune | Secret de signature des jetons de connexion. Si elle est absente (ou égale à un exemple connu comme `change-me-in-production-please-use-strong-secret`), LogviewR génère un secret aléatoire et l'enregistre en base, donc les sessions survivent aux redémarrages ; un avertissement est journalisé et le panneau sécurité le signale. Définissez la vôtre pour maîtriser l'invalidation des jetons : générez-la avec `openssl rand -base64 32` et mettez-la dans `.env`. Ne la commitez jamais. |
| `JWT_EXPIRES_IN` | `7d` | Durée de vie du jeton de connexion. La valeur enregistrée dans Administration (`jwt_expires_in` en base) l'emporte sur cette variable. |
| `REQUIRE_HTTPS` | `false` | Seule la valeur `true` est reconnue. Depuis la v0.17.11 elle est appliquée : les pages demandées en HTTP simple sont redirigées vers `https://`, les appels d'API reçoivent 403 `HTTPS_REQUIRED`. HTTPS veut dire une connexion TLS, ou `X-Forwarded-Proto: https` posé par un proxy de confiance (boucle locale ou `TRUSTED_PROXY_IPS`) ; les appels locaux sans cet en-tête (healthcheck Docker) passent toujours. Vérifiez que votre proxy envoie `X-Forwarded-Proto` avant de l'activer. |

## Chemins et Docker

| Variable | Défaut | Effet |
|---|---|---|
| `DATABASE_PATH` | `<racine du projet>/data/dashboard.db` (sous Docker : `/app/data/dashboard.db`) | Fichier SQLite. `:memory:` est accepté (utilisé par les tests). |
| `CONFIG_FILE_PATH` | `config/logviewr.conf` à la racine du projet (sous Docker : `/app/config/logviewr.conf`) | Fichier INI que LogviewR importe et exporte. |
| `HOST_ROOT_PATH` | `/host` | Point de montage du système de fichiers de l'hôte dans le conteneur. Sous Docker, les logs de l'hôte, `/proc`, `/sys`, os-release et les fichiers fail2ban sont lus sous ce préfixe. Voir [HOST_ROOT_PATH.fr.md](./HOST_ROOT_PATH.fr.md). |
| `ADM_GID` | `4` | Compose seulement (`group_add`), pas lue par l'application : GID du groupe `adm` de l'hôte, pour que le conteneur puisse lire `/var/log`. À changer si votre hôte utilise un autre GID. |
| `CONTAINER_NAME` | nom d'hôte du conteneur, sinon `LogviewR` | Nom affiché dans le bandeau de démarrage et les infos système sous Docker. |
| `DOCKER`, `DOCKER_CONTAINER` | non définies | Mettre l'une des deux à `true` force le mode Docker (chemins de l'hôte sous `HOST_ROOT_PATH`). En général inutile : Docker est aussi détecté via `/proc/self/cgroup` et `/.dockerenv`. |
| `DOCKER_IMAGE` | aucune | Nom de l'image affiché dans le panneau d'infos système. |

## MCP

Détails, configuration des clients et modèle de sécurité : [MCP_SERVER.md](./MCP_SERVER.md).

| Variable | Défaut | Effet |
|---|---|---|
| `LOGVIEWR_MCP_ACTOR` | `unknown-mcp-agent` | Transport stdio : nom d'acteur inscrit dans la piste d'audit des actions d'écriture. Les appels HTTP utilisent `http:<nom du jeton>` à la place. |
| `LOGVIEWR_MCP_SCOPE` | `read` | Transport stdio : seule la valeur `read_write` active les outils d'écriture (ban/unban, démarrage/arrêt de jail) ; toute autre valeur vaut lecture seule. Les actions d'écriture doivent aussi être activées dans Réglages > MCP. |
| `LOGVIEWR_MCP_WRITE_RATE_LIMIT` | `5` | Nombre maximal d'actions d'écriture confirmées par fenêtre de 60 s. |
| `LOGVIEWR_MCP_TOKEN` | aucune | Pas lue par LogviewR : variable côté client, utilisée dans les exemples de configuration MCP pour porter le jeton bearer HTTP. |
| `MCP_HTTP_ALLOWED_IPS` | aucune (plages LAN privées et boucle locale quand aucune liste n'existe) | IP ou CIDR, séparés par des virgules, autorisés sur `/mcp`, fusionnés avec la liste saisie dans Réglages > MCP (impossible à assouplir depuis l'interface). Sans effet tant que le transport HTTP est désactivé (par défaut). |
| `MCP_HTTP_ALLOWED_ORIGINS` | aucune | Valeurs `Origin` acceptées sur `/mcp`, séparées par des virgules, seulement pour les clients dans un navigateur (protection contre le DNS rebinding). Les clients natifs n'envoient pas d'`Origin`. |
| `MCP_TRUSTED_PROXY_IPS` | aucune (boucle locale toujours de confiance) | IP ou CIDR, séparés par des virgules, des reverse proxies dont le `X-Forwarded-For` est cru sur `/mcp`. Utile seulement si le proxy tourne sur une autre machine. |

## Débogage

| Variable | Défaut | Effet |
|---|---|---|
| `DEBUG` | non définie | `true` active les logs détaillés des routes système/serveur. Le plugin host-system et le parseur rsyslog journalisent plus de détails pour toute valeur non vide. |
| `DEBUG_VERBOSE` | non définie | `true` : même effet que `DEBUG=true` pour les routes système/serveur. |
| `DEBUG_SYSTEM` | non définie | `true` : même effet que `DEBUG=true` pour les routes système/serveur. |
| `DEBUG_PARSER` | non définie | `true` : journalise le détail de l'analyse dans les parseurs Nginx et Apache. |
| `DEBUG_UPGRADE` | non définie | `true` : journalise chaque requête HTTP d'upgrade (WebSocket). |

## Valeurs par défaut de l'interface

Ces trois variables ne servent qu'à remplir la section `[app]` quand LogviewR exporte `logviewr.conf` ; la langue et le thème réellement affichés se choisissent dans l'application, pas avec ces variables.

| Variable | Défaut | Effet |
|---|---|---|
| `LANGUAGE` | `fr` | Valeur `language=` du fichier exporté. Attention : `LANGUAGE` est aussi une variable de locale standard sur beaucoup de systèmes Linux (ex. `en_US:en`), qui se retrouve alors dans le fichier. |
| `THEME` | `dark` | Valeur `theme=` du fichier exporté. |
| `TZ` | `Europe/Paris` | Valeur `timezone=` du fichier exporté (voir Serveur et réseau). |

## Supprimées

Plus lues nulle part dans le code : `FREEBOX_HOST` (plugin Freebox retiré), `VITE_ANALYTICS_HOST` et `VITE_ANALYTICS_SITE_ID` (analytique Rybbit retirée ; à enlever des anciens fichiers `.env`). Le fichier `docker-compose.dev.yml` n'existe plus.

## Quel fichier compose définit quoi

Les trois fichiers utilisent `network_mode: host`, donc `PORT` est le port joignable sur l'hôte (pas de mappage de ports).

| Fichier | Image | `environment:` défini | Valeurs par défaut |
|---|---|---|---|
| `docker-compose.yml` | `ghcr.io/erreur32/logviewr:latest` | `JWT_SECRET`, `PORT`, `HOST_IP`, `HOST_ROOT_PATH`, `CONFIG_FILE_PATH`, `TZ` ; `ADM_GID` via `group_add` | `PORT=7500`, `HOST_ROOT_PATH=/host`, `CONFIG_FILE_PATH=/app/config/logviewr.conf`, `TZ=Europe/Paris`, `ADM_GID=4` ; données dans `./data` |
| `docker-compose.fail2ban.yml` | identique | identique, plus des exemples commentés pour `BANVIEWR_URL`, `BANVIEWR_TOKEN`, `MCP_HTTP_ALLOWED_IPS`, `MCP_HTTP_ALLOWED_ORIGINS`, `MCP_TRUSTED_PROXY_IPS` | identiques |
| `docker-compose.local.yml` | construite depuis le `Dockerfile` local | même liste que `docker-compose.yml` | `PORT=5175` ; données dans le volume `logviewr_data_local` |

`NODE_ENV=production` et `PORT=3000` viennent du `Dockerfile` ; le `PORT` du compose remplace ce dernier. `DATABASE_PATH` n'est jamais définie par compose, la base est donc `/app/data/dashboard.db`.

## Ports en mode dev

`npm run dev` lance deux processus :

- **Vite** (`vite.config.ts`) sur le port `5175` (`VITE_PORT`). Ouvrir `http://localhost:5175`.
- **Backend** (`tsx watch server/index.ts`, `NODE_ENV=development`) sur le port `3005` (`PORT`, défaut de `server/config.ts`).

Vite relaie `/api` et `/ws` vers `http://127.0.0.1:${PORT || SERVER_PORT || 3005}`, donc le navigateur ne parle qu'au port 5175. Si vous changez le port du backend, exportez le même `PORT` pour les deux processus (par exemple depuis un `.env` chargé par votre shell), sinon le proxy vise le mauvais port.
