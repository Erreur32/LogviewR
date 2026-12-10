import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { requireHttps } from './middleware/requireHttps.js';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import fsSync from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config, getPublicUrl } from './config.js';
import { AppConfigRepository } from './database/models/AppConfig.js';
import { errorHandler } from './middleware/errorHandler.js';
// import { connectionWebSocket } from './services/connectionWebSocket.js'; // Removed: Freebox-specific WebSocket
import { logsWebSocket } from './services/logsWebSocket.js';
import { logViewerWebSocket } from './services/logViewerWebSocket.js';

// Database
import { initializeDatabase, closeDatabase, checkpointWAL } from './database/connection.js';
import { UserRepository } from './database/models/User.js';
import { authService } from './services/authService.js';

// Plugins
import { pluginManager } from './services/pluginManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Routes
import usersRoutes from './routes/users.js';
import pluginsRoutes from './routes/plugins.js';
import systemRoutes from './routes/system.js';
import systemServerRoutes from './routes/systemServer.js';
import configRoutes from './routes/config.js';
import metricsRoutes from './routes/metrics.js';
import apiDocsRoutes from './routes/api-docs.js';
import securityRoutes from './routes/security.js';
import logViewerRoutes from './routes/log-viewer.js';
import settingsRoutes from './routes/settings.js';
import mcpRoutes from './routes/mcp.js';
import mcpHttpTransport from './mcp/httpTransport.js';
import { isMcpHttpEnabled, getMcpHttpAllowedIps } from './mcp/mcpConfig.js';
import { securityNotificationService } from './services/securityNotificationService.js';
import { logger } from './utils/logger.js';
import { logBuffer } from './utils/logBuffer.js';

// Initialize database
logger.info('Server', 'Initializing database...');
initializeDatabase();

// Initialize database performance configuration (after schema is ready)
import { initializeDatabaseConfig } from './database/dbConfig.js';
initializeDatabaseConfig();


// Reload logger config after database is initialized
logger.reloadConfig();

// Check if users exist (first user will be created via registration modal)
async function checkUsers() {
    const users = UserRepository.findAll();
    if (users.length === 0) {
        logger.info('Server', 'No users found. First user will be created via registration modal.');
        logger.info('Server', 'The first registered user will automatically be granted admin role.');
    } else {
        logger.info('Server', `Found ${users.length} user(s) in database`);
    }
}
checkUsers();

// Initialize plugins
async function initializePlugins() {
    logger.info('Server', 'Initializing plugins...');
    try {
        await pluginManager.initializeAllPlugins();
        logger.success('Server', 'All plugins initialized');
    } catch (error) {
        logger.error('Server', 'Failed to initialize plugins:', error);
    }
}

// Initialize plugins (no automatic config file sync)
initializePlugins();

const app = express();

// Trust proxy - Required for correct IP detection in Docker/reverse proxy environments
// This allows Express to use X-Forwarded-For and X-Real-IP headers
app.set('trust proxy', true);

// Middleware - CORS Configuration
// Get CORS config from database, fallback to defaults
function getCorsConfig() {
  try {
    const corsConfigJson = AppConfigRepository.get('cors_config');
    if (corsConfigJson) {
      const corsConfig = JSON.parse(corsConfigJson);
      
      // Process allowedOrigins - convert regex strings to RegExp objects
      // Default to false (same-origin) if no allowedOrigins configured — never default to true (wildcard)
      let origin: boolean | string[] | RegExp[] = corsConfig.allowedOrigins || false;
      if (Array.isArray(origin)) {
        const processedOrigin: (string | RegExp)[] = (origin as string[]).map((o: string): string | RegExp => {
          // Check if it's a regex pattern (starts and ends with /)
          if (typeof o === 'string' && o.startsWith('/') && o.endsWith('/')) {
            try {
              const pattern = o.slice(1, -1); // Remove leading and trailing /
              return new RegExp(pattern);
            } catch {
              return o; // If regex is invalid, return as string
            }
          }
          return o;
        });
        // Check if all are strings or all are RegExp
        const allStrings = processedOrigin.every(item => typeof item === 'string');
        const allRegExp = processedOrigin.every(item => item instanceof RegExp);
        if (allStrings) {
          origin = processedOrigin as string[];
        } else if (allRegExp) {
          origin = processedOrigin as RegExp[];
        } else {
          // Mixed types - keep as is (will be treated as string[] | RegExp[])
          origin = processedOrigin as string[] | RegExp[];
        }
      }
      
      // '*' (any origin) is not accepted: list the origins that need the API instead. A
      // self-hosted dashboard never needs every website on the Internet to call it.
      const rawOrigins: unknown = corsConfig.allowedOrigins;
      if (rawOrigins === '*' || (Array.isArray(rawOrigins) && rawOrigins.includes('*'))) {
        logger.warn('Server', "CORS: '*' is ignored, list the allowed origins explicitly (same-origin only for now)");
        if (Array.isArray(origin)) origin = (origin as (string | RegExp)[]).filter((o) => o !== '*') as string[];
        else origin = false;
      }
      return {
        origin,
        credentials: corsConfig.allowCredentials ?? true,
        methods: corsConfig.allowedMethods || ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
        allowedHeaders: corsConfig.allowedHeaders || ['Content-Type', 'Authorization', 'X-Requested-With']
      };
    }
  } catch (error) {
    logger.warn('Server', 'Failed to parse CORS config from database, using defaults:', error);
  }
  
  // Default CORS configuration
  // In production the frontend is served from the same Express instance → same-origin, no CORS needed.
  // Set CORS_ORIGIN env var to allow a specific external origin (e.g. separate frontend deployment).
  const corsOrigin = process.env.NODE_ENV === 'production'
    ? (process.env.CORS_ORIGIN || false)  // false = same-origin only; override with CORS_ORIGIN env var
    : [
        'http://localhost:3000',
        'http://localhost:5175',
        /^http:\/\/192\.168\.\d+\.\d+:5175$/,  // Allow any 192.168.x.x:5175
        /^http:\/\/192\.168\.\d+\.\d+:3000$/,  // Allow any 192.168.x.x:3000
        /^http:\/\/127\.0\.0\.1:\d+$/           // Allow 127.0.0.1 with any port
      ];
  
  return {
    origin: corsOrigin,
    credentials: true
  };
}

app.use(cors(getCorsConfig()));

// REQUIRE_HTTPS=true: refuse plain HTTP (see middleware/requireHttps.ts)
app.use(requireHttps);

// Security headers — applied to every response
app.use((_req, res, next) => {
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    // HSTS — instruct browsers to always use HTTPS (effective behind TLS-terminating reverse proxy)
    if (process.env.NODE_ENV === 'production') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    // CSP: Leaflet tiles, GitHub API (About page) and WebSocket connections. No inline script:
    // the built index.html only loads bundled modules, so an injected <script> cannot run.
    // (way.myoueb.fr, the removed analytics script, is gone too.)
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://services.arcgisonline.com https://*.tile.openstreetmap.org; connect-src 'self' ws: wss: https://api.github.com; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
    next();
});

app.use(express.json({ limit: '10mb' }));

// Metrics middleware (track all API requests)
import { metricsMiddleware } from './middleware/metricsMiddleware.js';
app.use(metricsMiddleware);

// Request logging (only in debug mode)
app.use((req, _res, next) => {
  logger.debug('HTTP', `${req.method} ${req.path}`);
  next();
});

// API Routes
// New routes (users, plugins, logs)
import logsRoutes from './routes/logs.js';
import updatesRoutes from './routes/updates.js';
import debugRoutes from './routes/debug.js';
// import latencyMonitoringRoutes from './routes/latency-monitoring.js'; // Removed: Latency monitoring system
import databaseRoutes from './routes/database.js';
import infoRoutes from './routes/info.js';
import notificationsRoutes from './routes/notifications.js';
import ipLookupRoutes from './routes/ipLookup.js';
import faviconRoutes from './routes/favicon.js';
import banviewrRoutes from './routes/banviewr.js';
// Initialize database purge service (loads configs from database)
import { initializePurgeService } from './services/databasePurgeService.js';
import { mqttService } from './services/MqttService.js';
import { logAnalyticsRollupService } from './services/logAnalyticsRollupService.js';

// Initialize database purge service (after database is initialized and routes are imported)
initializePurgeService();

// Initialize MQTT service (starts if enabled in config)
mqttService.initialize().catch(err => logger.error('Server', 'MQTT init failed:', err));

// Start daily log-analytics rollup (persists count/unique IPs/bytes/status groups per day,
// independent of raw log file retention)
logAnalyticsRollupService.start();

app.use('/api/users', usersRoutes);
app.use('/api/plugins', pluginsRoutes);

// Mount plugin-specific routes (plugins that implement getRoutes())
// Each plugin's routes are mounted at /api/plugins/{pluginId}/
for (const plugin of pluginManager.getAllPlugins()) {
    if (typeof plugin.getRoutes === 'function') {
        app.use(`/api/plugins/${plugin.getId()}`, plugin.getRoutes());
        logger.debug('Server', `Mounted routes for plugin: ${plugin.getId()}`);
    }
}
app.use('/api/logs', logsRoutes);
app.use('/api/config', configRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/docs', apiDocsRoutes);
// app.use('/api/latency-monitoring', latencyMonitoringRoutes); // Removed: Latency monitoring system
app.use('/api/database', databaseRoutes);
app.use('/api/info', infoRoutes);
// Note: systemRoutes contains /general and /security routes (non-Freebox)
// systemServerRoutes contains system metrics routes
app.use('/api/system', systemRoutes);
app.use('/api/system', systemServerRoutes);
// app.use('/api/connection', connectionRoutes); // Removed: Freebox-specific routes
app.use('/api/settings', settingsRoutes);
app.use('/api/mcp', mcpRoutes);
// Remote HTTP MCP transport, off by default (mcp_http_enabled), gated by requireMcpToken inside the router.
// Not a /api/* route: it speaks MCP's own JSON-RPC 2.0 wire format, not LogviewR's { success, result } envelope.
app.use('/mcp', mcpHttpTransport);
if (isMcpHttpEnabled() && getMcpHttpAllowedIps().length === 0) {
    logger.warn('Server', 'MCP HTTP remote access is enabled with no IP allowlist configured: /mcp only accepts loopback and private LAN ranges. Set MCP_HTTP_ALLOWED_IPS or Settings > MCP to restrict further, and always terminate TLS at a reverse proxy before exposing /mcp beyond localhost.');
}
app.use('/api/notifications', notificationsRoutes);
app.use('/api/updates', updatesRoutes);
app.use('/api/debug', debugRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/log-viewer', logViewerRoutes);
app.use('/api/ip', ipLookupRoutes);
app.use('/api/favicon', faviconRoutes);
app.use('/api/banviewr', banviewrRoutes);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Serve static files from dist folder (production build only)
// IMPORTANT: Must be BEFORE error handler for SPA fallback to work
if (process.env.NODE_ENV === 'production') {
  const distPath = path.join(__dirname, '..', 'dist');
  app.use(express.static(distPath));

  // SPA fallback - serve index.html for all non-API routes
  // Express 5 requires named wildcards, use middleware instead for compatibility
  app.use((req, res, next) => {
    // Skip API routes
    if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Error handler - must be AFTER static files and SPA fallback
app.use(errorHandler);

// Create HTTP server (needed for WebSocket)
const server = http.createServer(app);

// Log upgrade requests for debugging (only in verbose mode to reduce noise)
if (process.env.DEBUG_UPGRADE === 'true') {
server.on('upgrade', (_request, _socket, _head) => {
  logger.debug('HTTP', 'Upgrade request received');
});
}

// Initialize WebSocket servers
// connectionWebSocket.init(server); // Removed: Freebox-specific WebSocket
logsWebSocket.init(server);
logViewerWebSocket.init(server);

// Helper function to get network IP address
function getNetworkIP(): string | null {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      // Skip internal (loopback) and non-IPv4 addresses
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return null;
}

// Helper function to get host machine IP address when running in Docker
// First tries environment variable HOST_IP, then attempts to read from host filesystem
function getHostMachineIP(): string | null {
  // First priority: environment variable (most reliable)
  if (process.env.HOST_IP) {
    return process.env.HOST_IP;
  }
  
  // Second priority: try to read from host network interfaces
  const HOST_ROOT_PATH = process.env.HOST_ROOT_PATH || '/host';
  const routePath = path.join(HOST_ROOT_PATH, 'proc', 'net', 'route');
  
  try {
    // Method 1: Try to read IP addresses from /host/proc/net/route
    // Parse the route file to find the default gateway interface, then try to get its IP
    if (fsSync.existsSync(routePath)) {
      try {
        const routeContent = fsSync.readFileSync(routePath, 'utf8');
        const lines = routeContent.split('\n').filter(line => line.trim());
        
        // Find the default route (destination 00000000) to identify the main interface
        let defaultInterface: string | null = null;
        for (let i = 1; i < lines.length; i++) {
          const parts = lines[i].trim().split(/\s+/);
          if (parts.length >= 2) {
            const ifaceName = parts[0];
            const destination = parts[1];
            
            // Look for default route
            if (destination === '00000000') {
              // Skip virtual interfaces
              if (!ifaceName.startsWith('lo') && 
                  !ifaceName.startsWith('docker') && 
                  !ifaceName.startsWith('veth') &&
                  !ifaceName.startsWith('br-') &&
                  !ifaceName.startsWith('virbr')) {
                defaultInterface = ifaceName;
                break;
              }
            }
          }
        }
        
        // If we found a default interface, try to get its IP from network config files
        // or from /host/proc/net/if_inet6 for IPv6
        if (defaultInterface) {
          const ifacePath = path.join(HOST_ROOT_PATH, 'sys', 'class', 'net', defaultInterface);
          const operstatePath = path.join(ifacePath, 'operstate');
          
          // Check if interface is up
          if (fsSync.existsSync(operstatePath)) {
            const operstate = fsSync.readFileSync(operstatePath, 'utf8').trim();
            if (operstate === 'up') {
              // Try to read IPv6 address from /host/proc/net/if_inet6
              const inet6Path = path.join(HOST_ROOT_PATH, 'proc', 'net', 'if_inet6');
              if (fsSync.existsSync(inet6Path)) {
                try {
                  const inet6Content = fsSync.readFileSync(inet6Path, 'utf8');
                  const inet6Lines = inet6Content.split('\n').filter(line => line.trim());
                  
                  for (const line of inet6Lines) {
                    const parts = line.trim().split(/\s+/);
                    if (parts.length >= 6 && parts[5] === defaultInterface) {
                      // Found IPv6 address for this interface
                      // Convert from hex format to IPv6 address
                      const ipv6Hex = parts[0];
                      // Skip link-local addresses (fe80::)
                      if (!ipv6Hex.startsWith('fe80')) {
                        // Parse IPv6 hex to readable format (simplified)
                        // For now, we'll skip IPv6 and focus on IPv4
                      }
                    }
                  }
                } catch {
                  // Continue to next method
                }
              }
            }
          }
        }
      } catch (error) {
        // Continue to next method if route parsing fails
      }
    }
    
    // Method 2: Try to get IP from Docker gateway as a fallback
    // The Docker gateway IP (e.g., 172.17.0.1) is not the host's real IP,
    // but it's better than showing the container IP (172.18.0.2)
    // We can get this from the default route gateway
    // Reuse routePath declared at function level
    if (fsSync.existsSync(routePath)) {
      try {
        const routeContent = fsSync.readFileSync(routePath, 'utf8');
        const lines = routeContent.split('\n').filter(line => line.trim());
        
        for (let i = 1; i < lines.length; i++) {
          const parts = lines[i].trim().split(/\s+/);
          if (parts.length >= 3) {
            const destination = parts[1];
            const gateway = parts[2];
            
            // Look for default route (destination 00000000)
            if (destination === '00000000' && gateway !== '00000000') {
              // Convert gateway from hex to IP address
              // Format: hex string like "0101A8C0" -> "192.168.1.1"
              const gatewayHex = gateway;
              if (gatewayHex.length === 8) {
                const octet1 = Number.parseInt(gatewayHex.substring(6, 8), 16);
                const octet2 = Number.parseInt(gatewayHex.substring(4, 6), 16);
                const octet3 = Number.parseInt(gatewayHex.substring(2, 4), 16);
                const octet4 = Number.parseInt(gatewayHex.substring(0, 2), 16);
                const gatewayIP = `${octet1}.${octet2}.${octet3}.${octet4}`;
                
                // Return gateway IP (Docker bridge IP, e.g., 172.17.0.1)
                // This is not the host's real IP, but better than container IP
                return gatewayIP;
              }
            }
          }
        }
      } catch {
        // Fallback to null
      }
    }
    
  } catch (error) {
    // Fallback to null
  }
  
  // Return null to use container IP as fallback
  // Note: The most reliable way is to set HOST_IP environment variable in docker-compose.yml
  return null;
}

// Notify at startup when JWT_SECRET is too short (an unset one is replaced by a random stored secret)
if (authService.isJwtSecretWeak()) {
  securityNotificationService.notifyJwtSecretWarning().catch(err => {
    logger.error('Security', 'Failed to send JWT secret warning notification:', err);
  });
}

// Helper function to detect if running in Docker
const isDocker = (): boolean => {
  try {
    // Check /proc/self/cgroup (Linux)
    const cgroup = fsSync.readFileSync('/proc/self/cgroup', 'utf8');
    if (cgroup.includes('docker') || cgroup.includes('containerd')) {
      return true;
    }
  } catch {
    // Not Linux or file doesn't exist
  }
  
  // Check environment variable
  if (process.env.DOCKER === 'true' || process.env.DOCKER_CONTAINER === 'true') {
    return true;
  }
  
  // Check for .dockerenv file
  try {
    fsSync.accessSync('/.dockerenv');
    return true;
  } catch {
    return false;
  }
};

// Start server
const port = config.port;
const host = '0.0.0.0'; // Bind to all interfaces for Docker compatibility
server.listen(port, host, () => {
  // Determine environment type
  const isProduction = process.env.NODE_ENV === 'production';
  const isDockerEnv = isDocker();
  const isNpmDev = !isProduction && !isDockerEnv;
  const isDockerDev = !isProduction && isDockerEnv;
  const isDockerProd = isProduction && isDockerEnv;
  
  // Get container name - try multiple methods
  let containerName = 'LogviewR';
  if (isDockerEnv) {
    // Try environment variable first
    if (process.env.CONTAINER_NAME) {
      containerName = process.env.CONTAINER_NAME;
    } else {
      // Try to get from Docker hostname (container name)
      const hostname = os.hostname();
      // If hostname looks like a container ID (12 hex chars), try to get real container name
      if (hostname && hostname.length === 12 && /^[a-f0-9]+$/.test(hostname)) {
        // It's a container ID, use a default name based on environment
        containerName = isDockerDev ? 'LogviewR-dev' : 'LogviewR';
      } else {
        // Use hostname as container name
        containerName = hostname;
      }
    }
  } else if (isNpmDev) {
    containerName = 'NPM DEV';
  }
  
  // Get host machine IP (for Docker): use HOST_IP env so the banner shows the real host IP (e.g. 192.168.32.150).
  // Without HOST_IP, getHostMachineIP() may return the Docker gateway (e.g. 192.168.48.1), which is not the URL to open in a browser.
  const hostIP = isDockerEnv ? getHostMachineIP() : null;
  const containerIP = getNetworkIP();
  const displayIP = hostIP || containerIP || 'localhost';

  if (isDockerEnv && !hostIP) {
    logger.info(
      'Server',
      'Pour afficher l\'IP de la machine host dans le bandeau (ex: 192.168.32.150), définissez HOST_IP dans votre fichier .env (ex: HOST_IP=192.168.32.150).'
    );
  }
  
  let frontendWebUrl: string;
  let frontendLocalUrl: string;
  let apiUrl: string;
  let wsUrl: string;
  
  if (isProduction) {
    // Production mode (Docker): check for configured domain first, then use host IP
    // network_mode: host serves on PORT; DASHBOARD_PORT only matters with a bridge `ports:` mapping
    const dashboardPort = process.env.DASHBOARD_PORT || String(config.port);
    const publicUrl = getPublicUrl();
    
    if (publicUrl) {
      // Domain configured: use it for all URLs
      frontendWebUrl = publicUrl;
      frontendLocalUrl = publicUrl;
      apiUrl = publicUrl;
      wsUrl = publicUrl.replace(/^http/, 'ws') + '/ws/log-viewer';
    } else if (hostIP) {
      // No domain configured: use host IP
      frontendWebUrl = `http://${hostIP}:${dashboardPort}`;
      frontendLocalUrl = frontendWebUrl;
      apiUrl = `http://${hostIP}:${dashboardPort}`;
      wsUrl = `ws://${hostIP}:${dashboardPort}/ws/log-viewer`;
    } else {
      // Fallback: use container IP or localhost
      const fallbackIP = containerIP || 'localhost';
      frontendWebUrl = `http://${fallbackIP}:${dashboardPort}`;
      frontendLocalUrl = frontendWebUrl;
      apiUrl = `http://${fallbackIP}:${dashboardPort}`;
      wsUrl = `ws://${fallbackIP}:${dashboardPort}/ws/log-viewer`;
    }
  } else if (isDockerDev) {
    // Docker dev mode: host ports of the Vite client (same default as vite.config.ts) and of the API
    const dashboardPort = process.env.DASHBOARD_PORT || process.env.VITE_PORT || '5175';
    const serverPort = process.env.SERVER_PORT || String(config.port);
    const networkIP = getNetworkIP();
    
    if (hostIP) {
      frontendWebUrl = `http://${hostIP}:${dashboardPort}`;
      frontendLocalUrl = `http://localhost:${dashboardPort}`;
      apiUrl = `http://${hostIP}:${serverPort}`;
      wsUrl = `ws://${hostIP}:${serverPort}/ws/log-viewer`;
    } else if (networkIP) {
      frontendWebUrl = `http://${networkIP}:${dashboardPort}`;
      frontendLocalUrl = `http://localhost:${dashboardPort}`;
      apiUrl = `http://${networkIP}:${serverPort}`;
      wsUrl = `ws://${networkIP}:${serverPort}/ws/log-viewer`;
    } else {
      frontendWebUrl = `http://localhost:${dashboardPort}`;
      frontendLocalUrl = frontendWebUrl;
      apiUrl = `http://localhost:${serverPort}`;
      wsUrl = `ws://localhost:${serverPort}/ws/log-viewer`;
    }
  } else {
    // NPM dev mode: frontend is on Vite dev server, backend on configured port
    // Use environment variables if set, otherwise defaults
    // IMPORTANT: Use config.port (actual server port) not SERVER_PORT env var for display
    const vitePort = process.env.VITE_PORT || '5175';
    const actualServerPort = port.toString(); // Use the actual port the server is listening on
    const networkIP = getNetworkIP();
    
    frontendLocalUrl = `http://localhost:${vitePort}`;
    frontendWebUrl = networkIP ? `http://${networkIP}:${vitePort}` : frontendLocalUrl;
    apiUrl = `http://localhost:${actualServerPort}`;
    wsUrl = `ws://localhost:${actualServerPort}/ws/log-viewer`;
  }
  
  // ANSI color codes for terminal output
  const colors = {
    reset: '\x1b[0m',
    bright: '\x1b[1m',
    dim: '\x1b[2m',
    cyan: '\x1b[36m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    magenta: '\x1b[35m',
    white: '\x1b[37m',
    bgCyan: '\x1b[46m',
    bgBlue: '\x1b[44m',
  };

  // Helper function to calculate visible length (ignoring ANSI codes)
  // Emojis are counted as 2 characters in most terminals
  const visibleLength = (str: string): number => {
    // Remove ANSI escape codes
    const ansiRegex = /\x1b\[[0-9;]*m/g;
    let cleaned = str.replaceAll(ansiRegex, '');
    // Count emojis as 2 characters (they typically take 2 character positions in terminal)
    const emojiRegex = /[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/gu;
    const emojiMatches = cleaned.match(emojiRegex);
    const emojiCount = emojiMatches ? emojiMatches.length : 0;
    // Remove emojis from length calculation and add them back as 2 chars each
    const withoutEmojis = cleaned.replaceAll(emojiRegex, '');
    return withoutEmojis.length + (emojiCount * 2);
  };

  // Read app version from package.json
  let appVersion = '0.17.11'; // Default fallback
  try {
    const packageJsonPath = path.join(__dirname, '..', 'package.json');
    const packageJson = JSON.parse(fsSync.readFileSync(packageJsonPath, 'utf8'));
    appVersion = packageJson.version || appVersion;
  } catch (error) {
    // If package.json can't be read, use default version
    console.warn('[Server] Could not read package.json version, using default');
  }

  // Calculate content widths for all lines
  const title = 'LogviewR Backend Server';
  const subtitle = 'Log Viewer Dashboard';
  
  // Determine version label based on environment
  let versionLabel: string;
  if (isNpmDev) {
    versionLabel = `NPM DEV v${appVersion}`;
  } else if (isDockerDev) {
    versionLabel = `Docker DEV v${appVersion}`;
  } else if (isDockerProd) {
    versionLabel = `Version v${appVersion}`;
  } else {
    versionLabel = `DEV v${appVersion}`;
  }
  
  const containerLabel = `📦 Container:            ${containerName}`;
  
  // Align URLs with consistent spacing
  const maxLabelLength = Math.max(
    'Frontend WEB'.length,
    'Frontend Local'.length,
    'Backend API'.length,
    'WebSocket'.length
  );
  
  const padLabel = (label: string): string => {
    return label.padEnd(maxLabelLength);
  };
  
  const contentLines = [
    containerLabel,
    `  🌐 ${padLabel('Frontend WEB')}: ${frontendWebUrl}`,
    `  💻 ${padLabel('Frontend Local')}: ${frontendLocalUrl}`,
    `  🔌 ${padLabel('Backend API')}: ${apiUrl}/api/health`,
    `  🔗 ${padLabel('WebSocket')}: ${wsUrl}`,
    `  Features:`,
    `  ✓ User Authentication (JWT)`,
    `  ✓ Log Viewer (Real-time log streaming)`,
    `  ✓ Activity Logging`
  ];
  
  // Find the longest line (visible length)
  const maxContentWidth = Math.max(
    ...contentLines.map(line => visibleLength(line)),
    visibleLength(title),
    visibleLength(subtitle),
    visibleLength(versionLabel),
    visibleLength(containerLabel)
  );
  
  // Calculate total width: content + minimal padding (4 chars)
  // Minimum width of 60 for readability
  const width = Math.max(maxContentWidth + 4, 60);
  const minPadding = 2;
  
  // Calculate padding for centered titles (no border on right, so no -2)
  const titlePadding = Math.max(Math.floor((width - visibleLength(title)) / 2), minPadding);
  const subtitlePadding = Math.max(Math.floor((width - visibleLength(subtitle)) / 2), minPadding);
  const versionPadding = Math.max(Math.floor((width - visibleLength(versionLabel)) / 2), minPadding);
  
  // Helper to pad content lines
  const padLine = (line: string, label: string, value: string): string => {
    const labelVisible = visibleLength(label);
    const valueVisible = visibleLength(value);
    const totalVisible = visibleLength(line);
    const padding = Math.max(width - totalVisible - 2, 0);
    return line + ' '.repeat(padding);
  };

  // Calculate padding for container label
  const containerPadding = Math.max(Math.floor((width - visibleLength(containerLabel)) / 2), minPadding);
  
  // Display header in console (with colors)
  console.log(`
${colors.bright}${colors.cyan}╔${'═'.repeat(width)}${colors.reset}
${colors.bright}${colors.cyan}║${' '.repeat(titlePadding)}${colors.white}${colors.bright}${title}${colors.reset}${' '.repeat(width - titlePadding - visibleLength(title))}${colors.reset}
${colors.bright}${colors.cyan}║${' '.repeat(subtitlePadding)}${colors.dim}${subtitle}${colors.reset}${' '.repeat(width - subtitlePadding - visibleLength(subtitle))}${colors.reset}
${colors.bright}${colors.cyan}╠${'═'.repeat(width)}${colors.reset}
${colors.bright}${colors.cyan}║${' '.repeat(versionPadding)}${isDockerProd ? colors.yellow : colors.bright}${colors.green}${colors.bright}${versionLabel}${colors.reset}${' '.repeat(width - versionPadding - visibleLength(versionLabel))}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.cyan}📦${colors.reset} ${colors.bright}Container:${colors.reset}           ${colors.cyan}${containerName}${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}╠${'═'.repeat(width)}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.green}🌐${colors.reset} ${colors.bright}${padLabel('Frontend WEB')}:${colors.reset} ${colors.cyan}${frontendWebUrl}${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.blue}💻${colors.reset} ${colors.bright}${padLabel('Frontend Local')}:${colors.reset} ${colors.cyan}${frontendLocalUrl}${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.yellow}🔌${colors.reset} ${colors.bright}${padLabel('Backend API')}:${colors.reset} ${colors.cyan}${apiUrl}/api/health${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.magenta}🔗${colors.reset} ${colors.bright}${padLabel('WebSocket')}:${colors.reset} ${colors.cyan}${wsUrl}${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.bright}${colors.white}Features:${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.dim}${colors.green}✓${colors.reset} ${colors.dim}User Authentication (JWT)${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.dim}${colors.green}✓${colors.reset} ${colors.dim}Log Viewer (Real-time log streaming)${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}║${colors.reset}  ${colors.dim}${colors.green}✓${colors.reset} ${colors.dim}Activity Logging${colors.reset}${colors.reset}
${colors.bright}${colors.cyan}╚${'═'.repeat(width)}${colors.reset}
  `);
  
  // Add header to log buffer (without ANSI codes for cleaner display in logs)
  const headerLines = [
    `╔${'═'.repeat(width)}`,
    `║${' '.repeat(titlePadding)}${title}${' '.repeat(width - titlePadding - visibleLength(title))}`,
    `║${' '.repeat(subtitlePadding)}${subtitle}${' '.repeat(width - subtitlePadding - visibleLength(subtitle))}`,
    `╠${'═'.repeat(width)}`,
    `║${' '.repeat(versionPadding)}${versionLabel}${' '.repeat(width - versionPadding - visibleLength(versionLabel))}`,
    `║  📦 Container:            ${containerName}`,
    `╠${'═'.repeat(width)}`,
    `║  🌐 ${padLabel('Frontend WEB')}: ${frontendWebUrl}`,
    `║  💻 ${padLabel('Frontend Local')}: ${frontendLocalUrl}`,
    `║  🔌 ${padLabel('Backend API')}: ${apiUrl}/api/health`,
    `║  🔗 ${padLabel('WebSocket')}: ${wsUrl}`,
    `║`,
    `║  Features:`,
    `║  ✓ User Authentication (JWT)`,
    `║  ✓ Log Viewer (Real-time log streaming)`,
    `║  ✓ Activity Logging`,
    `╚${'═'.repeat(width)}`
  ];
  
  // Add each line of the header to the log buffer
  headerLines.forEach(line => {
    logBuffer.add('info', 'Server', line.trim());
  });
});

// Graceful shutdown
const gracefulShutdown = (signal: string) => {
  logger.info('Server', `${signal} received, shutting down gracefully...`);
  // Force WAL checkpoint to flush all changes to main DB file
  checkpointWAL();
  server.close(() => {
    logger.info('Server', 'HTTP server closed');
    closeDatabase();
    logger.info('Server', 'Database connection closed');
    process.exit(0);
  });
};
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

export default app;
