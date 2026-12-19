/**
 * Error file details modal (Analysis page)
 *
 * Opened by a click on a file row and kept open until closed (X, Escape or a click outside):
 * status/level counts, top errors, suspicious entries and unique messages by severity, with
 * one log line per row, as wide as the screen allows.
 */

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Info, X, ExternalLink, Server, ShieldAlert } from 'lucide-react';
import { DomainInitial } from '../ui/DomainInitial';
import { formatBytes } from '../../utils/constants';
import { getErrorExplanation } from '../../utils/errorExplanations';
import type { ErrorFileSummary, UniqueErrorSample } from './ErrorFilesCard';
import { displayPath, logFileName } from '../../utils/logPath';

const SEVERITY_ORDER: ('error' | 'warn' | 'info' | 'debug')[] = ['error', 'warn', 'info', 'debug'];
const SEVERITY_LABEL: Record<(typeof SEVERITY_ORDER)[number], string> = {
    error: 'dashboard.severityError',
    warn: 'dashboard.severityWarn',
    info: 'dashboard.severityInfo',
    debug: 'dashboard.severityDebug'
};
const LEVEL_COLOR: Record<string, string> = {
    error: 'text-red-400',
    warn: 'text-amber-400',
    info: 'text-blue-400'
};
const WEB_PLUGINS = ['apache', 'nginx', 'npm'];
const MAX_SAMPLES = 5;

/** Maps a SuspiciousFinding category (raw or "injection:<sub>") to its i18n key. */
function suspiciousCategoryKey(category: string): string {
    const sub = category.startsWith('injection:') ? category.slice('injection:'.length) : category;
    return `dashboard.suspiciousCategory.${sub}`;
}

const LevelTag: React.FC<{ level: string }> = ({ level }) => (
    <span className={`uppercase text-[10px] font-semibold ${LEVEL_COLOR[level] ?? 'text-gray-400'}`}>{level}</span>
);

const Badge: React.FC<{ className: string; label: string; value: number | undefined }> = ({ className, label, value }) =>
    (value ?? 0) > 0 ? <span className={`text-xs px-1.5 py-0.5 rounded ${className}`}>{label}: {value}</span> : null;

/**
 * One log line on a single row. Count and level sit in narrow fixed-width columns shared by
 * every list, so messages start at the same x. Suspicious entries have no level: their
 * category goes in `prefix`, at the start of the message column, so its long names
 * ("path traversal"...) no longer widen the level column for every list.
 * The message is cut with … only past the modal width; full text in its title.
 */
const SampleLine: React.FC<{ count: number; tag?: React.ReactNode; prefix?: React.ReactNode; message: string; border: string; extra?: React.ReactNode }> = ({ count, tag, prefix, message, border, extra }) => (
    <li className={`text-xs text-gray-300 font-mono pl-2 border-l-2 ${border}`}>
        <span className="flex items-center gap-2">
            <span className="w-12 shrink-0 text-right text-gray-500 tabular-nums">×{count}</span>
            <span className="w-12 shrink-0">{tag}</span>
            {prefix}
            <span className="flex-1 min-w-0 truncate" title={message}>{message}</span>
            {extra}
        </span>
    </li>
);

interface ErrorFileDetailsModalProps {
    file: ErrorFileSummary;
    onClose: () => void;
    onOpenFile: (pluginId: string, filePath: string, logType: string) => void;
}

export const ErrorFileDetailsModal: React.FC<ErrorFileDetailsModalProps> = ({ file, onClose, onOpenFile }) => {
    const { t } = useTranslation();

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        globalThis.addEventListener('keydown', onKey);
        return () => globalThis.removeEventListener('keydown', onKey);
    }, [onClose]);

    const suspicious = file.suspiciousFindings ?? [];
    const topErrors = file.topErrors ?? [];
    const hasSamples = topErrors.length > 0 || SEVERITY_ORDER.some((sev) => (file.uniqueErrorsBySeverity[sev]?.length ?? 0) > 0);
    const isWeb = WEB_PLUGINS.includes(file.pluginId);
    // Same width for every suspicious badge of the file (monospace: 1ch per letter, + padding)
    const suspiciousBadgeWidth = `calc(${Math.max(0, ...suspicious.map((f) => t(suspiciousCategoryKey(f.category)).length))}ch + 0.75rem)`;

    const explanationIcon = (sample: UniqueErrorSample) => {
        const explanation = isWeb ? getErrorExplanation(sample.message, sample.level) : null;
        if (!explanation) return undefined;
        const text = `${t('dashboard.possibleExplanation')}: ${explanation.explanation}\n${t('dashboard.howToFix')}: ${explanation.howToFix}${explanation.possibleIntrusion ? `\n${t('dashboard.suspiciousIntrusion')}` : ''}`;
        return <span className="shrink-0 text-blue-400 cursor-help" title={text}><Info size={12} /></span>;
    };

    return createPortal(
        <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2"
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={file.fileName}
                className="bg-[#121212] border border-gray-700 rounded-lg w-[96vw] max-h-[92vh] flex flex-col"
            >
                <div className="flex items-start justify-between gap-4 p-5 border-b border-gray-800">
                    <div className="flex items-start gap-3 min-w-0">
                        <div className="p-2 bg-red-500/20 rounded-lg shrink-0">
                            <ShieldAlert size={22} className="text-red-400" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-lg font-semibold text-white break-all">{logFileName(file.filePath)}</h2>
                            <p className="text-xs text-gray-500 font-mono break-all">{displayPath(file.filePath)}</p>
                            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-gray-300">
                                {file.fileSizeBytes != null && <span className="text-yellow-400">{formatBytes(file.fileSizeBytes)}</span>}
                                {file.analyzedLastLines != null && (
                                    <span className="text-gray-400">{t('dashboard.errorSummaryAnalyzedLastLines', { count: file.analyzedLastLines.toLocaleString() })}</span>
                                )}
                                {file.domain && (
                                    <span className="flex items-center gap-1.5">
                                        <DomainInitial domain={file.domain} size={14} />
                                        {[file.domain, ...(file.aliases ?? [])].join(', ')}
                                    </span>
                                )}
                                {file.machine && (
                                    <span className="flex items-center gap-1.5"><Server size={13} className="text-cyan-400" />{file.machine}</span>
                                )}
                            </div>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => onOpenFile(file.pluginId, file.filePath, file.logType)}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg border border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/15 text-sm transition-colors"
                        >
                            <ExternalLink size={16} />
                            {t('dashboard.openInLogViewer')}
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="text-gray-400 hover:text-white transition-colors p-2 hover:bg-gray-800 rounded-lg"
                            aria-label={t('common.close')}
                            title={t('common.close')}
                        >
                            <X size={20} />
                        </button>
                    </div>
                </div>

                <div className="p-5 space-y-4 overflow-y-auto">
            <div className="flex flex-wrap gap-2">
                <Badge className="text-amber-400 bg-amber-500/20" label={t('dashboard.badge4xx')} value={file.count4xx} />
                <Badge className="text-red-400 bg-red-500/20" label={t('dashboard.badge5xx')} value={file.count5xx} />
                <Badge className="text-blue-400 bg-blue-500/20" label={t('dashboard.badge3xx')} value={file.count3xx} />
                <Badge className="text-red-400 bg-red-500/20" label={t('dashboard.badgeError')} value={file.countErrorTag} />
                <Badge className="text-amber-400 bg-amber-500/20" label={t('dashboard.badgeWarn')} value={file.countWarnTag} />
                <Badge
                    className="text-red-300 bg-red-600/30 font-semibold"
                    label={`⚠ ${t('dashboard.badgeSuspicious')}`}
                    value={suspicious.reduce((sum, f) => sum + f.count, 0)}
                />
            </div>

            {!hasSamples && <p className="text-xs text-gray-500 italic">{t('dashboard.errorDetailComingSoon')}</p>}

            {topErrors.length > 0 && (
                <div>
                    <p className="text-xs font-medium text-gray-400 mb-1">{t('dashboard.errorSummaryTopErrorsTitle')} ({topErrors.length})</p>
                    <ul className="space-y-0.5">
                        {topErrors.slice(0, MAX_SAMPLES).map((sample, i) => (
                            <SampleLine
                                key={`top-${i}-${sample.message.slice(0, 40)}`}
                                count={sample.count}
                                border="border-cyan-600/60"
                                tag={<LevelTag level={sample.level} />}
                                message={sample.message}
                            />
                        ))}
                    </ul>
                </div>
            )}

            {suspicious.length > 0 && (
                <div>
                    <p className="text-xs font-medium text-red-400 mb-1">{t('dashboard.badgeSuspicious')} ({suspicious.length})</p>
                    <ul className="space-y-0.5">
                        {suspicious.map((finding, i) => (
                            <SampleLine
                                key={`suspicious-${i}-${finding.category}`}
                                count={finding.count}
                                border="border-red-500/60"
                                prefix={
                                    <span
                                        className="shrink-0 px-1.5 rounded bg-red-500/15 uppercase text-[10px] font-semibold text-red-400 text-left"
                                        style={{ width: suspiciousBadgeWidth }}
                                    >
                                        {t(suspiciousCategoryKey(finding.category))}
                                    </span>
                                }
                                message={finding.sample}
                            />
                        ))}
                    </ul>
                </div>
            )}

            {SEVERITY_ORDER.map((sev) => {
                const samples = file.uniqueErrorsBySeverity[sev];
                if (!samples?.length) return null;
                return (
                    <div key={sev}>
                        <p className="text-xs font-medium text-gray-400 mb-1">{t(SEVERITY_LABEL[sev])} ({samples.length})</p>
                        <ul className="space-y-0.5">
                            {samples.slice(0, MAX_SAMPLES).map((sample, i) => (
                                <SampleLine
                                    key={`${sev}-${i}-${sample.message.slice(0, 40)}`}
                                    count={sample.count}
                                    border="border-gray-600"
                                    tag={<LevelTag level={sample.level || sev} />}
                                    message={sample.message}
                                    extra={explanationIcon(sample)}
                                />
                            ))}
                            {samples.length > MAX_SAMPLES && (
                                <li className="text-xs text-gray-500 pl-2">+{samples.length - MAX_SAMPLES} {t('dashboard.moreErrors')}</li>
                            )}
                        </ul>
                    </div>
                );
            })}
                </div>
            </div>
        </div>,
        document.body
    );
};
