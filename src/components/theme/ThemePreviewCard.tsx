/**
 * Theme gallery card: a small live preview of the theme (background effects + a mock window
 * drawn with the theme colors), then its name, description and main color swatches.
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import type { Theme } from '../../utils/themeManager';
import { DEFAULT_COLORS, type ThemeColors } from './themeData';

interface PreviewLayer { className?: string; style: React.CSSProperties }

const ELEGANT_LAYERS: PreviewLayer[] = [
    {
        className: 'elegant-gradient',
        style: {
            background: 'linear-gradient(135deg, rgba(147, 197, 253, 0.4) 0%, rgba(196, 181, 253, 0.35) 25%, rgba(251, 207, 232, 0.3) 50%, rgba(196, 181, 253, 0.35) 75%, rgba(147, 197, 253, 0.4) 100%)',
            backgroundSize: '400% 400%',
            animation: 'elegantGradientShift 12s ease infinite',
        },
    },
    { style: { opacity: 0.7, background: 'rgba(35, 30, 55, 0.6)', backdropFilter: 'blur(12px)' } },
    {
        className: 'elegant-preview-glow',
        style: { boxShadow: 'inset 0 0 30px rgba(196, 181, 253, 0.3), 0 0 20px rgba(251, 207, 232, 0.25)', animation: 'elegantPreviewGlow 3s ease-in-out infinite' },
    },
];

const ELEGANT_BASE = 'linear-gradient(135deg, rgba(147, 197, 253, 0.3) 0%, rgba(196, 181, 253, 0.28) 25%, rgba(251, 207, 232, 0.26) 50%, rgba(196, 181, 253, 0.28) 75%, rgba(147, 197, 253, 0.3) 100%)';

/** Background of each theme preview (same effects as the previous gallery). */
const PREVIEW: Record<Theme, { base: string; layers: PreviewLayer[] }> = {
    elegant: { base: ELEGANT_BASE, layers: ELEGANT_LAYERS },
    'full-animation': { base: ELEGANT_BASE, layers: ELEGANT_LAYERS },
    dark: {
        base: '#0f0f0f',
        layers: [{ style: { opacity: 0.4, background: 'linear-gradient(135deg, rgba(26, 26, 26, 0.8) 0%, rgba(37, 37, 37, 0.6) 100%)' } }],
    },
    glass: {
        base: '#0a0a0a',
        layers: [
            { style: { background: 'rgba(20, 20, 25, 0.75)', backdropFilter: 'blur(16px)' } },
            { style: { boxShadow: 'inset 0 4px 16px rgba(0, 0, 0, 0.5)' } },
        ],
    },
    nightly: {
        base: '#0f0f0f',
        layers: [
            { style: { opacity: 0.5, background: 'linear-gradient(135deg, rgba(26, 26, 26, 0.9) 0%, rgba(37, 37, 37, 0.7) 100%)' } },
            { style: { boxShadow: 'inset 0 0 30px rgba(0, 0, 0, 0.5)' } },
        ],
    },
    modern: {
        base: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 25%, #0f3460 50%, #533483 75%, #1a1a2e 100%)',
        layers: [
            { style: { background: 'linear-gradient(135deg, rgba(91, 155, 213, 0.35) 0%, rgba(139, 124, 246, 0.32) 25%, rgba(236, 72, 153, 0.3) 50%, rgba(139, 124, 246, 0.32) 75%, rgba(91, 155, 213, 0.35) 100%)' } },
            { style: { boxShadow: 'inset 0 0 20px rgba(139, 124, 246, 0.2)' } },
        ],
    },
    neon: {
        base: '#0f0f0f',
        layers: [
            { style: { background: 'linear-gradient(135deg, #8b5cf626, #a78bfa1a, #3b82f626 80%, #8b5cf61a)' } },
            { style: { boxShadow: 'inset 0 0 20px rgba(192, 132, 252, 0.15), inset 0 0 20px rgba(139, 92, 246, 0.3)' } },
        ],
    },
};

/** Main color swatches of a theme (primary, text, success, button). */
export const ThemeSwatches: React.FC<{ colors: ThemeColors; size?: string }> = ({ colors, size = 'w-3.5 h-3.5' }) => {
    const { t } = useTranslation();
    const swatches: [string, string][] = [
        [colors.accentPrimary, t('theme.colorPrimary')],
        [colors.textPrimary, t('theme.colorText')],
        [colors.accentSuccess, t('theme.badgeSuccess')],
        [colors.buttonBg, t('theme.colorButton')],
    ];
    return (
        <span className="flex items-center gap-1.5">
            {swatches.map(([color, label]) => (
                <span key={label} className={`${size} rounded-full border border-white/30 shadow-sm`} style={{ backgroundColor: color }} title={label} />
            ))}
        </span>
    );
};

/** Preview area: theme background effects + a mock window drawn with the theme colors. */
export const ThemePreview: React.FC<{ themeId: Theme; className?: string }> = ({ themeId, className = 'h-24' }) => {
    const colors = DEFAULT_COLORS[themeId];
    const { base, layers } = PREVIEW[themeId];
    const cardBorder = colors.borderColor === 'transparent' ? 'rgba(255, 255, 255, 0.06)' : colors.borderColor;
    return (
        <div className={`relative overflow-hidden ${className}`} style={{ background: base }} aria-hidden>
            {layers.map((layer, i) => (
                <div key={i} className={`absolute inset-0 ${layer.className ?? ''}`} style={layer.style} />
            ))}
            {/* Mock window: header bar, two cards with text lines and an accent button */}
            <div className="absolute inset-2 flex flex-col gap-1.5">
                <div className="h-3 rounded-sm flex items-center gap-1 px-1.5" style={{ background: colors.bgHeader }}>
                    <span className="h-1 w-6 rounded-full" style={{ background: colors.accentPrimary }} />
                    <span className="h-1 w-4 rounded-full opacity-60" style={{ background: colors.textSecondary }} />
                </div>
                <div className="flex-1 grid grid-cols-2 gap-1.5">
                    {[colors.accentPrimary, colors.accentSuccess].map((accent) => (
                        <div key={accent} className="rounded-sm p-1.5 flex flex-col gap-1" style={{ background: colors.bgCard, border: `1px solid ${cardBorder}` }}>
                            <span className="h-1 w-3/4 rounded-full" style={{ background: colors.textPrimary }} />
                            <span className="h-1 w-1/2 rounded-full opacity-70" style={{ background: colors.textSecondary }} />
                            <span className="mt-auto h-1.5 w-6 rounded-sm" style={{ background: accent }} />
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

export const ThemePreviewCard: React.FC<{ themeId: Theme; active: boolean; onSelect: () => void }> = ({ themeId, active, onSelect }) => {
    const { t } = useTranslation();
    return (
        <button
            type="button"
            onClick={onSelect}
            aria-pressed={active}
            className={`group relative text-left rounded-xl border overflow-hidden lv-card transition-all ${active
                ? 'border-yellow-500 ring-1 ring-yellow-500/40 shadow-lg shadow-yellow-500/10'
                : 'lv-border hover:border-yellow-500/40'}`}
        >
            <ThemePreview themeId={themeId} />
            {active && (
                <span className="absolute top-2 right-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-yellow-500 text-[10px] font-semibold text-gray-900 shadow">
                    <Check size={11} strokeWidth={3} />
                    {t('common.active')}
                </span>
            )}
            <div className="px-3 py-2.5 border-t lv-border">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">{t(`theme.themes.${themeId}.name`)}</span>
                    <ThemeSwatches colors={DEFAULT_COLORS[themeId]} size="w-3 h-3" />
                </div>
                <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{t(`theme.themes.${themeId}.description`)}</p>
            </div>
        </button>
    );
};
