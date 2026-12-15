/**
 * Administration > General (/settings/general)
 *
 * Default page at startup, public URL and update check (+ changelog).
 * Layout: one card per topic, every row = label + help on the left, control in a fixed
 * right column so all inputs line up (see settings/SettingsUi.tsx).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Download, FileText, Loader2, Network, RefreshCw, Rocket, Save, Settings } from 'lucide-react';
import { api } from '../api/client';
import { usePluginStore } from '../stores/pluginStore';
import { useNotificationStore } from '../stores/notificationStore';
import { useUpdateStore } from '../stores/updateStore';
import { getVersionString } from '../constants/version';
import { ChangelogBlock } from './ChangelogBlock';
import { Section } from './SettingsSection';
import { Switch, SettingRow, SettingBlock, SettingsCard, SaveStatus, FIELD_CLASS, type SaveState } from './settings/SettingsUi';

// ── Update check ──────────────────────────────────────────────────────────────

const UPDATE_FREQUENCIES = [
  { value: 1,   label: '1h' },
  { value: 6,   label: '6h' },
  { value: 12,  label: '12h' },
  { value: 24,  label: '24h' },
  { value: 168, label: null as string | null },
];

/** Read-only value row (label left, value in the right column). */
const InfoRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center justify-between gap-4 py-2 text-xs">
    <span className="text-gray-500">{label}</span>
    <span className="text-right">{children}</span>
  </div>
);

const UpdateCheckCard: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { updateConfig, updateInfo, loadConfig, setConfig, checkForUpdates, isLoading, lastCheck } = useUpdateStore();
  const { addAction } = useNotificationStore();
  const [isSaving, setIsSaving] = useState(false);

  const handleCheckNow = async () => {
    await checkForUpdates(true);
    const info = useUpdateStore.getState().updateInfo;
    if (!info) return;
    if (info.error) {
      addAction(t('admin.general.updates.checkFailed', { error: info.error }), false);
    } else if (!info.updateAvailable) {
      addAction(t('admin.general.updates.alreadyUpToDate', { version: info.currentVersion }), true);
    }
    // update available: the header banner already signals it, no duplicate toast
  };

  useEffect(() => {
    loadConfig();
  }, []);

  useEffect(() => {
    if (updateConfig?.enabled) checkForUpdates();
  }, [updateConfig?.enabled]);

  const handleToggle = async (enabled: boolean) => {
    setIsSaving(true);
    try {
      await setConfig(enabled, updateConfig?.frequency ?? 24);
    } catch (e) {
      console.error('[UpdateCheckSection] toggle error:', e);
    } finally {
      setIsSaving(false);
    }
  };

  const handleFrequency = async (freq: number) => {
    setIsSaving(true);
    try {
      await setConfig(updateConfig?.enabled ?? false, freq);
    } catch (e) {
      console.error('[UpdateCheckSection] frequency error:', e);
    } finally {
      setIsSaving(false);
    }
  };

  const enabled   = updateConfig?.enabled ?? false;
  const frequency = updateConfig?.frequency ?? 24;
  const newerVersion = updateInfo?.latestVersion && updateInfo.latestVersion !== updateInfo.currentVersion;

  const checkButton = enabled ? (
    <button
      type="button"
      onClick={handleCheckNow}
      disabled={isLoading}
      className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-gray-700 text-gray-300 hover:text-white hover:border-gray-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
    >
      <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
      {isLoading ? t('admin.general.updates.checking') : t('admin.general.updates.checkNow')}
    </button>
  ) : undefined;

  return (
    <SettingsCard icon={Download} color="bg-amber-500/15 text-amber-400" title={t('admin.general.updates.title')} actions={checkButton}>
      <SettingRow label={t('admin.general.updates.autoCheck')}>
        <Switch enabled={enabled} onChange={handleToggle} disabled={isSaving} label={t('admin.general.updates.autoCheck')} />
      </SettingRow>

      {enabled && (
        <SettingRow sub label={t('admin.general.updates.frequency').replace(/\s*:\s*$/, '')} htmlFor="general-update-frequency">
          <select
            id="general-update-frequency"
            value={frequency}
            disabled={isSaving}
            onChange={(e) => handleFrequency(Number(e.target.value))}
            className={`w-48 ${FIELD_CLASS}`}
          >
            {UPDATE_FREQUENCIES.map(f => (
              <option key={f.value} value={f.value}>{f.label ?? t('admin.general.updates.frequency7d')}</option>
            ))}
          </select>
        </SettingRow>
      )}

      {/* Status, only when enabled */}
      {enabled && (
        <div className="py-3.5 space-y-3">
          <div className="rounded-lg border lv-border lv-inset px-3 divide-y lv-divide">
            <InfoRow label={t('admin.general.updates.currentVersion')}>
              <span className="font-mono text-gray-200">{updateInfo?.currentVersion || getVersionString()}</span>
            </InfoRow>
            {updateInfo?.latestVersion && (
              <InfoRow label={t('admin.general.updates.latestVersion')}>
                <span className="font-mono text-amber-400">{updateInfo.latestVersion}</span>
              </InfoRow>
            )}
            {newerVersion && (
              <InfoRow label={t('admin.general.updates.dockerImage')}>
                {updateInfo?.dockerReady === true && <span className="text-emerald-400 font-semibold">✓ {t('admin.general.updates.available')}</span>}
                {updateInfo?.dockerReady === false && <span className="text-orange-400">⟳ {t('admin.general.updates.buildInProgress')}</span>}
                {updateInfo?.dockerReady !== true && updateInfo?.dockerReady !== false && <span className="text-gray-600">-</span>}
              </InfoRow>
            )}
            {lastCheck && (
              <InfoRow label={t('admin.general.updates.lastCheck')}>
                <span className="text-gray-400 tabular-nums">{lastCheck.toLocaleTimeString(i18n.language)}</span>
              </InfoRow>
            )}
          </div>

          {/* Up to date */}
          {updateInfo && !updateInfo.updateAvailable && !updateInfo.error && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <CheckCircle2 size={14} />
              {t('admin.general.updates.upToDate', { version: updateInfo.currentVersion })}
            </p>
          )}

          {/* Update available */}
          {updateInfo?.updateAvailable && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 space-y-2">
              <p className="flex items-center gap-1.5 text-xs text-amber-400 font-semibold">
                <Rocket size={14} />
                {t('admin.general.updates.updateAvailable', { version: updateInfo.latestVersion })}
              </p>
              {updateInfo.releaseNotes && (
                <div>
                  <p className="text-xs text-gray-400 leading-relaxed whitespace-pre-wrap">{updateInfo.releaseNotes}</p>
                  <a
                    href={`https://github.com/erreur32/LogviewR/blob/main/CHANGELOG.md#${updateInfo.latestVersion?.replaceAll(/\./g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-amber-400/70 hover:text-amber-400 transition-colors mt-0.5 inline-block"
                  >
                    {t('admin.general.updates.viewChangelog')} →
                  </a>
                </div>
              )}
              {updateInfo.dockerReady ? (
                <code className="block text-xs text-cyan-300 bg-black/50 px-2 py-1.5 rounded border lv-border font-mono">
                  docker compose pull && docker compose up -d
                </code>
              ) : (
                <p className="text-xs text-orange-400/80">{t('admin.general.updates.dockerBuilding')}</p>
              )}
            </div>
          )}

          {/* Error */}
          {updateInfo?.error && (
            <p className="flex items-center gap-1.5 text-xs text-red-400">
              <AlertCircle size={14} />
              {`${t('common.error')} : ${updateInfo.error}`}
            </p>
          )}
        </div>
      )}

      <div className="py-3.5">
        <ChangelogBlock collapsible />
      </div>
    </SettingsCard>
  );
};

// ── Default page ──────────────────────────────────────────────────────────────

// Module-level cache so the card keeps its values across tab switches
let _defaultPageCache: { defaultPage: string; defaultPluginId: string; defaultLogFile: string; defaultFail2banTab: string; rememberLastFile: boolean } | null = null;

const FAIL2BAN_TABS = [
  { id: 'jails',   label: 'Jails' },
  { id: 'tracker', label: 'Tracker IPs' },
  { id: 'stats',   label: 'Stats' },
  { id: 'filtres', label: 'Filtres' },
  { id: 'actions', label: 'Actions' },
  { id: 'ban',     label: 'Ban Manager' },
  { id: 'carte',   label: 'Carte' },
  { id: 'iptables',label: 'IPTables' },
  { id: 'ipset',   label: 'IPSet' },
  { id: 'nftables',label: 'NFTables' },
  { id: 'config',  label: 'Config' },
  { id: 'audit',   label: 'Audit' },
];

const DefaultPageCard: React.FC = () => {
  const { t } = useTranslation();
  const { plugins } = usePluginStore();
  const [defaultPage, setDefaultPage] = useState<string>(_defaultPageCache?.defaultPage ?? 'dashboard');
  const [defaultPluginId, setDefaultPluginId] = useState<string>(_defaultPageCache?.defaultPluginId ?? '');
  const [defaultLogFile, setDefaultLogFile] = useState<string>(_defaultPageCache?.defaultLogFile ?? '');
  const [defaultFail2banTab, setDefaultFail2banTab] = useState<string>(_defaultPageCache?.defaultFail2banTab ?? 'jails');
  const [rememberLastFile, setRememberLastFile] = useState<boolean>(_defaultPageCache?.rememberLastFile ?? true);
  const fail2banActive = plugins.some(p => p.id === 'fail2ban' && p.enabled);
  // /fail2ban is served by BanviewR once the old plugin is off: the page stays a valid default
  const banviewrActive = plugins.some(p => p.id === 'banviewr' && p.enabled);
  const [availableLogFiles, setAvailableLogFiles] = useState<Array<{ path: string; type: string }>>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const autoSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Values as stored on the server: nothing is saved until the form differs from them
  // (opening the screen used to send a save with the values it had just read).
  const savedSnapshotRef = useRef<string | null>(null);
  const snapshot = JSON.stringify([defaultPage, defaultPluginId, defaultLogFile, defaultFail2banTab, rememberLastFile]);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const response = await api.get<{
          defaultPage?: string;
          defaultPluginId?: string;
          defaultLogFile?: string;
          defaultFail2banTab?: string;
          rememberLastFile?: boolean;
        }>('/api/system/general');
        if (response.success && response.result) {
          const dp = response.result.defaultPage || 'dashboard';
          const dpi = response.result.defaultPluginId || '';
          const dlf = response.result.defaultLogFile || '';
          const dft = response.result.defaultFail2banTab || 'jails';
          const rlf = response.result.rememberLastFile !== undefined ? response.result.rememberLastFile : true;
          _defaultPageCache = { defaultPage: dp, defaultPluginId: dpi, defaultLogFile: dlf, defaultFail2banTab: dft, rememberLastFile: rlf };
          setDefaultPage(dp);
          setDefaultPluginId(dpi);
          setDefaultLogFile(dlf);
          setDefaultFail2banTab(dft);
          setRememberLastFile(rlf);
          savedSnapshotRef.current = JSON.stringify([dp, dpi, dlf, dft, rlf]);
        }
      } catch (error) {
        console.error('Failed to fetch default page settings:', error);
      } finally {
        setIsLoading(false);
      }
    };
    void fetchSettings();
  }, []);

  // Load available log files when plugin changes
  useEffect(() => {
    const loadLogFiles = async () => {
      if (!defaultPluginId) {
        setAvailableLogFiles([]);
        return;
      }
      setIsLoadingFiles(true);
      try {
        const response = await api.get<{ files: Array<{ path: string; type: string }> }>(
          `/api/log-viewer/plugins/${defaultPluginId}/files-direct`
        );
        if (response.success && response.result) {
          const data = response.result as any;
          const filesArray = data.files || (Array.isArray(data) ? data : []);
          setAvailableLogFiles(filesArray.map((f: any) => ({ path: f.path, type: f.type })));
        }
      } catch (error) {
        console.error('Failed to load log files:', error);
        setAvailableLogFiles([]);
      } finally {
        setIsLoadingFiles(false);
      }
    };
    void loadLogFiles();
  }, [defaultPluginId]);

  // Auto-save with a 500 ms debounce
  const autoSave = useCallback(async () => {
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current);
    }
    autoSaveTimeoutRef.current = setTimeout(async () => {
      setSaveState('saving');
      try {
        const response = await api.put<{ message?: string }>('/api/system/general', {
          defaultPage,
          defaultPluginId: defaultPage === 'log-viewer' ? defaultPluginId : undefined,
          defaultLogFile: defaultPage === 'log-viewer' && defaultPluginId ? defaultLogFile : undefined,
          defaultFail2banTab: defaultPage === 'fail2ban' ? defaultFail2banTab : undefined,
          rememberLastFile
        });
        if (response.success) {
          savedSnapshotRef.current = JSON.stringify([defaultPage, defaultPluginId, defaultLogFile, defaultFail2banTab, rememberLastFile]);
          setSaveState('saved');
        } else {
          console.error('Auto-save failed:', response);
          setSaveState('error');
        }
      } catch (error: any) {
        console.error('Auto-save error:', error);
        setSaveState('error');
      }
    }, 500);
  }, [defaultPage, defaultPluginId, defaultLogFile, defaultFail2banTab, rememberLastFile]);

  // Auto-save on changes
  useEffect(() => {
    if (!isLoading && savedSnapshotRef.current !== null && snapshot !== savedSnapshotRef.current) {
      autoSave();
    }
    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current);
      }
    };
  }, [snapshot, autoSave, isLoading]);

  const logSourcePlugins = plugins.filter(p =>
    p.enabled && ['host-system', 'nginx', 'apache', 'npm'].includes(p.id)
  );

  const statusLabels: Record<SaveState, string> = {
    saving: t('common.saving'),
    saved: t('common.saved'),
    error: t('common.errors.saveFailed'),
    idle: t('analysis.autoSave')
  };

  return (
    <SettingsCard
      icon={FileText}
      color="bg-cyan-500/15 text-cyan-400"
      title={t('admin.general.defaultPage')}
      description={t('admin.general.defaultPageSection.defaultPageDescription')}
      actions={<SaveStatus state={saveState} labels={statusLabels} />}
    >
      <SettingRow label={t('admin.general.defaultPageSection.defaultPageTitle')} htmlFor="general-default-page">
        <select
          id="general-default-page"
          value={defaultPage}
          onChange={(e) => {
            setDefaultPage(e.target.value);
            if (e.target.value !== 'log-viewer') {
              setDefaultPluginId('');
              setDefaultLogFile('');
            }
          }}
          className={`w-48 ${FIELD_CLASS}`}
        >
          <option value="dashboard">{t('admin.general.defaultPageSection.dashboard')}</option>
          <option value="log-viewer">{t('admin.general.defaultPageSection.logViewer')}</option>
          {(fail2banActive || banviewrActive || defaultPage === 'fail2ban') && (
            <option value="fail2ban">{fail2banActive ? 'Fail2ban' : 'Fail2ban (BanviewR)'}</option>
          )}
        </select>
      </SettingRow>

      {defaultPage === 'log-viewer' && (
        <SettingRow sub label={t('admin.general.defaultPageSection.defaultPlugin')} help={t('admin.general.defaultPageSection.defaultPluginDescription')} htmlFor="general-default-plugin">
          <select
            id="general-default-plugin"
            value={defaultPluginId}
            onChange={(e) => {
              setDefaultPluginId(e.target.value);
              setDefaultLogFile('');
            }}
            className={`w-48 ${FIELD_CLASS}`}
          >
            <option value="">{t('admin.general.defaultPageSection.selectPlugin')}</option>
            {logSourcePlugins.map(plugin => (
              <option key={plugin.id} value={plugin.id}>{plugin.name}</option>
            ))}
          </select>
        </SettingRow>
      )}

      {defaultPage === 'log-viewer' && defaultPluginId && (
        <SettingRow sub label={t('admin.general.defaultPageSection.defaultLogFile')} help={t('admin.general.defaultPageSection.defaultLogFileDescription')} htmlFor="general-default-log-file">
          {isLoadingFiles ? (
            <span className="flex items-center gap-2 text-xs text-gray-400">
              <Loader2 className="animate-spin" size={14} />
              {t('admin.general.defaultPageSection.loadingFiles')}
            </span>
          ) : (
            <select
              id="general-default-log-file"
              value={defaultLogFile}
              title={defaultLogFile || undefined}
              onChange={(e) => setDefaultLogFile(e.target.value)}
              className={`w-48 ${FIELD_CLASS}`}
            >
              <option value="">{t('admin.general.defaultPageSection.selectFile')}</option>
              {availableLogFiles.map(file => (
                <option key={file.path} value={file.path}>
                  {file.path} ({file.type})
                </option>
              ))}
            </select>
          )}
        </SettingRow>
      )}

      {defaultPage === 'fail2ban' && fail2banActive && (
        <SettingRow
          sub
          label={t('admin.general.defaultPageSection.defaultFail2banTab', 'Onglet par défaut')}
          help={t('admin.general.defaultPageSection.defaultFail2banTabDescription', "Onglet affiché à l'ouverture de la page Fail2ban")}
          htmlFor="general-default-f2b-tab"
        >
          <select
            id="general-default-f2b-tab"
            value={defaultFail2banTab}
            onChange={(e) => setDefaultFail2banTab(e.target.value)}
            className={`w-48 ${FIELD_CLASS}`}
          >
            {FAIL2BAN_TABS.map(tab => (
              <option key={tab.id} value={tab.id}>{tab.label}</option>
            ))}
          </select>
        </SettingRow>
      )}

      <SettingRow label={t('admin.general.defaultPageSection.rememberLastFile')} help={t('admin.general.defaultPageSection.rememberLastFileDescription')}>
        <Switch enabled={rememberLastFile} onChange={setRememberLastFile} label={t('admin.general.defaultPageSection.rememberLastFile')} />
      </SettingRow>
    </SettingsCard>
  );
};

// ── Network (public URL) ──────────────────────────────────────────────────────

const NetworkCard: React.FC = () => {
  const { t } = useTranslation();
  const [publicUrl, setPublicUrl] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [initialPublicUrl, setInitialPublicUrl] = useState('');

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const response = await api.get<{ publicUrl: string }>('/api/system/general');
        if (response.success && response.result) {
          const url = response.result.publicUrl || '';
          setPublicUrl(url);
          setInitialPublicUrl(url);
        }
      } catch (error) {
        console.error('Failed to fetch general settings:', error);
      } finally {
        setIsLoading(false);
      }
    };
    void fetchSettings();
  }, []);

  const hasUnsavedChanges = publicUrl !== initialPublicUrl;

  const handleSave = async () => {
    const trimmed = publicUrl.trim();
    if (trimmed && !/^https?:\/\/.+/.test(trimmed)) {
      setMessage({ type: 'error', text: t('admin.general.network.invalidUrl', 'URL invalide : elle doit commencer par http:// ou https://') });
      return;
    }
    setIsSaving(true);
    setMessage(null);
    try {
      const response = await api.put<{ publicUrl: string; message?: string }>('/api/system/general', {
        publicUrl: trimmed
      });
      if (response.success) {
        setMessage({ type: 'success', text: response.result?.message || t('common.savedSuccessfully') });
        setTimeout(() => setMessage(null), 3000);
        // Update initial values after save
        setInitialPublicUrl(publicUrl.trim() || '');
      }
    } catch (error: any) {
      setMessage({
        type: 'error',
        text: error?.response?.data?.error?.message || t('common.errors.saveFailed')
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingsCard icon={Network} color="bg-blue-500/15 text-blue-400" title={t('admin.general.networkConfig')} description={t('admin.general.network.leaveEmptyForLocal')}>
      {isLoading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-gray-400">
          <Loader2 className="animate-spin" size={16} />
          <span>{t('admin.loading')}</span>
        </div>
      ) : (
        <SettingBlock label={t('admin.general.network.publicUrlLabel')} help={t('admin.general.network.formatExpected')}>
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={publicUrl}
              aria-label={t('admin.general.network.publicUrlLabel')}
              onChange={(e) => setPublicUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void handleSave(); }}
              placeholder={t('admin.general.network.publicUrlPlaceholder')}
              className={`flex-1 min-w-0 placeholder-gray-600 ${FIELD_CLASS}`}
            />
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm transition-colors whitespace-nowrap"
            >
              {isSaving ? <Loader2 className="animate-spin" size={14} /> : <Save size={14} />}
              {isSaving ? t('admin.general.network.saving') : t('admin.general.network.save')}
            </button>
          </div>
          {hasUnsavedChanges && !message && (
            <p className="flex items-start gap-1.5 text-xs text-amber-400 mt-2">
              <AlertCircle size={13} className="shrink-0 mt-0.5" />
              <span><span className="font-medium">{t('admin.general.network.unsavedChanges')}.</span> {t('admin.general.network.unsavedChangesHint')}</span>
            </p>
          )}
          {message && (
            <p className={`flex items-center gap-1.5 text-xs mt-2 ${message.type === 'success' ? 'text-emerald-400' : 'text-red-400'}`} aria-live="polite">
              {message.type === 'success' ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
              {message.text}
            </p>
          )}
        </SettingBlock>
      )}
    </SettingsCard>
  );
};

// ── Screen ────────────────────────────────────────────────────────────────────

export const GeneralSection: React.FC = () => {
  const { t } = useTranslation();
  return (
    <Section title={t('admin.tabs.general')} icon={Settings} iconColor="blue">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <DefaultPageCard />
          <NetworkCard />
        </div>
        <div className="min-w-0">
          <UpdateCheckCard />
        </div>
      </div>
    </Section>
  );
};
