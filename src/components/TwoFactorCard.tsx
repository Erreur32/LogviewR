/**
 * Two-factor sign-in of the signed-in account (profile page): set up with a QR code, then turned
 * off or given new recovery codes with the password and a code.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, AlertTriangle, ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import { useNotificationStore } from '../stores/notificationStore';
import { FIELD_CLASS, SettingRow, SettingsCard } from './settings/SettingsUi';

interface Status { enabled: boolean; recoveryCodesLeft: number; oldRecoveryCodes: boolean }
interface Setup { secret: string; qrSvg: string }
interface Changed { recoveryCodes?: string[] }

const PRIMARY = 'px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg text-white text-sm font-medium transition-colors';
const SECONDARY = 'px-4 py-1.5 border border-gray-700 hover:border-gray-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg text-gray-300 text-sm transition-colors';
const DANGER = 'px-4 py-1.5 bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg text-white text-sm font-medium transition-colors';

const notify = (message: string, ok = true) => useNotificationStore.getState().addAction(message, ok);

export const TwoFactorCard: React.FC = () => {
    const { t } = useTranslation();
    const [status, setStatus] = useState<Status | null>(null);
    const [setup, setSetup] = useState<Setup | null>(null);
    const [codes, setCodes] = useState<string[] | null>(null);
    const [password, setPassword] = useState('');
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        const response = await api.get<Status>('/api/two-factor');
        if (response.success && response.result) setStatus(response.result);
        else setError(response.error?.message ?? null);
    }, []);
    useEffect(() => { void refresh(); }, [refresh]);

    /** One call to the server: its answer, or null with the error shown */
    const send = async <T,>(action: string, body: object): Promise<T | null> => {
        setBusy(true);
        setError(null);
        const response = await api.post<T>(`/api/two-factor/${action}`, body);
        setBusy(false);
        setCode('');
        if (response.success && response.result) {
            setPassword('');
            return response.result;
        }
        // The setup expired: back to the password
        if (response.error?.code === 'TWO_FACTOR_NOT_STARTED') setSetup(null);
        setError(response.error?.message ?? null);
        return null;
    };

    const start = async (e: React.FormEvent) => {
        e.preventDefault();
        const result = await send<Setup>('setup', { password });
        if (result) setSetup(result);
    };

    /** The server ends the other sessions: this one goes on with the new cookie */
    const change = async (action: 'enable' | 'disable' | 'recovery-codes', message?: string) => {
        const result = await send<Changed>(action, { password, code });
        if (!result) return;
        setSetup(null);
        setCodes(result.recoveryCodes ?? null);
        if (message) notify(message);
        // Not checkAuth(): it shows the loading screen in place of the page, and the codes would be lost
        await refresh();
    };

    const confirmSetup = (e: React.FormEvent) => {
        e.preventDefault();
        void change('enable', t('twoFactor.enabled'));
    };

    const copyCodes = async () => {
        try {
            await navigator.clipboard.writeText((codes ?? []).join('\n'));
            notify(t('twoFactor.codesCopied'));
        } catch {
            // No clipboard over plain HTTP
            notify(t('twoFactor.copyFailed'), false);
        }
    };

    const passwordRow = (
        <SettingRow label={t('twoFactor.password')} htmlFor="two-factor-password">
            <input
                id="two-factor-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                maxLength={72}
                required
                className={`w-48 ${FIELD_CLASS}`}
            />
        </SettingRow>
    );
    const codeRow = (label: string) => (
        <SettingRow label={label} htmlFor="two-factor-code">
            <input
                id="two-factor-code"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="one-time-code"
                maxLength={32}
                required
                className={`w-48 font-mono ${FIELD_CLASS}`}
            />
        </SettingRow>
    );

    let body: React.ReactNode = null;
    if (codes) {
        body = (
            <div className="py-3.5 space-y-3">
                <p className="text-sm text-gray-300">{t('twoFactor.codesIntro')}</p>
                <ul className="grid grid-cols-2 gap-2 rounded-lg border border-gray-700 lv-inset p-3 font-mono text-sm text-gray-100">
                    {codes.map((c) => <li key={c}>{c}</li>)}
                </ul>
                <div className="flex justify-end gap-2">
                    <button type="button" onClick={copyCodes} className={SECONDARY}>{t('twoFactor.copyCodes')}</button>
                    <button type="button" onClick={() => setCodes(null)} className={PRIMARY}>{t('twoFactor.codesSaved')}</button>
                </div>
            </div>
        );
    } else if (setup) {
        body = (
            <form onSubmit={confirmSetup} className="divide-y lv-divide">
                <div className="py-3.5 space-y-3">
                    <p className="text-sm text-gray-300">{t('twoFactor.scan')}</p>
                    <div className="flex flex-wrap items-center gap-4">
                        <img
                            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(setup.qrSvg)}`}
                            alt={t('twoFactor.qrAlt')}
                            className="w-44 h-44 rounded-lg bg-white"
                        />
                        <div className="min-w-0 flex-1 space-y-1 text-xs">
                            <p className="text-gray-500">{t('twoFactor.manual')}</p>
                            <code className="block break-all font-mono text-gray-200">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
                        </div>
                    </div>
                </div>
                {codeRow(t('twoFactor.firstCode'))}
                <div className="flex justify-end gap-2 py-3.5">
                    <button type="button" onClick={() => { setSetup(null); setError(null); }} className={SECONDARY}>{t('twoFactor.cancel')}</button>
                    <button type="submit" disabled={busy || !code} className={PRIMARY}>{t('twoFactor.confirm')}</button>
                </div>
            </form>
        );
    } else if (status?.enabled) {
        const ready = !busy && Boolean(password && code);
        body = (
            <>
                <p className="py-3.5 text-xs text-gray-400">
                    {t('twoFactor.codesLeft', { count: status.recoveryCodesLeft })} {t('twoFactor.changeHelp')}
                </p>
                {status.oldRecoveryCodes && (
                    <div className="my-3.5 flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200" role="status">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-400" />
                        <div className="min-w-0 space-y-1.5">
                            <p className="text-sm font-medium text-amber-300">{t('twoFactor.oldCodesTitle')}</p>
                            <p>{t('twoFactor.oldCodes')}</p>
                            <ol className="list-decimal space-y-0.5 pl-4">
                                <li>{t('twoFactor.oldCodesStep1')}</li>
                                <li>{t('twoFactor.oldCodesStep2')}</li>
                                <li>{t('twoFactor.oldCodesStep3')}</li>
                            </ol>
                        </div>
                    </div>
                )}
                {passwordRow}
                {codeRow(t('twoFactor.code'))}
                <div className="flex flex-wrap justify-end gap-2 py-3.5">
                    <button type="button" disabled={!ready} onClick={() => change('recovery-codes')} className={SECONDARY}>{t('twoFactor.newCodes')}</button>
                    <button
                        type="button"
                        disabled={!ready}
                        onClick={() => { if (confirm(t('twoFactor.disableConfirm'))) void change('disable', t('twoFactor.disabled')); }}
                        className={DANGER}
                    >
                        {t('twoFactor.disable')}
                    </button>
                </div>
            </>
        );
    } else if (status) {
        body = (
            <form onSubmit={start} className="divide-y lv-divide">
                {passwordRow}
                <div className="flex justify-end py-3.5">
                    <button type="submit" disabled={busy || !password} className={PRIMARY}>{t('twoFactor.enable')}</button>
                </div>
            </form>
        );
    }

    return (
        <SettingsCard
            icon={ShieldCheck}
            color="bg-emerald-500/15 text-emerald-400"
            title={t('twoFactor.title')}
            description={t('twoFactor.intro')}
            actions={status && (
                <span className={`px-1.5 py-0.5 rounded border text-[11px] ${status.enabled ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' : 'border-gray-700 text-gray-400'}`}>
                    {status.enabled ? t('twoFactor.on') : t('twoFactor.off')}
                </span>
            )}
        >
            {error && (
                <p className="flex items-start gap-2 py-3 text-sm text-red-400" role="alert">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />{error}
                </p>
            )}
            {body}
        </SettingsCard>
    );
};
