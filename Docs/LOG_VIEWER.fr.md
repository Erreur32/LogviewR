# Visualiseur de logs

🇬🇧 [English version](LOG_VIEWER.md)

Le visualiseur lit les fichiers de logs directement sur le disque (fichiers de l'hôte, via le montage en lecture seule `/:/host` sous Docker), découpe chaque ligne en colonnes et permet de filtrer, de suivre en direct, de chercher dans tous les logs et de résumer les erreurs. Rien n'est copié dans la base : seuls les réglages, les regex personnalisées et la liste des fichiers connus y sont stockés.

## Activation

1. **Paramètres > Plugins**, sous-onglet **Gestion des Plugins** : activez les plugins de sources de logs voulus et renseignez leur **Chemin de base**.
2. Ouvrez un plugin depuis son icône dans la barre du bas (URL `/log/<pluginId>`), puis choisissez un fichier avec le bouton **Fichiers de logs** de l'en-tête.

| Plugin | Lit | Chemin de base par défaut (serveur) |
|---|---|---|
| `host-system` | syslog, auth, kern, daemon, mail, exports journald, fichiers personnalisés | `/var/log` (sous Docker, résolu en `/host/logs` ou `/host/var/log`) |
| `apache` | logs access et error, vhosts | `/var/log/apache2` |
| `nginx` | logs access et error | `/var/log/nginx` |
| `npm` | logs Nginx Proxy Manager proxy-host, default-host, fallback, dead-host, letsencrypt | `/var/log/npm` (le formulaire du plugin pré-remplit `/data/logs`) |

`fail2ban.log` est un fichier ordinaire de `host-system` et reste consultable, avec son parser. Le plugin Fail2ban a été retiré en v0.18.17 : les bans et les jails viennent de l'intégration BanviewR en lecture seule ([BANVIEWR.fr.md](BANVIEWR.fr.md)).

### Plusieurs serveurs web

Apache, Nginx et Nginx Proxy Manager peuvent chacun lire plusieurs serveurs de la machine de LogviewR. Dans les réglages du plugin, bloc **Serveurs**, cliquez sur **Ajouter un serveur** : un nom et un dossier de logs (20 au plus en dehors du premier, qui est le **Chemin de base**). Sous Docker, le dossier doit être visible du conteneur, comme le chemin de base.

- L'icône du service en bas de page ouvre alors un menu avec tous les serveurs, et les autres machines qui ont ce service. Un sélecteur en haut de la page de logs fait la même chose.
- La page de logs montre un serveur à la fois. La recherche, les statistiques et l'analyse les couvrent tous.
- Pour Nginx Proxy Manager, choisissez le dossier `logs` qui se trouve dans le dossier de données de chacun : ses domaines sont lus à côté.
- Les serveurs d'une autre machine ne demandent rien ici : son agent envoie leurs logs ([REMOTE_LOGS.fr.md](REMOTE_LOGS.fr.md)).

### Quels fichiers peuvent être lus

Depuis la v0.17.8, le serveur n'ouvre que les fichiers situés sous un répertoire de logs configuré pour le plugin (`server/services/logPathGuard.ts`). Cela vaut pour toute lecture par chemin : `read-direct`, `read-raw`, `error-summary/analyze-file`, `detect-format` et le `subscribe` du WebSocket `/ws/log-viewer`. Racines autorisées, par plugin :

- le **Chemin de base** enregistré du plugin, et son chemin de base par défaut (tableau plus haut) ;
- `/var/log` ;
- le dossier de chaque serveur ajouté dans les réglages du plugin ;
- le chemin de base de chaque source de logs de ce plugin ;
- chaque fichier ou répertoire listé dans les réglages du plugin (pour `host-system` : les fichiers de logs configurés et les fichiers personnalisés).

Depuis la v0.18.22, un fichier listé garde la cible qu'il avait lors de son ajout : s'il est ensuite remplacé par un lien symbolique, ou si un lien listé se met à pointer ailleurs, il est refusé. Un admin le retire des réglages, enregistre, puis l'ajoute de nouveau pour accepter la nouvelle cible. Pour un lien dont la cible change chaque jour (logs datés), lister plutôt le dossier.

Les chemins sont comparés en chemins de l'hôte : le préfixe du conteneur (`HOST_ROOT_PATH`, `/host` par défaut) est retiré d'abord, donc `/host/var/log/syslog` et `/var/log/syslog` désignent le même fichier. Tout autre chemin reçoit HTTP 403 « This file is outside the log directories configured for this plugin » (sur le WebSocket : un message `error` avec le même texte). Pour lire un fichier ailleurs, un admin l'ajoute (ou son dossier) dans les réglages du plugin.

Un `basePath` envoyé avec une liste de fichiers ou un scan (`GET /plugins/:pluginId/files`, `files-direct`, `detected-files`, `POST /plugins/:pluginId/scan`) n'est pris en compte que pour un admin ; les autres utilisateurs obtiennent toujours les serveurs enregistrés.

Si des fichiers n'apparaissent pas, voir [HOW_LOGS_ACCESS_WORKS.fr.md](HOW_LOGS_ACCESS_WORKS.fr.md), [HOST_ROOT_PATH.fr.md](HOST_ROOT_PATH.fr.md) et [FIX_LOG_PERMISSIONS.fr.md](FIX_LOG_PERMISSIONS.fr.md).

## Utilisation

Boutons de l'en-tête, de gauche à droite, une fois un fichier ouvert :

| Bouton | Effet |
|---|---|
| **Fichiers de logs** | Sélecteur de fichiers du plugin courant |
| Icône historique (**Historique des fichiers de logs déjà demandés**) | Rouvrir un fichier récent |
| Icône code (**Éditer la regex personnalisée**) | Éditeur de regex pour ce fichier (voir plus bas) |
| Icône lecture (**Démarrer le suivi des logs (Live ou Refresh auto)**) | Menu : **Live (temps réel)** ou **Refresh auto** toutes les 2, 5, 10, 15 ou 30 s (5 s par défaut, mémorisé par le navigateur) |
| Icône actualiser (**Recharger les logs du fichier affiché**) | Relire le fichier |
| Bascule de mode (**Passer en mode brut (texte brut)** / **Passer en mode parsé (colonnes structurées)**) | Texte brut ou colonnes analysées |

Le champ de recherche du sélecteur de fichiers cherche dans le chemin du fichier et, depuis la v0.17.10, dans les domaines qui s'y rattachent :

- **NPM :** les fichiers `proxy-host-<id>_*.log` répondent à tous les domaines de ce proxy host (pas seulement le premier, affiché dans le badge) : taper `rss` trouve l'hôte qui sert `rss.exemple.fr` même si c'est un nom secondaire.
- **Apache :** le vhost du nom de fichier (`access.rss.exemple.fr.log`, `bzb.lan_access.log`) répond comme avant ; si un proxy host NPM sert aussi ce vhost, ses autres domaines s'affichent dans un badge cyan à côté du fichier et répondent aussi.

Les deux lisent la liste des proxy hosts dans la base de NPM (`GET /api/plugins/npm/domain-map`), ou dans les fichiers `nginx/proxy_host/*.conf` générés par NPM quand il tourne sur MySQL/MariaDB (pas de `database.sqlite`) ; sans plugin NPM configuré, seul le chemin du fichier est cherché.

### Barre du tableau et filtres

Depuis la v0.18.5, tous les plugins ont la même barre de deux lignes au-dessus du tableau :

1. **Le fichier :** icône du plugin (logo de l'OS pour les logs système), nom du fichier, étoile des favoris, domaine NPM, puis les chiffres une seule fois : taille, nombre de lignes, part des lignes lues (ou le nombre de lignes illisibles), lignes masquées par les filtres, IP exclues. **Colonnes**, à droite, affiche ou masque chaque colonne.
2. **Recherche et filtres**, avec à droite la position (« 1 à 50 sur 281 »), les boutons de page et le nombre de lignes par page.

Les titres de colonnes restent en haut quand les lignes défilent. Les chiffres sont alignés à droite, les badges centrés. La dernière colonne (souvent le message) prend la place restante et se termine par « … » ; le survol montre le texte entier.

**Colonnes vides masquées :** une colonne sans aucune valeur dans le fichier (« Upstream », « Cache »... de NPM sur un hôte par défaut) n'est pas affichée ; elle est citée sous le tableau, avec **afficher** pour la remettre. Un choix fait dans **Colonnes** est gardé par le navigateur pour ce plugin et ce type de log.

Les filtres agissent sur les lignes déjà chargées. Chacun ne propose que les valeurs présentes dans le fichier, et un filtre qui n'aurait qu'une seule valeur n'est pas affiché :

| Filtre | S'applique à |
|---|---|
| Champ de recherche | Texte dans n'importe quelle colonne |
| « Date » | Sélecteur de plage de dates, limité aux dates présentes dans le fichier |
| Code HTTP | Codes de statut présents (logs access et error d'Apache, Nginx, NPM) |
| Méthode | GET, POST, ... (mêmes logs) |
| Niveau | Niveaux de gravité, pour tout log qui en a (Système, error.log Apache et Nginx...) |
| Module | Module de l'error.log Apache (`security2`, `authz_core`...) |
| Action | Action dpkg (`install`, `configure`, `status installed`...) ; une liste au-delà de 6 valeurs |
| « Lignes non parsées masquées » | Affiché quand les lignes non parsées sont masquées, cliquer pour les remettre |

**Réinitialiser** efface tous les filtres. Les filtres Module et Action sont effacés à l'ouverture d'un autre fichier.

Cliquez sur une IP du tableau pour ouvrir **Actions sur l'IP** : **Exclure des logs** (masque ses lignes, annulable avec **Retirer de la liste d'exclusion**) ou **Détails IP**. **Détails IP** ouvre la fiche IP de BanviewR : bans actifs, historique et blocklists venant de BanviewR (s'il est configuré), whois et localisation (`/api/ip/:ip/lookup`), et une recherche de l'IP dans vos journaux web. Il n'y a pas de bouton de bannissement : les bans se font dans BanviewR.

### Réglages

| Réglage | Où | Défaut | Effet |
|---|---|---|---|
| **Chemin de base** | Paramètres > Plugins, options du plugin | voir le tableau plus haut | Dossier parcouru pour trouver les fichiers de logs |
| **Lire les fichiers compressés (.gz)** | Paramètres > Plugins, options du plugin | Désactivé | Liste et lit les fichiers `.gz` de ce plugin |
| **Visualiseur de logs, lignes maximum par fichier** (affiché avec un tiret dans l'interface) | Paramètres > Analyse | 50000 (1000 à 100000) | Lignes lues par requête, vues parsée et brute |
| Intervalle du refresh auto | Menu lecture | 5 s | Stocké dans le navigateur (`localStorage`) |

## Suivi en direct (WebSocket)

**Live (temps réel)** ouvre un WebSocket vers `/ws/log-viewer?token=<jwt>` et s'abonne au fichier. Le serveur surveille le fichier (`fs.watch`, avec repli sur une lecture toutes les secondes) et envoie chaque nouvelle ligne déjà analysée. Seules les lignes écrites après le démarrage du Live sont envoyées ; utilisez le bouton actualiser pour l'historique.

- Le serveur envoie un ping toutes les 30 s. Si la connexion tombe pendant le Live, le navigateur réessaie 5 fois, à 3 s d'intervalle.
- Ouvrir un autre fichier, passer en Refresh auto ou cliquer sur stop met fin à l'abonnement.
- Derrière un reverse proxy, `/ws/` doit transmettre l'upgrade WebSocket : voir [NGINX_WEBSOCKET_CONFIG.fr.md](NGINX_WEBSOCKET_CONFIG.fr.md).

**Refresh auto** n'utilise pas le WebSocket : il recharge le fichier en HTTP à l'intervalle choisi.

## Recherche dans tous les logs

Carte **Recherche** du tableau de bord (« Rechercher dans tous les logs actifs »). Saisissez un terme, ouvrez **Filtres et options** si besoin, cliquez sur **Rechercher**.

| Option | Défaut | Effet |
|---|---|---|
| **Plugins à inclure** | **Tous** (plugins activés) | Se limiter à certains plugins |
| **Sensible à la casse** | Désactivé | Respect exact de la casse |
| **Expression régulière** | Désactivé | Traiter le terme comme une regex. Un motif invalide ou dangereux retombe sur une recherche texte simple. |
| **Inclure les fichiers .gz** | Désactivé | Chercher aussi dans les `.gz`, seulement pour les plugins où **Lire les fichiers compressés (.gz)** est activé |

Limites (côté serveur) : 50 fichiers par plugin au plus, les 5000 dernières lignes de chaque fichier, 100 résultats au total. Chaque résultat indique le fichier, le numéro de ligne et, pour Apache, Nginx et NPM, le domaine ; **Ouvrir dans le visualiseur** ouvre le fichier.

## Regex personnalisée par fichier

Chaque fichier peut avoir sa propre regex d'analyse, stockée dans les réglages du plugin. Elle est rattachée au nom de base du fichier : une regex enregistrée pour `access.log` s'applique aussi à `access.log.1` et `access.log.2.gz`.

Enregistrer ou supprimer une regex personnalisée demande un compte admin (HTTP 403 sinon) ; tout utilisateur connecté peut les lire et les tester.

- **Depuis le visualiseur** : l'icône code **Éditer la regex personnalisée** ouvre l'**Éditeur de Regex** : la **Regex par défaut** du parseur (le bouton **Utiliser** la recopie), votre regex, une ligne de test et **Tester**, puis **Sauvegarder**.
- **Depuis Paramètres > Plugins > Regex** : **Regex personnalisées** liste toutes les regex enregistrées par plugin, avec **Tester la regex**, **Éditer la regex** et **Supprimer la regex**.
- Les regex sont vérifiées à l'enregistrement : 500 caractères au plus, les motifs à risque de backtracking catastrophique (ReDoS) sont refusés.

Utilisation d'une regex enregistrée :

| Fichier | Comportement |
|---|---|
| Log access Apache | La regex doit avoir 11 groupes de capture dans cet ordre : horodatage, IP client, X-Forwarded-For, user id, utilisateur, vhost, requête, statut, taille, referer, user agent. Les lignes qui ne correspondent pas sont affichées comme non parsées. |
| Tout autre fichier | La ligne entière est gardée comme message ; l'horodatage et le niveau sont devinés à partir de la ligne. Les groupes de capture ne sont pas reportés dans des colonnes dans cette version. |

Les formats intégrés et leurs regex sont décrits dans [PARSERS_HELP.fr.md](../server/plugins/PARSERS_HELP.fr.md), [NPM_PARSER_HELP.fr.md](../server/plugins/npm/NPM_PARSER_HELP.fr.md) et [NGINX_PARSER_HELP.fr.md](../server/plugins/nginx/NGINX_PARSER_HELP.fr.md).

### Générateur de regex

**Paramètres > Plugins > Regex**, section **Générateur de regex** : **Collez une ligne de log**, cliquez sur **Générer la regex**. Vous obtenez la **Regex générée** (avec un bouton copier), les **Groupes capturés** et un **Résultat du test** sur votre ligne.

Le générateur découpe la ligne en morceaux et reconnaît les horodatages entre crochets et ISO, IPv4 et IPv6, les méthodes HTTP, les codes de statut à 3 chiffres, les tailles et nombres, les chemins d'URL et les chaînes entre guillemets (requête, referer, user agent). Les autres morceaux deviennent `field0`, `field1`, ... Le résultat est ancré (`^...$`) et utilise des groupes nommés. Il n'est pas enregistré : copiez-le dans l'**Éditeur de Regex** du fichier et ajustez-le.

## Résumé des erreurs

Page **Analyse** (`/analysis`, icône bouclier en bas à gauche du pied de page, à côté de l'icône Stats Logs ; visible seulement si l'analyse est activée). Jusqu'à la v0.18.7 c'était une carte du tableau de bord. Le scan part à l'ouverture de la page, jamais sur le tableau de bord. Elle parcourt les fichiers de logs des plugins choisis et compte, par fichier, les marqueurs `[error]` / `[warn]` et, pour Apache, Nginx et NPM, les codes HTTP 3xx, 4xx et 5xx. Une ligne par fichier (taille, nom, domaine avec favicon ou nom de la machine, nombre d'erreurs) ; un clic sur une ligne ouvre une fenêtre avec les messages uniques par gravité, les erreurs les plus fréquentes et les entrées suspectes (403/401, motifs d'injection, brute force).

- Les résultats sont mis en cache 5 min (heure du dernier scan affichée) ; le bouton actualiser (**Relancer le scan (actualiser les résultats)**) force un nouveau scan.
- Les fichiers `.gz`, `.tgz` et les rotations `.log.N` sont ignorés.
- Les fichiers au-dessus de la taille limite apparaissent sous **Fichiers non analysés (trop volumineux)**, avec **Analyser** (un fichier) et **Analyser tous les gros fichiers**. Ces boutons lisent le fichier en entier.

Réglages dans **Paramètres > Analyse**, sections **Page Analyse** et **Vérification sécurité** :

| Réglage | Défaut | Effet |
|---|---|---|
| **Activer l'analyse des journaux d'erreur** | Désactivé (depuis la v0.18.7) | Affiche l'icône du pied de page et autorise le scan |
| **Plugins à inclure** | `host-system` | Parmi `host-system`, `apache`, `nginx`, `npm` ; le plugin doit aussi être activé |
| **Max fichiers par plugin** | 30 (1 à 100) | Les logs d'erreur passent avant les logs access |
| **Taille max par fichier (Mo)** | 200 (1 à 512) | Les fichiers plus gros vont dans la liste « trop volumineux » |
| **Profondeur des contrôles** | Normal | Lignes lues à la fin de chaque fichier : Léger 500, Normal 1000, Approfondi 2000 |
| **Activer la détection d’entrées suspectes** | Activé | Lance les contrôles ci-dessous sur les logs Apache, Nginx et NPM |
| **Marquer 403 / 401 (accès refusé / non autorisé)** | Activé | |
| **Marquer tentatives d’injection (SQL, XSS, etc.)** | Activé | XSS, SQLi, traversée de répertoire, injection de commande, fichiers sensibles |
| **Marquer schémas type brute-force / répétition** | Activé | |
| **Seuil de tentatives brute-force** | 5 (3 à 50) | Nombre de 401/403 depuis une même IP avant signalement |
| **IP à exclure** | vide | IP ignorées par tous les contrôles (200 au plus) |

## Fichiers compressés (.gz)

- Seul gzip (`.gz`) est lu. Les fichiers `.bz2` et `.xz` sont listés mais reviennent vides.
- Activez **Lire les fichiers compressés (.gz)** dans les options du plugin, plugin par plugin.
- Un `.gz` n'offre pas d'accès direct : LogviewR le décompresse depuis le début, les grosses archives sont donc plus lentes. Le mode Live n'a pas de sens sur ces fichiers.
- La recherche demande en plus **Inclure les fichiers .gz** ; le résumé des erreurs ne les lit jamais ; Log Analytics a sa propre option **Inclure .gz** ([LOG_ANALYTICS.fr.md](LOG_ANALYTICS.fr.md)).

## Exemples

Chercher une IP dans tous les plugins activés (JWT dans `$TOKEN`) :

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"query":"203.0.113.7","includeCompressed":true}' \
  http://localhost:7500/api/log-viewer/search-all
```

Générer une regex à partir d'une ligne :

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"logLine":"192.168.1.5 - - [10/Dec/2026:10:00:00 +0100] \"GET / HTTP/1.1\" 200 512"}' \
  http://localhost:7500/api/log-viewer/generate-regex
```

## Dépannage

| Symptôme | Cause | Solution |
|---|---|---|
| La liste des fichiers est vide | **Chemin de base** faux, ou le conteneur ne peut pas lire le dossier | Vérifiez le chemin dans les options du plugin ; voir [FIX_LOG_PERMISSIONS.fr.md](FIX_LOG_PERMISSIONS.fr.md) |
| Fichiers `.gz` absents ou vides | **Lire les fichiers compressés (.gz)** est désactivé | Activez-le dans les options du plugin |
| Fichiers `.bz2` / `.xz` vides | Non pris en charge | Recompressez en gzip ou lisez le fichier non compressé |
| Seules les lignes récentes s'affichent | **Visualiseur de logs, lignes maximum par fichier** atteint | Augmentez-le dans Paramètres > Analyse (100000 au plus) |
| Le Live n'affiche rien de nouveau | Aucune ligne écrite depuis le démarrage du Live, ou le proxy coupe le WebSocket | Utilisez le bouton actualiser ; configurez le proxy ([NGINX_WEBSOCKET_CONFIG.fr.md](NGINX_WEBSOCKET_CONFIG.fr.md)) |
| Le Live s'arrête au bout d'un moment | Session expirée (code de fermeture 4401) ou 5 tentatives de reconnexion échouées | Reconnectez-vous, puis relancez le Live |
| HTTP 403 « This file is outside the log directories configured for this plugin » (ou le Live affiche la même erreur) | Le fichier n'est ni sous le chemin de base du plugin, ni sous `/var/log`, ni sous le chemin de base d'une source de logs, ni listé dans les réglages du plugin | Demandez à un admin d'ajouter le fichier ou son dossier dans les réglages du plugin |
| Enregistrer une regex personnalisée, une source ou une entrée de fichier renvoie HTTP 403 | Réservé aux admins depuis la v0.17.8 | Utilisez un compte admin |
| La recherche rate une ligne ancienne | Seules les 5000 dernières lignes par fichier et 50 fichiers par plugin sont parcourus | Ouvrez le fichier dans le visualiseur et utilisez ses filtres |
| Une recherche regex se comporte comme du texte | Le motif était invalide ou refusé car dangereux | Simplifiez le motif |
| « Regex rejected: potential catastrophic backtracking (ReDoS) » à l'enregistrement | Quantificateurs imbriqués comme `(a+)+` | Réécrivez sans répétition imbriquée |
| Regex enregistrée mais colonnes vides | Les groupes de capture ne sont reportés que pour les logs access Apache | Normal dans cette version ; la regex marque quand même les lignes qui correspondent |
| Icône **Analyse** absente du pied de page | **Activer l'analyse des journaux d'erreur** désactivé, ou aucun plugin de **Plugins à inclure** n'est activé | Paramètres > Analyse |
| Le scan des erreurs expire | Trop de fichiers ou fichiers trop gros | Baissez **Profondeur des contrôles** ou **Max fichiers par plugin** |

## API

Les routes `/api/log-viewer` demandent un JWT et sont limitées à 150 requêtes par minute. Les lectures sont ouvertes à tout utilisateur connecté, dans les répertoires de logs autorisés (voir [Quels fichiers peuvent être lus](#quels-fichiers-peuvent-être-lus)). Les écritures sur les sources, les entrées de fichiers et les regex personnalisées sont réservées aux admins.

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/machines` | Machines qui envoient leurs logs (vide tant qu'il n'y en a pas) |
| GET | `/plugins/:pluginId/files-direct` | Lister les fichiers sur le disque, ou avec `?machine=<id>` les logs reçus de cette machine |
| POST | `/plugins/:pluginId/read-direct` | Lire et analyser les dernières lignes d'un fichier (répertoires autorisés seulement, sinon 403). `olderCursor` dans la réponse, renvoyé en `before`, donne les lignes juste avant ; `error: "LOG_CHANGED"` signale une rotation entre-temps |
| POST | `/plugins/:pluginId/read-raw` | Lire les lignes brutes (répertoires autorisés seulement, sinon 403) |
| POST | `/search-all` | Recherche dans tous les logs, ou dans ceux d'une machine avec `machineId` (`local` : celle de LogviewR) |
| GET | `/domains?q=` | Domaines contenant `q` (cadre de recherche du tableau de bord) |
| GET | `/error-summary` | Résumé des erreurs (cache 5 min) |
| POST | `/error-summary/invalidate` | Vider le cache |
| POST | `/error-summary/analyze-file` | Analyser un gros fichier (répertoires autorisés seulement, sinon 403) |
| GET | `/plugins/:pluginId/regex-config` | Regex personnalisée d'un fichier |
| PUT / DELETE | `/plugins/:pluginId/regex-config` | Enregistrer ou supprimer une regex personnalisée (admin) |
| GET | `/custom-regexes` | Toutes les regex personnalisées |
| POST | `/generate-regex` | Générateur de regex |
| WS | `/ws/log-viewer?token=<jwt>` | Suivi en direct : `subscribe` (répertoires autorisés seulement), `unsubscribe` |

Réglages d'analyse : `GET/PUT /api/settings/analysis`. Liste complète : [API.fr.md](API.fr.md#visualiseur-de-logs--apilog-viewer).
