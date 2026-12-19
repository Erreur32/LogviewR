/**
 * Analysis page (/analysis)
 *
 * Log analysis: files with errors, HTTP 3xx/4xx/5xx counts and suspicious entries.
 * Moved out of the dashboard in v0.18.7: the scan now runs only when this page is opened.
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ShieldAlert, Settings } from 'lucide-react';
import { ErrorFilesCard } from '../components/widgets';
import { MachineSelect } from '../components/ui/MachineSelect';
import { useAnalysisStore } from '../stores/analysisStore';
import { ALL_MACHINES } from '../stores/machinesStore';

interface AnalysisPageProps {
    onBack: () => void;
    onOpenFile: (pluginId: string, filePath: string) => void;
    /** Admin only: opens Administration > Analysis */
    onOpenSettings?: () => void;
}

export const AnalysisPage: React.FC<AnalysisPageProps> = ({ onBack, onOpenFile, onOpenSettings }) => {
    const { t } = useTranslation();
    const enabled = useAnalysisStore((s) => s.enabled);
    const fetchEnabled = useAnalysisStore((s) => s.fetchEnabled);
    useEffect(() => { fetchEnabled(); }, [fetchEnabled]);
    const [machineId, setMachineId] = useState(ALL_MACHINES);

    return (
        <div className="min-h-screen text-gray-300 overflow-x-hidden pb-24">
            <header className="sticky top-0 z-40 bg-[#0a0a0a]/80 backdrop-blur-md border-b border-gray-800/80">
                <div className="max-w-[1920px] mx-auto px-4 py-4 flex items-center justify-between flex-wrap gap-4">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={onBack}
                            className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
                            aria-label={t('analysisPage.back')}
                        >
                            <ChevronLeft size={24} />
                        </button>
                        <div className="flex items-center gap-3">
                            <div className="p-2 bg-red-500/20 rounded-lg">
                                <ShieldAlert size={24} className="text-red-400" />
                            </div>
                            <div>
                                <h1 className="text-xl font-bold text-white">{t('analysisPage.title')}</h1>
                                <p className="text-sm text-gray-500">{t('analysisPage.subtitle')}</p>
                            </div>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        {enabled === true && <MachineSelect allowAll value={machineId} onChange={setMachineId} className="px-3 py-2 lv-inset border lv-border rounded-lg text-sm text-gray-200" />}
                        {onOpenSettings && (
                            <button
                                type="button"
                                onClick={onOpenSettings}
                                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-700 hover:bg-gray-800 text-sm text-gray-300 transition-colors"
                            >
                                <Settings size={16} />
                                {t('analysisPage.settings')}
                            </button>
                        )}
                    </div>
                </div>
            </header>

            <div className="p-4 md:p-6 max-w-[1920px] mx-auto">
                {enabled === false ? (
                    <div className="text-center py-12 bg-theme-tertiary rounded-lg border border-theme-border">
                        <ShieldAlert size={48} className="mx-auto mb-4 text-gray-500" />
                        <p className="text-gray-400 mb-2">{t('analysisPage.disabledTitle')}</p>
                        <p className="text-sm text-gray-500">
                            {onOpenSettings ? t('analysisPage.disabledHintAdmin') : t('analysisPage.disabledHint')}
                        </p>
                    </div>
                ) : enabled === true && (
                    <ErrorFilesCard
                        machineId={machineId}
                        onOpenFile={onOpenFile}
                        onNavigateToAnalysis={onOpenSettings}
                    />
                )}
            </div>
        </div>
    );
};

export default AnalysisPage;
