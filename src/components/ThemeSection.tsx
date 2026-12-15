/**
 * Administration > Theme (/settings/theme)
 *
 * Overview of the active theme on top, then three sub-tabs (remembered in sessionStorage):
 * - Themes: gallery of theme cards with a live preview and color swatches.
 * - Colors and display: card opacity, and a summary of the custom colors; the colors are
 *   edited in a modal (ColorEditorModal).
 * - Animation: background animation picker and speed; the detailed animation parameters
 *   are edited in a modal (AnimationParamsModal).
 * Static data (default colors, categories, color groups) lives in ./theme/themeData.ts.
 */

import React, { useState, useEffect, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Layers, Lightbulb, Palette, Pencil, SlidersHorizontal, Sparkles } from 'lucide-react';
import { applyTheme, getCurrentTheme, type Theme } from '../utils/themeManager';
import { api } from '../api/client';
import { Section } from './SettingsSection';
import { SettingBlock, SettingRow, SettingsCard, type SaveState } from './settings/SettingsUi';
import {
    useBackgroundAnimation,
    ANIMATION_GRID_OPTIONS,
    MIN_SPEED,
    MAX_SPEED,
    speedToMultiplier,
    type FullAnimationIdOrOff,
} from '../hooks/useBackgroundAnimation';
import { AnimationParametersContext, type AnimationParameter } from '../hooks/useAnimationParameters';
import {
    ANIMATED_THEMES,
    CARD_OPACITY_STORAGE_KEY,
    COLOR_GROUPS,
    DEFAULT_COLORS,
    FULL_ANIMATION_LABELS,
    THEME_CATEGORIES,
    VALID_THEMES_LIST,
    animationLabelKey,
    colorCssVar,
    type ThemeColors,
    type ThemeConfig,
} from './theme/themeData';
import { ThemePreview, ThemePreviewCard, ThemeSwatches } from './theme/ThemePreviewCard';
import { ColorSample, ColorEditorModal } from './theme/ColorEditorModal';
import { AnimationParamsModal } from './theme/AnimationParamsModal';
import { RangeStepper } from './theme/RangeStepper';

type ThemeTab = 'themes' | 'colors' | 'animation';
const THEME_TABS: { id: ThemeTab; icon: React.ElementType; labelKey: string }[] = [
    { id: 'themes', icon: Palette, labelKey: 'theme.tabs.themes' },
    { id: 'colors', icon: Layers, labelKey: 'theme.tabs.colors' },
    { id: 'animation', icon: Sparkles, labelKey: 'theme.tabs.animation' },
];
const TAB_STORAGE_KEY = 'settings.theme.tab';

const readStoredTab = (): ThemeTab => {
    const stored = sessionStorage.getItem(TAB_STORAGE_KEY);
    return THEME_TABS.some((tab) => tab.id === stored) ? stored as ThemeTab : 'themes';
};

/** Theme currently applied on <html data-theme>, or the stored one. */
const readActiveTheme = (): Theme => {
    const htmlTheme = document.documentElement.getAttribute('data-theme');
    return (htmlTheme && VALID_THEMES_LIST.includes(htmlTheme as Theme)) ? htmlTheme as Theme : getCurrentTheme();
};

const clearCustomColorVars = (theme: Theme) => {
    const root = document.documentElement;
    Object.keys(DEFAULT_COLORS[theme]).forEach((key) => root.style.removeProperty(colorCssVar(key)));
};

const EDIT_BUTTON = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-700 text-xs font-medium text-gray-200 hover:border-yellow-500/50 hover:text-white transition-colors';

export const ThemeSection: React.FC = () => {
    const { t } = useTranslation();
    const [currentTheme, setCurrentTheme] = useState<Theme>(readActiveTheme);
    const [customColors, setCustomColors] = useState<Partial<ThemeColors>>({});
    const [saveState, setSaveState] = useState<SaveState>('idle');
    const [activeTab, setActiveTab] = useState<ThemeTab>(readStoredTab);
    /** undefined = color editor closed; null = open on all groups; string = open, scrolled to that group. */
    const [colorEditorGroup, setColorEditorGroup] = useState<string | null | undefined>(undefined);
    const [paramsModalOpen, setParamsModalOpen] = useState(false);

    // Card opacity per theme (0.1 to 1), persisted in localStorage and API
    const [cardOpacity, setCardOpacity] = useState<Record<Theme, number>>(() => {
        const defaults: Record<Theme, number> = {
            dark: 1, glass: 1, modern: 1, nightly: 1, neon: 1, elegant: 1, 'full-animation': 0.7,
        };
        try {
            const raw = localStorage.getItem(CARD_OPACITY_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw) as Record<string, number>;
                if (parsed && typeof parsed === 'object') {
                    VALID_THEMES_LIST.forEach((th) => {
                        if (typeof parsed[th] === 'number') {
                            defaults[th] = Math.max(0.1, Math.min(1, parsed[th]));
                        }
                    });
                }
            }
        } catch {
            // ignore
        }
        return defaults;
    });

    // Background animation (for full-animation theme: selector, speed, params)
    const { fullAnimationId, setFullAnimationId, animationSpeed, setAnimationSpeed } = useBackgroundAnimation();
    // Optional context so ThemeSection does not crash if rendered outside the Provider
    const animationParamsContext = useContext(AnimationParametersContext);

    const selectTab = (tab: ThemeTab) => {
        setActiveTab(tab);
        sessionStorage.setItem(TAB_STORAGE_KEY, tab);
    };

    useEffect(() => {
        // Load saved theme configuration from server
        loadThemeConfig();
    }, []);

    useEffect(() => {
        // Keep currentTheme in sync with the theme actually applied (also when changed outside this component)
        const syncTheme = () => {
            const synced = readActiveTheme();
            setCurrentTheme((prevTheme) => (synced !== prevTheme ? synced : prevTheme));
        };
        syncTheme();
        window.addEventListener('themechange', syncTheme);
        return () => window.removeEventListener('themechange', syncTheme);
    }, []);

    const loadThemeConfig = async () => {
        try {
            const currentActiveTheme = readActiveTheme();
            setCurrentTheme(currentActiveTheme);

            const response = await api.get<ThemeConfig & { cardOpacity?: number }>('/api/settings/theme');
            if (response.success && response.result) {
                const savedTheme = response.result.theme;
                if (VALID_THEMES_LIST.includes(savedTheme as Theme)) {
                    setCustomColors(response.result.customColors || {});
                    if (typeof response.result.cardOpacity === 'number') {
                        const op = Math.max(0.1, Math.min(1, response.result.cardOpacity));
                        setCardOpacity((prev) => {
                            const next = { ...prev, [savedTheme]: op };
                            try {
                                localStorage.setItem(CARD_OPACITY_STORAGE_KEY, JSON.stringify(next));
                            } catch {
                                // ignore
                            }
                            return next;
                        });
                        document.documentElement.style.setProperty('--card-opacity', String(op));
                    }
                    setCurrentTheme(savedTheme === currentActiveTheme ? savedTheme : currentActiveTheme);
                } else {
                    setCurrentTheme(currentActiveTheme);
                }
            } else {
                setCurrentTheme(currentActiveTheme);
            }
        } catch (error) {
            console.error('Failed to load theme config:', error);
            setCurrentTheme(readActiveTheme());
        }
    };

    /** Saves the theme config; returns false when the server refused it or the request failed. */
    const saveThemeConfig = async (theme: Theme, colors: Partial<ThemeColors>, cardOpacityValue?: number): Promise<boolean> => {
        try {
            const config: ThemeConfig = {
                theme,
                customColors: Object.keys(colors).length > 0 ? colors : undefined,
                cardOpacity: cardOpacityValue,
            };
            const res = await api.post('/api/settings/theme', config);
            return res.success;
        } catch (error) {
            console.error('Failed to save theme config:', error);
            return false;
        }
    };

    const handleThemeChange = (theme: Theme) => {
        setCurrentTheme(theme);
        applyTheme(theme);
        setCustomColors({});
        setSaveState('idle');
        clearCustomColorVars(theme);
        const opacity = cardOpacity[theme] ?? 1;
        document.documentElement.style.setProperty('--card-opacity', String(opacity));
        window.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
        saveThemeConfig(theme, {}, opacity);
    };

    const handleColorChange = (key: keyof ThemeColors, value: string) => {
        setCustomColors((prev) => ({ ...prev, [key]: value }));
        setSaveState('idle');
    };

    const applyCustomColors = () => {
        const root = document.documentElement;
        const colors = { ...DEFAULT_COLORS[currentTheme], ...customColors };
        Object.entries(colors).forEach(([key, value]) => root.style.setProperty(colorCssVar(key), value as string));

        // Theme-specific variables
        if (currentTheme === 'glass') {
            root.style.setProperty('--backdrop-blur', 'blur(20px)');
        } else if (currentTheme === 'modern') {
            root.style.setProperty('--backdrop-blur', 'blur(12px)');
        } else {
            root.style.setProperty('--backdrop-blur', 'none');
        }

        // Force re-render by dispatching event
        window.dispatchEvent(new CustomEvent('themeupdate'));
    };

    useEffect(() => {
        // Only apply custom colors if there are any, otherwise let the CSS theme handle it
        if (Object.keys(customColors).length > 0) {
            applyCustomColors();
        } else {
            clearCustomColorVars(currentTheme);
            applyTheme(currentTheme);
        }
    }, [customColors, currentTheme]);

    const handleSave = async () => {
        setSaveState('saving');
        // Only save colors that differ from the theme defaults
        const defaultColors = DEFAULT_COLORS[currentTheme];
        const onlyCustomColors: Partial<ThemeColors> = {};
        Object.entries(customColors).forEach(([key, value]) => {
            const colorKey = key as keyof ThemeColors;
            if (value !== defaultColors[colorKey]) {
                onlyCustomColors[colorKey] = value as string;
            }
        });
        const ok = await saveThemeConfig(currentTheme, onlyCustomColors, cardOpacity[currentTheme]);
        setSaveState(ok ? 'saved' : 'error');
        // Re-apply colors to ensure consistency after save
        applyCustomColors();
    };

    const handleReset = () => {
        setCustomColors({});
        setSaveState('idle');
        clearCustomColorVars(currentTheme);
        applyTheme(currentTheme);
        window.dispatchEvent(new CustomEvent('themeupdate'));
    };

    const updateCardOpacity = (v: number) => {
        setCardOpacity((prev) => ({ ...prev, [currentTheme]: v }));
        document.documentElement.style.setProperty('--card-opacity', String(v));
        try {
            localStorage.setItem(CARD_OPACITY_STORAGE_KEY, JSON.stringify({ ...cardOpacity, [currentTheme]: v }));
        } catch {
            // ignore
        }
        saveThemeConfig(currentTheme, customColors, v);
    };

    const getColorValue = (key: keyof ThemeColors): string => customColors[key] || DEFAULT_COLORS[currentTheme][key];

    const animationLabel = (id: FullAnimationIdOrOff) => t(`theme.animations.${animationLabelKey(id)}`) || (FULL_ANIMATION_LABELS[id] ?? id);

    const opacity = cardOpacity[currentTheme] ?? 1;
    const opacityPercent = Math.round(opacity * 100);
    const customCount = Object.keys(customColors).length;
    const themeName = t(`theme.themes.${currentTheme}.name`);
    const showAnimationParams = fullAnimationId !== 'off' && ANIMATED_THEMES.includes(currentTheme);
    const paramDefinitions = animationParamsContext?.parameterDefinitions ?? [];
    const hasSpeedParam = paramDefinitions.some((p: AnimationParameter) => p.name === 'speed');

    // ---- Overview of the active theme ----
    const overview = (
        <div className="flex flex-wrap items-center gap-5 rounded-xl border lv-border lv-card p-4">
            <div className="w-44 shrink-0 rounded-lg overflow-hidden border border-gray-700">
                <ThemePreview themeId={currentTheme} className="h-24" />
            </div>
            <div className="min-w-0 flex-1">
                <p className="text-[11px] uppercase tracking-wide text-gray-500">{t('theme.currentTheme')}</p>
                <p className="text-lg font-semibold text-white">{themeName}</p>
                <p className="text-xs text-gray-500 mt-0.5">{t(`theme.themes.${currentTheme}.description`)}</p>
                <div className="mt-2"><ThemeSwatches colors={{ ...DEFAULT_COLORS[currentTheme], ...customColors }} size="w-4 h-4" /></div>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-gray-700 text-gray-300">
                    <Sparkles size={12} className="text-violet-300" />
                    {animationLabel(fullAnimationId)}
                </span>
                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-gray-700 text-gray-300">
                    <Layers size={12} className="text-cyan-400" />
                    {t('theme.cardOpacity')} {opacityPercent}%
                </span>
                <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${customCount > 0 ? 'border-yellow-500/40 text-yellow-300' : 'border-gray-700 text-gray-300'}`}>
                    <Palette size={12} />
                    {customCount > 0 ? t('theme.customColorsCount', { count: customCount }) : t('theme.noCustomColors')}
                </span>
            </div>
        </div>
    );

    // ---- Sub-tab bar ----
    const tabBar = (
        <div role="tablist" aria-label={t('theme.sectionTitle')} className="flex flex-wrap gap-1 rounded-xl border lv-border lv-card p-1">
            {THEME_TABS.map(({ id, icon: Icon, labelKey }) => {
                const selected = activeTab === id;
                return (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => selectTab(id)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${selected
                            ? 'bg-yellow-500/15 text-yellow-300'
                            : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800/60'}`}
                    >
                        <Icon size={15} />
                        {t(labelKey)}
                    </button>
                );
            })}
        </div>
    );

    // ---- Tab: themes gallery ----
    const themesTab = (
        <SettingsCard icon={Palette} color="bg-yellow-500/15 text-yellow-400" title={t('theme.mainTheme')} description={t('theme.mainThemeDescription')}>
            {THEME_CATEGORIES.map(({ labelKey, ids }) => (
                <div key={labelKey} className="py-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-3">{t(labelKey)}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3">
                        {ids.map((id) => (
                            <ThemePreviewCard key={id} themeId={id} active={currentTheme === id} onSelect={() => handleThemeChange(id)} />
                        ))}
                    </div>
                </div>
            ))}
        </SettingsCard>
    );

    // ---- Tab: colors and display ----
    const colorsTab = (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
            <SettingsCard icon={Layers} color="bg-cyan-500/15 text-cyan-400" title={t('theme.cardOpacity')} description={themeName}>
                <SettingBlock label={t('theme.cardOpacity')} help={t('theme.cardOpacityDescription', { percent: opacityPercent })}>
                    <RangeStepper
                        value={opacity}
                        min={0.1}
                        max={1}
                        step={0.05}
                        label={t('theme.cardOpacity')}
                        onChange={updateCardOpacity}
                        onDecrease={() => updateCardOpacity(Math.max(0.1, opacity - 0.05))}
                        onIncrease={() => updateCardOpacity(Math.min(1, opacity + 0.05))}
                        decreaseLabel={t('theme.decrease')}
                        increaseLabel={t('theme.increase')}
                        display={`${opacityPercent}%`}
                    />
                </SettingBlock>
            </SettingsCard>

            <SettingsCard
                icon={Palette}
                color="bg-yellow-500/15 text-yellow-400"
                title={t('theme.colorCustomization')}
                description={t('theme.colorCustomizationDescription')}
                actions={(
                    <button type="button" onClick={() => setColorEditorGroup(null)} className={EDIT_BUTTON}>
                        <Pencil size={13} />
                        {t('common.edit')}
                    </button>
                )}
            >
                {COLOR_GROUPS.map((group) => (
                    <SettingRow
                        key={group.id}
                        label={t(group.labelKey)}
                        help={group.fields.map((f) => t(f.labelKey)).join(', ')}
                    >
                        <div className="flex items-center gap-2">
                            <span className="flex items-center gap-1">
                                {group.fields.map((field) => (
                                    <span key={field.key} className="scale-75 -mx-1 inline-flex" title={`${t(field.labelKey)} : ${getColorValue(field.key)}`}>
                                        <ColorSample field={field} getColor={getColorValue} />
                                    </span>
                                ))}
                            </span>
                            <button
                                type="button"
                                onClick={() => setColorEditorGroup(group.id)}
                                className="p-1.5 rounded-lg border border-gray-700 text-gray-400 hover:text-white hover:border-yellow-500/50 transition-colors"
                                title={`${t('common.edit')} : ${t(group.labelKey)}`}
                                aria-label={`${t('common.edit')} : ${t(group.labelKey)}`}
                            >
                                <Pencil size={13} />
                            </button>
                        </div>
                    </SettingRow>
                ))}
            </SettingsCard>
        </div>
    );

    // ---- Tab: background animation ----
    const animationTab = (
        <div className="space-y-5">
            <SettingsCard icon={Sparkles} color="bg-violet-500/15 text-violet-300" title={t('theme.animationSelection')} description={t('theme.animationSelectionDescription')}>
                <div className="py-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2">
                    {ANIMATION_GRID_OPTIONS.map((optionId) => {
                        const isSelected = fullAnimationId === optionId;
                        const isOff = optionId === 'off';
                        let look = 'border-gray-700 text-gray-300 hover:border-yellow-500/50 hover:text-white';
                        if (isSelected) look = isOff ? 'border-red-500/70 bg-red-500/10 text-red-300' : 'border-yellow-500/70 bg-yellow-500/10 text-yellow-200';
                        else if (isOff) look = 'border-gray-700 text-gray-300 hover:border-red-500/50 hover:text-white';
                        return (
                            <button
                                key={optionId}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => setFullAnimationId(optionId)}
                                className={`relative flex items-center justify-center min-h-[2.75rem] px-2 py-2 rounded-lg border text-xs font-medium leading-tight text-center transition-colors ${look}`}
                            >
                                {animationLabel(optionId)}
                                {isSelected && <Check className="absolute top-1 right-1 w-3 h-3" />}
                            </button>
                        );
                    })}
                </div>
            </SettingsCard>

            <SettingsCard icon={SlidersHorizontal} color="bg-violet-500/15 text-violet-300" title={t('theme.animationParams')} description={animationLabel(fullAnimationId)}>
                {showAnimationParams ? (
                    <>
                        {/* Global speed only when the animation has no own "speed" parameter (no duplicate) */}
                        {!hasSpeedParam && (
                            <SettingBlock label={t('theme.speedLabel')}>
                                <div className="mt-2">
                                    <RangeStepper
                                        value={MAX_SPEED - animationSpeed}
                                        min={MIN_SPEED}
                                        max={MAX_SPEED}
                                        step={0.05}
                                        label={t('theme.speedLabel')}
                                        onChange={(v) => setAnimationSpeed(MAX_SPEED - v)}
                                        onDecrease={() => setAnimationSpeed(Math.min(MAX_SPEED, animationSpeed + 0.05))}
                                        onIncrease={() => setAnimationSpeed(Math.max(MIN_SPEED, animationSpeed - 0.05))}
                                        decreaseLabel={t('theme.slowDown')}
                                        increaseLabel={t('theme.speedUp')}
                                        display={`${speedToMultiplier(animationSpeed).toFixed(1)}×`}
                                    />
                                </div>
                            </SettingBlock>
                        )}
                        {animationParamsContext && paramDefinitions.length > 0 && (
                            <SettingRow label={t('theme.animationParams')} help={t('theme.animationParamsCount', { count: paramDefinitions.length })}>
                                <button type="button" onClick={() => setParamsModalOpen(true)} className={EDIT_BUTTON}>
                                    <SlidersHorizontal size={13} />
                                    {t('common.edit')}
                                </button>
                            </SettingRow>
                        )}
                    </>
                ) : (
                    <p className="py-4 text-xs text-gray-500">{t('theme.animationParamsUnavailable')}</p>
                )}
            </SettingsCard>
        </div>
    );

    const tabContent: Record<ThemeTab, React.ReactNode> = { themes: themesTab, colors: colorsTab, animation: animationTab };

    return (
        <Section title={t('theme.sectionTitle')} icon={Lightbulb} iconColor="yellow">
            <div className="space-y-5">
                {overview}
                {tabBar}
                <div role="tabpanel">{tabContent[activeTab]}</div>
            </div>

            {colorEditorGroup !== undefined && (
                <ColorEditorModal
                    themeName={themeName}
                    getColor={getColorValue}
                    onChange={handleColorChange}
                    onReset={handleReset}
                    onSave={handleSave}
                    saveState={saveState}
                    focusGroup={colorEditorGroup}
                    onClose={() => setColorEditorGroup(undefined)}
                />
            )}
            {paramsModalOpen && showAnimationParams && animationParamsContext && (
                <AnimationParamsModal
                    animationLabel={animationLabel(fullAnimationId)}
                    ctx={animationParamsContext}
                    onClose={() => setParamsModalOpen(false)}
                />
            )}
        </Section>
    );
};
