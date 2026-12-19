/** French and English stay in step: same keys, same values to fill in, nothing empty. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

type Tree = { [key: string]: string | Tree };

/** Texts by key, with the plural forms of a key together */
function textsOf(language: string): Map<string, string[]> {
    const texts = new Map<string, string[]>();
    const walk = (tree: Tree, prefix: string): void => {
        for (const [name, value] of Object.entries(tree)) {
            if (typeof value !== 'string') { walk(value, `${prefix}${name}.`); continue; }
            const key = `${prefix}${name}`.replace(/_(zero|one|two|few|many|other)$/, '');
            texts.set(key, [...(texts.get(key) ?? []), value]);
        }
    };
    walk(JSON.parse(readFileSync(new URL(`../../locales/${language}.json`, import.meta.url), 'utf8')) as Tree, '');
    return texts;
}

const valuesIn = (texts: string[]): string[] => [...new Set(texts.join(' ').match(/\{\{\s*\w+/g) ?? [])].map((v) => v.replace(/\W/g, '')).sort();

describe('translations', () => {
    const fr = textsOf('fr');
    const en = textsOf('en');

    it('has every text in both languages', () => {
        assert.deepEqual([...fr.keys()].filter((key) => !en.has(key)), []);
        assert.deepEqual([...en.keys()].filter((key) => !fr.has(key)), []);
        assert.deepEqual([...fr, ...en].filter(([, texts]) => texts.some((text) => !text.trim())).map(([key]) => key), []);
    });

    it('fills in the same values', () => {
        assert.deepEqual([...fr.keys()].filter((key) => valuesIn(fr.get(key) ?? []).join() !== valuesIn(en.get(key) ?? []).join()), []);
    });
});
