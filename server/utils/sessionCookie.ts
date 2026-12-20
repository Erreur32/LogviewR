/**
 * Session of the web interface, in a cookie that no script of the page can read (HttpOnly): an
 * injected script cannot carry it away. Scripts and tools keep the Bearer token of POST /login.
 *
 * Browsers attach cookies on their own, so the cookie only counts for requests made by LogviewR's
 * own pages. SameSite=Strict is not enough: every service of the same domain is the "same site".
 */

import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { createError } from '../middleware/errorHandler.js';

const PLAIN_NAME = 'logviewr_session';
/** Over HTTPS: browsers refuse this prefix from a sibling domain, which could otherwise plant its own */
const SECURE_NAME = `__Host-${PLAIN_NAME}`;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const isSecure = (req: Request): boolean => req.protocol === 'https';
const nameFor = (req: Request): string => (isSecure(req) ? SECURE_NAME : PLAIN_NAME);
const attributes = (req: Request) => ({ path: '/', httpOnly: true, sameSite: 'strict', secure: isSecure(req) }) as const;

/** Made by a page of this very LogviewR, or by a typed address for a read */
export function isFromOwnPage(req: Request): boolean {
    const isRead = SAFE_METHODS.has(req.method);
    // Written by the browser itself, out of reach of the pages. Only sent over HTTPS (and to localhost).
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined) return site === 'same-origin' || (site === 'none' && isRead);
    const { origin } = req.headers;
    if (origin === undefined) return isRead;
    const own = `${req.protocol}://${req.host}`;
    return URL.canParse(origin) && URL.canParse(own) && new URL(origin).host === new URL(own).host;
}

function assertOwnPage(req: Request): void {
    if (!isFromOwnPage(req)) throw createError('Request from another site refused', 403, 'CROSS_ORIGIN');
}

function cookieOf(req: Request): string | undefined {
    const prefix = `${nameFor(req)}=`;
    return req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length) || undefined;
}

export interface SentSession { token: string; isCookie: boolean }

/** Session sent with a request: Bearer token first, then the cookie. Throws when another site sent the cookie. */
export function sentSession(req: Request): SentSession | null {
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) return { token: header.slice(7), isCookie: false };
    const token = cookieOf(req);
    if (!token) return null;
    assertOwnPage(req);
    return { token, isCookie: true };
}

/** The interface asks for its cookie when it signs in: `session: "cookie"` */
export function wantsCookie(req: Request): boolean {
    if ((req.body as { session?: unknown } | undefined)?.session !== 'cookie') return false;
    assertOwnPage(req);
    return true;
}

/** Gives a new session: in the cookie, the answer then holds no token, or as a token for scripts */
export function giveSession(req: Request, res: Response, token: string, isCookie: boolean): { token?: string } {
    if (!isCookie) return { token };
    const { exp } = jwt.decode(token) as { exp: number };
    res.cookie(nameFor(req), token, { ...attributes(req), expires: new Date(exp * 1000) });
    return {};
}

export function clearSession(req: Request, res: Response): void {
    res.clearCookie(nameFor(req), attributes(req));
}
