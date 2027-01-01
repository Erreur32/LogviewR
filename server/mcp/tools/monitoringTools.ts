/**
 * MCP tools for dashboards such as MyServices (read-only): figures only, never the text of a log.
 * log_error_summary, log_machines and web_stats expose what the web UI already computes.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DEPTH_TO_LINES, getErrorAnalysisConfig } from '../../config/errorAnalysisConfig.js';
import { getErrorSummaryWithMeta, type ErrorSummaryResult } from '../../services/errorSummaryService.js';
import { getHybridAnalytics } from '../../services/logAnalyticsHybridService.js';
import { LOG_SOURCE_PLUGINS, resolveLogSourcePluginIds, type AnalyticsTopItem } from '../../services/logAnalyticsService.js';
import { servicesByMachine } from '../../services/machineServices.js';
import { remoteAgents } from '../../services/remoteAgents.js';
import { LOCAL_MACHINE_ID, remoteLogStore } from '../../services/remoteLogStore.js';
import { readHostHostname, runningInDocker } from '../../utils/hostHostname.js';
import { errorResult, jsonResult, untrustedJsonResult, withMcpGuard } from '../mcpConfig.js';

const DAY_MS = 24 * 60 * 60_000;
const DEFAULT_FILES = 50;
const MAX_FILES = 200;
const DEFAULT_TOP = 10;
const MAX_TOP = 20;
/** Most getHybridAnalytics returns: addresses that differ only by their query are added up from these */
const TOP_READ = 50;

const localMachineName = (): Promise<string> => readHostHostname(runningInDocker());

/** Counts per log file, the most serious first. Messages are left out: they may hold private data. */
export function summarizeErrors({ files, analysisErrors, skippedLargeFiles }: ErrorSummaryResult, localName: string, limit = DEFAULT_FILES) {
    const counted = files
        .map((file) => ({
            machine: file.machine ?? localName,
            pluginId: file.pluginId,
            path: file.filePath,
            type: file.logType,
            errors: file.countErrorTag ?? 0,
            warnings: file.countWarnTag ?? 0,
            status4xx: file.count4xx ?? 0,
            status5xx: file.count5xx ?? 0,
        }))
        .filter((file) => file.errors + file.warnings + file.status4xx + file.status5xx > 0) // redirects alone are no error
        .sort((a, b) => (b.errors + b.status5xx) - (a.errors + a.status5xx)
            || (b.warnings + b.status4xx) - (a.warnings + a.status4xx));
    return {
        files: counted.slice(0, limit),
        totalFiles: counted.length,
        unreadableFiles: analysisErrors.length,
        skippedLargeFiles: skippedLargeFiles?.length ?? 0,
    };
}

export async function errorSummary(limit?: number) {
    const config = getErrorAnalysisConfig();
    if (!config.errorSummaryEnabled) return { enabled: false, files: [] };
    const [{ result, cacheAgeMs }, localName] = await Promise.all([getErrorSummaryWithMeta(), localMachineName()]);
    return {
        enabled: true,
        plugins: config.enabledPlugins,
        linesPerFile: DEPTH_TO_LINES[config.securityCheckDepth],
        computedAt: new Date(Date.now() - cacheAgeMs).toISOString(),
        ...summarizeErrors(result, localName, limit),
    };
}

/** This machine, then those with an agent. lastSeenAt is the last block of logs received. */
export async function listMachines() {
    const [services, localName] = await Promise.all([servicesByMachine(), localMachineName()]);
    return [
        { id: LOCAL_MACHINE_ID, name: localName, status: 'local', lastSeenAt: null, agentVersion: null, services: services[LOCAL_MACHINE_ID] ?? [] },
        ...remoteAgents.list().map(({ id, name, status, lastSeenAt, agentVersion }) => ({
            id, name, status, agentVersion,
            lastSeenAt: lastSeenAt === null ? null : new Date(lastSeenAt * 1000).toISOString(),
            services: services[id] ?? [],
        })),
    ];
}

/** Pages without their query string, which may hold tokens or addresses of people */
export function topPages(urls: AnalyticsTopItem[], limit: number): { url: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const { key, count } of urls) {
        const url = key.split(/[?#]/, 1)[0];
        counts.set(url, (counts.get(url) ?? 0) + count);
    }
    return [...counts].map(([url, count]) => ({ url, count })).sort((a, b) => b.count - a.count).slice(0, limit);
}

export interface WebStatsParams {
    pluginId?: (typeof LOG_SOURCE_PLUGINS)[number];
    machineId?: string;
    days?: number;
    topLimit?: number;
}

export async function webStats({ pluginId, machineId = LOCAL_MACHINE_ID, days = 1, topLimit = DEFAULT_TOP }: WebStatsParams) {
    const remote = machineId === LOCAL_MACHINE_ID ? null : remoteLogStore.findMachine(machineId);
    if (remote === undefined) return { ok: false as const, error: `Unknown machine: ${machineId}` };
    const plugins = resolveLogSourcePluginIds(pluginId);
    if (plugins.length === 0) return { ok: false as const, error: `Plugin not enabled: ${pluginId ?? LOG_SOURCE_PLUGINS.join(', ')}` };

    const to = new Date();
    const from = new Date(to.getTime() - (days - 1) * DAY_MS);
    const { overview, timeseries, top, partial } = await getHybridAnalytics(pluginId, from, to, { machineId: remote?.id, topLimit: TOP_READ });
    const notFound = overview.notFound ?? 0;
    return {
        ok: true as const,
        machine: remote?.name ?? await localMachineName(),
        plugins,
        from: from.toISOString().slice(0, 10),
        to: to.toISOString().slice(0, 10),
        partial,
        totals: {
            requests: overview.totalRequests,
            uniqueIps: overview.uniqueIps,
            status4xx: overview.status4xx + notFound, // the overview counts the 404 apart
            status404: notFound,
            status5xx: overview.status5xx,
            bytes: overview.totalBytes,
        },
        byDay: timeseries.map(({ label, count, uniqueVisitors, statusGroups, totalBytes }) => ({
            day: label.slice(0, 10),
            requests: count,
            uniqueIps: uniqueVisitors ?? 0,
            status4xx: statusGroups?.s4xx ?? 0,
            status5xx: statusGroups?.s5xx ?? 0,
            bytes: totalBytes ?? 0,
        })),
        topPages: topPages(top.urls, topLimit),
        topIps: top.ips.slice(0, topLimit).map(({ key, count }) => ({ ip: key, count })),
    };
}

export function registerMonitoringTools(server: McpServer): void {
    server.registerTool(
        'log_error_summary',
        {
            description: 'Errors, warnings, 4xx and 5xx counted per log file on every machine, the most serious first. Counts only, no message. '
                + 'They cover the last linesPerFile lines of each file, not a period. enabled is false when the error summary is off in LogviewR.',
            inputSchema: { limit: z.number().int().positive().max(MAX_FILES).optional() },
        },
        withMcpGuard(async ({ limit }) => untrustedJsonResult(await errorSummary(limit)))
    );

    server.registerTool(
        'log_machines',
        {
            description: 'Machines whose logs LogviewR reads: the one it runs on ("local") and those with an agent, with the last time logs were received '
                + '(lastSeenAt), the agent version and the services that have recent logs.',
            inputSchema: {},
        },
        withMcpGuard(async () => jsonResult({ machines: await listMachines() }))
    );

    server.registerTool(
        'web_stats',
        {
            description: 'Web traffic of one machine from its Nginx Proxy Manager and Apache logs: totals, per day, top pages (without query string) and top IPs. '
                + 'Days are UTC, today included. Over several days uniqueIps adds up the daily counts.',
            inputSchema: {
                pluginId: z.enum(LOG_SOURCE_PLUGINS).optional().describe('Default: both.'),
                machineId: z.string().max(64).optional().describe('Id from log_machines. Default: "local".'),
                days: z.number().int().min(1).max(30).optional().describe('Default: 1 (today).'),
                topLimit: z.number().int().positive().max(MAX_TOP).optional(),
            },
        },
        withMcpGuard(async (params) => {
            const result = await webStats(params);
            return result.ok === false ? errorResult(result.error) : untrustedJsonResult(result);
        })
    );
}
