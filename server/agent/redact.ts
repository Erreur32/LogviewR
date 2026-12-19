/**
 * Hides the usual secrets of log lines before they leave the machine. Known shapes only: a secret
 * written in another way is sent as it is.
 */

const RULES: [RegExp, string][] = [
    // ?token=..., &api_key=..., password=... in a URL or a message
    [/\b((?:[a-z0-9]{1,20}[_-]){0,3}(?:token|secret|password|passwd|pwd|api_?key|apikey|signature|sig|jwt)=)[^&\s"'\\]+/gi, '$1***'],
    [/\b((?:Bearer|Basic) )[\w.~+/=-]{8,}/gi, '$1***'],
    // JSON web token, wherever it is
    [/\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]*/g, '***'],
    // https://user:password@host
    [/(:\/\/[^/\s:@"']{1,100}:)[^/\s@"']{1,200}@/g, '$1***@']
];

export function redact(text: string): string {
    return RULES.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);
}
