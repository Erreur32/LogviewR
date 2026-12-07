/**
 * Settings > BanviewR
 *
 * Read-only link to a BanviewR instance: URL, API token (write-only, never shown back), on/off,
 * connection test. Every fail2ban change stays in BanviewR.
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ExternalLink, Loader2, PlugZap, Save, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../api/client';
import { Section, SettingRow } from './SettingsSection';
import { useNotificationStore } from '../stores/notificationStore';
import { useBanviewrStore } from '../stores/banviewrStore';
import { BanviewrSetupGuide } from './BanviewrSetupGuide';

interface PublicConfig {
  enabled: boolean;
  url: string;
  hasToken: boolean;
  tokenHint: string;
  fromEnv?: { url: boolean; token: boolean };
}

interface TestResult {
  ok: boolean;
  version?: string;
  readOnly?: boolean;
  hosts?: number;
  error?: string;
  code?: string;
}

/** What to do for each connection test failure, by BanviewR / client error code */
const HINTS = new Set(['UNREACHABLE', 'TIMEOUT', 'INVALID_RESPONSE', 'UNAUTHORIZED', 'FORBIDDEN', 'NO_TOKEN', 'VALIDATION', 'RATE_LIMITED']);
function hintKey(code: string | undefined): string {
  if (code && HINTS.has(code)) return code;
  if (code?.startsWith('HTTP_')) return 'INVALID_RESPONSE';
  return 'OTHER';
}

const inputClass = 'w-80 max-w-full px-3 py-1.5 rounded-lg bg-theme-primary border border-theme text-sm text-theme-primary focus:outline-none focus:border-blue-500/60';

export const BanviewrSection: React.FC = () => {
  const { t } = useTranslation();
  const { addAction } = useNotificationStore();
  const fetchStatus = useBanviewrStore((s) => s.fetchStatus);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);

  useEffect(() => {
    api.get<PublicConfig>('/api/banviewr/config').then((res) => {
      if (res.success && res.result) {
        setConfig(res.result);
        setUrl(res.result.url);
        setEnabled(res.result.enabled);
      }
    }).catch(() => undefined);
  }, []);

  /** Saves the form; returns true on success. `quiet` skips the success toast (used before a test). */
  const save = async (extra: { clearToken?: boolean } = {}, quiet = false): Promise<boolean> => {
    setSaving(true);
    try {
      const res = await api.post<PublicConfig & { ok: boolean; error?: string }>('/api/banviewr/config', {
        enabled,
        url,
        ...(token.trim() ? { token: token.trim() } : {}),
        ...extra,
      });
      if (res.success && res.result?.ok) {
        setConfig((c) => ({ ...c, ...res.result! }));
        setToken('');
        if (!quiet) addAction(t('banviewr.settings.saved'), true);
        fetchStatus(true);
        return true;
      }
      addAction(res.result?.error ?? res.error?.message ?? t('banviewr.settings.saveFailed'), false);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try {
      // The server only tests saved settings: save what is in the form first
      if (!(await save({}, true))) return;
      const res = await api.post<TestResult>('/api/banviewr/test');
      setTest(res.success && res.result ? res.result : { ok: false, error: res.error?.message });
    } finally {
      setTesting(false);
    }
  };

  if (!config) {
    return <div className="flex items-center gap-2 text-theme-secondary text-sm p-4"><Loader2 size={16} className="animate-spin" />{t('common.loading', 'Chargement...')}</div>;
  }

  let tokenDescription = t('banviewr.settings.tokenDesc');
  if (config.fromEnv?.token) tokenDescription = t('banviewr.settings.fromEnv');
  else if (config.hasToken) tokenDescription = t('banviewr.settings.tokenSet', { hint: config.tokenHint });

  return (
    <div className="space-y-6">
      <Section title={t('banviewr.settings.title')} icon={ShieldCheck} iconColor="red">
        <p className="text-sm text-theme-secondary mb-3">{t('banviewr.settings.intro')}</p>
        <SettingRow label={t('banviewr.settings.enabled')} description={t('banviewr.settings.enabledDesc')}>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="w-4 h-4 accent-blue-500" />
        </SettingRow>
        <SettingRow label={t('banviewr.settings.url')} description={config.fromEnv?.url ? t('banviewr.settings.fromEnv') : t('banviewr.settings.urlDesc')}>
          <input
            type="url"
            value={url}
            disabled={config.fromEnv?.url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://banviewr.example.lan"
            className={inputClass}
          />
        </SettingRow>
        <SettingRow
          label={t('banviewr.settings.token')}
          description={tokenDescription}
        >
          <div className="flex items-center gap-2">
            <input
              type="password"
              autoComplete="off"
              value={token}
              disabled={config.fromEnv?.token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={config.hasToken ? '••••••••' : t('banviewr.settings.tokenPlaceholder')}
              className={inputClass}
            />
            {config.hasToken && !config.fromEnv?.token && (
              <button
                type="button"
                onClick={() => { save({ clearToken: true }).catch(() => undefined); }}
                className="px-2 py-1.5 text-xs rounded-lg border border-red-500/40 text-red-400 hover:bg-red-500/10"
              >
                {t('banviewr.settings.clearToken')}
              </button>
            )}
          </div>
        </SettingRow>

        <div className="flex flex-wrap items-center gap-2 pt-4">
          <button
            type="button"
            onClick={() => { save().catch(() => undefined); }}
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {t('banviewr.settings.save')}
          </button>
          <button
            type="button"
            onClick={runTest}
            disabled={testing || !url}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-theme text-theme-primary text-sm hover:bg-theme-tertiary disabled:opacity-50"
          >
            {testing ? <Loader2 size={14} className="animate-spin" /> : <PlugZap size={14} />}
            {t('banviewr.settings.test')}
          </button>
          {config.url && (
            <a href={config.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-blue-400 hover:underline ml-auto">
              {t('banviewr.openBanviewr')} <ExternalLink size={13} />
            </a>
          )}
        </div>

        {test && (
          <div className={`mt-4 p-3 rounded-lg border text-sm ${test.ok ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-red-500/40 bg-red-500/10 text-red-300'}`}>
            <div className="flex items-center gap-2 font-medium">
              {test.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
              {test.ok ? t('banviewr.settings.testOk') : t('banviewr.settings.testFailed')}
            </div>
            {test.version && <div className="mt-1">{t('banviewr.settings.version', { version: test.version })}</div>}
            {test.hosts !== undefined && <div>{t('banviewr.settings.hosts', { count: test.hosts })}</div>}
            {test.readOnly && <div>{t('banviewr.settings.readOnlyMode')}</div>}
            {!test.ok && <div className="mt-1">{t(`banviewr.settings.hint.${hintKey(test.code)}`)}</div>}
            {test.error && <div className="mt-1 font-mono text-xs break-all opacity-80">{test.code ? `${test.code}: ` : ''}{test.error}</div>}
          </div>
        )}
      </Section>

      <Section title={t('banviewr.settings.howTitle')} icon={ShieldCheck} iconColor="amber">
        <BanviewrSetupGuide compact />
        <p className="text-xs text-theme-tertiary mt-3">{t('banviewr.settings.howNote')}</p>
      </Section>
    </div>
  );
};
