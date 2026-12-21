/**
 * Sorting of the "largest files" table: one column at a time, size first by default.
 */

export type FileSortKey = 'size' | 'plugin' | 'path' | 'domain' | 'type';
export type SortDirection = 'asc' | 'desc';
export interface FileSort { key: FileSortKey; dir: SortDirection }

interface SortableFile {
    path: string;
    size: number;
    pluginName: string;
    type: string;
    domain?: string;
    machine?: string;
}

export const DEFAULT_FILE_SORT: FileSort = { key: 'size', dir: 'desc' };

const textOf: Record<Exclude<FileSortKey, 'size'>, (file: SortableFile) => string> = {
    plugin: (file) => file.pluginName,
    path: (file) => file.path,
    domain: (file) => file.domain ?? file.machine ?? '',
    type: (file) => file.type,
};

/** New sort after a click on a column: same column flips, another one starts large first for size, A to Z for text */
export function nextSort(current: FileSort, key: FileSortKey): FileSort {
    if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
    return { key, dir: key === 'size' ? 'desc' : 'asc' };
}

/** Sorted copy; ties are broken by size, largest first. Empty text goes last whatever the direction. */
export function sortFiles<T extends SortableFile>(files: T[], sort: FileSort): T[] {
    const sign = sort.dir === 'asc' ? 1 : -1;
    const bySize = (a: T, b: T) => b.size - a.size;
    if (sort.key === 'size') return [...files].sort((a, b) => sign * (a.size - b.size));
    const text = textOf[sort.key];
    return [...files].sort((a, b) => {
        const [ta, tb] = [text(a), text(b)];
        if (Boolean(ta) !== Boolean(tb)) return ta ? -1 : 1;
        return sign * ta.localeCompare(tb, undefined, { sensitivity: 'base', numeric: true }) || bySize(a, b);
    });
}
