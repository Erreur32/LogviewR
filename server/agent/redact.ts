/**
 * Hides the usual secrets of log lines before they leave the machine. Known shapes only: a secret
 * written in another way is sent as it is.
 */

const RULES: [RegExp, string][] = [
    // ?token=..., &api_key=..., password=... in a URL or a message
    [/\b((?:[a-z0-9]{1,20}[_-]){0,3}(?:token|secret|password|passwd|pwd|api_?key|apikey|signature|sig|jwt)=)[^&\s"'\\]+/gi, '$1***'],
    [/\b((?:Bearer|Basic) )[\w.~+/=-]{8,}/gi, '$1***'],
    // https://user:password@host
    [/(:\/\/[^/\s:@"']{1,100}:)[^/\s@"']{1,200}@/g, '$1***@']
];

/**
 * JSON web tokens, wherever they are: eyJ..., a dot, a part, a dot, a part. Cut at the dots rather
 * than found by one pattern, which takes minutes on a long line made for that.
 */
function hideWebTokens(text: string): string {
    if (!text.includes('eyJ')) return text;
    return text.replace(/[\w.-]{14,}/g, (run) => {
        const parts = run.split('.');
        const kept: string[] = [];
        for (let i = 0; i < parts.length; i++) {
            const start = i + 2 < parts.length && parts[i + 1].length >= 5 ? parts[i].search(/\beyJ[\w-]{5}/) : -1;
            kept.push(start === -1 ? parts[i] : `${parts[i].slice(0, start)}***`);
            if (start !== -1) i += 2;
        }
        return kept.join('.');
    });
}

export function redact(text: string): string {
    return RULES.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), hideWebTokens(text));
}
