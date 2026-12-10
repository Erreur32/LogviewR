# Réinitialisation complète Docker Production

> 🇬🇧 [Read in English](./RESET_DOCKER_PROD.md)

## 🔄 Procédure pour repartir à zéro

### 1. Arrêter et supprimer le conteneur

```bash
docker compose down
```

### 2. Supprimer le dossier de données (efface toutes les données)

⚠️ **ATTENTION** : Cette commande supprime **TOUTES** les données :
- Base de données SQLite (`dashboard.db`)
- Toutes les configurations sauvegardées

Les données sont dans `./data` (montage bind dans `docker-compose.yml`), à côté du fichier compose :

Sauvegardez-le d'abord (c'est irréversible) :

```bash
tar czf logviewr_backup_$(date +%Y%m%d_%H%M%S).tar.gz ./data
rm -rf ./data
```

### 3. Récupérer la dernière image depuis le registry

```bash
docker compose pull
```

### 4. Vérifier la configuration

Assurez-vous d'avoir un fichier `.env` (optionnel mais recommandé) :

```bash
# Créer un fichier .env avec vos variables
cat > .env << EOF
PORT=7500
JWT_SECRET=$(openssl rand -base64 32)
EOF
```

**Important** : Générer un nouveau `JWT_SECRET` sécurisé pour la production !

### 5. Relancer Docker

```bash
docker compose up -d
```

### 6. Vérifier les logs

```bash
docker logs -f logviewr
```

---

## 📋 Commandes complètes (copier-coller)

```bash
# 1. Arrêter, sauvegarder les données, puis les supprimer
docker compose down
tar czf logviewr_backup_$(date +%Y%m%d_%H%M%S).tar.gz ./data
rm -rf ./data

# 2. Récupérer la dernière image
docker compose pull

# 3. (Optionnel) Créer/éditer le fichier .env
nano .env  # ou votre éditeur préféré

# 4. Relancer
docker compose up -d

# 5. Voir les logs
docker logs -f logviewr
```

---

## 🔍 Vérifications après redémarrage

### Vérifier que le conteneur tourne

```bash
docker ps | grep logviewr
```

### Vérifier le dossier de données

```bash
ls -la ./data
```

### Vérifier l'accès au dashboard

```bash
curl http://127.0.0.1:7500/api/health
```

---

## ⚠️ Notes importantes

1. **JWT_SECRET** : Après réinitialisation, tous les utilisateurs devront se reconnecter (les tokens JWT précédents seront invalides)

2. **Base de données** : Toutes les données (utilisateurs, plugins, configurations) seront perdues

3. **Backup** : Si vous voulez sauvegarder avant de tout effacer :
   ```bash
   # Sauvegarder le dossier de données
   tar czf logviewr_backup_$(date +%Y%m%d_%H%M%S).tar.gz ./data
   ```

