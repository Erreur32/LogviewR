/** Command or value to copy, with its button. */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, TriangleAlert } from 'lucide-react';

/** navigator.clipboard only exists over HTTPS: LogviewR is often opened by its IP, over HTTP */
async function copyText(text: string): Promise<void> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  const done = document.execCommand('copy');
  area.remove();
  if (!done) throw new Error('Copy refused');
}

type CopyState = 'idle' | 'copied' | 'failed';

const LOOKS: Record<CopyState, { Icon: typeof Copy; label: string; color: string }> = {
  idle: { Icon: Copy, label: 'banviewr.guide.copy', color: 'border-theme text-theme-secondary hover:bg-theme-tertiary' },
  copied: { Icon: Check, label: 'banviewr.guide.copied', color: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400' },
  failed: { Icon: TriangleAlert, label: 'banviewr.guide.copyFailed', color: 'border-red-500/50 bg-red-500/15 text-red-400' },
};
const MESSAGE_MS = 2500;

export const CopyBlock: React.FC<{ text: string }> = ({ text }) => {
  const { t } = useTranslation();
  const [state, setState] = useState<CopyState>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = () => {
    copyText(text).then(() => setState('copied'), () => setState('failed'));
  };
  const { Icon, label, color } = LOOKS[state];
  return (
    <div className="flex items-start gap-2 mt-1.5">
      <pre className="flex-1 min-w-0 text-xs font-mono bg-theme-primary border border-theme rounded-lg px-3 py-2 overflow-x-auto whitespace-pre">{text}</pre>
      <button type="button" onClick={copy} className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${color}`}>
        <Icon size={14} aria-hidden />
        <span aria-live="polite">{t(label)}</span>
      </button>
    </div>
  );
};
