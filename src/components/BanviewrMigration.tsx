/**
 * Migration from the built-in Fail2ban plugin to the BanviewR plugin.
 *
 * Rendered once for the whole app. Admins who still run the Fail2ban plugin get it once per
 * session ("Later" keeps it away for a week); the Fail2ban card, the Fail2ban page notice and the
 * BanviewR settings can open it at any time. Migrating = BanviewR answers with the saved settings,
 * then the BanviewR plugin is enabled and the Fail2ban plugin disabled (not removed).
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowRightLeft, CheckCircle2, Circle, ExternalLink, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { usePluginStore } from '../stores/pluginStore';
import { useUserAuthStore } from '../stores';
import { useNotificationStore } from '../stores/notificationStore';
import {
  banviewrGuideUrl,
  banviewrHintKey,
  isMigrationSnoozed,
  runBanviewrMigration,
  useBanviewrMigrationStore,
  type MigrateResult,
} from '../stores/banviewrStore';

const ASKED_KEY = 'banviewr-migration-asked';

const Step: React.FC<{ done: boolean; children: React.ReactNode }> = ({ done, children }) => (
  <li className="flex items-start gap-2">
    {done ? <CheckCircle2 size={16} className="text-emerald-400 mt-0.5 flex-shrink-0" /> : <Circle size={16} className="text-theme-tertiary mt-0.5 flex-shrink-0" />}
    <span className={done ? 'text-theme-secondary' : 'text-theme-primary'}>{children}</span>
  </li>
);

export const BanviewrMigration: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const isAdmin = useUserAuthStore((s) => s.user?.role === 'admin');
  const plugins = usePluginStore((s) => s.plugins);
  const addAction = useNotificationStore((s) => s.addAction);
  const { open, automatic, show, close, snooze } = useBanviewrMigrationStore();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<MigrateResult | null>(null);

  const fail2ban = plugins.find((p) => p.id === 'fail2ban');
  const banviewr = plugins.find((p) => p.id === 'banviewr');
  const needsMigration = fail2ban?.enabled === true && banviewr?.enabled !== true;

  // Ask on its own once per session, never during a snooze
  useEffect(() => {
    if (!isAdmin || !needsMigration || isMigrationSnoozed() || sessionStorage.getItem(ASKED_KEY)) return;
    sessionStorage.setItem(ASKED_KEY, '1');
    show(true);
  }, [isAdmin, needsMigration, show]);

  useEffect(() => { if (!open) setFailure(null); }, [open]);

  if (!open || !isAdmin) return null;

  const configured = banviewr?.configured === true;

  const migrate = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const result = await runBanviewrMigration();
      if (result.ok) {
        addAction(t('banviewr.migration.done'), true);
        close();
      } else {
        setFailure(result);
      }
    } finally {
      setBusy(false);
    }
  };

  const configure = () => {
    close();
    navigate('/settings/plugins/banviewr');
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <button type="button" className="absolute inset-0 w-full h-full bg-black/70 cursor-default" onClick={automatic ? snooze : close} aria-label={t('banviewr.close')} />
      <dialog
        open
        aria-label={t('banviewr.migration.title')}
        className="relative m-0 w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-theme bg-theme-card text-theme-primary shadow-2xl p-0"
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-theme bg-red-500/10">
          <ShieldCheck size={22} className="text-red-400 flex-shrink-0" />
          <div>
            <div className="font-semibold">{t('banviewr.migration.title')}</div>
            <div className="text-xs text-theme-secondary mt-0.5">{t('banviewr.migration.subtitle')}</div>
          </div>
        </div>

        <div className="px-5 py-4 space-y-4 text-sm">
          <p className="text-theme-secondary">{t('banviewr.migration.why')}</p>

          <div>
            <div className="font-medium mb-1.5">{t('banviewr.migration.changesTitle')}</div>
            <ul className="list-disc pl-5 space-y-1 text-theme-secondary">
              <li>{t('banviewr.migration.changeRead')}</li>
              <li>{t('banviewr.migration.changeActions')}</li>
              <li>{t('banviewr.migration.changeConfig')}</li>
              <li>{t('banviewr.migration.changeOldPlugin')}</li>
              <li>{t('banviewr.migration.changeUnchanged')}</li>
            </ul>
          </div>

          <div>
            <div className="font-medium mb-1.5">{t('banviewr.migration.stepsTitle')}</div>
            <ol className="space-y-1.5">
              <Step done={configured}>{t('banviewr.migration.step1')}</Step>
              <Step done={configured}>{t('banviewr.migration.step2')}</Step>
              <Step done={configured}>{t('banviewr.migration.step3')}</Step>
              <Step done={false}>{t('banviewr.migration.step4')}</Step>
            </ol>
            {!configured && <p className="text-xs text-amber-300 mt-2">{t('banviewr.migration.notConfigured')}</p>}
          </div>

          {failure && (
            <div className="p-3 rounded-lg border border-red-500/40 bg-red-500/10 text-red-300">
              <div className="flex items-center gap-2 font-medium"><XCircle size={16} />{t('banviewr.migration.failed')}</div>
              <div className="mt-1">{t(`banviewr.settings.hint.${banviewrHintKey(failure.code)}`)}</div>
              {failure.error && <div className="mt-1 font-mono text-xs break-all opacity-80">{failure.code ? `${failure.code}: ` : ''}{failure.error}</div>}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-t border-theme">
          <a href={banviewrGuideUrl(i18n.language)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-blue-400 hover:underline mr-auto">
            {t('banviewr.notice.guide')} <ExternalLink size={13} />
          </a>
          <button
            type="button"
            onClick={automatic ? snooze : close}
            className="px-3 py-1.5 rounded-lg border border-theme text-sm text-theme-secondary hover:bg-theme-tertiary"
          >
            {automatic ? t('banviewr.migration.later') : t('banviewr.close')}
          </button>
          {configured ? (
            <button
              type="button"
              onClick={() => { migrate().catch(() => undefined); }}
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-medium disabled:opacity-60"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <ArrowRightLeft size={14} />}
              {t('banviewr.migration.migrate')}
            </button>
          ) : (
            <button
              type="button"
              onClick={configure}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"
            >
              {t('banviewr.notice.configure')}
            </button>
          )}
        </div>
      </dialog>
    </div>
  );
};
