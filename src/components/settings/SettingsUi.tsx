/**
 * Building blocks shared by the Administration screens (model: /settings/analysis).
 * One card per topic; each setting is a row with label + help on the left and the control
 * in a fixed right column, so every control lines up.
 *
 * Plain <div>s on purpose: the themes style every <header> element (app header background
 * and border, see styles/themes.css), which would break the card corners.
 */

import React from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, ChevronDown, Loader2 } from 'lucide-react';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/** Common class of text inputs, selects and textareas in these screens. */
export const FIELD_CLASS = 'px-3 py-1.5 rounded-lg border border-gray-700 lv-inset text-sm text-white focus:outline-none focus:border-cyan-500/60 disabled:cursor-not-allowed';

export const Switch: React.FC<{ enabled: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }> = ({ enabled, onChange, disabled, label }) => (
    <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!enabled)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/60 disabled:opacity-40 disabled:cursor-not-allowed ${enabled ? 'bg-emerald-500' : 'bg-gray-600'}`}
    >
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-5' : ''}`} />
    </button>
);

const clampInt = (value: string, min: number, max: number, fallback: number) => {
    const n = Number.parseInt(value, 10);
    return Number.isNaN(n) ? fallback : Math.max(min, Math.min(max, n));
};

/**
 * Number input with its unit attached on the right ("30 | files").
 * Typing is free: a value is passed on as soon as it is in range, and the field is
 * clamped when it loses focus (so "10" can be typed with min 3 without jumping to 3 on "1").
 */
export const NumberField: React.FC<{ value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void; disabled?: boolean; label: string }> = ({ value, min, max, step, unit, onChange, disabled, label }) => {
    const [draft, setDraft] = React.useState(String(value));
    const focused = React.useRef(false);
    React.useEffect(() => { if (!focused.current) setDraft(String(value)); }, [value]);
    const commit = () => {
        focused.current = false;
        const v = clampInt(draft, min, max, value);
        setDraft(String(v));
        if (v !== value) onChange(v);
    };
    return (
        <div className={`flex items-stretch w-48 rounded-lg border border-gray-700 overflow-hidden focus-within:border-cyan-500/60 focus-within:ring-1 focus-within:ring-cyan-500/30 ${disabled ? 'opacity-40' : ''}`}>
            <input
                type="number"
                min={min}
                max={max}
                step={step}
                value={draft}
                disabled={disabled}
                aria-label={label}
                onFocus={() => { focused.current = true; }}
                onChange={(e) => {
                    setDraft(e.target.value);
                    const n = Number.parseInt(e.target.value, 10);
                    if (!Number.isNaN(n) && n >= min && n <= max && n !== value) onChange(n);
                }}
                onBlur={commit}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                className="w-full min-w-0 border-0 rounded-none lv-inset px-3 py-1.5 text-sm text-right text-white tabular-nums focus:outline-none disabled:cursor-not-allowed"
            />
            <span className="flex items-center justify-center shrink-0 w-16 border-l border-gray-700 lv-muted text-xs text-gray-400">{unit}</span>
        </div>
    );
};

/** One setting: label and help on the left, control in the fixed right column. `sub` = depends on the row above. */
export const SettingRow: React.FC<{ label: string; help?: React.ReactNode; children: React.ReactNode; sub?: boolean; disabled?: boolean; htmlFor?: string }> = ({ label, help, children, sub, disabled, htmlFor }) => (
    <div className={`grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_12rem] items-center gap-x-6 gap-y-2 py-3.5 ${sub ? 'sm:pl-5' : ''} ${disabled ? 'opacity-50' : ''}`}>
        <div className={`min-w-0 ${sub ? 'border-l-2 lv-border pl-3' : ''}`}>
            <label htmlFor={htmlFor} className="block text-sm font-medium text-gray-100">{label}</label>
            {help && <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{help}</p>}
        </div>
        <div className="flex sm:justify-end">{children}</div>
    </div>
);

/** Full-width block inside a card (lists, chips, textarea): title + help above the content. */
export const SettingBlock: React.FC<{ label: string; help?: React.ReactNode; children: React.ReactNode; disabled?: boolean; icon?: React.ElementType }> = ({ label, help, children, disabled, icon: Icon }) => (
    <div className={`py-3.5 ${disabled ? 'opacity-50' : ''}`}>
        <p className="flex items-center gap-1.5 text-sm font-medium text-gray-100">{Icon && <Icon size={14} className="text-emerald-400" />}{label}</p>
        {help && <p className="text-xs text-gray-500 mt-0.5 mb-3 leading-relaxed">{help}</p>}
        {children}
    </div>
);

/** Topic card: colored icon, title, one help line, then rows separated by thin lines. */
export const SettingsCard: React.FC<{ icon: React.ElementType; color: string; title: string; description?: React.ReactNode; children: React.ReactNode; className?: string; actions?: React.ReactNode }> = ({ icon: Icon, color, title, description, children, className, actions }) => (
    <div className={`rounded-xl border lv-border lv-card ${className ?? ''}`}>
        <div className="flex items-start gap-3 px-5 pt-4 pb-3 border-b lv-border lv-card-head rounded-t-xl">
            <span className={`p-2 rounded-lg ${color}`}><Icon size={18} /></span>
            <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-white">{title}</h3>
                {description && <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{description}</p>}
            </div>
            {actions && <div className="shrink-0 flex items-center gap-2">{actions}</div>}
        </div>
        <div className="px-5 divide-y lv-divide">{children}</div>
    </div>
);

/** Auto-save state, shown at the right of the master switch bar. */
export const SaveStatus: React.FC<{ state: SaveState; labels: Record<SaveState, string> }> = ({ state, labels }) => {
    const look = {
        saving: { icon: <Loader2 size={14} className="animate-spin" />, cls: 'text-cyan-400' },
        saved: { icon: <CheckCircle2 size={14} />, cls: 'text-emerald-400' },
        error: { icon: <AlertCircle size={14} />, cls: 'text-red-400' },
        idle: { icon: <CheckCircle2 size={14} />, cls: 'text-gray-500' }
    }[state];
    return <span className={`flex items-center gap-1.5 text-xs ${look.cls}`} aria-live="polite">{look.icon}{labels[state]}</span>;
};

/** Top bar of a screen: master switch (optional), title, help, and a status or actions on the right. */
export const MasterBar: React.FC<{ title: string; help?: React.ReactNode; switchProps?: { enabled: boolean; onChange: (v: boolean) => void; disabled?: boolean }; right?: React.ReactNode }> = ({ title, help, switchProps, right }) => (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border lv-border lv-card px-5 py-4">
        <div className="flex items-center gap-4 min-w-0">
            {switchProps && <Switch {...switchProps} label={title} />}
            <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{title}</p>
                {help && <p className="text-xs text-gray-500 mt-0.5">{help}</p>}
            </div>
        </div>
        {right}
    </div>
);

/** Read-only value shown in the right column of a SettingRow. */
export const RowValue: React.FC<{ children: React.ReactNode; mono?: boolean }> = ({ children, mono }) => (
    <span className={`text-sm text-gray-200 ${mono ? 'font-mono' : ''}`}>{children}</span>
);

export interface SubTabItem<T extends string> {
    id: T;
    label: string;
    icon?: React.ElementType;
    /** Classes of the active pill for this tab (background, border, text); falls back to the bar's activeClass. */
    activeClass?: string;
    /** Optional badge after the label, hidden when null, undefined or 0. */
    count?: number | null;
    /** Classes of the count badge (default: amber pill). */
    countClass?: string;
}

/** Pill sub-tab bar shown at the top of a screen (role=tablist, one role=tab button per entry). */
export const SubTabBar = <T extends string>({ tabs, active, onChange, activeClass = 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300', ariaLabel }: {
    tabs: SubTabItem<T>[];
    active: T;
    onChange: (id: NoInfer<T>) => void;
    activeClass?: string;
    ariaLabel?: string;
}) => (
    <div className="flex flex-wrap gap-1 p-1 lv-inset border lv-border rounded-lg w-fit" role="tablist" aria-label={ariaLabel}>
        {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = active === tab.id;
            return (
                <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => onChange(tab.id)}
                    className={`flex items-center gap-2 px-4 py-1.5 rounded-md text-sm font-medium transition-colors border ${
                        isActive ? (tab.activeClass ?? activeClass) : 'border-transparent text-gray-400 hover:text-gray-200 hover:bg-white/5'
                    }`}
                >
                    {Icon && <Icon size={14} />}
                    {tab.label}
                    {tab.count != null && tab.count > 0 && (
                        <span className={`min-w-[18px] px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${tab.countClass ?? 'bg-amber-500 text-black'}`}>
                            {tab.count}
                        </span>
                    )}
                </button>
            );
        })}
    </div>
);

/** Same look as SettingsCard, but the whole header folds the body (dashboard widgets, advanced options). */
export const CollapsibleCard: React.FC<{
    icon: React.ElementType;
    color: string;
    title: string;
    description?: React.ReactNode;
    /** Small pill shown before the chevron (non-interactive). */
    badge?: React.ReactNode;
    expanded: boolean;
    onToggle: () => void;
    children: React.ReactNode;
    className?: string;
}> = ({ icon: Icon, color, title, description, badge, expanded, onToggle, children, className }) => (
    <div className={`rounded-xl border lv-border lv-card ${className ?? ''}`}>
        <button
            type="button"
            aria-expanded={expanded}
            onClick={onToggle}
            className={`w-full flex items-center gap-3 px-5 pt-4 pb-3 text-left lv-card-head hover:brightness-110 transition-colors ${expanded ? 'border-b lv-border rounded-t-xl' : 'rounded-xl'}`}
        >
            <span className={`p-2 rounded-lg ${color}`}><Icon size={18} /></span>
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-white">{title}</span>
                {description && <span className="block text-xs text-gray-500 mt-0.5 leading-relaxed">{description}</span>}
            </span>
            {badge && <span className="shrink-0">{badge}</span>}
            <ChevronDown size={16} className={`shrink-0 text-gray-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
        {expanded && <div className="px-5 divide-y lv-divide">{children}</div>}
    </div>
);

/**
 * Large window over the page (plugin options...): closes on Escape or a click on the backdrop;
 * the content brings its own title bar and close button. Scrolls inside, the page stays put.
 */
export const SettingsModal: React.FC<{ label: string; onClose: () => void; children: React.ReactNode; narrow?: boolean }> = ({ label, onClose, children, narrow }) => {
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); };
        globalThis.addEventListener('keydown', onKey);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { globalThis.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
    }, [onClose]);
    return createPortal(
        <div
            className="fixed inset-0 z-[10000] flex items-start justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto"
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div role="dialog" aria-modal="true" aria-label={label} className={`relative w-full ${narrow ? 'max-w-2xl' : 'max-w-[96rem]'} my-auto rounded-xl border lv-border lv-card shadow-2xl p-4 sm:p-5`}>
                {children}
            </div>
        </div>,
        document.body
    );
};
