/**
 * Static data of the Theme settings screen (/settings/theme): default colors per theme,
 * animation labels, theme categories and the color groups of the custom color editor.
 */

import type { Theme } from '../../utils/themeManager';
import type { FullAnimationIdOrOff } from '../../hooks/useBackgroundAnimation';

/** Fallback labels for full-animation options when the i18n key is missing */
export const FULL_ANIMATION_LABELS: Record<FullAnimationIdOrOff, string> = {
    off: 'Non (pas d\'animation)',
    'animation.all': 'Toutes (cycle)',
    'animation.1.home-assistant-particles': 'Réseau de particules',
    'animation.10.css-dark-particles': 'Particules CSS sombres',
    'animation.72.playstation-3-bg-style': 'Style Playstation 3',
    'animation.79.canvas-ribbons': 'Rubans Canvas',
    'animation.80.particle-waves': 'Vagues de particules',
    'animation.90.aurora': 'Aurore',
    'animation.92.aurora-v2': 'Aurore v2',
    'animation.93.particules-line': 'Particules en ligne',
    'animation.94.alien-blackout': 'Alien Blackout',
    'animation.95.bit-ocean': 'Océan de points',
    'animation.96.stars': 'Étoiles',
    'animation.97.space': 'Espace',
    'animation.98.sidelined': 'Sidelined',
};

export interface ThemeColors {
    // Primary colors
    accentPrimary: string;
    accentPrimaryHover: string;
    
    // Status colors
    accentSuccess: string;
    accentWarning: string;
    accentError: string;
    accentInfo: string;
    
    // Background colors
    bgPrimary: string;
    bgSecondary: string;
    bgTertiary: string;
    bgCard: string;
    bgHeader: string;
    bgFooter: string;
    
    // Text colors
    textPrimary: string;
    textSecondary: string;
    textTertiary: string;
    
    // Border colors
    borderColor: string;
    borderColorLight: string;
    borderColorHover: string;
    
    // Button colors
    buttonBg: string;
    buttonText: string;
    buttonHoverBg: string;
    buttonHoverText: string;
    buttonActiveBg: string;
    buttonActiveText: string;
    buttonBorder: string;
}

export interface ThemeConfig {
    theme: Theme;
    customColors?: Partial<ThemeColors>;
    cardOpacity?: number;
}

export const DEFAULT_COLORS: Record<Theme, ThemeColors> = {
    dark: {
        accentPrimary: '#3b82f6',
        accentPrimaryHover: '#2563eb',
        accentSuccess: '#10b981',
        accentWarning: '#f59e0b',
        accentError: '#ef4444',
        accentInfo: '#06b6d4',
        bgPrimary: '#0f0f0f',
        bgSecondary: '#1a1a1a',
        bgTertiary: '#252525',
        bgCard: '#1a1a1a',
        bgHeader: '#111111',
        bgFooter: 'rgba(10, 10, 10, 0.9)',
        textPrimary: '#e5e5e5',
        textSecondary: '#999999',
        textTertiary: '#666666',
        borderColor: '#333333',
        borderColorLight: '#444444',
        borderColorHover: '#555555',
        buttonBg: '#1a1a1a',
        buttonText: '#e5e5e5',
        buttonHoverBg: '#252525',
        buttonHoverText: '#ffffff',
        buttonActiveBg: '#3b82f6',
        buttonActiveText: '#ffffff',
        buttonBorder: '#333333',
    },
    glass: {
        accentPrimary: '#5b9bd5',
        accentPrimaryHover: '#4a8bc2',
        accentSuccess: '#6bbf8e',
        accentWarning: '#d4a574',
        accentError: '#d87a7a',
        accentInfo: '#6bb3d4',
        bgPrimary: '#0a0a0a',
        bgSecondary: 'rgba(20, 20, 25, 0.75)',
        bgTertiary: 'rgba(30, 30, 35, 0.65)',
        bgCard: 'rgba(22, 22, 28, 0.8)',
        bgHeader: '#0f0f0f',
        bgFooter: '#0f0f0f',
        textPrimary: '#e8e8e8',
        textSecondary: '#b8b8b8',
        textTertiary: '#888888',
        borderColor: 'rgba(255, 255, 255, 0.08)',
        borderColorLight: 'rgba(255, 255, 255, 0.12)',
        borderColorHover: 'rgba(255, 255, 255, 0.18)',
        buttonBg: 'rgba(30, 30, 35, 0.7)',
        buttonText: '#e8e8e8',
        buttonHoverBg: 'rgba(40, 40, 45, 0.8)',
        buttonHoverText: '#ffffff',
        buttonActiveBg: '#5b9bd5',
        buttonActiveText: '#ffffff',
        buttonBorder: 'rgba(255, 255, 255, 0.1)',
    },
    modern: {
        accentPrimary: '#8b7cf6',
        accentPrimaryHover: '#7c6af0',
        accentSuccess: '#6bbf8e',
        accentWarning: '#d4a574',
        accentError: '#e88a8a',
        accentInfo: '#6bb3d4',
        bgPrimary: '#0a0d14',
        bgSecondary: 'rgba(30, 25, 50, 0.4)',
        bgTertiary: 'rgba(40, 35, 65, 0.35)',
        bgCard: 'rgba(35, 30, 55, 0.5)',
        bgHeader: 'rgba(15, 12, 25, 0.95)',
        bgFooter: 'rgba(15, 12, 25, 0.95)',
        textPrimary: '#f0f2f8',
        textSecondary: '#c8d0e0',
        textTertiary: '#9aa5b8',
        borderColor: 'transparent',
        borderColorLight: 'transparent',
        borderColorHover: 'transparent',
        buttonBg: 'rgba(40, 35, 60, 0.6)',
        buttonText: '#f0f2f8',
        buttonHoverBg: 'rgba(50, 45, 75, 0.7)',
        buttonHoverText: '#ffffff',
        buttonActiveBg: '#8b7cf6',
        buttonActiveText: '#ffffff',
        buttonBorder: 'transparent',
    },
    nightly: {
        accentPrimary: '#3b82f6',
        accentPrimaryHover: '#2563eb',
        accentSuccess: '#10b981',
        accentWarning: '#f59e0b',
        accentError: '#ef4444',
        accentInfo: '#06b6d4',
        bgPrimary: '#0f0f0f',
        bgSecondary: '#1a1a1a',
        bgTertiary: '#252525',
        bgCard: '#1a1a1a',
        bgHeader: '#111111',
        bgFooter: 'rgba(10, 10, 10, 0.9)',
        textPrimary: '#e5e5e5',
        textSecondary: '#999999',
        textTertiary: '#666666',
        borderColor: 'rgba(255, 255, 255, 0.03)',
        borderColorLight: 'rgba(255, 255, 255, 0.05)',
        borderColorHover: 'rgba(255, 255, 255, 0.08)',
        buttonBg: '#1a1a1a',
        buttonText: '#e5e5e5',
        buttonHoverBg: '#252525',
        buttonHoverText: '#ffffff',
        buttonActiveBg: '#3b82f6',
        buttonActiveText: '#ffffff',
        buttonBorder: '#333333',
    },
    neon: {
        accentPrimary: '#c084fc',
        accentPrimaryHover: '#a855f7',
        accentSuccess: '#34d399',
        accentWarning: '#fbbf24',
        accentError: '#f87171',
        accentInfo: '#60a5fa',
        bgPrimary: 'rgba(15, 15, 25, 0.7)',
        bgSecondary: 'rgba(30, 25, 45, 0.6)',
        bgTertiary: 'rgba(45, 35, 65, 0.5)',
        bgCard: 'rgba(40, 30, 60, 0.5)',
        bgHeader: 'rgba(20, 15, 35, 0.8)',
        bgFooter: 'rgba(15, 15, 25, 0.75)',
        textPrimary: '#f8fafc',
        textSecondary: '#e2e8f0',
        textTertiary: '#cbd5e1',
        borderColor: 'rgba(192, 132, 252, 0.25)',
        borderColorLight: 'rgba(192, 132, 252, 0.35)',
        borderColorHover: 'rgba(167, 139, 250, 0.4)',
        buttonBg: 'rgba(192, 132, 252, 0.2)',
        buttonText: '#f8fafc',
        buttonHoverBg: 'rgba(167, 139, 250, 0.25)',
        buttonHoverText: '#ffffff',
        buttonActiveBg: 'rgba(192, 132, 252, 0.5)',
        buttonActiveText: '#ffffff',
        buttonBorder: 'rgba(192, 132, 252, 0.4)',
    },
    elegant: {
        accentPrimary: '#a78bfa',
        accentPrimaryHover: '#8b5cf6',
        accentSuccess: '#10b981',
        accentWarning: '#f59e0b',
        accentError: '#ef4444',
        accentInfo: '#06b6d4',
        bgPrimary: '#1a1a2e',
        bgSecondary: 'rgba(45, 35, 65, 0.6)',
        bgTertiary: 'rgba(60, 50, 80, 0.5)',
        bgCard: 'rgba(35, 30, 55, 0.7)',
        bgHeader: 'rgba(30, 25, 50, 0.85)',
        bgFooter: 'rgba(25, 20, 45, 0.9)',
        textPrimary: '#f0f2f8',
        textSecondary: '#d8d0e8',
        textTertiary: '#b8aed8',
        borderColor: 'rgba(196, 181, 253, 0.4)',
        borderColorLight: 'rgba(196, 181, 253, 0.5)',
        borderColorHover: 'rgba(167, 139, 250, 0.6)',
        buttonBg: 'rgba(196, 181, 253, 0.25)',
        buttonText: '#f0f2f8',
        buttonHoverBg: 'rgba(167, 139, 250, 0.35)',
        buttonHoverText: '#ffffff',
        buttonActiveBg: '#a78bfa',
        buttonActiveText: '#ffffff',
        buttonBorder: 'rgba(196, 181, 253, 0.5)',
    },
    'full-animation': {
        accentPrimary: '#a78bfa',
        accentPrimaryHover: '#8b5cf6',
        accentSuccess: '#10b981',
        accentWarning: '#f59e0b',
        accentError: '#ef4444',
        accentInfo: '#06b6d4',
        bgPrimary: 'transparent',
        bgSecondary: 'rgba(45, 35, 65, 0.5)',
        bgTertiary: 'rgba(60, 50, 80, 0.4)',
        bgCard: 'rgba(35, 30, 55, 0.7)',
        bgHeader: 'rgba(30, 25, 50, 0.85)',
        bgFooter: 'rgba(25, 20, 45, 0.9)',
        textPrimary: '#f0f2f8',
        textSecondary: '#d8d0e8',
        textTertiary: '#b8aed8',
        borderColor: 'rgba(196, 181, 253, 0.3)',
        borderColorLight: 'rgba(196, 181, 253, 0.4)',
        borderColorHover: 'rgba(167, 139, 250, 0.5)',
        buttonBg: 'rgba(196, 181, 253, 0.2)',
        buttonText: '#f0f2f8',
        buttonHoverBg: 'rgba(167, 139, 250, 0.3)',
        buttonHoverText: '#ffffff',
        buttonActiveBg: '#a78bfa',
        buttonActiveText: '#ffffff',
        buttonBorder: 'rgba(196, 181, 253, 0.4)',
    },
};

export const CARD_OPACITY_STORAGE_KEY = 'logviewr_card_opacity';

export const VALID_THEMES_LIST: Theme[] = ['dark', 'glass', 'modern', 'nightly', 'neon', 'elegant', 'full-animation'];

/** Maps animation id to i18n key (dots to underscores) */
export const animationLabelKey = (id: string): string => id.replaceAll('.', '_');

/** Themes that show the background animation parameters (same rule as before the redesign). */
export const ANIMATED_THEMES: Theme[] = ['full-animation', 'dark', 'glass', 'nightly'];

/** Theme gallery: categories in display order (animation first for visibility). */
export const THEME_CATEGORIES: { labelKey: string; ids: Theme[] }[] = [
    { labelKey: 'theme.categoryAnimation', ids: ['elegant', 'full-animation'] },
    { labelKey: 'theme.categoryBlack', ids: ['dark', 'glass', 'nightly'] },
    { labelKey: 'theme.categoryColor', ids: ['modern', 'neon'] },
];

/** Sample shown next to a color field (text inside the swatch, colors computed from the current values). */
export interface ColorSample {
    text?: string;
    /** Background of the sample; defaults to the field color. */
    bg?: keyof ThemeColors;
    /** Text color of the sample (a color key or a literal color). */
    fg?: keyof ThemeColors | string;
    /** Border color of the sample (a color key). */
    border?: keyof ThemeColors;
}

export interface ColorField {
    key: keyof ThemeColors;
    labelKey: string;
    /** Color used by the native picker when the value is rgba() (the picker only accepts #rrggbb). */
    pickerFallback?: string;
    placeholder?: string;
    sample: ColorSample;
}

export interface ColorGroup {
    id: string;
    labelKey: string;
    /** Tailwind class of the small colored bar in front of the group title. */
    bar: string;
    fields: ColorField[];
}

/** Groups of the custom color editor (same fields as before the redesign). */
export const COLOR_GROUPS: ColorGroup[] = [
    {
        id: 'primary', labelKey: 'theme.primaryColors', bar: 'bg-blue-500',
        fields: [
            { key: 'accentPrimary', labelKey: 'theme.primaryColor', placeholder: '#3b82f6', sample: { text: 'Ex', fg: '#fff' } },
            { key: 'accentPrimaryHover', labelKey: 'theme.primaryColorHover', placeholder: '#2563eb', sample: { text: 'Ex', fg: '#fff' } },
        ],
    },
    {
        id: 'status', labelKey: 'theme.statusColors', bar: 'bg-emerald-500',
        fields: [
            { key: 'accentSuccess', labelKey: 'theme.success', sample: { text: '✓', fg: '#fff' } },
            { key: 'accentWarning', labelKey: 'theme.warning', sample: { text: '⚠', fg: '#000' } },
            { key: 'accentError', labelKey: 'theme.error', sample: { text: '✕', fg: '#fff' } },
            { key: 'accentInfo', labelKey: 'theme.info', sample: { text: 'i', fg: '#fff' } },
        ],
    },
    {
        id: 'backgrounds', labelKey: 'theme.colorGroups.backgrounds', bar: 'bg-purple-500',
        fields: [
            { key: 'bgPrimary', labelKey: 'theme.colorFields.bgPrimary', pickerFallback: '#0f0f0f', sample: {} },
        ],
    },
    {
        id: 'text', labelKey: 'theme.colorGroups.text', bar: 'bg-cyan-500',
        fields: [
            { key: 'textPrimary', labelKey: 'theme.colorFields.textPrimary', sample: { text: 'Aa', bg: 'bgSecondary', fg: 'textPrimary' } },
            { key: 'textSecondary', labelKey: 'theme.colorFields.textSecondary', sample: { text: 'Aa', bg: 'bgSecondary', fg: 'textSecondary' } },
        ],
    },
    {
        id: 'borders', labelKey: 'theme.colorGroups.borders', bar: 'bg-gray-500',
        fields: [
            { key: 'borderColor', labelKey: 'theme.colorFields.borderColor', pickerFallback: '#333333', sample: { bg: 'bgSecondary', border: 'borderColor' } },
            { key: 'borderColorLight', labelKey: 'theme.colorFields.borderColorLight', pickerFallback: '#444444', sample: { bg: 'bgSecondary', border: 'borderColorLight' } },
        ],
    },
    {
        id: 'buttons', labelKey: 'theme.colorGroups.buttons', bar: 'bg-orange-500',
        fields: [
            { key: 'buttonBg', labelKey: 'theme.colorFields.buttonBg', pickerFallback: '#1a1a1a', sample: { text: 'Btn', bg: 'buttonBg', fg: 'buttonText' } },
            { key: 'buttonText', labelKey: 'theme.colorFields.buttonText', sample: { text: 'Btn', bg: 'buttonBg', fg: 'buttonText' } },
            { key: 'buttonActiveBg', labelKey: 'theme.colorFields.buttonActiveBg', sample: { text: 'Act', bg: 'buttonActiveBg', fg: 'buttonActiveText' } },
            { key: 'buttonActiveText', labelKey: 'theme.colorFields.buttonActiveText', sample: { text: 'Act', bg: 'buttonActiveBg', fg: 'buttonActiveText' } },
            { key: 'buttonBorder', labelKey: 'theme.colorFields.buttonBorder', pickerFallback: '#333333', sample: { bg: 'buttonBg', border: 'buttonBorder' } },
        ],
    },
];

/** CSS variable name of a color key (accentPrimary -> --accent-primary). */
export const colorCssVar = (key: string): string => `--${key.replaceAll(/([A-Z])/g, '-$1').toLowerCase()}`;
