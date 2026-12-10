# HOST_ROOT_PATH - Documentation

> 🇫🇷 [Lire en français](./HOST_ROOT_PATH.fr.md)

## 📋 Usage

The `HOST_ROOT_PATH` environment variable is used to access the host system's files when LogviewR runs inside a Docker container.

## 🎯 Use cases

### 1. OS detection (`OSDetector.ts`)
- Reads `/host/etc/os-release` to detect the host's OS type
- Used to determine default log paths (Debian vs RedHat vs Arch, etc.)
- **Requires**: `/:/host:ro` mount in docker-compose

### 2. System metrics (`systemServer.ts`)
- Reads host metrics (disks, hostname, uptime)
- Uses `/host/proc`, `/host/sys` for system statistics
- **Requires**: `/:/host:ro` mount or specific mounts (`/proc:/host/proc:ro`, `/sys:/host/sys:ro`)

### 3. Log access (`HostSystemLogPlugin.ts`)
- Accesses host logs via `/host/logs`, a symlink to `/host/var/log` created by `docker-entrypoint.sh` (falls back to `/host/var/log` directly)
- **Requires**: `/:/host:ro` mount (no separate `/var/log` mount needed)

## 📦 Configuration in docker-compose

### Production (`docker-compose.yml`, same in `docker-compose.fail2ban.yml`)
```yaml
environment:
  HOST_ROOT_PATH: ${HOST_ROOT_PATH:-/host}

volumes:
  - /:/host:ro                    # ✅ Mounted - host OS detection works
  - /proc:/host/proc:ro
  - /sys:/host/sys:ro
```
**Result**: Host OS detection ✅

### Local build (`docker-compose.local.yml`)
Builds the image locally for testing (container `logviewr-local`, port `5175`) with the same host mounts as production.
```yaml
environment:
  HOST_ROOT_PATH: ${HOST_ROOT_PATH:-/host}

volumes:
  - /:/host:ro                    # ✅ Mounted - host OS detection works
  - /proc:/host/proc:ro
  - /sys:/host/sys:ro
```
**Result**: Host OS detection ✅

## ❓ Should HOST_ROOT_PATH be kept?

### ✅ YES, keep the variable

**Reasons**:
1. **Production**: The `/:/host:ro` mount is present → host OS detection works
2. **Existing code**: The code uses `HOST_ROOT_PATH` in several places
3. **Flexibility**: Allows changing the path if needed
4. **System metrics**: Used to read host metrics

### ⚠️ Impact if HOST_ROOT_PATH is removed

If the environment variable is removed:
- The code falls back to the default value `/host`
- If `/:/host:ro` isn't mounted → OS detection uses the container's `/etc/os-release` (Alpine)
- System metrics won't work correctly

## 🔧 Recommendation

**Keep `HOST_ROOT_PATH` in all docker-compose files** because:
- ✅ Required for OS detection in production
- ✅ Used for system metrics
- ✅ The default value `/host` works when the mount is present
- ✅ No issue if the mount isn't present (falls back to the container's `/etc/os-release`)

## 📝 Note on docker-compose.local.yml

`docker-compose.local.yml` mounts `/:/host:ro` like production, so host OS detection also works with a local build. In a custom compose file without that mount:
- OS detection uses the Alpine container's `/etc/os-release`
- System metrics and host logs are not available
