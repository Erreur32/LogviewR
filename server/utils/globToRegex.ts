/**
 * Convert a glob pattern to a regex string with proper escaping.
 *
 * Escapes ALL regex-special characters (not just dots), then converts
 * glob operators: ** → .*, * → [^/]*, ? → .
 *
 * Returns the regex body string (without anchors) so callers can
 * wrap it with ^...$ and append optional suffixes (e.g. rotation/compression).
 */
export function globToRegexStr(pattern: string): string {
    // 0. Collapse runs of '*' (e.g. '****') into one '**': adjacent '.*' groups add nothing but
    //    make the regex backtrack exponentially on names that do not match
    // 1. Stash ** (double-star) before escaping so it's not affected by step 3
    let s = pattern.replaceAll(/\*{3,}/g, '**').replaceAll('**', '\x00');
    // 2. Escape all regex-special characters except * and ? (glob operators)
    s = s.replaceAll(/[.+^${}()|[\]\\]/g, '\\$&');
    // 3. Convert remaining single * (glob wildcard)
    s = s.replaceAll('*', '[^/]*');
    // 4. Restore ** as .* (match anything including /)
    s = s.replaceAll('\x00', '.*');
    // 5. Convert ? (single-char wildcard)
    s = s.replaceAll('?', '.');
    return s;
}

/**
 * Compile a glob pattern into an anchored RegExp (^pattern$).
 */
export function globToRegex(pattern: string): RegExp {
    return new RegExp(`^${globToRegexStr(pattern)}$`);
}

/**
 * Compile a glob pattern for log files, allowing optional rotation
 * suffixes (.1, .2, .gz, .bz2, .xz) after .log extensions.
 */
export function globToLogRegex(pattern: string): RegExp {
    let s = globToRegexStr(pattern);
    if (s.endsWith('\\.log')) {
        s += '(?:\\.\\d+)?(?:\\.(?:gz|bz2|xz))?';
    }
    return new RegExp(`^${s}$`);
}

/** Limits for glob patterns sent by a client (the plugin editor): length and wildcard count. */
export const MAX_CLIENT_PATTERNS = 20;
export const MAX_CLIENT_PATTERN_LENGTH = 200;
export const MAX_CLIENT_PATTERN_WILDCARDS = 4;

/**
 * Keep only bounded glob patterns from a request (query or body value). Returns undefined when
 * nothing usable is left, so the caller falls back to the plugin's own patterns. Each wildcard
 * adds a backtracking point to the compiled regex, hence the cap.
 */
export function sanitizeClientPatterns(raw: unknown): string[] | undefined {
    const list = Array.isArray(raw) ? raw : [raw];
    const kept = list
        .filter((p): p is string => typeof p === 'string')
        .map(p => p.trim())
        .filter(p => p.length > 0
            && p.length <= MAX_CLIENT_PATTERN_LENGTH
            && (p.match(/[*?]/g)?.length ?? 0) <= MAX_CLIENT_PATTERN_WILDCARDS)
        .slice(0, MAX_CLIENT_PATTERNS);
    return kept.length > 0 ? kept : undefined;
}
