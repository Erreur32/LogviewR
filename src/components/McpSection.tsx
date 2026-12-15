/**
 * MCP Section
 *
 * Admin panel for LogviewR's MCP (Model Context Protocol) server: enable
 * toggle, write-action policy, human approval queue, derived status/heartbeat,
 * audit trail viewer, API tokens.
 * Layout (model: /settings/analysis): one outer Section, sub tabs, then one card per
 * topic; each setting = label + help on the left, control in the fixed right column.
 *
 * The MCP process itself is a separate stdio process launched by the user's
 * MCP client (Claude Code/Desktop): this panel can only flip the
 * `mcp_enabled` flag it polls per tool-call and read the shared SQLite
 * state it also writes to (mcp_action_audit, mcp_last_seen).
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot, Loader2, RefreshCw, CheckCircle, XCircle, AlertTriangle, Info, ShieldAlert, BookOpen, Key, Copy, Eye, EyeOff, Trash2, Globe, PenLine, Activity, BarChart3, ListChecks, Filter } from 'lucide-react';
import { Section } from './SettingsSection';
import { Switch, NumberField, SettingRow, SettingBlock, SettingsCard, MasterBar, FIELD_CLASS, SubTabBar, type SubTabItem } from './settings/SettingsUi';
import { api } from '../api/client';
import { useNotificationStore } from '../stores/notificationStore';
import { McpApprovalsTab } from './McpApprovalsTab';

type McpSubTab = 'overview' | 'approvals' | 'audit' | 'tokens';

interface McpStatus {
    enabled: boolean;
    lastSeenAt: number | null;
    total: number;
    success: number;
    error: number;
    rejectedUnconfirmed: number;
    pendingCount: number;
}

type McpApprovalMode = 'weakening' | 'all' | 'none';

const APPROVAL_MODE_KEYS: Record<McpApprovalMode, string> = {
    weakening: 'mcp.overview.approvalModeWeakening',
    all: 'mcp.overview.approvalModeAll',
    none: 'mcp.overview.approvalModeNone'
};

interface McpWriteConfig {
    writeEnabled: boolean;
    approvalMode: McpApprovalMode;
}

interface McpAuditEntry {
    id: number;
    actor: string;
    toolName: string;
    params: unknown;
    confirmed: boolean;
    result: string;
    errorMessage?: string | null;
    createdAt: number;
}

type McpTokenScope = 'read' | 'read_write';

interface McpApiTokenRecord {
    id: number;
    name: string;
    tokenPrefix: string;
    scope: McpTokenScope;
    createdBy: string;
    createdAt: number;
    expiresAt: number | null;
    lastUsedAt: number | null;
    revokedAt: number | null;
}

interface McpHttpConfig {
    httpEnabled: boolean;
    allowedIps: string[];
}

const RESULT_BADGE: Record<string, { color: string; labelKey: string }> = {
    success: { color: 'bg-emerald-500/15 text-emerald-400 border-emerald-700/40', labelKey: 'mcp.audit.resultSuccess' },
    error: { color: 'bg-red-500/15 text-red-400 border-red-700/40', labelKey: 'mcp.audit.resultError' },
    rejected_unconfirmed: { color: 'bg-amber-500/15 text-amber-400 border-amber-700/40', labelKey: 'mcp.audit.resultRejectedUnconfirmed' },
    rejected_disabled: { color: 'bg-gray-500/15 text-gray-400 border-gray-700/40', labelKey: 'mcp.audit.resultRejectedDisabled' },
    rejected_rate_limited: { color: 'bg-orange-500/15 text-orange-400 border-orange-700/40', labelKey: 'mcp.audit.resultRejectedRateLimited' },
    rejected_insufficient_scope: { color: 'bg-pink-500/15 text-pink-400 border-pink-700/40', labelKey: 'mcp.audit.resultRejectedInsufficientScope' },
    rejected_write_disabled: { color: 'bg-gray-500/15 text-gray-400 border-gray-700/40', labelKey: 'mcp.audit.resultRejectedWriteDisabled' },
    rejected_guardrail: { color: 'bg-red-500/15 text-red-300 border-red-700/40', labelKey: 'mcp.audit.resultRejectedGuardrail' },
    rejected_pending_limit: { color: 'bg-orange-500/15 text-orange-400 border-orange-700/40', labelKey: 'mcp.audit.resultRejectedPendingLimit' },
    rejected_by_admin: { color: 'bg-gray-500/15 text-gray-300 border-gray-700/40', labelKey: 'mcp.audit.resultRejectedByAdmin' },
    pending_approval: { color: 'bg-amber-500/15 text-amber-300 border-amber-700/40', labelKey: 'mcp.audit.resultPendingApproval' },
    dry_run: { color: 'bg-cyan-500/15 text-cyan-400 border-cyan-700/40', labelKey: 'mcp.audit.resultDryRun' },
};

function formatRelative(t: (key: string, opts?: Record<string, unknown>) => string, ms: number | null): string {
    if (!ms) return t('mcp.overview.lastSeenNever');
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 5) return t('fail2ban.timeAgo.now');
    if (diffSec < 60) return t('fail2ban.timeAgo.secondsAgo', { count: diffSec });
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return t('fail2ban.timeAgo.minutesAgo', { count: diffMin });
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return t('fail2ban.timeAgo.hoursAgo', { count: diffHours });
    const diffDays = Math.floor(diffHours / 24);
    return t('fail2ban.timeAgo.daysAgo', { count: diffDays });
}

/* ---------- Local presentation helpers (MCP screen only) ---------- */

const BTN_SECONDARY = 'flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-700 lv-muted text-xs text-gray-200 hover:bg-[#21262d] hover:border-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';
const BTN_PRIMARY = 'flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';

const NOTE_TONES = {
    info: { icon: Info, cls: 'border-blue-700/30 bg-blue-900/10', iconCls: 'text-blue-400' },
    warn: { icon: AlertTriangle, cls: 'border-amber-700/30 bg-amber-900/10', iconCls: 'text-amber-400' },
    danger: { icon: ShieldAlert, cls: 'border-red-700/30 bg-red-900/10', iconCls: 'text-red-400' }
} as const;

/** Small colored note inside a card (help, warning, danger). */
const Note: React.FC<{ tone: keyof typeof NOTE_TONES; icon?: React.ElementType; children: React.ReactNode }> = ({ tone, icon, children }) => {
    const look = NOTE_TONES[tone];
    const Icon = icon ?? look.icon;
    return (
        <div className="py-3.5">
            <div className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 ${look.cls}`}>
                <Icon size={14} className={`mt-0.5 shrink-0 ${look.iconCls}`} />
                <div className="min-w-0 text-xs text-gray-400 leading-relaxed">{children}</div>
            </div>
        </div>
    );
};

/** Enabled / disabled pill (state shown in words next to a switch). */
const StatePill: React.FC<{ on: boolean; onLabel: string; offLabel: string }> = ({ on, onLabel, offLabel }) => (
    <span className={`flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-full font-medium ${on ? 'bg-emerald-500/15 text-emerald-400' : 'bg-gray-700/40 text-gray-500'}`}>
        {on ? <CheckCircle size={11} /> : <XCircle size={11} />}
        {on ? onLabel : offLabel}
    </span>
);

/** Right column control: state in words, then the switch. */
const StateSwitch: React.FC<{ on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string; onLabel: string; offLabel: string; busy?: boolean }> = ({ on, onChange, disabled, label, onLabel, offLabel, busy }) => (
    <div className="flex items-center gap-3">
        {busy ? <Loader2 size={14} className="animate-spin text-cyan-400" /> : <span className={`text-xs ${on ? 'text-emerald-400' : 'text-gray-500'}`}>{on ? onLabel : offLabel}</span>}
        <Switch enabled={on} onChange={onChange} disabled={disabled} label={label} />
    </div>
);

const CenteredState: React.FC<{ loading?: boolean; text?: string }> = ({ loading, text }) => (
    loading ? (
        <div className="flex items-center justify-center py-10">
            <Loader2 size={22} className="text-gray-400 animate-spin" />
        </div>
    ) : (
        <div className="text-center py-8 text-gray-500">
            <Info size={26} className="mx-auto mb-2" />
            <p className="text-sm">{text}</p>
        </div>
    )
);

const OverviewTab: React.FC = () => {
    const { t } = useTranslation();
    const { addAction } = useNotificationStore();
    const [status, setStatus] = useState<McpStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [httpConfig, setHttpConfig] = useState<McpHttpConfig | null>(null);
    const [httpSaving, setHttpSaving] = useState(false);
    const [allowlistDraft, setAllowlistDraft] = useState('');
    const [writeConfig, setWriteConfig] = useState<McpWriteConfig | null>(null);
    const [writeSaving, setWriteSaving] = useState(false);

    const loadStatus = useCallback(async () => {
        try {
            const res = await api.get<McpStatus>('/api/mcp/status');
            if (res.success && res.result) setStatus(res.result);
        } catch {
            addAction(t('mcp.loadError'), false);
        } finally {
            setLoading(false);
        }
    }, [addAction, t]);

    const loadHttpConfig = useCallback(async () => {
        try {
            const res = await api.get<McpHttpConfig>('/api/mcp/http-config');
            if (res.success && res.result) {
                setHttpConfig(res.result);
                setAllowlistDraft(res.result.allowedIps.join(', '));
            }
        } catch {
            addAction(t('mcp.loadError'), false);
        }
    }, [addAction, t]);

    const loadWriteConfig = useCallback(async () => {
        try {
            const res = await api.get<McpWriteConfig>('/api/mcp/write-config');
            if (res.success && res.result) setWriteConfig(res.result);
        } catch {
            addAction(t('mcp.loadError'), false);
        }
    }, [addAction, t]);

    useEffect(() => { loadStatus(); loadHttpConfig(); loadWriteConfig(); }, [loadStatus, loadHttpConfig, loadWriteConfig]);

    const saveWriteConfig = async (patch: Partial<McpWriteConfig>) => {
        setWriteSaving(true);
        try {
            const res = await api.post<McpWriteConfig>('/api/mcp/write-config', patch);
            if (res.success && res.result) {
                setWriteConfig(res.result);
                addAction(t('mcp.saveSuccess'), true);
            } else {
                addAction(t('mcp.saveError'), false);
            }
        } catch {
            addAction(t('mcp.saveError'), false);
        } finally {
            setWriteSaving(false);
        }
    };

    const toggleEnabled = async () => {
        if (!status) return;
        const next = !status.enabled;
        setSaving(true);
        try {
            const res = await api.post<{ enabled: boolean }>('/api/mcp/config', { enabled: next });
            if (res.success) {
                setStatus(s => (s ? { ...s, enabled: next } : s));
                addAction(t('mcp.saveSuccess'), true);
            } else {
                addAction(t('mcp.saveError'), false);
            }
        } catch {
            addAction(t('mcp.saveError'), false);
        } finally {
            setSaving(false);
        }
    };

    const toggleHttpEnabled = async () => {
        if (!httpConfig) return;
        const next = !httpConfig.httpEnabled;
        setHttpSaving(true);
        try {
            const res = await api.post<McpHttpConfig>('/api/mcp/http-config', { httpEnabled: next });
            if (res.success && res.result) {
                setHttpConfig(res.result);
                addAction(t('mcp.saveSuccess'), true);
            } else {
                addAction(t('mcp.saveError'), false);
            }
        } catch {
            addAction(t('mcp.saveError'), false);
        } finally {
            setHttpSaving(false);
        }
    };

    const saveAllowlist = async () => {
        setHttpSaving(true);
        try {
            const ips = allowlistDraft.split(',').map((s) => s.trim()).filter(Boolean);
            const res = await api.post<McpHttpConfig>('/api/mcp/http-config', { allowedIps: ips });
            if (res.success && res.result) {
                setHttpConfig(res.result);
                setAllowlistDraft(res.result.allowedIps.join(', '));
                addAction(t('mcp.saveSuccess'), true);
            } else {
                addAction(t('mcp.saveError'), false);
            }
        } catch {
            addAction(t('mcp.saveError'), false);
        } finally {
            setHttpSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center gap-2 text-gray-500 text-sm py-6">
                <Loader2 size={14} className="animate-spin" /> {t('common.loading')}
            </div>
        );
    }

    const enabled = !!status?.enabled;
    const writeOn = !!writeConfig?.writeEnabled;
    const httpOn = !!httpConfig?.httpEnabled;
    const stats: { value: number; label: string; cls: string }[] = [
        { value: status?.total ?? 0, label: t('mcp.overview.statsTotal'), cls: 'text-white' },
        { value: status?.success ?? 0, label: t('mcp.overview.statsSuccess'), cls: 'text-emerald-400' },
        { value: status?.error ?? 0, label: t('mcp.overview.statsError'), cls: 'text-red-400' },
        { value: status?.rejectedUnconfirmed ?? 0, label: t('mcp.overview.statsRejected'), cls: 'text-amber-400' }
    ];

    return (
        <div className="space-y-5">
            {/* Master switch: lets the external MCP process run tools */}
            <MasterBar
                title={t('mcp.overview.enabledLabel')}
                help={t('mcp.overview.enabledDesc')}
                switchProps={{ enabled, onChange: () => { void toggleEnabled(); }, disabled: saving }}
                right={saving
                    ? <Loader2 size={14} className="animate-spin text-cyan-400" />
                    : <StatePill on={enabled} onLabel={t('mcp.overview.statusEnabled')} offLabel={t('mcp.overview.statusDisabled')} />}
            />

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                {/* Write actions (fail2ban) */}
                <SettingsCard icon={PenLine} color="bg-amber-500/15 text-amber-400" title={t('mcp.overview.writeTitle')}>
                    <SettingRow label={t('mcp.overview.writeEnabledLabel')} help={t('mcp.overview.writeEnabledDesc')}>
                        <StateSwitch
                            on={writeOn}
                            onChange={(v) => saveWriteConfig({ writeEnabled: v })}
                            disabled={writeSaving || !writeConfig}
                            busy={writeSaving}
                            label={t('mcp.overview.writeEnabledLabel')}
                            onLabel={t('mcp.overview.statusEnabled')}
                            offLabel={t('mcp.overview.statusDisabled')}
                        />
                    </SettingRow>
                    <SettingRow sub label={t('mcp.overview.approvalModeLabel')} help={t('mcp.overview.approvalModeDesc')} htmlFor="mcp-approval-mode">
                        <select
                            id="mcp-approval-mode"
                            title={t(APPROVAL_MODE_KEYS[writeConfig?.approvalMode ?? 'weakening'])}
                            value={writeConfig?.approvalMode ?? 'weakening'}
                            disabled={writeSaving || !writeConfig}
                            onChange={(e) => saveWriteConfig({ approvalMode: e.target.value as McpApprovalMode })}
                            className={`w-48 ${FIELD_CLASS} disabled:opacity-50`}
                        >
                            {(Object.keys(APPROVAL_MODE_KEYS) as McpApprovalMode[]).map((mode) => (
                                <option key={mode} value={mode}>{t(APPROVAL_MODE_KEYS[mode])}</option>
                            ))}
                        </select>
                    </SettingRow>
                    {writeOn && writeConfig?.approvalMode === 'none' && (
                        <Note tone="danger">{t('mcp.overview.approvalNoneWarning')}</Note>
                    )}
                    <Note tone="warn">{t('mcp.overview.promptInjectionNote')}</Note>
                </SettingsCard>

                {/* Remote HTTP transport */}
                <SettingsCard icon={Globe} color="bg-cyan-500/15 text-cyan-400" title={t('mcp.overview.httpTitle')}>
                    <SettingRow label={t('mcp.overview.httpEnabledLabel')} help={t('mcp.overview.httpEnabledDesc')}>
                        <StateSwitch
                            on={httpOn}
                            onChange={() => { void toggleHttpEnabled(); }}
                            disabled={httpSaving || !httpConfig}
                            busy={httpSaving}
                            label={t('mcp.overview.httpEnabledLabel')}
                            onLabel={t('mcp.overview.httpStatusEnabled')}
                            offLabel={t('mcp.overview.httpStatusDisabled')}
                        />
                    </SettingRow>
                    <SettingBlock label={t('mcp.overview.httpAllowlistLabel')} help={t('mcp.overview.httpAllowlistDesc')}>
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                value={allowlistDraft}
                                onChange={(e) => setAllowlistDraft(e.target.value)}
                                placeholder={t('mcp.overview.httpAllowlistPlaceholder')}
                                aria-label={t('mcp.overview.httpAllowlistLabel')}
                                className={`flex-1 min-w-0 font-mono placeholder-gray-500 ${FIELD_CLASS}`}
                            />
                            <button type="button" onClick={saveAllowlist} disabled={httpSaving} className={BTN_SECONDARY}>
                                {t('mcp.overview.httpAllowlistSave')}
                            </button>
                        </div>
                    </SettingBlock>
                    {httpOn && httpConfig?.allowedIps.length === 0 && (
                        <Note tone="warn">{t('mcp.overview.httpAllowlistWarning')}</Note>
                    )}
                </SettingsCard>

                {/* Derived status (heartbeat) */}
                <SettingsCard icon={Activity} color="bg-violet-500/15 text-violet-300" title={t('mcp.overview.statusTitle')}>
                    <SettingRow label={t('mcp.overview.lastSeenLabel')}>
                        <span className="text-sm text-gray-300 sm:text-right tabular-nums">{formatRelative(t, status?.lastSeenAt ?? null)}</span>
                    </SettingRow>
                    <Note tone="info">{t('mcp.overview.architectureNote')}</Note>
                    {!enabled && (
                        <Note tone="warn" icon={BookOpen}>
                            <p className="font-medium text-amber-300">{t('mcp.overview.enableGuideTitle')}</p>
                            <p className="mt-1">{t('mcp.overview.enableGuideIntro')}</p>
                            <p className="mt-1 whitespace-pre-line">{t('mcp.overview.enableGuideSteps')}</p>
                            <p className="mt-1 text-gray-500 italic">{t('mcp.overview.enableGuideDocLink')}</p>
                        </Note>
                    )}
                </SettingsCard>

                {/* Audit counters */}
                <SettingsCard
                    icon={BarChart3}
                    color="bg-cyan-500/15 text-cyan-400"
                    title={t('mcp.overview.statsTitle')}
                    actions={
                        <button type="button" onClick={loadStatus} className={BTN_SECONDARY}>
                            <RefreshCw size={12} />
                            {t('security.refresh')}
                        </button>
                    }
                >
                    <div className="py-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {stats.map((s) => (
                            <div key={s.label} className="rounded-lg border lv-border lv-inset px-3 py-3 text-center">
                                <div className={`text-xl font-semibold tabular-nums ${s.cls}`}>{s.value}</div>
                                <div className="text-xs text-gray-500 mt-1">{s.label}</div>
                            </div>
                        ))}
                    </div>
                </SettingsCard>
            </div>
        </div>
    );
};

const AuditTab: React.FC = () => {
    const { t } = useTranslation();
    const { addAction } = useNotificationStore();
    const [entries, setEntries] = useState<McpAuditEntry[]>([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [toolName, setToolName] = useState('');
    const [actor, setActor] = useState('');
    const [result, setResult] = useState('');
    const [limit, setLimit] = useState(50);

    const loadAudit = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams({ limit: String(limit), offset: '0' });
            if (toolName) params.append('toolName', toolName);
            if (actor) params.append('actor', actor);
            if (result) params.append('result', result);
            const res = await api.get<{ entries: McpAuditEntry[]; total: number }>(`/api/mcp/audit?${params}`);
            if (res.success && res.result) {
                setEntries(res.result.entries);
                setTotal(res.result.total);
            }
        } catch {
            addAction(t('mcp.loadError'), false);
        } finally {
            setLoading(false);
        }
    }, [limit, toolName, actor, result, addAction, t]);

    useEffect(() => { loadAudit(); }, [loadAudit]);

    const formatDate = (ms: number) => new Date(ms).toLocaleString('fr-FR', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'
    });

    return (
        <SettingsCard
            icon={ListChecks}
            color="bg-violet-500/15 text-violet-300"
            title={t('mcp.audit.title')}
            actions={
                <>
                    <span className="text-xs text-gray-500 tabular-nums">{total}</span>
                    <button type="button" onClick={loadAudit} disabled={loading} className={BTN_SECONDARY}>
                        <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
                        {t('security.refresh')}
                    </button>
                </>
            }
        >
            {/* Filters */}
            <div className="py-3.5 flex items-center gap-2 flex-wrap">
                <Filter size={14} className="text-gray-500" />
                <input
                    type="text"
                    value={toolName}
                    onChange={(e) => setToolName(e.target.value)}
                    placeholder={t('mcp.audit.filterTool')}
                    aria-label={t('mcp.audit.filterTool')}
                    className={`w-40 placeholder-gray-500 ${FIELD_CLASS}`}
                />
                <input
                    type="text"
                    value={actor}
                    onChange={(e) => setActor(e.target.value)}
                    placeholder={t('mcp.audit.filterActor')}
                    aria-label={t('mcp.audit.filterActor')}
                    className={`w-40 placeholder-gray-500 ${FIELD_CLASS}`}
                />
                <select
                    value={result}
                    onChange={(e) => setResult(e.target.value)}
                    aria-label={t('mcp.audit.filterResult')}
                    className={`w-48 ${FIELD_CLASS}`}
                >
                    <option value="">{t('mcp.audit.allResults')}</option>
                    {Object.keys(RESULT_BADGE).map((key) => (
                        <option key={key} value={key}>{t(RESULT_BADGE[key].labelKey)}</option>
                    ))}
                </select>
            </div>

            <div className="py-3.5">
                {loading ? (
                    <CenteredState loading />
                ) : entries.length === 0 ? (
                    <CenteredState text={t('mcp.audit.empty')} />
                ) : (
                    <div className="rounded-lg border lv-border divide-y lv-divide max-h-[500px] overflow-y-auto">
                        {entries.map((entry) => {
                            const badge = RESULT_BADGE[entry.result] ?? RESULT_BADGE.error;
                            return (
                                <div key={entry.id} className="px-3 py-2.5 lv-inset">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <span className="text-sm font-medium text-white font-mono">{entry.toolName}</span>
                                            <span className="text-xs text-gray-500">{entry.actor}</span>
                                        </div>
                                        <span className={`text-xs px-2 py-0.5 rounded border ${badge.color}`}>
                                            {t(badge.labelKey)}
                                        </span>
                                    </div>
                                    <div className="text-xs text-gray-500 mt-1 tabular-nums">{formatDate(entry.createdAt)}</div>
                                    {entry.errorMessage && (
                                        <div className="text-xs text-red-400 mt-1">{entry.errorMessage}</div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}

                {entries.length > 0 && entries.length < total && (
                    <div className="flex justify-center pt-3">
                        <button type="button" onClick={() => setLimit(l => l + 50)} className={BTN_SECONDARY}>
                            {t('mcp.audit.loadMore')}
                        </button>
                    </div>
                )}
            </div>
        </SettingsCard>
    );
};

const TokensTab: React.FC = () => {
    const { t } = useTranslation();
    const { addAction } = useNotificationStore();
    const [tokens, setTokens] = useState<McpApiTokenRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState(false);
    const [name, setName] = useState('');
    const [scope, setScope] = useState<McpTokenScope>('read');
    const [expiresInDays, setExpiresInDays] = useState(90);
    const [neverExpires, setNeverExpires] = useState(false);
    const [createError, setCreateError] = useState<string | null>(null);
    const [newToken, setNewToken] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [tokenVisible, setTokenVisible] = useState(false);

    const loadTokens = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get<{ tokens: McpApiTokenRecord[] }>('/api/mcp/tokens');
            if (res.success && res.result) setTokens(res.result.tokens);
        } catch {
            addAction(t('mcp.loadError'), false);
        } finally {
            setLoading(false);
        }
    }, [addAction, t]);

    useEffect(() => { loadTokens(); }, [loadTokens]);

    const createToken = async () => {
        if (!name.trim()) return;
        setCreating(true);
        setCreateError(null);
        const fail = (detail: string) => {
            setCreateError(detail);
            addAction(`${t('mcp.tokens.createError')}: ${detail}`, false);
        };
        try {
            const res = await api.post<{ ok: boolean; error?: string; token?: McpApiTokenRecord & { token: string } }>('/api/mcp/tokens', {
                name: name.trim(),
                scope,
                expiresInDays,
                neverExpires,
            });
            if (res.success && res.result?.ok && res.result.token) {
                setNewToken(res.result.token.token);
                setTokenVisible(false);
                setName('');
                addAction(t('mcp.tokens.createSuccess'), true);
                loadTokens();
            } else {
                fail(res.result?.error || res.error?.message || t('mcp.tokens.createErrorUnknown'));
            }
        } catch (err) {
            fail(err instanceof Error ? err.message : String(err));
        } finally {
            setCreating(false);
        }
    };

    // Revoke an active token, or permanently delete an already revoked one.
    const removeToken = async (id: number, permanent: boolean) => {
        const keys = permanent
            ? { ok: 'mcp.tokens.deleteSuccess', ko: 'mcp.tokens.deleteError' }
            : { ok: 'mcp.tokens.revokeSuccess', ko: 'mcp.tokens.revokeError' };
        try {
            const res = await api.delete<{ ok?: boolean; revoked?: boolean }>(
                permanent ? `/api/mcp/tokens/${id}/permanent` : `/api/mcp/tokens/${id}`
            );
            const done = res.success && (permanent ? res.result?.ok : true);
            addAction(t(done ? keys.ok : keys.ko), !!done);
            if (done) loadTokens();
        } catch {
            addAction(t(keys.ko), false);
        }
    };

    const copyToken = () => {
        if (!newToken) return;
        navigator.clipboard.writeText(newToken);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const formatDate = (ms: number) => new Date(ms).toLocaleDateString('fr-FR', {
        day: '2-digit', month: '2-digit', year: 'numeric'
    });

    return (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
            {/* Create a token */}
            <SettingsCard icon={Key} color="bg-violet-500/15 text-violet-300" title={t('mcp.tokens.createTitle')}>
                {newToken ? (
                    <div className="py-4">
                        <div className="p-4 bg-emerald-900/10 border border-emerald-700/30 rounded-lg space-y-3">
                            <p className="text-xs font-medium text-emerald-300">{t('mcp.tokens.newTokenTitle')}</p>
                            <p className="text-xs text-gray-400">{t('mcp.tokens.newTokenWarning')}</p>
                            <div className="flex items-center gap-2">
                                <code className="flex-1 min-w-0 px-3 py-2 lv-inset border border-gray-700 rounded-lg text-xs text-emerald-300 font-mono break-all">
                                    {tokenVisible ? newToken : '•'.repeat(newToken.length)}
                                </code>
                                <button
                                    type="button"
                                    onClick={() => setTokenVisible((v) => !v)}
                                    title={tokenVisible ? t('mcp.tokens.hideToken') : t('mcp.tokens.showToken')}
                                    aria-label={tokenVisible ? t('mcp.tokens.hideToken') : t('mcp.tokens.showToken')}
                                    className={BTN_SECONDARY}
                                >
                                    {tokenVisible ? <EyeOff size={12} /> : <Eye size={12} />}
                                </button>
                                <button type="button" onClick={copyToken} className={BTN_SECONDARY}>
                                    <Copy size={12} />
                                    {copied ? t('mcp.tokens.copied') : t('mcp.tokens.copyButton')}
                                </button>
                            </div>
                            <div className="flex justify-end">
                                <button type="button" onClick={() => setNewToken(null)} className={BTN_SECONDARY}>
                                    {t('mcp.tokens.doneButton')}
                                </button>
                            </div>
                        </div>
                    </div>
                ) : (
                    <>
                        <SettingRow label={t('mcp.tokens.nameLabel')} htmlFor="mcp-token-name">
                            <input
                                id="mcp-token-name"
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder={t('mcp.tokens.namePlaceholder')}
                                title={t('mcp.tokens.namePlaceholder')}
                                className={`w-48 placeholder-gray-500 ${FIELD_CLASS}`}
                            />
                        </SettingRow>
                        <SettingRow label={t('mcp.tokens.scopeLabel')} htmlFor="mcp-token-scope">
                            <select
                                id="mcp-token-scope"
                                value={scope}
                                onChange={(e) => setScope(e.target.value as McpTokenScope)}
                                className={`w-48 ${FIELD_CLASS}`}
                            >
                                <option value="read">{t('mcp.tokens.scopeRead')}</option>
                                <option value="read_write">{t('mcp.tokens.scopeReadWrite')}</option>
                            </select>
                        </SettingRow>
                        <SettingRow label={t('mcp.tokens.expiryTitle')} help={t('mcp.tokens.expiryDesc')} disabled={neverExpires}>
                            <NumberField
                                label={t('mcp.tokens.expiryTitle')}
                                value={expiresInDays}
                                min={1}
                                max={365}
                                unit={t('mcp.tokens.unitDays')}
                                onChange={setExpiresInDays}
                                disabled={neverExpires}
                            />
                        </SettingRow>
                        <SettingRow
                            sub
                            label={t('mcp.tokens.neverExpiresLabel')}
                            help={neverExpires ? <span className="text-amber-400">{t('mcp.tokens.neverExpiresWarning')}</span> : undefined}
                        >
                            <Switch enabled={neverExpires} onChange={setNeverExpires} label={t('mcp.tokens.neverExpiresLabel')} />
                        </SettingRow>
                        <div className="py-3.5 flex items-center justify-end gap-3 flex-wrap">
                            {createError && (
                                <p className="flex-1 min-w-0 text-xs text-red-400">{t('mcp.tokens.createError')}: {createError}</p>
                            )}
                            <button type="button" onClick={createToken} disabled={creating || !name.trim()} className={BTN_PRIMARY}>
                                {creating ? <Loader2 size={12} className="animate-spin" /> : <Key size={12} />}
                                {t('mcp.tokens.createButton')}
                            </button>
                        </div>
                    </>
                )}
            </SettingsCard>

            {/* Existing tokens */}
            <SettingsCard icon={Bot} color="bg-cyan-500/15 text-cyan-400" title={t('mcp.tokens.listTitle')}>
                {loading ? (
                    <CenteredState loading />
                ) : tokens.length === 0 ? (
                    <CenteredState text={t('mcp.tokens.empty')} />
                ) : (
                    tokens.map((tok) => {
                        const isRevoked = tok.revokedAt !== null;
                        const isExpired = !isRevoked && tok.expiresAt !== null && tok.expiresAt < Date.now();
                        return (
                            <div key={tok.id} className={`py-3.5 flex items-center justify-between gap-3 ${isRevoked || isExpired ? 'opacity-70' : ''}`}>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm font-medium text-white">{tok.name}</span>
                                        <code className="text-xs text-gray-500 font-mono">{tok.tokenPrefix}...</code>
                                        <span className={`text-xs px-2 py-0.5 rounded border ${
                                            tok.scope === 'read_write'
                                                ? 'bg-amber-500/15 text-amber-400 border-amber-700/40'
                                                : 'bg-gray-500/15 text-gray-400 border-gray-700/40'
                                        }`}>
                                            {tok.scope === 'read_write' ? t('mcp.tokens.scopeReadWrite') : t('mcp.tokens.scopeRead')}
                                        </span>
                                        {isRevoked && (
                                            <span className="text-xs px-2 py-0.5 rounded border bg-red-500/15 text-red-400 border-red-700/40">
                                                {t('mcp.tokens.revoked')}
                                            </span>
                                        )}
                                        {isExpired && (
                                            <span className="text-xs px-2 py-0.5 rounded border bg-gray-500/15 text-gray-400 border-gray-700/40">
                                                {t('mcp.tokens.expired')}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-xs text-gray-500 mt-1">
                                        {t('mcp.tokens.columnExpires')}: {tok.expiresAt === null ? t('mcp.tokens.neverExpiresValue') : formatDate(tok.expiresAt)}
                                        {' · '}
                                        {t('mcp.tokens.columnLastUsed')}: {tok.lastUsedAt ? formatDate(tok.lastUsedAt) : t('mcp.tokens.lastUsedNever')}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => removeToken(tok.id, isRevoked)}
                                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 bg-red-900/20 hover:bg-red-900/40 text-red-400 text-xs rounded-lg transition-colors border border-red-800/40"
                                >
                                    <Trash2 size={12} />
                                    {isRevoked ? t('mcp.tokens.deleteButton') : t('mcp.tokens.revokeButton')}
                                </button>
                            </div>
                        );
                    })
                )}
            </SettingsCard>
        </div>
    );
};

export const McpSection: React.FC = () => {
    const { t } = useTranslation();
    const [subTab, setSubTab] = useState<McpSubTab>('overview');
    const [pendingCount, setPendingCount] = useState(0);

    // Badge stays accurate on every sub-tab, not only while the Approvals tab is mounted.
    const loadPendingCount = useCallback(async () => {
        try {
            const res = await api.get<McpStatus>('/api/mcp/status');
            if (res.success && res.result) setPendingCount(res.result.pendingCount);
        } catch { /* badge is best-effort */ }
    }, []);
    useEffect(() => { loadPendingCount(); }, [loadPendingCount, subTab]);

    const tabs: SubTabItem<McpSubTab>[] = [
        { id: 'overview', label: t('mcp.subTabs.overview') },
        { id: 'approvals', label: t('mcp.subTabs.approvals'), count: pendingCount },
        { id: 'tokens', label: t('mcp.subTabs.tokens') },
        { id: 'audit', label: t('mcp.subTabs.audit') },
    ];

    return (
        <Section title={t('mcp.title')} icon={Bot} iconColor="violet">
            <div className="space-y-5">
                <SubTabBar
                    tabs={tabs}
                    active={subTab}
                    onChange={setSubTab}
                    activeClass="bg-violet-500/15 border-violet-500/40 text-violet-300"
                />

                {subTab === 'overview' && <OverviewTab />}
                {subTab === 'approvals' && <McpApprovalsTab onCountChange={setPendingCount} />}
                {subTab === 'tokens' && <TokensTab />}
                {subTab === 'audit' && <AuditTab />}
            </div>
        </Section>
    );
};
