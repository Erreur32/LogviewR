# Favicons des domaines

LogviewR affiche une petite icône à côté de chaque domaine : hôtes NPM dans la liste des fichiers, domaines des pages BanviewR et fail2ban, panneau d'une IP. Depuis la **v0.17.7**, c'est le serveur LogviewR qui va chercher cette icône **sur le site lui-même**. Avant, le navigateur interrogeait DuckDuckGo puis Google. Ces services ne voient pas les domaines du réseau local, donc on obtenait une icône grise.

🇬🇧 [English version](FAVICONS.md)

## Ce que ça change

- **Les domaines locaux fonctionnent** : `nas.home`, `grafana.lan`, un hôte NPM qui pointe vers une IP privée. Si le serveur LogviewR peut ouvrir le site, la vraie icône s'affiche.
- **Rien ne sort de votre réseau** : aucun nom de domaine n'est envoyé à Google, DuckDuckGo ou un autre service de favicons. La Content-Security-Policy ne les autorise plus.
- **Lettre en couleur en secours** : quand un site n'a pas d'icône utilisable, une lettre colorée s'affiche tout de suite (la couleur est toujours la même pour un domaine donné).

Rien à configurer. Le serveur doit seulement pouvoir résoudre et joindre le domaine : même DNS que votre navigateur sur le réseau local, ou Internet pour un domaine public.

## Comment l'icône est trouvée

Pour chaque domaine, dans cet ordre, en s'arrêtant à la première image utilisable :

1. `https://<domaine>/` : icônes déclarées dans la page d'accueil (`<link rel="icon">`, `rel="shortcut icon"`, puis `apple-touch-icon`).
2. `https://<domaine>/favicon.ico`.
3. Les deux mêmes étapes en `http://` si le site n'a pas répondu en https (ou si son certificat n'a pas été validé).

Règles :

| Règle | Valeur |
|---|---|
| Délai par requête | 3 s |
| Taille max de l'icône / de la page d'accueil | 200 Ko / 256 Ko |
| Redirections | 3 au plus, dans le même domaine de base seulement (deux derniers labels : `home32.example.fr` peut rediriger vers `nextcloud.lan.example.fr`) |
| Formats acceptés | ICO, PNG, JPEG, GIF, WebP (vérifiés sur le contenu du fichier), SVG s'il est déclaré `image/svg+xml` |
| TLS | certificats vérifiés ; un site dont le certificat échoue (auto-signé) est retenté en `http://` |
| Cache (mémoire du serveur) | 7 jours si une icône a été trouvée, 1 jour sinon ; 1000 domaines et 20 Mo au plus (les plus anciens partent d'abord) ; vidé au redémarrage |

Le navigateur fait une seule requête par domaine et par chargement de page, partagée par toutes les icônes de la page.

## API

`GET /api/favicon/:domain` (JWT `Authorization: Bearer`, 120 requêtes par minute).

`:domain` doit être un simple nom d'hôte : ni schéma, ni port, ni chemin, ni adresse IP.

```json
{ "success": true, "result": { "ok": true, "domain": "nas.home", "dataUri": "data:image/png;base64,iVBOR..." } }
```

- `dataUri` vaut `null` quand le site n'a pas d'icône utilisable.
- Un nom d'hôte invalide répond `{ "success": true, "result": { "ok": false, "error": "Invalid domain" } }`.
- L'icône revient en URI `data:` plutôt qu'en image brute, parce qu'une balise `<img>` ne peut pas envoyer le jeton Bearer.

La route figure aussi dans la spec OpenAPI (`/api/docs/openapi.json`, tag **Favicons**).

## Outil MCP `favicon_get`

D'autres outils (le tableau de bord MyServices, des agents IA) peuvent réutiliser les mêmes icônes et le même cache par le serveur MCP, en lecture seule :

| Paramètre | Type | Limite |
|---|---|---|
| `domains` | `string[]` | 1 à 50 |

```json
{ "favicons": [ { "domain": "nas.home", "dataUri": "data:image/png;base64,..." }, { "domain": "bad host", "dataUri": null, "error": "Invalid domain" } ] }
```

Jetons et transports : voir [Serveur MCP](MCP_SERVER.md).

## Sécurité

Cette fonction fait ouvrir des URL au serveur LogviewR. Elle reste donc très limitée :

- utilisateurs authentifiés seulement, nombre de requêtes limité ;
- seul le nom d'hôte est fourni : le chemin (`/`, `/favicon.ico` ou un lien d'icône du même site), le port et la méthode (GET) sont fixés par le serveur ;
- les redirections et les liens d'icône vers un autre domaine de base, ou vers un port non standard, sont ignorés ;
- l'adresse résolue est vérifiée au moment de la connexion (v0.17.9) : un domaine qui pointe vers la machine LogviewR elle-même (loopback), une adresse lien local (comme `169.254.169.254`, les métadonnées cloud) ou multicast est refusé, même par DNS rebinding ; les adresses du réseau local restent autorisées ;
- seules des images sont renvoyées, jamais la page HTML ni une autre réponse ;
- une icône SVG revient en URI `data:image/svg+xml` : l'afficher avec `<img src>` (aucun script n'y tourne), jamais l'insérer dans le HTML de la page.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| Lettre en couleur pour un domaine local qui a une icône | Le serveur LogviewR (ou son conteneur) ne résout pas le nom : vérifier le DNS utilisé par Docker (`dns:` dans docker-compose) |
| Lettre en couleur seulement pour un site sur un port spécial | Les ports ne sont pas pris en charge : seuls 80 et 443 sont essayés |
| Une icône a changé mais l'ancienne s'affiche encore | Cache du serveur (jusqu'à 7 jours) : redémarrer LogviewR pour le vider |
