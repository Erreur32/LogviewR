# Exporteurs de métriques (Prometheus, InfluxDB, MQTT / Home Assistant)

🇬🇧 [English version](EXPORTERS.md)

LogviewR peut fournir ses propres métriques à votre supervision de trois façons :

- **Prometheus** : un endpoint texte que Prometheus vient lire (pull).
- **InfluxDB** : les mêmes données au format line protocol d'InfluxDB, sur un endpoint que vous lisez (pull).
- **MQTT / Home Assistant** : LogviewR se connecte à un broker MQTT et publie quelques valeurs à intervalle régulier (push), avec l'auto-discovery Home Assistant en option.

Les trois se règlent dans **Paramètres > Métriques** (admin seulement). L'onglet contient trois sous-onglets : **MQTT / HA** (ouvert en premier), **Prometheus** et **InfluxDB**.

> **Les éléments fail2ban sont obsolètes.** Le plugin Fail2ban est remplacé par l'intégration BanviewR en lecture seule ([BANVIEWR.fr.md](BANVIEWR.fr.md)). Tout ce qui est marqué **[fail2ban]** ci-dessous est alimenté par l'historique des bans du plugin. Une fois la migration faite (plugin désactivé), ces éléments ne reçoivent plus de nouveaux bans, et **la v0.18.0 les supprime**. Les autres métriques sont propres à LogviewR et restent.

## Sommaire

- [Prometheus](#prometheus)
- [InfluxDB](#influxdb)
- [MQTT / Home Assistant](#mqtt--home-assistant)
- [Dépannage](#dépannage)
- [API](#api)

## Prometheus

### L'activer

1. Ouvrez **Paramètres > Métriques > Prometheus**.
2. Activez **Activer l'export Prometheus**, vérifiez **Port du serveur**, puis cliquez sur **Sauvegarder la configuration**. À cet enregistrement, le serveur génère le **Jeton de collecte** (`lvr_metrics_...`), affiché dans la même page.
3. Cliquez sur **Tester** (interroge l'endpoint avec le jeton de collecte et affiche le nombre de valeurs) ou **Audit** (auto-test côté serveur, affiche le nombre de métriques trouvées).
4. Ajoutez le job affiché sous **Configuration Prometheus :** dans votre `prometheus.yml`. Il contient déjà le jeton.

L'endpoint est toujours `GET /api/metrics/prometheus`. Type de contenu : `text/plain; version=0.0.4`. Limite de débit : 60 requêtes par minute et par IP.

> **Changement incompatible en v0.17.8.** L'endpoint était public. Il répond désormais `404 Prometheus export is disabled` tant que **Activer l'export Prometheus** est désactivé, et exige sinon `Authorization: Bearer <scrape token>` (ou un JWT de session LogviewR normal). Un scraper existant reçoit `401` tant que vous n'ajoutez pas le bloc `authorization` ci-dessous à son job.

### Jeton de collecte

- Généré par le serveur quand la configuration est enregistrée avec Prometheus activé et sans jeton. Il commence par `lvr_metrics_`.
- Affiché dans **Paramètres > Métriques > Prometheus**, champ **Jeton de collecte**, avec **Copier** et **Régénérer**.
- **Régénérer** vide le champ ; le **Sauvegarder la configuration** suivant émet un nouveau jeton et l'ancien cesse aussitôt de fonctionner. Mettez ensuite `prometheus.yml` à jour.
- Une valeur Bearer qui commence par `lvr_metrics_` sans correspondre donne `401 Invalid scrape token`. Toute autre valeur Bearer est vérifiée comme un JWT de session LogviewR.
- Le jeton est stocké dans la base LogviewR (`app_config`, clé `metrics_config`) et renvoyé par `GET /api/metrics/config` (admin uniquement). Il n'est pas écrit dans le journal des actions (le mot de passe InfluxDB non plus).

> Le **Port du serveur** et le **Chemin de l'endpoint** sont seulement enregistrés et servent à construire l'URL affichée dans la page ; la valeur du **Chemin de l'endpoint** n'est pas utilisée par le serveur. Si LogviewR est joignable depuis l'extérieur de votre réseau local, vous pouvez en plus limiter `/api/metrics/` à l'hôte Prometheus dans votre reverse proxy.

### Réglages

| Réglage | Défaut | Effet |
|---|---|---|
| **Activer l'export Prometheus** | désactivé | Active l'endpoint (désactivé : `404`). L'enregistrer activé génère le jeton de collecte. |
| **Port du serveur** | 7500 (Docker), 3005 (dev) | Port utilisé pour construire l'**URL de l'endpoint** et l'exemple de scrape. Indiquez le port que vous publiez. |
| **Chemin de l'endpoint** | `/metrics` | Enregistré seulement ; le vrai chemin est `/api/metrics/prometheus`. |
| **URL de l'endpoint** | calculée | `https://<domaine public>/api/metrics/prometheus` si une URL publique est définie dans **Paramètres > Général**, sinon `http://<hôte>:<port>/api/metrics/prometheus`. |

### Exemple de configuration de scrape

```yaml
scrape_configs:
  - job_name: 'logviewr'
    scrape_interval: 30s
    metrics_path: '/api/metrics/prometheus'
    static_configs:
      - targets: ['logviewr.lan:7500']
    authorization:
      type: Bearer
      credentials: '<scrape token>'
```

Remplacez `<scrape token>` par la valeur du champ **Jeton de collecte** (l'exemple affiché dans la page la renseigne déjà). Pour la garder hors de `prometheus.yml`, utilisez `credentials_file: /etc/prometheus/logviewr_token` au lieu de `credentials`.

Derrière un reverse proxy HTTPS, ajoutez `scheme: https` et prenez le domaine comme cible (`['logviewr.example.com']`).

### Métriques

Tous les noms commencent par `logviewr_`. Ce sont des gauges sauf mention contraire.

**Système hôte** (mêmes données que `/api/system/server` et `/api/system/network`, collectées dans le processus)

| Métrique | Labels | Signification |
|---|---|---|
| `logviewr_cpu_usage` | | Utilisation CPU, % |
| `logviewr_memory_total`, `_used`, `_free` | | Mémoire, octets |
| `logviewr_memory_usage` | | Utilisation mémoire, % |
| `logviewr_disk_total`, `_used`, `_free` | `mountpoint`, `device` | Espace disque, octets (les lignes à 0 sont omises) |
| `logviewr_disk_usage` | `mountpoint`, `device` | Utilisation disque, % |
| `logviewr_network_download`, `_upload` | | Débit réseau, octets/s |

**Authentification, API, sécurité** (en mémoire, remis à zéro au redémarrage)

| Métrique | Labels | Signification |
|---|---|---|
| `logviewr_auth_login_success_total` | | Connexions réussies (counter) |
| `logviewr_auth_login_failed_total` | | Connexions échouées (counter) |
| `logviewr_auth_login_blocked_total` | | Connexions refusées par la protection anti brute force (counter) |
| `logviewr_auth_ip_blocked_total` | | Blocages d'IP (counter) |
| `logviewr_auth_sessions_active` | | Sessions actives |
| `logviewr_api_requests_total` | | Requêtes API (counter) |
| `logviewr_api_errors_total` | | Réponses API avec un statut >= 400 (counter) |
| `logviewr_api_requests_by_status_total` | `status` (200, 400, 401, 403, 404, 500) | Requêtes par statut (counter) |
| `logviewr_api_request_duration_avg_ms`, `_min_ms`, `_max_ms` | | Durée des requêtes API, ms |
| `logviewr_security_events_total` | `level` | Événements de sécurité par niveau (counter) |
| `logviewr_security_settings_changed_total` | | Changements des réglages de sécurité (counter) |
| `logviewr_security_blocked_ips_count` | | IP bloquées en ce moment par la protection de connexion de LogviewR |

**Éléments hérités** (code ancien, normalement absents ou à 0 dans LogviewR)

| Métrique | Signification |
|---|---|
| `logviewr_plugin_*` (`network_download`, `network_upload`, `uptime`, `temperature`, `memory_total`, `memory_used`, `cpu_usage`, `devices_total`, `devices_active`, `clients_active`, `ips_detected`), label `plugin` | Envoyées seulement si un plugin remonte des stats réseau, système ou appareils ; les plugins de logs ne le font pas. |
| `logviewr_scan_*` (`duration_seconds`, `last_timestamp`, `ips_scanned`, `ips_found`, `runs_total`, `latency_*_ms`) | Stats de scan réseau ; rien dans LogviewR ne lance de scan, elles ne sont donc pas envoyées. |
| `logviewr_scan_db_entries_scans`, `_history`, `_size_bytes`, `_oldest_entry` | Taille des tables de scan réseau (normalement 0). |
| `logviewr_scan_scheduler_enabled`, `_runs_total`, `_last_run`, `_next_run` | État du planificateur de scan (normalement 0). |

**[fail2ban]** (supprimées en v0.18.0)

| Métrique | Labels | Signification |
|---|---|---|
| `logviewr_fail2ban_available` | | 1 si la table d'historique des bans existe, sinon 0 |
| `logviewr_fail2ban_bans_today_total` | | Bans depuis minuit (heure du serveur) |
| `logviewr_fail2ban_unique_ips_today` | | IP distinctes bannies aujourd'hui |
| `logviewr_fail2ban_active_bans_total` | | Bans encore actifs (permanents ou non expirés) |
| `logviewr_fail2ban_total_bans_ever` | | Tous les bans de l'historique (counter) |
| `logviewr_fail2ban_jail_bans_today` | `jail` | Bans du jour par jail |

Après la migration vers BanviewR, ces valeurs ne sont plus alimentées : les compteurs « du jour » tombent à 0 à minuit et le nombre de bans actifs ne reflète plus que d'anciens bans. Retirez-les de vos tableaux de bord et alertes ; utilisez les notifications de BanviewR pour les bans.

## InfluxDB

### Fonctionnement

LogviewR **ne pousse pas** vers InfluxDB. Il sert les métriques en line protocol sur `GET /api/metrics/influxdb` (session admin requise), et c'est à vous de les récupérer, par exemple avec une entrée Telegraf `inputs.http` ou un script qui envoie le résultat sur l'endpoint `/write` de votre InfluxDB.

> Les champs **URL du serveur InfluxDB**, **Base de données**, **Nom d'utilisateur**, **Mot de passe** et **Rétention** sont enregistrés mais pas utilisés par le serveur aujourd'hui. L'interrupteur **Activer l'export InfluxDB** ne bloque pas non plus l'endpoint.

Pour vérifier : **Paramètres > Métriques > InfluxDB**, activez **Activer l'export InfluxDB**, cliquez sur **Sauvegarder la configuration**, puis **Tester l'export**.

### Réglages

| Réglage | Défaut | Effet |
|---|---|---|
| **Activer l'export InfluxDB** | désactivé | Affiche les champs. Enregistré seulement. |
| **URL du serveur InfluxDB** | `http://localhost:8086` | Enregistré seulement. |
| **Base de données** | `logviewr` | Enregistré seulement. |
| **Nom d'utilisateur** | vide | Enregistré seulement. |
| **Mot de passe** | vide | Enregistré seulement (conservé dans la base LogviewR). |
| **Rétention** | `30d` | Enregistré seulement. |

### Format

Une seule mesure, `logviewr`, avec un tag `type` ; horodatage en nanosecondes. Exemple de sortie :

```text
logviewr,type=cpu usage=12.5 1765360000000000000
logviewr,type=memory total=16777216000i,used=8388608000i,free=8388608000i 1765360000000000000
logviewr,type=disk,mountpoint=/,device=/dev/sda1 total=500000000000i,used=200000000000i,free=300000000000i 1765360000000000000
logviewr,type=network download=125000i,upload=40000i 1765360000000000000
logviewr,type=auth login_success_total=12i,login_failed_total=1i,login_blocked_total=0i,ip_blocked_total=0i,sessions_active=1i 1765360000000000000
```

| Tag `type` | Champs | Notes |
|---|---|---|
| `cpu` | `usage` | % |
| `memory` | `total`, `used`, `free` (octets) ; `usage` (%) sur une seconde ligne | |
| `disk` (tags `mountpoint`, `device`) | `total`, `used`, `free` ; `usage` | |
| `network` | `download`, `upload` | octets/s |
| `auth` | `login_success_total`, `login_failed_total`, `login_blocked_total`, `ip_blocked_total`, `sessions_active` | |
| `api` | `requests_total`, `errors_total`, `request_duration_avg_ms`, `_min_ms`, `_max_ms` | |
| `api_requests_by_status` (tag `status`) | `count` | |
| `security_events` (tag `level`) | `count` | |
| `security` | `settings_changed_total`, `blocked_ips_count` | |
| `plugin_network`, `plugin_system`, `plugin_devices` (tag `plugin`) | | Hérités, normalement absents |
| `scan_metrics`, `scan_latency`, `scan_database`, `scan_scheduler` | | Hérités, normalement absents ou à 0 |
| `fail2ban` | `available`, `bans_today`, `unique_ips_today`, `active_bans`, `total_bans` | **[fail2ban]**, supprimé en v0.18.0 |
| `fail2ban_jail` (tag `jail`) | `bans_today` | **[fail2ban]**, supprimé en v0.18.0 |

### Exemple : récupérer avec curl

La route demande un jeton de session admin (voir [API.fr.md](API.fr.md) pour la connexion) :

```bash
TOKEN=$(curl -s -X POST http://logviewr.lan:7500/api/users/login \
  -H 'Content-Type: application/json' \
  -d "$(jq -n --arg u admin --arg p "$LOGVIEWR_PASSWORD" '{username: $u, password: $p}')" \
  | jq -r '.result.token')
curl -s -H "Authorization: Bearer $TOKEN" http://logviewr.lan:7500/api/metrics/influxdb
```

## MQTT / Home Assistant

### L'activer

1. Ouvrez **Paramètres > Métriques > MQTT / HA**.
2. Activez **Activer la publication MQTT**.
3. Remplissez **URL du broker** (`mqtt://`, `mqtts://` ou `ws://` ; un simple `hôte:port` reçoit `mqtt://`), et **Utilisateur (optionnel)** / **Mot de passe (optionnel)** si votre broker les demande.
4. Cliquez sur **Tester la connexion** (délai de 10 s), puis **Enregistrer**. L'enregistrement redémarre le client MQTT ; le badge passe à **Connecté**.
5. **Publier maintenant** envoie les valeurs tout de suite (seulement si connecté).

À la connexion, LogviewR publie les messages de discovery (si activée), puis les valeurs, puis recommence à chaque **Intervalle de publication**. Il se reconnecte toutes les 10 s si le broker tombe. Tous les messages sont retenus (retain), QoS 0.

### Réglages

| Réglage | Défaut | Effet |
|---|---|---|
| **Activer la publication MQTT** | désactivé | Démarre ou arrête le client MQTT. |
| **URL du broker** | `mqtt://localhost:1883` | Adresse du broker. |
| **Utilisateur (optionnel)** / **Mot de passe (optionnel)** | vide | Identifiants du broker, conservés dans la base LogviewR. |
| **Préfixe de topic** | `logviewr` | Racine de tous les topics d'état. |
| **Intervalle de publication** | 5 minutes | 1, 5, 10 ou 30 minutes. |
| **Auto-discovery Home Assistant** | activé | Publie les configs de discovery sous `homeassistant/` (préfixe fixe, non réglable). |
| **Données à publier** | voir plus bas | Valeurs envoyées. |

### Topics

Avec le préfixe par défaut `logviewr` :

| Topic | Contenu |
|---|---|
| `logviewr/status` | `online` / `offline` (disponibilité, retenu) |
| `logviewr/sensor/<id>/state` | Valeur du capteur (nombre en texte) |
| `logviewr/jails` | JSON `{"<jail>": <nombre>}` |
| `homeassistant/sensor/logviewr_<id>/config` | Config de discovery (appareil `LogviewR`, `unique_id` `logviewr_<id>`) |

### Capteurs

| Option dans **Données à publier** | Défaut | Id du capteur | Nom dans HA | Unité |
|---|---|---|---|---|
| **Bans aujourd'hui** **[fail2ban]** | activé | `bans_today` | Bans aujourd'hui | |
| **IPs uniques bannies** **[fail2ban]** | activé | `unique_ips` | IPs uniques bannies | |
| **Bans actifs** **[fail2ban]** | activé | `active_bans` | Bans actifs | |
| **Détail par jail** **[fail2ban]** | désactivé | aucun (JSON sur `<préfixe>/jails`, sans discovery) | | |
| **Taille base de données** | activé | `db_size_mb` | Base de données (MB) | MB |
| **CPU / Mémoire serveur** | désactivé | `cpu_usage`, `memory_used_mb` | CPU LogviewR (%), Mémoire LogviewR | %, MB |

Les noms des entités Home Assistant sont en français quelle que soit la langue de l'interface. Les quatre options **[fail2ban]** sont supprimées en v0.18.0 ; après la migration vers BanviewR, elles ne reçoivent plus de nouveaux bans. Désactivez-les et utilisez les événements MQTT de BanviewR (**Administration > Notifications** dans BanviewR).

### Exemple : template Home Assistant pour le détail par jail

```yaml
mqtt:
  sensor:
    - name: "LogviewR sshd bans today"
      state_topic: "logviewr/jails"
      value_template: "{{ value_json.sshd | default(0) }}"
```

(**[fail2ban]**, ne fonctionne plus en v0.18.0.)

### Exemple : surveiller les topics

```bash
mosquitto_sub -h <broker-host> -u <mqtt-user> -P "$MQTT_PASSWORD" -t 'logviewr/#' -t 'homeassistant/sensor/logviewr_+/config' -v
```

## Dépannage

| Symptôme | Cause | Solution |
|---|---|---|
| Cible Prometheus `DOWN`, 404 `Prometheus export is disabled` | **Activer l'export Prometheus** est désactivé | Activez-le et enregistrez. |
| Cible Prometheus `DOWN`, 404 (autre contenu) | `metrics_path` réglé sur le champ **Chemin de l'endpoint** (`/metrics`) | Utilisez `metrics_path: '/api/metrics/prometheus'`. |
| Cible Prometheus `DOWN`, 401 | Pas de bloc `authorization` (scraper configuré avant la v0.17.8), ou jeton régénéré | Ajoutez le bloc `authorization` avec le **Jeton de collecte** actuel. |
| Cible Prometheus `DOWN`, 429 | Plus de 60 collectes par minute depuis une même IP | Augmentez `scrape_interval`. |
| Cible Prometheus `DOWN`, connexion refusée | Mauvais port (port du conteneur au lieu du port publié) | Utilisez le port publié (7500 par défaut avec Docker) ou le domaine du reverse proxy. |
| **Tester** affiche `HTTP 401` ou `HTTP 404` | Configuration pas encore enregistrée : pas de jeton, ou export encore désactivé | Cliquez sur **Sauvegarder la configuration**, puis sur **Tester**. |
| `logviewr_cpu_usage`, mémoire ou disque absents | La collecte des statistiques système a échoué | Cherchez `[MetricsService] Failed to fetch system stats` dans les logs du serveur. |
| Compteurs revenus à 0 | Les compteurs auth, API et sécurité sont en mémoire | Normal après un redémarrage ; utilisez `rate()` / `increase()`. |
| Métriques ou capteurs fail2ban figés, « du jour » à 0 | Migration vers BanviewR faite, plugin désactivé | Attendu ; retirez-les, ils disparaissent en v0.18.0. |
| **Tester l'export** InfluxDB échoue | Pas connecté en admin, ou erreur serveur | Connectez-vous en admin ; consultez les logs du serveur. |
| Rien n'arrive dans InfluxDB | LogviewR ne pousse pas | Lisez `/api/metrics/influxdb` avec Telegraf ou un script. |
| **Tester la connexion** affiche `Timeout (10s)` | Broker injoignable (hôte, port, pare-feu, réseau Docker) | Vérifiez l'URL depuis le conteneur ; utilisez l'IP du réseau local et non `localhost` si le broker tourne ailleurs. |
| **Tester la connexion** affiche `Erreur : Connection refused: Not authorized` | Mauvais identifiants | Corrigez **Utilisateur** / **Mot de passe**. |
| **Publier maintenant** est grisé | Client non connecté | Activez, enregistrez, attendez **Connecté**. |
| Aucune entité dans Home Assistant | Discovery désactivée, ou HA utilise un autre préfixe de discovery | Activez **Auto-discovery Home Assistant** ; HA doit garder le préfixe par défaut `homeassistant`. |
| Une entité reste après avoir décoché un capteur | L'ancien message de discovery retenu n'est pas effacé | Supprimez-le : publiez un message vide retenu sur `homeassistant/sensor/logviewr_<id>/config`. |
| Entités `unavailable` | LogviewR s'est arrêté et a publié `offline` | Redémarrez LogviewR ou réactivez MQTT. |

## API

| Méthode | Chemin | Auth | Rôle |
|---|---|---|---|
| GET | `/api/metrics/prometheus` | jeton de collecte ou auth | Export texte Prometheus (404 tant que l'export est désactivé, 60/min) |
| GET | `/api/metrics/prometheus/audit` | admin | Auto-test de l'endpoint Prometheus |
| GET | `/api/metrics/influxdb` | admin | Export InfluxDB line protocol |
| GET | `/api/metrics/config` | admin | Réglages Prometheus / InfluxDB |
| POST | `/api/metrics/config` | admin | Les enregistrer (corps `{ "config": { "prometheus": {...}, "influxdb": {...} } }`) |
| GET | `/api/metrics/mqtt/config` | admin | Réglages MQTT |
| POST | `/api/metrics/mqtt/config` | admin | Enregistrer les réglages MQTT et redémarrer le client |
| POST | `/api/metrics/mqtt/test` | admin | Tester la connexion à un broker |
| POST | `/api/metrics/mqtt/publish` | admin | Publier maintenant |
| GET | `/api/metrics/mqtt/status` | auth | `{ "connected": true/false }` |

Pas de limite de débit sur les autres routes. Référence complète : [API.fr.md](API.fr.md).
