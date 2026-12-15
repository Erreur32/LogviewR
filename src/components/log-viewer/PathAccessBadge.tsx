/**
 * Warning on a log file or folder that LogviewR cannot open; nothing when it is fine.
 * `withText`: full cause next to the icon; `short`: a short label (file rows), full cause in the tooltip.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { logAccessMessage, logAccessShortLabel, type LogAccessStatus } from '../../utils/logAccess';

export const PathAccessBadge: React.FC<{ status?: LogAccessStatus; withText?: boolean; short?: boolean }> = ({ status, withText = false, short = false }) => {
    const { t } = useTranslation();
    if (!status || status === 'ok') return null;
    const message = logAccessMessage(t, status);
    return (
        <span className="flex items-center gap-1 text-xs text-amber-400 cursor-help flex-shrink-0" title={message} role="img" aria-label={message}>
            <AlertTriangle size={12} className="flex-shrink-0" />
            {withText && <span>{message}</span>}
            {short && !withText && <span className="whitespace-nowrap">{logAccessShortLabel(t, status)}</span>}
        </span>
    );
};
