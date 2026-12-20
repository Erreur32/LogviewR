/**
 * Login request body validation, kept apart from the users router so it can be tested
 * without opening the database.
 */

/**
 * Login credentials must be bounded strings. Any other JSON value (array, object, number) is
 * refused: an array username would otherwise get a fresh brute-force key per request while the
 * database lookup still binds its first element to the real account.
 */
export function parseLoginCredentials(body: unknown): { username: string; password: string } | null {
    if (!body || typeof body !== 'object') return null;
    const { username, password } = body as Record<string, unknown>;
    if (typeof username !== 'string' || typeof password !== 'string') return null;
    if (!username || !password || username.length > 30 || password.length > 72) return null;
    return { username, password };
}

/** Text of a JSON body field, or null: never an array or an object, never longer than max */
export function textField(body: unknown, name: string, max: number): string | null {
    const value = (body as Record<string, unknown> | null | undefined)?.[name];
    return typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
}

/** A code from the app (6 digits) or a recovery code (xxxx-xxxx-xxxx-xxxx) */
export const CODE_MAX_LENGTH = 32;
