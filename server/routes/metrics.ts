/**
 * Metrics export routes
 * 
 * Exports metrics in Prometheus and InfluxDB formats
 */

import { resolveClientIp } from '../utils/clientIp.js';
import { config } from '../config.js';
import { Router, type Request, type Response, type NextFunction } from 'express';
import expressRateLimit from 'express-rate-limit';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
    generatePrometheusMetrics,
    generateInfluxDBMetrics,
    getDefaultMetricsConfig,
    type MetricsConfig
} from '../services/metricsService.js';
import { asyncHandler, createError } from '../middleware/errorHandler.js';
import { requireAuth, requireAdmin, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { autoLog } from '../middleware/loggingMiddleware.js';
import { loggingService } from '../services/loggingService.js';
import { getDatabase } from '../database/connection.js';
import { mqttService, DEFAULT_MQTT_CONFIG, type MqttConfig } from '../services/MqttService.js';

const router = Router();

/** Stored metrics export config, defaults when missing or unreadable. */
function readMetricsConfig(): MetricsConfig {
    const row = getDatabase().prepare('SELECT value FROM app_config WHERE key = ?').get('metrics_config') as { value: string } | undefined;
    if (!row) return getDefaultMetricsConfig();
    try {
        return JSON.parse(row.value) as MetricsConfig;
    } catch {
        return getDefaultMetricsConfig();
    }
}

export const SCRAPE_TOKEN_PREFIX = 'lvr_metrics_';

function newScrapeToken(): string {
    return SCRAPE_TOKEN_PREFIX + randomBytes(24).toString('base64url');
}

function sameToken(a: string, b: string): boolean {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    return ba.length === bb.length && timingSafeEqual(ba, bb);
}

const prometheusRateLimit = expressRateLimit({
    keyGenerator: (req) => resolveClientIp(req),
    windowMs: 60_000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { trustProxy: false },
});

/**
 * The Prometheus endpoint is never public: 404 while the export is off, then either the
 * scrape token from Settings > Exporter or a normal LogviewR session.
 */
async function requireScrapeAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
    const cfg = readMetricsConfig();
    if (!cfg.prometheus?.enabled) {
        res.status(404).type('text/plain').send('Prometheus export is disabled\n');
        return;
    }
    const header = req.headers.authorization ?? '';
    const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
    const expected = cfg.prometheus.token;
    if (bearer.startsWith(SCRAPE_TOKEN_PREFIX)) {
        if (expected && sameToken(bearer, expected)) { next(); return; }
        res.status(401).type('text/plain').send('Invalid scrape token\n');
        return;
    }
    await requireAuth(req, res, next);
}

// GET /api/metrics/prometheus - Export metrics in Prometheus format
router.get('/prometheus', prometheusRateLimit, requireScrapeAuth, asyncHandler(async (_req, res) => {
    try {
        const metrics = await generatePrometheusMetrics();
        res.set('Content-Type', 'text/plain; version=0.0.4');
        res.send(metrics);
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to generate Prometheus metrics';
        throw createError(message, 500, 'METRICS_EXPORT_ERROR');
    }
}));

// GET /api/metrics/prometheus/audit - Audit Prometheus endpoint functionality
router.get('/prometheus/audit', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    try {
        const auditResults: {
            endpoint: string;
            status: 'success' | 'error';
            message: string;
            metricsCount?: number;
            sampleMetrics?: string[];
            errors?: string[];
        }[] = [];
        
        // Test 1: Generate Prometheus metrics
        try {
            const metrics = await generatePrometheusMetrics();
            const metricsLines = metrics.split('\n').filter(line => line.trim() !== '' && !line.startsWith('#'));
            const helpLines = metrics.split('\n').filter(line => line.startsWith('# HELP'));
            const typeLines = metrics.split('\n').filter(line => line.startsWith('# TYPE'));
            
            // Count unique metric names (lines that start with logviewr_ and don't start with #)
            const metricNames = new Set<string>();
            metricsLines.forEach(line => {
                const match = line.match(/^(logviewr_[a-z_]+)/);
                if (match) {
                    metricNames.add(match[1]);
                }
            });
            
            // Get sample metrics (first 10 unique metric names)
            const sampleMetrics = Array.from(metricNames).slice(0, 10);
            
            auditResults.push({
                endpoint: 'generatePrometheusMetrics',
                status: 'success',
                message: `Metrics generated successfully: ${metricNames.size} unique metrics, ${metricsLines.length} data points`,
                metricsCount: metricNames.size,
                sampleMetrics
            });
        } catch (error) {
            auditResults.push({
                endpoint: 'generatePrometheusMetrics',
                status: 'error',
                message: error instanceof Error ? error.message : 'Unknown error',
                errors: [error instanceof Error ? error.stack || error.message : String(error)]
            });
        }
        
        // Test 2: Check if endpoint is accessible (self-test)
        try {
            const testUrl = `http://localhost:${config.port}/api/metrics/prometheus`;
            // The endpoint requires auth: reuse the admin's own session for the self-test
            const response = await fetch(testUrl, { headers: { Authorization: req.headers.authorization ?? '' } });
            
            if (response.ok) {
                const content = await response.text();
                const lines = content.split('\n').filter(line => line.trim() !== '');
                
                auditResults.push({
                    endpoint: '/api/metrics/prometheus',
                    status: 'success',
                    message: `Endpoint accessible: HTTP ${response.status}, ${lines.length} lines returned`,
                    metricsCount: lines.filter(line => !line.startsWith('#') && line.trim() !== '').length
                });
            } else {
                auditResults.push({
                    endpoint: '/api/metrics/prometheus',
                    status: 'error',
                    message: `Endpoint returned HTTP ${response.status}`,
                    errors: [`HTTP ${response.status}: ${response.statusText}`]
                });
            }
        } catch (error) {
            auditResults.push({
                endpoint: '/api/metrics/prometheus',
                status: 'error',
                message: `Failed to access endpoint: ${error instanceof Error ? error.message : 'Unknown error'}`,
                errors: [error instanceof Error ? error.stack || error.message : String(error)]
            });
        }
        
        // Log audit action
        await loggingService.logUserAction(
            req.user!.userId,
            req.user!.username,
            'metrics.audit',
            'metrics',
            { details: { results: auditResults } }
        );
        
        res.json({
            success: true,
            result: {
                auditDate: new Date().toISOString(),
                results: auditResults,
                summary: {
                    total: auditResults.length,
                    success: auditResults.filter(r => r.status === 'success').length,
                    errors: auditResults.filter(r => r.status === 'error').length
                }
            }
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to audit Prometheus';
        throw createError(message, 500, 'METRICS_AUDIT_ERROR');
    }
}), autoLog('metrics.audit', 'metrics'));

// GET /api/metrics/influxdb - Export metrics in InfluxDB line protocol format
router.get('/influxdb', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    try {
        const metrics = await generateInfluxDBMetrics();
        
        // Log action
        await loggingService.logUserAction(
            req.user!.userId,
            req.user!.username,
            'metrics.export',
            'metrics',
            { details: { format: 'influxdb' } }
        );
        
        res.set('Content-Type', 'text/plain');
        res.send(metrics);
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to generate InfluxDB metrics';
        throw createError(message, 500, 'METRICS_EXPORT_ERROR');
    }
}), autoLog('metrics.export', 'metrics'));

// GET /api/metrics/config - Get metrics export configuration
router.get('/config', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    try {
        res.json({
            success: true,
            result: readMetricsConfig()
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to get metrics config';
        throw createError(message, 500, 'METRICS_CONFIG_ERROR');
    }
}), autoLog('metrics.getConfig', 'metrics'));

// POST /api/metrics/config - Update metrics export configuration
router.post('/config', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    try {
        const config: MetricsConfig = req.body.config || getDefaultMetricsConfig();
        
        // Validate config structure
        if (!config.prometheus || !config.influxdb) {
            throw createError('Invalid configuration structure', 400, 'INVALID_CONFIG');
        }
        // Scrape token: generated when the export is on and none is set (empty = regenerate)
        if (config.prometheus.enabled && !config.prometheus.token?.startsWith(SCRAPE_TOKEN_PREFIX)) {
            config.prometheus.token = newScrapeToken();
        }

        const db = getDatabase();
        
        // Ensure app_config table exists
        db.exec(`
            CREATE TABLE IF NOT EXISTS app_config (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        const stmt = db.prepare(`
            INSERT INTO app_config (key, value, updated_at)
            VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(key) DO UPDATE SET
                value = excluded.value,
                updated_at = CURRENT_TIMESTAMP
        `);
        
        stmt.run('metrics_config', JSON.stringify(config));
        
        // Log action
        await loggingService.logUserAction(
            req.user!.userId,
            req.user!.username,
            'metrics.updateConfig',
            'metrics',
            // Never log credentials
            { details: { config: { ...config, prometheus: { ...config.prometheus, token: undefined }, influxdb: { ...config.influxdb, password: undefined } } } }
        );
        
        res.json({
            success: true,
            result: {
                message: 'Metrics configuration updated successfully',
                config
            }
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to update metrics config';
        throw createError(message, 500, 'METRICS_CONFIG_ERROR');
    }
}), autoLog('metrics.updateConfig', 'metrics'));

// ── MQTT routes ──────────────────────────────────────────────────────────────────

/** GET /api/metrics/mqtt/config */
router.get('/mqtt/config', requireAuth, requireAdmin, asyncHandler(async (_req: AuthenticatedRequest, res) => {
    res.json({ success: true, result: mqttService.getConfig() });
}));

/** POST /api/metrics/mqtt/config — save + restart service */
router.post('/mqtt/config', requireAuth, requireAdmin,
    autoLog('metrics.mqtt', 'update-config'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
        const body = req.body as Partial<MqttConfig>;
        const current = mqttService.getConfig();
        const updated: MqttConfig = {
            ...DEFAULT_MQTT_CONFIG,
            ...current,
            ...body,
            stats: { ...DEFAULT_MQTT_CONFIG.stats, ...(current.stats ?? {}), ...(body.stats ?? {}) },
        };
        mqttService.saveConfig(updated);
        await mqttService.restart();
        res.json({ success: true, result: updated, message: 'MQTT configuration updated' });
    })
);

/** POST /api/metrics/mqtt/test — ephemeral connection test */
router.post('/mqtt/test', requireAuth, requireAdmin, asyncHandler(async (req: AuthenticatedRequest, res) => {
    const config = { ...mqttService.getConfig(), ...(req.body as Partial<MqttConfig>) };
    const result = await mqttService.testConnection(config as MqttConfig);
    if (!result.ok) throw createError(result.message, 502, 'MQTT_TEST_FAILED', { reason: result.message });
    res.json({ success: true, message: result.message });
}));

/** POST /api/metrics/mqtt/publish — manual publish now */
router.post('/mqtt/publish', requireAuth, requireAdmin,
    autoLog('metrics.mqtt', 'publish-now'),
    asyncHandler(async (_req: AuthenticatedRequest, res) => {
        if (!mqttService.isConnected()) {
            throw createError('MQTT is not connected: check the configuration', 503, 'MQTT_NOT_CONNECTED');
        }
        const config = mqttService.getConfig();
        await mqttService.publishStats(config);
        res.json({ success: true, message: 'Statistics published to the MQTT broker' });
    })
);

/** GET /api/metrics/mqtt/status */
router.get('/mqtt/status', requireAuth, asyncHandler(async (_req: AuthenticatedRequest, res) => {
    res.json({ success: true, result: { connected: mqttService.isConnected() } });
}));

export default router;

