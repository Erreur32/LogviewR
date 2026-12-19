/**
 * Categorized URL patterns used to flag suspicious/attack-like access log requests.
 * This module is the canonical source for injection pattern matching (the old
 * plugins/analysis prototype was removed in v0.18.7).
 */

export interface InjectionPattern {
    category: string;
    test: (url: string) => boolean;
}

/**
 * True when `second` appears after `first` (both lower case). Same as /first.*second/i, but
 * linear: anyone can write a long URL in an access log, and the regex was quadratic on it.
 */
const followedBy = (first: string, second: string) => (url: string): boolean => {
    const lower = url.toLowerCase();
    const i = lower.indexOf(first);
    return i !== -1 && lower.includes(second, i + first.length);
};
const matches = (pattern: RegExp) => (url: string): boolean => pattern.test(url);

export const INJECTION_PATTERNS: InjectionPattern[] = [
    { category: 'path-traversal', test: matches(/\.\./) },
    { category: 'xss', test: matches(/<script/i) },
    { category: 'sqli', test: followedBy('union', 'select') },
    { category: 'code-injection', test: matches(/eval\(/i) },
    { category: 'command-injection', test: followedBy('.php?', 'cmd=') },
    { category: 'sensitive-file', test: matches(/\.env/i) },
    { category: 'admin-probe', test: matches(/wp-admin/i) },
    { category: 'admin-probe', test: matches(/phpmyadmin/i) }
];
