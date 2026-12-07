# Fail2ban dans LogviewR avec BanviewR

🇬🇧 [English version](BANVIEWR.md)

Depuis la version 0.17.0, LogviewR lit fail2ban depuis **BanviewR**, une application à part qui gère fail2ban sur une ou plusieurs machines. LogviewR l'affiche **en lecture seule** : bans, historique, stats, menaces, pare-feu, blocklists et `fail2ban.log`.

Le module Fail2ban intégré à LogviewR fonctionne encore en 0.17, mais **il sera retiré dans une prochaine version**. Ce guide explique comment passer à BanviewR en quelques minutes.

- [Pourquoi ce changement](#pourquoi-ce-changement)
- [Calendrier](#calendrier)
- [Mise en place en 4 étapes](#mise-en-place-en-4-étapes)
- [Quelle adresse indiquer](#quelle-adresse-indiquer)
- [Où retrouver chaque ancien onglet](#où-retrouver-chaque-ancien-onglet)
- [Home Assistant et MQTT](#home-assistant-et-mqtt)
- [En cas de problème](#en-cas-de-problème)
- [Questions fréquentes](#questions-fréquentes)

## Pourquoi ce changement

- **Une seule application gère fail2ban** : BanviewR. Bannir, débannir, régler une jail, éditer la configuration, gérer les blocklists, tout s'y fait, avec comptes, double authentification et journal d'audit.
- **Plusieurs machines** : une seule instance BanviewR suit fail2ban sur toutes vos machines (agents). LogviewR voit tout par une seule adresse.
- **LogviewR plus sûr et plus léger** : il ne touche plus au pare-feu ni à fail2ban. À terme, son image Docker n'aura plus besoin de `sudo`, d'iptables ni du droit `NET_ADMIN`.
- **Le meilleur des deux** : dans LogviewR, la fiche d'une IP montre ses bans (BanviewR) **et** ce qu'elle a fait dans vos journaux web (domaines visés, requêtes).

## Calendrier

| Version | Ce qui se passe |
|---|---|
| **0.17.0** (maintenant) | La page BanviewR arrive. L'ancien module Fail2ban reste là, un bandeau annonce son retrait. Les deux fonctionnent côte à côte : c'est le moment de configurer BanviewR. |
| **Prochaine version** | L'ancien module Fail2ban est retiré. Ses notes de version le diront clairement. |

## Mise en place en 4 étapes

Les mêmes étapes sont affichées dans LogviewR : **Administration → BanviewR**, ou sur la page BanviewR tant qu'elle n'est pas configurée.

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

### 4. Le coller dans LogviewR

Dans LogviewR : **Administration → BanviewR**.

1. **Adresse de BanviewR** : voir [la section suivante](#quelle-adresse-indiquer).
2. **Jeton API** : collez le jeton.
3. Cochez **Activer l'intégration**, cliquez **Enregistrer**, puis **Tester la connexion**.

Le test affiche la version de BanviewR et le nombre de machines vues. Le bouton **BanviewR** apparaît alors en bas à droite de LogviewR, et le bandeau de l'ancienne page disparaît.

Le jeton reste sur le serveur LogviewR : le navigateur ne le voit jamais. Vous pouvez aussi le fixer par l'environnement (`BANVIEWR_URL` et `BANVIEWR_TOKEN` dans le `docker-compose.yml` de LogviewR).

## Quelle adresse indiquer

| Situation | Adresse |
|---|---|
| BanviewR et LogviewR sur **la même machine**, LogviewR en `network_mode: host` (installation par défaut) | `http://127.0.0.1:3025` |
| BanviewR sur **une autre machine** | l'adresse de son reverse proxy, par exemple `https://banviewr.mondomaine.lan` |
| LogviewR en mode bridge (avec `ports:`) sur la même machine | l'adresse LAN de la machine, avec `HOST` de BanviewR réglé sur cette adresse (voir son README) |

Indiquez l'adresse de l'interface, **sans** `/api` à la fin.

## Où retrouver chaque ancien onglet

| Ancien onglet (module Fail2ban) | Dans LogviewR (lecture) | Dans BanviewR (actions) |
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

## Home Assistant et MQTT

- **En 0.17**, rien ne change : les capteurs fail2ban que LogviewR publie en MQTT (bans du jour, IP uniques, bans actifs, détail par jail) fonctionnent comme avant.
- **BanviewR** sait envoyer chaque nouveau ban et chaque action vers un broker MQTT (**Administration → Notifications**), sous forme d'événements.
- Ce que deviennent les capteurs de LogviewR quand l'ancien module sera retiré sera précisé dans les notes de cette version.

## En cas de problème

Le bouton **Tester la connexion** explique l'erreur et ce qu'il faut faire. Les cas les plus courants :

| Message | Que faire |
|---|---|
| LogviewR ne joint pas cette adresse | Vérifiez l'adresse et le port (3025 par défaut) et que BanviewR tourne (`docker compose ps` dans son dossier). Sur la même machine, essayez `http://127.0.0.1:3025`. |
| Cette adresse répond, mais ce n'est pas BanviewR | Mettez l'adresse de l'interface BanviewR, sans `/api`. |
| BanviewR refuse le jeton | Le jeton est faux, expiré ou supprimé : recréez-en un et collez-le à nouveau. |
| Le jeton n'a pas les droits suffisants | Créez un jeton de portée `read`, sans restriction d'hôte. |
| Hôtes injoignables, chiffres partiels | Une machine suivie par BanviewR ne répond pas (agent arrêté, fail2ban arrêté) : voir la page Instances de BanviewR. |

## Questions fréquentes

**Je n'ai qu'une machine, BanviewR vaut-il le coup ?**
Oui : l'installation tient en deux commandes, et BanviewR apporte ce que l'ancien module n'avait pas (comptes et double authentification, journal d'audit, mode lecture seule, notifications).

**Je ne veux pas installer BanviewR.**
L'ancien module fonctionne jusqu'à son retrait. Ensuite, LogviewR continuera de lire `fail2ban.log` comme un journal ordinaire (plugin Système), sans la page Fail2ban.

**Je perds mon historique de bans ?**
BanviewR lit la base de fail2ban dès son installation et garde ensuite son propre historique, même quand fail2ban purge le sien. L'historique que l'ancien module avait copié dans LogviewR n'est pas transféré.

**Puis-je bannir depuis LogviewR ?**
Non, par choix : LogviewR lit, BanviewR agit. Chaque fiche IP et chaque page ont un lien « Ouvrir dans BanviewR ».
