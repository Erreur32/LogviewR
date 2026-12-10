# Full Docker Production Reset

> 🇫🇷 [Lire en français](./RESET_DOCKER_PROD.fr.md)

## 🔄 Procedure to start from scratch

### 1. Stop and remove the container

```bash
docker compose down
```

### 2. Remove the data directory (erases all data)

⚠️ **WARNING**: This command deletes **ALL** data:
- SQLite database (`dashboard.db`)
- All saved configuration

The data lives in `./data` (bind mount in `docker-compose.yml`), next to the compose file:

Back it up first (it cannot be undone):

```bash
tar czf logviewr_backup_$(date +%Y%m%d_%H%M%S).tar.gz ./data
rm -rf ./data
```

### 3. Pull the latest image from the registry

```bash
docker compose pull
```

### 4. Check the configuration

Make sure you have a `.env` file (optional but recommended):

```bash
# Create a .env file with your variables
cat > .env << EOF
PORT=7500
JWT_SECRET=$(openssl rand -base64 32)
EOF
```

**Important**: Generate a new secure `JWT_SECRET` for production!

### 5. Restart Docker

```bash
docker compose up -d
```

### 6. Check the logs

```bash
docker logs -f logviewr
```

---

## 📋 Full commands (copy-paste)

```bash
# 1. Stop, back up the data, then remove it
docker compose down
tar czf logviewr_backup_$(date +%Y%m%d_%H%M%S).tar.gz ./data
rm -rf ./data

# 2. Pull the latest image
docker compose pull

# 3. (Optional) Create/edit the .env file
nano .env  # or your preferred editor

# 4. Restart
docker compose up -d

# 5. Watch the logs
docker logs -f logviewr
```

---

## 🔍 Post-restart checks

### Check that the container is running

```bash
docker ps | grep logviewr
```

### Check the data directory

```bash
ls -la ./data
```

### Check dashboard access

```bash
curl http://127.0.0.1:7500/api/health
```

---

## ⚠️ Important notes

1. **JWT_SECRET**: After a reset, all users will need to log in again (previous JWT tokens will be invalid)

2. **Database**: All data (users, plugins, configuration) will be lost

3. **Backup**: If you want to back up before wiping everything:
   ```bash
   # Back up the data directory
   tar czf logviewr_backup_$(date +%Y%m%d_%H%M%S).tar.gz ./data
   ```
