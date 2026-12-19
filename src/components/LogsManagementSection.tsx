/**
 * Logs Management Section
 *
 * Administration > Security > Journaux: activity log viewer (admin only).
 * Layout follows /settings/analysis: one outer Section, two topic cards side by side
 * (display options, maintenance) with controls in the fixed right column, then a
 * full-width card holding the event list.
 */

import { dateLocale } from '../utils/dateLocale';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Filter, RefreshCw, AlertCircle, Info, AlertTriangle, Trash2, Loader2, SlidersHorizontal, Wrench, ListChecks } from 'lucide-react';
import { api } from '../api/client';
import { useUserAuthStore } from '../stores/userAuthStore';
import { Section } from './SettingsSection';
import { SettingsCard, SettingRow, FIELD_CLASS } from './settings/SettingsUi';
import type { ActivityLog } from '../types';

type LevelFilter = 'all' | 'info' | 'warning' | 'error';

const LIMIT_OPTIONS = [50, 100, 200, 500];

/** Colors of one event row, by level. */
const LEVEL_LOOK: Record<string, { row: string; text: string }> = {
    error: { row: 'bg-red-950/40 border-red-500 border-r border-t border-b border-red-700/60 hover:bg-red-950/50', text: 'text-red-300' },
    warning: { row: 'bg-yellow-950/40 border-yellow-500 border-r border-t border-b border-yellow-700/60 hover:bg-yellow-950/50', text: 'text-yellow-300' },
    info: { row: 'bg-blue-950/30 border-blue-500 border-r border-t border-b border-blue-700/40 hover:bg-blue-950/40', text: 'text-blue-300' }
};

export const LogsManagementSection: React.FC = () => {
    const { t } = useTranslation();
    const { user: currentUser } = useUserAuthStore();
    const [logs, setLogs] = useState<ActivityLog[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isDeleting, setIsDeleting] = useState(false);
    const [filter, setFilter] = useState<LevelFilter>('all');
    const [limit, setLimit] = useState(50);

    useEffect(() => {
        if (currentUser?.role === 'admin') {
            fetchLogs();
        }
    }, [currentUser, filter, limit]);

    const fetchLogs = async () => {
        setIsLoading(true);
        try {
            const params = new URLSearchParams({
                limit: limit.toString()
            });
            if (filter !== 'all') {
                params.append('level', filter);
            }

            const response = await api.get<{ logs: ActivityLog[]; total: number }>(`/api/logs?${params}`);
            if (response.success && response.result) {
                setLogs(response.result.logs);
            }
        } catch (err) {
            console.error('Failed to fetch logs:', err);
        } finally {
            setIsLoading(false);
        }
    };

    const getLevelIcon = (level: string) => {
        switch (level) {
            case 'error':
                return <AlertCircle size={14} className="text-red-400 shrink-0 mt-0.5" />;
            case 'warning':
                return <AlertTriangle size={14} className="text-yellow-400 shrink-0 mt-0.5" />;
            default:
                return <Info size={14} className="text-blue-400 shrink-0 mt-0.5" />;
        }
    };

    const formatAction = (action: string) => {
        return action.replaceAll('.', ' ').replaceAll(/\b\w/g, l => l.toUpperCase());
    };

    const formatDate = (timestamp: string) => {
        const date = new Date(timestamp);
        return date.toLocaleString(dateLocale(), {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const handleDeleteAll = async () => {
        if (!confirm(t('security.activityLog.deleteConfirm', 'Êtes-vous sûr de vouloir supprimer tous les logs ? Cette action est irréversible.'))) {
            return;
        }

        setIsDeleting(true);
        try {
            const response = await api.delete<{ deletedCount: number }>('/api/logs');
            if (response.success && response.result) {
                setLogs([]);
                alert(t('security.activityLog.deleteDone', 'Tous les logs ont été supprimés ({{count}} entrées)', { count: response.result.deletedCount }));
            } else {
                throw new Error(response.error?.message || t('security.activityLog.deleteFailed', 'Échec de la suppression'));
            }
        } catch (error) {
            alert(error instanceof Error ? error.message : t('security.activityLog.deleteError', 'Erreur lors de la suppression des logs'));
        } finally {
            setIsDeleting(false);
        }
    };

    const title = t('security.activityLog.title', 'Journal des événements');

    if (currentUser?.role !== 'admin') {
        return (
            <Section title={title} icon={Filter} iconColor="cyan">
                <div className="text-center py-8 text-gray-500">
                    <AlertCircle size={32} className="mx-auto mb-2" />
                    <p>{t('security.activityLog.adminRequired', 'Accès administrateur requis')}</p>
                </div>
            </Section>
        );
    }

    const refreshButton = (
        <button
            type="button"
            onClick={fetchLogs}
            disabled={isLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-gray-700 text-gray-300 hover:text-white hover:border-gray-600 hover:bg-white/5 transition-colors disabled:opacity-50"
        >
            <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
            {t('security.activityLog.refresh', 'Actualiser')}
        </button>
    );

    let listContent: React.ReactNode;
    if (isLoading) {
        listContent = (
            <div className="flex items-center justify-center py-16">
                <RefreshCw size={32} className="text-gray-400 animate-spin" />
            </div>
        );
    } else if (logs.length === 0) {
        listContent = (
            <div className="text-center py-8 text-gray-500">
                <Info size={32} className="mx-auto mb-2" />
                <p>{t('security.activityLog.empty', 'Aucun log trouvé')}</p>
            </div>
        );
    } else {
        listContent = (
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
                {logs.map((log) => {
                    const look = LEVEL_LOOK[log.level] ?? LEVEL_LOOK.info;
                    return (
                        <div key={log.id} className={`p-3 rounded-lg border-l-4 transition-colors ${look.row}`}>
                            <div className="flex items-start gap-2">
                                {getLevelIcon(log.level)}
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className={`text-sm font-medium ${look.text}`}>
                                            {formatAction(log.action)}
                                        </span>
                                        {log.username && (
                                            <span className="text-xs text-gray-400">
                                                {t('security.activityLog.byUser', 'par {{user}}', { user: log.username })}
                                            </span>
                                        )}
                                        {log.pluginId && (
                                            <span className="text-xs px-2 py-0.5 bg-blue-500/20 text-blue-400 rounded">
                                                {log.pluginId}
                                            </span>
                                        )}
                                    </div>
                                    {log.resource && (
                                        <p className="text-xs text-gray-500 mt-1">
                                            {log.resource}
                                            {log.resourceId && ` (${log.resourceId})`}
                                        </p>
                                    )}
                                    <p className="text-xs text-gray-500 mt-1">
                                        {formatDate(log.timestamp)}
                                        {log.ipAddress && ` • ${log.ipAddress}`}
                                    </p>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    }

    return (
        <Section title={title} icon={Filter} iconColor="cyan">
            <div className="space-y-5">
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                    {/* Display options */}
                    <SettingsCard
                        icon={SlidersHorizontal}
                        color="bg-cyan-500/15 text-cyan-400"
                        title={t('security.activityLog.displayTitle', 'Affichage')}
                        description={t('security.activityLog.displayDesc', 'Choisissez les événements à afficher dans la liste.')}
                    >
                        <SettingRow
                            label={t('security.activityLog.levelLabel', 'Niveau')}
                            help={t('security.activityLog.levelHelp', 'Ne montrer que les événements de ce niveau.')}
                            htmlFor="activity-log-level"
                        >
                            <select
                                id="activity-log-level"
                                value={filter}
                                onChange={(e) => setFilter(e.target.value as LevelFilter)}
                                className={`w-48 ${FIELD_CLASS}`}
                            >
                                <option value="all">{t('security.activityLog.levelAll', 'Tous')}</option>
                                <option value="info">{t('security.activityLog.levelInfo', 'Info')}</option>
                                <option value="warning">{t('security.activityLog.levelWarning', 'Avertissement')}</option>
                                <option value="error">{t('security.activityLog.levelError', 'Erreur')}</option>
                            </select>
                        </SettingRow>
                        <SettingRow
                            label={t('security.activityLog.limitLabel', 'Nombre d\'entrées')}
                            help={t('security.activityLog.limitHelp', 'Les événements les plus récents sont affichés en premier.')}
                            htmlFor="activity-log-limit"
                        >
                            <select
                                id="activity-log-limit"
                                value={limit}
                                onChange={(e) => setLimit(Number(e.target.value))}
                                className={`w-48 ${FIELD_CLASS}`}
                            >
                                {LIMIT_OPTIONS.map((n) => (
                                    <option key={n} value={n}>{n}</option>
                                ))}
                            </select>
                        </SettingRow>
                    </SettingsCard>

                    {/* Maintenance */}
                    <SettingsCard
                        icon={Wrench}
                        color="bg-red-500/15 text-red-400"
                        title={t('security.activityLog.maintenanceTitle', 'Maintenance')}
                        description={t('security.activityLog.maintenanceDesc', 'Actions sur le journal stocké en base.')}
                    >
                        <SettingRow
                            label={t('security.activityLog.deleteAll', 'Effacer tous les logs')}
                            help={t('security.activityLog.deleteAllHelp', 'Supprime définitivement tout le journal des événements.')}
                        >
                            <button
                                type="button"
                                onClick={handleDeleteAll}
                                disabled={isDeleting || logs.length === 0}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-red-600 hover:bg-red-700 rounded-lg text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isDeleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                                {t('security.activityLog.deleteAll', 'Effacer tous les logs')}
                            </button>
                        </SettingRow>
                    </SettingsCard>
                </div>

                {/* Event list */}
                <SettingsCard
                    icon={ListChecks}
                    color="bg-blue-500/15 text-blue-400"
                    title={t('security.activityLog.eventsTitle', 'Événements')}
                    description={t('security.activityLog.eventsCount', '{{count}} entrée(s) affichée(s)', { count: logs.length })}
                    actions={refreshButton}
                >
                    <div className="py-4">{listContent}</div>
                </SettingsCard>
            </div>
        </Section>
    );
};
