# Docker Production Troubleshooting

> 🇫🇷 [Lire en français](./TROUBLESHOOTING_PROD.fr.md)

## 🔴 WebSocket "Invalid frame header"

### Symptom
```
WebSocket connection to 'wss://logviewr.example.com/ws/logs' failed: Invalid frame header
[WS Client] Disconnected: 1006
```

### Cause
Nginx isn't configured to handle the WebSocket upgrade.

### Solution
See the full guide: `Docs/NGINX_WEBSOCKET_CONFIG.md`

**Minimal nginx configuration:**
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

**After the change:**
```bash
sudo nginx -t
sudo systemctl reload nginx
```

---

## 🔍 Docker Compose files

| File | Use | Network | Default port |
|------|-----|---------|--------------|
| `docker-compose.yml` | Recommended (registry image) | `network_mode: host` | `7500` (`PORT`) |
| `docker-compose.fail2ban.yml` | Legacy, same services | `network_mode: host` | `7500` (`PORT`) |
| `docker-compose.local.yml` | Local build for testing | `network_mode: host` | `5175` (`PORT`) |

**⚠️ Warning:** With `network_mode: host`, port mapping is ignored. The application listens directly on the host port set by `PORT`, so the reverse proxy must target `127.0.0.1:7500`.

---

## ✅ Verification checklist

- [ ] Nginx configured for WebSocket (see `Docs/NGINX_WEBSOCKET_CONFIG.md`)
- [ ] `location /ws/` block covers `/ws/logs` and `/ws/log-viewer`
- [ ] Container running: `docker ps | grep logviewr`
- [ ] No errors in the logs: `docker logs logviewr`
