/**
 * Step-by-step BanviewR setup, shown in Settings > BanviewR and on the BanviewR page until it is set up.
 */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { banviewrGuideUrl } from '../stores/banviewrStore';

const INSTALL_COMMAND = 'git clone https://github.com/Erreur32/BanviewR.git && cd BanviewR\ndocker compose up -d';
const BANVIEWR_REPO = 'https://github.com/Erreur32/BanviewR#installation';

const CopyBlock: React.FC<{ text: string }> = ({ text }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => undefined);
  };
  return (
    <div className="relative mt-1.5">
      <pre className="text-xs font-mono bg-theme-primary border border-theme rounded-lg px-3 py-2 pr-10 overflow-x-auto whitespace-pre">{text}</pre>
      <button type="button" onClick={copy} title={t('banviewr.guide.copy')} className="absolute top-1.5 right-1.5 p-1 rounded hover:bg-theme-tertiary text-theme-secondary">
        {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
      </button>
    </div>
  );
};

export const BanviewrSetupGuide: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { t, i18n } = useTranslation();
  const steps: Array<{ key: string; extra?: React.ReactNode }> = [
    {
      key: 'step1',
      extra: (
        <>
          <CopyBlock text={INSTALL_COMMAND} />
          <a href={BANVIEWR_REPO} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline mt-1">
            {t('banviewr.guide.installDocs')} <ExternalLink size={11} />
          </a>
        </>
      ),
    },
    { key: 'step2' },
    { key: 'step3' },
    {
      key: 'step4',
      extra: (
        <ul className="text-xs text-theme-tertiary mt-1 space-y-0.5 list-disc list-inside">
          <li>{t('banviewr.guide.addrSame')} <code className="font-mono text-theme-secondary">http://127.0.0.1:3025</code></li>
          <li>{t('banviewr.guide.addrOther')}</li>
        </ul>
      ),
    },
  ];
  return (
    <div className="text-left">
      {!compact && <p className="text-sm text-theme-secondary mb-3">{t('banviewr.guide.intro')}</p>}
      <ol className="space-y-3">
        {steps.map((s, i) => (
          <li key={s.key} className="flex gap-3">
            <span className="flex-shrink-0 w-6 h-6 rounded-full bg-red-500/15 text-red-300 text-xs font-semibold flex items-center justify-center">{i + 1}</span>
            <div className="flex-1 min-w-0 text-sm">
              <div className="text-theme-primary">{t(`banviewr.guide.${s.key}`)}</div>
              {s.extra}
            </div>
          </li>
        ))}
      </ol>
      <a href={banviewrGuideUrl(i18n.language)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-blue-400 hover:underline mt-4">
        {t('banviewr.guide.full')} <ExternalLink size={13} />
      </a>
    </div>
  );
};
