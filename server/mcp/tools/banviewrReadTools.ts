/**
 * BanviewR MCP tools (read-only)
 *
 * fail2ban state as BanviewR sees it, read through LogviewR's BanviewR client (same allow-list,
 * cache and stored read token as the web UI). Replaces the f2b_* tools that read the local
 * fail2ban until v0.18.16. ip_lookup needs no BanviewR. Nothing here can ban or unban.
 */

import { isIP } from 'node:net';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { banviewrGet, getIpSummary, isBanviewrError, type BanviewrResult } from '../../services/banviewrClient.js';
import { lookupIp } from '../../services/ipLookupService.js';
import { errorResult, untrustedJsonResult, withMcpGuard } from '../mcpConfig.js';

/** A single IP literal, so the MCP SDK rejects malformed values before the handler runs. */
const ipLiteralSchema = z.string().trim().refine((v) => isIP(v) !== 0, 'Must be a single IPv4 or IPv6 address');

/** BanviewR data carries attacker-written fields (IPs' whois, jail log lines): mark it untrusted. */
function banviewrResult(result: BanviewrResult): ReturnType<typeof untrustedJsonResult> {
    if (isBanviewrError(result)) return errorResult(`BanviewR: ${result.error} (${result.code})`);
    return untrustedJsonResult(result.data);
}

export function registerBanviewrReadTools(server: McpServer): void {
    server.registerTool(
        'banviewr_list_jails',
        { description: 'List the fail2ban jails of every BanviewR host (running state, failed and banned counts).', inputSchema: {} },
        withMcpGuard(async () => banviewrResult(await banviewrGet('/all/jails')))
    );

    server.registerTool(
        'banviewr_get_stats',
        {
            description: 'Ban statistics from BanviewR over the last N days (totals, unique IPs, top jails).',
            inputSchema: { days: z.number().int().min(1).max(365).optional() },
        },
        withMcpGuard(async ({ days }) => banviewrResult(await banviewrGet('/all/stats', { days: days ?? 1, slots: false })))
    );

    server.registerTool(
        'banviewr_get_active_bans',
        { description: 'IPs currently banned on every BanviewR host, with their jail.', inputSchema: {} },
        withMcpGuard(async () => banviewrResult(await banviewrGet('/all/bans')))
    );

    server.registerTool(
        'banviewr_get_ban_history',
        {
            description: 'Ban history kept by BanviewR, newest first, optionally for one IP.',
            inputSchema: { ip: ipLiteralSchema.optional(), limit: z.number().int().min(1).max(500).optional() },
        },
        withMcpGuard(async ({ ip, limit }) => banviewrResult(await banviewrGet('/all/history', { ...(ip ? { ip } : {}), limit: limit ?? 100 })))
    );

    server.registerTool(
        'banviewr_get_threats',
        {
            description: 'Active threats seen by BanviewR over the last N hours (IPs hitting several jails or hosts).',
            inputSchema: { hours: z.number().int().min(1).max(168).optional() },
        },
        withMcpGuard(async ({ hours }) => banviewrResult(await banviewrGet('/all/threats', { hours: hours ?? 6 })))
    );

    server.registerTool(
        'banviewr_ip_summary',
        {
            description: 'What BanviewR knows about one IP: active bans, ban history and blocklist hits.',
            inputSchema: { ip: ipLiteralSchema },
        },
        withMcpGuard(async ({ ip }) => banviewrResult(await getIpSummary(ip)))
    );

    server.registerTool(
        'ip_lookup',
        {
            description: 'Geolocation, whois, reverse DNS and known provider of an IP (works without BanviewR).',
            inputSchema: { ip: ipLiteralSchema },
        },
        withMcpGuard(async ({ ip }) => untrustedJsonResult({ ip, ...(await lookupIp(ip)) }))
    );
}
