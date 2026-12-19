import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HardDrive, RefreshCw, Archive, AlertTriangle, Server } from 'lucide-react';
import { api } from '../../api/client';
import { getPluginIcon } from '../../utils/pluginIcons';
import { Tooltip } from '../ui/Tooltip';
import { formatBytes } from '../../utils/constants';
import { displayPath, isReceivedLog, logFileName } from '../../utils/logPath';
import { InfoTooltip, TT } from '../ui/InfoTooltip';
import { MachineBadge } from '../ui/MachineBadge';
import { shareOfEach } from '../../stores/machinesStore';
import { DomainInitial } from '../ui/DomainInitial';
import { Switch } from '../settings/SettingsUi';
import { CollapsibleCard } from '../settings/SettingsUi';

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
const isRotated = (filePath: string) => !isReceivedLog(filePath) && /[.-]\d+(\.(gz|bz2|xz))?$/i.test(filePath);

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
    /** Received logs: path on the machine that sent it */
    originPath?: string;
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
    /** Machine whose files are listed, or ALL_MACHINES */
    machineId: string;
    limit?: number;
}

export const LargestFilesCard: React.FC<Props> = ({ machineId, limit = 20 }) => {
    const { t, i18n } = useTranslation();
    const [files, setFiles] = useState<LargestFileEntry[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isExpanded, setIsExpanded] = useState(false);
    const [hideGz, setHideGz] = useState(false);
    const [hideRotated, setHideRotated] = useState(false);
    const [showAll, setShowAll] = useState(false);

    useEffect(() => {
        let cancelled = false;
        const fetchFiles = async (quick: boolean = false): Promise<void> => {
            setIsLoading(true);
            try {
                const quickParam = quick ? '&quick=true' : '';
                const response = await api.get<{ files: LargestFileEntry[]; total: number }>(
                    `/api/log-viewer/largest-files?limit=${limit}&machine=${encodeURIComponent(machineId)}${quickParam}`
                );
                if (cancelled) return;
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
                if (!cancelled) setIsLoading(false);
            }
        };
        void fetchFiles(true);
        return () => { cancelled = true; };
    }, [limit, machineId]);

    const filtered = files.filter(f => {
        const lower = f.path.toLowerCase();
        if (hideGz && (lower.endsWith('.gz') || lower.endsWith('.tgz'))) return false;
        if (hideRotated && !isReceivedLog(f.path) && /\.log\.\d+$/.test(lower)) return false;
        return true;
    });

    const displayed = showAll ? filtered : shareOfEach(filtered, 10);
    const filesOverThreshold = filtered.filter(f => f.size > LARGE_FILE_THRESHOLD);
    const thresholdLabel = formatBytes(LARGE_FILE_THRESHOLD);

    return (
        <CollapsibleCard
            icon={HardDrive}
            color={filesOverThreshold.length > 0 ? 'bg-red-500/15 text-red-400' : 'bg-orange-500/15 text-orange-400'}
            title={t('analytics.largestFilesTitle')}
            description={t('analytics.largestFilesDesc')}
            badge={filesOverThreshold.length > 0 && (
                <span className="flex items-center gap-1.5 px-2.5 py-1 bg-red-500/10 border border-red-500/30 rounded-full">
                    <AlertTriangle size={13} className="text-red-400" />
                    <span className="text-xs font-semibold text-red-400 whitespace-nowrap">
                        {filesOverThreshold.length} &gt; {thresholdLabel}
                    </span>
                </span>
            )}
            expanded={isExpanded}
            onToggle={() => setIsExpanded(prev => !prev)}
        >
                    {/* Filter bar */}
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3.5">
                        {([
                            [showAll, setShowAll, t('analytics.showAll')],
                            [hideGz, setHideGz, t('analytics.hideGz')],
                            [hideRotated, setHideRotated, t('analytics.hideRotated')],
                        ] as const).map(([checked, set, label]) => (
                            <label key={label} className="flex items-center gap-2 cursor-pointer select-none">
                                <Switch enabled={checked} onChange={set} label={label} />
                                <span className="text-sm text-gray-300">{label}</span>
                            </label>
                        ))}
                        {isLoading && <RefreshCw size={13} className="text-gray-500 animate-spin ml-auto" />}
                    </div>

                    <div className="py-3.5">
                    {isLoading ? (
                        <div className="flex items-center justify-center py-6">
                            <RefreshCw className="w-5 h-5 text-gray-500 animate-spin" />
                            <span className="ml-2 text-gray-500 text-sm">{t('analytics.loading')}</span>
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="rounded-lg px-4 py-2.5 border lv-border lv-inset">
                            <div className="text-sm text-gray-500">{t('analytics.noFilesFound')}</div>
                        </div>
                    ) : (
                        <div className="rounded-lg border lv-border lv-inset overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full">
                                    <thead className="lv-muted border-b lv-border">
                                        <tr>
                                            <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">#</th>
                                            <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('analytics.tablePlugin')}</th>
                                            <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('analytics.tablePath')}</th>
                                            <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('analytics.tableDomain')}</th>
                                            <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('analytics.tableSize')}</th>
                                            <th className="px-4 py-2.5 text-center text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('analytics.tableType')}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y lv-divide">
                                        {displayed.map((file, index) => {
                                            const isOversize = file.size > LARGE_FILE_THRESHOLD;
                                            return (
                                            <tr key={`${file.pluginId}:${file.path}:${index}`} className={`hover:bg-white/[0.03] transition-colors ${isOversize ? 'bg-red-500/5 border-l-2 border-l-red-500/40' : ''}`}>
                                                <td className="px-4 py-2.5 text-sm text-gray-400 font-mono">{index + 1}</td>
                                                <td className="px-4 py-2.5">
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
                                                <td className="px-4 py-2.5">
                                                    <div className="flex items-center gap-2">
                                                    <MachineBadge filePath={file.path} />
                                                    <InfoTooltip
                                                        title={logFileName(file.path)}
                                                        color="muted"
                                                        width={360}
                                                        bodyNode={<>
                                                            {TT.section(t('analytics.tooltipFullPath'))}
                                                            {TT.info(displayPath(file.originPath ?? file.path))}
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
                                                    </InfoTooltip>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-2.5">
                                                    {/* Web logs only (Apache, Nginx, NPM): favicon fetched by the server, LAN sites too */}
                                                    {file.machine && !file.domain ? (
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
                                                <td className="px-4 py-2.5 text-right">
                                                    <span className={`text-sm font-semibold whitespace-nowrap flex items-center justify-end gap-1.5 ${isOversize ? 'text-red-400' : 'text-white'}`}>
                                                        {isOversize && <AlertTriangle size={13} className="text-red-400 shrink-0" />}
                                                        {formatBytes(file.size)}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-2.5 text-center">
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
                                <div className="px-4 py-2 border-t lv-border text-xs text-gray-600">
                                    {t('analytics.filesDisplayed', { count: filtered.length })}
                                </div>
                            )}
                        </div>
                    )}
                </div>
        </CollapsibleCard>
    );
};
