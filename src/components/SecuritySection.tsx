/**
 * Security Section
 * 
 * Component for security settings within Administration
 * Organized in blocks with multiple columns
 */

import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Shield, ShieldAlert, Ban, Lock, AlertTriangle, Save, Loader2, CheckCircle, Info, Trash2, RefreshCw, Plus, Globe, ListChecks } from 'lucide-react';
import { Section } from './SettingsSection';
import { SettingsCard, SettingRow, SettingBlock, NumberField, MasterBar, Switch, FIELD_CLASS } from './settings/SettingsUi';
import { TrustedProxiesCard } from './settings/TrustedProxiesCard';
import { api } from '../api/client';
import { useUserAuthStore } from '../stores/userAuthStore';

/** Method and header presets shown as toggle chips in the CORS view. */
const CORS_METHOD_PRESETS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'];
const CORS_HEADER_PRESETS = ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'Cache-Control', 'X-CSRF-Token', 'X-Api-Key'];

interface CorsConfig {
    allowedOrigins?: string[];
    allowCredentials?: boolean;
    allowedMethods?: string[];
    allowedHeaders?: string[];
}

interface LoginSettings {
    maxLoginAttempts: number;
    lockoutDuration: number;
    sessionTimeoutHours: number;
}

const inOrder = (list?: string[]): string => JSON.stringify(list?.slice().sort((a, b) => a.localeCompare(b)));

const sameList = (a?: string[], b?: string[]): boolean => inOrder(a) === inOrder(b);

/** `saved` is null until it is loaded: nothing to save yet */
const loginChanged = (current: LoginSettings, saved: LoginSettings | null): boolean => saved !== null
    && !(current.maxLoginAttempts === saved.maxLoginAttempts
        && current.lockoutDuration === saved.lockoutDuration
        && current.sessionTimeoutHours === saved.sessionTimeoutHours);

const corsChanged = (current: CorsConfig | null, saved: CorsConfig | null): boolean => current !== null && saved !== null
    && !(current.allowCredentials === saved.allowCredentials
        && sameList(current.allowedOrigins, saved.allowedOrigins)
        && sameList(current.allowedMethods, saved.allowedMethods)
        && sameList(current.allowedHeaders, saved.allowedHeaders));

export const SecuritySection: React.FC<{ view?: 'protection' | 'auth' | 'network' }> = ({ view }) => {
    const { t } = useTranslation();
    const { user } = useUserAuthStore();
    const [isLoading, setIsLoading] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    
    // Security settings state
    const [jwtSecretWarning, setJwtSecretWarning] = useState(false);
    const [maxLoginAttempts, setMaxLoginAttempts] = useState(5);
    const [lockoutDuration, setLockoutDuration] = useState(15); // minutes
    const [trackingWindow, setTrackingWindow] = useState(30); // minutes
    const [sessionTimeoutHours, setSessionTimeoutHours] = useState(168); // hours (7 days default)
    const [showSessionWarning, setShowSessionWarning] = useState(false);
    
    // Blocked IPs state
    const [blockedIPs, setBlockedIPs] = useState<Array<{
        identifier: string;
        count: number;
        blockedUntil: number;
        remainingTime: number;
    }>>([]);
    const [isLoadingBlockedIPs, setIsLoadingBlockedIPs] = useState(false);
    
    // CORS configuration state
    const [corsConfig, setCorsConfig] = useState<CorsConfig | null>(null);
    const [newOrigin, setNewOrigin] = useState('');
    const [newMethod, setNewMethod] = useState('');
    const [newHeader, setNewHeader] = useState('');

    // Track initial values to detect unsaved changes
    const [initialSecuritySettings, setInitialSecuritySettings] = useState<LoginSettings | null>(null);
    const [initialCorsConfig, setInitialCorsConfig] = useState<CorsConfig | null>(null);

    // Check if there are unsaved changes
    const hasUnsavedSecurityChanges = loginChanged({ maxLoginAttempts, lockoutDuration, sessionTimeoutHours }, initialSecuritySettings);

    const hasUnsavedCorsChanges = corsChanged(corsConfig, initialCorsConfig);

    const hasUnsavedChanges = hasUnsavedSecurityChanges || hasUnsavedCorsChanges;

    useEffect(() => {
        checkSecuritySettings();
        loadBlockedIPs();
        loadCorsConfig();
    }, []);

    const checkSecuritySettings = async () => {
        try {
            const response = await api.get<{
                jwtSecretIsDefault: boolean;
                sessionTimeout: number;
                requireHttps: boolean;
                rateLimitEnabled: boolean;
                maxLoginAttempts: number;
                lockoutDuration: number;
                trackingWindow: number;
            }>('/api/system/security');
            if (response.success && response.result) {
                setJwtSecretWarning(response.result.jwtSecretIsDefault || false);
                const maxAttempts = response.result.maxLoginAttempts || 5;
                const lockout = response.result.lockoutDuration || 15;
                const timeout = response.result.sessionTimeout || 168;
                setMaxLoginAttempts(maxAttempts);
                setLockoutDuration(lockout);
                setTrackingWindow(response.result.trackingWindow || 30);
                setSessionTimeoutHours(timeout);
                // Store initial values
                setInitialSecuritySettings({
                    maxLoginAttempts: maxAttempts,
                    lockoutDuration: lockout,
                    sessionTimeoutHours: timeout
                });
            }
        } catch (error) {
            console.log('Security settings endpoint not available');
        }
    };

    const handleSaveSecuritySettings = async () => {
        setIsLoading(true);
        setMessage(null);
        
        try {
            const response = await api.post('/api/system/security', {
                maxLoginAttempts,
                lockoutDuration,
                sessionTimeoutHours
            });
            
            if (response.success) {
                const result = response.result as { message?: string } | undefined;
                const messageText = result?.message 
                    ? result.message 
                    : t('security.saveSuccess');
                setMessage({ type: 'success', text: messageText });
                // Reload settings to get updated values
                await checkSecuritySettings();
                setShowSessionWarning(false);
                // Reset initial values after save
                setInitialSecuritySettings({
                    maxLoginAttempts,
                    lockoutDuration,
                    sessionTimeoutHours
                });
            } else {
                const error = response.error as { message?: string } | undefined;
                setMessage({ type: 'error', text: error?.message || t('security.saveError') });
            }
        } catch (error) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : t('security.saveError') });
        } finally {
            setIsLoading(false);
        }
    };

    const handleSessionTimeoutChange = (value: number) => {
        setSessionTimeoutHours(value);
        // Show warning if changing from default or if value is significantly different
        if (value !== 168) {
            setShowSessionWarning(true);
        } else {
            setShowSessionWarning(false);
        }
    };

    const loadBlockedIPs = async () => {
        setIsLoadingBlockedIPs(true);
        try {
            const response = await api.get<Array<{
                identifier: string;
                count: number;
                blockedUntil: number;
                remainingTime: number;
            }>>('/api/security/blocked');
            if (response.success && response.result) {
                setBlockedIPs(response.result);
            }
        } catch (error) {
            console.error('Failed to load blocked IPs:', error);
        } finally {
            setIsLoadingBlockedIPs(false);
        }
    };

    const handleUnblock = async (identifier: string) => {
        try {
            const response = await api.post(`/api/security/blocked/${encodeURIComponent(identifier)}/unblock`);
            if (response.success) {
                // Reload the list
                await loadBlockedIPs();
                setMessage({ type: 'success', text: t('security.unblockSuccess', { id: identifier }) });
                setTimeout(() => setMessage(null), 3000);
            }
        } catch (error: unknown) {
            const errorMessage = (error as any)?.response?.data?.error?.message || t('security.unblockError');
            setMessage({ 
                type: 'error', 
                text: errorMessage
            });
            setTimeout(() => setMessage(null), 3000);
        }
    };

    const formatRemainingTime = (seconds: number): string => {
        if (seconds <= 0) return t('security.expired');
        const minutes = Math.ceil(seconds / 60);
        if (minutes < 60) return t('security.minutesShort', { count: minutes });
        const hours = Math.floor(minutes / 60);
        const remainingMinutes = minutes % 60;
        if (remainingMinutes === 0) {
            return t('security.hoursShort', { hours });
        }
        return t('security.hoursMinutes', { hours, minutes: remainingMinutes });
    };

    const loadCorsConfig = async () => {
        try {
            const response = await api.get<{ corsConfig?: {
                allowedOrigins?: string[];
                allowCredentials?: boolean;
                allowedMethods?: string[];
                allowedHeaders?: string[];
            } }>('/api/system/general');
            if (response.success && response.result) {
                const config = response.result.corsConfig || null;
                setCorsConfig(config);
                // Store initial values (deep copy)
                setInitialCorsConfig(config ? JSON.parse(JSON.stringify(config)) : null);
            }
        } catch (error) {
            console.error('Failed to load CORS config:', error);
        }
    };

    const handleSaveCorsConfig = async () => {
        setIsLoading(true);
        setMessage(null);
        
        try {
            const response = await api.put('/api/system/general', {
                corsConfig: corsConfig || {
                    allowedOrigins: [],
                    allowCredentials: true,
                    allowedMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
                    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
                }
            });
            
            if (response.success) {
                setMessage({ type: 'success', text: t('security.corsSaveSuccess') });
                setTimeout(() => setMessage(null), 5000);
                // Reload CORS config to get updated values
                await loadCorsConfig();
            } else {
                const error = response.error as { message?: string } | undefined;
                setMessage({ type: 'error', text: error?.message || t('security.saveError') });
            }
        } catch (error) {
            setMessage({ type: 'error', text: error instanceof Error ? error.message : t('security.saveError') });
        } finally {
            setIsLoading(false);
        }
    };

    const addOrigin = () => {
        if (newOrigin.trim()) {
            const origins = corsConfig?.allowedOrigins || [];
            if (!origins.includes(newOrigin.trim())) {
                setCorsConfig({
                    ...corsConfig,
                    allowedOrigins: [...origins, newOrigin.trim()],
                    allowCredentials: corsConfig?.allowCredentials !== undefined ? corsConfig.allowCredentials : true,
                    allowedMethods: corsConfig?.allowedMethods || ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
                    allowedHeaders: corsConfig?.allowedHeaders || ['Content-Type', 'Authorization', 'X-Requested-With']
                });
                setNewOrigin('');
            }
        }
    };

    const removeOrigin = (origin: string) => {
        const origins = corsConfig?.allowedOrigins || [];
        setCorsConfig({
            ...corsConfig,
            allowedOrigins: origins.filter(o => o !== origin),
            allowCredentials: corsConfig?.allowCredentials !== undefined ? corsConfig.allowCredentials : true,
            allowedMethods: corsConfig?.allowedMethods || ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
            allowedHeaders: corsConfig?.allowedHeaders || ['Content-Type', 'Authorization', 'X-Requested-With']
        });
    };

    const toggleMethod = (method: string) => {
        const methods = corsConfig?.allowedMethods || [];
        const next = methods.includes(method) ? methods.filter(m => m !== method) : [...methods, method];
        setCorsConfig({ ...corsConfig, allowedMethods: next, allowedOrigins: corsConfig?.allowedOrigins || [], allowCredentials: corsConfig?.allowCredentials ?? true, allowedHeaders: corsConfig?.allowedHeaders || [] });
    };

    const toggleHeader = (header: string) => {
        const headers = corsConfig?.allowedHeaders || [];
        const next = headers.includes(header) ? headers.filter(h => h !== header) : [...headers, header];
        setCorsConfig({ ...corsConfig, allowedHeaders: next, allowedOrigins: corsConfig?.allowedOrigins || [], allowCredentials: corsConfig?.allowCredentials ?? true, allowedMethods: corsConfig?.allowedMethods || [] });
    };

    const addMethod = () => {
        if (newMethod.trim()) {
            const methods = corsConfig?.allowedMethods || [];
            if (!methods.includes(newMethod.trim().toUpperCase())) {
                setCorsConfig({
                    ...corsConfig,
                    allowedMethods: [...methods, newMethod.trim().toUpperCase()],
                    allowedOrigins: corsConfig?.allowedOrigins || [],
                    allowCredentials: corsConfig?.allowCredentials !== undefined ? corsConfig.allowCredentials : true,
                    allowedHeaders: corsConfig?.allowedHeaders || ['Content-Type', 'Authorization', 'X-Requested-With']
                });
                setNewMethod('');
            }
        }
    };

    const removeMethod = (method: string) => {
        const methods = corsConfig?.allowedMethods || [];
        setCorsConfig({
            ...corsConfig,
            allowedMethods: methods.filter(m => m !== method),
            allowedOrigins: corsConfig?.allowedOrigins || [],
            allowCredentials: corsConfig?.allowCredentials !== undefined ? corsConfig.allowCredentials : true,
            allowedHeaders: corsConfig?.allowedHeaders || ['Content-Type', 'Authorization', 'X-Requested-With']
        });
    };

    const addHeader = () => {
        if (newHeader.trim()) {
            const headers = corsConfig?.allowedHeaders || [];
            if (!headers.includes(newHeader.trim())) {
                setCorsConfig({
                    ...corsConfig,
                    allowedHeaders: [...headers, newHeader.trim()],
                    allowedOrigins: corsConfig?.allowedOrigins || [],
                    allowCredentials: corsConfig?.allowCredentials !== undefined ? corsConfig.allowCredentials : true,
                    allowedMethods: corsConfig?.allowedMethods || ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']
                });
                setNewHeader('');
            }
        }
    };

    const removeHeader = (header: string) => {
        const headers = corsConfig?.allowedHeaders || [];
        setCorsConfig({
            ...corsConfig,
            allowedHeaders: headers.filter(h => h !== header),
            allowedOrigins: corsConfig?.allowedOrigins || [],
            allowCredentials: corsConfig?.allowCredentials !== undefined ? corsConfig.allowCredentials : true,
            allowedMethods: corsConfig?.allowedMethods || ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']
        });
    };

    const saveButton = (
        <button
            type="button"
            onClick={handleSaveSecuritySettings}
            disabled={isLoading}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
            {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{t('security.saveSettings')}</span>
        </button>
    );

    return (
        <div className="space-y-6">
            {/* Unsaved Changes Notification (the protection view shows it in its top bar) */}
            {hasUnsavedChanges && view !== 'protection' && (
                <div className="px-5 py-4 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-start gap-3">
                    <AlertTriangle size={20} className="text-amber-400 mt-0.5 flex-shrink-0" />
                    <div className="flex-1">
                        <h4 className="text-sm font-medium text-amber-400 mb-1">
                            {t('security.unsavedTitle')}
                        </h4>
                        <p className="text-xs text-amber-300">
                            {t('security.unsavedHint')}
                        </p>
                    </div>
                </div>
            )}

            {/* Message Banner */}
            {message && (
                <div className={`px-5 py-3 rounded-xl flex items-center gap-2 ${
                    message.type === 'success'
                        ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                        : 'bg-red-500/10 border border-red-500/30 text-red-400'
                }`}>
                    {message.type === 'success' ? (
                        <CheckCircle size={16} />
                    ) : (
                        <AlertTriangle size={16} />
                    )}
                    <span className="text-sm">{message.text}</span>
                </div>
            )}

            {/* JWT Secret Warning - Full Width Alert */}
            {jwtSecretWarning && (
                <div className="px-5 py-4 bg-yellow-500/10 border border-yellow-500/30 rounded-xl">
                    <div className="flex items-start gap-3">
                        <AlertTriangle size={20} className="text-yellow-400 mt-0.5 flex-shrink-0" />
                        <div className="flex-1">
                            <h4 className="text-sm font-medium text-yellow-400 mb-1">
                                {t('security.jwtWarningTitle')}
                            </h4>
                            <p className="text-xs text-yellow-300 mb-2">
                                {t('security.jwtWarningBody')}
                            </p>
                            <p className="text-xs text-gray-400">
                                {t('security.jwtWarningProduction')}
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {/* Attack Protection */}
            {(!view || view === 'protection') && (
                <Section title={t('security.subTabs.protection')} icon={Shield} iconColor="red">
                    <div className="space-y-5">
                        {/* Status + save */}
                        <MasterBar
                            title={t('security.protectionActive')}
                            help={t('security.protectionActiveDesc', { max: maxLoginAttempts, duration: lockoutDuration })}
                            right={
                                <div className="flex items-center gap-3">
                                    {hasUnsavedSecurityChanges && (
                                        <span className="flex items-center gap-1.5 text-xs text-amber-400">
                                            <AlertTriangle size={14} />
                                            {t('security.unsavedTitle')}
                                        </span>
                                    )}
                                    {saveButton}
                                </div>
                            }
                        />

                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                            {/* Brute force limits */}
                            <SettingsCard icon={ShieldAlert} color="bg-red-500/15 text-red-400" title={t('security.attackProtectionTitle')}>
                                <SettingRow label={t('security.maxLoginAttempts')} help={t('security.maxLoginAttemptsDesc')}>
                                    <NumberField label={t('security.maxLoginAttempts')} value={maxLoginAttempts} min={3} max={10} unit={t('security.attempts')} onChange={setMaxLoginAttempts} />
                                </SettingRow>
                                <SettingRow label={t('security.lockoutDuration')} help={t('security.lockoutDurationDesc')}>
                                    <NumberField label={t('security.lockoutDuration')} value={lockoutDuration} min={5} max={60} unit={t('security.minutes')} onChange={setLockoutDuration} />
                                </SettingRow>
                                <SettingRow label={t('security.trackingWindow')} help={<>{t('security.trackingWindowDesc')} <span className="text-gray-600">{t('security.readOnly')}</span></>}>
                                    <NumberField label={t('security.trackingWindow')} value={trackingWindow} min={15} max={120} unit={t('security.minutes')} onChange={setTrackingWindow} disabled />
                                </SettingRow>
                            </SettingsCard>

                            {/* Blocked IPs and accounts */}
                            <SettingsCard
                                icon={Ban}
                                color="bg-orange-500/15 text-orange-400"
                                title={t('security.blockedTitle')}
                                description={t('security.blockedListDesc')}
                                actions={
                                    <button
                                        type="button"
                                        onClick={loadBlockedIPs}
                                        disabled={isLoadingBlockedIPs}
                                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-700 text-xs text-gray-300 hover:text-white hover:border-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        <RefreshCw size={13} className={isLoadingBlockedIPs ? 'animate-spin' : ''} />
                                        <span>{t('security.refresh')}</span>
                                    </button>
                                }
                            >
                                {isLoadingBlockedIPs ? (
                                    <div className="flex items-center justify-center py-8">
                                        <Loader2 className="animate-spin text-cyan-400" size={20} />
                                    </div>
                                ) : blockedIPs.length === 0 ? (
                                    <div className="flex items-center gap-2 py-6 text-sm text-gray-400">
                                        <CheckCircle size={16} className="text-emerald-400 shrink-0" />
                                        {t('security.noBlocked')}
                                    </div>
                                ) : (
                                    <div className="max-h-80 overflow-y-auto divide-y lv-divide">
                                        {blockedIPs.map((item) => (
                                            <div key={item.identifier} className="flex items-center justify-between gap-4 py-3">
                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-medium text-white font-mono truncate">{item.identifier}</span>
                                                        <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-400 text-xs shrink-0">
                                                            {t('security.attempt', { count: item.count })}
                                                        </span>
                                                    </div>
                                                    <p className="text-xs text-gray-500 mt-0.5">
                                                        {t('security.blockedFor')} <span className="text-orange-400 font-medium">{formatRemainingTime(item.remainingTime)}</span>
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleUnblock(item.identifier)}
                                                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-500/40 bg-red-500/10 text-xs text-red-300 hover:bg-red-500/20 transition-colors shrink-0"
                                                    title={t('security.unblockTitle')}
                                                >
                                                    <Trash2 size={13} />
                                                    <span>{t('security.unblock')}</span>
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </SettingsCard>
                        </div>
                    </div>
                </Section>
            )}

            {/* Authentication */}
            {(!view || view === 'auth') && (
                <SettingsCard icon={Lock} color="bg-blue-500/15 text-blue-400" title={t('security.authTitle')}>
                    <SettingRow
                        label={t('security.sessionTimeout')}
                        help={<>
                            {t('security.sessionTimeoutDesc')}
                            {sessionTimeoutHours >= 24 && (
                                <span className="block mt-1 text-blue-400 font-medium">
                                    = {sessionTimeoutHours % 24 === 0 ? sessionTimeoutHours / 24 : Math.round((sessionTimeoutHours / 24) * 10) / 10} {sessionTimeoutHours >= 48 ? t('security.days') : t('security.day')}
                                </span>
                            )}
                        </>}
                    >
                        <NumberField label={t('security.sessionTimeout')} value={sessionTimeoutHours} min={1} max={168} unit={t('security.hours')} onChange={handleSessionTimeoutChange} />
                    </SettingRow>
                    <div className="py-3.5 space-y-2">
                        {showSessionWarning && (
                            <p className="flex items-start gap-2 text-xs text-amber-300">
                                <AlertTriangle size={14} className="text-amber-400 mt-0.5 shrink-0" />
                                {t('security.sessionWarning')}
                            </p>
                        )}
                        <p className="flex items-start gap-2 text-xs text-gray-500">
                            <Info size={14} className="mt-0.5 shrink-0" />
                            {t('security.sessionStorageNote')}
                        </p>
                    </div>
                </SettingsCard>
            )}

            {(!view || view === 'network') && user?.role === 'admin' && <TrustedProxiesCard />}

            {/* CORS */}
            {(!view || view === 'network') && (() => {
                const noOrigins = (corsConfig?.allowedOrigins?.length ?? 0) === 0;
                const credentialsOn = corsConfig?.allowCredentials !== undefined ? corsConfig.allowCredentials : true;
                const customMethods = (corsConfig?.allowedMethods ?? []).filter(m => !CORS_METHOD_PRESETS.includes(m));
                const customHeaders = (corsConfig?.allowedHeaders ?? []).filter(h => !CORS_HEADER_PRESETS.includes(h));
                const addButtonClass = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-sm text-cyan-300 hover:bg-cyan-500/20 transition-colors shrink-0';
                const chipClass = (active: boolean) => `px-2.5 py-1 rounded-md text-xs font-mono border transition-colors ${active
                    ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                    : 'border-gray-700 bg-transparent text-gray-500 hover:border-gray-600 hover:text-gray-300'}`;
                const customChip = (value: string, onRemove: () => void) => (
                    <span key={value} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-purple-500/40 bg-purple-500/10 text-xs font-mono text-purple-300">
                        {value}
                        <button type="button" onClick={onRemove} className="text-red-400 hover:text-red-300 transition-colors" title={t('security.remove')} aria-label={`${t('security.remove')} ${value}`}>
                            <Trash2 size={11} />
                        </button>
                    </span>
                );
                return (
                    <Section title={t('security.corsTitle')} icon={Globe} iconColor="cyan">
                        <div className="space-y-5">
                            {/* Intro + save */}
                            <MasterBar
                                title={t('security.corsIntroTitle')}
                                help={t('security.corsIntroDesc')}
                                right={
                                    <div className="flex items-center gap-3">
                                        {hasUnsavedCorsChanges && (
                                            <span className="flex items-center gap-1.5 text-xs text-amber-400">
                                                <AlertTriangle size={14} />
                                                {t('security.unsavedTitle')}
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={handleSaveCorsConfig}
                                            disabled={isLoading}
                                            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-sm font-medium text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                                            <span>{t('security.saveCors')}</span>
                                        </button>
                                    </div>
                                }
                            />

                            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                                {/* Allowed origins + credentials */}
                                <SettingsCard icon={Globe} color="bg-cyan-500/15 text-cyan-400" title={t('security.allowedOrigins')} description={t('security.allowedOriginsDesc')}>
                                    <div className="py-3.5 space-y-3">
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                value={newOrigin}
                                                onChange={(e) => setNewOrigin(e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && addOrigin()}
                                                placeholder={t('security.originPlaceholder')}
                                                aria-label={t('security.allowedOrigins')}
                                                className={`${FIELD_CLASS} flex-1 min-w-0 placeholder-gray-500`}
                                            />
                                            <button type="button" onClick={addOrigin} className={addButtonClass}>
                                                <Plus size={14} />
                                                <span>{t('security.add')}</span>
                                            </button>
                                        </div>
                                        {noOrigins ? (
                                            <p className="text-xs text-gray-500">{t('security.noOriginsConfigured')}</p>
                                        ) : (
                                            <div className="divide-y lv-divide rounded-lg border lv-border">
                                                {corsConfig!.allowedOrigins.map((origin) => (
                                                    <div key={origin} className="flex items-center justify-between gap-3 px-3 py-2">
                                                        <span className="text-sm text-white font-mono truncate">{origin}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => removeOrigin(origin)}
                                                            className="p-1 rounded text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors shrink-0"
                                                            title={t('security.remove')}
                                                            aria-label={`${t('security.remove')} ${origin}`}
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        <p className="flex items-start gap-2 text-xs text-gray-500">
                                            <Info size={14} className="mt-0.5 shrink-0" />
                                            <span>{t('security.corsPublicUrlHintIntro')} <span className="text-gray-400">{t('security.corsPublicUrlHintUrlPhrase')}</span> {t('security.corsPublicUrlHintScope')} <em>{t('admin.tabs.general')}</em>, {t('security.corsPublicUrlHintAction')}</span>
                                        </p>
                                    </div>
                                    <SettingRow label={t('security.allowCredentials')} help={t('security.allowCredentialsDesc')} disabled={noOrigins}>
                                        <div className="flex items-center gap-3">
                                            <span className="text-xs text-gray-400">{credentialsOn ? t('security.enabled') : t('security.disabled')}</span>
                                            <Switch
                                                label={t('security.allowCredentials')}
                                                enabled={credentialsOn}
                                                disabled={noOrigins}
                                                onChange={(v) => setCorsConfig({
                                                    ...corsConfig,
                                                    allowCredentials: v,
                                                    allowedOrigins: corsConfig?.allowedOrigins || [],
                                                    allowedMethods: corsConfig?.allowedMethods || ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
                                                    allowedHeaders: corsConfig?.allowedHeaders || ['Content-Type', 'Authorization', 'X-Requested-With']
                                                })}
                                            />
                                        </div>
                                    </SettingRow>
                                </SettingsCard>

                                {/* Methods + headers (inactive while no origin is configured) */}
                                <SettingsCard icon={ListChecks} color="bg-blue-500/15 text-blue-400" title={t('security.corsRequestsTitle')} description={noOrigins ? t('security.noOriginsConfigured') : undefined}>
                                    <SettingBlock label={t('security.allowedMethods')} help={t('security.allowedMethodsDesc')} disabled={noOrigins}>
                                        <div className={`space-y-3 ${noOrigins ? 'pointer-events-none select-none' : ''}`}>
                                            <div className="flex flex-wrap gap-1.5">
                                                {CORS_METHOD_PRESETS.map((m) => {
                                                    const active = corsConfig?.allowedMethods?.includes(m) ?? false;
                                                    return (
                                                        <button key={m} type="button" aria-pressed={active} disabled={noOrigins} onClick={() => toggleMethod(m)} className={`${chipClass(active)} font-semibold`}>
                                                            {m}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex gap-2">
                                                <input
                                                    type="text"
                                                    value={newMethod}
                                                    onChange={(e) => setNewMethod(e.target.value.toUpperCase())}
                                                    onKeyDown={(e) => e.key === 'Enter' && addMethod()}
                                                    placeholder={t('security.customMethodPlaceholder')}
                                                    aria-label={t('security.customMethodPlaceholder')}
                                                    disabled={noOrigins}
                                                    className={`${FIELD_CLASS} flex-1 min-w-0 placeholder-gray-500`}
                                                />
                                                <button type="button" onClick={addMethod} disabled={noOrigins} className={addButtonClass}>
                                                    <Plus size={13} />
                                                    <span>{t('security.add')}</span>
                                                </button>
                                            </div>
                                            {customMethods.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5">
                                                    {customMethods.map((method) => customChip(method, () => removeMethod(method)))}
                                                </div>
                                            )}
                                        </div>
                                    </SettingBlock>
                                    <SettingBlock label={t('security.allowedHeaders')} help={t('security.allowedHeadersDesc')} disabled={noOrigins}>
                                        <div className={`space-y-3 ${noOrigins ? 'pointer-events-none select-none' : ''}`}>
                                            <div className="flex flex-wrap gap-1.5">
                                                {CORS_HEADER_PRESETS.map((h) => {
                                                    const active = corsConfig?.allowedHeaders?.includes(h) ?? false;
                                                    return (
                                                        <button key={h} type="button" aria-pressed={active} disabled={noOrigins} onClick={() => toggleHeader(h)} className={chipClass(active)}>
                                                            {h}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex gap-2">
                                                <input
                                                    type="text"
                                                    value={newHeader}
                                                    onChange={(e) => setNewHeader(e.target.value)}
                                                    onKeyDown={(e) => e.key === 'Enter' && addHeader()}
                                                    placeholder={t('security.customHeaderPlaceholder')}
                                                    aria-label={t('security.customHeaderPlaceholder')}
                                                    disabled={noOrigins}
                                                    className={`${FIELD_CLASS} flex-1 min-w-0 placeholder-gray-500`}
                                                />
                                                <button type="button" onClick={addHeader} disabled={noOrigins} className={addButtonClass}>
                                                    <Plus size={13} />
                                                    <span>{t('security.add')}</span>
                                                </button>
                                            </div>
                                            {customHeaders.length > 0 && (
                                                <div className="flex flex-wrap gap-1.5">
                                                    {customHeaders.map((header) => customChip(header, () => removeHeader(header)))}
                                                </div>
                                            )}
                                        </div>
                                    </SettingBlock>
                                </SettingsCard>
                            </div>
                        </div>
                    </Section>
                );
            })()}


            {/* Save button for the auth view (the protection view has it in its top bar) */}
            {(!view || view === 'auth') && (
                <div className="flex justify-end">{saveButton}</div>
            )}
        </div>
    );
};
