/**
 * JSON request bodies. Parsing is synchronous: a large body holds every user for its whole duration,
 * so a request without a session only gets a small one, never compressed (a few bytes can
 * decompress into megabytes). The few routes that need more get it once the session is known.
 *
 * Mount before the routers: a body already read is skipped by the parser that follows.
 */

import express, { type Express } from 'express';
import { rateLimit } from '../utils/routeRateLimit.js';
import { requireAdmin, requireAuth } from './authMiddleware.js';

export function mountJsonBody(app: Express): void {
    const large = express.json({ limit: '10mb', inflate: false });
    const limited = rateLimit('largeBody', 30, 60_000);
    app.put('/api/users/:id', limited, requireAuth, large); // avatar
    app.post('/api/config/import', limited, requireAuth, requireAdmin, large); // exported .conf
    app.post('/api/plugins/:id/config', limited, requireAuth, requireAdmin, large); // long file and regex lists
    app.use(express.json({ limit: '100kb', inflate: false }));
}
