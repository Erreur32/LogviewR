import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const read = (dir: string): string => readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.includes('__tests__'))
    .map((f) => readFileSync(path.join(dir, f), 'utf8')).join('\n');

test('every translated server error is a code the server still sends', () => {
    const { serverErrors } = JSON.parse(readFileSync('src/locales/fr.json', 'utf8')) as { serverErrors: Record<string, string> };
    const server = read('server');
    for (const code of Object.keys(serverErrors)) assert.ok(server.includes(`'${code}'`), code);
});

test('every step of the error scan has its text', () => {
    const { dashboard } = JSON.parse(readFileSync('src/locales/fr.json', 'utf8')) as { dashboard: { errorSummarySteps: Record<string, string> } };
    const steps = [...readFileSync('server/services/errorSummaryService.ts', 'utf8').matchAll(/onProgress\?\.\(\{ step: '(\w+)'/g)].map((m) => m[1]);
    assert.ok(steps.length >= 9);
    for (const step of steps) assert.ok(dashboard.errorSummarySteps[step], step);
});
