/**
 * Administration > Notifications (/settings/notifications).
 * Two tabs: internal notifications (central bar of the UI) and outgoing webhooks
 * (Discord, Telegram, generic HTTP). Layout follows the shared settings style
 * (see ./settings/SettingsUi): one card per topic, controls aligned in the right column.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    AlertCircle, Bell, CheckCircle, Code, Edit2, Filter, Link2, Loader2, Plus, Send, Share2, SlidersHorizontal, Trash2, Zap
} from 'lucide-react';
import { api } from '../api/client';
import { useNotificationStore, type NotifPrefs } from '../stores/notificationStore';
import { Section } from './SettingsSection';
import { Switch, NumberField, SettingRow, SettingBlock, SettingsCard, CollapsibleCard, FIELD_CLASS } from './settings/SettingsUi';

// ── Types and constants ──────────────────────────────────────────────────────────

type WebhookType = 'discord' | 'telegram' | 'generic';

interface WebhookEntry {
    id: string;
    name: string;
    type: WebhookType;
    enabled: boolean;
    url?: string;
    token?: string;
    chatId?: string;
    method?: 'POST' | 'PUT';
    events?: { ban: boolean; attempt: boolean; action: boolean };
    batchWindow?: number;
    maxPerBatch?: number;
    // Filtering
    jailFilter?: string[];
    minFailures?: number;
    rateLimit?: number;
    cooldownMinutes?: number;
    activeHours?: { from: number; to: number } | null;
    // Discord enhancements
    discordUsername?: string;
    discordAvatarUrl?: string;
    discordThreadId?: string;
    discordMention?: string;
    discordColors?: { ban?: number; action?: number; unban?: number };
    // Telegram enhancements
    telegramSilent?: boolean;
    telegramThreadId?: string;
    telegramDisablePreview?: boolean;
    // Message templates
    templates?: { banSolo?: string; banGroup?: string; actionSolo?: string };
}

const WEBHOOK_TYPE_LABELS: Record<WebhookType, string> = {
    discord: 'Discord',
    telegram: 'Telegram',
    generic: 'Générique',
};
const WEBHOOK_TYPE_COLORS: Record<WebhookType, string> = {
    discord: '#5865F2',
    telegram: '#2AABEE',
    generic: '#8b949e',
};
const WEBHOOK_TYPE_ICONS: Record<WebhookType, string | null> = {
    discord: '/icons/services/discord.svg',
    telegram: '/icons/services/telegram.svg',
    generic: null,
};

const DEFAULT_WEBHOOK_EVENTS = { ban: true, attempt: false, action: false };

// Hex int <-> CSS hex string helpers for Discord color pickers
const intToHex = (n: number): string => '#' + n.toString(16).padStart(6, '0');
const hexToInt = (h: string): number => Number.parseInt(h.replace('#', ''), 16);

const DEFAULT_FORM = {
    name: '', url: '', token: '', chatId: '',
    events: DEFAULT_WEBHOOK_EVENTS, batchWindow: 0, maxPerBatch: 10,
    // Filtering
    jailFilter: '',
    minFailures: 0, rateLimit: 0, cooldownMinutes: 0,
    activeHoursEnabled: false, activeHoursFrom: 8, activeHoursTo: 22,
    // Discord
    discordUsername: '', discordAvatarUrl: '', discordThreadId: '', discordMention: '',
    discordColorBan: intToHex(0xe74c3c), discordColorAction: intToHex(0xe67e22), discordColorUnban: intToHex(0x2ecc71),
    // Telegram
    telegramSilent: false, telegramThreadId: '', telegramDisablePreview: false,
    // Templates
    templateBanSolo: '', templateBanGroup: '', templateActionSolo: '',
};

/** Upper bound for the free numeric filters (no limit before the redesign). */
const FILTER_MAX = 100000;

// ── Local building blocks ────────────────────────────────────────────────────────

/** Service logo usable as a SettingsCard icon (Discord, Telegram). */
const serviceIcon = (type: WebhookType): React.FC<{ size?: number }> => {
    const ServiceIcon: React.FC<{ size?: number }> = ({ size = 18 }) => (
        <img src={WEBHOOK_TYPE_ICONS[type] ?? ''} alt={type} style={{ width: size, height: size, objectFit: 'contain' }} />
    );
    return ServiceIcon;
};
const DiscordIcon = serviceIcon('discord');
const TelegramIcon = serviceIcon('telegram');

/** Red validation line under a field. */
const FieldError: React.FC<{ msg?: string }> = ({ msg }) => (msg
    ? <span className="flex items-center gap-1 text-red-400"><AlertCircle size={11} className="shrink-0" />{msg}</span>
    : null);

/** Text input class: shared field look, red border on validation error. */
const inputClass = (width: string, error?: string, extra = '') =>
    `${FIELD_CLASS} ${width} placeholder-gray-600 ${extra} ${error ? '!border-red-500/60' : ''}`;

const textareaClass = `${FIELD_CLASS} w-full text-xs font-mono placeholder-gray-600 resize-y`;

// ── Component ────────────────────────────────────────────────────────────────────

export const NotificationsSection: React.FC = () => {
    const { t } = useTranslation();
    const { setPrefs: storeSetPrefs } = useNotificationStore();

    // Tabs
    const [activeNotifTab, setActiveNotifTab] = useState<'internal' | 'webhooks'>('internal');

    // Prefs
    const [prefs, setPrefsLocal] = useState<NotifPrefs>({ ban: true, attempt: true, action: true });
    const [prefsSaving, setPrefsSaving] = useState(false);

    // Webhooks
    const [webhooks, setWebhooks] = useState<WebhookEntry[]>([]);
    const [wLoading, setWLoading] = useState(true);
    const [showForm, setShowForm] = useState<WebhookType | null>(null);
    const [editId, setEditId] = useState<string | null>(null);
    const [form, setForm] = useState(DEFAULT_FORM);
    const [formSaving, setFormSaving] = useState(false);
    const [formError, setFormError] = useState('');
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [tgVerifying, setTgVerifying] = useState(false);
    const [tgBotName, setTgBotName] = useState<string | null>(null);
    const [tgVerifyErr, setTgVerifyErr] = useState<string | null>(null);
    const [testingId, setTestingId] = useState<string | null>(null);
    const [testResults, setTestResults] = useState<Record<string, { ok: boolean; msg: string }>>({});
    const [deletingId, setDeletingId] = useState<string | null>(null);
    // Collapsible advanced sections in the form
    const [showFilters, setShowFilters] = useState(false);
    const [showDiscordOpts, setShowDiscordOpts] = useState(false);
    const [showTgOpts, setShowTgOpts] = useState(false);
    const [showTemplates, setShowTemplates] = useState(false);

    const loadPrefs = useCallback(async () => {
        try {
            const res = await api.get<NotifPrefs>('/api/notifications/prefs');
            if (res.result) { setPrefsLocal(res.result); storeSetPrefs(res.result); }
        } catch { /* use defaults */ }
    }, [storeSetPrefs]);

    const loadWebhooks = useCallback(async () => {
        setWLoading(true);
        try {
            const res = await api.get<WebhookEntry[]>('/api/notifications/webhooks');
            if (res.result) setWebhooks(res.result);
        } catch { /* ignore */ }
        finally { setWLoading(false); }
    }, []);

    useEffect(() => { loadPrefs(); loadWebhooks(); }, [loadPrefs, loadWebhooks]);

    const savePref = async (key: keyof NotifPrefs, val: boolean) => {
        const next = { ...prefs, [key]: val };
        setPrefsLocal(next);
        storeSetPrefs(next);
        setPrefsSaving(true);
        try { await api.post('/api/notifications/prefs', next); }
        finally { setPrefsSaving(false); }
    };

    const resetTgVerify = () => { setTgBotName(null); setTgVerifyErr(null); };

    const openAddForm = (type: WebhookType) => {
        setForm({ ...DEFAULT_FORM });
        setFormError(''); setFieldErrors({});
        resetTgVerify();
        setShowFilters(false); setShowDiscordOpts(false); setShowTgOpts(false); setShowTemplates(false);
        setEditId(null);
        setShowForm(type);
    };

    const openEditForm = (wh: WebhookEntry) => {
        setForm({
            name: wh.name, url: wh.url || '', token: wh.token || '', chatId: wh.chatId || '',
            events: wh.events ?? { ...DEFAULT_WEBHOOK_EVENTS },
            batchWindow: wh.batchWindow ?? 0, maxPerBatch: wh.maxPerBatch ?? 10,
            // Filtering
            jailFilter: (wh.jailFilter ?? []).join(', '),
            minFailures: wh.minFailures ?? 0, rateLimit: wh.rateLimit ?? 0,
            cooldownMinutes: wh.cooldownMinutes ?? 0,
            activeHoursEnabled: !!wh.activeHours,
            activeHoursFrom: wh.activeHours?.from ?? 8, activeHoursTo: wh.activeHours?.to ?? 22,
            // Discord
            discordUsername: wh.discordUsername ?? '',
            discordAvatarUrl: wh.discordAvatarUrl ?? '',
            discordThreadId: wh.discordThreadId ?? '',
            discordMention: wh.discordMention ?? '',
            discordColorBan: intToHex(wh.discordColors?.ban ?? 0xe74c3c),
            discordColorAction: intToHex(wh.discordColors?.action ?? 0xe67e22),
            discordColorUnban: intToHex(wh.discordColors?.unban ?? 0x2ecc71),
            // Telegram
            telegramSilent: wh.telegramSilent ?? false,
            telegramThreadId: wh.telegramThreadId ?? '',
            telegramDisablePreview: wh.telegramDisablePreview ?? false,
            // Templates
            templateBanSolo: wh.templates?.banSolo ?? '',
            templateBanGroup: wh.templates?.banGroup ?? '',
            templateActionSolo: wh.templates?.actionSolo ?? '',
        });
        setFormError(''); setFieldErrors({});
        resetTgVerify();
        setEditId(wh.id);
        setShowForm(wh.type);
    };

    const verifyTgToken = async () => {
        const token = form.token.trim();
        if (!token) { setTgVerifyErr(t('notifications.telegramVerify.enterTokenFirst')); return; }
        setTgVerifying(true); setTgBotName(null); setTgVerifyErr(null);
        try {
            const res = await api.post<{ username?: string; first_name?: string }>('/api/notifications/telegram/verify', { token });
            if (res.result?.username) setTgBotName(`@${res.result.username} (${res.result.first_name ?? ''})`);
            else setTgBotName(res.result?.first_name ?? t('notifications.telegramVerify.botVerified'));
        } catch (e: any) {
            setTgVerifyErr(e?.message || t('notifications.telegramVerify.tokenInvalid'));
        } finally { setTgVerifying(false); }
    };

    const submitForm = async () => {
        if (!showForm) return;
        setFormError(''); setFieldErrors({});
        // Validate required fields per type
        const errs: Record<string, string> = {};
        if (!form.name.trim()) errs.name = t('notifications.validation.nameRequired');
        if (showForm === 'discord') {
            if (!form.url.trim()) errs.url = t('notifications.validation.discordUrlRequired');
            else if (!form.url.trim().startsWith('https://discord.com/api/webhooks/')) errs.url = t('notifications.validation.discordUrlInvalid');
        }
        if (showForm === 'telegram') {
            if (!form.token.trim()) errs.token = t('notifications.validation.tokenRequired');
            else if (!/^\d+:[\w-]{30,}$/.test(form.token.trim())) errs.token = t('notifications.validation.tokenInvalid');
            if (!form.chatId.trim()) errs.chatId = t('notifications.validation.chatIdRequired');
            else if (!/^-?\d+$/.test(form.chatId.trim())) errs.chatId = t('notifications.validation.chatIdInvalid');
        }
        if (showForm === 'generic') {
            if (!form.url.trim()) errs.url = t('notifications.validation.urlRequired');
            else if (!/^https?:\/\/.+/.test(form.url.trim())) errs.url = t('notifications.validation.urlInvalid');
        }
        if (Object.keys(errs).length > 0) { setFieldErrors(errs); return; }
        setFormSaving(true);
        try {
            const jailFilterArr = form.jailFilter.trim()
                ? form.jailFilter.split(',').map(s => s.trim()).filter(Boolean)
                : [];
            const payload = {
                name: form.name, type: showForm,
                url: form.url, token: form.token, chatId: form.chatId,
                events: form.events, batchWindow: form.batchWindow, maxPerBatch: form.maxPerBatch,
                // Filtering
                jailFilter: jailFilterArr,
                minFailures: form.minFailures, rateLimit: form.rateLimit, cooldownMinutes: form.cooldownMinutes,
                activeHours: form.activeHoursEnabled ? { from: form.activeHoursFrom, to: form.activeHoursTo } : null,
                // Discord
                discordUsername: form.discordUsername || undefined,
                discordAvatarUrl: form.discordAvatarUrl || undefined,
                discordThreadId: form.discordThreadId || undefined,
                discordMention: form.discordMention || undefined,
                discordColors: {
                    ban: hexToInt(form.discordColorBan),
                    action: hexToInt(form.discordColorAction),
                    unban: hexToInt(form.discordColorUnban),
                },
                // Telegram
                telegramSilent: form.telegramSilent,
                telegramThreadId: form.telegramThreadId || undefined,
                telegramDisablePreview: form.telegramDisablePreview,
                // Templates
                templates: {
                    banSolo: form.templateBanSolo || undefined,
                    banGroup: form.templateBanGroup || undefined,
                    actionSolo: form.templateActionSolo || undefined,
                },
            };
            if (editId) {
                const res = await api.put<WebhookEntry>(`/api/notifications/webhooks/${editId}`, payload);
                if (res.result) setWebhooks(ws => ws.map(w => w.id === editId ? res.result! : w));
            } else {
                const res = await api.post<WebhookEntry>('/api/notifications/webhooks', payload);
                if (res.result) setWebhooks(ws => [...ws, res.result!]);
            }
            setShowForm(null); setEditId(null);
        } catch (e: any) {
            setFormError(e?.message || t('notifications.validation.saveError'));
        } finally { setFormSaving(false); }
    };

    const deleteWh = async (id: string) => {
        setDeletingId(id);
        try {
            await api.delete(`/api/notifications/webhooks/${id}`);
            setWebhooks(ws => ws.filter(w => w.id !== id));
            setTestResults(r => { const n = { ...r }; delete n[id]; return n; });
        } finally { setDeletingId(null); }
    };

    const testWh = async (id: string) => {
        setTestingId(id);
        setTestResults(r => { const n = { ...r }; delete n[id]; return n; });
        try {
            await api.post(`/api/notifications/webhooks/${id}/test`, {});
            setTestResults(r => ({ ...r, [id]: { ok: true, msg: t('notifications.test.sent') } }));
        } catch (e: any) {
            setTestResults(r => ({ ...r, [id]: { ok: false, msg: e?.message || t('notifications.test.error') } }));
        } finally { setTestingId(null); }
    };

    const toggleWh = async (id: string, enabled: boolean) => {
        setWebhooks(ws => ws.map(w => w.id === id ? { ...w, enabled } : w));
        try { await api.put(`/api/notifications/webhooks/${id}`, { enabled }); }
        catch { setWebhooks(ws => ws.map(w => w.id === id ? { ...w, enabled: !enabled } : w)); }
    };

    /** Shorthand: set one form field. */
    const setField = <K extends keyof typeof DEFAULT_FORM>(key: K, value: (typeof DEFAULT_FORM)[K]) =>
        setForm(f => ({ ...f, [key]: value }));
    /** Set a field and clear its validation error. */
    const setCheckedField = (key: 'name' | 'url' | 'token' | 'chatId', value: string) => {
        setField(key, value);
        setFieldErrors(fe => ({ ...fe, [key]: '' }));
    };

    const activeWh = webhooks.filter(w => w.enabled).length;
    const eventKeys = ['ban', 'attempt', 'action'] as const;

    // ── Webhook form (add / edit) ────────────────────────────────────────────────
    const renderForm = (type: WebhookType) => {
        const typeColor = WEBHOOK_TYPE_COLORS[type];
        const typeLabel = WEBHOOK_TYPE_LABELS[type];
        return (
            <div className="rounded-xl p-4 space-y-4 lv-inset" style={{ border: `1px solid ${typeColor}66` }}>
                {/* Form title */}
                <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: typeColor }}>
                    {WEBHOOK_TYPE_ICONS[type]
                        ? <img src={WEBHOOK_TYPE_ICONS[type]!} alt={type} style={{ width: 16, height: 16, objectFit: 'contain' }} />
                        : <Share2 size={16} />}
                    {editId
                        ? t('notifications.form.editTitle', { type: typeLabel })
                        : t('notifications.form.addTitle', { type: typeLabel })}
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                    {/* Connection */}
                    <SettingsCard icon={Link2} color="bg-cyan-500/15 text-cyan-400" title={t('notifications.form.connectionTitle')}>
                        <SettingRow
                            label={`${t('notifications.form.name')} *`}
                            htmlFor="wh-name"
                            help={<FieldError msg={fieldErrors.name} />}
                        >
                            <input id="wh-name" type="text" value={form.name}
                                onChange={e => setCheckedField('name', e.target.value)}
                                placeholder={t('notifications.form.namePlaceholder', { type: typeLabel })}
                                className={inputClass('w-48', fieldErrors.name)} />
                        </SettingRow>

                        {(type === 'discord' || type === 'generic') && (
                            <SettingBlock
                                label={`${type === 'discord' ? t('notifications.form.discordUrl') : t('notifications.form.genericUrl')} *`}
                                help={fieldErrors.url
                                    ? <FieldError msg={fieldErrors.url} />
                                    : (type === 'discord' ? t('notifications.form.discordUrlHelp') : undefined)}
                            >
                                <input type="url" value={form.url}
                                    aria-label={type === 'discord' ? t('notifications.form.discordUrl') : t('notifications.form.genericUrl')}
                                    onChange={e => setCheckedField('url', e.target.value)}
                                    placeholder={type === 'discord' ? 'https://discord.com/api/webhooks/…' : 'https://example.com/webhook'}
                                    className={inputClass('w-full', fieldErrors.url, type === 'generic' ? 'mt-2' : '')} />
                            </SettingBlock>
                        )}

                        {type === 'telegram' && (
                            <>
                                <SettingBlock
                                    label={`${t('notifications.form.botToken')} *`}
                                    help={fieldErrors.token
                                        ? <FieldError msg={fieldErrors.token} />
                                        : tgBotName
                                            ? <span className="flex items-center gap-1 text-emerald-400"><CheckCircle size={11} /> {t('notifications.telegramVerify.botLabel', { name: tgBotName })}</span>
                                            : tgVerifyErr
                                                ? <FieldError msg={tgVerifyErr} />
                                                : t('notifications.telegramVerify.tokenHelp')}
                                >
                                    <div className="flex gap-2">
                                        <input type="text" value={form.token}
                                            aria-label={t('notifications.form.botToken')}
                                            onChange={e => { setCheckedField('token', e.target.value); resetTgVerify(); }}
                                            placeholder="123456789:AAFabcXYZ…"
                                            className={inputClass('flex-1 min-w-0', fieldErrors.token, 'font-mono')} />
                                        <button type="button" onClick={verifyTgToken} disabled={tgVerifying || !form.token.trim()}
                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-blue-500/40 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20 disabled:opacity-40 transition-colors whitespace-nowrap">
                                            {tgVerifying ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle size={11} />}
                                            {t('notifications.telegramVerify.verify')}
                                        </button>
                                    </div>
                                </SettingBlock>
                                <SettingRow
                                    label={`${t('notifications.form.chatId')} *`}
                                    htmlFor="wh-chat-id"
                                    help={fieldErrors.chatId ? <FieldError msg={fieldErrors.chatId} /> : t('notifications.telegramVerify.chatIdHelp')}
                                >
                                    <input id="wh-chat-id" type="text" value={form.chatId}
                                        onChange={e => setCheckedField('chatId', e.target.value)}
                                        placeholder="-100123456789"
                                        className={inputClass('w-48', fieldErrors.chatId, 'font-mono')} />
                                </SettingRow>
                            </>
                        )}
                    </SettingsCard>

                    {/* Events and delivery grouping */}
                    <SettingsCard icon={Bell} color="bg-amber-500/15 text-amber-400" title={t('notifications.events.title')}>
                        {eventKeys.map(key => (
                            <SettingRow key={key} label={t(`notifications.eventLabels.${key}`)} help={t(`notifications.events.${key}Description`)}>
                                <Switch
                                    label={t(`notifications.eventLabels.${key}`)}
                                    enabled={form.events[key]}
                                    onChange={v => setForm(f => ({ ...f, events: { ...f.events, [key]: v } }))}
                                />
                            </SettingRow>
                        ))}
                        <SettingRow label={t('notifications.frequency.label')} htmlFor="wh-batch">
                            <select id="wh-batch" value={form.batchWindow}
                                onChange={e => setField('batchWindow', Number(e.target.value))}
                                className={`${FIELD_CLASS} w-48`}>
                                <option value={0}>{t('notifications.frequency.immediate')}</option>
                                <option value={5}>{t('notifications.frequency.batch5')}</option>
                                <option value={15}>{t('notifications.frequency.batch15')}</option>
                                <option value={30}>{t('notifications.frequency.batch30')}</option>
                            </select>
                        </SettingRow>
                        {form.batchWindow > 0 && (
                            <SettingRow sub label={t('notifications.frequency.maximum')} help={t('notifications.frequency.eventsPerMessage')}>
                                <NumberField label={t('notifications.frequency.maximum')} min={1} max={50}
                                    value={form.maxPerBatch} unit={t('notifications.units.events')}
                                    onChange={v => setField('maxPerBatch', v)} />
                            </SettingRow>
                        )}
                    </SettingsCard>

                    {/* Trigger filters (collapsible) */}
                    <CollapsibleCard icon={Filter} color="bg-violet-500/15 text-violet-300" title={t('notifications.filters.title')}
                        expanded={showFilters} onToggle={() => setShowFilters(v => !v)}>
                        <SettingBlock label={t('notifications.filters.jails')} help={t('notifications.filters.jailsHelp')}>
                            <input type="text" value={form.jailFilter}
                                aria-label={t('notifications.filters.jails')}
                                onChange={e => setField('jailFilter', e.target.value)}
                                placeholder={t('notifications.filters.jailsPlaceholder')}
                                className={inputClass('w-full')} />
                        </SettingBlock>
                        <SettingRow label={t('notifications.filters.minFailures')} help={t('notifications.filters.minFailuresHelp')}>
                            <NumberField label={t('notifications.filters.minFailures')} min={0} max={FILTER_MAX}
                                value={form.minFailures} unit={t('notifications.units.failures')}
                                onChange={v => setField('minFailures', v)} />
                        </SettingRow>
                        <SettingRow label={t('notifications.filters.rateLimit')} help={t('notifications.filters.rateLimitHelp')}>
                            <NumberField label={t('notifications.filters.rateLimit')} min={0} max={FILTER_MAX}
                                value={form.rateLimit} unit={t('notifications.units.perHour')}
                                onChange={v => setField('rateLimit', v)} />
                        </SettingRow>
                        <SettingRow label={t('notifications.filters.cooldown')} help={t('notifications.filters.cooldownHelp')}>
                            <NumberField label={t('notifications.filters.cooldown')} min={0} max={FILTER_MAX}
                                value={form.cooldownMinutes} unit="min"
                                onChange={v => setField('cooldownMinutes', v)} />
                        </SettingRow>
                        <SettingRow label={t('notifications.filters.activeHours')} help={t('notifications.filters.serverTime')}>
                            <Switch label={t('notifications.filters.activeHours')}
                                enabled={form.activeHoursEnabled}
                                onChange={v => setField('activeHoursEnabled', v)} />
                        </SettingRow>
                        {form.activeHoursEnabled && (
                            <>
                                <SettingRow sub label={t('notifications.filters.fromHour')}>
                                    <NumberField label={t('notifications.filters.fromHour')} min={0} max={23}
                                        value={form.activeHoursFrom} unit="h"
                                        onChange={v => setField('activeHoursFrom', v)} />
                                </SettingRow>
                                <SettingRow sub label={t('notifications.filters.toHour')}>
                                    <NumberField label={t('notifications.filters.toHour')} min={0} max={23}
                                        value={form.activeHoursTo} unit="h"
                                        onChange={v => setField('activeHoursTo', v)} />
                                </SettingRow>
                            </>
                        )}
                    </CollapsibleCard>

                    {/* Discord options (collapsible) */}
                    {type === 'discord' && (
                        <CollapsibleCard icon={DiscordIcon} color="bg-[#5865F2]/15" title={t('notifications.discordOpts.title')}
                            expanded={showDiscordOpts} onToggle={() => setShowDiscordOpts(v => !v)}>
                            <SettingRow label={t('notifications.discordOpts.botName')} htmlFor="wh-dc-name">
                                <input id="wh-dc-name" type="text" value={form.discordUsername}
                                    onChange={e => setField('discordUsername', e.target.value)}
                                    placeholder="LogviewR Fail2ban"
                                    className={inputClass('w-48')} />
                            </SettingRow>
                            <SettingRow label={t('notifications.discordOpts.avatarUrl')} htmlFor="wh-dc-avatar">
                                <input id="wh-dc-avatar" type="url" value={form.discordAvatarUrl}
                                    onChange={e => setField('discordAvatarUrl', e.target.value)}
                                    placeholder="https://…/avatar.png"
                                    className={inputClass('w-48')} />
                            </SettingRow>
                            <SettingRow label={t('notifications.discordOpts.threadId')} help={t('notifications.discordOpts.threadIdHelp')} htmlFor="wh-dc-thread">
                                <input id="wh-dc-thread" type="text" value={form.discordThreadId}
                                    onChange={e => setField('discordThreadId', e.target.value)}
                                    placeholder="1234567890123456789"
                                    className={inputClass('w-48', undefined, 'font-mono')} />
                            </SettingRow>
                            <SettingRow label={t('notifications.discordOpts.mention')} help={t('notifications.discordOpts.mentionHelp')} htmlFor="wh-dc-mention">
                                <input id="wh-dc-mention" type="text" value={form.discordMention}
                                    onChange={e => setField('discordMention', e.target.value)}
                                    placeholder={t('notifications.discordOpts.mentionPlaceholder')}
                                    className={inputClass('w-48')} />
                            </SettingRow>
                            <SettingBlock label={t('notifications.discordOpts.colorsTitle')}>
                                <div className="flex flex-wrap items-center gap-4 mt-2">
                                    {([
                                        { key: 'discordColorBan' as const, label: t('notifications.discordOpts.colorBan') },
                                        { key: 'discordColorAction' as const, label: t('notifications.discordOpts.colorAction') },
                                        { key: 'discordColorUnban' as const, label: t('notifications.discordOpts.colorUnban') },
                                    ]).map(({ key, label }) => (
                                        <label key={key} className="flex items-center gap-2 cursor-pointer">
                                            <input type="color" value={form[key]}
                                                onChange={e => setField(key, e.target.value)}
                                                className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent p-0" />
                                            <span className="text-xs text-gray-400">{label}</span>
                                        </label>
                                    ))}
                                </div>
                            </SettingBlock>
                        </CollapsibleCard>
                    )}

                    {/* Telegram options (collapsible) */}
                    {type === 'telegram' && (
                        <CollapsibleCard icon={TelegramIcon} color="bg-[#2AABEE]/15" title={t('notifications.telegramOpts.title')}
                            expanded={showTgOpts} onToggle={() => setShowTgOpts(v => !v)}>
                            <SettingRow label={t('notifications.telegramOpts.silent')} help={t('notifications.telegramOpts.silentHelp')}>
                                <Switch label={t('notifications.telegramOpts.silent')} enabled={form.telegramSilent}
                                    onChange={v => setField('telegramSilent', v)} />
                            </SettingRow>
                            <SettingRow label={t('notifications.telegramOpts.disablePreview')} help={t('notifications.telegramOpts.disablePreviewHelp')}>
                                <Switch label={t('notifications.telegramOpts.disablePreview')} enabled={form.telegramDisablePreview}
                                    onChange={v => setField('telegramDisablePreview', v)} />
                            </SettingRow>
                            <SettingRow label={t('notifications.telegramOpts.topicId')} help={t('notifications.telegramOpts.topicIdHelp')} htmlFor="wh-tg-topic">
                                <input id="wh-tg-topic" type="text" value={form.telegramThreadId}
                                    onChange={e => setField('telegramThreadId', e.target.value)}
                                    placeholder="12345"
                                    className={inputClass('w-48', undefined, 'font-mono')} />
                            </SettingRow>
                        </CollapsibleCard>
                    )}

                    {/* Message templates (collapsible, full width) */}
                    <CollapsibleCard icon={Code} color="bg-emerald-500/15 text-emerald-400" title={t('notifications.templates.title')}
                        expanded={showTemplates} onToggle={() => setShowTemplates(v => !v)} className="xl:col-span-2">
                        <div className="py-3.5 space-y-3">
                            <p className="text-xs text-gray-500 leading-relaxed">
                                {t('notifications.templates.defaultHint')}
                                {type === 'discord' && t('notifications.templates.discordMarkdownHint')}
                                {type === 'telegram' && t('notifications.templates.telegramHtmlHint')}
                            </p>
                            {/* Variables hint */}
                            <div className="p-2.5 lv-muted rounded-lg border lv-border">
                                <p className="text-xs text-gray-500 mb-1.5 font-medium">{t('notifications.templates.variablesTitle')}</p>
                                <div className="flex flex-wrap gap-1">
                                    {(['{{ip}}', '{{jail}}', '{{bantime}}', '{{failures}}', '{{domain}}', '{{date}}', '{{time}}'] as const).map(v => (
                                        <code key={v} className="text-[10px] px-1.5 py-0.5 bg-gray-800 text-cyan-400 rounded font-mono">{v}</code>
                                    ))}
                                    <span className="text-[10px] text-gray-600 self-center ml-1">{t('notifications.templates.summaryVariablesHint')}</span>
                                    {(['{{count}}', '{{list}}'] as const).map(v => (
                                        <code key={v} className="text-[10px] px-1.5 py-0.5 bg-gray-800 text-amber-400 rounded font-mono">{v}</code>
                                    ))}
                                </div>
                            </div>
                        </div>
                        <SettingBlock label={t('notifications.templates.banSolo')}>
                            <textarea value={form.templateBanSolo} rows={3}
                                aria-label={t('notifications.templates.banSolo')}
                                onChange={e => setField('templateBanSolo', e.target.value)}
                                placeholder={type === 'telegram'
                                    ? t('notifications.templates.banSoloPlaceholderTelegram')
                                    : t('notifications.templates.banSoloPlaceholderDiscord')}
                                className={`${textareaClass} mt-2`} />
                        </SettingBlock>
                        <SettingBlock label={t('notifications.templates.banGroup')}>
                            <textarea value={form.templateBanGroup} rows={3}
                                aria-label={t('notifications.templates.banGroup')}
                                onChange={e => setField('templateBanGroup', e.target.value)}
                                placeholder={t('notifications.templates.banGroupPlaceholder')}
                                className={`${textareaClass} mt-2`} />
                        </SettingBlock>
                        <SettingBlock label={t('notifications.templates.actionSolo')}>
                            <textarea value={form.templateActionSolo} rows={3}
                                aria-label={t('notifications.templates.actionSolo')}
                                onChange={e => setField('templateActionSolo', e.target.value)}
                                placeholder={type === 'telegram'
                                    ? t('notifications.templates.actionSoloPlaceholderTelegram')
                                    : t('notifications.templates.actionSoloPlaceholderDiscord')}
                                className={`${textareaClass} mt-2`} />
                        </SettingBlock>
                    </CollapsibleCard>
                </div>

                {/* Status lines + actions */}
                {formError && (
                    <p className="text-xs text-red-400 flex items-center gap-1">
                        <AlertCircle size={12} /> {formError}
                    </p>
                )}
                {editId && testResults[editId] && (
                    <p className={`text-xs flex items-center gap-1 ${testResults[editId].ok ? 'text-emerald-400' : 'text-red-400'}`}>
                        {testResults[editId].ok ? <CheckCircle size={12} /> : <AlertCircle size={12} />}
                        {testResults[editId].msg}
                    </p>
                )}
                <div className="flex justify-between items-center pt-3 border-t lv-border">
                    {editId ? (
                        <button type="button" onClick={() => testWh(editId)} disabled={testingId === editId}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border border-cyan-500/40 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 disabled:opacity-40 transition-colors">
                            {testingId === editId ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                            {t('notifications.buttons.sendTest')}
                        </button>
                    ) : <span />}
                    <div className="flex items-center gap-2">
                        <button type="button" onClick={() => { setShowForm(null); setEditId(null); setFormError(''); }}
                            className="px-3 py-1.5 text-sm text-gray-400 hover:text-white transition-colors">
                            {t('common.cancel')}
                        </button>
                        <button type="button" onClick={submitForm} disabled={formSaving}
                            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-sm font-medium bg-cyan-600 hover:bg-cyan-500 text-gray-100 disabled:opacity-50 transition-colors">
                            {formSaving && <Loader2 size={12} className="animate-spin" />}
                            {editId ? t('notifications.buttons.save') : t('notifications.buttons.add')}
                        </button>
                    </div>
                </div>
            </div>
        );
    };

    // ── One configured webhook in the list ───────────────────────────────────────
    const renderWebhookRow = (wh: WebhookEntry) => {
        const color = WEBHOOK_TYPE_COLORS[wh.type];
        const result = testResults[wh.id];
        return (
            <div key={wh.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: wh.enabled ? color : '#374151' }} />
                        <span className="flex items-center gap-1 text-xs font-semibold px-1.5 py-0.5 rounded shrink-0"
                            style={{ background: `${color}22`, color, border: `1px solid ${color}44` }}>
                            {WEBHOOK_TYPE_ICONS[wh.type] && (
                                <img src={WEBHOOK_TYPE_ICONS[wh.type]!} alt={wh.type} style={{ width: 12, height: 12, objectFit: 'contain' }} />
                            )}
                            {WEBHOOK_TYPE_LABELS[wh.type]}
                        </span>
                        <span className="text-sm font-medium text-gray-100 truncate">{wh.name}</span>
                    </div>
                    {/* Event badges + frequency */}
                    <div className="flex flex-wrap gap-1 mt-1.5 pl-4">
                        {wh.events?.ban && <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30">{t('notifications.list.badgeBan')}</span>}
                        {wh.events?.attempt && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">{t('notifications.list.badgeAttempt')}</span>}
                        {wh.events?.action && <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 border border-blue-500/30">{t('notifications.list.badgeAction')}</span>}
                        {!wh.events?.ban && !wh.events?.attempt && !wh.events?.action && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-700/60 text-gray-500">{t('notifications.list.badgeNone')}</span>
                        )}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-700/60 text-gray-400">
                            {wh.batchWindow ? t('notifications.list.batched', { min: wh.batchWindow }) : t('notifications.list.immediate')}
                        </span>
                    </div>
                </div>
                {result && (
                    <span className={`flex items-center gap-1 text-xs shrink-0 ${result.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                        {result.ok ? <CheckCircle size={12} /> : <AlertCircle size={12} />}
                        {result.msg}
                    </span>
                )}
                <div className="flex items-center gap-1 shrink-0">
                    <Switch label={wh.name} enabled={wh.enabled} onChange={v => toggleWh(wh.id, v)} />
                    <button type="button" onClick={() => testWh(wh.id)} disabled={testingId === wh.id || !wh.enabled}
                        title={t('notifications.list.testTooltip')}
                        className="flex items-center gap-1 px-2 py-1 ml-2 rounded-lg text-xs font-medium border border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 disabled:opacity-40 transition-colors">
                        {testingId === wh.id ? <Loader2 size={11} className="animate-spin" /> : <Zap size={11} />}
                        {t('common.test')}
                    </button>
                    <button type="button" onClick={() => openEditForm(wh)} title={t('notifications.list.editTooltip')}
                        aria-label={t('notifications.list.editTooltip')}
                        className="p-1.5 text-gray-500 hover:text-white transition-colors">
                        <Edit2 size={14} />
                    </button>
                    <button type="button" onClick={() => deleteWh(wh.id)} disabled={deletingId === wh.id}
                        title={t('notifications.list.deleteTooltip')} aria-label={t('notifications.list.deleteTooltip')}
                        className="p-1.5 text-gray-500 hover:text-red-400 disabled:opacity-40 transition-colors">
                        {deletingId === wh.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    </button>
                </div>
            </div>
        );
    };

    // Buttons that open the add form, one per webhook type
    const addButtons = (
        <div className="flex flex-wrap gap-2">
            {(['discord', 'telegram', 'generic'] as const).map(type => {
                const isActive = showForm === type && !editId;
                const color = WEBHOOK_TYPE_COLORS[type];
                const icon = WEBHOOK_TYPE_ICONS[type];
                return (
                    <button key={type} type="button" onClick={() => openAddForm(type)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all"
                        style={{
                            color: isActive ? '#fff' : color,
                            borderColor: color,
                            background: isActive ? color : `${color}18`,
                            boxShadow: isActive ? `0 0 8px ${color}88` : undefined,
                        }}>
                        {icon
                            ? <img src={icon} alt={type} style={{ width: 13, height: 13, objectFit: 'contain', filter: isActive ? 'brightness(10)' : undefined }} />
                            : <Plus size={12} />}
                        {WEBHOOK_TYPE_LABELS[type]}
                    </button>
                );
            })}
        </div>
    );

    return (
        <Section title={t('notifications.title')} icon={Bell} iconColor="amber">
            <div className="space-y-5">
                {/* Tab bar */}
                <div className="flex gap-1 p-1 lv-card border lv-border rounded-xl w-fit" role="tablist">
                    {([
                        { id: 'internal' as const, label: t('notifications.tabInternal'), icon: Bell, activeColor: 'bg-amber-500/15 text-amber-300 border-amber-500/40' },
                        { id: 'webhooks' as const, label: t('notifications.tabWebhooks'), icon: Share2, activeColor: 'bg-blue-500/15 text-blue-300 border-blue-500/40' },
                    ]).map(tab => {
                        const Icon = tab.icon;
                        const isActive = activeNotifTab === tab.id;
                        return (
                            <button key={tab.id} type="button" role="tab" aria-selected={isActive} onClick={() => setActiveNotifTab(tab.id)}
                                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm font-medium border transition-all ${isActive ? tab.activeColor : 'border-transparent text-gray-400 hover:text-gray-200'}`}>
                                <Icon size={14} />
                                {tab.label}
                                {tab.id === 'webhooks' && (
                                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold font-mono border ${isActive ? 'bg-blue-500/30 text-blue-200 border-blue-400/40' : 'bg-gray-700 text-gray-400 border-gray-600'}`}>
                                        {wLoading ? '…' : activeWh}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                {/* Internal notifications */}
                {activeNotifTab === 'internal' && (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                        <SettingsCard
                            icon={Bell}
                            color="bg-amber-500/15 text-amber-400"
                            title={t('notifications.tabInternal')}
                            description={t('notifications.internalDescription')}
                            actions={prefsSaving
                                ? <span className="flex items-center gap-1.5 text-xs text-cyan-400" aria-live="polite"><Loader2 size={12} className="animate-spin" />{t('common.saving')}</span>
                                : undefined}
                        >
                            {eventKeys.map(key => (
                                <SettingRow key={key} label={t(`notifications.eventLabels.${key}`)} help={t(`notifications.internal.${key}Description`)}>
                                    <Switch label={t(`notifications.eventLabels.${key}`)} enabled={prefs[key]}
                                        onChange={v => savePref(key, v)} disabled={prefsSaving} />
                                </SettingRow>
                            ))}
                        </SettingsCard>
                    </div>
                )}

                {/* Webhooks */}
                {activeNotifTab === 'webhooks' && (
                    <div className="space-y-5">
                        <SettingsCard
                            icon={SlidersHorizontal}
                            color="bg-blue-500/15 text-blue-400"
                            title={t('notifications.tabWebhooks')}
                            description={t('notifications.webhooksDescription')}
                            actions={addButtons}
                        >
                            {wLoading ? (
                                <div className="flex items-center gap-2 text-gray-500 text-sm py-3.5">
                                    <Loader2 size={14} className="animate-spin" /> {t('common.loading')}
                                </div>
                            ) : webhooks.length === 0 ? (
                                <p className="text-sm text-gray-500 py-3.5">{t('notifications.list.empty')}</p>
                            ) : (
                                webhooks.map(renderWebhookRow)
                            )}
                        </SettingsCard>

                        {showForm && renderForm(showForm)}
                    </div>
                )}
            </div>
        </Section>
    );
};
