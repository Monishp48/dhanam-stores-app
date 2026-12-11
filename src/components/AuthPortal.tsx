import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import {
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserCog,
  MapPin,
  Bell,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  ShoppingBasket,
  Droplets,
  BookOpen,
  Printer,
  ScanLine,
  ArrowLeftRight,
  Smartphone,
  Boxes,
  Clock,
  Phone,
  MessageCircle,
  KeyRound,
  RefreshCw,
  X,
  ArrowLeft,
} from 'lucide-react';
import type { AuthUser, StoreSettings, UserRole } from '../types';
import { apiFetch, buildWhatsAppUrl, setAuthToken } from '../lib/api';
import { STORE_ASSETS } from '../lib/assets';
import { captureCurrentLocationWithAddress } from '../lib/geolocation';
import { AddressAutocompleteField, DeliveryPinMap } from './GoogleMapsWidgets';
import { BrandLogo } from './BrandLogo';

interface AuthPortalProps {
  portal: UserRole;
  onAuthenticated: (user: AuthUser) => void;
  onAuthStatusLoaded?: () => void;
  publicSettings?: Partial<StoreSettings> | null;
}

const PORTAL_META: Record<
  UserRole,
  {
    title: string;
    subtitle: string;
    identifierLabel: string;
    identifierPlaceholder: string;
    buttonLabel: string;
    icon: typeof ShoppingBag;
    accentBg: string;
    accentRing: string;
    badgeText: string;
    panelBg: string;
  }
> = {
  customer: {
    title: 'Customer Sign In',
    subtitle: 'Shop fresh groceries, vegetables, drinking water cans, stationery & document prints.',
    identifierLabel: 'Email or Mobile Number',
    identifierPlaceholder: 'you@gmail.com or 9876543210',
    buttonLabel: 'Sign In to Shop',
    icon: ShoppingBag,
    accentBg: 'bg-[#5B21B6] hover:bg-[#4C1D95]',
    accentRing: 'focus:border-[#5B21B6]',
    badgeText: 'Customer Storefront',
    panelBg: 'from-[#0F172A] via-[#1E1B4B]/85 to-[#4C1D95]/65',
  },
  admin: {
    title: 'Store Admin Portal',
    subtitle: 'Executive access for store configuration, pricing, offers, inventory, team & financial reports.',
    identifierLabel: 'Admin Email, Name or ID (e.g. ADM-001)',
    identifierPlaceholder: 'kmtraders1826@gmail.com or ADM-001',
    buttonLabel: 'Sign In to Admin Console',
    icon: ShieldCheck,
    accentBg: 'bg-[#0F172A] hover:bg-[#1E293B]',
    accentRing: 'focus:border-[#5B21B6]',
    badgeText: 'Executive Control',
    panelBg: 'from-[#0B1120] via-[#172554]/90 to-[#4C1D95]/75',
  },
  staff: {
    title: 'Staff Counter Portal',
    subtitle: 'POS billing counter, barcode scanning, order packing & print queue workspace.',
    identifierLabel: 'Staff ID (e.g. STF-001), Email or Mobile',
    identifierPlaceholder: 'STF-001 or staff@dhanamstores.in',
    buttonLabel: 'Sign In to Staff Desk',
    icon: UserCog,
    accentBg: 'bg-[#5B21B6] hover:bg-[#4C1D95]',
    accentRing: 'focus:border-[#5B21B6]',
    badgeText: 'Counter Operations',
    panelBg: 'from-[#0F172A] via-[#312E81]/85 to-[#5B21B6]/70',
  },
  delivery: {
    title: 'Delivery Partner Portal',
    subtitle: 'Assigned doorstep routes, live navigation, cash collection & delivery proof uploads.',
    identifierLabel: 'Delivery ID (e.g. DLV-001), Email or Mobile',
    identifierPlaceholder: 'DLV-001 or 9876543210',
    buttonLabel: 'Sign In to Dispatch App',
    icon: Truck,
    accentBg: 'bg-[#EA580C] hover:bg-[#C2410C]',
    accentRing: 'focus:border-[#EA580C]',
    badgeText: 'Doorstep Dispatch',
    panelBg: 'from-[#0F172A] via-[#172554]/85 to-[#9A3412]/65',
  },
};

const STORE_SERVICES: Array<{ label: string; icon: typeof ShoppingBasket }> = [
  { label: 'Groceries & Vegetables', icon: ShoppingBasket },
  { label: '20L Drinking Water Supply', icon: Droplets },
  { label: 'Stationery & Books', icon: BookOpen },
  { label: 'Xerox & Printing', icon: Printer },
  { label: 'Document Scanning', icon: ScanLine },
  { label: 'Money Transfer', icon: ArrowLeftRight },
  { label: 'Mobile Recharge', icon: Smartphone },
  { label: 'Doorstep Delivery', icon: Truck },
  { label: 'Wholesale & Retail', icon: Boxes },
];

export function AuthPortal({
  portal,
  onAuthenticated,
  onAuthStatusLoaded,
  publicSettings,
}: AuthPortalProps) {
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [customerMode, setCustomerMode] = useState<'login' | 'register'>('login');
  const [resetMode, setResetMode] = useState<'none' | 'request' | 'confirm'>('none');

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  // Registration & Admin Claim state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [pincode, setPincode] = useState('641655');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const [gpsAttempted, setGpsAttempted] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [showSignupMap, setShowSignupMap] = useState(false);
  const [notifConsent, setNotifConsent] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);

  // Password Reset state
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    setError('');
    setInfoMsg('');
    setResetMode('none');
    if (portal !== 'customer') {
      setCustomerMode('login');
    }
  }, [portal]);

  useEffect(() => {
    let active = true;
    apiFetch<{ hasAdmin: boolean }>('/api/auth/status')
      .then((res) => {
        if (!active) return;
        setHasAdmin(res.hasAdmin);
        if (!res.hasAdmin && portal === 'admin') {
          setFullName((prev) => prev || 'Dhanam');
          setEmail((prev) => prev || 'kmtraders1826@gmail.com');
          setMobile((prev) => prev || '9944491416');
        }
      })
      .catch(() => {
        if (!active) return;
        setHasAdmin(true);
      })
      .finally(() => {
        onAuthStatusLoaded?.();
      });
    return () => {
      active = false;
    };
  }, [portal, onAuthStatusLoaded]);

  const handleCaptureLocation = async () => {
    setLocating(true);
    setGpsAttempted(true);
    setGpsError('');
    setError('');
    setInfoMsg('');
    try {
      const res = await captureCurrentLocationWithAddress();
      setLatitude(res.latitude);
      setLongitude(res.longitude);
      if (res.address && !address.trim()) {
        setAddress(res.address);
      }
      if (res.pincode) {
        setPincode(res.pincode);
      }
      setInfoMsg(
        res.address
          ? `GPS verified (${res.latitude.toFixed(4)}, ${res.longitude.toFixed(4)}) and address filled.`
          : `GPS coordinates saved (${res.latitude.toFixed(4)}, ${res.longitude.toFixed(4)}). Please verify your street address.`
      );
    } catch (err: any) {
      const msg = err?.message || 'Unable to detect GPS coordinates automatically.';
      setGpsError(msg);
      setShowSignupMap(true);
    } finally {
      setLocating(false);
    }
  };

  const handleToggleNotificationConsent = async (checked: boolean) => {
    if (!checked) {
      setNotifConsent(false);
      return;
    }
    if ('Notification' in window) {
      try {
        const perm = await Notification.requestPermission();
        setNotifConsent(perm === 'granted');
        if (perm !== 'granted') {
          setInfoMsg('Browser notifications were not granted; order updates remain visible inside your account.');
        }
      } catch {
        setNotifConsent(true);
      }
    } else {
      setNotifConsent(true);
    }
  };

  const handleSetupAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/setup-admin', {
        method: 'POST',
        json: { full_name: fullName, email, mobile, password },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Could not create Store Admin account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/login', {
        method: 'POST',
        json: {
          identifier: identifier.trim(),
          password,
          portal_role: portal,
          remember_me: rememberMe,
        },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Sign in failed. Please verify your details.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterCustomer = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!acceptedTerms) {
      setError('Please accept the Dhanam Stores Terms & Conditions to create your account.');
      return;
    }
    if (!pincode.trim() || pincode.trim().length < 5) {
      setError('Please enter a valid 6-digit delivery pincode.');
      return;
    }
    if (address.trim().length < 5) {
      setError('Please enter your door number, street, and area for delivery.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/register-customer', {
        method: 'POST',
        json: {
          full_name: fullName,
          email,
          mobile,
          password,
          address: address.trim(),
          pincode: pincode.trim(),
          latitude,
          longitude,
          notification_consent: notifConsent,
        },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestResetCode = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        json: {
          identifier: resetIdentifier.trim(),
          portal_role: portal,
        },
      });
      setInfoMsg(res.message);
      setResetMode('confirm');
    } catch (err: any) {
      setError(err.message || 'Unable to submit reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
        method: 'POST',
        json: {
          identifier: resetIdentifier.trim(),
          reset_code: resetCode.trim(),
          new_password: newPassword,
          portal_role: portal,
        },
      });
      setIdentifier(resetIdentifier.trim());
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setResetMode('none');
      setInfoMsg(res.message);
    } catch (err: any) {
      setError(err.message || 'Unable to verify reset code.');
    } finally {
      setSubmitting(false);
    }
  };

  const meta = PORTAL_META[portal];
  const PortalIcon = meta.icon;
  const isFirstRunAdmin = hasAdmin === false && portal === 'admin';
  const storeName = publicSettings?.store_name || 'Dhanam Stores';
  const phone = publicSettings?.phone || '9944491416';
  const whatsappNumber = publicSettings?.whatsapp_number || phone;
  const supportWhatsappUrl = buildWhatsAppUrl(
    whatsappNumber,
    `Hello ${storeName}, I need assistance with my account.`
  );
  const confirmedHours =
    Boolean(publicSettings?.business_hours_confirmed) &&
    Boolean(publicSettings?.business_hours_open) &&
    Boolean(publicSettings?.business_hours_close);

  const addressLine = [
    publicSettings?.address_line1 || 'A.Kurumbapalayam Bus Stop,',
    publicSettings?.address_line2 || 'Cheyur Road,',
    publicSettings?.city_pincode || 'Cheyur - 641655,',
    publicSettings?.state_country || 'Tamil Nadu, India',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="min-h-screen bg-[#FAF7F2] grid lg:grid-cols-12 items-stretch">
      {/* Left Brand Showcase Column (Customer sees storefront showcase; internal portals see role-focused Navy/Purple showcase) */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between bg-[#0F172A] text-white overflow-hidden">
        <motion.img
          initial={{ scale: 1.04, opacity: 0.72 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
          src={STORE_ASSETS.storeShowcase}
          alt="Dhanam Stores neighbourhood retail shelves and fresh essentials"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-gradient-to-t ${meta.panelBg}`}
        />

        {/* Top Header Identity */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="relative z-10 px-10 pt-9 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3.5">
            <BrandLogo
              logoUrl={publicSettings?.store_logo_url}
              storeName={storeName}
              size="lg"
              showWordmark={false}
            />
            <div>
              <span className="font-display text-lg font-extrabold tracking-tight text-white block leading-tight">
                {storeName}
              </span>
              <span className="text-xs font-medium text-amber-200 tracking-wide">
                {publicSettings?.tagline || 'Everything You Need, All in One Place.'}
              </span>
            </div>
          </div>
          <span className="text-xs font-semibold uppercase tracking-wider text-violet-200 bg-white/10 border border-white/15 px-3 py-1 rounded-lg">
            {meta.badgeText}
          </span>
        </motion.div>

        {/* Bottom Details */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.08 }}
          className="relative z-10 px-10 pb-9 pt-6 space-y-5 max-w-2xl"
        >
          <div>
            <h1 className="font-display text-3xl xl:text-4xl font-bold tracking-tight leading-tight text-white">
              {portal === 'customer'
                ? 'Fresh Groceries, Water Supply & Daily Essentials Delivered Home'
                : `${storeName} — ${meta.title}`}
            </h1>
            <p className="mt-2 text-sm text-slate-200 leading-relaxed max-w-xl">
              {portal === 'customer'
                ? 'Order farm-fresh produce, staples, 20L water cans, stationery, and document prints directly from your neighbourhood store in Cheyur.'
                : meta.subtitle}
            </p>
          </div>

          <div className="rounded-xl border border-white/15 bg-[#0F172A]/80 backdrop-blur-sm p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 mb-3">
              Store Departments & Services
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2.5">
              {STORE_SERVICES.map((svc) => {
                const Icon = svc.icon;
                return (
                  <div key={svc.label} className="flex items-center gap-2 text-xs text-slate-100">
                    <span className="w-6 h-6 rounded-md bg-[#5B21B6]/70 border border-violet-300/30 flex items-center justify-center shrink-0">
                      <Icon className="w-3.5 h-3.5 text-amber-300" />
                    </span>
                    <span className="leading-snug font-medium">{svc.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-white/15 text-xs text-slate-100 space-y-2">
            <div className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-[#FB923C] shrink-0 mt-0.5" />
              <p className="leading-relaxed font-medium text-white/95">{addressLine}</p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-slate-200">
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Phone className="w-3.5 h-3.5 text-[#FB923C]" />
                {phone}
              </span>
              {confirmedHours && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#FB923C]" />
                  {publicSettings?.business_hours_open} – {publicSettings?.business_hours_close}
                </span>
              )}
              <a
                href={supportWhatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-amber-200 hover:text-white underline underline-offset-2 font-medium"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp Support
              </a>
            </div>
            {publicSettings?.is_holiday && (
              <p className="mt-2 rounded-lg border border-amber-300/35 bg-amber-500/20 px-3 py-1.5 text-amber-100 font-medium">
                {publicSettings.holiday_note || 'Store holiday notice active today.'}
              </p>
            )}
          </div>
        </motion.div>
      </div>

      {/* Right Authentication Form Column */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-5 py-8 sm:px-10 md:px-12 bg-white lg:border-l border-slate-200">
        <div className="w-full max-w-md mx-auto">
          {/* Mobile Brand Header Card */}
          <div className="lg:hidden mb-6 rounded-xl overflow-hidden border border-violet-200/80 bg-[#0F172A] text-white">
            <div className="relative p-4">
              <img
                src={STORE_ASSETS.storeShowcase}
                alt={storeName}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-25"
              />
              <div className="relative z-10 flex items-center justify-between gap-3">
                <BrandLogo
                  logoUrl={publicSettings?.store_logo_url}
                  storeName={storeName}
                  size="sm"
                  darkText={false}
                />
                <a
                  href={supportWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200 hover:text-white"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Help
                </a>
              </div>
              <p className="relative z-10 mt-2.5 text-[11px] text-slate-200 leading-snug">
                {addressLine} · {phone}
              </p>
            </div>
          </div>

          {/* Portal Header */}
          <div className="mb-5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#5B21B6] mb-1.5">
              <PortalIcon className="w-4 h-4 text-[#EA580C]" />
              <span>{meta.badgeText}</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#0F172A] tracking-tight">
              {isFirstRunAdmin
                ? 'Set up Store Admin account'
                : resetMode !== 'none'
                ? 'Reset Account Password'
                : portal === 'customer' && customerMode === 'register'
                ? 'Create Customer Account'
                : meta.title}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {isFirstRunAdmin
                ? 'Complete initial setup to claim the Dhanam Stores Admin account.'
                : resetMode === 'request'
                ? 'Enter your account details to submit a password reset request to Store Admin.'
                : resetMode === 'confirm'
                ? 'Enter the one-time reset code issued by Store Admin and choose a new password.'
                : meta.subtitle}
            </p>
          </div>

          {/* Customer Portal Mode Tabs (Sign In vs Create Account ONLY — ZERO Admin/Staff/Delivery tabs) */}
          {portal === 'customer' && resetMode === 'none' && (
            <div
              className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-6 border border-slate-200/80"
              role="tablist"
              aria-label="Customer account options"
            >
              <button
                type="button"
                role="tab"
                aria-selected={customerMode === 'login'}
                onClick={() => {
                  setCustomerMode('login');
                  setError('');
                  setInfoMsg('');
                }}
                className={`h-9 rounded-lg text-xs font-semibold transition-all ${
                  customerMode === 'login'
                    ? 'bg-white text-[#5B21B6] shadow-sm ring-1 ring-violet-700/15'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Customer Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={customerMode === 'register'}
                onClick={() => {
                  setCustomerMode('register');
                  setError('');
                  setInfoMsg('');
                }}
                className={`h-9 rounded-lg text-xs font-semibold transition-all ${
                  customerMode === 'register'
                    ? 'bg-white text-[#5B21B6] shadow-sm ring-1 ring-violet-700/15'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                New Customer Registration
              </button>
            </div>
          )}

          {/* Inline Error & Info Alerts */}
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </motion.div>
          )}
          {infoMsg && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3.5 py-2.5 text-xs text-[#4C1D95]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#5B21B6]" />
              <span>{infoMsg}</span>
            </div>
          )}

          {/* First-Run Admin Claim (ONLY on /admin/login when 0 admin accounts exist) */}
          {isFirstRunAdmin ? (
            <form onSubmit={handleSetupAdmin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Owner / Admin Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dhanam"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Admin Email *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="kmtraders1826@gmail.com"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
                <input
                  type="tel"
                  required
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="9944491416"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white font-mono focus:border-[#5B21B6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Create Admin Password (min 6 characters) *
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Choose a strong password"
                    className="w-full h-10 px-3 pr-10 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 px-4 text-sm font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 rounded-lg transition-colors"
              >
                {submitting ? 'Setting up Admin account...' : 'Claim Store Admin Account'}
              </button>
            </form>
          ) : resetMode === 'request' ? (
            /* Forgot Password Step 1: Request Code */
            <form onSubmit={handleRequestResetCode} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {meta.identifierLabel}
                </label>
                <input
                  type="text"
                  required
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  placeholder={meta.identifierPlaceholder}
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className={`w-full h-10 px-4 text-sm font-semibold text-white rounded-lg transition-colors ${meta.accentBg}`}
              >
                {submitting ? 'Submitting request...' : 'Request Reset Code'}
              </button>
              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setResetMode('none');
                    setError('');
                  }}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to sign in
                </button>
                <button
                  type="button"
                  onClick={() => setResetMode('confirm')}
                  className="font-semibold text-[#5B21B6] hover:underline"
                >
                  Already have a reset code?
                </button>
              </div>
            </form>
          ) : resetMode === 'confirm' ? (
            /* Forgot Password Step 2: Enter Code + New Password */
            <form onSubmit={handleConfirmResetPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Account Email / Mobile / ID *</label>
                <input
                  type="text"
                  required
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  placeholder={meta.identifierPlaceholder}
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">One-Time Reset Code *</label>
                <input
                  type="text"
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                  placeholder="8-character code from Store Admin"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white font-mono uppercase tracking-wider focus:border-[#5B21B6]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Password (min 6 characters) *</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="w-full h-10 px-3 pr-10 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className={`w-full h-10 px-4 text-sm font-semibold text-white rounded-lg transition-colors ${meta.accentBg}`}
              >
                {submitting ? 'Updating password...' : 'Update Password & Continue'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetMode('none');
                  setError('');
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to sign in
              </button>
            </form>
          ) : portal === 'customer' && customerMode === 'register' ? (
            /* Customer Registration Form */
            <form onSubmit={handleRegisterCustomer} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="9876543210"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white font-mono focus:border-[#5B21B6]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password *</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="w-full h-10 px-3 pr-10 text-sm rounded-lg border border-slate-300 bg-white focus:border-[#5B21B6]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Delivery Pincode *</label>
                  <input
                    type="text"
                    required
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="641655"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white font-mono focus:border-[#5B21B6]"
                  />
                </div>
              </div>

              {/* GPS Location Capture Card */}
              <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#5B21B6]" />
                    <span className="text-xs font-semibold text-[#0F172A]">
                      Delivery GPS & Distance Check
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSignupMap((v) => !v)}
                      className="text-[11px] font-medium text-slate-600 hover:text-[#5B21B6]"
                    >
                      {showSignupMap ? 'Hide Map' : 'Pin on Map'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCaptureLocation}
                      disabled={locating}
                      className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-[11px] font-semibold disabled:opacity-60"
                    >
                      {locating ? (
                        <>
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          Detecting...
                        </>
                      ) : latitude !== null && longitude !== null ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          GPS Saved ({latitude.toFixed(3)}, {longitude.toFixed(3)})
                        </>
                      ) : gpsAttempted ? (
                        <>
                          <RefreshCw className="w-3 h-3" />
                          Retry GPS
                        </>
                      ) : (
                        <>
                          <MapPin className="w-3 h-3" />
                          Capture GPS Location
                        </>
                      )}
                    </button>
                  </div>
                </div>
                {gpsError && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                    {gpsError} You can click <strong>Retry GPS</strong>, drop a pin on the map, or enter your full address and pincode manually below.
                  </p>
                )}

                <AddressAutocompleteField
                  placeholder="Search area / landmark via Google Maps..."
                  onPlaceSelected={(place) => {
                    if (place.address) setAddress(place.address);
                    if (place.lat !== null && place.lng !== null) {
                      setLatitude(place.lat);
                      setLongitude(place.lng);
                      setShowSignupMap(true);
                    }
                  }}
                />
                <textarea
                  required
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Door no., street, landmark, A.Kurumbapalayam, Cheyur"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white resize-none focus:border-[#5B21B6]"
                />
                {showSignupMap && (
                  <DeliveryPinMap
                    lat={latitude}
                    lng={longitude}
                    heightClass="h-44"
                    pinLabel="Your Delivery Location"
                    onSelectCoordinates={(lat, lng) => {
                      setLatitude(lat);
                      setLongitude(lng);
                      setGpsError('');
                      setInfoMsg(`Map pin updated (${lat.toFixed(4)}, ${lng.toFixed(4)}).`);
                    }}
                  />
                )}
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={notifConsent}
                  onChange={(e) => handleToggleNotificationConsent(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-[#5B21B6]"
                />
                <span className="leading-snug flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  Notify me about order confirmation, offers, and delivery updates (optional).
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-[#5B21B6]"
                />
                <span className="leading-snug">
                  I agree to the{' '}
                  <button
                    type="button"
                    onClick={() => setTermsModalOpen(true)}
                    className="font-semibold text-[#5B21B6] hover:underline"
                  >
                    {storeName} Terms & Delivery Policy
                  </button>
                  .
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 px-4 text-sm font-semibold text-white bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 rounded-lg transition-colors"
              >
                {submitting ? 'Creating account...' : 'Create Account & Start Shopping'}
              </button>
            </form>
          ) : (
            /* Sign-In Form (Separate per portal) */
            <motion.form
              key={portal}
              initial={{ opacity: 0.7, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              onSubmit={handleLogin}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {meta.identifierLabel}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={meta.identifierPlaceholder}
                  className={`w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white ${meta.accentRing}`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setResetIdentifier(identifier);
                      setResetMode('request');
                      setError('');
                      setInfoMsg('');
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B21B6] hover:underline"
                  >
                    <KeyRound className="w-3 h-3" />
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className={`w-full h-10 px-3 pr-10 text-sm rounded-lg border border-slate-300 bg-white ${meta.accentRing}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300 text-[#5B21B6]"
                />
                <span>Keep me signed in on this device</span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className={`w-full h-10 px-4 text-sm font-semibold text-white rounded-lg transition-colors shadow-sm disabled:opacity-60 ${meta.accentBg}`}
              >
                {submitting ? 'Signing in...' : meta.buttonLabel}
              </button>

              {portal === 'customer' && (
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>Need help ordering?</span>
                  <a
                    href={supportWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#EA580C] hover:underline"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp {whatsappNumber}
                  </a>
                </div>
              )}

              {(portal === 'staff' || portal === 'delivery') && (
                <p className="text-xs text-slate-500 leading-relaxed text-center pt-1">
                  {portal === 'staff' ? 'Staff' : 'Delivery partner'} accounts are issued by Store Admin.
                </p>
              )}
              {portal === 'admin' && (
                <p className="text-xs text-slate-500 leading-relaxed text-center pt-1">
                  Authorized Store Admin credentials required.
                </p>
              )}
            </motion.form>
          )}

          {/* Compact Mobile Services Summary */}
          {portal === 'customer' && (
            <div className="lg:hidden mt-8 pt-6 border-t border-slate-200">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B21B6] mb-3">
                Available at {storeName}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {STORE_SERVICES.map((svc) => {
                  const Icon = svc.icon;
                  return (
                    <div
                      key={svc.label}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-[11px] font-medium text-slate-700"
                    >
                      <Icon className="w-3.5 h-3.5 text-[#5B21B6] shrink-0" />
                      <span className="leading-tight">{svc.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Customer Terms & Delivery Policy Modal */}
      {termsModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <BrandLogo logoUrl={publicSettings?.store_logo_url} storeName={storeName} size="sm" darkText={false} />
              </div>
              <button
                type="button"
                onClick={() => setTermsModalOpen(false)}
                className="p-1 text-slate-300 hover:text-white rounded-lg"
                aria-label="Close terms modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 leading-relaxed max-h-[65vh] overflow-y-auto">
              <h3 className="font-display text-sm font-bold text-[#0F172A]">Terms & Local Delivery Policy</h3>
              <p>
                <strong>Store Details:</strong> {storeName}, {addressLine}. Owner: {publicSettings?.owner_name || 'Dhanam'}.
                Contact: {phone} ({publicSettings?.email || 'kmtraders1826@gmail.com'}).
              </p>
              <p>
                <strong>Delivery & Distance Pricing:</strong> Delivery charges depend on GPS distance or area slab from our
                Cheyur store. Orders outside our maximum delivery radius are notified prior to dispatch.
              </p>
              <p>
                <strong>UPI & Cash Verification:</strong> When paying via Paytm QR / UPI, enter your 12-digit UTR / Reference
                number so our counter team verifies payment before dispatch.
              </p>
              <p>
                <strong>20L Water Can Deposits:</strong> Empty water cans supplied on returnable basis remain the property of{' '}
                {storeName} unless deposit is settled.
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setAcceptedTerms(true);
                  setTermsModalOpen(false);
                }}
                className="h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold"
              >
                Accept & Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
