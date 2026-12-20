# Base de données

🇬🇧 [English version](DATABASE.md)

LogviewR garde ses propres données dans un seul fichier SQLite : utilisateurs, réglages des plugins, regex personnalisées, réglages de l'application, journal d'audit, cumuls quotidiens des statistiques de logs et, pour les versions jusqu'à la v0.18.16, l'historique des bans du plugin Fail2ban, retiré depuis. Aucun serveur de base de données externe n'est nécessaire. L'onglet **Paramètres > Base de données** (administrateurs uniquement) affiche les statistiques du moteur, vérifie l'intégrité, compacte le fichier et règle SQLite.

Les fichiers de logs eux-mêmes ne sont **pas** stockés dans la base : LogviewR les relit sur le disque à chaque fois.

## Emplacement du fichier

| Installation | Chemin |
|---|---|
| Docker (compose par défaut) | `/app/data/dashboard.db` dans le conteneur, `./data/dashboard.db` sur l'hôte (volume `./data:/app/data`) |
| Depuis les sources (`npm run dev` / `npm run start`) | `<racine du projet>/data/dashboard.db` |
| Personnalisé | Définir `DATABASE_PATH` (voir [VARIABLES_ENVIRONNEMENT.fr.md](VARIABLES_ENVIRONNEMENT.fr.md)) |

En mode WAL (le mode par défaut), SQLite écrit aussi `dashboard.db-wal` et `dashboard.db-shm` à côté du fichier principal. Gardez les trois fichiers ensemble. `secret.key`, dans le même dossier, chiffre les secrets de la double authentification et signe les sessions quand `JWT_SECRET` n'est pas défini : sauvegardez-le aussi, à part de la base (voir [Sécurité](SECURITY.fr.md#double-authentification)).

> La section **Sauvegardes** de l'onglet affiche `/data/logviewr.db` : ce libellé est faux, le vrai fichier est `dashboard.db` (chemins ci-dessus).

## L'onglet Base de données

Ouvrez **Paramètres > Base de données**. Sous la ligne **Informations** (version, SQLite, JWT), l'onglet contient cinq sections :

| Section | Rôle |
|---|---|
| **Base de données par défaut : SQLite** | Liste les tables principales (`users`, `plugin_configs`, `log_sources`, `log_files`, `logs`, `user_plugin_permissions`, `app_config`). Lecture seule. |
| **Statistiques** | **Taille (estimation)**, **Mode journal**, **Taille de page**, **Nombre de pages**, **Synchronous**, **Cache**. Chargées à l'ouverture de l'onglet. |
| **Santé & Intégrité** | Boutons **Vérification rapide**, **Intégrité complète** et **VACUUM**. Une vérification rapide se lance toute seule à l'ouverture de l'onglet. |
| **Performances** | Réglages SQLite (tableau ci-dessous), enregistrés avec **Sauvegarder**. |
| **Sauvegardes** | **Exporter .conf** / **Importer .conf** des réglages de l'application, et le rappel de sauvegarde manuelle SQLite. |

**Taille (estimation)** vaut `page_size × page_count` : le fichier `-wal` n'est pas compté, le fichier sur le disque peut donc être plus gros.

### Santé & Intégrité

- **Vérification rapide** lance `PRAGMA quick_check` (rapide). **Intégrité complète** lance `PRAGMA integrity_check` (plus lent, lit chaque page).
- Le résultat affiche **Pages libres**, **Fragmentation** (pages libres / pages totales) et **Pages totales**.
- Badge d'en-tête : **OK** si la vérification passe et que la fragmentation est de 10 % ou moins ; **Fragmenté N%** au-delà de 10 % ; **Erreur** si la vérification échoue. Au-delà de 10 %, l'onglet indique aussi l'espace qu'un VACUUM récupérerait.
- **VACUUM** demande une confirmation, reconstruit le fichier puis affiche l'espace récupéré (taille avant et après). Il bloque les écritures quelques secondes et demande un espace disque libre à peu près égal à la taille de la base.

### Réglages de performances

Enregistrés dans `app_config` (clé `database_performance_config`) et appliqués tout de suite via des `PRAGMA` SQLite.

| Réglage | Défaut | Effet |
|---|---|---|
| **Optimisations Docker** | Activé | Lance un checkpoint WAL à chaque application des réglages. Si **Checkpoint WAL automatique** est aussi activé, un checkpoint a lieu toutes les 5 minutes. |
| **Checkpoint WAL automatique** | Activé | Active le minuteur de checkpoint toutes les 5 minutes (seulement avec **Optimisations Docker**). Le minuteur est posé au démarrage du serveur : redémarrez LogviewR après avoir changé l'un des deux interrupteurs. |
| **Mode WAL** | `WAL` | Mode de journalisation : `WAL`, `DELETE`, `TRUNCATE`, `PERSIST`, `MEMORY`, `OFF`. Gardez `WAL` : les lectures ne bloquent pas l'écriture. |
| **Mode synchrone** | `1` NORMAL | `0` OFF (rapide, perte de données possible en cas de coupure), `1` NORMAL, `2` FULL (le plus sûr, le plus lent). |
| **Taille du cache (KB)** | `-64000` (64 Mo) | Négatif = KB, positif = pages. |
| **Timeout de verrouillage (ms)** | `5000` | Temps d'attente d'un verrou avant l'échec « database is locked ». Plage de l'interface : 1000 à 60000. |

## Rétention et purge

LogviewR n'a **aucun réglage de rétention** pour ses propres données, ni dans l'interface ni dans le fichier de configuration. Ce qui existe :

| Données | Croissance | Comment réduire |
|---|---|---|
| Journal d'audit (table `logs`) | Une ligne par action utilisateur ou admin journalisée | **Paramètres > Sécurité > Journaux**, bouton « Effacer tous les logs » (supprime tout), ou `DELETE /api/logs/cleanup?daysToKeep=90` (garde les N derniers jours, admin) |
| Sessions révoquées (`revoked_tokens`) | Une ligne par déconnexion | Les lignes expirées sont supprimées automatiquement |
| Cumuls d'analyse de logs (`log_daily_stats`) | Une ligne par jour et par plugin | Petite, conservée exprès (historique au-delà de la rotation des logs) |
| Historique des bans Fail2ban (`f2b_events`, `f2b_ip_geo`, `f2b_whois_cache`, ...) | Ne grandit plus | Écrit par le plugin Fail2ban, retiré en v0.18.17 (fail2ban vient désormais de BanviewR, [BANVIEWR.fr.md](BANVIEWR.fr.md)). Les tables `f2b_*` ne sont plus créées sur une nouvelle installation, et les tables existantes ne sont jamais supprimées : leurs données restent dans le fichier. |

`server/services/databasePurgeService.ts` (jours de rétention, purge automatique selon une planification cron, VACUUM automatique après plus de 100 lignes supprimées, au plus une fois par jour) ne vise que les tables `network_scans` et `network_scan_history`. Rien dans LogviewR n'écrit dans ces tables, le service n'a ni route ni interface, et sa purge automatique est désactivée par défaut (clé `network_scan_retention` dans `app_config`). Vous pouvez l'ignorer.

Après une grosse suppression, lancez **VACUUM** pour rendre l'espace au disque.

## Sauvegardes

Le bouton **Exporter .conf** enregistre les réglages de l'application dans `logviewr.conf` ; ce n'est pas une sauvegarde de la base (réglages des plugins et de l'application seulement : ni utilisateurs, ni journal d'audit, ni historique des bans). Pour une sauvegarde complète, copiez le fichier de la base.

Méthodes sûres, depuis l'hôte :

```bash
# 1. Copie cohérente à chaud (il faut la commande sqlite3 sur l'hôte)
sqlite3 ./data/dashboard.db ".backup './data/dashboard-$(date +%F).db'"

# 2. Copie à froid : arrêter le conteneur, copier les trois fichiers, relancer
docker compose stop logviewr
cp ./data/dashboard.db* /backup/logviewr/
docker compose start logviewr
```

Ne copiez pas `dashboard.db` seul pendant que LogviewR tourne : les dernières écritures peuvent encore se trouver dans `dashboard.db-wal`.

Pour restaurer : arrêtez LogviewR, remplacez `dashboard.db` (et supprimez les anciens fichiers `-wal`/`-shm`), relancez.

Depuis la v0.18.17, le bloc **Fail2ban** de **Sauvegardes** n'existe plus : la sauvegarde de fail2ban est l'affaire de BanviewR. Les dossiers où l'ancien plugin écrivait ses snapshots (`data/f2b-config-backups`, `data/iptables-backups`, `data/ipset-backups`) sont laissés tels quels ; LogviewR ne les lit plus, vous pouvez les supprimer à la main.

## Exemples

Lancer une vérification complète puis compacter en ligne de commande (JWT admin dans `$TOKEN`) :

```bash
curl -s -H "Authorization: Bearer $TOKEN" "http://localhost:7500/api/database/health?full=1"
curl -s -X POST -H "Authorization: Bearer $TOKEN" http://localhost:7500/api/database/vacuum
```

Passer le timeout de verrouillage à 15 s :

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"busyTimeout":15000}' http://localhost:7500/api/database/config
```

Adaptez le port et l'URL (voir [API.fr.md](API.fr.md) pour obtenir un jeton).

## Dépannage

| Symptôme | Cause | Solution |
|---|---|---|
| Badge **Fragmenté N%** | Les lignes supprimées ont laissé des pages libres | Cliquez sur **VACUUM** |
| **Intégrité complète** affiche **Problèmes détectés** | Fichier corrompu (erreur disque, conteneur tué pendant une écriture, fichier copié à chaud) | Arrêtez LogviewR, restaurez la dernière sauvegarde ; ou tentez `sqlite3 dashboard.db ".recover" \| sqlite3 fixed.db` sur une copie |
| VACUUM échoue avec « database or disk is full » | VACUUM écrit une copie complète de la base | Libérez de l'espace sur le volume de `./data`, recommencez |
| « database is locked » dans les logs du serveur | Une longue écriture garde le verrou plus longtemps que **Timeout de verrouillage (ms)** | Augmentez **Timeout de verrouillage (ms)** ; évitez le VACUUM pendant les gros scans |
| Fichier sur le disque plus gros que **Taille (estimation)** | Le fichier `-wal` n'est pas compté | Normal ; un checkpoint (toutes les 5 min avec les interrupteurs Docker) le réintègre |
| Données perdues après recréation du conteneur | Volume `./data:/app/data` non monté, ou `DATABASE_PATH` pointe dans le conteneur | Montez le volume ; vérifiez `DATABASE_PATH` |
| **Sauvegardes** affiche `/data/logviewr.db` mais le fichier n'existe pas | Libellé faux dans l'interface | Le fichier est `dashboard.db` (voir « Emplacement du fichier ») |
| **Statistiques non disponibles.** | `/api/database/stats` a échoué ou la session a expiré | Rechargez la page et reconnectez-vous ; regardez les logs du serveur |

## API

Toutes sous `/api/database`, JWT requis. Pas de limite de débit.

| Méthode | Chemin | Accès | Rôle |
|---|---|---|---|
| GET | `/stats` | auth | Statistiques du moteur (taille et nombre de pages, cache, synchronous, mode journal, taille) |
| GET | `/config` | admin | Réglages de performances |
| POST | `/config` | admin | Enregistrer et appliquer les réglages de performances |
| POST | `/apply-config` | admin | Réappliquer les réglages enregistrés |
| GET | `/health` | admin | `quick_check`, ou `integrity_check` avec `?full=1`, plus la fragmentation |
| POST | `/vacuum` | admin | Lancer VACUUM, renvoie la taille avant/après |

Le nettoyage du journal d'audit se trouve dans `/api/logs`. Référence complète : [API.fr.md](API.fr.md#base-de-données--apidatabase).
