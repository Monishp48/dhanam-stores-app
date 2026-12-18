import { useEffect, useState, type FormEvent } from 'react';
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
  Phone,
  MessageCircle,
  KeyRound,
  RefreshCw,
  X,
  ArrowLeft,
} from 'lucide-react';
import type { AuthUser, StoreSettings, UserRole } from '../types';
import { apiFetch, buildWhatsAppUrl, setAuthToken } from '../lib/api';
import { captureCurrentLocationWithAddress } from '../lib/geolocation';
import { AddressAutocompleteField, DeliveryPinMap } from './GoogleMapsWidgets';
import { BrandLogo } from './BrandLogo';

interface AuthPortalProps {
  portal: UserRole;
  onAuthenticated: (user: AuthUser) => void;
  onAuthStatusLoaded?: () => void;
  onBackToStorefront?: () => void;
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
  }
> = {
  customer: {
    title: 'Welcome back',
    subtitle: 'Sign in to check out faster, reorder your staples, and track home deliveries.',
    identifierLabel: 'Email or Mobile Number',
    identifierPlaceholder: 'you@gmail.com or 9876543210',
    buttonLabel: 'Sign In',
    icon: ShoppingBag,
    accentBg: 'bg-[#174D35] hover:bg-[#113B29]',
    accentRing: 'focus:border-[#174D35]',
    badgeText: 'Customer Account',
  },
  admin: {
    title: 'Store Admin Console',
    subtitle: 'Authorized management access for inventory, pricing, staff permissions, and reports.',
    identifierLabel: 'Admin Email, Name or ID (e.g. ADM-001)',
    identifierPlaceholder: 'kmtraders1826@gmail.com or ADM-001',
    buttonLabel: 'Sign In to Admin Console',
    icon: ShieldCheck,
    accentBg: 'bg-[#174D35] hover:bg-[#113B29]',
    accentRing: 'focus:border-[#174D35]',
    badgeText: 'Admin Access',
  },
  staff: {
    title: 'Staff Counter Sign In',
    subtitle: 'Sign in with your Admin-issued Staff ID to open POS billing and order dispatch.',
    identifierLabel: 'Staff ID (e.g. STF-001), Email or Mobile',
    identifierPlaceholder: 'STF-001 or staff@dhanamstores.in',
    buttonLabel: 'Open Staff Workspace',
    icon: UserCog,
    accentBg: 'bg-[#174D35] hover:bg-[#113B29]',
    accentRing: 'focus:border-[#174D35]',
    badgeText: 'Counter Operations',
  },
  delivery: {
    title: 'Delivery Partner Sign In',
    subtitle: 'Sign in with your Delivery ID to view assigned doorstep routes and water refills.',
    identifierLabel: 'Delivery ID (e.g. DLV-001), Email or Mobile',
    identifierPlaceholder: 'DLV-001 or 9876543210',
    buttonLabel: 'Open Dispatch Portal',
    icon: Truck,
    accentBg: 'bg-[#39865A] hover:bg-[#2E6E4A]',
    accentRing: 'focus:border-[#39865A]',
    badgeText: 'Doorstep Dispatch',
  },
};

export function AuthPortal({
  portal,
  onAuthenticated,
  onAuthStatusLoaded,
  onBackToStorefront,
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

  const addressLine = [
    publicSettings?.address_line1 || 'A.Kurumbapalayam Bus Stop,',
    publicSettings?.address_line2 || 'Cheyur Road,',
    publicSettings?.city_pincode || 'Cheyur - 641655,',
    publicSettings?.state_country || 'Tamil Nadu, India',
  ]
    .filter(Boolean)
    .join(' ');

  const isExpandedCard = portal === 'customer' && customerMode === 'register' && resetMode === 'none';

  return (
    <div className="min-h-screen bg-[#FAF8F0] text-[#252B27] flex flex-col justify-between">
      {/* Minimal Header */}
      <header className="w-full max-w-5xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {portal === 'customer' && onBackToStorefront ? (
            <button
              type="button"
              onClick={onBackToStorefront}
              className="inline-flex items-center gap-2 text-xs font-medium text-[#5A635C] hover:text-[#174D35] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Browse Storefront</span>
            </button>
          ) : (
            <BrandLogo logoUrl={publicSettings?.store_logo_url} storeName={storeName} size="sm" />
          )}
        </div>
        <div className="flex items-center gap-4 text-xs text-[#5A635C]">
          <a
            href={`tel:${phone}`}
            className="hidden sm:inline-flex items-center gap-1.5 hover:text-[#174D35] font-mono tabular-nums"
          >
            <Phone className="w-3.5 h-3.5 text-[#39865A]" />
            {phone}
          </a>
          {portal === 'customer' && (
            <a
              href={supportWhatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[#174D35] hover:underline"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#39865A]" />
              WhatsApp Help
            </a>
          )}
        </div>
      </header>

      {/* Centered Minimal Editorial Form Container (NO Split-Screen Photo Clutter) */}
      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div
          className={`w-full transition-all duration-200 ${
            isExpandedCard ? 'max-w-lg' : 'max-w-[440px]'
          } ds-slide-up`}
        >
          <div className="bg-white border border-[#E6E2D3] rounded-2xl p-6 sm:p-9 shadow-sm">
            {/* Brand Lockup & Minimal Title */}
            <div className="text-center mb-6">
              <div className="flex justify-center mb-4">
                <BrandLogo
                  logoUrl={publicSettings?.store_logo_url}
                  storeName={storeName}
                  size="md"
                  showWordmark={false}
                />
              </div>
              <p className="inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#39865A] mb-1.5">
                <PortalIcon className="w-3.5 h-3.5 text-[#D5A642]" />
                <span>
                  {storeName} · {meta.badgeText}
                </span>
              </p>
              <h1 className="font-editorial text-2xl sm:text-[1.85rem] font-semibold text-[#252B27] tracking-tight leading-tight text-balance">
                {isFirstRunAdmin
                  ? 'Set up Store Admin account'
                  : resetMode !== 'none'
                  ? 'Reset Account Password'
                  : portal === 'customer' && customerMode === 'register'
                  ? 'Create your account'
                  : meta.title}
              </h1>
              <p className="text-xs sm:text-[13px] text-[#5A635C] mt-1.5 leading-relaxed max-w-sm mx-auto">
                {isFirstRunAdmin
                  ? 'Complete initial setup to claim the Dhanam Stores Admin account.'
                  : resetMode === 'request'
                  ? 'Enter your account details to submit a password reset request.'
                  : resetMode === 'confirm'
                  ? 'Enter your Store Admin reset code and choose a new password.'
                  : meta.subtitle}
              </p>
            </div>

            {/* Customer Mode Toggle (Sign In / Create Account ONLY — Zero Admin/Staff/Delivery links) */}
            {portal === 'customer' && resetMode === 'none' && (
              <div
                className="grid grid-cols-2 gap-1 p-1 bg-[#FAF8F0] rounded-xl mb-6 border border-[#E6E2D3]"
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
                      ? 'bg-white text-[#174D35] shadow-xs border border-[#E6E2D3]'
                      : 'text-[#5A635C] hover:text-[#252B27]'
                  }`}
                >
                  Sign In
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
                      ? 'bg-white text-[#174D35] shadow-xs border border-[#E6E2D3]'
                      : 'text-[#5A635C] hover:text-[#252B27]'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {/* Inline Error & Info Alerts */}
            {error && (
              <div className="ds-fade-in mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{error}</span>
              </div>
            )}
            {infoMsg && (
              <div className="ds-fade-in mb-4 flex items-start gap-2 rounded-lg border border-[#39865A]/30 bg-[#39865A]/10 px-3.5 py-2.5 text-xs text-[#174D35]">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#39865A]" />
                <span>{infoMsg}</span>
              </div>
            )}

            {/* First-Run Admin Claim */}
            {isFirstRunAdmin ? (
              <form onSubmit={handleSetupAdmin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">Owner / Admin Name *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Dhanam"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">Admin Email *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="kmtraders1826@gmail.com"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">Mobile Number *</label>
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="9944491416"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] font-mono focus:border-[#174D35]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">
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
                      className="w-full h-10 px-3 pr-10 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A635C] hover:text-[#252B27]"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-10 px-4 text-sm font-semibold text-white bg-[#174D35] hover:bg-[#113B29] disabled:opacity-60 rounded-lg transition-colors"
                >
                  {submitting ? 'Setting up Admin account...' : 'Claim Store Admin Account'}
                </button>
              </form>
            ) : resetMode === 'request' ? (
              <form onSubmit={handleRequestResetCode} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">{meta.identifierLabel}</label>
                  <input
                    type="text"
                    required
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    placeholder={meta.identifierPlaceholder}
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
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
                    className="inline-flex items-center gap-1 font-medium text-[#5A635C] hover:text-[#252B27]"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetMode('confirm')}
                    className="font-semibold text-[#174D35] hover:underline"
                  >
                    Already have a reset code?
                  </button>
                </div>
              </form>
            ) : resetMode === 'confirm' ? (
              <form onSubmit={handleConfirmResetPassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">Account Email / Mobile / ID *</label>
                  <input
                    type="text"
                    required
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    placeholder={meta.identifierPlaceholder}
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">One-Time Reset Code *</label>
                  <input
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                    placeholder="8-character code from Store Admin"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] font-mono uppercase tracking-wider focus:border-[#174D35]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">
                    New Password (min 6 characters) *
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Enter new password"
                      className="w-full h-10 px-3 pr-10 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A635C] hover:text-[#252B27]"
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
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#5A635C] hover:text-[#252B27]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to sign in
                </button>
              </form>
            ) : portal === 'customer' && customerMode === 'register' ? (
              <form onSubmit={handleRegisterCustomer} className="space-y-3.5 ds-fade-in">
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#252B27] mb-1">Email *</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@gmail.com"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#252B27] mb-1">Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="9876543210"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] font-mono focus:border-[#174D35]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#252B27] mb-1">Password *</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 6 characters"
                        className="w-full h-10 px-3 pr-10 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] focus:border-[#174D35]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A635C] hover:text-[#252B27]"
                        aria-label="Toggle password visibility"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#252B27] mb-1">Delivery Pincode *</label>
                    <input
                      type="text"
                      required
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="641655"
                      className="w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] font-mono focus:border-[#174D35]"
                    />
                  </div>
                </div>

                {/* Delivery GPS & Map Selection */}
                <div className="rounded-xl border border-[#E6E2D3] bg-[#FAF8F0] p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#174D35]" />
                      <span className="text-xs font-semibold text-[#252B27]">Delivery GPS &amp; Address</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSignupMap((v) => !v)}
                        className="text-[11px] font-medium text-[#5A635C] hover:text-[#174D35]"
                      >
                        {showSignupMap ? 'Hide Map' : 'Pin on Map'}
                      </button>
                      <button
                        type="button"
                        onClick={handleCaptureLocation}
                        disabled={locating}
                        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-[11px] font-semibold disabled:opacity-60 transition-colors"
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
                            Capture GPS
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  {gpsError && (
                    <p className="text-[11px] text-[#7A5915] bg-[#F5EDD6] border border-[#D5A642]/40 rounded-lg px-2.5 py-1.5 leading-snug">
                      {gpsError} You can drop a pin on the map or enter your address below.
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
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] resize-none focus:border-[#174D35]"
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

                <label className="flex items-start gap-2.5 text-xs text-[#5A635C] cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={notifConsent}
                    onChange={(e) => handleToggleNotificationConsent(e.target.checked)}
                    className="mt-0.5 rounded border-[#D8D3C2] accent-[#174D35]"
                  />
                  <span className="leading-snug flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-[#D5A642] shrink-0" />
                    Notify me about order confirmation, offers, and delivery updates (optional).
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-[#252B27] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 rounded border-[#D8D3C2] accent-[#174D35]"
                  />
                  <span className="leading-snug">
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={() => setTermsModalOpen(true)}
                      className="font-semibold text-[#174D35] hover:underline"
                    >
                      {storeName} Terms &amp; Delivery Policy
                    </button>
                    .
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-10 px-4 text-sm font-semibold text-white bg-[#174D35] hover:bg-[#113B29] disabled:opacity-60 rounded-lg transition-colors"
                >
                  {submitting ? 'Creating account...' : 'Create Account & Start Shopping'}
                </button>
              </form>
            ) : (
              <form key={portal} onSubmit={handleLogin} className="space-y-4 ds-fade-in">
                <div>
                  <label className="block text-xs font-medium text-[#252B27] mb-1">{meta.identifierLabel}</label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={meta.identifierPlaceholder}
                    className={`w-full h-10 px-3 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] ${meta.accentRing}`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-[#252B27]">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetIdentifier(identifier);
                        setResetMode('request');
                        setError('');
                        setInfoMsg('');
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#174D35] hover:underline"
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
                      className={`w-full h-10 px-3 pr-10 text-sm rounded-lg border border-[#D8D3C2] bg-white text-[#252B27] ${meta.accentRing}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A635C] hover:text-[#252B27]"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#5A635C] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-[#D8D3C2] accent-[#174D35]"
                  />
                  <span>Keep me signed in on this device</span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className={`w-full h-10 px-4 text-sm font-semibold text-white rounded-lg transition-colors shadow-xs disabled:opacity-60 ${meta.accentBg}`}
                >
                  {submitting ? 'Signing in...' : meta.buttonLabel}
                </button>

                {portal === 'customer' && (
                  <p className="pt-2 border-t border-[#E6E2D3] text-center text-xs text-[#5A635C]">
                    New to {storeName}?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerMode('register');
                        setError('');
                        setInfoMsg('');
                      }}
                      className="font-semibold text-[#174D35] hover:underline"
                    >
                      Create an account
                    </button>
                  </p>
                )}

                {(portal === 'staff' || portal === 'delivery') && (
                  <p className="text-xs text-[#5A635C] leading-relaxed text-center pt-1">
                    {portal === 'staff' ? 'Staff' : 'Delivery partner'} accounts are issued by Store Admin.
                  </p>
                )}
                {portal === 'admin' && (
                  <p className="text-xs text-[#5A635C] leading-relaxed text-center pt-1">
                    Authorized Store Admin credentials required.
                  </p>
                )}
              </form>
            )}
          </div>
        </div>
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="w-full max-w-5xl mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-[#5A635C]">
        <p>{storeName} · {addressLine}</p>
        <p className="font-mono tabular-nums">Helpdesk {phone}</p>
      </footer>

      {/* Customer Terms & Delivery Policy Modal */}
      {termsModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#252B27]/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E6E2D3] shadow-2xl overflow-hidden ds-fade-in">
            <div className="px-5 py-4 bg-[#174D35] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <BrandLogo logoUrl={publicSettings?.store_logo_url} storeName={storeName} size="sm" darkText={false} />
              </div>
              <button
                type="button"
                onClick={() => setTermsModalOpen(false)}
                className="p-1 text-[#F5EDD6] hover:text-white rounded-lg"
                aria-label="Close terms modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-[#5A635C] leading-relaxed max-h-[65vh] overflow-y-auto">
              <h3 className="font-editorial text-base font-semibold text-[#252B27]">Terms &amp; Local Delivery Policy</h3>
              <p>
                <strong className="text-[#252B27]">Store Details:</strong> {storeName}, {addressLine}. Owner:{' '}
                {publicSettings?.owner_name || 'Dhanam'}. Contact: {phone} (
                {publicSettings?.email || 'kmtraders1826@gmail.com'}).
              </p>
              <p>
                <strong className="text-[#252B27]">Delivery &amp; Distance Pricing:</strong> Delivery charges depend on
                GPS distance or area slab from our Cheyur store. Orders outside our maximum delivery radius are notified
                prior to dispatch.
              </p>
              <p>
                <strong className="text-[#252B27]">UPI &amp; Cash Verification:</strong> When paying via Paytm QR /
                UPI, enter your 12-digit UTR / Reference number so our counter team verifies payment before dispatch.
              </p>
              <p>
                <strong className="text-[#252B27]">20L Water Can Deposits:</strong> Empty water cans supplied on
                returnable basis remain the property of {storeName} unless deposit is settled.
              </p>
            </div>
            <div className="px-5 py-3 bg-[#FAF8F0] border-t border-[#E6E2D3] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setAcceptedTerms(true);
                  setTermsModalOpen(false);
                }}
                className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-semibold transition-colors"
              >
                Accept &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
