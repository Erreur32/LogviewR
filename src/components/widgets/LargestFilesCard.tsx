import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HardDrive, ChevronDown, ChevronUp, RefreshCw, Archive, AlertTriangle, Server } from 'lucide-react';
import { api } from '../../api/client';
import { getPluginIcon } from '../../utils/pluginIcons';
import { Tooltip } from '../ui/Tooltip';
import { formatBytes, displayPath } from '../../utils/constants';
import { F2bTooltip, TT } from '../../pages/fail2ban/helpers';
import { DomainInitial } from '../../pages/fail2ban/DomainInitial';

/** Colour of each family of log types */
const FAMILY_STYLE: Record<string, { color: string; border: string; bg: string }> = {
    access:   { color: '#3fb950', border: 'rgba(63,185,80,.35)',   bg: 'rgba(63,185,80,.08)'   },
    error:    { color: '#e86a65', border: 'rgba(232,106,101,.35)', bg: 'rgba(232,106,101,.08)' },
    system:   { color: '#58a6ff', border: 'rgba(88,166,255,.35)',  bg: 'rgba(88,166,255,.08)'  },
    security: { color: '#e3b341', border: 'rgba(227,179,65,.35)',  bg: 'rgba(227,179,65,.08)'  },
    app:      { color: '#bc8cff', border: 'rgba(188,140,255,.35)', bg: 'rgba(188,140,255,.08)' },
    other:    { color: '#8b949e', border: 'rgba(139,148,158,.35)', bg: 'rgba(139,148,158,.08)' },
};

/** Parser type code -> readable label (logTypes.<key>) and family */
const LOG_TYPES: Record<string, { key: string; family: keyof typeof FAMILY_STYLE }> = {
    access: { key: 'access', family: 'access' },
    error: { key: 'error', family: 'error' },
    syslog: { key: 'system', family: 'system' },
    system: { key: 'system', family: 'system' },
    kern: { key: 'kernel', family: 'system' },
    kernel: { key: 'kernel', family: 'system' },
    daemon: { key: 'services', family: 'system' },
    mail: { key: 'mail', family: 'system' },
    journald: { key: 'journal', family: 'system' },
    'cloud-init': { key: 'cloudInit', family: 'system' },
    auth: { key: 'logins', family: 'security' },
    fail2ban: { key: 'fail2ban', family: 'security' },
    lynis: { key: 'audit', family: 'security' },
    clamav: { key: 'antivirus', family: 'security' },
    packages: { key: 'packages', family: 'app' },
    'php-fpm': { key: 'php', family: 'app' },
    mariadb: { key: 'database', family: 'app' },
    redis: { key: 'redis', family: 'app' },
    nextcloud: { key: 'nextcloud', family: 'app' },
};

/** Rotated copy (.1, .20261215) or compressed archive (.gz, .bz2, .xz): usually old data */
const isRotated = (filePath: string) => /[.-]\d+(\.(gz|bz2|xz))?$/i.test(filePath);

const TypeBadge: React.FC<{ type: string }> = ({ type }) => {
    const { t } = useTranslation();
    const known = LOG_TYPES[type];
    const s = FAMILY_STYLE[known?.family ?? 'other'];
    return (
        <span title={type} style={{
            display: 'inline-block', padding: '.1rem .45rem', borderRadius: 4,
            fontSize: '.7rem', fontWeight: 600, letterSpacing: '.02em',
            color: s.color, border: `1px solid ${s.border}`, background: s.bg,
            whiteSpace: 'nowrap',
        }}>
            {t(`logTypes.${known?.key ?? 'other'}`)}
        </span>
    );
};

/** "compressed" or "rotated" mark next to the type */
const ArchiveBadge: React.FC<{ file: { path: string; isCompressed: boolean } }> = ({ file }) => {
    const { t } = useTranslation();
    if (!file.isCompressed && !isRotated(file.path)) return null;
    const key = file.isCompressed ? 'compressed' : 'rotated';
    return (
        <span
            title={t(`logTypes.${key}Help`)}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-gray-600/60 text-[10px] text-gray-400 whitespace-nowrap"
        >
            <Archive size={10} />
            {t(`logTypes.${key}`)}
        </span>
    );
};

const LARGE_FILE_THRESHOLD = 50 * 1024 * 1024; // 50 MB


interface LargestFileEntry {
    path: string;
    size: number;
    pluginId: string;
    pluginName: string;
    type: string;
    modified: string;
    isCompressed: boolean;
    domain?: string;
    /** Apache: ServerAlias names of the vhost (ServerName is domain) */
    aliases?: string[];
    /** host-system files: name of the machine (no domain) */
    machine?: string;
}

interface Props {
    limit?: number;
}

const Toggle: React.FC<{ checked: boolean; onChange: () => void; color?: string }> = ({ checked, onChange, color = 'bg-amber-500' }) => (
    <div
        role="switch"
        aria-checked={checked}
        onClick={onChange}
        className={`relative w-8 h-4 rounded-full transition-colors duration-150 shrink-0 cursor-pointer ${checked ? color : 'bg-gray-700 hover:bg-gray-600'}`}
    >
        <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow transition-transform duration-150 ${checked ? 'translate-x-4' : 'translate-x-0.5'}`} />
    </div>
);

export const LargestFilesCard: React.FC<Props> = ({ limit = 20 }) => {
    const { t, i18n } = useTranslation();
    const [files, setFiles] = useState<LargestFileEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isExpanded, setIsExpanded] = useState(false);
    const [hideGz, setHideGz] = useState(false);
    const [hideRotated, setHideRotated] = useState(false);
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        const fetchFiles = async (quick: boolean = false): Promise<void> => {
            setIsLoading(true);
            try {
                const quickParam = quick ? '&quick=true' : '';
                const response = await api.get<{ files: LargestFileEntry[]; total: number }>(
                    `/api/log-viewer/largest-files?limit=${limit}${quickParam}`
                );
                if (response.success && response.result) {
                    setFiles(response.result.files);
                    setIsLoading(false);
                    if (quick) {
                        fetchFiles(false).catch(() => {});
                    }
                } else {
                    setIsLoading(false);
                }
            } catch {
                setIsLoading(false);
            }
        };
        fetchFiles(true).catch(() => setIsLoading(false));
    }, [limit]);

    const filtered = files.filter(f => {
        const lower = f.path.toLowerCase();
        if (hideGz && (lower.endsWith('.gz') || lower.endsWith('.tgz'))) return false;
        if (hideRotated && /\.log\.\d+$/.test(lower)) return false;
        return true;
    });

    const displayed = showAll ? filtered : filtered.slice(0, 10);
    const filesOverThreshold = filtered.filter(f => f.size > LARGE_FILE_THRESHOLD);
    const thresholdLabel = formatBytes(LARGE_FILE_THRESHOLD);

    return (
        <section className="bg-theme-tertiary rounded-xl border border-theme-border overflow-hidden">
            <button
                type="button"
                onClick={() => setIsExpanded(prev => !prev)}
                className="w-full flex items-center justify-between p-4 md:p-5 hover:bg-theme-secondary transition-colors"
            >
                <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-lg ${filesOverThreshold.length > 0 ? 'bg-red-500/20' : 'bg-orange-500/20'}`}>
                        <HardDrive size={22} className={filesOverThreshold.length > 0 ? 'text-red-400' : 'text-orange-400'} />
                    </div>
                    <div className="text-left">
                        <h2 className="text-sm md:text-base font-semibold text-theme-primary">
                            {t('analytics.largestFilesTitle')}
                        </h2>
                        <p className="text-xs text-gray-500">{t('analytics.largestFilesDesc')}</p>
                    </div>
                    {filesOverThreshold.length > 0 && (
                        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-red-500/15 border border-red-500/30 rounded-full ml-auto">
                            <AlertTriangle size={13} className="text-red-400" />
                            <span className="text-xs font-semibold text-red-400 whitespace-nowrap">
                                {filesOverThreshold.length} &gt; {thresholdLabel}
                            </span>
                        </div>
                    )}
                </div>
                {isExpanded ? <ChevronUp size={18} className="text-gray-400" /> : <ChevronDown size={18} className="text-gray-400" />}
            </button>

            {isExpanded && (
                <div className="px-4 md:px-6 pb-4 md:pb-6">
                    {/* Filter bar */}
                    <div className="flex flex-wrap items-center gap-3 mb-4">
                        <label className="flex items-center gap-2 cursor-pointer select-none group">
                            <Toggle checked={showAll} onChange={() => setShowAll(v => !v)} color="bg-cyan-500" />
                            <span className="text-xs text-gray-400 group-hover:text-gray-300">{t('analytics.showAll')}</span>
                        </label>
                        <div className="w-px h-4 bg-gray-700" />
                        <label className="flex items-center gap-2 cursor-pointer select-none group">
                            <Toggle checked={hideGz} onChange={() => setHideGz(v => !v)} />
                            <span className="text-xs text-gray-400 group-hover:text-gray-300">{t('analytics.hideGz')}</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer select-none group">
                            <Toggle checked={hideRotated} onChange={() => setHideRotated(v => !v)} />
                            <span className="text-xs text-gray-400 group-hover:text-gray-300">{t('analytics.hideRotated')}</span>
                        </label>
                        {isLoading && <RefreshCw size={13} className="text-gray-500 animate-spin ml-auto" />}
                    </div>

                    {isLoading ? (
                        <div className="flex items-center justify-center py-6">
                            <RefreshCw className="w-5 h-5 text-gray-500 animate-spin" />
                            <span className="ml-2 text-gray-500 text-sm">{t('analytics.loading')}</span>
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="bg-[#0a0a0a] rounded-lg p-4 border border-gray-700">
                            <div className="text-sm text-gray-500">{t('analytics.noFilesFound')}</div>
                        </div>
                    ) : (
                        <div className="bg-[#0a0a0a] rounded-lg border border-gray-700 overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full">
                                    <thead className="bg-[#0f0f0f] border-b border-gray-800">
                                        <tr>
                                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-400 uppercase">#</th>
                                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-400 uppercase">{t('analytics.tablePlugin')}</th>
                                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-400 uppercase">{t('analytics.tablePath')}</th>
                                            <th className="px-4 py-3 text-left text-xs font-semibold text-gray-400 uppercase">{t('analytics.tableDomain')}</th>
                                            <th className="px-4 py-3 text-right text-xs font-semibold text-gray-400 uppercase">{t('analytics.tableSize')}</th>
                                            <th className="px-4 py-3 text-center text-xs font-semibold text-gray-400 uppercase">{t('analytics.tableType')}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-800">
                                        {displayed.map((file, index) => {
                                            const isOversize = file.size > LARGE_FILE_THRESHOLD;
                                            return (
                                            <tr key={`${file.pluginId}:${file.path}:${index}`} className={`hover:bg-[#0f0f0f] transition-colors ${isOversize ? 'bg-red-500/5 border-l-2 border-l-red-500/40' : ''}`}>
                                                <td className="px-4 py-3 text-sm text-gray-400 font-mono">{index + 1}</td>
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-2">
                                                        <img
                                                            src={getPluginIcon(file.pluginId)}
                                                            alt={file.pluginName}
                                                            className="w-4 h-4 flex-shrink-0"
                                                        />
                                                        <span className="text-sm text-gray-300 whitespace-nowrap">{file.pluginName}</span>
                                                        {file.isCompressed && (
                                                            <Tooltip content={t('analytics.compressedFileTooltip')}>
                                                                <Archive size={14} className="text-red-400 cursor-help" />
                                                            </Tooltip>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <F2bTooltip
                                                        title={file.path.split('/').pop() || file.path}
                                                        color="muted"
                                                        width={360}
                                                        bodyNode={<>
                                                            {TT.section(t('analytics.tooltipFullPath'))}
                                                            {TT.info(displayPath(file.path))}
                                                            {TT.sep()}
                                                            {TT.section(t('analytics.tooltipInfo'))}
                                                            {TT.info(t('analytics.tooltipPlugin', { name: file.pluginName }))}
                                                            {TT.info(t('analytics.tooltipType', { type: file.type }))}
                                                            {TT.info(t('analytics.tooltipSize', { size: formatBytes(file.size) }) + (file.size > LARGE_FILE_THRESHOLD ? '  ⚠️ > ' + thresholdLabel : ''))}
                                                            {file.modified && TT.info(t('analytics.tooltipModified', { date: new Date(file.modified).toLocaleDateString(i18n.language) }))}
                                                            {file.domain && <>{TT.sep()}{TT.section(t('analytics.tooltipDomain'))}{TT.row(<DomainInitial domain={file.domain} size={12} />, file.domain)}</>}
                                                        </>}
                                                    >
                                                        <a
                                                            href={`/log/${file.pluginId}?file=${encodeURIComponent(file.path)}`}
                                                            className="text-xs md:text-sm text-blue-400 hover:text-blue-300 font-mono break-all hover:underline"
                                                            onClick={e => e.stopPropagation()}
                                                        >
                                                            {displayPath(file.path)}
                                                        </a>
                                                    </F2bTooltip>
                                                </td>
                                                <td className="px-4 py-3">
                                                    {/* Web logs only (Apache, Nginx, NPM): favicon fetched by the server, LAN sites too */}
                                                    {file.machine ? (
                                                        <div className="flex items-center gap-1.5 min-w-0" title={t('analytics.machineHelp')}>
                                                            <Server size={14} className="text-cyan-400 flex-shrink-0" />
                                                            <span className="text-xs md:text-sm text-gray-300 truncate">{file.machine}</span>
                                                        </div>
                                                    ) : file.domain ? (
                                                        <div className="flex items-center gap-1.5 min-w-0" title={[file.domain, ...(file.aliases ?? [])].join('\n')}>
                                                            <DomainInitial domain={file.domain} size={14} />
                                                            <span className="text-xs md:text-sm text-gray-300 truncate">{file.domain}</span>
                                                            {file.aliases && file.aliases.length > 0 && (
                                                                <span className="text-[10px] text-gray-500 flex-shrink-0">+{file.aliases.length}</span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-xs text-gray-600">-</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 text-right">
                                                    <span className={`text-sm font-semibold whitespace-nowrap flex items-center justify-end gap-1.5 ${isOversize ? 'text-red-400' : 'text-white'}`}>
                                                        {isOversize && <AlertTriangle size={13} className="text-red-400 shrink-0" />}
                                                        {formatBytes(file.size)}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                                        <TypeBadge type={file.type} />
                                                        <ArchiveBadge file={file} />
                                                    </div>
                                                </td>
                                            </tr>
                                        );})}
                                        {!showAll && filtered.length > 10 && (
                                            <tr>
                                                <td colSpan={6} className="px-4 py-2 text-center">
                                                    <button
                                                        onClick={() => setShowAll(true)}
                                                        className="text-xs text-gray-500 hover:text-gray-300 transition-colors"
                                                    >
                                                        {t('analytics.moreFiles', { count: filtered.length - 10 })}
                                                    </button>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            {showAll && (
                                <div className="px-4 py-2 border-t border-gray-800 text-xs text-gray-600">
                                    {t('analytics.filesDisplayed', { count: filtered.length })}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
};
