<div align="center">

<img src="LogviewR_banner.svg" alt="LogviewR" width="512" height="256" />

**Visualiseur de logs en temps réel et analyse de logs pour Apache, Nginx, Nginx Proxy Manager et les logs système,<br>avec une vue fail2ban en lecture seule via [BanviewR](https://github.com/Erreur32/BanviewR).**

![LogviewR](https://img.shields.io/badge/LogviewR-0.25.4-111827?style=for-the-badge)
![Docker](https://img.shields.io/badge/Docker-Ready-1f2937?style=for-the-badge&logo=docker&logoColor=38bdf8)
![React](https://img.shields.io/badge/React-19-111827?style=for-the-badge&logo=react&logoColor=38bdf8)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-111827?style=for-the-badge&logo=typescript&logoColor=60a5fa)
![License](https://img.shields.io/badge/License-MIT-111827?style=for-the-badge)

[![Build](https://img.shields.io/github/actions/workflow/status/Erreur32/LogviewR/docker-publish.yml?style=flat-square&logo=github&label=Build)](https://github.com/Erreur32/LogviewR/actions/workflows/docker-publish.yml)
[![CodeQL](https://img.shields.io/badge/CodeQL-active-brightgreen?style=flat-square&logo=github)](https://github.com/Erreur32/LogviewR/security/code-scanning)
[![SonarCloud](https://img.shields.io/sonar/quality_gate/Erreur32_LogviewR?server=https%3A%2F%2Fsonarcloud.io&style=flat-square&logo=sonarcloud&label=Sonar)](https://sonarcloud.io/summary/overall?id=Erreur32_LogviewR)

[English](README.md) · [Démarrage rapide](#démarrage-rapide) · [Plugins](#plugins) · [Configuration](#configuration) · [Reverse proxy](#reverse-proxy) · [Accès aux logs](#accès-aux-logs-de-lhôte) · [Docs](#documentation)

</div>

---

## Fonctionnalités

| | |
|---|---|
| **Logs en direct** | Suivi en temps réel par WebSocket, une même mise en page pour toutes les sources (en-têtes fixes, choix des colonnes, colonnes vides masquées), filtres par niveau, date, code HTTP, méthode, module Apache, action dpkg |
| **Log Analytics** | Codes HTTP par domaine, top des URL avec le vhost et le fichier qui les a servies, 404, referers, hôtes virtuels, machine d'origine |
| **Logs d'autres machines** | Un agent les envoie par une liaison chiffrée à sens unique, versions signées qui s'installent seules, un secret par machine ([guide](Docs/REMOTE_LOGS.fr.md)) |
| **Plusieurs serveurs web** | Plusieurs Apache, Nginx ou NPM sur la même machine, choisis en bas de page ([guide](Docs/LOG_VIEWER.fr.md#plusieurs-serveurs-web)) |
| **Domaines** | Domaine de chaque fichier lu dans la config Apache / NPM ou le nom du fichier, favicons récupérés par le serveur (sites du LAN compris) |
| **Tableau de bord** | Statistiques par plugin, plus gros fichiers de logs, favoris ouverts en un clic, recherche dans tous les logs |
| **fail2ban** | Vue en lecture seule via [BanviewR](Docs/BANVIEWR.fr.md) : bans, historique, menaces, panneau IP avec whois et passages dans les logs web |
| **Intégrations** | Serveur MCP en lecture seule pour les agents IA, Prometheus, InfluxDB, MQTT / Home Assistant |
| **Sécurité** | Rôles, session dans un cookie HttpOnly (jeton Bearer pour les scripts), double authentification, blocage des connexions, journal d'audit, hôte monté en lecture seule, ni root ni sudo dans le conteneur |

---

## Captures d'écran

**Log d'erreurs Apache**

![Log d'erreurs Apache](Docs/images/log-apache.png)

**Log d'accès Nginx Proxy Manager**

![Log d'accès Nginx Proxy Manager](Docs/images/log-npm.png)

**Log système (dpkg)**

![Log système (dpkg)](Docs/images/log-system.png)

## Démarrage rapide

```bash
mkdir -p /home/docker/logviewr && cd /home/docker/logviewr
echo "JWT_SECRET=$(openssl rand -base64 32)" > .env
wget -O docker-compose.yml https://raw.githubusercontent.com/Erreur32/LogviewR/main/docker-compose.yml
docker compose up -d
```

Ouvrez tout de suite `http://votre-ip:7500` et créez le compte administrateur : il revient au premier inscrit. Le conteneur utilise `network_mode: host` et écoute sur `7500` (`PORT` dans `.env` pour le changer) ; placez un [reverse proxy](#reverse-proxy) devant.

Rien d'autre à faire pour les logs Apache, Nginx, NPM et système. fail2ban est optionnel : connectez une instance [BanviewR](Docs/BANVIEWR.fr.md), rien à installer sur l'hôte.

> **Mise à jour depuis v0.18.16 ou avant :** `docker-compose.fail2ban.yml` n'existe plus. Les anciennes lignes (`cap_add: NET_ADMIN`, montage du socket fail2ban, montages rw de `/etc/fail2ban`) démarrent encore mais ne servent plus : vous pouvez les retirer.
>
> **Mise à jour vers la v0.24.0 :** rien à changer dans le fichier compose. `data/secret.key` est nouveau, il chiffre les secrets de la double authentification : ajoutez-le à vos sauvegardes, à part de la base ([détails](Docs/SECURITY.fr.md#double-authentification)).
>
> **Votre fichier compose date d'avant la v0.20.0 ?** `docker compose pull` ne le change pas. Pour recevoir les logs d'autres machines, copiez dans le vôtre le service `logviewr-receiver` du [`docker-compose.yml`](docker-compose.yml) actuel.

---

## Plugins

<details>
<summary><strong>Host System</strong> : logs système Linux / Unix</summary>

- Syslog, auth, kernel, daemon, mail et logs personnalisés, RFC 3164 / RFC 5424
- Fichiers par défaut selon la famille d'OS (Debian / Ubuntu / Mint, RHEL / Fedora, Arch, openSUSE), paquets, pare-feu et `fail2ban.log` compris ; les fichiers absents de la machine sont grisés
- Colonnes dédiées pour Nextcloud (`nextcloud.log` JSON et scripts occ), dpkg, apt, unattended-upgrades, php-fpm, Lynis, Redis, MariaDB / MySQL, ClamAV, cloud-init
- Chemin de base configurable (`/var/log`, ou `/host/logs` sous Docker), environnement Docker détecté

</details>

<details>
<summary><strong>Apache</strong> : logs d'accès et d'erreurs</summary>

- Formats d'accès Combined, Common et VHost, logs d'erreurs, fichiers `.gz`, regex par défaut modifiable
- Domaine de chaque fichier lu dans la config Apache (`ServerName`, `ServerAlias`, `CustomLog` / `ErrorLog` dans `sites-enabled` ou `conf.d`, en lecture seule), sinon d'après le nom du fichier

</details>

<details>
<summary><strong>Nginx</strong> : logs d'accès et d'erreurs</summary>

- Formats Combined, Common, Main et Extended, logs d'erreurs, fichiers `.gz`, horodatage avec fuseau horaire
- Regex compatibles fail2ban et ELK ; domaine d'après le nom du fichier ou les lignes

</details>

<details>
<summary><strong>Nginx Proxy Manager</strong> : logs des proxy hosts</summary>

- 5 formats détectés automatiquement ; cache, statut upstream, ratio gzip, sous-domaines ; fichiers `.gz`
- Domaine de chaque proxy host lu dans `database.sqlite` de NPM, dans ses `proxy_host/*.conf` générés (installations MySQL / MariaDB), ou dans les lignes

</details>

<details>
<summary><strong>BanviewR</strong> : vue fail2ban en lecture seule</summary>

LogviewR lit fail2ban depuis une instance [BanviewR](https://github.com/Erreur32/BanviewR) ; un seul BanviewR couvre tous les hôtes qu'il surveille.

- Onglets : vue d'ensemble, bans actifs, historique, menaces, pare-feu, listes de blocage, `fail2ban.log`. Toute adresse ouvre un panneau IP (bans, listes, whois, passages dans vos logs web).
- Lecture seule par conception : uniquement des requêtes `GET` vers une liste fixe de routes BanviewR. Bans, jails et config fail2ban restent dans BanviewR. Le jeton reste sur le serveur LogviewR.
- Mise en place : dans BanviewR, *Administration > Jetons API*, créez un jeton `read`. Dans LogviewR, *Paramètres > Plugins > BanviewR* : adresse, jeton, *Tester la connexion*, puis **Activer le plugin BanviewR**. Ou bien `BANVIEWR_URL` et `BANVIEWR_TOKEN`. Guide complet : [Docs/BANVIEWR.fr.md](Docs/BANVIEWR.fr.md).
- `/fail2ban` affiche toujours BanviewR (`/banviewr` y redirige). Le plugin Fail2ban intégré a été retiré en v0.18.17.

</details>

---

## Configuration

<details>
<summary><strong>Variables d'environnement</strong></summary>

| Variable | Description | Défaut |
|----------|-------------|--------|
| `JWT_SECRET` | Conseillé, 32 caractères ou plus : signe les sessions. Absent : LogviewR crée sa propre clé, dans `data/secret.key` | aucun |
| `TRUSTED_PROXY_IPS` | Reverse proxy sur une autre machine (voir [Reverse proxy](#reverse-proxy)) ; se règle aussi dans l'interface | aucun |
| `PORT` | Port d'écoute sur l'hôte (`network_mode: host`) | `7500` (compose), `3000` (image) |
| `DASHBOARD_PORT` | Port hôte, seulement avec un mappage `ports:` (mode bridge) | aucun |
| `HOST_IP` | IP de la machine hôte | auto |
| `HOST_ROOT_PATH` | Racine de l'hôte montée dans le conteneur | `/host` |
| `CONFIG_FILE_PATH` | Fichier de configuration externe | `/app/config/logviewr.conf` |
| `ADM_GID` | GID du groupe `adm` de l'hôte (logs système) | `4` |
| `LOGVIEWR_UID` / `LOGVIEWR_GID` | uid / gid de LogviewR (voir [Utilisateur du conteneur](#accès-aux-logs-de-lhôte)) | `65532` |
| `RECEIVER_RETENTION_DAYS` | [Logs d'autres machines](Docs/REMOTE_LOGS.fr.md) : jours gardés | `30` |
| `RECEIVER_MAX_GB_PER_MACHINE` | Idem : place par machine, les jours les plus anciens partent d'abord | `2` |
| `RECEIVER_MIN_FREE_GB` | Idem : disque libre (Go) sous lequel rien n'est reçu | `10` |
| `BANVIEWR_URL` / `BANVIEWR_TOKEN` | Adresse BanviewR et jeton `read` (prioritaires sur l'interface) | aucun |
| `TZ` | Doit correspondre au fuseau de l'hôte pour lire correctement l'horodatage des logs | `Europe/Paris` |

Référence complète : [Docs/VARIABLES_ENVIRONNEMENT.fr.md](Docs/VARIABLES_ENVIRONNEMENT.fr.md).

</details>

<details>
<summary><strong>Fichiers docker-compose</strong></summary>

| Fichier | Usage |
|---------|-------|
| [`docker-compose.yml`](docker-compose.yml) | **Recommandé.** `network_mode: host`, port `7500`, `no-new-privileges`, exemples commentés pour BanviewR et MCP. Contient la réception des [logs d'autres machines](Docs/REMOTE_LOGS.fr.md), éteinte par défaut (port `7501`) |
| [`docker-compose.local.yml`](docker-compose.local.yml) | Développement : construit l'image en local, port `5175`, mode bridge décrit en commentaire |

Pour changer de port : `PORT=8080` dans `.env`, puis pointer le reverse proxy dessus.

</details>

---

## Reverse proxy

Avec `network_mode: host`, pas de mappage de port Docker : le proxy vise `127.0.0.1:7500` (ou votre `PORT`). Les en-têtes WebSocket sont nécessaires pour les logs en direct.

**Proxy sur une autre machine, ou dans son propre réseau Docker ?** Faites-le viser l'IP de l'hôte de LogviewR au lieu de `127.0.0.1`, puis déclarez-le : *Paramètres > Sécurité > Réseau* le nomme et un clic suffit, sans redémarrage (ou `TRUSTED_PROXY_IPS` dans le fichier compose). Sinon, tous les visiteurs ont l'adresse du proxy et partagent ses échecs de connexion.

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

## Accès aux logs de l'hôte

LogviewR n'a jamais besoin de root sur l'hôte. Trois choses décident de ce qu'il peut ouvrir :

1. **Montage en lecture seule :** `- /:/host:ro`, donc le `/var/log` de l'hôte est `/host/var/log` dans le conteneur. Rien ne peut être écrit ni supprimé sur l'hôte.
2. **Utilisateur non privilégié :** l'entrypoint prépare les groupes en root, puis lance l'application en `node` (uid 65532) avec `su-exec`.
3. **Groupes :** `node` rejoint `adm` (`group_add: "${ADM_GID:-4}"`), qui lit la plupart des logs Debian / Ubuntu (`root:adm 640`), ainsi que le groupe propriétaire de `apache2/`, `httpd/` et `nginx/`. Les autres fichiers restent fermés.

L'application n'ouvre que les fichiers sous `/var/log`, sous le chemin de base du plugin ou sous un chemin ajouté dans ses réglages ; un lien symbolique qui pointe ailleurs est refusé. Un fichier illisible reste listé dans le menu « Fichiers de logs » avec un cadenas et sa cause, et les réglages des plugins affichent un avertissement sous chaque chemin.

<details>
<summary><strong>Donner l'accès à un log (groupe <code>adm</code>)</strong></summary>

Corrigez le fichier **et** sa règle logrotate, sinon l'accès est perdu à la rotation suivante.

```bash
sudo chgrp adm /var/log/<service>/<fichier>.log && sudo chmod 640 /var/log/<service>/<fichier>.log
sudo chmod o+x /var/log/<service>              # si le dossier n'est pas traversable
# /etc/logrotate.d/<service> :  create 640 <propriétaire> adm
sudo logrotate -d /etc/logrotate.d/<service>   # essai à blanc
docker exec -u node logviewr head -n 1 /host/var/log/<service>/<fichier>.log   # vérification
```

| Log | Propriétaire habituel | Correction durable |
|---|---|---|
| `mysql/error.log` | `mysql:mysql 660` | `chgrp adm` + `chmod 640`, `create 640 mysql adm` dans la règle logrotate |
| `clamav/freshclam.log` | `clamav:clamav 640` | freshclam remet son groupe : passer par des ACL (`setfacl -m g:adm:rx /var/log/clamav`, `setfacl -d -m g:adm:r /var/log/clamav`) |
| `php8.x-fpm.log` | `root 600` | `chgrp adm` + `chmod 640` |
| `rkhunter.log` | `root:root 600` | `chgrp adm` + `chmod 640`, `create 640 root adm` |
| `letsencrypt/` | `root 700` | certbot les recrée en 600 et ils contiennent le compte ACME : à laisser fermés |

Un log hors de `/var/log` (par exemple `data/nextcloud.log` de Nextcloud) : l'écrire sous `/var/log`, ou ajouter son vrai chemin dans *Paramètres > Plugins > Host System*. Un lien symbolique dans `/var/log` est refusé volontairement.

Déconseillé : ajouter le groupe d'un service au conteneur (`group_add: - "117"`), ce qui donne à `node` tous les droits de ce groupe.

GID `adm` différent : `getent group adm | cut -d: -f3`, puis `echo "ADM_GID=<gid>" >> .env`.

</details>

<details>
<summary><strong>Utilisateur du conteneur (<code>LOGVIEWR_UID</code>)</strong></summary>

Depuis v0.18.3, l'application tourne en uid / gid **65532**, un uid qu'aucun compte de l'hôte ne reçoit normalement (`useradd` s'arrête à 60000). Avant, `node` avait l'uid 1000, en général le premier compte humain de l'hôte.

```yaml
    environment:
      # LOGVIEWR_UID: 1000   # décommenter pour garder le comportement d'avant v0.18.3
      # LOGVIEWR_GID: 1000
```

- `0` (root) est refusé. L'accès aux logs ne change pas : il passe par `adm`, pas par l'uid.
- Au démarrage, le conteneur affiche son uid et prévient si un compte de l'hôte a le même.
- Mise à jour depuis v0.18.2 ou avant : `data/` et `config/` passent au nouvel uid au premier démarrage. Un script de l'hôte qui lit `data/` en uid 1000 perd l'accès : mettre `LOGVIEWR_UID: 1000` ou lire en root.

</details>

---

## Documentation

<details open>
<summary><strong>Guides</strong></summary>

| Guide | Contenu |
|---|---|
| [fail2ban avec BanviewR](Docs/BANVIEWR.fr.md) | Mise en place en 4 étapes, où est passé chaque ancien onglet |
| [Serveur MCP](Docs/MCP_SERVER.fr.md) | Outils en lecture seule pour les agents IA : logs, recherche d'IP, bans BanviewR ([injection de prompt](Docs/MCP_SERVER.fr.md#injection-de-prompt)) |
| [API REST](Docs/API.fr.md) | Groupes de routes, authentification, limites de débit, enveloppe, WebSocket |
| [Visualiseur de logs](Docs/LOG_VIEWER.fr.md) | Sources, filtres, suivi en direct, recherche globale, générateur de regex, résumé des erreurs |
| [Log Analytics](Docs/LOG_ANALYTICS.fr.md) | Architecture et flux de données du tableau d'analyse |
| [Logs d'autres machines](Docs/REMOTE_LOGS.fr.md) | Logs d'autres machines : réception, agent, limites |
| [Sécurité](Docs/SECURITY.fr.md) | Blocage des connexions, double authentification, journal d'audit, proxys de confiance, reverse proxy, durcissement |
| [Exporteurs](Docs/EXPORTERS.fr.md) | Prometheus, InfluxDB, MQTT / Home Assistant |
| [Base de données](Docs/DATABASE.fr.md) | Emplacement des données, vacuum, santé, sauvegardes |
| [Favicons](Docs/FAVICONS.fr.md) | Icônes des domaines récupérées par le serveur, API et outil MCP |
| [Variables d'environnement](Docs/VARIABLES_ENVIRONNEMENT.fr.md) | Référence complète par mode d'exécution |
| [Accès aux logs sous Docker](Docs/HOW_LOGS_ACCESS_WORKS.fr.md) · [HOST_ROOT_PATH](Docs/HOST_ROOT_PATH.fr.md) | Le montage `/:/host:ro` expliqué |

</details>

<details>
<summary><strong>Docker, dépannage, parseurs</strong></summary>

- Docker : [tester en local](Docs/TEST_LOCAL_DOCKER.fr.md), [réinitialiser un déploiement](Docs/RESET_DOCKER_PROD.fr.md)
- Dépannage : [production](Docs/TROUBLESHOOTING_PROD.fr.md), [permissions des logs](Docs/FIX_LOG_PERMISSIONS.fr.md), [erreurs 401 / secret JWT](Docs/JWT_SECRET_FIX.fr.md), [montage Docker](Docs/DOCKER_MOUNT_FIX.fr.md), [WebSocket Nginx](Docs/NGINX_WEBSOCKET_CONFIG.fr.md)
- Parseurs : [tous les formats](server/plugins/PARSERS_HELP.fr.md), [NPM](server/plugins/npm/NPM_PARSER_HELP.fr.md), [Nginx](server/plugins/nginx/NGINX_PARSER_HELP.fr.md)

</details>

---

<div align="center">

Licence MIT, voir [LICENSE](LICENSE). Les contributions sont bienvenues.

[Issues](https://github.com/Erreur32/LogviewR/issues) · [Discussions](https://github.com/Erreur32/LogviewR/discussions) · [Wiki](https://github.com/Erreur32/LogviewR/wiki)

</div>
