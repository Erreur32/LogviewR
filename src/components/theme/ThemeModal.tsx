/**
 * Edition modal of the Theme settings screen (portal on document.body).
 * Closes on the X button, Escape, or a click on the backdrop (same behavior as ErrorFileDetailsModal).
 */

import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

interface ThemeModalProps {
    title: string;
    description?: React.ReactNode;
    icon: React.ElementType;
    iconColor: string;
    onClose: () => void;
    /** Sticky bottom bar (actions, save state). */
    footer?: React.ReactNode;
    /** Tailwind max width of the dialog. */
    maxWidth?: string;
    children: React.ReactNode;
}

export const ThemeModal: React.FC<ThemeModalProps> = ({ title, description, icon: Icon, iconColor, onClose, footer, maxWidth = 'max-w-5xl', children }) => {
    const { t } = useTranslation();

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        globalThis.addEventListener('keydown', onKey);
        return () => globalThis.removeEventListener('keydown', onKey);
    }, [onClose]);

    return createPortal(
        <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-label={title}
                className={`bg-[#121212] border border-gray-700 rounded-xl w-full ${maxWidth} max-h-[92vh] flex flex-col shadow-2xl`}
            >
                <div className="flex items-start justify-between gap-4 px-5 py-4 border-b lv-border rounded-t-xl">
                    <div className="flex items-start gap-3 min-w-0">
                        <span className={`p-2 rounded-lg shrink-0 ${iconColor}`}><Icon size={18} /></span>
                        <div className="min-w-0">
                            <h2 className="text-base font-semibold text-white">{title}</h2>
                            {description && <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{description}</p>}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="shrink-0 p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
                        title={t('common.close')}
                        aria-label={t('common.close')}
                    >
                        <X size={18} />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto p-5">{children}</div>
                {footer && (
                    <div className="flex flex-wrap items-center justify-end gap-3 px-5 py-3 border-t lv-border rounded-b-xl lv-card">
                        {footer}
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
};
