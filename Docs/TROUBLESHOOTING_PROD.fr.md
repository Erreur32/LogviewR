# Dépannage Production Docker

> 🇬🇧 [Read in English](./TROUBLESHOOTING_PROD.md)

## 🔴 WebSocket "Invalid frame header"

### Symptôme
```
WebSocket connection to 'wss://logviewr.example.com/ws/logs' failed: Invalid frame header
[WS Client] Disconnected: 1006
```

### Cause
Nginx n'est pas configuré pour gérer l'upgrade WebSocket.

### Solution
Voir le guide complet : `Docs/NGINX_WEBSOCKET_CONFIG.fr.md`

**Configuration nginx minimale :**
```nginx
location /ws/ {
    proxy_pass http://127.0.0.1:7500;
    proxy_http_version 1.1;
    
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    
    proxy_read_timeout 86400;
    proxy_send_timeout 86400;
}
```

**Après modification :**
```bash
sudo nginx -t
sudo systemctl reload nginx
```

---

## 🔍 Fichiers Docker Compose

| Fichier | Usage | Réseau | Port par défaut |
|---------|-------|--------|-----------------|
| `docker-compose.yml` | Recommandé (image du registry) | `network_mode: host` | `7500` (`PORT`) |
| `docker-compose.fail2ban.yml` | Ancien fichier, mêmes services | `network_mode: host` | `7500` (`PORT`) |
| `docker-compose.local.yml` | Build local pour les tests | `network_mode: host` | `5175` (`PORT`) |

**⚠️ Attention :** Avec `network_mode: host`, le mapping de ports est ignoré. L'application écoute directement sur le port de l'hôte défini par `PORT` : le reverse proxy doit donc viser `127.0.0.1:7500`.

---

## ✅ Checklist de vérification

- [ ] Nginx configuré pour WebSocket (voir `Docs/NGINX_WEBSOCKET_CONFIG.fr.md`)
- [ ] Le bloc `location /ws/` couvre `/ws/logs` et `/ws/log-viewer`
- [ ] Conteneur démarré : `docker ps | grep logviewr`
- [ ] Aucune erreur dans les logs : `docker logs logviewr`

