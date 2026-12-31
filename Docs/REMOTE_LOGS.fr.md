# Logs d'autres machines

[English](REMOTE_LOGS.md)

Un petit agent sur chaque machine envoie une copie de ses logs à LogviewR. Vous les lisez, les cherchez et les comptez comme les logs locaux, même quand la machine est éteinte.

- La liaison va dans un seul sens : l'agent envoie, LogviewR peut seulement lui demander de se mettre à jour (vers une version signée, jamais plus ancienne). Rien n'écoute sur la machine.
- L'agent ne tourne pas en root et ne lit que les logs listés dans ses réglages.
- La liaison est chiffrée. L'agent n'accepte qu'un serveur, reconnu à son certificat, qui est dans la commande d'installation.
- Chaque machine a son propre secret, que vous pouvez refuser à tout moment.

## 1. Démarrer la réception

C'est un deuxième conteneur, éteint par défaut. Votre fichier compose doit contenir le service `logviewr-receiver` : s'il date d'avant la v0.20.0, copiez ce service depuis le [`docker-compose.yml`](../docker-compose.yml) actuel. Ensuite, sur le serveur LogviewR :

```bash
docker compose --profile agents up -d
```

Une fois la réception utilisée, gardez `--profile agents` aussi pour les mises à jour : `docker compose --profile agents pull`, puis la commande ci-dessus. Sinon, la réception reste sur l'ancienne version.

Il écoute sur le port 7501. Gardez ce port sur le réseau local ou un VPN, jamais ouvert à Internet. Si vous avez changé `LOGVIEWR_UID`, mettez la même valeur dans `user:` de `logviewr-receiver`.

## 2. Ajouter une machine

1. Dans LogviewR, ouvrez **Administration > Machines**, puis **Ajouter une machine**. Tapez un nom, puis **Créer un code**.
2. Vérifiez l'adresse de LogviewR telle que la machine la voit. Indiquez les dossiers de logs si les dossiers habituels ne suffisent pas.
3. Sur la machine, en root, collez la commande. Quand elle demande le code, collez le code, valable une fois pendant 15 minutes.

La fenêtre dit quand la machine est autorisée. **Modifier**, sur la ligne d'une machine, ouvre la même fenêtre : nom, nouveau code, refus, suppression.

Il faut systemd, OpenSSL 3, `curl` et un processeur Intel/AMD ou ARM 64 bits (Debian 12, Ubuntu 22.04 ou plus récent). L'agent prend environ 120 Mo sur le disque.

La machine apparaît ensuite dans le sélecteur du Dashboard, du Log Viewer et de Log Analytics. Le Dashboard peut aussi montrer toutes les machines à la fois.

Les domaines des logs Nginx Proxy Manager d'une autre machine sont lus dans ces logs : un site sans aucune visite n'a pas encore de nom.

## Choisir les logs

L'agent envoie toujours le journal systemd et les logs système habituels qu'il trouve dans `/var/log` : `syslog`, `messages`, `user.log`, `cron.log`, `auth.log`, `secure`, `kern.log`, `daemon.log`, `mail.log`, `maillog`, `fail2ban.log` et `dpkg.log`. Pour ne plus envoyer ces fichiers, mettez `"systemLogs": false` dans `/etc/logviewr-agent/agent.json`.

Sans choix, il envoie aussi tous les logs d'accès et d'erreurs de `/var/log/nginx`, `/var/log/apache2` et `/var/log/httpd`. Pour en choisir d'autres, ajoutez à la commande un dossier ou un fichier, autant que vous voulez :

```bash
sh install-agent.sh ... --folder npm:/opt/npm/data/logs --log host-system:custom:/var/log/backup.log
```

- `--folder plugin:/chemin` : tous les logs placés directement dedans, y compris ceux créés plus tard. Dans un dossier web, seulement les logs d'accès et d'erreurs : les autres, comme `modsec_audit.log`, peuvent contenir des requêtes entières avec leurs mots de passe. Les fichiers déjà tournés et les logs inchangés depuis 30 jours sont laissés de côté.
- `--log plugin:type:/chemin` : un seul fichier.

Ou modifiez `/etc/logviewr-agent/agent.json` sur la machine, puis `systemctl restart logviewr-agent`. Un log est toujours un fichier précis : un lien symbolique est refusé.

L'agent lit ce que le groupe `adm` peut lire. L'installeur nomme les fichiers illisibles et ne change jamais leurs droits.

## Limites

| Limite | Valeur | Réglage (`.env` de LogviewR) |
|---|---|---|
| Jours gardés | 30 | `RECEIVER_RETENTION_DAYS` |
| Place par machine, les jours les plus anciens partent d'abord | 2 Go | `RECEIVER_MAX_GB_PER_MACHINE` |
| Disque libre sous lequel rien n'est reçu | 10 Go | `RECEIVER_MIN_FREE_GB` |
| Par log et par jour, le reste arrive le lendemain | 200 Mo | |
| Par machine et par jour, la suite arrive le lendemain | 512 Mo, dont 384 Mo au plus pour les logs web (le reste est gardé pour les logs système) | le quart de `RECEIVER_MAX_GB_PER_MACHINE` |
| Première copie d'un fichier : sa fin | 50 Mo | |
| Première copie du journal | 10 000 entrées | |

Les jours passés sont compressés au bout de deux jours, et se lisent comme avant. La place par machine compte les fichiers tels qu'ils sont sur le disque.

Là où des lignes manquent, une ligne qui commence par `[logviewr-agent]` le dit.

Les jours sont coupés à minuit UTC, à la réception des lignes.

## Secrets dans les logs

Avant l'envoi, l'agent masque les formes habituelles : `token=`, `password=`, `api_key=` et semblables, en-têtes `Bearer` et `Basic`, jetons JWT, mots de passe dans les adresses. Un secret écrit autrement part tel quel.

## Mettre à jour, retirer

- **Mettre à jour :** rien à faire. Chaque nuit (à partir de 02:30), l'agent installe tout seul la dernière version. Pour le faire tout de suite, cliquez sur **Mettre à jour** dans l'avertissement affiché par LogviewR sur le tableau de bord et dans **Administration > Machines**.
  - Seule une version signée par l'auteur est installée, jamais une plus ancienne. Si la nouvelle ne tient pas, la précédente revient.
  - LogviewR peut seulement dire « cherche une mise à jour » : il ne choisit ni la version ni les fichiers. La machine les télécharge depuis GitHub, qu'elle doit donc pouvoir joindre.
  - Pas de mise à jour la nuit : `sh install-agent.sh --version X.Y.Z --upgrade --no-auto-update`. Les mises à jour suivantes gardent ce choix, et le bouton marche toujours.
  - Messages : `journalctl -u logviewr-agent-update`.
- **Les agents plus anciens que la 0.25.4** ne savent pas se mettre à jour seuls : une dernière commande à lancer sur la machine, en root. LogviewR la donne dans **Administration > Machines**, **Modifier**, **Mettre à jour l'agent**, sans nouveau code.
- **Refuser une machine :** **Administration > Machines**, **Modifier**, puis **Refuser**. Ses logs restent.
- **Retirer l'agent :** `sh install-agent.sh --uninstall`. Ses réglages sont mis de côté, pas effacés.

Sauvegardez `data/remote/tls/receiver.pem` : sans lui, il faut réinscrire tous les agents.

Les fichiers d'une version sont signés. L'installeur vérifie la signature avant d'installer, et la commande affichée par LogviewR vérifie l'installeur lui-même.

## Quand ça ne marche pas

`journalctl -u logviewr-agent -n 20` sur la machine :

| Message | Sens |
|---|---|
| `This is not the expected server` | Mauvaise adresse, ou la réception a un nouveau certificat |
| `Timeout` | Adresse ou port 7501 injoignable. Agent sur la machine de LogviewR : prendre l'installeur de la v0.20.1 ou plus |
| `HTTP 401` | Machine refusée, ou nouveau code créé : réinstaller avec un code |
| `HTTP 507 DISK_FULL` | Pas assez de disque libre sur le serveur LogviewR |
| `EACCES` | L'agent n'a pas le droit de lire ce fichier |
