/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { Component, useCallback, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, RefreshCw, ShieldAlert } from 'lucide-react';
import type { AuthUser, PosTransferItem, StoreSettings, UserRole } from './types';
import { apiFetch, setAuthToken, setOnUnauthorized } from './lib/api';
import { resolveBrandColors } from './lib/theme';
import { ToastProvider } from './components/UiPrimitives';
import { AuthPortal } from './components/AuthPortal';
import { StoreMapsProvider } from './components/GoogleMapsWidgets';
import { IntroAnimation } from './components/IntroAnimation';
import { LayoutShell, SIDEBAR_ITEMS, type NavKey } from './components/LayoutShell';
import { AdminDashboard } from './pages/AdminDashboard';
import { PosBilling } from './pages/PosBilling';
import { WeightCalculatorPage } from './pages/WeightCalculatorPage';
import { ProductsPage } from './pages/ProductsPage';
import { OffersPage } from './pages/OffersPage';
import { InventoryPage } from './pages/InventoryPage';
import { OrdersPage } from './pages/OrdersPage';
import { OrderVerificationPage } from './pages/OrderVerificationPage';
import { CustomersPage } from './pages/CustomersPage';
import { WaterSupplyPage } from './pages/WaterSupplyPage';
import { PrintServicesPage } from './pages/PrintServicesPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ReportsPage } from './pages/ReportsPage';
import { StaffManagementPage } from './pages/StaffManagementPage';
import { SettingsPage } from './pages/SettingsPage';
import { CustomerPortal } from './pages/CustomerPortal';
import { DeliveryPortal } from './pages/DeliveryPortal';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Captured by error UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F7F7F8] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E4E4E7] rounded-3xl p-6 text-center space-y-3 shadow-sm">
            <div className="w-11 h-11 rounded-full bg-red-50 text-[#B91C1C] flex items-center justify-center mx-auto">
              <AlertCircle className="w-5 h-5" />
            </div>
            <h1 className="font-display text-base font-bold text-[#252525]">Something went wrong</h1>
            <p className="text-xs text-[#71717A] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 h-9 px-5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface ParsedRoute {
  portal: UserRole;
  isDashboard: boolean;
  isStorefrontRoot: boolean;
  isLoginPage: boolean;
}

function parseAppRoute(pathname: string): ParsedRoute {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  switch (clean) {
    case '/':
      return { portal: 'customer', isDashboard: false, isStorefrontRoot: true, isLoginPage: false };
    case '/customer':
    case '/customer/login':
      return { portal: 'customer', isDashboard: false, isStorefrontRoot: false, isLoginPage: true };
    case '/customer/dashboard':
      return { portal: 'customer', isDashboard: true, isStorefrontRoot: false, isLoginPage: false };
    case '/admin':
    case '/admin/login':
      return { portal: 'admin', isDashboard: false, isStorefrontRoot: false, isLoginPage: true };
    case '/admin/dashboard':
      return { portal: 'admin', isDashboard: true, isStorefrontRoot: false, isLoginPage: false };
    case '/staff':
    case '/staff/login':
      return { portal: 'staff', isDashboard: false, isStorefrontRoot: false, isLoginPage: true };
    case '/staff/dashboard':
      return { portal: 'staff', isDashboard: true, isStorefrontRoot: false, isLoginPage: false };
    case '/delivery':
    case '/delivery/login':
      return { portal: 'delivery', isDashboard: false, isStorefrontRoot: false, isLoginPage: true };
    case '/delivery/dashboard':
      return { portal: 'delivery', isDashboard: true, isStorefrontRoot: false, isLoginPage: false };
    default:
      return { portal: 'customer', isDashboard: false, isStorefrontRoot: true, isLoginPage: false };
  }
}

function getDefaultNav(user: AuthUser): NavKey {
  if (user.role === 'admin' || user.permissions.pos) {
    return 'pos';
  }
  const firstAllowed = SIDEBAR_ITEMS.find((item) => item.visible(user));
  return firstAllowed ? firstAllowed.key : 'dashboard';
}

function applyAppearanceToDocument(settings: Partial<StoreSettings> | null) {
  if (typeof document === 'undefined') return;
  const themeMode = settings?.appearance?.theme_mode || 'light';
  document.documentElement.classList.toggle('dark', themeMode === 'dark');
  const { primary, secondary } = resolveBrandColors(settings?.appearance);
  document.documentElement.style.setProperty('--brand-primary', primary);
  document.documentElement.style.setProperty('--brand-secondary', secondary);
}

function AppContent() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [publicSettings, setPublicSettings] = useState<Partial<StoreSettings> | null>(null);
  const [routePath, setRoutePath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [activeNav, setActiveNavState] = useState<NavKey>(() => {
    try {
      if (typeof window !== 'undefined') {
        const saved = sessionStorage.getItem('dhanam_active_nav');
        if (saved) return saved as NavKey;
      }
    } catch {
      // Ignore storage access restrictions
    }
    return 'pos';
  });
  const [introDone, setIntroDone] = useState(false);
  const [publicSettingsLoaded, setPublicSettingsLoaded] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [authStatusLoaded, setAuthStatusLoaded] = useState(false);
  const [pendingCalculatorItem, setPendingCalculatorItem] = useState<PosTransferItem | null>(null);
  const [verifyOrderId, setVerifyOrderId] = useState<number | null>(null);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const setActiveNav = useCallback((nav: NavKey) => {
    setActiveNavState(nav);
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('dhanam_active_nav', nav);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const navigateToPath = useCallback((path: string, replace = false) => {
    if (typeof window !== 'undefined') {
      if (replace) {
        window.history.replaceState(null, '', path);
      } else {
        window.history.pushState(null, '', path);
      }
      setRoutePath(path);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoutePath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const loadPublicSettings = useCallback(async () => {
    try {
      const pub = await apiFetch<Partial<StoreSettings>>('/api/settings/public');
      setPublicSettings(pub);
      applyAppearanceToDocument(pub);
    } catch {
      // Non-fatal fallback
    } finally {
      setPublicSettingsLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadPublicSettings();
  }, [loadPublicSettings]);

  useEffect(() => {
    applyAppearanceToDocument(settings || publicSettings);
  }, [settings, publicSettings]);

  const handleClearSession = useCallback(
    (redirectRole?: UserRole) => {
      const roleToReturn = redirectRole || parseAppRoute(window.location.pathname).portal;
      setAuthToken(null);
      setUser(null);
      setSettings(null);
      setPendingCalculatorItem(null);
      setActiveNavState('dashboard');
      try {
        if (typeof window !== 'undefined') {
          sessionStorage.removeItem('dhanam_active_nav');
        }
      } catch {
        // Ignore storage errors
      }
      navigateToPath(`/${roleToReturn}/login`, true);
      loadPublicSettings();
    },
    [loadPublicSettings, navigateToPath]
  );

  useEffect(() => {
    setOnUnauthorized(() => handleClearSession());
    return () => setOnUnauthorized(null);
  }, [handleClearSession]);

  const loadSettings = useCallback(async (role: AuthUser['role']) => {
    try {
      if (role === 'admin' || role === 'staff') {
        const res = await apiFetch<{ settings: StoreSettings }>('/api/settings');
        setSettings(res.settings);
      } else {
        const pub = await apiFetch<Partial<StoreSettings>>('/api/settings/public');
        setSettings(pub as StoreSettings);
      }
    } catch {
      // Pages fall back gracefully to publicSettings
    }
  }, []);

  // Restore authenticated session seamlessly on page refresh via HttpOnly session cookie
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ user: AuthUser }>('/api/auth/me');
        if (!active || !res?.user) return;
        setUser(res.user);
        const currentParsed = parseAppRoute(window.location.pathname);
        if (currentParsed.isStorefrontRoot || currentParsed.isLoginPage) {
          navigateToPath(`/${res.user.role}/dashboard`, true);
        }
        if (res.user.role === 'admin' || res.user.role === 'staff') {
          let restoredNav: NavKey | null = null;
          try {
            const saved = sessionStorage.getItem('dhanam_active_nav') as NavKey | null;
            if (saved && SIDEBAR_ITEMS.some((i) => i.key === saved && i.visible(res.user))) {
              restoredNav = saved;
            }
          } catch {
            // Ignore storage errors
          }
          setActiveNav(restoredNav || getDefaultNav(res.user));
        }
        loadSettings(res.user.role);
      } catch {
        // Not signed in yet — AuthPortal will handle login
      } finally {
        if (active) setSessionChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadSettings, navigateToPath, setActiveNav]);

  const handleAuthenticated = useCallback(
    (authUser: AuthUser) => {
      setUser(authUser);
      setSessionChecked(true);
      if (authUser.role === 'admin' || authUser.role === 'staff') {
        setActiveNav(getDefaultNav(authUser));
      }
      navigateToPath(`/${authUser.role}/dashboard`, true);
      loadSettings(authUser.role);
    },
    [loadSettings, navigateToPath, setActiveNav]
  );

  const handleLogout = useCallback(async () => {
    const loggedOutRole = user?.role || 'customer';
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless of network response
    } finally {
      handleClearSession(loggedOutRole);
    }
  }, [user, handleClearSession]);

  const handleToggleVoice = useCallback(
    async (enabled: boolean) => {
      if (!user || (user.role !== 'admin' && !user.permissions.accessSettings) || !settings) return;
      try {
        const res = await apiFetch<{ settings: StoreSettings }>('/api/settings', {
          method: 'PUT',
          json: { ...settings, voice_notifications_enabled: enabled },
        });
        setSettings(res.settings);
      } catch {
        // Handled cleanly
      }
    },
    [user, settings]
  );

  const handleAddFromWeightCalculator = useCallback((item: PosTransferItem) => {
    setPendingCalculatorItem(item);
    setActiveNav('pos');
  }, []);

  const handleConsumeCalculatorItem = useCallback(() => {
    setPendingCalculatorItem(null);
  }, []);

  const parsedRoute = parseAppRoute(routePath);

  // Redirect authenticated users visiting '/' or any login page directly to their own authorized dashboard
  useEffect(() => {
    if (user && (parsedRoute.isStorefrontRoot || parsedRoute.isLoginPage)) {
      navigateToPath(`/${user.role}/dashboard`, true);
    }
  }, [user, parsedRoute.isStorefrontRoot, parsedRoute.isLoginPage, navigateToPath]);

  const storeTitle = settings?.store_name || publicSettings?.store_name || 'Dhanam Stores';
  const activeAppearance = settings?.appearance || publicSettings?.appearance;
  const introEnabled = activeAppearance?.intro_enabled !== false;
  const introReducedMotion = Boolean(activeAppearance?.intro_reduced_motion);
  const handleAuthStatusLoaded = useCallback(() => setAuthStatusLoaded(true), []);
  const handleIntroComplete = useCallback(() => setIntroDone(true), []);

  let content: ReactNode;

  if (!sessionChecked) {
    content = (
      <div className="min-h-screen bg-[#F7F7F8] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-8 h-8 rounded-full border-2 border-[#B91C1C] border-t-transparent animate-spin" />
          <p className="text-xs font-medium text-[#71717A]">Loading Dhanam Stores...</p>
        </div>
      </div>
    );
  } else if (!user && parsedRoute.isStorefrontRoot) {
    content = (
      <CustomerPortal
        user={null}
        settings={publicSettings as StoreSettings | null}
        onUserUpdated={setUser}
        onLogout={handleLogout}
        onRequestLogin={() => navigateToPath('/customer/login')}
      />
    );
  } else if (!user) {
    content = (
      <AuthPortal
        portal={parsedRoute.portal}
        onAuthenticated={handleAuthenticated}
        onAuthStatusLoaded={handleAuthStatusLoaded}
        onBackToStorefront={parsedRoute.portal === 'customer' ? () => navigateToPath('/') : undefined}
        publicSettings={publicSettings}
      />
    );
  } else if (parsedRoute.isDashboard && parsedRoute.portal !== user.role) {
    content = (
      <div className="min-h-screen bg-[#F7F7F8] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E4E4E7] rounded-3xl p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-[#B91C1C] text-white flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-[#252525]">Unauthorized Portal Access</h1>
            <p className="text-xs text-[#71717A] mt-1.5 leading-relaxed">
              You are currently signed in as a <strong className="capitalize">{user.role}</strong> account and cannot
              access the <strong className="capitalize">{parsedRoute.portal}</strong> dashboard.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
            <button
              type="button"
              onClick={() => navigateToPath(`/${user.role}/dashboard`, true)}
              className="h-9 px-5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors"
            >
              Go to My Dashboard
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-5 rounded-full border border-[#E4E4E7] text-xs font-medium text-[#252525] hover:bg-[#F7F7F8] transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  } else if (user.role === 'customer') {
    content = (
      <CustomerPortal
        user={user}
        settings={settings || (publicSettings as StoreSettings | null)}
        onUserUpdated={setUser}
        onLogout={handleLogout}
      />
    );
  } else if (user.role === 'delivery') {
    content = <DeliveryPortal user={user} onLogout={handleLogout} />;
  } else {
    const isAdmin = user.role === 'admin';
    const p = user.permissions;
    const canCreateBills = isAdmin || p.createBills;
    const canApplyDiscounts = isAdmin || p.applyDiscounts;
    const canCancelBills = isAdmin || p.cancelBills;
    const canBarcode = isAdmin || p.barcodeBilling;
    const canEditInventory = isAdmin || p.inventoryEdit;
    const canManageProducts = isAdmin || p.manageProducts;
    const canGenerateBarcodes = isAdmin || p.generateBarcodes;
    const canPrint = isAdmin || p.printInvoicesLabels || p.managePrintJobs;
    const canManagePrintJobs = isAdmin || p.managePrintJobs;
    const canManageOrders = isAdmin || p.orderManagement;
    const canManageDelivery = isAdmin || p.manageDeliveryAssignments;
    const canPaymentEntry = isAdmin || p.paymentEntry;
    const canViewFinancials = isAdmin || p.financialAccess;
    const canViewReports = isAdmin || p.reportAccess;
    const canAccessSettings = isAdmin || p.accessSettings;
    const allowedKeys = new Set(SIDEBAR_ITEMS.filter((i) => i.visible(user)).map((i) => i.key));
    const safeNav: NavKey = allowedKeys.has(activeNav) ? activeNav : getDefaultNav(user);

    const renderPage = () => {
      switch (safeNav) {
        case 'dashboard':
          return <AdminDashboard onNavigate={setActiveNav} isAdmin={isAdmin} />;
        case 'pos':
          return (
            <PosBilling
              settings={settings}
              cashierName={user.full_name}
              canBarcode={canBarcode}
              canCreateBills={canCreateBills}
              canApplyDiscounts={canApplyDiscounts}
              canManageProducts={canManageProducts}
              canPrint={canPrint}
              pendingCalculatorItem={pendingCalculatorItem}
              onConsumeCalculatorItem={handleConsumeCalculatorItem}
              onNavigateToProducts={() => setActiveNav('products')}
            />
          );
        case 'weight_calc':
          return (
            <WeightCalculatorPage
              settings={settings}
              onAddToPos={handleAddFromWeightCalculator}
            />
          );
        case 'products':
          return (
            <ProductsPage
              isAdmin={canEditInventory || canManageProducts}
              canManageProducts={canManageProducts}
              canGenerateBarcodes={canGenerateBarcodes}
              canPrint={canPrint}
              canViewFinancials={canViewFinancials}
              settings={settings}
            />
          );
        case 'offers':
          return (
            <OffersPage
              settings={settings}
              canEditOffers={isAdmin || canManageProducts || canAccessSettings}
            />
          );
        case 'inventory':
          return (
            <InventoryPage
              isAdmin={canEditInventory}
              canManageProducts={canManageProducts}
              canGenerateBarcodes={canGenerateBarcodes}
              canPrint={canPrint}
              canViewFinancials={canViewFinancials}
              settings={settings}
            />
          );
        case 'orders':
          return (
            <OrdersPage
              settings={settings}
              canManageOrders={canManageOrders}
              canManageDelivery={canManageDelivery}
              canCancelBills={canCancelBills}
              canPrint={canPrint}
              onVerifyOrder={(orderId) => {
                setVerifyOrderId(orderId);
                setActiveNav('verification');
              }}
            />
          );
        case 'verification':
          return (
            <OrderVerificationPage
              settings={settings}
              initialOrderId={verifyOrderId}
              canResolveExceptions={isAdmin || canManageOrders || canCancelBills}
              canPrint={canPrint}
            />
          );
        case 'customers':
          return <CustomersPage />;
        case 'water':
          return <WaterSupplyPage isAdmin={isAdmin || canEditInventory} settings={settings} canPrint={canPrint} />;
        case 'print':
          return (
            <PrintServicesPage
              settings={settings}
              isAdmin={isAdmin}
              canManagePrintJobs={canManagePrintJobs || canPrint}
            />
          );
        case 'payments':
          return (
            <PaymentsPage
              settings={settings}
              isAdmin={isAdmin || canPaymentEntry}
              canViewFinancials={canViewFinancials}
            />
          );
        case 'reports':
          return canViewReports ? (
            <ReportsPage
              canViewFinancials={canViewFinancials}
              canPrint={canPrint}
              settings={settings}
            />
          ) : (
            <AdminDashboard onNavigate={setActiveNav} isAdmin={false} />
          );
        case 'staff':
          return isAdmin ? (
            <StaffManagementPage settings={settings} />
          ) : (
            <AdminDashboard onNavigate={setActiveNav} isAdmin={false} />
          );
        case 'settings':
          return canAccessSettings ? (
            settings ? (
              <SettingsPage settings={settings} onSettingsUpdated={setSettings} isAdmin={isAdmin} />
            ) : (
              <div className="bg-white border border-[#E4E4E7] rounded-2xl p-8 text-center text-xs text-[#71717A]">
                Loading store settings...
              </div>
            )
          ) : (
            <AdminDashboard onNavigate={setActiveNav} isAdmin={false} />
          );
        default:
          return <AdminDashboard onNavigate={setActiveNav} isAdmin={isAdmin} />;
      }
    };

    content = (
      <LayoutShell
        user={user}
        settings={settings}
        activeNav={safeNav}
        onNavigate={setActiveNav}
        onLogout={handleLogout}
        onToggleVoice={handleToggleVoice}
      >
        {renderPage()}
      </LayoutShell>
    );
  }

  return (
    <>
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      {!introDone && (
        <IntroAnimation
          storeName={storeTitle}
          logoUrl={settings?.store_logo_url || publicSettings?.store_logo_url || ''}
          enabled={introEnabled}
          reducedMotionSetting={introReducedMotion}
          resourcesReady={
            publicSettingsLoaded &&
            sessionChecked &&
            (Boolean(user) || parsedRoute.isStorefrontRoot || authStatusLoaded)
          }
          onComplete={handleIntroComplete}
        />
      )}
      {content}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <StoreMapsProvider>
          <AppContent />
        </StoreMapsProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
