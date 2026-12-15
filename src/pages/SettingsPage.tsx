import React, { useEffect, useState, useCallback } from 'react';
import {
  Settings,
  Shield,
  Database,
  Globe,
  Users,
  Share2,
  Lightbulb,
  FileText,
  Plug,
  Info,
  BarChart3,
  Bell,
  Bot
} from 'lucide-react';
import { api } from '../api/client';
import { useUserAuthStore } from '../stores/userAuthStore';
import { GeneralSection } from '../components/GeneralSection';
import { ExporterSection } from '../components/ExporterSection';
import { PluginsManagementSection } from '../components/PluginsManagementSection';
import { LogsManagementSection } from '../components/LogsManagementSection';
import { RegexManagementSection } from '../components/RegexManagementSection';
import { SecuritySection } from '../components/SecuritySection';
import { ThemeSection } from '../components/ThemeSection';
import { McpSection } from '../components/McpSection';
import { AnalysisSettingsSection } from '../components/AnalysisSettingsSection';
import { NotificationsSection } from '../components/NotificationsSection';
import { DatabaseSection } from '../components/DatabaseSection';
import { InfoSettingsSection } from '../components/InfoSettingsSection';
import { UsersManagementSection } from '../components/UsersManagementSection';
import { Section } from '../components/SettingsSection';
import { UserMenu, Clock } from '../components/ui';
import { HeaderLogo } from '../components/layout/HeaderLogo';
import { ActivePluginIcons } from '../components/layout/ActivePluginIcons';
import { SubTabBar } from '../components/settings/SettingsUi';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';

export interface SettingsPageProps {
  onBack: () => void;
  mode?: 'administration';
  /** Legacy `debug` is mapped to `info` via toAdminTab */
  initialAdminTab?: 'general' | 'users' | 'plugins' | 'security' | 'exporter' | 'theme' | 'info' | 'analysis' | 'notifications' | 'database' | 'debug';
  initialSecuritySubTab?: 'users' | 'protection' | 'network' | 'logs';
  onNavigateToPage?: (page: 'plugins' | 'users' | 'fail2ban') => void;
  onUsersClick?: () => void;
  onSettingsClick?: () => void;
  onAdminClick?: () => void;
  onProfileClick?: () => void;
  onLogout?: () => void;
  /** Header plugin icon click: open that plugin's page */
  onPluginClick?: (pluginId: string) => void;
}

type AdminTab = 'general' | 'plugins' | 'security' | 'exporter' | 'theme' | 'info' | 'database' | 'analysis' | 'notifications' | 'mcp';

const ADMIN_TAB_IDS = new Set<string>(['general', 'plugins', 'analysis', 'notifications', 'theme', 'security', 'exporter', 'database', 'info', 'mcp']);

function toAdminTab(value: string | null | undefined): AdminTab {
  if (!value) return 'general';
  if (value === 'regex') return 'plugins';
  if (value === 'debug') return 'info';
  if (value === 'banviewr') return 'plugins'; // 0.17.0 tab, now the BanviewR plugin
  if (ADMIN_TAB_IDS.has(value)) return value as AdminTab;
  return 'general';
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  onBack,
  mode,
  initialAdminTab = 'general',
  initialSecuritySubTab,
  onNavigateToPage,
  onUsersClick,
  onSettingsClick,
  onAdminClick,
  onProfileClick,
  onLogout,
  onPluginClick
}) => {
  const { t } = useTranslation();
  const settingsLocation = useLocation();
  const settingsSegments = settingsLocation.pathname.split('/');
  const urlTab = settingsSegments[2]; // /settings/security → 'security'
  const urlSubtab = settingsSegments[3]; // /settings/security/users → 'users'
  // Plugin options to open: /settings/plugins/banviewr, or the old /settings/banviewr tab
  const openPluginId = urlTab === 'banviewr' ? 'banviewr' : (urlTab === 'plugins' && urlSubtab) || null;
  const navigateRouter = useNavigate();
  const { user: currentUser } = useUserAuthStore();
  // Check sessionStorage on mount in case initialAdminTab wasn't passed correctly
  const storedAdminTab = sessionStorage.getItem('adminTab');
  const resolvedTab = urlTab || storedAdminTab || initialAdminTab;
  const [activeAdminTab, setActiveAdminTabState] = useState<AdminTab>(() => toAdminTab(resolvedTab));
  const setActiveAdminTab = useCallback((newTab: AdminTab) => {
    setActiveAdminTabState(newTab);
    navigateRouter(`/settings/${newTab}`);
  }, [navigateRouter]);
  const [pluginSubTab, setPluginSubTab]     = useState<'plugins' | 'regex'>(urlTab === 'regex' ? 'regex' : 'plugins');
  const [regexCount, setRegexCount]         = useState<number | null>(null);
  useEffect(() => {
    api.get<Record<string, Record<string, unknown>>>('/api/log-viewer/custom-regexes')
      .then(res => {
        if (res.result) {
          const count = Object.values(res.result).reduce((sum, files) => sum + Object.keys(files).length, 0);
          setRegexCount(count);
        }
      })
      .catch(() => {});
  }, []);
  const [infoSubTab, setInfoSubTab]         = useState<'logviewr' | 'applogs'>('logviewr');
  type SecuritySubTab = 'users' | 'protection' | 'network' | 'logs';
  const VALID_SECURITY_SUBTABS = new Set<SecuritySubTab>(['users', 'protection', 'network', 'logs']);
  const resolvedSubtab: SecuritySubTab = (urlSubtab && VALID_SECURITY_SUBTABS.has(urlSubtab as SecuritySubTab))
    ? urlSubtab as SecuritySubTab
    : (initialSecuritySubTab ?? 'users');
  const [securitySubTab, setSecuritySubTabState] = useState<SecuritySubTab>(resolvedSubtab);
  const setSecuritySubTab = useCallback((st: SecuritySubTab) => {
    setSecuritySubTabState(st);
    navigateRouter(`/settings/security/${st}`);
  }, [navigateRouter]);

  // Update activeAdminTab when initialAdminTab changes (e.g., from navigation)
  // Also check sessionStorage on mount
  useEffect(() => {
    const tabFromStorage = sessionStorage.getItem('adminTab');
    if (tabFromStorage) {
      setActiveAdminTab(toAdminTab(tabFromStorage));
      sessionStorage.removeItem('adminTab'); // Clear after reading
    } else if (initialAdminTab && initialAdminTab !== 'general') {
      setActiveAdminTab(toAdminTab(initialAdminTab));
    }
  }, [initialAdminTab]);



 
 

  const adminTabs: { id: AdminTab; label: string; icon: React.ElementType; color: string }[] = [
    { id: 'general', label: t('admin.tabs.general'), icon: Settings, color: 'blue' },
    { id: 'plugins', label: t('admin.tabs.plugins'), icon: Plug, color: 'emerald' },
    { id: 'analysis', label: t('admin.tabs.analysis'), icon: BarChart3, color: 'cyan' },
    { id: 'notifications', label: t('admin.tabs.notifications'), icon: Bell, color: 'amber' },
    { id: 'theme', label: t('admin.tabs.theme'), icon: Lightbulb, color: 'yellow' },
    { id: 'security', label: t('admin.tabs.security'), icon: Shield, color: 'red' },
    { id: 'exporter', label: t('admin.tabs.exporter'), icon: Share2, color: 'amber' },
    { id: 'database', label: t('admin.tabs.database'), icon: Database, color: 'purple' },
    { id: 'mcp', label: t('admin.tabs.mcp'), icon: Bot, color: 'violet' },
    { id: 'info', label: t('admin.tabs.info'), icon: Info, color: 'teal' }
  ];

  return (
    <div className="min-h-screen bg-theme-primary text-theme-primary">
      {/* Header: same size and layout as the main header (logo left, page title, clock + user menu right) */}
      <header className="sticky top-0 z-40 flex items-center justify-between px-4 py-2 bg-theme-header border-b border-theme gap-3" style={{ backdropFilter: 'var(--backdrop-blur)' }}>
        <div className="flex items-center gap-3 min-w-0">
          <HeaderLogo onClick={onBack} />
          <div className="min-w-0 leading-tight">
            <h1 className="text-base font-bold text-theme-primary truncate">
              {mode === 'administration' ? t('settings.administration') : t('settings.title')}
            </h1>
            <p className="text-xs text-theme-secondary truncate">
              {t('settings.appManagement')}
            </p>
          </div>
        </div>
        <ActivePluginIcons onPluginClick={onPluginClick} />
        <div className="flex items-center gap-2">
          <Clock />
          {currentUser && (
            <UserMenu
              user={currentUser}
              onSettingsClick={onSettingsClick}
              onAdminClick={onAdminClick}
              onProfileClick={onProfileClick}
              onUsersClick={onUsersClick}
              onLogout={onLogout}
            />
          )}
        </div>
      </header>

      <main className="max-w-[1920px] mx-auto px-4 py-6 pb-24">
        {/* Tabs */}
        {mode === 'administration' ? (
          <div className="flex items-center gap-2 mb-6 overflow-x-auto pb-2">
            {adminTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeAdminTab === tab.id;
              const colorClasses: Record<string, { active: string; inactive: string; icon: string }> = {
                blue: {
                  active: 'bg-blue-500/20 border-blue-500/50 text-blue-400',
                  inactive: 'border-gray-700 text-gray-400 hover:border-blue-500/50 hover:text-blue-400',
                  icon: 'text-blue-400'
                },
                purple: {
                  active: 'bg-purple-500/20 border-purple-500/50 text-purple-400',
                  inactive: 'border-gray-700 text-gray-400 hover:border-purple-500/50 hover:text-purple-400',
                  icon: 'text-purple-400'
                },
                emerald: {
                  active: 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400',
                  inactive: 'border-gray-700 text-gray-400 hover:border-emerald-500/50 hover:text-emerald-400',
                  icon: 'text-emerald-400'
                },
                cyan: {
                  active: 'bg-cyan-500/20 border-cyan-500/50 text-cyan-400',
                  inactive: 'border-gray-700 text-gray-400 hover:border-cyan-500/50 hover:text-cyan-400',
                  icon: 'text-cyan-400'
                },
                red: {
                  active: 'bg-red-500/20 border-red-500/50 text-red-400',
                  inactive: 'border-gray-700 text-gray-400 hover:border-red-500/50 hover:text-red-400',
                  icon: 'text-red-400'
                },
                amber: {
                  active: 'bg-amber-500/20 border-amber-500/50 text-amber-400',
                  inactive: 'border-gray-700 text-gray-400 hover:border-amber-500/50 hover:text-amber-400',
                  icon: 'text-amber-400'
                },
                yellow: {
                  active: 'bg-yellow-500/20 border-yellow-500/50 text-yellow-400',
                  inactive: 'border-gray-700 text-gray-400 hover:border-yellow-500/50 hover:text-yellow-400',
                  icon: 'text-yellow-400'
                },
                violet: {
                  active: 'bg-violet-500/20 border-violet-500/50 text-violet-300',
                  inactive: 'border-gray-700 text-gray-400 hover:border-violet-500/50 hover:text-violet-300',
                  icon: 'text-violet-300'
                },
                teal: {
                  active: 'bg-teal-500/20 border-teal-500/50 text-teal-300',
                  inactive: 'border-gray-700 text-gray-400 hover:border-teal-500/50 hover:text-teal-300',
                  icon: 'text-teal-300'
                }
              };
              const colors = colorClasses[tab.color] || colorClasses.blue;
              
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveAdminTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-all whitespace-nowrap ${
                    isActive
                      ? `${colors.active} shadow-lg shadow-${tab.color}-500/20`
                      : `bg-theme-secondary ${colors.inactive}`
                  }`}
                >
                  <Icon size={16} className={isActive ? 'text-white' : 'text-gray-400'} />
                  <span className="text-sm font-medium">{tab.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-2 mb-6 overflow-x-auto pb-2">
           
          </div>
        )}


        {/* Administration Mode Content */}
        {mode === 'administration' && (
          <>
            <div style={{ display: activeAdminTab === 'general' ? '' : 'none' }}>
              <GeneralSection />
            </div>

            {activeAdminTab === 'theme' && (
              <div className="space-y-6">
                <ThemeSection />
              </div>
            )}


            {/* Plugins Management Section */}
            {activeAdminTab === 'plugins' && (
              <div className="space-y-4">
                {/* Sub-tab bar */}
                <SubTabBar
                  tabs={[
                    { id: 'plugins' as const, label: t('plugins.pageTitle') },
                    { id: 'regex' as const, label: 'Regex', count: regexCount, countClass: 'bg-purple-500/20 text-purple-300 font-mono' },
                  ]}
                  active={pluginSubTab}
                  onChange={setPluginSubTab}
                  activeClass="bg-blue-500/15 border-blue-500/40 text-blue-400"
                />

                {pluginSubTab === 'plugins' && <PluginsManagementSection initialExpandedId={openPluginId} />}
                {pluginSubTab === 'regex'   && <RegexManagementSection />}
              </div>
            )}
          

            {/* Security Section */}
            {activeAdminTab === 'security' && (
              <div className="space-y-4">
                {/* Sub-tab bar */}
                <SubTabBar
                  tabs={[
                    { id: 'users' as const,      label: t('security.subTabs.users'),      icon: Users,    activeClass: 'bg-purple-500/20 text-purple-300 border-purple-500/40' },
                    { id: 'protection' as const, label: t('security.subTabs.protection'), icon: Shield,   activeClass: 'bg-red-500/20 text-red-300 border-red-500/40' },
                    { id: 'network' as const,    label: t('security.subTabs.network'),    icon: Globe,    activeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40' },
                    { id: 'logs' as const,       label: t('security.subTabs.logs'),       icon: FileText, activeClass: 'bg-blue-500/20 text-blue-300 border-blue-500/40' },
                  ]}
                  active={securitySubTab}
                  onChange={setSecuritySubTab}
                />

                {/* Utilisateurs */}
                {securitySubTab === 'users' && currentUser?.role === 'admin' && (
                  <div className="space-y-6">
                    <Section title={t('admin.general.userManagement')} icon={Users} iconColor="purple">
                      <UsersManagementSection />
                    </Section>
                    <SecuritySection view="auth" />
                  </div>
                )}
                {securitySubTab === 'users' && currentUser?.role !== 'admin' && (
                  <p className="text-sm text-gray-500 py-4">{t('security.adminRequired')}</p>
                )}

                {/* Protection */}
                {securitySubTab === 'protection' && <SecuritySection view="protection" />}

                {/* Réseau */}
                {securitySubTab === 'network' && <SecuritySection view="network" />}

                {/* Journaux */}
                {securitySubTab === 'logs' && <LogsManagementSection />}
              </div>
            )}

            {/* Exporter Section */}
            {activeAdminTab === 'exporter' && (
              <ExporterSection />
            )}

            {/* Database Management Section */}
            {activeAdminTab === 'database' && (
              <DatabaseSection onNavigateToPage={onNavigateToPage} />
            )}

            {/* Info Section (includes Debug as a sub-category) */}
            {activeAdminTab === 'info' && (
              <InfoSettingsSection subTab={infoSubTab} onSubTabChange={setInfoSubTab} />
            )}

            {/* Analysis Section */}
            {activeAdminTab === 'analysis' && <AnalysisSettingsSection />}

            {/* Notifications Section */}
            {activeAdminTab === 'notifications' && <NotificationsSection />}

            {/* MCP Section */}
            {activeAdminTab === 'mcp' && <McpSection />}

          </>
        )}

 
      </main>
    </div>
  );
};

export default SettingsPage;