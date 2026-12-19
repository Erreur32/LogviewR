/**
 * Administration > Plugins > Regex (/settings/regex)
 *
 * Lists the custom regexes saved per log file (test, edit, delete) and offers a regex
 * generator from a pasted log line. Layout: one card per topic (model: /settings/analysis).
 */

import { dateLocale } from '../utils/dateLocale';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Code, Edit2, Trash2, Play, Copy, CheckCircle2, AlertCircle, Loader2, Sparkles } from 'lucide-react';
import { Section } from './SettingsSection';
import { SettingsCard, SettingBlock, FIELD_CLASS } from './settings/SettingsUi';
import { api } from '../api/client';
import { MachineBadge } from './ui/MachineBadge';
import { displayPath } from '../utils/logPath';
import { RegexEditorModal } from './modals/RegexEditorModal';
import { usePluginStore } from '../stores/pluginStore';

interface CustomRegex {
    pluginId: string;
    filePath: string;
    logType: string;
    regex: string;
    updatedAt?: string;
}

interface GeneratedRegex {
    regex: string;
    groups: string[];
    testResult: Record<string, string>;
}

export const RegexManagementSection: React.FC = () => {
    const { t, i18n } = useTranslation();
    const { plugins } = usePluginStore();
    const [customRegexes, setCustomRegexes] = useState<Record<string, CustomRegex[]>>({});
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    
    // Regex generator state
    const [logLine, setLogLine] = useState('');
    const [generatedRegex, setGeneratedRegex] = useState<GeneratedRegex | null>(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [generateError, setGenerateError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    
    // Edit modal state
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [editingRegex, setEditingRegex] = useState<CustomRegex | null>(null);
    
    // Test modal state
    const [testModalOpen, setTestModalOpen] = useState(false);
    const [testingRegex, setTestingRegex] = useState<CustomRegex | null>(null);

    // Load all custom regexes
    useEffect(() => {
        loadCustomRegexes();
    }, []);

    const loadCustomRegexes = async () => {
        setIsLoading(true);
        setError(null);
        try {
            const response = await api.get<Record<string, Record<string, { regex: string; logType: string; updatedAt?: string }>>>(
                '/api/log-viewer/custom-regexes'
            );
            
            if (response.success && response.result) {
                // Transform the response into grouped format
                const grouped: Record<string, CustomRegex[]> = {};
                
                Object.entries(response.result).forEach(([pluginId, files]) => {
                    grouped[pluginId] = Object.entries(files).map(([filePath, config]) => ({
                        pluginId,
                        filePath,
                        logType: config.logType || 'custom',
                        regex: config.regex,
                        updatedAt: config.updatedAt
                    }));
                });
                
                setCustomRegexes(grouped);
            }
        } catch (err) {
            console.error('Failed to load custom regexes:', err);
            setError(err instanceof Error ? err.message : t('regex.loadError'));
        } finally {
            setIsLoading(false);
        }
    };

    const handleGenerateRegex = async () => {
        if (!logLine.trim()) {
            setGenerateError(t('regex.pleasePasteLogLine'));
            return;
        }

        setIsGenerating(true);
        setGenerateError(null);
        setGeneratedRegex(null);

        try {
            const response = await api.post<GeneratedRegex>('/api/log-viewer/generate-regex', {
                logLine: logLine.trim()
            });

            if (response.success && response.result) {
                setGeneratedRegex(response.result);
            } else {
                setGenerateError(response.error?.message || t('regex.generateError'));
            }
        } catch (err) {
            console.error('Failed to generate regex:', err);
            setGenerateError(err instanceof Error ? err.message : t('regex.generateError'));
        } finally {
            setIsGenerating(false);
        }
    };

    const handleCopyRegex = () => {
        if (generatedRegex) {
            navigator.clipboard.writeText(generatedRegex.regex);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    const handleEdit = (regex: CustomRegex) => {
        setEditingRegex(regex);
        setEditModalOpen(true);
    };

    const handleTest = (regex: CustomRegex) => {
        setTestingRegex(regex);
        setTestModalOpen(true);
    };

    const handleDelete = async (pluginId: string, filePath: string) => {
        if (!confirm(t('regex.deleteConfirm', { path: displayPath(filePath) }))) {
            return;
        }

        try {
            const response = await api.delete(`/api/log-viewer/plugins/${pluginId}/regex-config?filePath=${encodeURIComponent(filePath)}`);

            if (response.success) {
                // Reload regexes
                await loadCustomRegexes();
            } else {
                alert(response.error?.message || t('regex.deleteError'));
            }
        } catch (err) {
            console.error('Failed to delete regex:', err);
            alert(err instanceof Error ? err.message : t('regex.deleteError'));
        }
    };

    const getPluginName = (pluginId: string): string => {
        const plugin = plugins.find(p => p.id === pluginId);
        if (plugin) {
            return plugin.name;
        }
        switch (pluginId) {
            case 'host-system':
                return t('regex.pluginSystem');
            case 'nginx':
                return t('regex.pluginNginx');
            case 'apache':
                return t('regex.pluginApache');
            case 'npm':
                return t('regex.pluginNpm');
            default:
                return pluginId;
        }
    };

    const isArchive = (filePath: string) => filePath.endsWith('.gz') || filePath.endsWith('.bz2') || filePath.endsWith('.xz');

    const totalRegexCount = Object.values(customRegexes).reduce((sum, regexes) => sum + regexes.length, 0);

    const countBadge = totalRegexCount > 0 ? (
        <span className="ml-1 px-2 py-0.5 rounded-full text-xs bg-purple-500/20 text-purple-300 font-mono">
            {totalRegexCount}
        </span>
    ) : null;

    const iconButton = 'p-1.5 rounded-lg border border-transparent hover:border-gray-700 hover:bg-[#161b22] transition-colors';

    return (
        <>
            <Section title={t('regex.pageTitle')} icon={Code} iconColor="purple" badge={countBadge}>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                    {/* Saved custom regexes, grouped by plugin */}
                    <SettingsCard icon={Code} color="bg-purple-500/15 text-purple-400" title={t('regex.customTitle')} description={t('regex.listDescription')}>
                        {isLoading ? (
                            <div className="flex items-center justify-center py-8">
                                <Loader2 size={24} className="text-gray-400 animate-spin" />
                            </div>
                        ) : error ? (
                            <div className="flex items-center gap-2 text-sm text-red-400 py-4">
                                <AlertCircle size={16} />
                                <span>{error}</span>
                            </div>
                        ) : totalRegexCount === 0 ? (
                            <div className="text-center py-8 text-sm text-gray-500">
                                <Code size={28} className="mx-auto mb-3 opacity-50" />
                                <p>{t('regex.noCustomConfigured')}</p>
                            </div>
                        ) : (
                            Object.entries(customRegexes).map(([pluginId, regexes]) => {
                                const visible = regexes.filter(r => !isArchive(r.filePath));
                                return (
                                    <SettingBlock key={pluginId} icon={Code} label={getPluginName(pluginId)} help={t('regex.regexCount', { count: visible.length })}>
                                        <div className="space-y-2">
                                            {visible.map((regex, index) => (
                                                <div key={`${regex.filePath}-${index}`} className="rounded-lg border lv-border lv-inset p-3">
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="min-w-0 flex-1">
                                                            <div className="text-sm font-mono text-gray-200 flex items-center gap-2" title={displayPath(regex.filePath)}>
                                                                <span className="truncate">{displayPath(regex.filePath)}</span>
                                                                <MachineBadge filePath={regex.filePath} />
                                                            </div>
                                                            <div className="text-xs text-gray-500 mt-0.5">
                                                                {t('regex.type')}: {regex.logType}
                                                                {regex.updatedAt && (
                                                                    <span className="ml-2">
                                                                        • {new Date(regex.updatedAt).toLocaleDateString(i18n.language === 'fr' ? dateLocale() : 'en-GB')}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button type="button" onClick={() => handleTest(regex)} className={iconButton} title={t('regex.testRegex')} aria-label={t('regex.testRegex')}>
                                                                <Play size={15} className="text-blue-400" />
                                                            </button>
                                                            <button type="button" onClick={() => handleEdit(regex)} className={iconButton} title={t('regex.editRegex')} aria-label={t('regex.editRegex')}>
                                                                <Edit2 size={15} className="text-yellow-400" />
                                                            </button>
                                                            <button type="button" onClick={() => handleDelete(regex.pluginId, regex.filePath)} className={iconButton} title={t('regex.deleteRegex')} aria-label={t('regex.deleteRegex')}>
                                                                <Trash2 size={15} className="text-red-400" />
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className="mt-2 text-xs font-mono text-gray-400 lv-muted px-2 py-1.5 rounded border lv-border break-all">
                                                        {regex.regex}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </SettingBlock>
                                );
                            })
                        )}
                    </SettingsCard>

                    {/* Regex generator */}
                    <SettingsCard icon={Sparkles} color="bg-violet-500/15 text-violet-300" title={t('regex.generatorTitle')} description={t('regex.generatorDescription')}>
                        <SettingBlock label={t('regex.pasteLogLine')}>
                            <textarea
                                value={logLine}
                                onChange={(e) => setLogLine(e.target.value)}
                                placeholder={t('regex.pasteLogLinePlaceholder')}
                                aria-label={t('regex.pasteLogLine')}
                                className={`${FIELD_CLASS} w-full font-mono`}
                                rows={3}
                            />
                            <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
                                <div className="min-w-0">
                                    {generateError && (
                                        <span className="flex items-center gap-1.5 text-xs text-red-400">
                                            <AlertCircle size={14} />
                                            {generateError}
                                        </span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={handleGenerateRegex}
                                    disabled={!logLine.trim() || isGenerating}
                                    className="flex items-center gap-2 px-4 py-1.5 text-sm bg-purple-500 hover:bg-purple-600 disabled:bg-gray-700 disabled:text-gray-400 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
                                >
                                    {isGenerating ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                                    <span>{isGenerating ? t('regex.generating') : t('regex.generateButton')}</span>
                                </button>
                            </div>
                        </SettingBlock>

                        {generatedRegex && (
                            <div className="py-3.5 space-y-3">
                                <div className="flex items-center justify-between gap-3">
                                    <p className="text-sm font-medium text-gray-100">{t('regex.generatedRegex')}</p>
                                    <button
                                        type="button"
                                        onClick={handleCopyRegex}
                                        className="flex items-center gap-1.5 px-3 py-1 rounded-lg border border-gray-700 lv-muted hover:border-gray-600 text-xs text-gray-200 transition-colors"
                                    >
                                        {copied ? <CheckCircle2 size={14} className="text-emerald-400" /> : <Copy size={14} />}
                                        <span className={copied ? 'text-emerald-400' : ''}>{copied ? t('regex.copied') : t('regex.copy')}</span>
                                    </button>
                                </div>

                                <div>
                                    <p className="text-xs text-gray-500 mb-1">{t('regex.regexLabel')}</p>
                                    <div className="text-xs font-mono text-gray-300 lv-inset p-3 rounded-lg border lv-border break-all">
                                        {generatedRegex.regex}
                                    </div>
                                </div>

                                {generatedRegex.groups.length > 0 && (
                                    <div>
                                        <p className="text-xs text-gray-500 mb-1">{t('regex.capturedGroups')}</p>
                                        <div className="flex flex-wrap gap-1.5">
                                            {generatedRegex.groups.map((group, idx) => (
                                                <span key={idx} className="px-2 py-0.5 bg-purple-500/15 text-purple-300 rounded text-xs font-mono">
                                                    {group}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {Object.keys(generatedRegex.testResult).length > 0 && (
                                    <div>
                                        <p className="text-xs text-gray-500 mb-1">{t('regex.testResult')}</p>
                                        <div className="rounded-lg border lv-border lv-inset divide-y lv-divide">
                                            {Object.entries(generatedRegex.testResult).map(([key, value]) => (
                                                <div key={key} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 px-3 py-1.5 text-xs font-mono">
                                                    <span className="text-purple-400 truncate" title={key}>{key}</span>
                                                    <span className="text-gray-300 break-all">{value || t('regex.empty')}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </SettingsCard>
                </div>
            </Section>

            {/* Edit Modal */}
            {editingRegex && (
                <RegexEditorModal
                    isOpen={editModalOpen}
                    onClose={() => {
                        setEditModalOpen(false);
                        setEditingRegex(null);
                        loadCustomRegexes();
                    }}
                    pluginId={editingRegex.pluginId}
                    filePath={editingRegex.filePath}
                    logType={editingRegex.logType}
                    onSave={() => {
                        loadCustomRegexes();
                    }}
                />
            )}

            {/* Test modal: reuses RegexEditorModal for testing only */}
            {testingRegex && (
                <RegexEditorModal
                    isOpen={testModalOpen}
                    onClose={() => {
                        setTestModalOpen(false);
                        setTestingRegex(null);
                    }}
                    pluginId={testingRegex.pluginId}
                    filePath={testingRegex.filePath}
                    logType={testingRegex.logType}
                />
            )}
        </>
    );
};
