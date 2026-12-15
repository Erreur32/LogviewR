/**
 * MCP resources: read-only views of the same data the web admin panel
 * exposes, for clients that prefer to browse resources instead of calling tools.
 * (The fail2ban threats resource left with the Fail2ban plugin in v0.18.17:
 * use the banviewr_get_threats tool.)
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpActionAuditRepository } from '../database/models/McpActionAudit.js';
import { assertMcpEnabled, touchHeartbeat } from './mcpConfig.js';
import { getMcpContext } from './requestContext.js';

export function registerMcpResources(server: McpServer): void {
    server.registerResource(
        'mcp-audit-recent',
        'logviewr://mcp/audit/recent',
        {
            title: 'Recent MCP action audit trail',
            description: 'The 50 most recent entries of mcp_action_audit made by this caller (write attempts, confirmations, rejections). The full trail of every token is in the LogviewR admin UI.',
            mimeType: 'application/json',
        },
        async (uri) => {
            assertMcpEnabled();
            // Own entries only : one token must not read what
            // other tokens did; the full trail stays on the admin-only web route
            const entries = McpActionAuditRepository.list({ limit: 50, actor: getMcpContext().actor });
            touchHeartbeat();
            return {
                contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ entries }, null, 2) }],
            };
        }
    );
}
