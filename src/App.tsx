import React, { useEffect, useState, Suspense, lazy, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Header, Footer, type PageType } from './components/layout';
import {
  Card,
  BarChart,
  DevicesList,
  HistoryLog,
  LogHistoryCard,
  DashboardSearchCard,
  LargestFilesCard,
  QuickPluginStatsCard
} from './components/widgets';
import { ActionButton, UnsupportedFeature } from './components/ui';
import { UserLoginModal, UserRegistrationModal } from './components/modals';
import { BanviewrMigration } from './components/BanviewrMigration';

// ── URL-based navigation (React Router) ─────────────────────────────────────

/** Map PageType to URL path */
function pageToPath(page: PageType, pluginId?: string): string {
    switch (page) {
        case 'fail2ban':       return '/fail2ban';
        case 'banviewr':       return '/banviewr';
        case 'log-viewer':     return pluginId ? `/log/${pluginId}` : '/log';
        case 'settings':       return '/settings';
        case 'log-analytics': return '/log-analytics';
        case 'analysis':       return '/analysis';
        case 'plugins':        return '/plugins';
        case 'users':          return '/users';
        case 'logs':           return '/logs';
        case 'log-viewer-test': return '/log-test';
        case 'profile':        return '/profile';
        default:               return '/';
    }
}

/** Derive PageType from URL pathname. Order matters — specific prefixes must come before generic ones. */
function pathToPage(pathname: string): PageType {
    if (pathname.startsWith('/fail2ban'))      return 'fail2ban';
    if (pathname.startsWith('/banviewr'))      return 'banviewr';
    if (pathname.startsWith('/log-analytics')) return 'log-analytics';
    if (pathname.startsWith('/analysis'))      return 'analysis';
    if (pathname.startsWith('/log-test'))      return 'log-viewer-test';
    if (pathname.startsWith('/log'))           return 'log-viewer';
    if (pathname.startsWith('/settings'))      return 'settings';
    if (pathname.startsWith('/plugins'))       return 'plugins';
    if (pathname.startsWith('/users'))         return 'users';
    if (pathname.startsWith('/logs'))          return 'logs';
    if (pathname.startsWith('/profile'))       return 'profile';
    return 'dashboard';
}

// Lazy load pages for code splitting
// Use default exports when available, otherwise use named exports
const LogAnalyticsPage = lazy(() => import('./pages/LogAnalyticsPage').then(m => ({ default: m.LogAnalyticsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const PluginsPage = lazy(() => import('./pages/PluginsPage').then(m => ({ default: m.PluginsPage })));
const UsersPage = lazy(() => import('./pages/UsersPage').then(m => ({ default: m.UsersPage })));
const LogsPage = lazy(() => import('./pages/LogsPage').then(m => ({ default: m.LogsPage })));
const LogViewerTestPage = lazy(() => import('./pages/LogViewerTestPage').then(m => ({ default: m.LogViewerTestPage })));
const LogViewerPage = lazy(() => import('./pages/LogViewerPage').then(m => ({ default: m.LogViewerPage })));
const Fail2banPage = lazy(() => import('./pages/Fail2banPage').then(m => ({ default: m.Fail2banPage })));
const BanviewrPage = lazy(() => import('./pages/BanviewrPage').then(m => ({ default: m.BanviewrPage })));
const AnalysisPage = lazy(() => import('./pages/AnalysisPage').then(m => ({ default: m.AnalysisPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(m => ({ default: m.ProfilePage })));
import { fetchEnvironmentInfo } from './constants/version';
import { startTabTimer, dispatchTabLoaded } from './utils/tabTimer';
import {
  useUserAuthStore,
  useConnectionStore,
  useHistoryStore
} from './stores';
import { api } from './api/client';
import { usePluginStore } from './stores/pluginStore';
import { useUpdateStore } from './stores/updateStore';
import {
  Settings,
  FileText,
} from 'lucide-react';
import { initTheme } from './utils/themeManager';
import type { SettingsPageProps } from './pages/SettingsPage';
import type { LogFileInfo } from './types/logViewer';
import { usePolling } from './hooks/usePolling';
import { POLLING_INTERVALS } from './utils/constants';
import { useBackgroundAnimation } from './hooks/useBackgroundAnimation';
import { useAnimationParameters, AnimationParametersContext } from './hooks/useAnimationParameters';
import { AnimatedBackground } from './components/AnimatedBackground';

// Loading component for lazy-loaded pages
const PageLoader = () => (
  <div className="flex items-center justify-center min-h-[400px]">
    <div className="text-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
      <p className="text-gray-400 text-sm">Chargement...</p>
    </div>
  </div>
);

const App: React.FC = () => {
  const { t } = useTranslation();
  // User authentication (JWT)
  const { isAuthenticated: isUserAuthenticated, isLoading: userAuthLoading, checkAuth: checkUserAuth, logout: userLogout, user } = useUserAuthStore();

  // Background animation (for full-animation theme and AnimatedBackground)
  const { variant: bgVariant, theme: themeId, fullAnimationId, prefersReducedMotion, animationSpeed } = useBackgroundAnimation();
  // Context: params for the *selected* animation (so ThemeSection shows cycle params for "Toutes" or that animation's params)
  const animationParameters = useAnimationParameters(fullAnimationId === 'off' ? 'animation.80.particle-waves' : fullAnimationId);
  // Params for the *displayed* animation: when cycling ("Toutes"), bgVariant changes so we need that animation's stored params
  const effectiveParamsId = bgVariant === 'off' ? 'animation.80.particle-waves' : bgVariant;
  const animationParametersForBackground = useAnimationParameters(effectiveParamsId);
  // When the user has one animation selected (not "Toutes"), use the SAME params for display as for editing, so sliders update in real time
  const backgroundParams =
    fullAnimationId !== 'off' && fullAnimationId === effectiveParamsId
      ? animationParameters.parameters
      : animationParametersForBackground.parameters;
  
  // Plugin store
  const { plugins, pluginStats, fetchPlugins, fetchAllStats } = usePluginStore();

  // Tab load timer — tracks whether a timed navigation is pending dispatch
  const timedNavRef = useRef(false);

  // React Router hooks
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Derive navigation state from URL
  const currentPage: PageType = useMemo(() => pathToPage(location.pathname), [location.pathname]);
  // /fail2ban is served by BanviewR once the old Fail2ban plugin is off (BanviewR manages fail2ban);
  // /banviewr stays as an alias, the only way in while both plugins run
  const pluginsLoaded = plugins.length > 0;
  const fail2banPluginOn = plugins.some((p) => p.id === 'fail2ban' && p.enabled);
  const effectivePage: PageType = currentPage === 'banviewr' || (currentPage === 'fail2ban' && !fail2banPluginOn)
    ? 'banviewr'
    : currentPage;
  useEffect(() => {
    if (!pluginsLoaded || fail2banPluginOn || !location.pathname.startsWith('/banviewr')) return;
    navigate(`/fail2ban${location.pathname.slice('/banviewr'.length)}${location.search}`, { replace: true });
  }, [pluginsLoaded, fail2banPluginOn, location.pathname, location.search, navigate]);
  const selectedPluginId: string | null = useMemo(() => {
      if (!location.pathname.startsWith('/log/')) return null;
      const id = location.pathname.split('/')[2];
      return id || null;
  }, [location.pathname]);
  const defaultLogFile: string | null = searchParams.get('file');

  // Local state
  const [hasUsers, setHasUsers] = useState<boolean | null>(null);
  const [checkingUsers, setCheckingUsers] = useState(true);
  const [pluginHeaderData, setPluginHeaderData] = useState<{
    pluginId: string;
    pluginName: string;
    availableFiles: LogFileInfo[];
    selectedFilePath?: string;
    onFileSelect: (filePath: string, logType: string) => void;
    filters?: import('./types/logViewer').LogFilters;
    onFiltersChange?: (filters: Partial<import('./types/logViewer').LogFilters>) => void;
    logType?: string;
    osType?: string;
    isFollowing?: boolean;
    isConnected?: boolean;
    viewMode?: 'parsed' | 'raw';
    onRefresh?: () => void;
    onToggleFollow?: () => void;
    onToggleViewMode?: () => void;
    logDateRange?: { min?: Date; max?: Date };
    liveMode?: 'off' | 'live' | 'auto';
    onStop?: () => void;
    onToggleLive?: () => void;
    onToggleAutoRefresh?: (intervalMs: number) => void;
    autoRefreshIntervalMs?: number;
  } | null>(null);

  // Check if users exist on mount
  useEffect(() => {
    let retryCount = 0;
    const maxRetries = 10;
    const retryDelay = 2000; // 2 seconds
    
    const checkUsers = async () => {
      try {
        const response = await api.get<{ hasUsers: boolean; userCount: number }>('/api/users/check');
        if (response.success && response.result) {
          setHasUsers(response.result.hasUsers);
          setCheckingUsers(false);
        } else {
          // If backend is not ready yet, retry
          if (retryCount < maxRetries) {
            retryCount++;
            setTimeout(checkUsers, retryDelay);
          } else {
            // After max retries, default to showing login (backend might be down)
            setHasUsers(true);
            setCheckingUsers(false);
          }
        }
      } catch (error: any) {
        // If connection refused (backend not ready), retry
        if (error?.status === 503 || error?.error?.code === 'CONNECTION_REFUSED') {
          if (retryCount < maxRetries) {
            retryCount++;
            setTimeout(checkUsers, retryDelay);
          } else {
            // After max retries, default to showing login
            setHasUsers(true);
            setCheckingUsers(false);
          }
        } else {
          // Other errors: default to showing login
          setHasUsers(true);
          setCheckingUsers(false);
        }
      }
    };
    
    checkUsers();
  }, []);

  // Check user auth on mount
  useEffect(() => {
    checkUserAuth();

    // Listen for theme changes to force re-render
    const handleThemeChange = () => {
      // Force component re-render when theme changes
      void 0; // no-op — React Router location changes trigger re-render
    };

    window.addEventListener('themechange', handleThemeChange);
    window.addEventListener('themeupdate', handleThemeChange);

    // Show re-login modal when session expires mid-session
    const handleSessionExpired = () => {
      userLogout();
    };
    window.addEventListener('auth:session-expired', handleSessionExpired);


    return () => {
      window.removeEventListener('themechange', handleThemeChange);
      window.removeEventListener('themeupdate', handleThemeChange);
      window.removeEventListener('auth:session-expired', handleSessionExpired);
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount

  // Load custom theme colors when user becomes authenticated
  useEffect(() => {
    if (isUserAuthenticated) {
      // Call initTheme to load custom colors from server
      initTheme().catch(err => {
        // Silently fail - default theme colors will be used
        if (import.meta.env.DEV) {
          console.debug('[Theme] Failed to load custom colors after auth:', err);
        }
      });
      // Version label + container name: authenticated route since v0.17.8
      void fetchEnvironmentInfo();
    }
  }, [isUserAuthenticated]);

  // Update check store
  const { loadConfig, checkForUpdates, updateInfo } = useUpdateStore();

  // Dismissable update banner: dismissed version stored in localStorage
  const [bannerDismissed, setBannerDismissed] = useState<string | null>(
    () => localStorage.getItem('logviewr-dismissed-version')
  );
  const showUpdateBanner =
    isUserAuthenticated &&
    updateInfo?.updateAvailable === true &&
    updateInfo?.latestVersion !== bannerDismissed;

  const dismissBanner = () => {
    const v = updateInfo?.latestVersion ?? '';
    localStorage.setItem('logviewr-dismissed-version', v);
    setBannerDismissed(v);
  };

  // Fetch plugins and stats when authenticated
  useEffect(() => {
    if (isUserAuthenticated) {
      fetchPlugins();
      fetchAllStats();

      // Load update check config and check for updates if enabled
      loadConfig().then(() => {
        const { updateConfig } = useUpdateStore.getState();
        if (updateConfig?.enabled) {
          checkForUpdates();
        }
      });

      // Default page redirect — only when on root URL (no deep link)
      if (location.pathname === '/') {
        api.get<{ defaultPage?: string; defaultPluginId?: string; defaultLogFile?: string; defaultFail2banTab?: string }>(
          '/api/system/general'
        ).then(response => {
          if (!response.success || !response.result) return;
          const { defaultPage, defaultPluginId, defaultLogFile: dlf, defaultFail2banTab: dft } = response.result;
          if (defaultPage === 'log-viewer' && defaultPluginId) {
            const url = dlf
              ? `/log/${defaultPluginId}?file=${encodeURIComponent(dlf)}`
              : `/log/${defaultPluginId}`;
            navigate(url, { replace: true });
          } else if (defaultPage === 'fail2ban') {
            navigate(dft ? `/fail2ban/${dft}` : '/fail2ban', { replace: true });
          } else if (defaultPage && defaultPage !== 'dashboard') {
            navigate(pageToPath(defaultPage as PageType), { replace: true });
          }
        }).catch(() => { /* keep dashboard on error */ });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isUserAuthenticated]);

  // Polling for stats using usePolling hook
  usePolling(() => {
    if (isUserAuthenticated) {
      fetchAllStats();
    }
  }, {
    enabled: isUserAuthenticated,
    interval: POLLING_INTERVALS.dashboard,
    immediate: false // Already fetched in useEffect above
  });

  // Periodic update check based on configured frequency
  const { updateConfig } = useUpdateStore();
  usePolling(() => {
    if (isUserAuthenticated) checkForUpdates();
  }, {
    enabled: isUserAuthenticated && (updateConfig?.enabled ?? false),
    interval: (updateConfig?.frequency ?? 24) * 3600 * 1000,
    immediate: false,
  });



  const handleLogout = () => {
    userLogout();
    navigate('/', { replace: true });
  };

  const handlePageChange = (page: PageType) => {
    startTabTimer();
    timedNavRef.current = true;
    if (page === 'log-viewer') {
      const storedPluginId = sessionStorage.getItem('selectedPluginId');
      if (storedPluginId) {
        navigate(`/log/${storedPluginId}`);
        return;
      }
    } else {
      sessionStorage.removeItem('selectedPluginId');
    }
    navigate(page === 'banviewr' && !fail2banPluginOn ? '/fail2ban' : pageToPath(page));
  };

  /** Header plugin icons: fail2ban pages for Fail2ban / BanviewR, the log viewer for log sources */
  const openPluginPage = (pluginId: string) => {
    if (pluginId === 'fail2ban' || pluginId === 'banviewr') handlePageChange(pluginId);
    else navigate(`/log/${pluginId}`);
  };

  // Dispatch tab-loaded after page render (covers non-fail2ban pages)
  useEffect(() => {
    if (!timedNavRef.current) return;
    timedNavRef.current = false;
    const id = requestAnimationFrame(() => dispatchTabLoaded());
    return () => cancelAnimationFrame(id);
  }, [currentPage]);

  const handleHomeClick = () => {
    handlePageChange('dashboard');
  };

  const handleSettingsClick = () => {
    navigate('/settings');
  };

  const handleAdminClick = () => {
    sessionStorage.setItem('adminMode', 'true');
    navigate('/settings');
  };

  const handleProfileClick = () => {
    navigate('/profile');
  };

  // Handle users click (navigate to users page)
  const handleUsersClick = () => {
    navigate('/users');
  };


  // Show loading state while checking authentication or users
  if (userAuthLoading || checkingUsers) {
    return (
      <div className="min-h-screen bg-theme-primary flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-gray-400">Chargement...</p>
        </div>
      </div>
    );
  }

  // Show registration modal if no users exist and not authenticated
  if (!isUserAuthenticated && hasUsers === false) {
    return (
      <div className="min-h-screen bg-theme-primary">
        <UserRegistrationModal 
          isOpen={true} 
          onClose={() => {}} 
          onSuccess={() => {
            // After registration, user will be auto-logged in
            setHasUsers(true);
          }}
        />
      </div>
    );
  }

  // Show user login modal if users exist but not authenticated
  if (!isUserAuthenticated && hasUsers === true) {
    return (
      <div className="min-h-screen bg-theme-primary">
        <UserLoginModal 
          isOpen={true} 
          onClose={() => {}} 
          onSuccess={() => {
            // Plugins will be fetched after user login
          }}
        />
      </div>
    );
  }


  // When animation is active on dark/glass/nightly, use semi-transparent main background so the animation shows through
  const isBlackThemeWithActiveAnimation =
    (themeId === 'dark' || themeId === 'glass' || themeId === 'nightly') && bgVariant !== 'off';
  const mainContentBgClass = isBlackThemeWithActiveAnimation
    ? 'min-h-screen pb-20 bg-black/20 text-theme-primary font-sans selection:bg-accent-primary/30'
    : 'min-h-screen pb-20 bg-theme-primary text-theme-primary font-sans selection:bg-accent-primary/30';
  // Fullscreen variant: h-screen + overflow-hidden, no pb-20 (for fixed-layout pages like Fail2ban)
  const mainContentBgClassFull = isBlackThemeWithActiveAnimation
    ? 'h-full bg-black/20 text-theme-primary font-sans selection:bg-accent-primary/30'
    : 'h-full bg-theme-primary text-theme-primary font-sans selection:bg-accent-primary/30';

  // Helper: wrap content with animated background and animation params provider (ThemeSection needs the provider)
  // fullscreen=true: uses h-screen overflow-hidden — prevents window scroll on fixed-layout pages
  const wrapWithBackground = (content: React.ReactNode, fullscreen = false) => (
    <AnimationParametersContext.Provider value={animationParameters}>
      <div className={`relative ${fullscreen ? 'h-screen overflow-hidden' : 'min-h-screen'}`}>
        <AnimatedBackground
          variant={bgVariant}
          disabled={prefersReducedMotion}
          animationSpeed={animationSpeed}
          animationParameters={backgroundParams}
        />
        <div className={`relative z-0 ${fullscreen ? mainContentBgClassFull : mainContentBgClass}`}>
          {content}
        </div>
        <BanviewrMigration />
      </div>
    </AnimationParametersContext.Provider>
  );

  // Helper component to render page with footer
  const renderPageWithFooter = (pageContent: React.ReactNode) => (
    <>
      <Suspense fallback={<PageLoader />}>
        {pageContent}
      </Suspense>
      <Footer
        currentPage={currentPage}
        onPageChange={handlePageChange}
        onLogout={handleLogout}
        userRole={user?.role}
        selectedPluginId={selectedPluginId}
      />
    </>
  );

  // Main header shared by the Log analytics and Analysis pages
  const renderMainHeader = (pageType: PageType) => (
    <Header
      pageType={pageType}
      user={user || undefined}
      onHomeClick={handleHomeClick}
      onSettingsClick={handleSettingsClick}
      onAdminClick={handleAdminClick}
      onProfileClick={handleProfileClick}
      onUsersClick={handleUsersClick}
      onLogout={handleLogout}
      onPluginClick={openPluginPage}
      updateBanner={{ show: showUpdateBanner, currentVersion: updateInfo?.currentVersion, latestVersion: updateInfo?.latestVersion, releaseSummary: updateInfo?.releaseSummary, onDismiss: dismissBanner }}
    />
  );

  // Render LogAnalytics page
  if (currentPage === 'log-analytics') {
    return wrapWithBackground(renderPageWithFooter(
      <>
        {renderMainHeader('log-analytics')}
        <LogAnalyticsPage onBack={() => navigate('/')} />
      </>
    ));
  }

  // Render Analysis page (log analysis, moved out of the dashboard in v0.18.7)
  if (currentPage === 'analysis') {
    return wrapWithBackground(renderPageWithFooter(
      <>
        {renderMainHeader('analysis')}
        <AnalysisPage
          onBack={() => navigate('/')}
          onOpenFile={(pluginId, filePath) => navigate(`/log/${pluginId}?file=${encodeURIComponent(filePath)}`)}
          onOpenSettings={user?.role === 'admin' ? () => {
            sessionStorage.setItem('adminMode', 'true');
            sessionStorage.setItem('adminTab', 'analysis');
            navigate('/settings');
          } : undefined}
        />
      </>
    ));
  }

  // Render Profile page
  if (currentPage === 'profile') {
    return wrapWithBackground(renderPageWithFooter(
      <ProfilePage
          onBack={() => navigate('/')}
          onLogout={handleLogout}
          onSettingsClick={handleSettingsClick}
          onAdminClick={handleAdminClick}
          onUsersClick={handleUsersClick}
        />
    ));
  }

  // Render Settings page
  if (currentPage === 'settings') {
    const showAdmin = sessionStorage.getItem('adminMode') === 'true' || false;
    const adminTab = sessionStorage.getItem('adminTab') as 'general' | 'users' | 'plugins' | 'security' | 'exporter' | 'theme' | 'debug' | 'info' | undefined;
    return wrapWithBackground(renderPageWithFooter(
      <SettingsPage
        onBack={() => navigate('/')}
        mode={showAdmin ? 'administration' : undefined}
        initialAdminTab={adminTab ?? 'general'}
        onNavigateToPage={(page) => navigate(pageToPath(page))}
        onUsersClick={handleUsersClick}
        onSettingsClick={handleSettingsClick}
        onAdminClick={handleAdminClick}
        onProfileClick={handleProfileClick}
        onLogout={handleLogout}
        onPluginClick={openPluginPage}
      />
    ));
  }

  // Render Plugins page
  if (currentPage === 'plugins') {
    return wrapWithBackground(renderPageWithFooter(
      <PluginsPage
        onBack={() => navigate('/')}
        onNavigateToSettings={() => {
          sessionStorage.setItem('adminMode', 'true');
          sessionStorage.setItem('adminTab', 'plugins');
          navigate('/settings');
        }}
      />
    ));
  }

  // Render Users page (admin only)
  if (currentPage === 'users') {
    return wrapWithBackground(renderPageWithFooter(
      <UsersPage onBack={() => navigate('/')} />
    ));
  }

  // Render Logs page (admin only)
  if (currentPage === 'logs') {
    return wrapWithBackground(renderPageWithFooter(
      <LogsPage onBack={() => navigate('/')} />
    ));
  }

  // Render Log Viewer Test page
  if (currentPage === 'log-viewer-test') {
    return wrapWithBackground(renderPageWithFooter(
      <Suspense fallback={<PageLoader />}>
        <LogViewerTestPage />
      </Suspense>
    ));
  }

  // Render Log Viewer page
  if (currentPage === 'log-viewer') {
    return wrapWithBackground(
      <div className="min-h-screen bg-theme-primary flex flex-col">
        <Header 
          pageType="log-viewer"
          user={user || undefined}
          onHomeClick={() => {
            setPluginHeaderData(null);
            navigate('/');
          }}
          onSettingsClick={handleSettingsClick}
          onAdminClick={handleAdminClick}
          onProfileClick={handleProfileClick}
          onUsersClick={handleUsersClick}
          onLogout={handleLogout}
          pluginId={pluginHeaderData?.pluginId}
          pluginName={pluginHeaderData?.pluginName}
          availableFiles={pluginHeaderData?.availableFiles}
          selectedFilePath={pluginHeaderData?.selectedFilePath}
          onFileSelect={pluginHeaderData?.onFileSelect}
          logType={pluginHeaderData?.logType}
          osType={pluginHeaderData?.osType}
          isConnected={pluginHeaderData?.isConnected}
          viewMode={pluginHeaderData?.viewMode}
          onRefresh={pluginHeaderData?.onRefresh}
          onToggleViewMode={pluginHeaderData?.onToggleViewMode}
          logDateRange={pluginHeaderData?.logDateRange}
          liveMode={pluginHeaderData?.liveMode}
          onStop={pluginHeaderData?.onStop}
          onToggleLive={pluginHeaderData?.onToggleLive}
          onToggleAutoRefresh={pluginHeaderData?.onToggleAutoRefresh}
          autoRefreshIntervalMs={pluginHeaderData?.autoRefreshIntervalMs}
          onPluginClick={(pluginId) => {
            setPluginHeaderData(null);
            navigate(`/log/${pluginId}`);
          }}
          updateBanner={{ show: showUpdateBanner, currentVersion: updateInfo?.currentVersion, latestVersion: updateInfo?.latestVersion, releaseSummary: updateInfo?.releaseSummary, onDismiss: dismissBanner }}
        />
        <main className="flex-1 overflow-auto">
          <Suspense fallback={<PageLoader />}>
            <LogViewerPage 
              pluginId={selectedPluginId || undefined}
              defaultLogFile={defaultLogFile || undefined}
              onBack={() => {
                setPluginHeaderData(null);
                navigate('/');
              }}
              onPluginDataChange={setPluginHeaderData}
            />
          </Suspense>
        </main>
        <Footer
          currentPage={currentPage}
          onPageChange={handlePageChange}
          onLogout={handleLogout}
          userRole={user?.role}
          selectedPluginId={selectedPluginId}
        />
      </div>
    );
  }

  // Render Fail2ban / BanviewR pages — full-screen flex column so sidebar fills remaining height
  if (currentPage === 'fail2ban' || currentPage === 'banviewr') {
    return wrapWithBackground(
      <div className="flex flex-col h-full">
        <Header
          pageType={effectivePage}
          user={user || undefined}
          onHomeClick={handleHomeClick}
          onSettingsClick={handleSettingsClick}
          onAdminClick={handleAdminClick}
          onProfileClick={handleProfileClick}
          onUsersClick={handleUsersClick}
          onLogout={handleLogout}
          onPluginClick={openPluginPage}
          updateBanner={{ show: showUpdateBanner, currentVersion: updateInfo?.currentVersion, latestVersion: updateInfo?.latestVersion, releaseSummary: updateInfo?.releaseSummary, onDismiss: dismissBanner }}
        />
        <div className="flex-1 overflow-hidden">
          <Suspense fallback={<PageLoader />}>
            {!pluginsLoaded && <PageLoader />}
            {pluginsLoaded && (effectivePage === 'banviewr'
              ? <BanviewrPage onBack={() => navigate('/')} />
              : <Fail2banPage onBack={() => navigate('/')} />)}
          </Suspense>
        </div>
        <Footer
          currentPage={effectivePage}
          onPageChange={handlePageChange}
          onLogout={handleLogout}
          userRole={user?.role}
          selectedPluginId={selectedPluginId}
        />
      </div>,
      true, // fullscreen: prevent window scroll (no pb-20)
    );
  }

  // Render Dashboard (default)
  if (currentPage === 'dashboard') {
    return wrapWithBackground(renderPageWithFooter(
      <>
        <Header
          pageType="dashboard"
          user={user || undefined}
          onHomeClick={handleHomeClick}
          onSettingsClick={handleSettingsClick}
          onAdminClick={handleAdminClick}
          onProfileClick={handleProfileClick}
          onUsersClick={handleUsersClick}
          onLogout={handleLogout}
          onPluginClick={openPluginPage}
          updateBanner={{ show: showUpdateBanner, currentVersion: updateInfo?.currentVersion, latestVersion: updateInfo?.latestVersion, releaseSummary: updateInfo?.releaseSummary, onDismiss: dismissBanner }}
        />
        <main className="p-4 md:p-6 max-w-[1920px] mx-auto">
          <div className="mb-8">
            <h1 className="text-2xl font-bold mb-2">{t('dashboard.pageTitle')}</h1>
            <p className="text-gray-400">{t('dashboard.pageSubtitle')}</p>
          </div>

          {/* Plugin Stats Cards */}
          {plugins.length === 0 ? (
            <div className="text-center py-12">
              <p className="text-gray-400 mb-4">{t('dashboard.loadingPlugins')}</p>
            </div>
          ) : (
            <>
              {/* Recherche globale dans tous les logs actifs */}
              <div className="mb-8">
                <DashboardSearchCard
                  onOpenFile={(pluginId, filePath, _logType) => {
                    navigate(`/log/${pluginId}?file=${encodeURIComponent(filePath)}`);
                  }}
                  osType={pluginHeaderData?.osType}
                  enabledPluginIds={[
                    ...plugins
                      .filter((p) => p.enabled && ['host-system', 'apache', 'npm', 'nginx'].includes(p.id))
                      .map((p) => p.id),
                    // f2b_events is no longer synced once the old plugin is off
                    ...(fail2banPluginOn ? ['fail2ban'] : []),
                  ]}
                />
              </div>

              {/* Accès rapide (favoris / récents), en second, après la recherche */}
              <div className="mb-8">
                <LogHistoryCard
                  onOpenLog={(entry) => {
                    navigate(`/log/${entry.pluginId}?file=${encodeURIComponent(entry.filePath)}`);
                  }}
                />
              </div>

              {/* Plus gros fichiers de logs (top 10, tous plugins) */}
              <div className="mb-8">
                <LargestFilesCard />
              </div>

              {/* Message si aucun plugin activé */}
              {plugins.filter(p => p.enabled && (p.id === 'host-system' || p.id === 'nginx' || p.id === 'apache' || p.id === 'npm')).length === 0 && (
                <div className="text-center py-12 bg-theme-tertiary rounded-lg border border-theme-border mb-8">
                  <FileText size={48} className="mx-auto mb-4 text-gray-500" />
                  <p className="text-gray-400 mb-2">{t('dashboard.noPluginEnabledTitle')}</p>
                  <p className="text-sm text-gray-500">{t('dashboard.noPluginEnabledHint')}</p>
                </div>
              )}


              {/* Statistiques rapides des plugins de logs (repliées par défaut) */}
              <QuickPluginStatsCard />
            </>
          )}
        </main>
      </>
    ));
  }

  // Default return - fallback to dashboard if currentPage is invalid
  console.warn('[App] Invalid currentPage, falling back to dashboard:', currentPage);
  return wrapWithBackground(renderPageWithFooter(
    <>
      <Header 
        pageType="dashboard"
        user={user || undefined}
        onSettingsClick={handleSettingsClick}
        onAdminClick={handleAdminClick}
        onProfileClick={handleProfileClick}
        onUsersClick={handleUsersClick}
        onLogout={handleLogout}
        updateBanner={{ show: showUpdateBanner, currentVersion: updateInfo?.currentVersion, latestVersion: updateInfo?.latestVersion, releaseSummary: updateInfo?.releaseSummary, onDismiss: dismissBanner }}
      />
      <main className="p-4 md:p-6 max-w-[1920px] mx-auto">
        <div className="text-center py-12">
          <h1 className="text-2xl font-bold mb-4">{t('dashboard.pageTitle')}</h1>
          <p className="text-gray-400">{t('dashboard.pageSubtitle')}</p>
        </div>
      </main>
    </>
  ));
};

export default App;