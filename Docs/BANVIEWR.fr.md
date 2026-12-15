# Fail2ban dans LogviewR avec BanviewR

🇬🇧 [English version](BANVIEWR.md)

Depuis la version 0.17, LogviewR lit fail2ban depuis **BanviewR**, par le **plugin BanviewR** (Réglages → Plugins), une application à part qui gère fail2ban sur une ou plusieurs machines. LogviewR l'affiche **en lecture seule** : bans, historique, stats, menaces, pare-feu, blocklists et `fail2ban.log`.

Le plugin Fail2ban qui était intégré à LogviewR a été **retiré en v0.18.17** (il était obsolète depuis la 0.17). Ce guide explique comment mettre en place le plugin BanviewR en quelques minutes.

- [Pourquoi ce changement](#pourquoi-ce-changement)
- [Calendrier](#calendrier)
- [Mise en place en 4 étapes](#mise-en-place-en-4-étapes)
- [Quelle adresse indiquer](#quelle-adresse-indiquer)
- [Où retrouver chaque ancien onglet](#où-retrouver-chaque-ancien-onglet)
- [Ce que montre le plugin BanviewR](#ce-que-montre-le-plugin-banviewr)
- [Home Assistant et MQTT](#home-assistant-et-mqtt)
- [En cas de problème](#en-cas-de-problème)
- [Questions fréquentes](#questions-fréquentes)

## Pourquoi ce changement

- **Une seule application gère fail2ban** : BanviewR. Bannir, débannir, régler une jail, éditer la configuration, gérer les blocklists, tout s'y fait, avec comptes, double authentification et journal d'audit.
- **Plusieurs machines** : une seule instance BanviewR suit fail2ban sur toutes vos machines (agents). LogviewR voit tout par une seule adresse.
- **LogviewR plus sûr et plus léger** : il ne touche plus au pare-feu ni à fail2ban. Depuis la v0.18.17, son image Docker ne contient plus `sudo`, fail2ban, iptables, ipset ni nftables, et le conteneur n'a plus besoin du droit `NET_ADMIN`.
- **Le meilleur des deux** : dans LogviewR, la fiche d'une IP montre ses bans (BanviewR) **et** ce qu'elle a fait dans vos journaux web (domaines visés, requêtes).

## Calendrier

| Version | Ce qui se passe |
|---|---|
| **0.17.0** | La page BanviewR arrive. L'ancien module Fail2ban reste là, un bandeau annonce son retrait. |
| **0.17.1** | BanviewR devient un plugin (Réglages → Plugins). Le plugin Fail2ban est marqué obsolète et LogviewR propose la migration aux administrateurs, en un clic. Les deux peuvent encore tourner côte à côte. |
| **0.17.3** | Une fois le plugin Fail2ban désactivé, `/fail2ban` est servi par BanviewR. Les anciens liens `/banviewr` y redirigent. |
| **0.17.4, 0.17.5** | Icône BanviewR dans l'en-tête (résumé sur 24 h), carte BanviewR sur le tableau de bord, graphique « Bans dans le temps ». |
| **0.17.6** | Drapeaux affichés en images, une couleur par machine, le jeton doit commencer par `bvr_`. |
| **0.18.16** | Les outils MCP `f2b_*` d'écriture (ban, unban, démarrage et arrêt de jail) sont retirés : le MCP est en lecture seule. |
| **0.18.17** | Le plugin Fail2ban est retiré, avec sa page, l'assistant de migration, l'onglet Notifications (webhooks), ses capteurs MQTT, ses métriques Prometheus et les outils MCP `f2b_*` de lecture. `/fail2ban` affiche toujours BanviewR. De nouveaux outils MCP `banviewr_*`, en lecture seule, lisent BanviewR. |

## Mise en place en 4 étapes

Les mêmes étapes sont affichées dans LogviewR : **Réglages → Plugins → BanviewR** (cliquer la carte), ou sur la page `/fail2ban` tant que BanviewR n'est pas configuré.

### 1. Installer BanviewR

Sur la machine où tourne fail2ban, avec Docker :

```bash
git clone https://github.com/Erreur32/BanviewR.git && cd BanviewR
docker compose up -d
```

Installation détaillée, accès depuis le réseau et plusieurs machines : [README de BanviewR](https://github.com/Erreur32/BanviewR#installation).

> Pour essayer sans risque, BanviewR a un mode lecture seule : `READ_ONLY: "true"` dans son `docker-compose.yml`.

### 2. Créer le compte administrateur

Ouvrez `http://127.0.0.1:3025` sur cette machine (ou l'adresse de votre reverse proxy), créez le premier compte, puis activez la double authentification dans **Préférences**.

### 3. Créer un jeton pour LogviewR

Dans BanviewR : **Administration → Jetons API → Nouveau jeton**.

- **Portée : `read`** (lecture seule). LogviewR n'a besoin de rien d'autre et ne peut rien modifier.
- **Aucune restriction d'hôte** : sinon les bans ne disent plus de quelle machine ils viennent.
- Copiez le jeton : BanviewR ne l'affiche qu'une fois.

### 4. Le coller dans LogviewR et activer le plugin

Dans LogviewR : **Réglages → Plugins**, cliquez la carte **BanviewR**.

1. **Adresse de BanviewR** : voir [la section suivante](#quelle-adresse-indiquer).
2. **Jeton API** : collez le jeton.
3. Cliquez **Enregistrer**, puis **Tester la connexion**.
4. Le test affiche la version de BanviewR et le nombre de machines vues. Cliquez **Activer le plugin BanviewR**.

Si BanviewR ne répond pas, le plugin n'est pas activé. Une fois activé, le bouton **BanviewR** apparaît en bas à droite de LogviewR.

Le jeton reste sur le serveur LogviewR : le navigateur ne le voit jamais. Vous pouvez aussi le fixer par l'environnement (`BANVIEWR_URL` et `BANVIEWR_TOKEN` dans le `docker-compose.yml` de LogviewR).

## Quelle adresse indiquer

| Situation | Adresse |
|---|---|
| BanviewR et LogviewR sur **la même machine**, LogviewR en `network_mode: host` (installation par défaut) | `http://127.0.0.1:3025` |
| BanviewR sur **une autre machine** | l'adresse de son reverse proxy, par exemple `https://banviewr.mondomaine.lan` |
| LogviewR en mode bridge (avec `ports:`) sur la même machine | l'adresse LAN de la machine, avec `HOST` de BanviewR réglé sur cette adresse (voir son README) |

Indiquez l'adresse de l'interface, **sans** `/api` à la fin.

## Où retrouver chaque ancien onglet

| Ancien onglet (module Fail2ban, jusqu'à la v0.18.16) | Dans LogviewR (lecture) | Dans BanviewR (actions) |
|---|---|---|
| Jails | Vue d'ensemble (tableau des jails) | Jails : réglages, démarrer, arrêter |
| Tracker IPs | Bans actifs, Historique, fiche IP | Live, Adresses |
| Carte, Stats | Vue d'ensemble (pays, opérateurs, top IP) | Stats (carte, villes) |
| Ban Manager | Fiche IP (lecture) | Bannir, débannir, Ma liste |
| IPTables, IPSet, NFTables, Audit | Pare-feu (audit et sets) | Pare-feu |
| Blocklists | Blocklists (lecture) | Blocklists (ajout, activation) |
| Filtres, Actions, Config | Non affichés (la configuration peut contenir des clés) | Configuration |
| Cohérence | | Diagnostics (admin) |
| Backup | | Sauvegardez le dossier `./data` de BanviewR |
| Logs fail2ban | onglet fail2ban.log, et le plugin Système qui lit `fail2ban.log` comme un journal | Journal |

Les badges « IP bannie » du visualiseur de logs viennent de BanviewR dès que l'intégration est configurée.

## Ce que montre le plugin BanviewR

- **Adresse** : la page est `/fail2ban`, toujours servie par BanviewR. Les anciens liens `/banviewr` y redirigent, et le bouton BanviewR du pied de page l'ouvre. Sans BanviewR configuré, `/fail2ban` affiche un écran « non configuré » avec les étapes de mise en place.
- **Icône de l'en-tête** : son infobulle montre les dernières 24 h (bans, IP uniques), les bans actifs en ce moment et les jails les plus actives. Le badge rouge compte les bans des dernières 24 h. Un clic ouvre `/fail2ban`.
- **Tableau de bord** : une carte BanviewR dans les **statistiques rapides des plugins** (bans et IP sur 24 h, bans actifs, top jails, lien **Ouvrir**).
- **Bans dans le temps** : graphique de l'onglet Vue d'ensemble. Une barre par heure sur 24 h, par 6 h sur 7 jours, par jour sur 30 jours. Survolez une barre pour voir ses bans et ses top jails. La période de 365 jours n'a pas de graphique.
- **Drapeaux** : les drapeaux des pays sont des images, ils s'affichent donc aussi sous Windows.
- **Machines** : chaque machine a sa couleur. En vue multi-hôtes, les jails portent un badge coloré avec le nom de la machine.
- **MCP** : les outils `banviewr_*` en lecture seule du [serveur MCP](MCP_SERVER.fr.md) passent par la même connexion et le même jeton.

## Home Assistant et MQTT

- Depuis la v0.18.17, LogviewR ne publie plus aucun capteur fail2ban en MQTT (bans du jour, IP uniques, bans actifs, détail par jail) : au démarrage, il envoie une configuration de découverte vide et retenue pour que Home Assistant les supprime. Ses exports Prometheus et InfluxDB n'ont plus de métrique fail2ban non plus.
- **BanviewR** prend le relais : il sait envoyer chaque nouveau ban et chaque action vers un broker MQTT (**Administration → Notifications**), sous forme d'événements.
- LogviewR garde ses propres capteurs et statistiques (taille de la base, charge système, statistiques de logs) : ils ne changent pas.

## En cas de problème

Le bouton **Tester la connexion** explique l'erreur et ce qu'il faut faire. Les cas les plus courants :

| Message | Que faire |
|---|---|
| LogviewR ne joint pas cette adresse | Vérifiez l'adresse et le port (3025 par défaut) et que BanviewR tourne (`docker compose ps` dans son dossier). Sur la même machine, essayez `http://127.0.0.1:3025`. |
| Cette adresse répond, mais ce n'est pas BanviewR | Mettez l'adresse de l'interface BanviewR, sans `/api`. |
| BanviewR refuse le jeton | Le jeton est faux, expiré ou supprimé : recréez-en un et collez-le à nouveau. |
| « Authentication required » à chaque lecture, ou enregistrement refusé (« Ce n'est pas un jeton API BanviewR ») | Un mot de passe ou le court préfixe affiché dans la liste des jetons de BanviewR a été collé. Depuis la 0.17.6, LogviewR refuse tout jeton qui ne commence pas par `bvr_`. Créez un jeton API dans BanviewR et collez la valeur complète `bvr_...` affichée à sa création. |
| Le jeton n'a pas les droits suffisants | Créez un jeton de portée `read`, sans restriction d'hôte. |
| Hôtes injoignables, chiffres partiels | Une machine suivie par BanviewR ne répond pas (agent arrêté, fail2ban arrêté) : voir la page Instances de BanviewR. |

## Questions fréquentes

**Je n'ai qu'une machine, BanviewR vaut-il le coup ?**
Oui : l'installation tient en deux commandes, et BanviewR apporte ce que l'ancien module n'avait pas (comptes et double authentification, journal d'audit, mode lecture seule, notifications).

**Je ne veux pas installer BanviewR.**
LogviewR continue de lire `fail2ban.log` comme un journal ordinaire (plugin Système). Sans BanviewR, il n'y a plus de page Fail2ban depuis la v0.18.17.

**Je perds mon historique de bans ?**
BanviewR lit la base de fail2ban dès son installation et garde ensuite son propre historique, même quand fail2ban purge le sien. L'historique que l'ancien module avait copié dans LogviewR (tables `f2b_*`) n'est pas transféré : il reste dans la base de LogviewR, inutilisé.

**Puis-je bannir depuis LogviewR ?**
Non, par choix : LogviewR lit, BanviewR agit. Chaque fiche IP et chaque page ont un lien « Ouvrir dans BanviewR ».
