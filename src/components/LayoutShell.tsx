import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  ScanBarcode,
  Package,
  Boxes,
  ClipboardList,
  Users,
  Droplets,
  Printer,
  CreditCard,
  BarChart3,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Bell,
  Volume2,
  VolumeX,
  LogOut,
  Menu,
  X,
  CheckCheck,
  Scale,
  UserCog,
  ClipboardCheck,
  Tag,
} from 'lucide-react';
import type { AuthUser, StoreNotification, StoreSettings } from '../types';
import { apiFetch, formatDateTimeIST, speakAnnouncement } from '../lib/api';
import { useToast } from './UiPrimitives';
import { BrandLogo } from './BrandLogo';

export type NavKey =
  | 'dashboard'
  | 'pos'
  | 'weight_calc'
  | 'products'
  | 'offers'
  | 'inventory'
  | 'orders'
  | 'verification'
  | 'customers'
  | 'water'
  | 'print'
  | 'payments'
  | 'reports'
  | 'staff'
  | 'settings';

interface NavItem {
  key: NavKey;
  label: string;
  icon: typeof LayoutDashboard;
  visible: (user: AuthUser) => boolean;
}

export const SIDEBAR_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: (u) => u.role === 'admin' || u.role === 'staff' },
  { key: 'pos', label: 'POS Billing', icon: ScanBarcode, visible: (u) => u.role === 'admin' || u.permissions.pos },
  { key: 'weight_calc', label: 'Weight Calculator', icon: Scale, visible: (u) => u.role === 'admin' || u.permissions.pos },
  {
    key: 'products',
    label: 'Products',
    icon: Package,
    visible: (u) =>
      u.role === 'admin' ||
      u.permissions.productSearch ||
      u.permissions.manageProducts ||
      u.permissions.generateBarcodes ||
      u.permissions.inventoryEdit,
  },
  {
    key: 'offers',
    label: 'Offers & Coupons',
    icon: Tag,
    visible: (u) =>
      u.role === 'admin' ||
      u.permissions.manageProducts ||
      u.permissions.accessSettings ||
      u.permissions.applyDiscounts,
  },
  {
    key: 'inventory',
    label: 'Inventory',
    icon: Boxes,
    visible: (u) => u.role === 'admin' || u.permissions.inventoryView || u.permissions.inventoryEdit,
  },
  {
    key: 'orders',
    label: 'Orders',
    icon: ClipboardList,
    visible: (u) =>
      u.role === 'admin' ||
      u.permissions.orderManagement ||
      u.permissions.manageDeliveryAssignments ||
      u.permissions.cancelBills,
  },
  {
    key: 'verification',
    label: 'Order Verification',
    icon: ClipboardCheck,
    visible: (u) =>
      u.role === 'admin' ||
      u.permissions.pos ||
      u.permissions.orderManagement ||
      u.permissions.createBills,
  },
  {
    key: 'customers',
    label: 'Customers',
    icon: Users,
    visible: (u) => u.role === 'admin' || u.permissions.customerRecords || u.permissions.manageCreditLedger,
  },
  { key: 'water', label: 'Water Supply', icon: Droplets, visible: (u) => u.role === 'admin' || u.role === 'staff' },
  {
    key: 'print',
    label: 'Print Services',
    icon: Printer,
    visible: (u) =>
      u.role === 'admin' ||
      u.permissions.printServices ||
      u.permissions.xerox ||
      u.permissions.scanning ||
      u.permissions.managePrintJobs ||
      u.permissions.printInvoicesLabels,
  },
  {
    key: 'payments',
    label: 'Payments',
    icon: CreditCard,
    visible: (u) => u.role === 'admin' || u.permissions.viewPayments || u.permissions.paymentEntry || u.permissions.financialAccess,
  },
  { key: 'reports', label: 'Reports', icon: BarChart3, visible: (u) => u.role === 'admin' || u.permissions.reportAccess },
  { key: 'staff', label: 'Staff & Delivery', icon: UserCog, visible: (u) => u.role === 'admin' },
  { key: 'settings', label: 'Settings', icon: Settings, visible: (u) => u.role === 'admin' || u.permissions.accessSettings },
];

interface LayoutShellProps {
  user: AuthUser;
  settings: StoreSettings | null;
  activeNav: NavKey;
  onNavigate: (key: NavKey) => void;
  onLogout: () => void;
  onToggleVoice?: (enabled: boolean) => void;
  children: ReactNode;
}

export function LayoutShell({
  user,
  settings,
  activeNav,
  onNavigate,
  onLogout,
  onToggleVoice,
  children,
}: LayoutShellProps) {
  const { notify } = useToast();
  const [collapsed, setCollapsed] = useState(() => settings?.appearance?.sidebar_mode === 'compact');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<StoreNotification[]>([]);
  const [notifError, setNotifError] = useState('');
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(settings?.voice_notifications_enabled ?? true);
  const lastAnnouncedIdRef = useRef<number>(0);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (settings) setVoiceEnabled(settings.voice_notifications_enabled);
  }, [settings?.voice_notifications_enabled]);

  useEffect(() => {
    if (settings?.appearance?.sidebar_mode) {
      setCollapsed(settings.appearance.sidebar_mode === 'compact');
    }
  }, [settings?.appearance?.sidebar_mode]);

  const loadNotifications = async (announceNew: boolean) => {
    try {
      setNotifError('');
      const res = await apiFetch<{ notifications: StoreNotification[] }>('/api/notifications');
      const list = res.notifications || [];
      setNotifications(list);
      if (list.length > 0) {
        const newest = list[0];
        if (announceNew && lastAnnouncedIdRef.current > 0 && newest.id > lastAnnouncedIdRef.current && !newest.is_read) {
          if (voiceEnabled && newest.voice_text) {
            speakAnnouncement(newest.voice_text, settings?.voice_language || 'en-IN');
          }
        }
        if (newest.id > lastAnnouncedIdRef.current) {
          lastAnnouncedIdRef.current = newest.id;
        }
      }
    } catch (err: any) {
      setNotifError(err?.message || 'Unable to load notifications');
    }
  };

  useEffect(() => {
    loadNotifications(false);
    const id = setInterval(() => loadNotifications(true), 20000);
    return () => clearInterval(id);
  }, [voiceEnabled]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const allowedNav = SIDEBAR_ITEMS.filter((item) => item.visible(user));
  const currentItem = allowedNav.find((i) => i.key === activeNav) || allowedNav[0];
  const storeName = settings?.store_name || 'Dhanam Stores';
  const primaryColor = settings?.appearance?.primary_color || '#5B21B6';
  const isCompactLayout = settings?.appearance?.dashboard_layout === 'compact';

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch (err: any) {
      notify(err?.message || 'Failed to mark notifications read.', 'error');
    }
  };

  const handleVoiceSwitch = () => {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    if (next) speakAnnouncement('Voice notifications enabled.', settings?.voice_language || 'en-IN');
    if (onToggleVoice && user.role === 'admin') onToggleVoice(next);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex text-slate-900 dark:text-slate-100 overflow-x-clip">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-[width] duration-200 ease-out no-print sticky top-0 h-screen ${
          collapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate(allowedNav[0]?.key || 'dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <BrandLogo
              logoUrl={settings?.store_logo_url}
              storeName={storeName}
              size="sm"
              showWordmark={false}
            />
            {!collapsed && (
              <span className="font-display text-sm font-bold tracking-tight text-[#0F172A] dark:text-white truncate whitespace-nowrap">
                {storeName}
              </span>
            )}
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5" aria-label="Primary navigation">
          {allowedNav.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.key)}
                title={collapsed ? item.label : undefined}
                style={active ? { backgroundColor: primaryColor } : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                } ${collapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 shrink-0 space-y-1">
          {collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="w-full flex items-center justify-center h-9 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}
          <div className={`flex items-center gap-2.5 px-2 py-1.5 ${collapsed ? 'justify-center px-0' : ''}`}>
            <div className="w-7 h-7 rounded-md bg-[#0F172A] dark:bg-[#5B21B6] text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {user.full_name.slice(0, 1).toUpperCase()}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{user.full_name}</p>
                <p className="text-[11px] text-slate-500 capitalize truncate">{user.role}</p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            className={`w-full flex items-center gap-2.5 px-2.5 h-8 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 hover:bg-red-50 transition-colors ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden no-print">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-slate-900/45"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-64 h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
                <span className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">{storeName}</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                  aria-label="Close navigation menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5">
                {allowedNav.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        onNavigate(item.key);
                        setMobileMenuOpen(false);
                      }}
                      style={active ? { backgroundColor: primaryColor } : undefined}
                      className={`w-full flex items-center gap-2.5 px-3 h-10 rounded-lg text-sm font-medium transition-colors ${
                        active ? 'text-white' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-3 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{user.full_name}</p>
                <p className="text-[11px] text-slate-500 capitalize mb-2">{user.role} · {user.email}</p>
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full flex items-center justify-center gap-2 h-9 rounded-lg border border-slate-200 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Crisp Single-Row Top Bar */}
        <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">{storeName}</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
              <span className="font-display font-semibold text-slate-900 dark:text-white truncate">
                {currentItem?.label || 'Workspace'}
              </span>
              {settings?.is_holiday && (
                <span className="hidden md:inline-block rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  Holiday Mode
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleVoiceSwitch}
              title={voiceEnabled ? 'Voice announcements active (click to mute)' : 'Voice announcements muted'}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label={voiceEnabled ? 'Mute voice announcements' : 'Enable voice announcements'}
            >
              {voiceEnabled ? <Volume2 className="w-4 h-4 text-[#5B21B6]" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <div className="relative" ref={notifContainerRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) loadNotifications(false);
                }}
                className="relative p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                aria-label="Store notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span
                    style={{ backgroundColor: primaryColor }}
                    className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded text-white text-[10px] font-mono font-semibold flex items-center justify-center"
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden z-50 text-slate-900"
                  >
                    <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900">
                        Notification Centre {unreadCount > 0 ? `(${unreadCount} unread)` : ''}
                      </span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5B21B6] hover:underline"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifError ? (
                        <p className="py-6 px-4 text-center text-xs text-rose-600">{notifError}</p>
                      ) : notifications.length === 0 ? (
                        <p className="py-8 px-4 text-center text-xs text-slate-500">
                          No notifications yet. New orders, print requests, payment verifications, and low stock alerts appear here.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`px-4 py-3 text-xs ${n.is_read ? 'bg-white' : 'bg-violet-50/50'}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-medium text-slate-900">{n.title}</p>
                              <button
                                type="button"
                                onClick={() => speakAnnouncement(n.voice_text || n.title, settings?.voice_language || 'en-IN')}
                                className="text-slate-400 hover:text-[#5B21B6] shrink-0"
                                title="Speak announcement"
                                aria-label="Speak announcement"
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className="text-slate-600 mt-0.5 leading-snug">{n.message}</p>
                            <p className="text-[11px] text-slate-400 mt-1">{formatDateTimeIST(n.created_at)}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {(user.role === 'admin' || user.permissions.pos) && activeNav !== 'pos' && (
              <button
                type="button"
                onClick={() => onNavigate('pos')}
                style={{ backgroundColor: primaryColor }}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-white text-xs font-medium transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
              >
                <ScanBarcode className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Open POS</span>
                <span className="sm:hidden">POS</span>
              </button>
            )}
          </div>
        </header>

        {/* Page Viewport */}
        <main className={`flex-1 pb-20 lg:pb-6 max-w-[1600px] w-full mx-auto ${isCompactLayout ? 'p-3 lg:p-4' : 'p-4 lg:p-6'}`}>
          <motion.div
            key={activeNav}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14 }}
          >
            {children}
          </motion.div>
        </main>

        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 h-[52px] bg-white border-t border-slate-200 grid grid-cols-5 z-30 no-print"
          aria-label="Mobile quick navigation"
        >
          {allowedNav.slice(0, 4).map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.key)}
                style={active ? { color: primaryColor } : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  active ? 'font-semibold' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-[60px]">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-500"
          >
            <Menu className="w-4 h-4" />
            <span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
