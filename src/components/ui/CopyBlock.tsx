/** Command or value to copy, with its button. */

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy } from 'lucide-react';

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

export const CopyBlock: React.FC<{ text: string }> = ({ text }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    copyText(text).then(() => {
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
