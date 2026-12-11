import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeReleaseNotes } from '../releaseNotes.js';

describe('summarizeReleaseNotes', () => {
    it('takes the bold title of the first user-facing bullet and counts the others', () => {
        const body = [
            '### For users',
            '',
            '- **Log search no longer clears itself** ([#47](https://x/47)): typing in the search field...',
            '- **Favorites:** star a log file.',
            '  - nested detail, not counted',
            '',
            '### Technical',
            '',
            '- `LogFilters.tsx`: skipped when hideSearch.',
        ].join('\n');
        assert.deepEqual(summarizeReleaseNotes(body), { headline: 'Log search no longer clears itself', more: 1 });
    });

    it('handles a title with the colon inside the bold markers', () => {
        const body = '### For users\n\n- **BanviewR icon:** the header shows the real favicon.';
        assert.deepEqual(summarizeReleaseNotes(body), { headline: 'BanviewR icon', more: 0 });
    });

    it('uses the whole bullet, without markdown, when there is no bold title', () => {
        const body = '### Technical\n\n- CodeQL fixes on `main`: the [geo routes](https://x) check the IP.';
        assert.deepEqual(summarizeReleaseNotes(body), { headline: 'CodeQL fixes on main: the geo routes check the IP.', more: 0 });
    });

    it('strips the conventional commit prefix of a commit message fallback', () => {
        assert.deepEqual(
            summarizeReleaseNotes('fix: v0.17.14, log search no longer clears itself (#47)'),
            { headline: 'log search no longer clears itself (#47)', more: 0 }
        );
    });

    it('shortens long headlines on a word boundary', () => {
        const s = summarizeReleaseNotes('- ' + 'word '.repeat(60));
        assert.ok(s && s.headline.length <= 121 && s.headline.endsWith('…'));
    });

    it('returns undefined for empty notes', () => {
        assert.equal(summarizeReleaseNotes(undefined), undefined);
        assert.equal(summarizeReleaseNotes('  \n### For users\n'), undefined);
    });
});
