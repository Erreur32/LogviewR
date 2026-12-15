/**
 * Custom color editor of the current theme, opened in a modal from the "Colors" sub-tab.
 * One card per color group; each color = row with label on the left, picker + hex value +
 * live sample in the right column. Changes are applied live; "Save" stores them on the server.
 */

import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Palette, RefreshCw, Save } from 'lucide-react';
import { SettingRow, SaveStatus, type SaveState } from '../settings/SettingsUi';
import { ThemeModal } from './ThemeModal';
import { COLOR_GROUPS, type ColorField, type ColorGroup, type ThemeColors } from './themeData';

type GetColor = (key: keyof ThemeColors) => string;

/** Resolves a sample color: a ThemeColors key or a literal CSS color. */
const resolve = (getColor: GetColor, value: string | undefined): string | undefined => {
    if (!value) return undefined;
    return value.startsWith('#') ? value : getColor(value as keyof ThemeColors);
};

export const ColorSample: React.FC<{ field: ColorField; getColor: GetColor }> = ({ field, getColor }) => {
    const { sample } = field;
    const border = resolve(getColor, sample.border);
    return (
        <span
            aria-hidden
            className={`shrink-0 w-8 h-8 rounded flex items-center justify-center text-[10px] font-medium ${border ? 'border-2' : 'border border-white/10'}`}
            style={{
                backgroundColor: resolve(getColor, sample.bg) ?? getColor(field.key),
                color: resolve(getColor, sample.fg),
                borderColor: border,
            }}
        >
            {sample.text}
        </span>
    );
};

const ColorFieldRow: React.FC<{ field: ColorField; getColor: GetColor; onChange: (key: keyof ThemeColors, value: string) => void }> = ({ field, getColor, onChange }) => {
    const { t } = useTranslation();
    const value = getColor(field.key);
    const pickerValue = field.pickerFallback ? value.replace(/rgba?\([^)]+\)/, field.pickerFallback) : value;
    const label = t(field.labelKey);
    const id = `color-${field.key}`;
    return (
        <SettingRow label={label} htmlFor={id}>
            <div className="flex items-center gap-1.5">
                <input
                    id={id}
                    type="color"
                    value={pickerValue}
                    onChange={(e) => onChange(field.key, e.target.value)}
                    className="shrink-0 w-8 h-8 rounded border border-gray-700 bg-transparent cursor-pointer"
                />
                <input
                    type="text"
                    value={value}
                    aria-label={label}
                    placeholder={field.placeholder}
                    onChange={(e) => onChange(field.key, e.target.value)}
                    className="w-[6.5rem] px-2 py-1.5 rounded-lg border border-gray-700 lv-inset text-[11px] font-mono text-white focus:outline-none focus:border-yellow-500/60"
                />
                <ColorSample field={field} getColor={getColor} />
            </div>
        </SettingRow>
    );
};

const ColorGroupCard: React.FC<{ group: ColorGroup; getColor: GetColor; onChange: (key: keyof ThemeColors, value: string) => void; highlighted: boolean }> = ({ group, getColor, onChange, highlighted }) => {
    const { t } = useTranslation();
    return (
        <div
            id={`theme-color-group-${group.id}`}
            className={`rounded-xl border lv-card scroll-mt-4 ${highlighted ? 'border-yellow-500/50' : 'lv-border'}`}
        >
            <div className="flex items-center gap-2 px-5 pt-4 pb-3 border-b lv-border rounded-t-xl">
                <span className={`w-1 h-4 rounded-full ${group.bar}`} />
                <h3 className="text-sm font-semibold text-white">{t(group.labelKey)}</h3>
            </div>
            <div className="px-5 divide-y lv-divide">
                {group.fields.map((field) => <ColorFieldRow key={field.key} field={field} getColor={getColor} onChange={onChange} />)}
            </div>
        </div>
    );
};

interface ColorEditorModalProps {
    themeName: string;
    getColor: GetColor;
    onChange: (key: keyof ThemeColors, value: string) => void;
    onReset: () => void;
    onSave: () => void;
    saveState: SaveState;
    /** Group to scroll to when the modal opens. */
    focusGroup: string | null;
    onClose: () => void;
}

export const ColorEditorModal: React.FC<ColorEditorModalProps> = ({ themeName, getColor, onChange, onReset, onSave, saveState, focusGroup, onClose }) => {
    const { t } = useTranslation();

    useEffect(() => {
        if (focusGroup) document.getElementById(`theme-color-group-${focusGroup}`)?.scrollIntoView({ block: 'start' });
    }, [focusGroup]);

    const statusLabels: Record<SaveState, string> = {
        idle: t('theme.unsavedLive'),
        saving: t('theme.saving'),
        saved: t('theme.themeSavedSuccess'),
        error: t('theme.themeSaveError'),
    };

    return (
        <ThemeModal
            title={`${t('theme.colorCustomization')} : ${themeName}`}
            description={t('theme.colorCustomizationDescription')}
            icon={Palette}
            iconColor="bg-yellow-500/15 text-yellow-400"
            onClose={onClose}
            footer={(
                <>
                    <span className="mr-auto"><SaveStatus state={saveState} labels={statusLabels} /></span>
                    <button
                        type="button"
                        onClick={onReset}
                        className="px-4 py-2 rounded-lg border border-gray-700 text-sm text-gray-200 hover:border-red-500/50 hover:text-white transition-colors flex items-center gap-2"
                    >
                        <RefreshCw size={14} />
                        {t('theme.reset')}
                    </button>
                    <button
                        type="button"
                        onClick={onSave}
                        disabled={saveState === 'saving'}
                        className="px-4 py-2 rounded-lg bg-yellow-500 hover:bg-yellow-400 text-sm font-medium text-gray-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                    >
                        {saveState === 'saving' ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />}
                        {saveState === 'saving' ? t('theme.saving') : t('theme.save')}
                    </button>
                </>
            )}
        >
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                {COLOR_GROUPS.map((group) => (
                    <ColorGroupCard key={group.id} group={group} getColor={getColor} onChange={onChange} highlighted={group.id === focusGroup} />
                ))}
            </div>
        </ThemeModal>
    );
};
