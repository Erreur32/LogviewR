# Configuration Nginx pour WebSocket

> 🇬🇧 [Read in English](./NGINX_WEBSOCKET_CONFIG.md)

## 🐛 Problème

Derrière un reverse proxy nginx, les connexions WebSocket échouent avec l'erreur « Invalid frame header », car par défaut nginx ne transmet pas les headers `Upgrade` et `Connection` nécessaires à la négociation WebSocket.

## ✅ Solution

### 1. Bloc principal `location /`

```nginx
location / {
    proxy_pass http://127.0.0.1:7500;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

### 2. Bloc dédié `location /ws/` (obligatoire)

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
}
```

**Headers essentiels** :
- `proxy_set_header Upgrade $http_upgrade;` : transmet le header `Upgrade` qui demande le changement de protocole
- `proxy_set_header Connection "upgrade";` : transmet le header `Connection: upgrade`
- `proxy_read_timeout 86400;` : garde la connexion WebSocket ouverte (24 h)

## 📋 Exemple complet : `logviewr.example.com`

```nginx
server {
    listen 443 ssl http2;
    server_name logviewr.example.com;

    ssl_certificate /etc/letsencrypt/live/logviewr.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/logviewr.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:7500;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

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
    }

    listen 80;
    if ($scheme = http) {
        return 301 https://$host$request_uri;
    }
}
```

## 🔍 Vérification

### 1. Tester la configuration nginx

```bash
nginx -t
```

### 2. Recharger nginx

```bash
systemctl reload nginx
# ou
service nginx reload
```

### 3. Vérifier que le WebSocket se connecte

Ouvrez la console du navigateur (F12) et vérifiez :
```
WebSocket connection to 'wss://logviewr.example.com/ws/logs' (et /ws/log-viewer) : doit être « open », pas « Invalid frame header »
```

### 4. Consulter les logs nginx

```bash
tail -f /var/log/nginx/error.log
```

## ⚠️ Notes importantes

1. **`proxy_http_version 1.1` est obligatoire** : WebSocket exige HTTP/1.1 (pas 1.0)
2. **Un bloc dédié `location /ws/` est obligatoire** : les headers ne peuvent pas être appliqués de façon conditionnelle dans un seul bloc `location /`
3. **`proxy_read_timeout`** : à ajuster selon la durée pendant laquelle les connexions WebSocket inactives doivent rester ouvertes
4. Si vous utilisez **Cloudflare** ou un autre CDN devant nginx, vérifiez que le support WebSocket y est aussi activé
