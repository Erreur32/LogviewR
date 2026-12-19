/**
 * Users Management Page (/users, admin only)
 *
 * Layout follows the Administration screens (src/components/settings/SettingsUi.tsx):
 * page header with back button, then the current account in two topic cards
 * (identity, account details) and the list of all accounts in one full-width card,
 * one row per user with the delete action in the fixed right column.
 */

import { dateLocale } from '../utils/dateLocale';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Trash2, Shield, User as UserIcon, Users, Mail, Calendar, Clock, CheckCircle, XCircle, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { useUserAuthStore, type User } from '../stores/userAuthStore';
import { Badge } from '../components/ui/Badge';
import { SettingRow, SettingsCard } from '../components/settings/SettingsUi';

interface UsersPageProps {
    onBack: () => void;
}

const formatDate = (dateString?: string): string => {
    if (!dateString) return '-';
    try { return new Date(dateString).toLocaleString(dateLocale(), { dateStyle: 'short', timeStyle: 'short' }); }
    catch { return '-'; }
};

const ROLE_LABEL_KEYS: Record<string, string> = {
    admin: 'header.userMenu.roleAdmin',
    user: 'header.userMenu.roleUser'
};

const getRoleBadgeVariant = (role: string): 'success' | 'info' | 'warning' | 'default' =>
    role === 'admin' ? 'info' : role === 'user' ? 'success' : 'default';

const RoleBadge: React.FC<{ role: string }> = ({ role }) => {
    const { t } = useTranslation();
    return <Badge variant={getRoleBadgeVariant(role)} size="sm">{t(ROLE_LABEL_KEYS[role] ?? 'header.userMenu.roleViewer')}</Badge>;
};

/** Round avatar: picture when the user has one, otherwise the first two letters of the name. */
const Avatar: React.FC<{ user: User; size?: 'md' | 'lg' }> = ({ user, size = 'md' }) => {
    const dim = size === 'lg' ? 'w-14 h-14 text-lg' : 'w-10 h-10 text-sm';
    if (user.avatar) {
        return <img src={user.avatar} alt={user.username} className={`${dim} rounded-full object-cover border border-gray-700 shrink-0`} />;
    }
    return (
        <div className={`${dim} rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white font-bold shrink-0`}>
            {(user.username || 'U').slice(0, 2).toUpperCase()}
        </div>
    );
};

/** Read-only value shown in the right column of a SettingRow. */
const ReadOnlyValue: React.FC<{ value: string; icon?: React.ElementType; mono?: boolean }> = ({ value, icon: Icon, mono }) => (
    <span className={`flex items-center gap-1.5 min-w-0 text-sm text-gray-300 ${mono ? 'font-mono' : ''}`}>
        {Icon && <Icon size={14} className="text-gray-500 shrink-0" />}
        <span className="truncate" title={value}>{value}</span>
    </span>
);

export const UsersPage: React.FC<UsersPageProps> = ({ onBack }) => {
    const { t } = useTranslation();
    const { user: currentUser } = useUserAuthStore();
    const [users, setUsers] = useState<User[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (currentUser?.role === 'admin') {
            fetchUsers();
        }
    }, [currentUser]);

    const fetchUsers = async () => {
        setIsLoading(true);
        setError(null);
        try {
            const response = await api.get<User[]>('/api/users');
            if (response.success && response.result) {
                setUsers(response.result);
            } else {
                const errorMsg = response.error?.message || t('admin.usersPage.loadError');
                setError(errorMsg);
            }
        } catch (err: any) {
            // Handle network/socket errors
            let errorMessage = t('admin.usersPage.loadError');
            
            if (err.message) {
                if (err.message.includes('socket') || err.message.includes('ended') || err.message.includes('ECONNRESET')) {
                    errorMessage = t('admin.usersPage.connectionError');
                } else if (err.message.includes('timeout') || err.message.includes('TIMEOUT')) {
                    errorMessage = t('admin.usersPage.timeoutError');
                } else if (err.error?.message) {
                    errorMessage = err.error.message;
                } else {
                    errorMessage = err.message;
                }
            } else if (err.error?.message) {
                errorMessage = err.error.message;
            }
            
            setError(errorMessage);
        } finally {
            setIsLoading(false);
        }
    };

    const handleDelete = async (userId: number) => {
        if (!confirm(t('admin.usersPage.deleteConfirm'))) {
            return;
        }

        try {
            const response = await api.delete(`/api/users/${userId}`);
            if (response.success) {
                await fetchUsers();
            } else {
                const errorMsg = response.error?.message || t('admin.usersPage.deleteError');
                alert(errorMsg);
            }
        } catch (err: any) {
            // Handle network/socket errors
            let errorMessage = t('admin.usersPage.deleteError');
            
            if (err.message) {
                if (err.message.includes('socket') || err.message.includes('ended') || err.message.includes('ECONNRESET')) {
                    errorMessage = t('admin.usersPage.connectionError');
                } else if (err.message.includes('timeout') || err.message.includes('TIMEOUT')) {
                    errorMessage = t('admin.usersPage.timeoutError');
                } else if (err.error?.message) {
                    errorMessage = err.error.message;
                } else {
                    errorMessage = err.message;
                }
            } else if (err.error?.message) {
                errorMessage = err.error.message;
            }
            
            alert(errorMessage);
        }
    };

    if (currentUser?.role !== 'admin') {
        return (
            <div className="min-h-screen bg-[#050505] text-gray-300 flex items-center justify-center">
                <div className="text-center">
                    <Shield size={48} className="mx-auto text-gray-600 mb-4" />
                    <p className="text-gray-400">{t('admin.usersPage.adminRequired')}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#050505] text-gray-300">
            <div className="max-w-7xl mx-auto p-6 space-y-5">
                {/* Page header: back button, title, refresh */}
                <div className="flex items-center gap-4">
                    <button
                        onClick={onBack}
                        className="p-2 hover:bg-[#1a1a1a] rounded transition-colors"
                    >
                        <ArrowLeft size={20} />
                    </button>
                    <h1 className="text-2xl font-semibold flex-1 min-w-0 truncate">{t('admin.usersPage.title')}</h1>
                    <button
                        type="button"
                        onClick={fetchUsers}
                        disabled={isLoading}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-700 text-xs text-gray-300 hover:bg-[#161b22] hover:text-white transition-colors disabled:opacity-50"
                    >
                        <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                        {t('admin.usersPage.refresh')}
                    </button>
                </div>

                {/* Current user: identity + account details */}
                {currentUser && (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                        <SettingsCard
                            icon={UserIcon}
                            color="bg-cyan-500/15 text-cyan-400"
                            title={t('admin.usersPage.myAccount')}
                            description={t('admin.usersPage.myAccountHelp')}
                        >
                            <div className="flex items-center gap-4 py-3.5">
                                <Avatar user={currentUser} size="lg" />
                                <div className="min-w-0">
                                    <div className="font-semibold text-gray-100 text-base truncate">{currentUser.username}</div>
                                    <RoleBadge role={currentUser.role} />
                                </div>
                            </div>
                            <SettingRow label={t('admin.general.profile.email')}>
                                <ReadOnlyValue icon={Mail} value={currentUser.email || '-'} />
                            </SettingRow>
                            <SettingRow label={t('admin.general.users.createdAt')}>
                                <ReadOnlyValue icon={Calendar} value={formatDate(currentUser.createdAt)} />
                            </SettingRow>
                            <SettingRow label={t('admin.general.users.lastLogin')}>
                                <ReadOnlyValue icon={Clock} value={formatDate(currentUser.lastLogin)} />
                            </SettingRow>
                        </SettingsCard>

                        <SettingsCard
                            icon={Shield}
                            color="bg-violet-500/15 text-violet-400"
                            title={t('admin.usersPage.accountInfo')}
                            description={t('admin.usersPage.accountInfoHelp')}
                        >
                            <SettingRow label="ID">
                                <ReadOnlyValue value={`#${currentUser.id}`} mono />
                            </SettingRow>
                            <SettingRow label={t('admin.usersPage.role')}>
                                <RoleBadge role={currentUser.role} />
                            </SettingRow>
                            <SettingRow label={t('admin.usersPage.status')}>
                                {currentUser.enabled
                                    ? <span className="flex items-center gap-1.5 text-sm text-emerald-400"><CheckCircle size={14} />{t('admin.usersPage.statusActive')}</span>
                                    : <span className="flex items-center gap-1.5 text-sm text-red-400"><XCircle size={14} />{t('admin.usersPage.statusDisabled')}</span>
                                }
                            </SettingRow>
                            {currentUser.lastLoginIp && (
                                <SettingRow label={t('admin.usersPage.lastIp')}>
                                    <ReadOnlyValue value={currentUser.lastLoginIp} mono />
                                </SettingRow>
                            )}
                        </SettingsCard>
                    </div>
                )}

                {/* All accounts */}
                <SettingsCard
                    icon={Users}
                    color="bg-emerald-500/15 text-emerald-400"
                    title={t('admin.usersPage.listTitle')}
                    description={t('admin.usersPage.listHelp')}
                    actions={!isLoading && <span className="px-2 py-0.5 rounded-full bg-gray-800 text-xs text-gray-300 tabular-nums">{users.length}</span>}
                >
                    {error && (
                        <p className="flex items-center gap-1.5 py-3 text-xs text-red-400"><XCircle size={14} className="shrink-0" />{error}</p>
                    )}
                    {isLoading && (
                        <div className="flex items-center justify-center gap-2 py-8 text-sm text-gray-500">
                            <Loader2 size={16} className="animate-spin" />
                            {t('admin.usersPage.loading')}
                        </div>
                    )}
                    {!isLoading && !error && users.length === 0 && (
                        <p className="py-8 text-center text-sm text-gray-500">{t('admin.general.users.noUsersFound')}</p>
                    )}
                    {!isLoading && users.map((user) => (
                        <div key={user.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] sm:grid-cols-[auto_minmax(0,1fr)_12rem] items-center gap-x-4 py-3.5">
                            <Avatar user={user} />
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-medium text-gray-100 truncate">{user.username}</span>
                                    {user.role === 'admin' && (
                                        <span className="px-2 py-0.5 bg-blue-900/30 border border-blue-700 rounded text-[11px] text-blue-400">
                                            {t('admin.general.users.admin')}
                                        </span>
                                    )}
                                    {user.id === currentUser?.id && (
                                        <span className="px-2 py-0.5 bg-cyan-900/30 border border-cyan-800 rounded text-[11px] text-cyan-400">
                                            {t('admin.usersPage.you')}
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-gray-500 mt-0.5 truncate">
                                    {user.email}
                                    <span className="text-gray-700"> &middot; </span>
                                    {t('admin.usersPage.createdOn', { date: new Date(user.createdAt).toLocaleDateString() })}
                                </p>
                            </div>
                            <div className="flex justify-end">
                                {user.id !== currentUser?.id && (
                                    <button
                                        onClick={() => handleDelete(user.id)}
                                        className="p-2 hover:bg-red-900/20 rounded-lg text-red-400 hover:text-red-300 transition-colors"
                                        title={t('admin.general.users.delete')}
                                        aria-label={t('admin.general.users.delete')}
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </SettingsCard>
            </div>
        </div>
    );
};
