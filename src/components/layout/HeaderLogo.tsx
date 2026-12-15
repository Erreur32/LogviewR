/**
 * LogviewR logo badge shown on the left of every page header (blinks when an update is available).
 * Clickable when onClick is given (back to the dashboard, or back from the settings).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import logviewrLogo from '../../icons/logviewr.svg';
import { getVersionString } from '../../constants/version';
import { useUpdateStore } from '../../stores/updateStore';

const BADGE = 'flex items-center gap-2 bg-theme-secondary px-2.5 py-1.5 rounded-lg border border-theme';

export const HeaderLogo: React.FC<{ onClick?: () => void; title?: string }> = ({ onClick, title }) => {
    const { t } = useTranslation();
    const { updateInfo } = useUpdateStore();
    const blink = updateInfo?.updateAvailable && updateInfo.enabled ? ' logo-update-blink' : '';
    const content = (
        <>
            <img src={logviewrLogo} alt="LogviewR" className={`w-8 h-8 flex-shrink-0${blink}`} />
            <div className="flex flex-col leading-tight relative">
                <span className="font-semibold text-sm text-theme-primary">LogviewR</span>
                <span className="text-[10px] text-gray-400 font-normal">{getVersionString()}</span>
            </div>
        </>
    );
    if (!onClick) return <div className={BADGE}>{content}</div>;
    return (
        <button
            type="button"
            onClick={onClick}
            title={title ?? t('header.backToDashboard')}
            className={`${BADGE} hover:bg-theme-primary transition-colors`}
        >
            {content}
        </button>
    );
};
