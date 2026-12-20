/**
 * Why LogviewR cannot open a log file or folder (statuses from the server, see
 * server/services/logFileAccess.ts) mapped to their i18n keys under `logAccess`.
 */
import type { TFunction } from 'i18next';

export type LogAccessStatus =
    | 'ok' | 'missing' | 'folder-blocked' | 'unreadable' | 'not-a-file' | 'not-a-folder' | 'outside' | 'replaced';

const KEYS: Record<LogAccessStatus, string> = {
    'ok': 'logAccess.ok',
    'missing': 'logAccess.missing',
    'folder-blocked': 'logAccess.folderBlocked',
    'unreadable': 'logAccess.unreadable',
    'not-a-file': 'logAccess.notAFile',
    'not-a-folder': 'logAccess.notAFolder',
    'outside': 'logAccess.outside',
    'replaced': 'logAccess.replaced',
};

/** Cause of the problem, plus the fix hint when it is a permission matter. */
export function logAccessMessage(t: TFunction, status: LogAccessStatus): string {
    const cause = t(KEYS[status] ?? 'logAccess.unreadable');
    return status === 'folder-blocked' || status === 'unreadable' ? `${cause} ${t('logAccess.hint')}` : cause;
}

/** Short label shown on a file row (the full cause stays in the tooltip). */
export function logAccessShortLabel(t: TFunction, status: LogAccessStatus): string {
    const key = status === 'folder-blocked' ? 'folderBlocked' : status === 'not-a-file' ? 'notAFile' : status === 'not-a-folder' ? 'notAFolder' : status;
    return t(`logAccess.short.${key}`);
}

/** Tooltip of a greyed file in the log menu: the cause, or "empty" for a readable empty file. */
export function lockedFileTooltip(t: TFunction, file: { readable?: boolean; size: number; access?: LogAccessStatus }): string {
    if (file.access && file.access !== 'ok') return logAccessMessage(t, file.access);
    if (file.readable === false) return logAccessMessage(t, 'unreadable');
    return t('logAccess.empty');
}
