/**
 * Foldable variants of the Administration building blocks (see ../settings/SettingsUi.tsx),
 * used by the plugin configuration panel: a topic card whose header folds it, and a
 * foldable sub-frame inside a card.
 *
 * Plain <div>s on purpose: the themes style every <header> element.
 */

import React from 'react';
import { ChevronDown } from 'lucide-react';

const onActivate = (fn: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fn();
    }
};

/** Topic card whose whole header toggles it. `actions` (buttons) never toggle the card. */
export const FoldableCard: React.FC<{
    icon: React.ElementType;
    color: string;
    title: string;
    description?: React.ReactNode;
    open: boolean;
    onToggle: () => void;
    actions?: React.ReactNode;
    children: React.ReactNode;
}> = ({ icon: Icon, color, title, description, open, onToggle, actions, children }) => (
    <div className="rounded-xl border lv-border lv-card">
        <div
            role="button"
            tabIndex={0}
            aria-expanded={open}
            onClick={onToggle}
            onKeyDown={onActivate(onToggle)}
            className={`flex items-start gap-3 px-5 pt-4 pb-3 cursor-pointer select-none lv-card-head hover:brightness-110 transition-colors ${open ? 'border-b lv-border rounded-t-xl' : 'rounded-xl'}`}
        >
            <span className={`p-2 rounded-lg ${color}`}><Icon size={18} /></span>
            <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-white">{title}</h3>
                {description && <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{description}</p>}
            </div>
            {actions && (
                // Buttons in the header act on their own, without folding the card
                <div className="shrink-0 flex items-center gap-2" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                    {actions}
                </div>
            )}
            <ChevronDown size={18} className={`shrink-0 mt-1.5 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>
        {open && <div className="px-5 divide-y lv-divide">{children}</div>}
    </div>
);

/** Foldable sub-frame inside a card (a list of files, a category). */
export const SubFold: React.FC<{
    label: string;
    open: boolean;
    onToggle: () => void;
    icon?: React.ElementType;
    iconClass?: string;
    children: React.ReactNode;
}> = ({ label, open, onToggle, icon: Icon, iconClass, children }) => (
    <div className="py-3.5">
        <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className="w-full flex items-center justify-between gap-2 text-left text-sm font-medium text-gray-100 hover:text-white"
        >
            <span className="flex items-center gap-1.5 min-w-0">
                {Icon && <Icon size={14} className={iconClass ?? 'text-emerald-400'} />}
                <span className="truncate">{label}</span>
            </span>
            <ChevronDown size={16} className={`shrink-0 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && <div className="mt-3">{children}</div>}
    </div>
);

/** Small secondary button used in card headers and lists. */
export const SMALL_BUTTON = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-gray-700 lv-muted text-xs text-gray-300 hover:text-white hover:border-gray-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
