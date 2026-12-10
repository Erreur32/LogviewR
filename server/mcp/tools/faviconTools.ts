/**
 * Favicon MCP tool
 *
 * Same service and cache as the web UI (GET /api/favicon/:domain): the icon is
 * fetched by LogviewR from the site itself, so LAN-only domains work too.
 * Read-only. Lets dashboards such as MyServices reuse the icons through the MCP.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getFavicon, normalizeDomain } from '../../services/faviconService.js';
import { jsonResult, withMcpGuard } from '../mcpConfig.js';

export function registerFaviconTools(server: McpServer): void {
    server.registerTool(
        'favicon_get',
        {
            description: 'Get the favicon of one or more domains (LAN-only domains included) as data URIs '
                + '(data:image/...;base64,...). dataUri is null when the site has no usable icon. Results are cached.',
            inputSchema: {
                // Bounded: zod reports one issue per failing element with no cap (SNYK-JS-ZOD-20510278).
                domains: z.array(z.string().min(1).max(253)).min(1).max(50),
            },
        },
        withMcpGuard(async ({ domains }) => {
            const favicons = await Promise.all(domains.map(async (raw) => {
                const domain = normalizeDomain(raw);
                if (!domain) return { domain: raw, dataUri: null, error: 'Invalid domain' };
                return { domain, dataUri: (await getFavicon(domain)) || null };
            }));
            return jsonResult({ favicons });
        })
    );
}
