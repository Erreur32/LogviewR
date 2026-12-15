import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findEmptyColumns, getColumnAlign, getColumnLabelKey, isEmptyCellValue, resolveVisibleColumns } from '../logColumns.js';
import type { LogEntry } from '../../../types/logViewer.js';

const rows = [
    { timestamp: '2026-12-15', ip: '1.2.3.4', upstream: '-', cache: '', message: '' },
    { timestamp: '2026-12-15', ip: '5.6.7.8', upstream: null, cache: ' ', message: '' },
] as unknown as LogEntry[];
const cols = ['timestamp', 'ip', 'upstream', 'cache', 'message'];

test('empty cells: null, blank and "-"', () => {
    for (const v of [null, undefined, '', '  ', '-']) assert.equal(isEmptyCellValue(v), true);
    for (const v of ['0', 0, 'x', false]) assert.equal(isEmptyCellValue(v), false);
});

test('empty columns never include the date or the message', () => {
    assert.deepEqual([...findEmptyColumns(cols, rows)].sort(), ['cache', 'upstream']);
});

test('no lines: no column is called empty', () => {
    assert.equal(findEmptyColumns(cols, []).size, 0);
});

test('a manual choice wins over the empty rule', () => {
    const empty = findEmptyColumns(cols, rows);
    assert.deepEqual(resolveVisibleColumns(cols, empty, {}), ['timestamp', 'ip', 'message']);
    assert.deepEqual(resolveVisibleColumns(cols, empty, { cache: true, ip: false }), ['timestamp', 'cache', 'message']);
});

test('label keys use aliases, unknown columns have none', () => {
    assert.equal(getColumnLabelKey('timestamp'), 'logViewer.table.columns.date');
    assert.equal(getColumnLabelKey('User-Agent'), 'logViewer.table.columns.useragent');
    assert.equal(getColumnLabelKey('statusCode'), 'logViewer.table.columns.status');
    assert.equal(getColumnLabelKey('someCustomField'), null);
});

test('alignment: figures right, badges centered, text left', () => {
    assert.equal(getColumnAlign('size'), 'right');
    assert.equal(getColumnAlign('status'), 'center');
    assert.equal(getColumnAlign('url'), 'left');
});
