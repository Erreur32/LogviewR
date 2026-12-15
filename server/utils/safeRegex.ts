/**
 * Safe regex validation: prevents ReDoS from user-controlled patterns
 */

import safeRegex from 'safe-regex2';

const MAX_REGEX_LENGTH = 500;

export interface SafeRegexOptions {
    /** Maximum pattern length (default 500). */
    maxLength?: number;
    /**
     * Maximum number of unbounded quantifiers (`*`, `+`, `{n,}`). safe-regex2 only rejects nested
     * quantifiers or more than 25 repetitions, but a chain like `.*.*.*.*.*Z` stays polynomial
     * (length^5 steps per line) and still freezes the event loop on a long scan. Unset = no cap
     * (admin-written parsing regexes legitimately hold many `\S+` groups).
     */
    maxUnboundedQuantifiers?: number;
}

/**
 * Count `*`, `+` and `{n,}` quantifiers outside character classes and escapes.
 * A `?`, `*` or `+` right after a quantifier is a lazy/possessive marker, not a new quantifier.
 */
export function countUnboundedQuantifiers(pattern: string): number {
    let count = 0;
    let inClass = false;
    let prevWasQuantifier = false;
    for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        if (c === '\\') { i++; prevWasQuantifier = false; continue; }
        if (inClass) { if (c === ']') inClass = false; continue; }
        if (c === '[') { inClass = true; prevWasQuantifier = false; continue; }
        if ((c === '*' || c === '+') && !prevWasQuantifier) { count++; prevWasQuantifier = true; continue; }
        if (c === '{') {
            const m = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i));
            if (m) {
                if (m[2] !== undefined && m[3] === '') count++;
                i += m[0].length - 1;
                prevWasQuantifier = true;
                continue;
            }
        }
        prevWasQuantifier = c === '?' && !prevWasQuantifier;
    }
    return count;
}

/**
 * Validate a user-provided regex string for safety before compiling.
 * Returns the compiled RegExp or throws with a user-friendly message.
 */
export function compileSafeRegex(pattern: string, flags?: string, options: SafeRegexOptions = {}): RegExp {
    const trimmed = pattern.trim();
    const maxLength = options.maxLength ?? MAX_REGEX_LENGTH;

    if (trimmed.length > maxLength) {
        throw new Error(`Regex too long (max ${maxLength} chars)`);
    }

    if (options.maxUnboundedQuantifiers !== undefined
        && countUnboundedQuantifiers(trimmed) > options.maxUnboundedQuantifiers) {
        throw new Error(`Regex rejected: more than ${options.maxUnboundedQuantifiers} unbounded quantifiers (*, +, {n,}); use bounded ones like {1,3}`);
    }

    if (!safeRegex(trimmed)) {
        throw new Error('Regex rejected: potential catastrophic backtracking (ReDoS)');
    }

    // Intentional: user-configured regex for log parsing, validated by safe-regex2 above
    return new RegExp(trimmed, flags); // CodeQL[js/regex-injection]: safe-regex2 validated
}
