/**
 * Settings > Plugins > BanviewR (options panel of the BanviewR plugin)
 *
 * Read-only link to a BanviewR instance: URL, API token (write-only, never shown back), connection
 * test, and the switch from the Fail2ban plugin. On/off is the plugin card's toggle. Every fail2ban change stays in BanviewR.
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRightLeft, CheckCircle2, ExternalLink, Loader2, PlugZap, Save, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../api/client';
import { Section, SettingRow } from './SettingsSection';
import { useNotificationStore } from '../stores/notificationStore';
import { banviewrHintKey, runBanviewrMigration, useBanviewrStore } from '../stores/banviewrStore';
import { usePluginStore } from '../stores/pluginStore';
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

const inputClass = 'w-80 max-w-full px-3 py-1.5 rounded-lg bg-theme-primary border border-theme text-sm text-theme-primary focus:outline-none focus:border-blue-500/60';

export const BanviewrSection: React.FC = () => {
  const { t } = useTranslation();
  const plugins = usePluginStore((s) => s.plugins);
  const fetchPlugins = usePluginStore((s) => s.fetchPlugins);
  const fail2banOn = plugins.some((p) => p.id === 'fail2ban' && p.enabled);
  const banviewrOn = plugins.some((p) => p.id === 'banviewr' && p.enabled);
  const [switching, setSwitching] = useState(false);
  const { addAction } = useNotificationStore();
  const fetchStatus = useBanviewrStore((s) => s.fetchStatus);
  const reachable = useBanviewrStore((s) => s.status?.reachable === true);
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);

  useEffect(() => {
    fetchStatus().catch(() => undefined);
  }, [fetchStatus]);

  useEffect(() => {
    api.get<PublicConfig>('/api/banviewr/config').then((res) => {
      if (res.success && res.result) {
        setConfig(res.result);
        setUrl(res.result.url);
      }
    }).catch(() => undefined);
  }, []);

  /** Saves the form; returns true on success. `quiet` skips the success toast (used before a test). */
  const save = async (extra: { clearToken?: boolean } = {}, quiet = false): Promise<boolean> => {
    setSaving(true);
    try {
      const res = await api.post<PublicConfig & { ok: boolean; code?: string; error?: string }>('/api/banviewr/config', {
        url,
        ...(token.trim() ? { token: token.trim() } : {}),
        ...extra,
      });
      if (res.success && res.result?.ok) {
        setConfig((c) => ({ ...c, ...res.result! }));
        setToken('');
        if (!quiet) addAction(t('banviewr.settings.saved'), true);
        fetchStatus(true);
        fetchPlugins(true);
        return true;
      }
      const code = res.result?.code;
      const message = code === 'BAD_TOKEN' ? t('banviewr.settings.hint.BAD_TOKEN') : res.result?.error;
      addAction(message ?? res.error?.message ?? t('banviewr.settings.saveFailed'), false);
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
      const result: TestResult = res.success && res.result ? res.result : { ok: false, error: res.error?.message };
      setTest(result);
      addAction(result.ok ? t('banviewr.settings.testOk') : t('banviewr.settings.testFailed'), result.ok);
    } finally {
      setTesting(false);
    }
  };

  /** Enables the plugin (and disables Fail2ban when it still runs), after a server-side test */
  const switchOn = async () => {
    setSwitching(true);
    try {
      const result = await runBanviewrMigration();
      if (result.ok) addAction(fail2banOn ? t('banviewr.migration.done') : t('banviewr.settings.enabledOk'), true);
      else setTest({ ok: false, code: result.code, error: result.error });
    } finally {
      setSwitching(false);
    }
  };

  if (!config) {
    return <div className="flex items-center gap-2 text-theme-secondary text-sm p-4"><Loader2 size={16} className="animate-spin" />{t('common.loading', 'Chargement...')}</div>;
  }

  // Connection proven: by the live status or by the last test in this panel
  const setupDone = reachable || test?.ok === true;

  let tokenDescription = t('banviewr.settings.tokenDesc');
  if (config.fromEnv?.token) tokenDescription = t('banviewr.settings.fromEnv');
  else if (config.hasToken) tokenDescription = t('banviewr.settings.tokenSet', { hint: config.tokenHint });

  return (
    <div className="space-y-6">
      <Section title={t('banviewr.settings.title')} icon={ShieldCheck} iconColor="red">
        <p className="text-sm text-theme-secondary mb-3">{t('banviewr.settings.intro')}</p>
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
            {!test.ok && <div className="mt-1">{t(`banviewr.settings.hint.${banviewrHintKey(test.code)}`)}</div>}
            {test.error && <div className="mt-1 font-mono text-xs break-all opacity-80">{test.code ? `${test.code}: ` : ''}{test.error}</div>}
            {test.ok && !banviewrOn && (
              <button
                type="button"
                onClick={() => { switchOn().catch(() => undefined); }}
                disabled={switching}
                className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-medium disabled:opacity-60"
              >
                {switching ? <Loader2 size={14} className="animate-spin" /> : <ArrowRightLeft size={14} />}
                {fail2banOn ? t('banviewr.settings.migrateNow') : t('banviewr.settings.enableNow')}
              </button>
            )}
          </div>
        )}
      </Section>

      {/* Setup guide folds away once the connection works (key remounts it when that changes) */}
      <Section
        key={setupDone ? 'setup-done' : 'setup-todo'}
        title={t('banviewr.settings.howTitle')}
        icon={ShieldCheck}
        iconColor="amber"
        collapsible
        defaultCollapsed={setupDone}
      >
        <BanviewrSetupGuide compact />
        <p className="text-xs text-theme-tertiary mt-3">{t('banviewr.settings.howNote')}</p>
      </Section>
    </div>
  );
};
