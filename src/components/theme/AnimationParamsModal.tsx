/**
 * Parameters of the selected background animation, opened in a modal from the "Animation" sub-tab.
 * Each parameter definition comes from AnimationParametersContext (cycle list, ranges, switches, colors).
 */

import React from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import { SettingBlock, SettingRow, Switch } from '../settings/SettingsUi';
import { CYCLEABLE_ANIMATION_IDS, type FullAnimationId } from '../../hooks/useBackgroundAnimation';
import type { AnimationParameter, AnimationParametersContextValue } from '../../hooks/useAnimationParameters';
import { ThemeModal } from './ThemeModal';
import { RangeStepper } from './RangeStepper';
import { FULL_ANIMATION_LABELS, animationLabelKey } from './themeData';

const formatCycleDuration = (s: number): string => {
    if (s >= 3600) return `${Math.round(s / 3600)} h`;
    if (s >= 60) return `${Math.round(s / 60)} min`;
    return `${Math.round(s)} s`;
};

const ParamControl: React.FC<{ param: AnimationParameter; ctx: AnimationParametersContextValue }> = ({ param, ctx }) => {
    const { t } = useTranslation();
    const value = ctx.parameters[param.name];
    const label = param.descriptionKey ? t(param.descriptionKey) : param.name;

    if (param.type === 'array' && param.name === 'cycleAnimations') {
        const selectedIds: string[] = Array.isArray(value) ? value : (Array.isArray(param.default) ? (param.default as string[]) : []);
        const toggleId = (id: FullAnimationId) => {
            const next = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
            ctx.setParameter(param.name, next.length ? next : [...CYCLEABLE_ANIMATION_IDS]);
        };
        return (
            <SettingBlock label={label} help={t('theme.animationsSelected', { count: selectedIds.length })}>
                <div className="flex flex-wrap gap-1.5">
                    {CYCLEABLE_ANIMATION_IDS.map((animId) => {
                        const isChecked = selectedIds.includes(animId);
                        const animLabel = t(`theme.animations.${animationLabelKey(animId)}`) || (FULL_ANIMATION_LABELS[animId] ?? animId);
                        return (
                            <label
                                key={animId}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors text-xs ${isChecked
                                    ? 'border-yellow-500/60 bg-yellow-500/10 text-white'
                                    : 'border-gray-700 text-gray-400 hover:border-gray-600 hover:text-gray-200'}`}
                            >
                                <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => toggleId(animId)}
                                    className="w-3 h-3 rounded cursor-pointer accent-yellow-500"
                                />
                                {animLabel}
                            </label>
                        );
                    })}
                </div>
            </SettingBlock>
        );
    }

    if (param.type === 'range' && param.min != null && param.max != null) {
        const min = param.min;
        const max = param.max;
        const rangeValue = Number(value ?? param.default ?? min);
        const step = param.step ?? 0.1;
        const display = param.name === 'cycleDuration' ? formatCycleDuration(rangeValue) : String(rangeValue);
        return (
            <SettingBlock label={label}>
                <div className="mt-2">
                    <RangeStepper
                        value={rangeValue}
                        min={min}
                        max={max}
                        step={step}
                        label={label}
                        onChange={(v) => ctx.setParameter(param.name, v)}
                        onDecrease={() => ctx.setParameter(param.name, Math.max(min, rangeValue - step))}
                        onIncrease={() => ctx.setParameter(param.name, Math.min(max, rangeValue + step))}
                        decreaseLabel={t('theme.decrease')}
                        increaseLabel={t('theme.increase')}
                        display={display}
                    />
                </div>
            </SettingBlock>
        );
    }

    if (param.type === 'boolean') {
        return (
            <SettingRow label={label}>
                <Switch enabled={Boolean(value ?? param.default)} onChange={(v) => ctx.setParameter(param.name, v)} label={label} />
            </SettingRow>
        );
    }

    if (param.type === 'color') {
        return (
            <SettingRow label={label}>
                <input
                    type="color"
                    aria-label={label}
                    value={String(value ?? param.default ?? '#ffffff')}
                    onChange={(e) => ctx.setParameter(param.name, e.target.value)}
                    className="w-12 h-8 rounded border border-gray-700 bg-transparent cursor-pointer"
                />
            </SettingRow>
        );
    }

    return null;
};

interface AnimationParamsModalProps {
    animationLabel: string;
    ctx: AnimationParametersContextValue;
    onClose: () => void;
}

export const AnimationParamsModal: React.FC<AnimationParamsModalProps> = ({ animationLabel, ctx, onClose }) => {
    const { t } = useTranslation();
    return (
        <ThemeModal
            title={`${t('theme.animationParams')} : ${animationLabel}`}
            description={t('theme.animationParamsLive')}
            icon={SlidersHorizontal}
            iconColor="bg-violet-500/15 text-violet-300"
            maxWidth="max-w-3xl"
            onClose={onClose}
            footer={(
                <button
                    type="button"
                    onClick={() => ctx.resetParameters()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-700 text-sm text-gray-200 hover:border-yellow-500/50 hover:text-white transition-colors"
                    title={t('theme.resetParamsTitle')}
                    aria-label={t('theme.resetParams')}
                >
                    <RotateCcw size={14} aria-hidden />
                    {t('theme.resetParams')}
                </button>
            )}
        >
            <div className="rounded-xl border lv-border lv-card px-5 divide-y lv-divide">
                {ctx.parameterDefinitions.map((param) => <ParamControl key={param.name} param={param} ctx={ctx} />)}
            </div>
        </ThemeModal>
    );
};
