/**
 * Administration > Security > Users (/settings/security, "Utilisateurs" sub-tab)
 *
 * List of the LogviewR accounts (admin only). Each account is one row with aligned columns:
 * identity on the left, then creation date, last login, last IP and the delete action.
 * Rendered inside the outer Section of SettingsPage.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AlertCircle, Loader2, RefreshCw, ShieldOff, Trash2, Users } from 'lucide-react';
import { api } from '../api/client';
import { useNotificationStore } from '../stores/notificationStore';
import { useUserAuthStore, type User } from '../stores/userAuthStore';
import { SettingsCard } from './settings/SettingsUi';

/** Columns shared by the header row and the user rows (large screens). */
const ROW_GRID = 'lg:grid lg:grid-cols-[minmax(0,1fr)_7rem_11rem_9rem_5rem] lg:items-center gap-x-4';

/** Turn a network or API error into a readable message (socket and timeout errors get their own text). */
function describeError(err: any, fallback: string, t: TFunction): string {
    if (err?.message) {
        if (err.message.includes('socket') || err.message.includes('ended') || err.message.includes('ECONNRESET')) {
            return t('admin.general.users.connectionError');
        }
        if (err.message.includes('timeout') || err.message.includes('TIMEOUT')) {
            return t('admin.general.users.timeoutError');
        }
        return err.error?.message || err.message;
    }
    return err?.error?.message || fallback;
}

/** Up to two initials for the avatar placeholder. */
function getInitials(username: string): string {
    if (!username) return 'U';
    return username
        .split(' ')
        .map(n => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2) || 'U';
}

export const UsersManagementSection: React.FC = () => {
    const { t, i18n } = useTranslation();
    const { user: currentUser } = useUserAuthStore();
    const dateLocale = i18n.language?.startsWith('fr') ? 'fr-FR' : 'en-US';
    const [users, setUsers] = useState<User[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchUsers = useCallback(async () => {
        setIsLoading(true);
        setError(null);
        try {
            const response = await api.get<User[]>('/api/users');
            if (response.success && response.result) {
                setUsers(response.result);
            } else {
                setError(response.error?.message || t('admin.general.users.loadError'));
            }
        } catch (err: any) {
            setError(describeError(err, t('admin.general.users.loadError'), t));
        } finally {
            setIsLoading(false);
        }
    }, [t]);

    useEffect(() => {
        if (currentUser?.role === 'admin') {
            fetchUsers();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentUser]);

    const handleDelete = async (userId: number) => {
        if (!confirm(t('admin.general.users.deleteConfirm'))) {
            return;
        }
        try {
            const response = await api.delete(`/api/users/${userId}`);
            if (response.success) {
                await fetchUsers();
            } else {
                alert(response.error?.message || t('admin.general.users.deleteError'));
            }
        } catch (err: any) {
            alert(describeError(err, t('admin.general.users.deleteError'), t));
        }
    };

    const handleTwoFactorReset = async (user: User) => {
        if (!confirm(t('admin.general.users.twoFactorResetConfirm', { username: user.username }))) return;
        const response = await api.delete(`/api/two-factor/users/${user.id}`);
        useNotificationStore.getState().addAction(
            response.success
                ? t('admin.general.users.twoFactorResetDone', { username: user.username })
                : response.error?.message ?? t('admin.general.users.connectionError'),
            response.success
        );
        if (response.success) await fetchUsers();
    };

    const formatLastLogin = (value: string) => {
        const d = new Date(value);
        return `${d.toLocaleDateString(dateLocale, { day: '2-digit', month: 'short', year: 'numeric' })} ${d.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })}`;
    };

    const refreshButton = (
        <button
            type="button"
            onClick={fetchUsers}
            disabled={isLoading}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-700 text-xs text-gray-300 hover:text-white hover:border-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
            <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
            <span>{t('security.refresh')}</span>
        </button>
    );

    return (
        <SettingsCard
            icon={Users}
            color="bg-purple-500/15 text-purple-400"
            title={t('security.subTabs.users')}
            actions={refreshButton}
        >
            {error && (
                <p className="flex items-start gap-2 py-3.5 text-sm text-red-400">
                    <AlertCircle size={16} className="mt-0.5 shrink-0" />
                    {error}
                </p>
            )}

            {isLoading ? (
                <div className="flex items-center gap-2 py-6 text-sm text-gray-400">
                    <Loader2 size={18} className="animate-spin" />
                    <span>{t('admin.general.users.loading')}</span>
                </div>
            ) : users.length === 0 ? (
                !error && (
                    <div className="flex items-center gap-2 py-6 text-sm text-gray-500">
                        <Users size={16} className="shrink-0" />
                        {t('admin.general.users.noUsersFound')}
                    </div>
                )
            ) : (
                <>
                    {/* Column titles (large screens only) */}
                    <div className={`hidden ${ROW_GRID} py-2 text-[11px] font-medium uppercase tracking-wide text-gray-500`}>
                        <span />
                        <span>{t('admin.general.users.createdAt')}</span>
                        <span>{t('admin.general.users.lastLogin')}</span>
                        <span>{t('admin.general.users.ip')}</span>
                        <span />
                    </div>
                    {users.map((user) => (
                        <div key={user.id} className={`flex flex-wrap items-center ${ROW_GRID} gap-y-2 py-3`}>
                            {/* Identity */}
                            <div className="flex items-center gap-3 min-w-0 flex-1 lg:flex-none">
                                {user.avatar ? (
                                    <img src={user.avatar} alt={user.username} className="w-9 h-9 rounded-full object-cover border border-gray-700 shrink-0" />
                                ) : (
                                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-semibold text-xs border border-gray-700 shrink-0">
                                        {getInitials(user.username)}
                                    </div>
                                )}
                                <div className="min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm font-medium text-white truncate">{user.username}</span>
                                        {user.role === 'admin' && (
                                            <span className="px-1.5 py-0.5 rounded bg-purple-500/15 border border-purple-500/30 text-[11px] text-purple-300 whitespace-nowrap">
                                                {t('admin.general.users.admin')}
                                            </span>
                                        )}
                                        {user.totp && (
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[11px] text-emerald-300 whitespace-nowrap">
                                                {t('admin.general.users.twoFactor')}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-gray-500 truncate">{user.email}</p>
                                </div>
                            </div>

                            {/* Created */}
                            <span className="text-xs text-gray-400 tabular-nums">
                                <span className="lg:hidden text-gray-500">{t('admin.general.users.createdAt')} </span>
                                {new Date(user.createdAt).toLocaleDateString(dateLocale)}
                            </span>

                            {/* Last login */}
                            <span className="text-xs text-gray-400 tabular-nums">
                                {user.lastLogin && <span className="lg:hidden text-gray-500">{t('admin.general.users.lastLogin')}: </span>}
                                {user.lastLogin ? formatLastLogin(user.lastLogin) : <span className="hidden lg:inline text-gray-600">-</span>}
                            </span>

                            {/* Last IP */}
                            <span className="text-xs font-mono text-gray-400 truncate">
                                {user.lastLoginIp && <span className="lg:hidden font-sans text-gray-500">{t('admin.general.users.ip')}: </span>}
                                {user.lastLoginIp || <span className="hidden lg:inline text-gray-600">-</span>}
                            </span>

                            {/* Actions */}
                            <div className="flex justify-end">
                                {user.totp && user.id !== currentUser?.id && (
                                    <button
                                        type="button"
                                        onClick={() => handleTwoFactorReset(user)}
                                        className="p-2 rounded-lg text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 transition-colors"
                                        title={t('admin.general.users.twoFactorReset')}
                                        aria-label={`${t('admin.general.users.twoFactorReset')} ${user.username}`}
                                    >
                                        <ShieldOff size={16} />
                                    </button>
                                )}
                                {user.id !== currentUser?.id && (
                                    <button
                                        type="button"
                                        onClick={() => handleDelete(user.id)}
                                        className="p-2 rounded-lg text-red-400 hover:text-red-300 hover:bg-red-500/10 transition-colors"
                                        title={t('admin.general.users.delete')}
                                        aria-label={`${t('admin.general.users.delete')} ${user.username}`}
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </>
            )}
        </SettingsCard>
    );
};
