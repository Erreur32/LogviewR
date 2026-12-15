# LogviewR - Application de visualisation de logs
> [!IMPORTANT]
>  PRÉ-VERSION BÊTA 


<div align="center">
 


<img src="LogviewR_banner.svg" alt="LogviewR" width="512" height="256" />

![LogviewR](https://img.shields.io/badge/LogviewR-0.8.35-111827?style=for-the-badge)
![Status](https://img.shields.io/badge/Status-DEVELOPMENT-374151?style=for-the-badge)
![Docker](https://img.shields.io/badge/Docker-Ready-1f2937?style=for-the-badge&logo=docker&logoColor=38bdf8)
![React](https://img.shields.io/badge/React-19-111827?style=for-the-badge&logo=react&logoColor=38bdf8)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-111827?style=for-the-badge&logo=typescript&logoColor=60a5fa)
![License](https://img.shields.io/badge/License-MIT-111827?style=for-the-badge&color=111827&labelColor=111827&logoColor=white)

[![CodeQL](https://img.shields.io/badge/CodeQL-active-brightgreen?logo=github)](https://github.com/Erreur32/LogviewR/security/code-scanning)
[![Docker Build](https://github.com/Erreur32/LogviewR/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/Erreur32/LogviewR/actions/workflows/docker-publish.yml)

**Application de visualisation de logs en temps réel pour Apache, Nginx, NPM et les logs système, avec fail2ban via BanviewR**

[README in English](README.md) | [Installation](#-installation) | [Plugins](#-plugins) | [Configuration](#%EF%B8%8F-configuration) | [Reverse Proxy](#-reverse-proxy) | [Documentation](#-documentation)

</div>


---

## 📋 Table des matières

- [Installation](#-installation)
- [Plugins](#-plugins)
- [Configuration](#%EF%B8%8F-configuration)
- [Reverse Proxy](#-reverse-proxy)
- [Accès aux logs système](#-accès-aux-logs-système)
- [Documentation](#-documentation)
- [Contribution](#-contribution)
- [Licence](#-licence)

---

## 🎯 À propos

**LogviewR** : visualisation de logs en temps réel pour Apache, Nginx, NPM et les logs système, avec une vue fail2ban en lecture seule via [BanviewR](Docs/BANVIEWR.fr.md).

- 🚀 **Temps réel** via WebSocket
- 🔍 **Un seul gabarit de tableau pour tous les plugins** : même barre d'outils, titres de colonnes toujours visibles, colonnes vides masquées, choix des colonnes ; filtres par niveau, date, code et méthode HTTP, module de l'error.log Apache, action dpkg
- 📊 **Statistiques** et tableaux de bord par plugin
- 📈 **Log Analytics** : trafic des logs web (codes HTTP par domaine, URL les plus demandées avec le domaine et le fichier de log qui les ont servies, 404, sites référents, hôtes virtuels), avec le nom de la machine d'où viennent les logs
- 🌐 **Domaines et favicons** partout où un domaine apparaît (tableau de bord, analytics, listes de fichiers), icônes récupérées par le serveur LogviewR sur chaque site, sites du réseau local compris
- 🗂️ Cadre **Plus gros fichiers de logs** : domaine ou machine de chaque fichier, type de log lisible, copies compressées ou tournées signalées
- ⭐ **Favoris** : une étoile sur un fichier de log, ouverture en un clic depuis le tableau de bord
- 🔐 **Auth JWT**, gestion des rôles
- 🐳 **Docker-ready**

---

## 🔌 Plugins

<details>
<summary><strong>🖥️ Host System</strong> — logs système Linux/Unix</summary>

- Syslog, auth, kernel, daemon, mail, logs personnalisés
- Fichiers par défaut selon la famille de système (Debian/Ubuntu/Mint, RHEL/Fedora, Arch, openSUSE), dont les logs de paquets, de pare-feu et de fail2ban ; les fichiers absents de la machine sont grisés (par exemple `syslog` sur une Debian avec journald seul)
- Nextcloud : `nextcloud.log` (JSON : niveau, app, utilisateur, IP, URL, exception) et scripts de maintenance occ (`date [NIVEAU] message`), dossier `/var/log/nextcloud/` scanné
- Journaux de paquets (dpkg, alternatives, apt, unattended-upgrades), php-fpm, Lynis, Redis, MariaDB/MySQL, ClamAV et cloud-init, avec leurs propres colonnes
- Détection automatique de l'environnement Docker
- Support RFC 3164 / RFC 5424
- Chemin de base configurable (`/var/log` ou `/host/logs` en Docker)

</details>

<details>
<summary><strong>🌐 Apache</strong> — logs Apache HTTP Server</summary>

- Access logs (Combined, Common, VHost) + Error logs
- Domaine de chaque fichier de log lu dans la config Apache (`ServerName`, `ServerAlias` et `CustomLog`/`ErrorLog` de chaque vhost de `/etc/apache2/sites-enabled` ou `/etc/httpd/conf.d`, en lecture seule par le montage `/host`), sinon dans le nom du fichier (`exemple.fr-access.log`, `access.exemple.fr.log`)
- Extraction IP, timestamp, méthode HTTP, code statut, referer, user-agent
- Regex par défaut modifiables, support `.gz`

</details>

<details>
<summary><strong>🚀 Nginx</strong> — logs Nginx</summary>

- Access logs (Combined, Common, Main, Extended) + Error logs
- Domaine de chaque fichier de log tiré de son nom (`exemple.fr.access.log`) ou de ses lignes
- Parsing timestamps avec gestion timezones
- Regex compatibles fail2ban et ELK, support `.gz`

</details>

<details>
<summary><strong>🔄 Nginx Proxy Manager (NPM)</strong> — logs NPM</summary>

- 5 formats supportés avec détection automatique
- Champs : cache, upstream status, gzip ratio, sous-domaines
- Support `.gz`
- Domaine de chaque proxy host lu dans la `database.sqlite` de NPM, ou dans ses `nginx/proxy_host/*.conf` générés quand NPM tourne sur MySQL/MariaDB (rien à changer dans le compose), sinon dans les lignes de log elles-mêmes (logs montés sans le dossier de données de NPM)

</details>

<details>
<summary><strong>🛡️ BanviewR</strong> : fail2ban en lecture seule (recommandé)</summary>

LogviewR peut lire fail2ban depuis une instance [BanviewR](https://github.com/Erreur32/BanviewR) au lieu de parler lui-même à fail2ban. Une seule adresse BanviewR couvre tous les hôtes qu'il surveille.

**Onglets** : Vue d'ensemble · Bans actifs · Historique · Menaces · Pare-feu · Blocklists · fail2ban.log. Chaque adresse ouvre une fiche IP avec ses bans et ses blocklists, et une recherche de la même adresse dans vos journaux web (domaines visés, requêtes).

**Lecture seule par construction :** LogviewR n'envoie que des requêtes `GET`, prises dans une liste fermée de routes de lecture de BanviewR. Bannir, débannir, modifier une jail et la configuration fail2ban restent dans BanviewR (la configuration n'est pas affichée dans LogviewR : elle peut contenir des clés d'API). Les badges « IP bannie » du visualiseur viennent aussi de BanviewR une fois l'intégration configurée.

**Mise en place** (guide pas à pas : [Docs/BANVIEWR.fr.md](Docs/BANVIEWR.fr.md)) : dans BanviewR, *Administration → Jetons API*, créez un jeton de portée `read` sans restriction d'hôte. Dans LogviewR, *Réglages → Plugins*, cliquez la carte **BanviewR** : indiquez l'adresse de BanviewR, collez le jeton, enregistrez, *Tester la connexion*, puis *Migrer maintenant* (active le plugin BanviewR, désactive le plugin Fail2ban). Les administrateurs qui ont encore le plugin Fail2ban actif se voient proposer cette migration à l'ouverture de LogviewR, et par le bouton **Migrer** de la carte Fail2ban. Le jeton reste sur le serveur LogviewR, le navigateur ne le voit jamais. `BANVIEWR_URL` et `BANVIEWR_TOKEN` peuvent aussi les fixer par l'environnement.

Le plugin Fail2ban intégré ci-dessous est obsolète : il fonctionne encore dans cette version et sera retiré au profit du plugin BanviewR dans une prochaine version.

</details>

<details>
<summary><strong>🛡️ Fail2ban</strong> — surveillance des jails et IPs bannies</summary>

**Onglets** : Jails · Filtres · Actions · Tracker IPs · Carte · Ban Manager · Stats · IPTables · IPSet · NFTables · Config · Audit

**Prérequis :** fail2ban installé et actif sur l'hôte. Configuration hôte requise — voir [Installation Étape 2](#-installation).

Pour vérifier : **Administration → Plugins → Fail2ban → Diagnostic**.

---

**Onglets Pare-feu en Docker (IPTables · IPSet · NFTables)**

Ces onglets nécessitent deux conditions **cumulatives** — ni l'une ni l'autre seule ne suffit :

| Condition | Rôle |
|-----------|------|
| `network_mode: host` | Partage l'espace réseau de l'hôte — le conteneur voit les règles iptables/ipset/nft de l'hôte |
| `cap_add: NET_ADMIN` | Capacité Linux requise par le noyau pour la lecture/écriture netfilter |

> ⚠️ **Trois incompatibilités à connaître :**
> - `network_mode: host` est **incompatible avec `ports:`** — supprimer `ports:` et utiliser `PORT=7500` dans `environment:` à la place
> - `security_opt: no-new-privileges:true` est **incompatible avec les onglets pare-feu** — `sudo` ne peut pas élever les privilèges avec cet indicateur, ce qui casse les commandes iptables/ipset/nft
> - Pour changer le port d'écoute : définir `PORT=8080` dans `.env` et pointer le reverse proxy vers `127.0.0.1:8080`

Utilisez [`docker-compose.fail2ban.yml`](docker-compose.fail2ban.yml) — il inclut `network_mode: host`, `NET_ADMIN`, et le socket/groupe fail2ban déjà configurés. Voir [Installation Étape 2](#-installation).

Sans ces options, les onglets IPTables/IPSet/NFTables afficheront une erreur `Permission denied` ou `no new privileges`.

</details>

---



## 🚀 Installation

> **Fail2ban est optionnel.** LogviewR fonctionne directement pour visualiser les logs Apache, Nginx, NPM et système — aucune configuration supplémentaire nécessaire. Le plugin Fail2ban est un plus puissant qui permet de gérer entièrement fail2ban (jails, bans, listes IPSet, règles pare-feu) depuis le dashboard, mais il n'est pas requis.

**Étape 1 — Créer le répertoire de l'application**

```bash
mkdir -p /home/docker/logviewr && cd /home/docker/logviewr
```

**Étape 2 — Créer `.env` et choisir le docker-compose**

```bash
echo "JWT_SECRET=$(openssl rand -base64 32)" > .env
```

```bash
wget -O docker-compose.yml https://raw.githubusercontent.com/Erreur32/LogviewR/main/docker-compose.yml
```

Le conteneur utilise `network_mode: host` et écoute sur le port `7500` (`PORT` dans `.env` pour le changer). Il n'y a pas de mapping `ports:`.

**Seulement si vous utilisez encore l'ancien plugin Fail2ban** (remplacé par [BanviewR](Docs/BANVIEWR.fr.md), retiré en v0.18.0), lancez une fois le script de configuration :

```bash
curl -fsSL https://raw.githubusercontent.com/Erreur32/LogviewR/main/scripts/setup-fail2ban-access.sh | sudo bash
```

> Le script crée automatiquement le groupe `fail2ban`, règle les permissions du socket/SQLite, et installe un drop-in systemd pour la persistance aux redémarrages. Le conteneur détecte et rejoint lui-même le groupe propriétaire du socket au démarrage, aucune variable de groupe n'est donc requise dans `.env`.
> À lancer une seule fois sur l'hôte Docker — survit aux redémarrages automatiquement.

**Étape 3 — Démarrer**

```bash
docker compose up -d
```

Dashboard disponible à `http://votre-ip:7500`


## ⚙️ Configuration

### Variables d'environnement

| Variable | Description | Défaut | Requis |
|----------|-------------|--------|--------|
| `JWT_SECRET` | Secret pour signer les tokens JWT | — | ✅ Oui |
| `DASHBOARD_PORT` | Port hôte, seulement avec un mappage `ports:` (mode bridge, `docker-compose.local.yml`) | - | Non |
| `PORT` | Port d'écoute direct (mode `network_mode: host`) | `3000` | Non |
| `HOST_IP` | IP de la machine hôte | Auto-détection | Non |
| `CONFIG_FILE_PATH` | Chemin du fichier de configuration externe | `/app/config/logviewr.conf` | Non |
| `ADM_GID` | GID du groupe `adm` sur l'hôte (logs système) | `4` | Non |
| `LOGVIEWR_UID` / `LOGVIEWR_GID` | uid / gid sous lesquels LogviewR tourne dans le conteneur (voir [Utilisateur du conteneur](#utilisateur-du-conteneur-logviewr_uid)). `1000` garde le comportement d'avant la v0.18.3 | `65532` | Non |
| `HOST_ROOT_PATH` | Chemin racine hôte monté dans le conteneur | `/host` | Non |
| `BANVIEWR_URL` | Adresse de BanviewR pour la vue fail2ban en lecture seule (prime sur le réglage de l'interface) | - | Non |
| `BANVIEWR_TOKEN` | Jeton API BanviewR, portée `read` (prime sur le réglage de l'interface) | - | Non |
| `TZ` | Fuseau horaire du conteneur : doit être celui de l'hôte, sinon les horodatages des logs (écrits par Apache/Nginx en heure locale, sans fuseau) sont mal lus. À changer si l'hôte n'est pas en Europe/Paris. | `Europe/Paris` | Non |

### Fichiers docker-compose

| Fichier | Usage | Description |
|---------|------|-------------|
| [`docker-compose.yml`](docker-compose.yml) | **Recommandé** | Visualisation des logs + anciens onglets Fail2ban/pare-feu, commentaires pour BanviewR et MCP. `network_mode: host` + `NET_ADMIN`, port `7500`. |
| [`docker-compose.fail2ban.yml`](docker-compose.fail2ban.yml) | Ancien | Mêmes services que `docker-compose.yml`, sans les commentaires BanviewR et MCP. |
| [`docker-compose.local.yml`](docker-compose.local.yml) | Développement | Construit l'image en local, port `5175`, mode bridge (`ports:`) décrit en commentaire. |

Voir [Installation Étape 2](#-installation) pour les commandes de téléchargement.

> **Montages rw optionnels Fail2ban** (mode fail2ban uniquement) : le filesystem hôte est monté en `:ro` pour la sécurité.
> Deux fonctionnalités nécessitent un montage rw dédié (à décommenter dans `docker-compose.fail2ban.yml`) :
>
> | Fonctionnalité | Décommenter `source:` |
> |----------------|----------------------|
> | VACUUM SQLite (onglet Config Fail2ban) | `/var/lib/fail2ban` |
> | Édition des fichiers de config depuis l'UI (`jail.local` / `fail2ban.local`) | `/etc/fail2ban` |
>
> Les montages courts ne peuvent pas overrider un parent `:ro` — la syntaxe longue avec `propagation: shared` est obligatoire.

**Changer le port** : `PORT=8080` dans `.env`, puis pointer le reverse proxy vers ce port.

---

## 🔀 Reverse Proxy

Les fichiers compose utilisent `network_mode: host` : il n'y a pas de mapping de port Docker, le conteneur écoute directement sur l'hôte. Le reverse proxy se connecte via `127.0.0.1:7500` (ou votre `PORT`).

### Nginx Proxy Manager

```
Forward Hostname : 127.0.0.1
Forward Port     : 7500        ← doit correspondre à PORT=
```

### Nginx (manuel)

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
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Caddy

```
logviewr.example.com {
    reverse_proxy 127.0.0.1:7500
}
```

### Traefik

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

---

## 📂 Accès aux logs système

### Comment le conteneur lit les logs de la machine

LogviewR n'a jamais besoin d'être root sur la machine pour lire les logs. Trois choses décident de ce qu'il peut ouvrir :

1. **Montage en lecture seule.** `docker-compose.yml` monte toute la machine sous `/host` avec `- /:/host:ro` : le `/var/log` de la machine devient `/host/var/log` dans le conteneur (`/host/logs` en est un raccourci). LogviewR ne peut rien écrire ni effacer sur la machine.
2. **Utilisateur sans privilège.** L'entrypoint démarre en root uniquement pour préparer les groupes, puis lance l'application en `node` (uid 65532 depuis la v0.18.3, voir [Utilisateur du conteneur](#utilisateur-du-conteneur-logviewr_uid)) avec `su-exec`. LogviewR lit exactement ce qu'un utilisateur normal, membre des mêmes groupes, pourrait lire sur la machine.
3. **Groupes.** `node` rejoint le groupe `adm` (`group_add: "${ADM_GID:-4}"`). Sur Debian et Ubuntu, la plupart des logs sont en `root:adm 640` (syslog, auth.log, kern.log, fail2ban.log...), donc lisibles. Au démarrage, l'entrypoint rejoint aussi le groupe propriétaire de `apache2/`, `httpd/`, `nginx/` et de la socket fail2ban. Tout autre fichier (`mysql:mysql 660`, `clamav:clamav 640`, `root 600`) reste fermé.

En plus, l'application n'ouvre que les fichiers sous `/var/log`, sous le chemin de base du plugin, ou sous un chemin ajouté dans les réglages du plugin (`server/services/logPathGuard.ts`). Un lien symbolique qui sort de ces dossiers est refusé.

### Donner accès à un log (recommandé : le groupe `adm`)

Mettre le fichier dans le groupe `adm` sur la machine, **et** corriger la règle qui le recrée à la rotation, sinon l'accès est perdu à la prochaine rotation. `node` ne gagne aucun droit en plus : c'est la convention Debian pour les logs.

```bash
# 1. Tout de suite : groupe adm, lecture pour le groupe (pas d'écriture)
sudo chgrp adm /var/log/<service>/<fichier>.log && sudo chmod 640 /var/log/<service>/<fichier>.log
# 2. Si le fichier est dans un dossier où le groupe ne peut pas entrer
sudo chmod o+x /var/log/<service>      # ou : sudo chgrp adm /var/log/<service> && sudo chmod g+rx /var/log/<service>
# 3. Rotation : dans /etc/logrotate.d/<service>, la ligne "create" doit donner le groupe adm
#    create 640 <propriétaire> adm
sudo logrotate -d /etc/logrotate.d/<service>   # essai à blanc : vérifie que la règle est lue sans erreur
```

Cas courants :

| Log | Propriétaire habituel | Correctif durable |
|---|---|---|
| `/var/log/mysql/error.log` (MariaDB/MySQL) | `mysql:mysql 660` | `chgrp adm` + `chmod 640`, puis `create 640 mysql adm` dans `/etc/logrotate.d/mariadb` (ou `mysql-server`) |
| `/var/log/clamav/freshclam.log` | `clamav:clamav 640` | freshclam remet son propre groupe sur le fichier à chaque démarrage, donc `chgrp` ne tient pas. Utiliser une ACL : `setfacl -m g:adm:rx /var/log/clamav`, `setfacl -d -m g:adm:r /var/log/clamav` (fichiers créés ensuite), `setfacl -m g:adm:r /var/log/clamav/freshclam.log*`. En option : `LogRotate false` dans `/etc/clamav/freshclam.conf` pour que logrotate (`create 640 clamav adm`) fasse la rotation |
| `/var/log/php8.x-fpm.log` | `root:adm 600` ou `root:root 600` | `chgrp adm` + `chmod 640` (la rotation Debian utilise déjà `create 0640 root adm`) |
| `/var/log/rkhunter.log` | `root:root 600` | `chgrp adm` + `chmod 640`, `create 640 root adm` dans `/etc/logrotate.d/rkhunter` |
| `/var/log/letsencrypt/` | dossier `root 700`, fichiers `600` | certbot les recrée en 600 à chaque passage : pas de correctif durable sans contourner certbot, et ces logs parlent de votre compte ACME. Les laisser fermés. |

Un log rangé hors de `/var/log` (par exemple `data/nextcloud.log` de Nextcloud) : soit faire écrire l'application sous `/var/log` (Nextcloud : `'logfile' => '/var/log/nextcloud/nextcloud.log'` dans `config.php`), soit ajouter son vrai chemin dans *Réglages → Plugins → Host System* : il apparaît alors dans le menu « Fichiers de logs », et un log connu (comme `nextcloud.log`) est lu avec son propre parser. Un lien symbolique dans `/var/log` ne suffit pas, il est refusé exprès.

### Vérifier depuis le conteneur

```bash
docker exec -u node logviewr head -n 1 /host/var/log/<service>/<fichier>.log   # une ligne affichée = lisible
```

Au démarrage, les logs du conteneur indiquent aussi les dossiers de logs lisibles ou non (`docker logs logviewr | grep "log dir"`).

LogviewR le dit aussi lui-même (depuis la v0.18.4) :
- **Dans les réglages des plugins** (Host System, Apache, Nginx, NPM) : sous le champ du dossier des logs et à côté de chaque fichier configuré, un ⚠ donne la cause dès que le chemin est saisi : introuvable, un dossier du chemin n'est pas traversable, fichier non lisible, pas un fichier, hors des dossiers autorisés.
- **Dans le menu « Fichiers de logs »** : un fichier qu'on ne peut pas ouvrir n'est plus retiré. Il reste listé, grisé avec un 🔒 (affiché avec « Voir »), et le survol du cadenas donne la cause. L'avertissement disparaît tout seul une fois les droits corrigés.

### Autres solutions (déconseillées)

- **Ajouter le groupe du service au conteneur** (`group_add: - "117"` pour `mysql`) : aucun changement sur la machine, mais `node` reçoit tous les droits de ce groupe (par exemple la socket MariaDB ; l'authentification reste nécessaire). Seulement au cas par cas.
- **Faire rejoindre automatiquement chaque groupe propriétaire par l'entrypoint** : même élargissement de droits, imposé à toutes les installations sans que l'administrateur le choisisse. Volontairement pas fait.

### GID adm personnalisé

Si votre système utilise un GID différent pour le groupe `adm` :

```bash
getent group adm | cut -d: -f3   # vérifier le GID sur l'hôte
echo "ADM_GID=votre_gid" >> .env
```

### Utilisateur du conteneur (`LOGVIEWR_UID`)

Depuis la v0.18.3, l'application tourne par défaut avec l'uid/gid **65532**. L'utilisateur `node` de l'image avait l'uid 1000, qui sur la plupart des machines est le premier compte humain : LogviewR pouvait alors lire les fichiers privés de ce compte (toujours en lecture seule). 65532 est un uid qu'aucun compte de la machine ne reçoit normalement : `useradd` s'arrête à 60000, les utilisateurs dynamiques de systemd utilisent 61184-65519, `nobody` est 65534.

```yaml
    environment:
      # LOGVIEWR_UID: 1000   # décommenter pour garder le comportement d'avant la v0.18.3
      # LOGVIEWR_GID: 1000
```

- Au démarrage, le conteneur affiche `LogviewR runs as node uid=... gid=...`, et un avertissement si un compte de la machine (dans son `/etc/passwd`) a le même uid. Les comptes qui n'existent que dans un annuaire (LDAP, Active Directory) ne sont pas visibles : choisir un autre uid si les vôtres sont dans cette plage.
- `0` (root) est refusé. L'accès aux logs ne change pas : il passe par le groupe `adm`, pas par l'uid.
- **Mise à jour depuis la v0.18.2 ou avant :** rien à faire. Au premier démarrage, `data/` et `config/` sont donnés au nouvel uid ; sur la machine, `ls -l` affiche alors `65532` comme propriétaire. Un script de la machine qui lit `data/` sous l'utilisateur d'uid 1000 perd l'accès (root n'est pas concerné) : mettre `LOGVIEWR_UID: 1000` ou le lire en root. Revenir à la v0.18.2 redonne les fichiers à l'uid 1000 à son premier démarrage.

---

## 📚 Documentation

### Guides

- **[Fail2ban avec BanviewR](Docs/BANVIEWR.fr.md)** : passer à BanviewR en 4 étapes (installation, jeton, réglages, où retrouver chaque ancien onglet)
- **[Serveur MCP](Docs/MCP_SERVER.fr.md)** : piloter fail2ban et interroger les logs depuis un agent IA (Claude Code, Claude Desktop, etc.)
  - ⚠️ Dans le mode de validation par défaut, les bans demandés par un agent passent sans validation humaine. Si vous accédez à votre serveur depuis l'extérieur, ajoutez votre IP publique à la liste de confiance (Paramètres > Analyse) ou passez le mode de validation MCP sur « toutes les écritures », sinon un agent manipulé pourrait bannir votre propre IP. Voir [Prompt injection and write actions](Docs/MCP_SERVER.md#prompt-injection-and-write-actions).
- **[Index de l'API REST](Docs/API.fr.md)** : chaque groupe de routes avec son authentification et sa limite de requêtes, enveloppe des réponses, chemins WebSocket
- **[Visionneuse de logs](Docs/LOG_VIEWER.fr.md)** : sources, filtres, suivi en direct, recherche dans tous les logs, regex personnalisées et générateur, résumé des erreurs
- **[Sécurité](Docs/SECURITY.fr.md)** : blocage des connexions, journal d'audit, IP de confiance, reverse proxy, liste de durcissement
- **[Notifications](Docs/NOTIFICATIONS.fr.md)** : webhooks (Discord, générique) et Telegram
- **[Exports de métriques](Docs/EXPORTERS.fr.md)** : Prometheus (jeton de collecte), InfluxDB, MQTT / Home Assistant
- **[Base de données](Docs/DATABASE.fr.md)** : emplacement des données, vacuum, santé, sauvegardes
- **[Favicons des domaines](Docs/FAVICONS.fr.md)** : icônes récupérées par le serveur sur chaque site (domaines locaux compris, aucun service tiers), API et outil MCP
- **[Log Analytics](Docs/LOG_ANALYTICS.fr.md)** : architecture et flux de données du tableau de bord analytique
- **[Variables d'environnement](Docs/VARIABLES_ENVIRONNEMENT.fr.md)** : référence complète, par mode d'exécution
- **[Fonctionnement de l'accès aux logs Docker](Docs/HOW_LOGS_ACCESS_WORKS.fr.md)** : explication du montage `/:/host:ro`
- **[HOST_ROOT_PATH](Docs/HOST_ROOT_PATH.fr.md)** : accéder aux fichiers de l'hôte depuis le conteneur

### Docker

- **[Tester Docker en local](Docs/TEST_LOCAL_DOCKER.fr.md)** : simuler la production avant de déployer
- **[Réinitialiser une production](Docs/RESET_DOCKER_PROD.fr.md)** : procédure de remise à zéro

### Dépannage

- **[Dépannage production](Docs/TROUBLESHOOTING_PROD.fr.md)** : WebSocket et erreurs courantes
- **[Correction des permissions de logs](Docs/FIX_LOG_PERMISSIONS.fr.md)** : fichiers `root:adm` 640 illisibles
- **[Correction des erreurs 401](Docs/JWT_SECRET_FIX.fr.md)** : mauvaise configuration du secret JWT
- **[Correction d'un problème de montage Docker](Docs/DOCKER_MOUNT_FIX.fr.md)** : décalage de chemin de volume
- **[Configuration Nginx WebSocket](Docs/NGINX_WEBSOCKET_CONFIG.fr.md)** : correction de l'erreur "Invalid frame header"

### Parsers et éléments internes

- **[Guides des parsers](server/plugins/PARSERS_HELP.fr.md)** : formats supportés et regex
- **[NPM Parser Help](server/plugins/npm/NPM_PARSER_HELP.fr.md)** : formats NPM
- **[Nginx Parser Help](server/plugins/nginx/NGINX_PARSER_HELP.fr.md)** : formats Nginx

---

## 🤝 Contribution

Les contributions sont les bienvenues !

---

## 📄 Licence

Ce projet est sous licence MIT. Voir [LICENSE](LICENSE).

---

<div align="center">

**Fait avec ❤️ pour les administrateurs système et développeurs**

[Issues](https://github.com/Erreur32/LogviewR/issues) | [Discussions](https://github.com/Erreur32/LogviewR/discussions) | [Wiki](https://github.com/Erreur32/LogviewR/wiki)

</div>
