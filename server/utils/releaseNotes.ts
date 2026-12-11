/**
 * One-line summary of release notes, for the update banner.
 *
 * Release bodies are the CHANGELOG section: "### For users" then
 * "### Technical", each a bullet list. The banner shows the first user-facing
 * bullet (its bold title when it has one) and how many other bullets follow.
 */

export interface ReleaseSummary {
    headline: string;
    /** Other top-level bullets in the same section */
    more: number;
}

const MAX_HEADLINE = 120;
const COMMIT_PREFIX_RE = /^(feat|fix|chore|style|docs|refactor|perf|release)(\([^)]*\))?!?:\s*(v\d+\.\d+\.\d+,?\s*)?/i;
const BULLET_RE = /^[-*]\s+/;

function stripMarkdown(text: string): string {
    return text
        .replaceAll(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replaceAll(/\*\*([^*]+)\*\*/g, '$1')
        .replaceAll(/`([^`]+)`/g, '$1')
        .replaceAll(/\s+/g, ' ')
        .trim();
}

function shorten(text: string): string {
    if (text.length <= MAX_HEADLINE) return text;
    return text.slice(0, MAX_HEADLINE).replace(/\s+\S*$/, '') + '…';
}

/** Lines of the "For users" section when there is one, else the whole text. */
function userSection(lines: string[]): string[] {
    const start = lines.findIndex(l => /^#{2,4}\s+for users\b/i.test(l.trim()));
    if (start === -1) return lines;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex(l => /^#{1,4}\s/.test(l.trim()));
    return end === -1 ? rest : rest.slice(0, end);
}

export function summarizeReleaseNotes(notes: string | undefined): ReleaseSummary | undefined {
    if (!notes?.trim()) return undefined;
    const lines = userSection(notes.split('\n'));
    // Top-level bullets only (no indentation): nested ones detail their parent
    const bullets = lines.filter(l => BULLET_RE.test(l));
    if (bullets.length > 0) {
        const first = bullets[0].replace(BULLET_RE, '');
        // "**Title:** details" → "Title"; keep the whole line when there is no bold title
        const title = /^\*\*([^*]+?):?\*\*/.exec(first)?.[1];
        const headline = stripMarkdown(title ?? first).replace(/:$/, '');
        return { headline: shorten(headline), more: bullets.length - 1 };
    }
    const firstText = lines.map(l => l.trim()).find(l => l && !l.startsWith('#') && !/^-{3,}$/.test(l));
    if (!firstText) return undefined;
    return { headline: shorten(stripMarkdown(firstText.replace(COMMIT_PREFIX_RE, ''))), more: 0 };
}
