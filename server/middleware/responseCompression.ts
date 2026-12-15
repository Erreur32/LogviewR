/**
 * Gzip for JSON and static assets (error-summary: about 85 KB down to 8 KB).
 * The MCP transport and event streams are left alone: compression buffers
 * the body, which would hold back SSE frames.
 */
import compression from 'compression';
import type { Request, Response } from 'express';

export function shouldCompress(req: Request, res: Response): boolean {
    if (req.path === '/mcp' || req.path.startsWith('/mcp/')) return false;
    if (String(req.headers.accept ?? '').includes('text/event-stream')) return false;
    return compression.filter(req, res);
}

export const responseCompression = compression({ threshold: 1024, filter: shouldCompress });
