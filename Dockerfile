# ===========================================
# LogviewR - Node 22 Alpine (OPTIMIZED MULTI-STAGE)
# ===========================================

# ---------- Stage 1 : Build (avec outils de build) ----------
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder

WORKDIR /app

# 🔴 Outils de build OBLIGATOIRES pour compiler better-sqlite3 et autres modules natifs
# Ces outils seront supprimés dans l'image finale
RUN apk add --no-cache python3 make g++

# Install all dependencies (including devDependencies) to compile native modules
# devDependencies are removed in the final image (see npm prune --production below)
COPY package*.json ./
RUN NO_UPDATE_NOTIFIER=1 npm ci --loglevel=error --no-fund

# Copier le code source et builder
COPY . .
RUN npm run build

# Préparer node_modules de production (sans devDependencies mais avec binaires compilés)
# On garde les binaires compilés de better-sqlite3 et on supprime seulement les devDependencies
# npm prune --production supprime les devDependencies mais garde les binaires compilés
RUN npm prune --production && npm cache clean --force


# ---------- Stage 2 : Runtime (image finale légère) ----------
FROM node:22-alpine

WORKDIR /app

# 🎯 Outils RUNTIME uniquement (pas d'outils de build)
# su-exec    : nécessaire pour l'entrypoint script (switch root → node)
# fail2ban   : fournit fail2ban-client pour communiquer avec le daemon via socket
# iptables   : lecture des règles pare-feu (onglet IPTables — nécessite cap_add: NET_ADMIN)
# ipset      : lecture des sets d'IPs (onglet IPSet — nécessite cap_add: NET_ADMIN)
# nftables   : lecture des règles nftables (onglet NFTables — nécessite cap_add: NET_ADMIN)
# tzdata     : nécessaire pour que TZ=Europe/Paris (etc.) soit honoré ; sans ça Alpine ne connaît qu'UTC
#              et les timestamps des logs (écrits en heure locale par Apache/Nginx) sont décalés
# apk upgrade zlib : security fix not yet in the node:22-alpine base layer (1.3.2-r1, SNYK-ALPINE324-ZLIB-20541555)
RUN apk add --no-cache su-exec iptables ipset nftables sudo fail2ban tzdata \
    && apk upgrade --no-cache zlib
# The node user may run network tools as root (the host kernel's nf_tables backend requires
# UID 0 even with NET_ADMIN), but only through logviewr-net: a root-owned wrapper that lets
# through the commands LogviewR uses and refuses iptables --modprobe, ipset -file, nft -f
# (each of them would give a root shell or root file access).
COPY docker/logviewr-net /usr/local/sbin/logviewr-net
RUN chown root:root /usr/local/sbin/logviewr-net && chmod 0755 /usr/local/sbin/logviewr-net \
    && echo "node ALL=(root) NOPASSWD: /usr/local/sbin/logviewr-net" > /etc/sudoers.d/logviewr-nettools \
    && chmod 0440 /etc/sudoers.d/logviewr-nettools

# Créer le répertoire data avec les bonnes permissions
# Only data/ (database, backups) and config/ (exported logviewr.conf) are writable by node:
# the application code stays root-owned, so a compromised process cannot rewrite it.
RUN mkdir -p /app/data /app/config && chown node:node /app/data /app/config

# 🔒 Retirer npm/npx/corepack de l'image finale : inutilisés au runtime (CMD lance tsx
# directement) et npm embarque ses propres dépendances (tar, sigstore, brace-expansion)
# régulièrement signalées comme vulnérables par les scans de sécurité.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/lib/node_modules/corepack

# Créer les répertoires de montage pour les volumes host (évite les erreurs de montage)
# Ces répertoires seront montés par docker-compose avec les volumes du host
RUN mkdir -p /host/logs /host/proc /host/sys /host/etc /host/usr/bin

# Copier l'entrypoint script (nécessite su-exec)
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

# Entrypoint pour corriger les permissions au démarrage
ENTRYPOINT ["/app/docker-entrypoint.sh"]

# 🎯 Copier node_modules compilés depuis le stage build (binaires natifs déjà compilés)
# Cela évite de recompiler better-sqlite3 dans l'image finale
# Les binaires sont compilés pour l'architecture cible dans le stage build
COPY --from=builder /app/node_modules ./node_modules

# Copier package.json pour référence (nécessaire pour certaines dépendances)
COPY package*.json ./

# Frontend buildé
COPY --from=builder /app/dist ./dist

# Backend TypeScript (exécuté par tsx)
COPY --from=builder /app/server ./server
COPY --from=builder /app/tsconfig.json ./

# CHANGELOG.md for Administration > Info tab (GET /api/info/changelog)
COPY --from=builder /app/CHANGELOG.md ./

ENV NODE_ENV=production
ENV PORT=3000

# Healthcheck avec wget (déjà présent dans Alpine de base)
HEALTHCHECK --interval=30s --timeout=10s --retries=3 \
 CMD wget -q --spider http://127.0.0.1:${PORT}/api/health || exit 1

EXPOSE 3000

# TS runtime (tsx exécute les fichiers TypeScript directement)
CMD ["node_modules/.bin/tsx", "server/index.ts"]
