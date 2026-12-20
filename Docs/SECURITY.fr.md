# Paramètres de sécurité et protections

🇬🇧 [English version](SECURITY.md)

Cette page décrit ce que fait LogviewR pour protéger sa propre connexion et son API : protection contre le brute-force sur le formulaire de connexion, IP et comptes bloqués, journal d'audit de sécurité, notifications de sécurité, durée des sessions, secret JWT, détection d'entrées suspectes dans vos logs web (avec ses IP exclues), configuration du reverse proxy, et règles d'accès des routes sensibles. Elle se termine par une liste de durcissement.

Tout est actif par défaut. Il n'y a rien à installer.

## Où la trouver

| Endroit | Contenu |
|---|---|
| **Paramètres → Sécurité → Utilisateurs** | Section **Authentification** : **Délai d'expiration de session** (admin uniquement) |
| **Paramètres → Sécurité → Protection** | **Protection contre les attaques** (blocage des connexions) et **IPs et comptes bloqués** |
| **Paramètres → Sécurité → Réseau** | **Configuration CORS** |
| **Paramètres → Sécurité → Journaux** | Journal des événements de l'application (`/api/logs`), filtré par niveau |
| **Paramètres → Analyse** | Colonne **Vérification sécurité** : détection d'entrées suspectes et **IP à exclure** |

L'onglet Sécurité demande un compte admin pour modifier quoi que ce soit. Cliquez sur **Sauvegarder les paramètres** en bas des sous-onglets Protection et Utilisateurs après une modification (un bandeau **Modifications non sauvegardées** vous le rappelle). L'onglet Analyse s'enregistre tout seul un instant après chaque modification (**Enregistrement…**).

## Protection contre le brute-force à la connexion

### Fonctionnement

Chaque échec de connexion, mauvais mot de passe ou mauvais code de double authentification, ajoute un à chacun de ces trois compteurs (depuis la v0.24.0) :

| Compteur | Blocage après | Ce qui est refusé | Nom dans la liste |
|---|---|---|---|
| Un compte depuis une adresse | 5 échecs (**Tentatives de connexion maximum**) | ce compte depuis cette adresse | `login:<adresse> <nom d'utilisateur>` |
| Une adresse, tous comptes confondus | 20 échecs | toute connexion depuis cette adresse | `ip:<adresse>` |
| Un compte depuis partout | 100 échecs | ce compte | `user:<nom d'utilisateur>` |

1. Un compteur vit pendant la **fenêtre de suivi** : 30 minutes à partir de son premier échec. Un blocage dure **Durée de blocage** minutes, puis le compte repart de zéro.
2. Pendant le blocage, la connexion est refusée en HTTP 429 avant même la vérification du mot de passe : `ACCOUNT_LOCKED` ou `IP_BLOCKED`.
3. Une tentative est comptée avant d'être vérifiée, et retirée si elle était juste : des requêtes envoyées ensemble ne passent pas sous la limite.
4. Une connexion complète efface les compteurs du compte, jamais celui de l'adresse. Avec la double authentification, le bon mot de passe seul n'efface rien.
5. Un client IPv6 est compté par son réseau /64.
6. En plus, la route de connexion accepte au plus 10 requêtes par minute et par IP (HTTP 429 `RATE_LIMITED`). L'inscription est limitée à 5 par minute.

Les compteurs et les blocages sont gardés **en base** : un redémarrage ne lève rien.

Derrière un proxy inverse placé sur une autre machine, déclarez-le ([comment](#ip-du-client-et-trusted_proxy_ips)) : sinon tous les visiteurs ont l'adresse du proxy et partagent son compteur.

Depuis la v0.17.11 :

- Le blocage d'un **compte** entier ne retient pas l'adresse depuis laquelle il s'est connecté la dernière fois (cette adresse garde ses deux limites). Avant, n'importe qui pouvait garder l'admin bloqué en ratant des connexions avec son nom.
- Un nom inconnu et un mauvais mot de passe reçoivent la même réponse (`Invalid credentials`) dans le même temps ; « compte désactivé » n'est dit que si le mot de passe est juste. Le formulaire de connexion ne révèle plus quels noms existent.

### Réglages

**Paramètres → Sécurité → Protection → Protection contre les attaques**

| Réglage | Défaut | Effet |
|---|---|---|
| **Tentatives de connexion maximum** | 5 | Échecs permis pour un compte depuis une adresse, et codes faux d'un compte. Le champ accepte de 3 à 10. Les limites de 20 par adresse et 100 par compte ne changent pas. |
| **Durée de blocage** | 15 minutes | Durée d'un blocage. Le champ accepte de 5 à 60. |
| **Fenêtre de suivi** | 30 minutes | Période sur laquelle les échecs sont comptés. Affichée **(lecture seule)** : non modifiable. |

L'encadré vert **Protection active** résume les valeurs en vigueur.

Ces deux valeurs sont gardées en base (depuis la v0.24.0 ; avant, un redémarrage les remettait à 5 et 15).

Le serveur vérifie les mêmes bornes que les champs : `POST /api/system/security` avec moins de 3 ou plus de 10 tentatives, ou un blocage hors de 5 à 60 minutes, est refusé en HTTP 400 (« Login attempts must be 3 to 10 and lockout duration 5 to 60 minutes ») et rien n'est modifié.

### IPs et comptes bloqués

**Paramètres → Sécurité → Protection → IPs et comptes bloqués** liste les blocages en cours, nommés comme dans le tableau ci-dessus, avec le nombre d'échecs et le temps restant (**Bloqué pendant encore :**). Cliquez sur **Actualiser** pour recharger la liste.

Pour lever un blocage, cliquez sur **Débloquer** sur sa ligne. Le compteur est effacé, l'échec suivant repart donc de 1. Quand plusieurs lignes concernent la même personne, débloquez chacune.

### Exemple

Avec les valeurs par défaut, quelqu'un essaie 5 mauvais mots de passe pour `admin` depuis `203.0.113.7` en moins de 30 minutes :

- la liste affiche une ligne, `login:203.0.113.7 admin`, avec 5 tentatives et environ 15 minutes restantes ;
- pendant 15 minutes, `admin` ne peut pas se connecter depuis `203.0.113.7`, mais le peut d'ailleurs ;
- avec d'autres noms, `203.0.113.7` est bloquée entièrement à 20 échecs ;
- un admin déjà connecté peut cliquer sur **Débloquer** pour y mettre fin plus tôt.

## Double authentification

Depuis la v0.24.0, chaque compte peut demander un code à 6 chiffres après le mot de passe. Elle est désactivée par défaut et ne change rien tant qu'on ne l'active pas.

**L'activer :** page de profil, **Double authentification**. Tapez le mot de passe, scannez le QR code avec une application (Aegis, Google Authenticator, Bitwarden...), tapez le code affiché, puis notez les dix codes de secours, montrés une seule fois. Les autres sessions du compte sont fermées.

- **Codes de secours :** chacun remplace une fois un code de l'application. En obtenir de nouveaux, ou désactiver la double authentification, demande le mot de passe et un code. Ceux créés avant la v0.24.1 sont plus courts : ils marchent encore, mais créez-en de nouveaux, la page de profil vous le rappelle.
- **Codes faux :** comptés comme de mauvais mots de passe, et en plus par compte, quelle que soit l'adresse, avec **Tentatives de connexion maximum**. Ce blocage (`code:<numéro du compte>` dans la liste des comptes bloqués) vaut depuis toutes les adresses, et retaper le bon mot de passe ne remet pas le compteur à zéro. Un code ne sert qu'une fois.
- **Téléphone et codes de secours perdus :** un admin la retire depuis **Paramètres → Sécurité → Utilisateurs**. Si vous êtes le seul admin, lancez ceci sur le serveur ; le mot de passe reste le même :

```bash
docker exec -u node logviewr node_modules/.bin/tsx server/cli/disableTwoFactor.ts <username>
```

Le QR code est dessiné par LogviewR : le secret n'est jamais envoyé à un autre service. Il est gardé chiffré dans la base (AES-256-GCM). La clé est un fichier à part, à côté : `data/secret.key`, créé au premier démarrage et lisible par LogviewR seulement.

- **Sauvegardez `secret.key`, à part de la base :** une copie de la base seule ne donne pas les codes, une copie de tout le dossier `data` si.
- **Clé perdue :** la connexion le dit. Utilisez un code de secours, désactivez la double authentification avec un autre, puis réactivez-la. Remettre le fichier en place marche tout de suite, sans redémarrage.

 Les jetons MCP et Prometheus ne l'utilisent pas.

## Durée des sessions

**Paramètres → Sécurité → Utilisateurs → Authentification**

| Réglage | Défaut | Effet |
|---|---|---|
| **Délai d'expiration de session** | 168 heures (7 jours) | Durée de vie du jeton de connexion, de 1 à 168 heures. Stocké en base, il l'emporte sur la variable `JWT_EXPIRES_IN`. Seules les nouvelles connexions reçoivent la nouvelle valeur ; les sessions ouvertes gardent leur expiration d'origine. |

Le navigateur garde la session dans un cookie qu'aucun script de la page ne peut lire (`HttpOnly`) : un script injecté ne peut pas l'emporter. Il ne circule jamais en clair dès que vous passez par HTTPS (`Secure`), et LogviewR ne l'accepte que de ses propres pages : un autre site, même du même domaine, reçoit 403 `CROSS_ORIGIN`. Jusqu'à la v0.24.1, la session était un jeton dans le stockage du navigateur : il est annulé à la première visite, et chacun se reconnecte une fois. Les scripts gardent leur jeton Bearer, voir [API.fr.md](API.fr.md#authentification).

En HTTP simple, un cookie est envoyé à tous les services du même nom d'hôte, quel que soit leur port : préférez HTTPS avec un nom propre à LogviewR.

La déconnexion révoque la session côté serveur.

Depuis la v0.17.9, chaque requête vérifie aussi le compte derrière le jeton : le rôle est lu en base (une rétrogradation s'applique tout de suite), et un jeton cesse de fonctionner quand son compte est désactivé ou supprimé, ou quand son mot de passe change (la session qui a changé le mot de passe reçoit un nouveau jeton ; toutes les autres sont déconnectées). Les WebSockets ouverts refont cette vérification toutes les 30 secondes.

## Création des comptes

Sur une installation neuve, le premier compte créé devient admin. Depuis la v0.17.9, l'inscription se **ferme** ensuite : `POST /api/users/register` répond 403 `REGISTRATION_CLOSED` dès qu'un compte existe, et seul un admin peut ajouter des comptes (**Paramètres → Sécurité → Utilisateurs**). Avant, n'importe qui atteignant la page de connexion pouvait créer un compte `user` et lire les logs.

## Secret JWT

Les jetons de connexion sont signés avec `JWT_SECRET`.

- **Non défini, ou égal à une valeur d'exemple connue** (`change-me-in-production-please-use-strong-secret`, `dev_secret_change_in_production`) : LogviewR dérive un secret solide de `data/secret.key`, le même d'un redémarrage à l'autre. Avant la v0.24.0, un secret généré était en base, où une copie suffisait pour ouvrir une session : la mise à jour ferme ces sessions une fois, et chacun se reconnecte.
- **Défini avec votre propre valeur** : cette valeur est utilisée. La changer plus tard déconnecte tous les utilisateurs (tous les jetons existants deviennent invalides). Si elle fait moins de 32 caractères, un avertissement est écrit au démarrage, envoyé en notification de sécurité, et affiché comme **JWT_SECRET trop court** sur l'écran de connexion et dans l'onglet Sécurité.

Générez-en un et placez-le dans le `.env` à côté de votre fichier compose :

```bash
echo "JWT_SECRET=$(openssl rand -base64 32)" >> .env
docker compose up -d
```

Ne committez jamais `.env`. Pour des erreurs 401 après un redémarrage, voir [JWT_SECRET_FIX.fr.md](JWT_SECRET_FIX.fr.md).

## Journal d'audit et notifications de sécurité

### Notifications de sécurité

LogviewR émet une notification de sécurité pour ces événements : échec de connexion, connexion réussie, compte ou IP bloqué, IP débloquée, paramètres de sécurité modifiés, accès HTTP MCP refusé (jeton absent ou invalide, IP non autorisée, Origin étrangère), et secret JWT par défaut au démarrage.

Chaque notification est :

- écrite dans le log du serveur avec l'étiquette `Security` (`docker logs logviewr`), en info, avertissement ou erreur ;
- gardée en mémoire (les 1000 dernières, effacées au redémarrage), lisible avec `GET /api/security/notifications` ;
- comptée dans les métriques Prometheus (voir plus bas).

Il n'existe aucun écran pour elles dans l'interface, et elles ne sont **pas** envoyées par e-mail, webhook ou MQTT.

### Journal d'audit

`GET /api/security/audit` renvoie les entrées de sécurité stockées en base (journal de l'application, `resource = security`). Aujourd'hui, seuls les événements liés à un identifiant d'utilisateur sont stockés : **connexions réussies** et **modifications des paramètres de sécurité** (valeurs de blocage, durée de session). Les échecs de connexion, les blocages et les refus MCP n'apparaissent que dans le log du serveur et dans les notifications en mémoire.

- `GET /api/security/audit/stats` : compteurs des dernières 24 heures, plus la liste actuelle des blocages.
- `GET /api/security/audit/export?format=csv` (ou `json`) : télécharge jusqu'à 10000 entrées, `startDate` et `endDate` en option (millisecondes depuis l'epoch).

Ces entrées apparaissent aussi dans **Paramètres → Sécurité → Journaux** (le journal des événements), mêlées aux autres événements de l'application. Ce journal garde tout jusqu'à ce que vous le vidiez (**Effacer tous les logs**) ou appeliez `DELETE /api/logs/cleanup?daysToKeep=90`.

Exemple, exporter le journal d'audit en CSV (le jeton vient de `POST /api/users/login`, voir [API.fr.md](API.fr.md)) :

```bash
curl -s -H "Authorization: Bearer $LOGVIEWR_TOKEN" \
  "http://127.0.0.1:7500/api/security/audit/export?format=csv" -o audit.csv
```

### Métriques Prometheus

`GET /api/metrics/prometheus` contient les compteurs de sécurité propres à LogviewR : `logviewr_auth_login_success_total`, `logviewr_auth_login_failed_total` (toujours à 0 pour l’instant : les échecs n’y sont pas comptés), `logviewr_auth_login_blocked_total`, `logviewr_auth_ip_blocked_total`, `logviewr_security_events_total{level=...}`, `logviewr_security_settings_changed_total` et la jauge `logviewr_security_blocked_ips_count`. Ce ne sont pas des métriques fail2ban : elles restent après la migration vers BanviewR.

## Entrées suspectes dans vos logs web

C'est une autre fonction : elle ne bloque rien. Pendant l'analyse des erreurs (page **Analyse**, icône bouclier du pied de page), LogviewR parcourt les dernières lignes de vos logs d'accès Apache, Nginx et NPM et signale les entrées suspectes. Les fichiers concernés reçoivent un badge **Suspect** avec le nombre.

**Paramètres → Analyse → Vérification sécurité**

| Réglage | Défaut | Effet |
|---|---|---|
| **Activer la détection d’entrées suspectes** | activé | Active ou coupe toute la passe. |
| **Marquer 403 / 401 (accès refusé / non autorisé)** | activé | Compte les réponses 403 et 401. |
| **Marquer tentatives d’injection (SQL, XSS, etc.)** | activé | Recherche des motifs d'attaque connus (XSS, SQLi, traversée de répertoire, injection de commande, sondage de fichiers sensibles) dans les URLs. |
| **Marquer schémas type brute-force / répétition** | activé | Signale une IP avec trop de réponses 401/403. |
| **Seuil de tentatives brute-force** | 5 | Nombre de 401/403 depuis une même IP avant de la signaler (3 à 50). |
| **IP à exclure** | vide | IP ignorées par tous les contrôles ci-dessus (votre scanner, WAF, healthcheck). Une par ligne ou séparées par des virgules, 200 au plus. |
| **Profondeur des contrôles** | Normal | Lignes lues par fichier : Léger = 500, Normal = 1000, Approfondi = 2000. |

À propos des **IP à exclure** :

- La détection compare des adresses exactes : écrivez `192.168.1.10`, pas une plage comme `192.168.1.0/24`.
- Cette liste protégeait aussi l'outil MCP `f2b_ban_ip`. Cet outil a été supprimé dans la v0.18.16 (le serveur MCP de LogviewR est en lecture seule, les bannissements sont gérés par BanviewR, voir [BANVIEWR.fr.md](BANVIEWR.fr.md)).

## HTTPS et reverse proxy

LogviewR sert du HTTP simple. Les fichiers compose par défaut utilisent `network_mode: host` : il écoute donc sur toutes les interfaces de l'hôte, sur `PORT` (7500 par défaut). Le TLS doit être assuré par un reverse proxy placé devant (Nginx, Nginx Proxy Manager, Caddy, Traefik) : voir [nginx.example.conf](nginx.example.conf) et [NGINX_WEBSOCKET_CONFIG.fr.md](NGINX_WEBSOCKET_CONFIG.fr.md) pour les en-têtes WebSocket.

`REQUIRE_HTTPS=true` (depuis la v0.17.11) refuse le HTTP simple : les pages sont redirigées vers `https://`, les appels d'API reçoivent 403 `HTTPS_REQUIRED`. Une requête compte comme HTTPS quand un proxy de confiance (boucle locale ou `TRUSTED_PROXY_IPS`) envoie `X-Forwarded-Proto: https` ; les appels locaux sans cet en-tête (healthcheck Docker) passent toujours. Vérifiez que votre proxy envoie l'en-tête avant de l'activer (Nginx : `proxy_set_header X-Forwarded-Proto $scheme;`, NPM le fait par défaut).

CORS : depuis la v0.17.11, une origine `*` est ignorée (avec un avertissement dans les logs) ; listez les origines qui ont besoin de l'API.

### IP du client et `TRUSTED_PROXY_IPS`

Depuis la v0.17.8, ces endroits appliquent la même règle (`clientIpFromChain` dans `server/utils/clientIp.ts`) : blocage des connexions, limites de débit de `/api/users` (connexion, inscription...), IP du journal d'audit, limites de débit du visualiseur de logs, de BanviewR et de l'administration MCP, ainsi que la limite de débit et la liste d'IP autorisées de `/mcp`. Les autres limites par IP (`/api/system`, `/api/metrics/prometheus`, `/api/ip`, `/api/favicon`, `/api/logs`, `/api/plugins/npm/*`) l'utilisent aussi : plus rien ne se base sur `req.ip` d'Express.

1. On part du pair TCP réel. S'il n'est pas un proxy de confiance, c'est l'IP du client et `X-Forwarded-For` est ignoré.
2. S'il est un proxy de confiance, `X-Forwarded-For` est lu **de droite à gauche**. Les proxys comme Nginx et NPM ajoutent l'adresse qu'ils ont vue (`$proxy_add_x_forwarded_for`), donc les entrées les plus à droite ont été écrites par vos proxys.
3. Chaque entrée qui est un proxy de confiance est sautée ; la première qui ne l'est pas est l'IP du client. La partie gauche de l'en-tête, que le client peut écrire, n'est jamais atteinte.

Les proxys de confiance sont la boucle locale (`127.0.0.1`, `::1`) plus les deux listes ci-dessous (pour `/mcp` : `MCP_TRUSTED_PROXY_IPS` seulement), en IP ou en plages CIDR. `X-Real-IP` n'est plus lu.

Seul un reverse proxy qui tourne sur une autre machine est à déclarer, à un endroit ou à l'autre (les listes s'ajoutent) :

- **Dans l'interface** (depuis la v0.24.0) : **Paramètres → Sécurité → Réseau → Proxy inverse de confiance**. La carte montre l'adresse que LogviewR voit pour vous. Si vous passez par un proxy qui n'est pas encore de confiance, elle le nomme et un bouton l'ajoute. Pris en compte tout de suite, sans redémarrage.
- **Dans `docker-compose.yml`** : `TRUSTED_PROXY_IPS: 10.0.0.5`, puis recréez le conteneur. L'interface montre ces adresses mais ne peut pas les retirer. Voir [VARIABLES_ENVIRONNEMENT.fr.md](VARIABLES_ENVIRONNEMENT.fr.md).

L'interface refuse une plage plus large que /8 (IPv6 : /16) : les clients pourraient choisir leur adresse. Avec `REQUIRE_HTTPS=true`, elle refuse aussi de retirer le proxy par lequel vous passez, car plus personne ne pourrait ouvrir LogviewR. Dans ce cas, ou si le proxy n'a jamais été déclaré, passez par `docker-compose.yml`.

Les deux styles de proxy fonctionnent : `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` (le fichier d'exemple) ou `proxy_set_header X-Forwarded-For $remote_addr;`. Un `X-Forwarded-For` falsifié envoyé par un client ne permet pas de choisir l'IP que compte le blocage des connexions.

## Contrôle d'accès des routes

Changements de la v0.17.8 (liste complète par route dans [API.fr.md](API.fr.md)) :

| Domaine | Accès |
|---|---|
| `GET /api/system/server`, `/api/system/network`, `/api/system/server/docker` | Connexion requise (elles étaient publiques). Les exports de métriques et MQTT lisent les mêmes données dans le processus. |
| `GET /api/system/environment` | Connexion requise, 30 requêtes par minute ; l'interface web la charge après la connexion. |
| `GET /api/metrics/prometheus` | `404` tant que l'export est désactivé ; sinon le jeton de collecte (`Authorization: Bearer lvr_metrics_...`) ou un JWT de session, 60 requêtes par minute. Voir [EXPORTERS.fr.md](EXPORTERS.fr.md#jeton-de-collecte). |
| Lectures de fichiers du visualiseur de logs (`read-direct`, `read-raw`, `error-summary/analyze-file`, `detect-format`, `subscribe` du WebSocket) | Seulement les fichiers situés sous les répertoires de logs configurés pour le plugin, sinon HTTP 403 « This file is outside the log directories configured for this plugin ». Voir [LOG_VIEWER.fr.md](LOG_VIEWER.fr.md). |
| Écritures du visualiseur de logs (sources, entrées de fichiers, regex personnalisées) | Admin uniquement. Un `basePath` envoyé avec une liste de fichiers ou un scan n'est pris en compte que pour un admin. |
| `POST /api/updates/config` | Admin uniquement. |
| `POST /api/users/register` (v0.17.9) | Seulement tant qu'aucun compte n'existe (premier admin) ; 403 `REGISTRATION_CLOSED` ensuite. |
| `GET /api/plugins`, `/api/plugins/:id` (v0.17.9) | Les réglages secrets (clés finissant par pass, password, secret, token, apiKey, comme `npmMysqlPass`) ne sont envoyés qu'aux admins. |
| `/ws/logs` (v0.17.9) | Admin uniquement, comme `GET /api/debug/logs`. |

Les routes du plugin Fail2ban (`/api/plugins/fail2ban/*` : ban/unban, édition des jails, filtres, actions et configuration, pare-feu, sauvegardes) n'existent plus depuis la v0.18.17 : aucune n'est donc joignable. LogviewR ne fait que lire BanviewR, par des requêtes `GET`.

Le jeton de collecte Prometheus et le mot de passe InfluxDB ne sont pas écrits dans le journal des actions.

## Durcissement de l'image Docker

- **Ni sudo, ni outils pare-feu** (v0.18.17). L'image ne contient plus `sudo`, fail2ban, iptables, ipset ni nftables, ni le script root `/usr/local/sbin/logviewr-net` et sa règle sudoers (utilisés par les onglets pare-feu de la v0.17.10 à la v0.18.16). Le conteneur n'a plus besoin du droit `NET_ADMIN`.
- **`no-new-privileges`** (v0.18.17). `docker-compose.yml` et `docker-compose.local.yml` fixent `security_opt: no-new-privileges:true` : aucun processus du conteneur ne peut gagner de privilèges (binaires setuid compris). L'entrypoint démarre en root uniquement pour préparer les groupes et les propriétaires, puis passe à `node` avec `su-exec`.
- **Code en lecture seule** (v0.17.10). `/app` (code serveur, `node_modules`, interface compilée) appartient à root ; seuls `/app/data` et `/app/config` sont modifiables par `node` : un processus compromis ne peut pas réécrire l'application.
- **Données privées** (v0.17.10). `/app/data` est remis à `750` pour les dossiers et `640` pour les fichiers à chaque démarrage, et l'application tourne avec `umask 027` : la base (empreintes de mots de passe, secret JWT, identifiants des plugins) n'est plus lisible par les autres utilisateurs du conteneur.

Un ancien fichier compose avec `cap_add: NET_ADMIN` ou le montage du socket fail2ban démarre toujours ; retirez ces lignes, elles donnent au conteneur un accès dont il ne se sert plus.

## Liste de durcissement

- [ ] Facultatif : définir votre propre `JWT_SECRET` dans `.env` (`openssl rand -base64 32`), d'au moins 32 caractères ; sinon le secret généré est utilisé. Aucun avertissement **JWT_SECRET trop court** ne doit s'afficher.
- [ ] Créer le compte admin juste après le premier démarrage : le premier compte inscrit devient admin, puis l'inscription se ferme (depuis la v0.17.9) et seul un admin peut ajouter des comptes.
- [ ] Activer la double authentification sur chaque compte, en commençant par les admins.
- [ ] Placer LogviewR derrière un reverse proxy en HTTPS ; ne pas publier le port 7500 sur Internet.
- [ ] Filtrer le port 7500 (`PORT`) au pare-feu pour que seul le proxy (ou localhost) l'atteigne, puisque `network_mode: host` écoute sur toutes les interfaces.
- [ ] Faire renseigner `X-Forwarded-For` par le proxy (`$proxy_add_x_forwarded_for` ou `$remote_addr`) ; il est lu de droite à gauche, à travers les seuls proxys de confiance.
- [ ] Proxy sur une autre machine : le déclarer dans **Paramètres → Sécurité → Réseau** ou dans `TRUSTED_PROXY_IPS` (et dans `MCP_TRUSTED_PROXY_IPS` si vous utilisez `/mcp`).
- [ ] Prometheus : laisser l'export désactivé si vous ne l'utilisez pas (`404`) ; sinon ajouter le jeton de collecte à chaque job de scrape (obligatoire depuis la v0.17.8) et le régénérer s'il a fuité.
- [ ] Laisser **Paramètres → Sécurité → Réseau → Configuration CORS** vide sauf si un frontend séparé en a besoin ; ne jamais utiliser `*`. Les changements CORS demandent un redémarrage.
- [ ] Réduire le **Délai d'expiration de session** si l'application est joignable depuis l'extérieur de votre réseau local.
- [ ] Ne donner le rôle admin qu'aux personnes qui doivent modifier les sources, les regex ou les réglages de mise à jour ; les simples utilisateurs ne lisent les logs que sous les répertoires de logs configurés.
- [ ] Surveiller `logviewr_auth_login_blocked_total` et `logviewr_security_blocked_ips_count`, ou `docker logs logviewr | grep Security`.
- [ ] Mise à jour depuis la v0.18.16 ou avant : retirer de votre fichier compose `cap_add: NET_ADMIN`, le montage du socket fail2ban et les montages rw `/etc/fail2ban` / `/var/lib/fail2ban`, et ajouter `security_opt: no-new-privileges:true`. Utiliser BanviewR ([BANVIEWR.fr.md](BANVIEWR.fr.md)) pour fail2ban.

## Dépannage

| Symptôme | Cause | Solution |
|---|---|---|
| Connexion refusée avec « Too many failed login attempts » | Le nom d'utilisateur est bloqué. | Attendre la durée de blocage, ou demander à un autre admin de cliquer sur **Débloquer**. Si vous êtes le seul admin, connectez-vous depuis une autre adresse. Un redémarrage ne lève plus les blocages (depuis la v0.24.0). |
| « IP address blocked due to too many failed attempts » | Votre IP est bloquée (peut-être par quelqu'un d'autre derrière le même NAT ou proxy). | **Débloquer** la ligne de l'IP, ou attendre la durée de blocage. |
| Tous les utilisateurs bloqués d'un coup, la liste montre l'IP du proxy | Le proxy n'envoie pas `X-Forwarded-For`, ou il tourne sur une autre machine absente de `TRUSTED_PROXY_IPS`, et toutes les connexions partagent son adresse. | Ajouter l'en-tête dans le proxy, ou déclarer le proxy dans Paramètres → Sécurité → Réseau, ou dans `TRUSTED_PROXY_IPS` (voir plus haut). |
| « Too many requests, please try again later » à la connexion | Plus de 10 requêtes de connexion par minute depuis une IP. | Attendre une minute. |
| `POST /api/system/security` répond 400 | Tentatives hors de 3 à 10, ou blocage hors de 5 à 60 minutes. | Envoyer des valeurs dans ces bornes. |
| HTTP 403 « This file is outside the log directories configured for this plugin » | Le fichier n'est ni sous le chemin de base du plugin, ni sous `/var/log`, ni sous le chemin de base d'une source de logs, ni listé dans les réglages du plugin. | Ajouter le répertoire ou le fichier dans les réglages du plugin (admin). |
| « Remplacé par un lien » sur un dossier de logs ou un fichier dans les réglages du plugin | Il ne mène plus au même endroit que lorsqu'un admin l'a choisi : LogviewR refuse de le lire. | Si le changement vient de vous : enregistrer un autre dossier puis remettre celui-ci, ou retirer le fichier et le rajouter. Sinon, chercher qui l'a remplacé. |
| HTTP 403 sur une écriture de source ou de regex | Réservé aux admins depuis la v0.17.8. | Utiliser un compte admin. |
| **JWT_SECRET trop court** | `JWT_SECRET` fait moins de 32 caractères. | Le remplacer dans `.env` (`openssl rand -base64 32`), recréer le conteneur. |
| Tout le monde déconnecté après une mise à jour | `JWT_SECRET` a changé (ou la base contenant le secret généré a été réinitialisée). | Normal ; se reconnecter. Garder le même `JWT_SECRET`. Voir [JWT_SECRET_FIX.fr.md](JWT_SECRET_FIX.fr.md). |
| `CROSS_ORIGIN` à chaque action, en HTTP simple derrière un proxy | Le proxy ne transmet pas l'adresse de la page, ou en retire le port. | Envoyer `Host` avec le port (`proxy_set_header Host $http_host;`), ou passer en HTTPS. |
| Nouvelle durée de session ignorée | Elle ne s'applique qu'aux nouvelles connexions. | Se déconnecter puis se reconnecter. |
| Échecs de connexion absents de `/api/security/audit` | Seules les connexions réussies et les modifications de paramètres y sont stockées. | Lire le log du serveur (étiquette `Security`) ou `/api/security/notifications`. |
| Un scanner reste marqué **Suspect** | Son IP n'est pas exclue, ou une plage a été saisie. | Ajouter son IP exacte dans **IP à exclure**. |
| Erreurs CORS après modification du CORS | Le CORS est lu au démarrage. | Redémarrer le conteneur. |

## API

Toutes les routes demandent une session (cookie de l'interface, ou jeton Bearer). Référence complète : [API.fr.md](API.fr.md).

| Méthode | Chemin | Auth | Rôle |
|---|---|---|---|
| GET | `/api/system/security` | utilisateur | Valeurs de blocage, durée de session, état du secret JWT |
| POST | `/api/system/security` | admin | Enregistrer `maxLoginAttempts` (3 à 10), `lockoutDuration` (5 à 60 minutes), `sessionTimeoutHours` ; hors bornes : 400 |
| GET | `/api/system/security-status` | utilisateur (10/min) | État du secret JWT seul |
| GET | `/api/security/blocked` | admin | Noms d'utilisateur et IP bloqués |
| POST | `/api/security/blocked/:identifier/unblock` | admin | Débloquer un nom d'utilisateur ou une IP (encodé dans l'URL) |
| GET | `/api/security/audit` | admin | Entrées d'audit (`limit`, `offset`, `action`, `userId`, `level`, `startDate`, `endDate`) |
| GET | `/api/security/audit/stats` | admin | Compteurs des dernières 24 heures |
| GET | `/api/security/audit/export` | admin | Téléchargement en `json` ou `csv` |
| GET | `/api/security/notifications` | admin | Notifications en mémoire (`limit`, `type`, `severity`) |
| GET | `/api/settings/analysis` | utilisateur | Réglages d'analyse, dont les **IP à exclure** |
| PUT | `/api/settings/analysis` | admin | Enregistrer les réglages d'analyse |
