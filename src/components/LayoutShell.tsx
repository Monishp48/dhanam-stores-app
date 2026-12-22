import { useEffect, useRef, useState, type ReactNode } from 'react';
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
import { resolveBrandColors } from '../lib/theme';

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
  const brandColors = resolveBrandColors(settings?.appearance);
  const primaryColor = brandColors.primary;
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
    <div className="min-h-screen bg-[#F7F7F8] dark:bg-zinc-950 flex text-[#252525] dark:text-zinc-100 overflow-x-clip">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-white dark:bg-zinc-900 border-r border-[#E4E4E7] dark:border-zinc-800 transition-[width] duration-200 ease-out no-print sticky top-0 h-screen ${
          collapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-[#E4E4E7] dark:border-zinc-800 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate(allowedNav[0]?.key || 'pos')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <BrandLogo
              logoUrl={settings?.store_logo_url}
              storeName={storeName}
              size="sm"
              showWordmark={false}
            />
            {!collapsed && (
              <span className="font-display text-[15px] font-bold tracking-tight text-[#252525] dark:text-white truncate whitespace-nowrap">
                {storeName}
              </span>
            )}
          </button>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="p-1.5 text-[#71717A] hover:text-[#252525] hover:bg-[#F7F7F8] rounded-full transition-colors"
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
                className={`w-full flex items-center gap-2.5 px-3 h-9 rounded-full text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-white shadow-sm font-semibold'
                    : 'text-[#71717A] dark:text-zinc-300 hover:text-[#252525] dark:hover:text-white hover:bg-[#F7F7F8] dark:hover:bg-zinc-800'
                } ${collapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-[#E4E4E7] dark:border-zinc-800 shrink-0 space-y-1">
          {collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="w-full flex items-center justify-center h-9 rounded-full text-[#71717A] hover:text-[#252525] hover:bg-[#F7F7F8]"
              aria-label="Expand sidebar"
              title="Expand sidebar"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}
          <div className={`flex items-center gap-2.5 px-2 py-1.5 ${collapsed ? 'justify-center px-0' : ''}`}>
            <div className="w-7 h-7 rounded-full bg-[#B91C1C] text-white text-xs font-bold flex items-center justify-center shrink-0">
              {user.full_name.slice(0, 1).toUpperCase()}
            </div>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#252525] dark:text-white truncate">{user.full_name}</p>
                <p className="text-[11px] text-[#71717A] truncate">
                  {user.role === 'admin' ? 'Store Admin' : 'Counter Staff'}
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            className={`w-full flex items-center gap-2.5 px-3 h-8 rounded-full text-xs font-medium text-[#71717A] dark:text-zinc-300 hover:text-[#B91C1C] hover:bg-red-50 transition-colors ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div
            className="ds-fade-in fixed inset-0 bg-[#252525]/45"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="ds-drawer-slide relative z-10 w-64 h-full bg-white dark:bg-zinc-900 border-r border-[#E4E4E7] dark:border-zinc-800 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#E4E4E7] dark:border-zinc-800">
              <span className="font-display text-sm font-bold text-[#252525] dark:text-white truncate">{storeName}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#71717A] hover:text-[#252525] rounded-full"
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
                    className={`w-full flex items-center gap-2.5 px-3.5 h-10 rounded-full text-sm font-medium transition-colors ${
                      active ? 'text-white font-semibold' : 'text-[#252525] dark:text-zinc-200 hover:bg-[#F7F7F8]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#E4E4E7] dark:border-zinc-800">
              <p className="text-xs font-semibold text-[#252525] dark:text-white truncate">{user.full_name}</p>
              <p className="text-[11px] text-[#71717A] mb-2">
                {user.role === 'admin' ? 'Store Admin' : 'Counter Staff'} · {user.email}
              </p>
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center justify-center gap-2 h-9 rounded-full border border-[#E4E4E7] text-xs font-semibold text-[#B91C1C] hover:bg-red-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Crisp Single-Row Top Bar */}
        <header className="h-14 bg-white dark:bg-zinc-900 border-b border-[#E4E4E7] dark:border-zinc-800 px-4 lg:px-5 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1.5 text-[#71717A] hover:text-[#252525] hover:bg-[#F7F7F8] rounded-full"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-[#71717A] whitespace-nowrap">{storeName}</span>
              <span className="hidden sm:inline text-[#D4D4D8]" aria-hidden="true">/</span>
              <span className="font-display font-bold text-[#252525] dark:text-white truncate">
                {currentItem?.label || 'Workspace'}
              </span>
              <span className="hidden md:inline-block text-[11px] font-medium text-[#71717A] pl-2 border-l border-[#E4E4E7]">
                {user.role === 'admin' ? 'Store Admin' : 'Counter Mode'}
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
              className="p-2 rounded-full text-[#71717A] hover:text-[#252525] hover:bg-[#F7F7F8] transition-colors"
              aria-label={voiceEnabled ? 'Mute voice announcements' : 'Enable voice announcements'}
            >
              {voiceEnabled ? <Volume2 className="w-4 h-4 text-[#B91C1C]" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <div className="relative" ref={notifContainerRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) loadNotifications(false);
                }}
                className="relative p-2 rounded-full text-[#71717A] hover:text-[#252525] hover:bg-[#F7F7F8] transition-colors"
                aria-label="Store notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span
                    style={{ backgroundColor: primaryColor }}
                    className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full text-white text-[10px] font-mono font-semibold flex items-center justify-center"
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="ds-slide-up absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-[#E4E4E7] rounded-2xl shadow-xl overflow-hidden z-50 text-[#252525]">
                  <div className="px-4 py-3 border-b border-[#E4E4E7] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#252525]">
                      Notification Centre {unreadCount > 0 ? `(${unreadCount} unread)` : ''}
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B91C1C] hover:underline"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[#F4F4F5]">
                    {notifError ? (
                      <p className="py-6 px-4 text-center text-xs text-rose-600">{notifError}</p>
                    ) : notifications.length === 0 ? (
                      <p className="py-8 px-4 text-center text-xs text-[#71717A]">
                        No notifications yet. New orders, print requests, payment verifications, and low stock alerts appear here.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-xs ${n.is_read ? 'bg-white' : 'bg-red-50/50'}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-[#252525]">{n.title}</p>
                            <button
                              type="button"
                              onClick={() => speakAnnouncement(n.voice_text || n.title, settings?.voice_language || 'en-IN')}
                              className="text-[#71717A] hover:text-[#B91C1C] shrink-0"
                              title="Speak announcement"
                              aria-label="Speak announcement"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <p className="text-[#71717A] mt-0.5 leading-snug">{n.message}</p>
                          <p className="text-[11px] text-zinc-400 mt-1">{formatDateTimeIST(n.created_at)}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {(user.role === 'admin' || user.permissions.pos) && activeNav !== 'pos' && (
              <button
                type="button"
                onClick={() => onNavigate('pos')}
                style={{ backgroundColor: primaryColor }}
                className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full text-white text-xs font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 shadow-sm"
              >
                <ScanBarcode className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Open POS</span>
                <span className="sm:hidden">POS</span>
              </button>
            )}
          </div>
        </header>

        {/* Page Viewport */}
        <main
          className={`flex-1 pb-20 lg:pb-6 w-full mx-auto ${
            activeNav === 'pos'
              ? 'max-w-none p-2.5 lg:p-3 lg:pb-3'
              : isCompactLayout
              ? 'max-w-[1600px] p-3 lg:p-4'
              : 'max-w-[1600px] p-4 lg:p-6'
          }`}
        >
          <div key={activeNav} className="ds-fade-in">
            {children}
          </div>
        </main>

        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 h-[56px] bg-white border-t border-[#E4E4E7] grid grid-cols-5 z-30 no-print"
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
