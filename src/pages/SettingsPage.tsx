import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Save,
  Download,
  Database,
  History,
  RotateCcw,
  Building2,
  Package,
  IndianRupee,
  Percent,
  Truck,
  CreditCard,
  Users,
  Bell,
  Palette,
  Printer,
  Upload,
  Plus,
  Trash2,
  KeyRound,
  AlertTriangle,
  MessageCircle,
  ExternalLink,
  MapPin,
} from 'lucide-react';
import type {
  AreaDeliveryCharge,
  AuditLog,
  CustomPrintService,
  IntegrationStatus,
  PaperSizeRate,
  PrintAgentStatus,
  StoreSettings,
} from '../types';
import {
  ApiError,
  apiFetch,
  buildWhatsAppUrl,
  downloadAuthenticatedFile,
  formatDateTimeIST,
  getAuthToken,
  todayIST,
} from '../lib/api';
import { STORE_ASSETS } from '../lib/assets';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import { GoogleDriveBackupPanel } from '../components/GoogleDriveBackupPanel';
import { EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';
import { StaffManagementPage } from './StaffManagementPage';

interface SettingsPageProps {
  settings: StoreSettings;
  onSettingsUpdated: (next: StoreSettings) => void;
  isAdmin?: boolean;
}

type SettingsTab =
  | 'business'
  | 'products'
  | 'pricing'
  | 'discounts'
  | 'delivery'
  | 'payments'
  | 'staff'
  | 'notifications'
  | 'appearance'
  | 'printer'
  | 'system';

const TAB_ITEMS: Array<{ key: SettingsTab; label: string; icon: typeof Building2 }> = [
  { key: 'business', label: 'A. Business', icon: Building2 },
  { key: 'products', label: 'B. Products', icon: Package },
  { key: 'pricing', label: 'C. Pricing & Print', icon: IndianRupee },
  { key: 'discounts', label: 'D. Discounts', icon: Percent },
  { key: 'delivery', label: 'E. Delivery', icon: Truck },
  { key: 'payments', label: 'F. Payments', icon: CreditCard },
  { key: 'staff', label: 'G. Staff & Security', icon: Users },
  { key: 'notifications', label: 'H. Notifications', icon: Bell },
  { key: 'appearance', label: 'I. Appearance', icon: Palette },
  { key: 'printer', label: 'J. Printer & Barcodes', icon: Printer },
  { key: 'system', label: 'System & Audit', icon: Database },
];

export function SettingsPage({ settings, onSettingsUpdated, isAdmin = true }: SettingsPageProps) {
  const { notify } = useToast();
  const [tab, setTab] = useState<SettingsTab>('business');
  const [form, setForm] = useState<StoreSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'banner' | 'paytm_qr' | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // Delivery team for Default Delivery Person dropdown
  const [deliveryTeam, setDeliveryTeam] = useState<Array<{ id: number; full_name: string; mobile: string }>>([]);

  // Self password change
  const [selfPw, setSelfPw] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [changingSelfPw, setChangingSelfPw] = useState(false);

  // Custom Print Service draft
  const [newCustomPrint, setNewCustomPrint] = useState<CustomPrintService>({
    id: '',
    name: '',
    unit_label: 'page',
    rate: 20,
    extra_charge: 0,
    enabled: true,
  });

  // Integrations, Print Agent & Audit logs
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [agentStatus, setAgentStatus] = useState<PrintAgentStatus | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [waTestState, setWaTestState] = useState<{
    testing: boolean;
    result: string;
    error?: string;
    fallbackUrl?: string;
  }>({ testing: false, result: '' });

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const loadAux = async () => {
    try {
      const [dRes, iRes, aRes, pRes] = await Promise.all([
        apiFetch<{ delivery_persons: Array<{ id: number; full_name: string; mobile: string }> }>('/api/users/delivery-team').catch(
          () => ({ delivery_persons: [] })
        ),
        apiFetch<IntegrationStatus>('/api/integrations/status'),
        isAdmin ? apiFetch<{ logs: AuditLog[] }>('/api/audit-logs').catch(() => ({ logs: [] })) : Promise.resolve({ logs: [] }),
        apiFetch<PrintAgentStatus>('/api/print-agent/status').catch(() => null),
      ]);
      setDeliveryTeam(dRes.delivery_persons || []);
      setIntegrations(iRes);
      setLogs(aRes.logs || []);
      setAgentStatus(pRes);
    } catch (err: any) {
      notify(err?.message || 'Could not load admin auxiliary details.', 'error');
    }
  };

  useEffect(() => {
    loadAux();
  }, []);

  const enabledPaymentCount = [
    form.payment_cash_enabled,
    form.payment_paytm_enabled,
    form.payment_razorpay_enabled,
  ].filter(Boolean).length;

  const togglePaymentMethod = (field: 'payment_cash_enabled' | 'payment_paytm_enabled' | 'payment_razorpay_enabled', checked: boolean) => {
    if (!checked && enabledPaymentCount <= 1) {
      notify('At least one payment method must remain enabled. You cannot disable the only active method.', 'error');
      return;
    }
    setForm({ ...form, [field]: checked });
  };

  const handleSaveSettings = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!form.payment_cash_enabled && !form.payment_paytm_enabled && !form.payment_razorpay_enabled) {
      notify('At least one payment method must remain enabled.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: StoreSettings }>('/api/settings', {
        method: 'PUT',
        json: form,
      });
      onSettingsUpdated(res.settings);
      setForm(res.settings);
      notify('Configuration saved and applied across all modules.', 'success');
      loadAux();
    } catch (err: any) {
      notify(err.message || 'Could not save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: StoreSettings }>('/api/settings/reset', { method: 'POST' });
      onSettingsUpdated(res.settings);
      setForm(res.settings);
      setConfirmResetOpen(false);
      notify('Store configuration restored to safe factory defaults.', 'info');
      loadAux();
    } catch (err: any) {
      notify(err.message || 'Could not reset settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (target: 'logo' | 'banner' | 'paytm_qr', e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAsset(target);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const token = getAuthToken();
      const res = await fetch('/api/uploads/store-asset', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      if (target === 'logo') {
        setForm((prev) => ({ ...prev, store_logo_url: data.url }));
      } else if (target === 'paytm_qr') {
        setForm((prev) => ({ ...prev, paytm_qr_image_url: data.url }));
      } else {
        setForm((prev) => ({ ...prev, appearance: { ...prev.appearance, store_banner_url: data.url } }));
      }
      notify(
        `${target === 'logo' ? 'Store logo' : target === 'paytm_qr' ? 'Paytm QR image' : 'Store banner'} uploaded. Click Save Changes to persist.`,
        'success'
      );
    } catch (err: any) {
      notify(err.message || 'Image upload failed.', 'error');
    } finally {
      setUploadingAsset(null);
      e.target.value = '';
    }
  };


  const handleChangeSelfPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (selfPw.new_password !== selfPw.confirm_password) {
      notify('New passwords do not match.', 'error');
      return;
    }
    setChangingSelfPw(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        json: { current_password: selfPw.current_password, new_password: selfPw.new_password },
      });
      setSelfPw({ current_password: '', new_password: '', confirm_password: '' });
      notify('Your admin password has been changed.', 'success');
    } catch (err: any) {
      notify(err.message || 'Password change failed.', 'error');
    } finally {
      setChangingSelfPw(false);
    }
  };

  const handleAddCustomPrint = () => {
    if (!newCustomPrint.name.trim()) {
      notify('Enter a custom service name first.', 'error');
      return;
    }
    const id = newCustomPrint.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + Date.now().toString().slice(-3);
    setForm((prev) => ({
      ...prev,
      print_pricing: {
        ...prev.print_pricing,
        custom_services: [...(prev.print_pricing.custom_services || []), { ...newCustomPrint, id, name: newCustomPrint.name.trim() }],
      },
    }));
    setNewCustomPrint({ id: '', name: '', unit_label: 'page', rate: 20, extra_charge: 0, enabled: true });
  };

  const handleDownloadBackup = async () => {
    try {
      await downloadAuthenticatedFile('/api/backup/export', `dhanam-stores-backup-${todayIST()}.json`);
      notify('Full JSON database backup downloaded.', 'success');
    } catch (err: any) {
      notify(err.message || 'Backup export failed.', 'error');
    }
  };

  const handleTestWhatsApp = async () => {
    setWaTestState({ testing: true, result: '' });
    try {
      const res = await apiFetch<{ configured: boolean; sent: boolean }>('/api/integrations/whatsapp/test', {
        method: 'POST',
        json: { to_number: form.whatsapp_number || form.phone },
      });
      if (res.sent) {
        setWaTestState({ testing: false, result: 'Test message sent via Meta WhatsApp Cloud API.' });
        notify('WhatsApp Cloud API test message sent.', 'success');
      } else {
        setWaTestState({ testing: false, result: 'WhatsApp Cloud API responded without delivery confirmation.' });
      }
    } catch (err: any) {
      const fallbackUrl = err instanceof ApiError ? err.data?.wa_me_fallback : undefined;
      const msg = err?.message || 'WhatsApp Cloud API test failed.';
      setWaTestState({ testing: false, result: '', error: msg, fallbackUrl });
      notify(msg, 'error');
    }
  };

  const paperSizesList: PaperSizeRate[] =
    form.print_pricing.paper_sizes && form.print_pricing.paper_sizes.length > 0
      ? form.print_pricing.paper_sizes
      : [
          { size: 'A4', multiplier: 1, surcharge: 0, enabled: true },
          { size: 'Legal', multiplier: 1.25, surcharge: 0, enabled: true },
          { size: 'A3', multiplier: 2, surcharge: 2, enabled: true },
        ];

  const waTemplates = form.whatsapp_templates || {
    order_placed: '',
    order_ready: '',
    out_for_delivery: '',
    delivered: '',
    enquiry: '',
  };

  const showSaveButton = !['staff', 'system'].includes(tab);

  return (
    <div className="space-y-5">
      {/* Control Centre Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">
            Admin Control Centre
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Complete store, product, pricing, print rates, discount, delivery, payment, staff RBAC, appearance &amp; printer configuration
            {settings.settings_updated_at ? (
              <span className="ml-2 text-slate-400">
                · Last saved {formatDateTimeIST(settings.settings_updated_at)} by {settings.settings_updated_by || 'Admin'}
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Defaults
          </button>
          {showSaveButton && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveSettings()}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-semibold"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          )}
        </div>
      </div>

      {/* Section Navigation */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
        {TAB_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
                active ? 'bg-white text-[#5B21B6] shadow-sm font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* A. BUSINESS SETTINGS */}
      {tab === 'business' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 max-w-4xl text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div className="flex items-center gap-3">
              {form.store_logo_url ? (
                <img src={form.store_logo_url} alt="Store Logo" className="w-14 h-14 rounded-xl object-cover border border-slate-200" />
              ) : (
                <div className="w-14 h-14 rounded-xl bg-violet-50 border border-violet-200 flex items-center justify-center text-[#5B21B6] font-bold">
                  LOGO
                </div>
              )}
              <div>
                <p className="font-semibold text-sm text-slate-900">Store Logo</p>
                <p className="text-slate-500">Shown on sidebar, customer storefront, login screen &amp; A4 invoices</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer font-medium text-slate-700">
                <Upload className="w-3.5 h-3.5" />
                {uploadingAsset === 'logo' ? 'Uploading...' : 'Upload Logo'}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadAsset('logo', e)} />
              </label>
              {form.store_logo_url && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, store_logo_url: '' })}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50"
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Store Name</label>
              <input value={form.store_name} onChange={(e) => setForm({ ...form, store_name: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Store Owner Name</label>
              <input value={form.owner_name || ''} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} placeholder="Dhanam" className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Tagline / Categories Line</label>
              <input value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Mobile Number</label>
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="9944491416" className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Contact Email</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="kmtraders1826@gmail.com" className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Address Line 1</label>
              <input value={form.address_line1} onChange={(e) => setForm({ ...form, address_line1: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Address Line 2</label>
              <input value={form.address_line2} onChange={(e) => setForm({ ...form, address_line2: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">City &amp; Pincode</label>
              <input value={form.city_pincode} onChange={(e) => setForm({ ...form, city_pincode: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">State &amp; Country</label>
              <input value={form.state_country} onChange={(e) => setForm({ ...form, state_country: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Opening Time</label>
              <input type="time" value={form.business_hours_open} onChange={(e) => setForm({ ...form, business_hours_open: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Closing Time</label>
              <input type="time" value={form.business_hours_close} onChange={(e) => setForm({ ...form, business_hours_close: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Currency</label>
              <select
                value={form.currency}
                onChange={(e) =>
                  setForm({
                    ...form,
                    currency: e.target.value,
                    currency_symbol: e.target.value === 'INR' ? '₹' : '$',
                  })
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Timezone</label>
              <input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.business_hours_confirmed)}
              onChange={(e) => setForm({ ...form, business_hours_confirmed: e.target.checked })}
              className="rounded accent-[#5B21B6]"
            />
            Store opening &amp; closing hours confirmed — show hours on public login page
          </label>

          <div className="p-4 rounded-lg border border-amber-200 bg-amber-50/50 space-y-2.5">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_holiday}
                onChange={(e) => setForm({ ...form, is_holiday: e.target.checked })}
                className="rounded accent-amber-700"
              />
              Store Holiday / Temporary Closure Mode (blocks new customer online orders)
            </label>
            <input
              value={form.holiday_note}
              onChange={(e) => setForm({ ...form, holiday_note: e.target.value })}
              placeholder="Holiday notice shown to customers..."
              className="w-full h-9 px-3 rounded-lg border border-amber-200 bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200">
            <div className="flex items-center gap-2 pt-4">
              <input type="checkbox" checked={form.tax_enabled} onChange={(e) => setForm({ ...form, tax_enabled: e.target.checked })} className="rounded accent-[#5B21B6]" />
              <span className="font-medium text-slate-700">Enable GST / Tax on Invoices</span>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Default Tax (%)</label>
              <input type="number" step="0.5" min="0" value={form.default_tax_pct} onChange={(e) => setForm({ ...form, default_tax_pct: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">GSTIN (optional)</label>
              <input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Invoice Footer &amp; Terms</label>
            <input value={form.invoice_footer} onChange={(e) => setForm({ ...form, invoice_footer: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-300" />
          </div>

          {/* WhatsApp Business & Templates */}
          <div className="rounded-xl border border-violet-200 bg-violet-50/30 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-[#5B21B6]" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">WhatsApp Business Settings &amp; Templates</h3>
                  <p className="text-[11px] text-slate-600">
                    Click-to-Chat (wa.me) links work out of the box. Cloud API test verifies live Meta WhatsApp credentials if configured.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={waTestState.testing}
                onClick={handleTestWhatsApp}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-violet-300 bg-white hover:bg-violet-50 text-[#5B21B6] font-semibold"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                {waTestState.testing ? 'Testing...' : 'Test WhatsApp Cloud API'}
              </button>
            </div>

            {(waTestState.result || waTestState.error) && (
              <div
                className={`rounded-lg border px-3 py-2.5 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                  waTestState.error
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                }`}
              >
                <span>{waTestState.error || waTestState.result}</span>
                <a
                  href={waTestState.fallbackUrl || buildWhatsAppUrl(form.whatsapp_number || form.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                >
                  Open wa.me Click-to-Chat
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">WhatsApp Business Number</label>
                <input
                  value={form.whatsapp_number || ''}
                  onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
                  placeholder="9944491416"
                  className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <div className="flex flex-col justify-end gap-1.5">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={form.whatsapp_enabled !== false}
                    onChange={(e) => setForm({ ...form, whatsapp_enabled: e.target.checked })}
                    className="rounded accent-[#5B21B6]"
                  />
                  Enable WhatsApp Business &amp; Storefront Support
                </label>
                <div className="flex flex-wrap gap-4">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={Boolean(form.whatsapp_notify_order)}
                      onChange={(e) => setForm({ ...form, whatsapp_notify_order: e.target.checked })}
                      className="rounded accent-[#5B21B6]"
                    />
                    Order receipts
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={Boolean(form.whatsapp_notify_status)}
                      onChange={(e) => setForm({ ...form, whatsapp_notify_status: e.target.checked })}
                      className="rounded accent-[#5B21B6]"
                    />
                    Status updates
                  </label>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-violet-200/70">
              {(
                [
                  ['order_placed', 'Order Placed Template'],
                  ['order_ready', 'Order Ready Template'],
                  ['out_for_delivery', 'Out for Delivery Template'],
                  ['delivered', 'Delivered Template'],
                  ['enquiry', 'Customer Enquiry Template'],
                ] as const
              ).map(([tplKey, label]) => (
                <div key={tplKey} className={tplKey === 'enquiry' ? 'sm:col-span-2' : ''}>
                  <label className="block font-medium text-slate-700 mb-1">{label}</label>
                  <textarea
                    rows={2}
                    value={waTemplates[tplKey] || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        whatsapp_templates: {
                          ...waTemplates,
                          [tplKey]: e.target.value,
                        },
                      })
                    }
                    className="w-full p-2 rounded-lg border border-slate-300 bg-white text-[11px]"
                  />
                </div>
              ))}
            </div>
          </div>
        </form>
      )}

      {/* B. PRODUCT SETTINGS */}
      {tab === 'products' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-w-4xl text-xs">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Categories, Units &amp; Stock Defaults</h2>
            <div className="space-y-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Product Categories (comma-separated)</label>
                <input
                  value={(form.categories || []).join(', ')}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      categories: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                    })
                  }
                  className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Measurement Units (comma-separated)</label>
                <input
                  value={(form.product_units || []).join(', ')}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      product_units: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                    })
                  }
                  className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Default Min Stock</label>
              <input type="number" min="0" value={form.default_min_stock} onChange={(e) => setForm({ ...form, default_min_stock: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Default Max Stock</label>
              <input type="number" min="1" value={form.default_max_stock} onChange={(e) => setForm({ ...form, default_max_stock: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Wholesale Min Qty</label>
              <input type="number" min="1" value={form.default_wholesale_min_qty} onChange={(e) => setForm({ ...form, default_wholesale_min_qty: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Default Rack Number</label>
              <input value={form.default_rack} onChange={(e) => setForm({ ...form, default_rack: e.target.value })} placeholder="e.g., A1" className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Default Barcode Format</label>
              <select
                value={form.barcode_format}
                onChange={(e) => setForm({ ...form, barcode_format: e.target.value as 'CODE128' | 'EAN13' })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="CODE128">CODE128 (Store Prefix + SKU)</option>
                <option value="EAN13">EAN-13 (13-Digit GS1 Standard)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">CODE128 Barcode Prefix</label>
              <input value={form.barcode_prefix} onChange={(e) => setForm({ ...form, barcode_prefix: e.target.value })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-3 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={form.default_product_visible}
                onChange={(e) => setForm({ ...form, default_product_visible: e.target.checked })}
                className="rounded accent-[#5B21B6]"
              />
              New products visible to customers by default
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={form.default_product_available}
                onChange={(e) => setForm({ ...form, default_product_available: e.target.checked })}
                className="rounded accent-[#5B21B6]"
              />
              New products marked available for online orders by default
            </label>
          </div>
        </form>
      )}

      {/* C. PRICING SETTINGS + PRINT SERVICE PRICE CONTROL */}
      {tab === 'pricing' && (
        <form onSubmit={handleSaveSettings} className="space-y-5 max-w-5xl text-xs">
          {/* Print Service Price Control */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Print Service Price Control (Live Rates)</h2>
                <p className="text-slate-500 mt-0.5">
                  Changes immediately update new Print Service counter bills and customer document upload estimates. Historical completed jobs keep their recorded price.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 pt-1">
                {(
                  [
                    ['print_bw_enabled', 'B&W Print'],
                    ['print_color_enabled', 'Colour Print'],
                    ['print_xerox_enabled', 'Xerox'],
                    ['print_scan_enabled', 'Scanning'],
                  ] as const
                ).map(([field, label]) => (
                  <label key={field} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
                    <input
                      type="checkbox"
                      checked={form.print_pricing[field] !== false}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, [field]: e.target.checked },
                        })
                      }
                      className="rounded accent-[#5B21B6]"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Black & White Printing */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                <h3 className="font-semibold text-slate-900">Black &amp; White Printing</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-600 mb-1">Single Side (₹/page)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.bw_single_side}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_rate_bw: Number(e.target.value),
                          print_pricing: { ...form.print_pricing, bw_single_side: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Double Side (₹/page)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.bw_double_side}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, bw_double_side: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Multi-Copy Threshold</label>
                    <input
                      type="number"
                      min="1"
                      value={form.print_pricing.bw_bulk_threshold}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, bw_bulk_threshold: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Bulk Discount (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="90"
                      value={form.print_pricing.bw_bulk_discount_pct}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, bw_bulk_discount_pct: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                </div>
              </div>

              {/* Colour Printing */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                <h3 className="font-semibold text-slate-900">Colour Printing</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-600 mb-1">Normal Colour (₹)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.color_normal}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_rate_color: Number(e.target.value),
                          print_pricing: { ...form.print_pricing, color_normal: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">High Quality (₹)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.color_high_quality}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, color_high_quality: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Full-Page Photo (₹)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.color_full_page}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, color_full_page: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Bulk Threshold</label>
                    <input
                      type="number"
                      min="1"
                      value={form.print_pricing.color_bulk_threshold}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, color_bulk_threshold: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Bulk Discount (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="90"
                      value={form.print_pricing.color_bulk_discount_pct}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, color_bulk_discount_pct: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                </div>
              </div>

              {/* Xerox */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                <h3 className="font-semibold text-slate-900">Xerox / Photocopy</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-600 mb-1">Single Side (₹/page)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.xerox_single_side}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_rate_xerox: Number(e.target.value),
                          print_pricing: { ...form.print_pricing, xerox_single_side: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Double Side (₹/page)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.xerox_double_side}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, xerox_double_side: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Bulk Threshold</label>
                    <input
                      type="number"
                      min="1"
                      value={form.print_pricing.xerox_bulk_threshold}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, xerox_bulk_threshold: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Bulk Discount (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="90"
                      value={form.print_pricing.xerox_bulk_discount_pct}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, xerox_bulk_discount_pct: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-slate-600 mb-1">Minimum Xerox Qty</label>
                    <input
                      type="number"
                      min="1"
                      value={form.print_pricing.xerox_min_qty ?? 1}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, xerox_min_qty: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                </div>
              </div>

              {/* Scanning */}
              <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                <h3 className="font-semibold text-slate-900">Scanning &amp; PDF Conversion</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-600 mb-1">Per Page Scan (₹)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.scan_per_page}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_rate_scan: Number(e.target.value),
                          print_pricing: { ...form.print_pricing, scan_per_page: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Multi-Page Rate (₹)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.scan_bulk_rate}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, scan_bulk_rate: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Multi-Page Threshold</label>
                    <input
                      type="number"
                      min="1"
                      value={form.print_pricing.scan_bulk_threshold}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, scan_bulk_threshold: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">PDF Conversion Fee (₹)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={form.print_pricing.scan_pdf_conversion_fee}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          print_pricing: { ...form.print_pricing, scan_pdf_conversion_fee: Number(e.target.value) },
                        })
                      }
                      className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Custom Print Services */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h3 className="font-semibold text-slate-900">Custom Print / Finishing Services</h3>
              <div className="space-y-2">
                {(form.print_pricing.custom_services || []).map((svc, idx) => (
                  <div key={svc.id} className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <input
                      value={svc.name}
                      onChange={(e) => {
                        const next = [...form.print_pricing.custom_services];
                        next[idx] = { ...svc, name: e.target.value };
                        setForm({ ...form, print_pricing: { ...form.print_pricing, custom_services: next } });
                      }}
                      className="col-span-4 h-8 px-2 rounded border border-slate-300 bg-white"
                    />
                    <input
                      value={svc.unit_label}
                      onChange={(e) => {
                        const next = [...form.print_pricing.custom_services];
                        next[idx] = { ...svc, unit_label: e.target.value };
                        setForm({ ...form, print_pricing: { ...form.print_pricing, custom_services: next } });
                      }}
                      className="col-span-2 h-8 px-2 rounded border border-slate-300 bg-white"
                      placeholder="unit"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={svc.rate}
                      onChange={(e) => {
                        const next = [...form.print_pricing.custom_services];
                        next[idx] = { ...svc, rate: Number(e.target.value) };
                        setForm({ ...form, print_pricing: { ...form.print_pricing, custom_services: next } });
                      }}
                      className="col-span-2 h-8 px-2 font-mono rounded border border-slate-300 bg-white"
                      title="Rate per unit"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={svc.extra_charge}
                      onChange={(e) => {
                        const next = [...form.print_pricing.custom_services];
                        next[idx] = { ...svc, extra_charge: Number(e.target.value) };
                        setForm({ ...form, print_pricing: { ...form.print_pricing, custom_services: next } });
                      }}
                      className="col-span-2 h-8 px-2 font-mono rounded border border-slate-300 bg-white"
                      title="Extra charge"
                    />
                    <div className="col-span-2 flex items-center justify-end gap-2">
                        <input
                          type="checkbox"
                          checked={svc.enabled}
                          onChange={(e) => {
                            const next = [...form.print_pricing.custom_services];
                            next[idx] = { ...svc, enabled: e.target.checked };
                            setForm({ ...form, print_pricing: { ...form.print_pricing, custom_services: next } });
                          }}
                          className="rounded accent-[#5B21B6]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = form.print_pricing.custom_services.filter((_, i) => i !== idx);
                            setForm({ ...form, print_pricing: { ...form.print_pricing, custom_services: next } });
                          }}
                          className="text-rose-600 hover:bg-rose-50 p-1 rounded"
                          aria-label="Remove custom print service"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
              <div className="grid grid-cols-12 items-center gap-2">
                <input
                  value={newCustomPrint.name}
                  onChange={(e) => setNewCustomPrint({ ...newCustomPrint, name: e.target.value })}
                  placeholder="New service (e.g., ID Card Print)"
                  className="col-span-4 h-8 px-2.5 rounded border border-slate-300"
                />
                <input
                  value={newCustomPrint.unit_label}
                  onChange={(e) => setNewCustomPrint({ ...newCustomPrint, unit_label: e.target.value })}
                  placeholder="Unit (card)"
                  className="col-span-2 h-8 px-2.5 rounded border border-slate-300"
                />
                <input
                  type="number"
                  min="0"
                  value={newCustomPrint.rate}
                  onChange={(e) => setNewCustomPrint({ ...newCustomPrint, rate: Number(e.target.value) })}
                  placeholder="Rate ₹"
                  className="col-span-2 h-8 px-2.5 font-mono rounded border border-slate-300"
                />
                <input
                  type="number"
                  min="0"
                  value={newCustomPrint.extra_charge}
                  onChange={(e) => setNewCustomPrint({ ...newCustomPrint, extra_charge: Number(e.target.value) })}
                  placeholder="Extra ₹"
                  className="col-span-2 h-8 px-2.5 font-mono rounded border border-slate-300"
                />
                <button
                  type="button"
                  onClick={handleAddCustomPrint}
                  className="col-span-2 inline-flex items-center justify-center gap-1 h-8 rounded bg-slate-900 text-white font-medium hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            </div>

            {/* Paper Size Rates */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <h3 className="font-semibold text-slate-900">Paper Size Multipliers &amp; Surcharges</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {paperSizesList.map((ps) => (
                  <div key={ps.size} className="rounded-lg border border-slate-200 p-3 space-y-2 bg-slate-50/70">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">{ps.size}</span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-700">
                        <input
                          type="checkbox"
                          checked={ps.enabled}
                          onChange={(e) => {
                            const next = paperSizesList.map((item) =>
                              item.size === ps.size ? { ...item, enabled: e.target.checked } : item
                            );
                            setForm({ ...form, print_pricing: { ...form.print_pricing, paper_sizes: next } });
                          }}
                          className="rounded accent-[#5B21B6]"
                        />
                        Enabled
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">Multiplier (×)</label>
                        <input
                          type="number"
                          step="0.05"
                          min="0.5"
                          value={ps.multiplier}
                          onChange={(e) => {
                            const next = paperSizesList.map((item) =>
                              item.size === ps.size ? { ...item, multiplier: Number(e.target.value) } : item
                            );
                            setForm({ ...form, print_pricing: { ...form.print_pricing, paper_sizes: next } });
                          }}
                          className="w-full h-8 px-2 font-mono rounded border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">Surcharge (₹)</label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={ps.surcharge}
                          onChange={(e) => {
                            const next = paperSizesList.map((item) =>
                              item.size === ps.size ? { ...item, surcharge: Number(e.target.value) } : item
                            );
                            setForm({ ...form, print_pricing: { ...form.print_pricing, paper_sizes: next } });
                          }}
                          className="w-full h-8 px-2 font-mono rounded border border-slate-300 bg-white"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Water Supply & Utility Service Pricing */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Dhanam Waters (20L Can) Pricing</h2>
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.utility_pricing.water_supply_enabled !== false}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        utility_pricing: { ...form.utility_pricing, water_supply_enabled: e.target.checked },
                      })
                    }
                    className="rounded accent-[#5B21B6]"
                  />
                  Service Enabled
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Water Refill Rate (₹/can)</label>
                  <input type="number" min="0" value={form.water_can_price} onChange={(e) => setForm({ ...form, water_can_price: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Can Deposit (₹)</label>
                  <input type="number" min="0" value={form.water_can_deposit} onChange={(e) => setForm({ ...form, water_can_deposit: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Can Barcode</label>
                  <input value={form.water_can_barcode} onChange={(e) => setForm({ ...form, water_can_barcode: e.target.value })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
                </div>
                <label className="flex items-center gap-2 pt-5 cursor-pointer">
                  <input type="checkbox" checked={form.water_can_deposit_enabled} onChange={(e) => setForm({ ...form, water_can_deposit_enabled: e.target.checked })} className="rounded accent-[#5B21B6]" />
                  Require Can Deposit
                </label>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Money Transfer &amp; Mobile Recharge Fees</h2>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Transfer Fee (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={form.utility_pricing.money_transfer_fee_pct}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        utility_pricing: { ...form.utility_pricing, money_transfer_fee_pct: Number(e.target.value) },
                      })
                    }
                    className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Min Transfer Fee (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.utility_pricing.money_transfer_min_fee}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        utility_pricing: { ...form.utility_pricing, money_transfer_min_fee: Number(e.target.value) },
                      })
                    }
                    className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Recharge Charge (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.utility_pricing.mobile_recharge_fee_flat}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        utility_pricing: { ...form.utility_pricing, mobile_recharge_fee_flat: Number(e.target.value) },
                      })
                    }
                    className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-5 pt-1">
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.utility_pricing.money_transfer_enabled !== false}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        utility_pricing: { ...form.utility_pricing, money_transfer_enabled: e.target.checked },
                      })
                    }
                    className="rounded accent-[#5B21B6]"
                  />
                  Money Transfer Enabled
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.utility_pricing.mobile_recharge_enabled !== false}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        utility_pricing: { ...form.utility_pricing, mobile_recharge_enabled: e.target.checked },
                      })
                    }
                    className="rounded accent-[#5B21B6]"
                  />
                  Mobile Recharge Enabled
                </label>
              </div>
              <p className="text-slate-500">
                Individual product retail/wholesale/special prices are managed directly in the Products tab.
              </p>
            </div>
          </div>
        </form>
      )}

      {/* D. DISCOUNT SETTINGS */}
      {tab === 'discounts' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 max-w-4xl text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Maximum Allowed Discount Cap (%)</label>
              <input type="number" min="0" max="90" value={form.max_discount_pct} onChange={(e) => setForm({ ...form, max_discount_pct: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Extra Wholesale Bill Discount (%)</label>
              <input
                type="number"
                min="0"
                max="50"
                value={form.discounts.wholesale_extra_discount_pct}
                onChange={(e) =>
                  setForm({
                    ...form,
                    discounts: { ...form.discounts, wholesale_extra_discount_pct: Number(e.target.value) },
                  })
                }
                className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
              />
            </div>
            <label className="flex items-center gap-2 pt-5 cursor-pointer font-medium text-slate-700">
              <input
                type="checkbox"
                checked={form.discounts.combo_discounts_enabled}
                onChange={(e) =>
                  setForm({ ...form, discounts: { ...form.discounts, combo_discounts_enabled: e.target.checked } })
                }
                className="rounded accent-[#5B21B6]"
              />
              Enable Combo Bundle Offers
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-slate-200">
            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <label className="flex items-center gap-2 font-semibold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.discounts.global_discount_enabled}
                  onChange={(e) =>
                    setForm({ ...form, discounts: { ...form.discounts, global_discount_enabled: e.target.checked } })
                  }
                  className="rounded accent-[#5B21B6]"
                />
                Global Storewide Discount
              </label>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={form.discounts.global_discount_type}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      discounts: { ...form.discounts, global_discount_type: e.target.value as 'percentage' | 'fixed' },
                    })
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed Amount (₹)</option>
                </select>
                <input
                  type="number"
                  min="0"
                  value={form.discounts.global_discount_value}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      discounts: { ...form.discounts, global_discount_value: Number(e.target.value) },
                    })
                  }
                  className="h-9 px-3 font-mono rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4 space-y-3">
              <p className="font-semibold text-slate-900">Minimum Order Value Discount</p>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-600 mb-1">Min Order (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.discounts.min_order_discount_threshold}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        discounts: { ...form.discounts, min_order_discount_threshold: Number(e.target.value) },
                      })
                    }
                    className="w-full h-9 px-2 font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Type</label>
                  <select
                    value={form.discounts.min_order_discount_type}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        discounts: { ...form.discounts, min_order_discount_type: e.target.value as 'percentage' | 'fixed' },
                      })
                    }
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="percentage">%</option>
                    <option value="fixed">₹</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Discount Value</label>
                  <input
                    type="number"
                    min="0"
                    value={form.discounts.min_order_discount_value}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        discounts: { ...form.discounts, min_order_discount_value: Number(e.target.value) },
                      })
                    }
                    className="w-full h-9 px-2 font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <h3 className="font-semibold text-slate-900">Category-wise Automatic Discounts (%)</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {(form.categories || []).map((cat) => (
                <div key={cat} className="rounded-lg border border-slate-200 p-2.5">
                  <label className="block font-medium text-slate-700 mb-1 truncate">{cat}</label>
                  <input
                    type="number"
                    min="0"
                    max={form.max_discount_pct}
                    value={form.discounts.category_discounts?.[cat] ?? 0}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        discounts: {
                          ...form.discounts,
                          category_discounts: {
                            ...(form.discounts.category_discounts || {}),
                            [cat]: Number(e.target.value),
                          },
                        },
                      })
                    }
                    className="w-full h-8 px-2.5 font-mono rounded border border-slate-300"
                  />
                </div>
              ))}
            </div>
          </div>
        </form>
      )}

      {/* E. DELIVERY SETTINGS */}
      {tab === 'delivery' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-w-4xl text-xs">
          <label className="flex items-center gap-2 font-semibold text-sm text-slate-900 cursor-pointer">
            <input
              type="checkbox"
              checked={form.delivery_enabled}
              onChange={(e) => setForm({ ...form, delivery_enabled: e.target.checked })}
              className="rounded accent-[#5B21B6]"
            />
            Enable Local Home Delivery for Customers
          </label>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Minimum Order Amount (₹)</label>
              <input type="number" min="0" value={form.min_order_amount} onChange={(e) => setForm({ ...form, min_order_amount: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Base Delivery Charge (₹)</label>
              <input type="number" min="0" value={form.delivery_charge} onChange={(e) => setForm({ ...form, delivery_charge: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Free Delivery Above (₹)</label>
              <input type="number" min="0" value={form.free_delivery_threshold} onChange={(e) => setForm({ ...form, free_delivery_threshold: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Service Radius (km)</label>
              <input type="number" min="1" max="100" value={form.delivery_distance_km} onChange={(e) => setForm({ ...form, delivery_distance_km: Number(e.target.value) })} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#5B21B6]" />
              <h3 className="font-semibold text-slate-900">Store GPS Origin &amp; Distance-Based Delivery Fee</h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Store Latitude</label>
                <input
                  type="number"
                  step="0.000001"
                  value={form.store_lat ?? 11.2449}
                  onChange={(e) => setForm({ ...form, store_lat: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Store Longitude</label>
                <input
                  type="number"
                  step="0.000001"
                  value={form.store_lng ?? 77.2695}
                  onChange={(e) => setForm({ ...form, store_lng: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Charge / km (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={form.delivery_charge_per_km ?? 0}
                  onChange={(e) => setForm({ ...form, delivery_charge_per_km: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Min Charge (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={form.min_delivery_charge ?? 0}
                  onChange={(e) => setForm({ ...form, min_delivery_charge: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Max Distance (km)</label>
                <input
                  type="number"
                  min="1"
                  max="150"
                  value={form.max_delivery_distance_km ?? form.delivery_distance_km}
                  onChange={(e) => setForm({ ...form, max_delivery_distance_km: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Extra Fee (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={form.additional_delivery_charge ?? 0}
                  onChange={(e) => setForm({ ...form, additional_delivery_charge: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-900">Area / Pincode Flat Delivery Charges</h3>
                <p className="text-[11px] text-slate-500">Matched against customer delivery pincode or area name before falling back to distance fee.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next: AreaDeliveryCharge[] = [
                    ...(form.area_delivery_charges || []),
                    { area: '', pincode: '', charge: 20, max_km: 5, enabled: true },
                  ];
                  setForm({ ...form, area_delivery_charges: next });
                }}
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Area Rule
              </button>
            </div>
            {(form.area_delivery_charges || []).length === 0 ? (
              <p className="text-slate-500 italic">No custom area rules configured yet.</p>
            ) : (
              <div className="space-y-2">
                {(form.area_delivery_charges || []).map((rule, idx) => (
                  <div key={idx} className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
                    <input
                      value={rule.area}
                      onChange={(e) => {
                        const next = [...(form.area_delivery_charges || [])];
                        next[idx] = { ...rule, area: e.target.value };
                        setForm({ ...form, area_delivery_charges: next });
                      }}
                      placeholder="Area name (e.g., Cheyur)"
                      className="col-span-4 h-8 px-2 rounded border border-slate-300 bg-white"
                    />
                    <input
                      value={rule.pincode}
                      onChange={(e) => {
                        const next = [...(form.area_delivery_charges || [])];
                        next[idx] = { ...rule, pincode: e.target.value };
                        setForm({ ...form, area_delivery_charges: next });
                      }}
                      placeholder="641655"
                      className="col-span-2 h-8 px-2 font-mono rounded border border-slate-300 bg-white"
                    />
                    <input
                      type="number"
                      min="0"
                      value={rule.charge}
                      onChange={(e) => {
                        const next = [...(form.area_delivery_charges || [])];
                        next[idx] = { ...rule, charge: Number(e.target.value) };
                        setForm({ ...form, area_delivery_charges: next });
                      }}
                      placeholder="₹ Fee"
                      className="col-span-2 h-8 px-2 font-mono rounded border border-slate-300 bg-white"
                      title="Delivery charge ₹"
                    />
                    <input
                      type="number"
                      min="0"
                      value={rule.max_km ?? 5}
                      onChange={(e) => {
                        const next = [...(form.area_delivery_charges || [])];
                        next[idx] = { ...rule, max_km: Number(e.target.value) };
                        setForm({ ...form, area_delivery_charges: next });
                      }}
                      placeholder="Max km"
                      className="col-span-2 h-8 px-2 font-mono rounded border border-slate-300 bg-white"
                      title="Max radius (km)"
                    />
                    <div className="col-span-2 flex items-center justify-end gap-2">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) => {
                          const next = [...(form.area_delivery_charges || [])];
                          next[idx] = { ...rule, enabled: e.target.checked };
                          setForm({ ...form, area_delivery_charges: next });
                        }}
                        className="rounded accent-[#5B21B6]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = (form.area_delivery_charges || []).filter((_, i) => i !== idx);
                          setForm({ ...form, area_delivery_charges: next });
                        }}
                        className="text-rose-600 hover:bg-rose-50 p-1 rounded"
                        aria-label="Remove area delivery rule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Delivery Time Slots (one per line)</label>
              <textarea
                rows={4}
                value={(form.delivery_time_slots || []).join('\n')}
                onChange={(e) =>
                  setForm({
                    ...form,
                    delivery_time_slots: e.target.value.split('\n').map((s) => s.trim()).filter(Boolean),
                  })
                }
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Default Delivery Person</label>
              <select
                value={form.default_delivery_person_id ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    default_delivery_person_id: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Manual assignment per order</option>
                {deliveryTeam.map((dp) => (
                  <option key={dp.id} value={dp.id}>
                    {dp.full_name} ({dp.mobile})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </form>
      )}

      {/* F. PAYMENT SETTINGS */}
      {tab === 'payments' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-w-4xl text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-slate-700">
            Active payment methods: <strong>{enabledPaymentCount}</strong> of 3. At least one payment method must remain enabled at all times.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={form.payment_cash_enabled}
                onChange={(e) => togglePaymentMethod('payment_cash_enabled', e.target.checked)}
                className="mt-0.5 rounded accent-[#5B21B6]"
              />
              <div>
                <p className="font-semibold text-slate-900">Cash / COD</p>
                <p className="text-slate-500 mt-0.5">Counter cash &amp; Cash on Delivery</p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={form.payment_paytm_enabled}
                onChange={(e) => togglePaymentMethod('payment_paytm_enabled', e.target.checked)}
                className="mt-0.5 rounded accent-[#5B21B6]"
              />
              <div>
                <p className="font-semibold text-slate-900">Paytm / UPI QR</p>
                <p className="text-slate-500 mt-0.5">Merchant QR + Soundbox verification</p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-4 cursor-pointer">
              <input
                type="checkbox"
                checked={form.payment_razorpay_enabled}
                onChange={(e) => togglePaymentMethod('payment_razorpay_enabled', e.target.checked)}
                className="mt-0.5 rounded accent-[#5B21B6]"
              />
              <div>
                <p className="font-semibold text-slate-900">Razorpay Gateway</p>
                <p className="text-slate-500 mt-0.5">Online cards, netbanking &amp; UPI</p>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Paytm Merchant UPI ID (VPA)</label>
              <input value={form.paytm_upi_id} onChange={(e) => setForm({ ...form, paytm_upi_id: e.target.value })} placeholder="paytm.s38mno4@pty" className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Merchant Display Name</label>
              <input value={form.paytm_merchant_name} onChange={(e) => setForm({ ...form, paytm_merchant_name: e.target.value })} placeholder="KAMALESH P" className="w-full h-9 px-3 rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
            <div className="sm:col-span-4 flex justify-center">
              <QrCodeDisplay
                src={form.paytm_qr_image_url || STORE_ASSETS.paytmQr}
                merchantName={form.paytm_merchant_name || 'KAMALESH P'}
                label={form.paytm_upi_id || 'paytm.s38mno4@pty'}
                size={150}
              />
            </div>
            <div className="sm:col-span-8 space-y-2.5">
              <p className="font-semibold text-sm text-slate-900">Official Paytm / UPI Merchant QR Image</p>
              <p className="text-slate-500 leading-relaxed">
                Shown to customers at Online Checkout &amp; My Orders and to cashiers in POS Billing / Payments. Customers enter their 12-digit UTR number after paying so you can verify and confirm credit manually.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer font-medium text-slate-700">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingAsset === 'paytm_qr' ? 'Uploading QR...' : 'Upload Custom Paytm QR'}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadAsset('paytm_qr', e)} />
                </label>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, paytm_qr_image_url: STORE_ASSETS.paytmQr })}
                  className="h-8 px-3 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium"
                >
                  Use Default Official Paytm QR
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-3 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={form.payment_verification_required_for_upi}
                onChange={(e) => setForm({ ...form, payment_verification_required_for_upi: e.target.checked })}
                className="rounded accent-[#5B21B6]"
              />
              Require manual UTR/Soundbox verification for UPI payments
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={form.paytm_soundbox_enabled}
                onChange={(e) => setForm({ ...form, paytm_soundbox_enabled: e.target.checked })}
                className="rounded accent-[#5B21B6]"
              />
              Paytm Soundbox Enabled
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={form.refunds_enabled}
                onChange={(e) => setForm({ ...form, refunds_enabled: e.target.checked })}
                className="rounded accent-[#5B21B6]"
              />
              Allow Admin Payment Refunds
            </label>
          </div>
        </form>
      )}

      {/* G. STAFF SETTINGS & PASSWORD SECURITY */}
      {tab === 'staff' && (
        <div className="space-y-5">
          {isAdmin ? (
            <StaffManagementPage embedded settings={form} />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-5 text-xs text-slate-600">
              Staff &amp; Delivery user creation and permission control require the primary Store Admin role.
            </div>
          )}

          {/* Change Own Password */}
          <form onSubmit={handleChangeSelfPassword} className="bg-white border border-slate-200 rounded-xl p-5 max-w-2xl space-y-3 text-xs">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#5B21B6]" />
              <h3 className="text-sm font-semibold text-slate-900">Change My Account Password</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="password"
                required
                placeholder="Current password"
                value={selfPw.current_password}
                onChange={(e) => setSelfPw({ ...selfPw, current_password: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="New password (min 6)"
                value={selfPw.new_password}
                onChange={(e) => setSelfPw({ ...selfPw, new_password: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Confirm new password"
                value={selfPw.confirm_password}
                onChange={(e) => setSelfPw({ ...selfPw, confirm_password: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <button
              type="submit"
              disabled={changingSelfPw}
              className="h-8 px-4 rounded-lg bg-slate-900 text-white font-medium hover:bg-slate-800"
            >
              {changingSelfPw ? 'Updating...' : 'Update My Password'}
            </button>
          </form>
        </div>
      )}

      {/* H. NOTIFICATION SETTINGS */}
      {tab === 'notifications' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-w-3xl text-xs">
          <label className="flex items-center gap-2 font-semibold text-sm text-slate-900 cursor-pointer">
            <input
              type="checkbox"
              checked={form.notification_prefs.master_enabled}
              onChange={(e) =>
                setForm({
                  ...form,
                  notification_prefs: { ...form.notification_prefs, master_enabled: e.target.checked },
                })
              }
              className="rounded accent-[#5B21B6]"
            />
            Enable Store Notification Alerts
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
            {(
              [
                ['new_order', 'New Customer Order Alerts'],
                ['payment', 'Payment & UPI Verification Alerts'],
                ['low_stock', 'Low Stock & Out-of-Stock Alerts'],
                ['delivery', 'Delivery Assignment & Completion Alerts'],
                ['print_request', 'New Print Upload Requests'],
              ] as const
            ).map(([k, lbl]) => (
              <label key={k} className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.notification_prefs[k]}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      notification_prefs: { ...form.notification_prefs, [k]: e.target.checked },
                    })
                  }
                  className="rounded accent-[#5B21B6]"
                />
                <span className="font-medium text-slate-800">{lbl}</span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-3 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
              <input
                type="checkbox"
                checked={form.voice_notifications_enabled}
                onChange={(e) => setForm({ ...form, voice_notifications_enabled: e.target.checked })}
                className="rounded accent-[#5B21B6]"
              />
              Enable Spoken Voice Announcements
            </label>
            <select
              value={form.voice_language}
              onChange={(e) => setForm({ ...form, voice_language: e.target.value as 'en-IN' | 'ta-IN' })}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white"
            >
              <option value="en-IN">English (India)</option>
              <option value="ta-IN">Tamil (India)</option>
            </select>
          </div>
        </form>
      )}

      {/* I. APPEARANCE SETTINGS */}
      {tab === 'appearance' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 max-w-4xl text-xs">
          <div className="rounded-lg border border-violet-200 bg-violet-50/40 p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-slate-900">Brand Palette Presets</p>
              <p className="text-[11px] text-slate-600">One-click Navy, Royal Purple &amp; Coral theme combinations</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Dhanam Signature', primary: '#5B21B6', secondary: '#EA580C' },
                { label: 'Royal Indigo', primary: '#4338CA', secondary: '#F97316' },
                { label: 'Midnight Navy', primary: '#0F172A', secondary: '#7C3AED' },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      appearance: {
                        ...form.appearance,
                        primary_color: preset.primary,
                        secondary_color: preset.secondary,
                      },
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-medium text-slate-800"
                >
                  <span className="w-3 h-3 rounded-full" style={{ backgroundColor: preset.primary }} />
                  <span className="w-3 h-3 rounded-full -ml-1" style={{ backgroundColor: preset.secondary }} />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Theme Mode</label>
              <select
                value={form.appearance.theme_mode}
                onChange={(e) =>
                  setForm({
                    ...form,
                    appearance: { ...form.appearance, theme_mode: e.target.value as 'light' | 'dark' },
                  })
                }
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="light">Light Workspace</option>
                <option value="dark">Dark Workspace</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Primary Accent Colour</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.appearance.primary_color}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      appearance: { ...form.appearance, primary_color: e.target.value },
                    })
                  }
                  className="h-9 w-12 rounded border border-slate-300 cursor-pointer"
                />
                <input
                  value={form.appearance.primary_color}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      appearance: { ...form.appearance, primary_color: e.target.value },
                    })
                  }
                  className="h-9 w-full px-2 font-mono rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Secondary Accent Colour</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.appearance.secondary_color}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      appearance: { ...form.appearance, secondary_color: e.target.value },
                    })
                  }
                  className="h-9 w-12 rounded border border-slate-300 cursor-pointer"
                />
                <input
                  value={form.appearance.secondary_color}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      appearance: { ...form.appearance, secondary_color: e.target.value },
                    })
                  }
                  className="h-9 w-full px-2 font-mono rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Sidebar &amp; Density</label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={form.appearance.sidebar_mode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      appearance: { ...form.appearance, sidebar_mode: e.target.value as 'expanded' | 'compact' },
                    })
                  }
                  className="h-9 px-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="expanded">Expanded</option>
                  <option value="compact">Compact</option>
                </select>
                <select
                  value={form.appearance.dashboard_layout}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      appearance: { ...form.appearance, dashboard_layout: e.target.value as 'comfortable' | 'compact' },
                    })
                  }
                  className="h-9 px-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="comfortable">Standard</option>
                  <option value="compact">Dense</option>
                </select>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold text-sm text-slate-900">Storefront Banner Image</p>
                <p className="text-slate-500">Displayed in Customer Storefront hero section</p>
              </div>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer font-medium text-slate-700">
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingAsset === 'banner' ? 'Uploading...' : 'Upload Banner'}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => handleUploadAsset('banner', e)} />
                </label>
                {form.appearance.store_banner_url && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm({ ...form, appearance: { ...form.appearance, store_banner_url: '' } })
                    }
                    className="h-8 px-2.5 rounded-lg border border-slate-200 text-rose-600"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            {form.appearance.store_banner_url && (
              <img
                src={form.appearance.store_banner_url}
                alt="Store Banner Preview"
                className="h-32 w-full object-cover rounded-lg border border-slate-200"
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Homepage Hero Headline</label>
                <input
                  value={form.appearance.hero_headline}
                  onChange={(e) =>
                    setForm({ ...form, appearance: { ...form.appearance, hero_headline: e.target.value } })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Homepage Subtitle</label>
                <input
                  value={form.appearance.hero_subtitle}
                  onChange={(e) =>
                    setForm({ ...form, appearance: { ...form.appearance, hero_subtitle: e.target.value } })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3.5 space-y-2">
              <label className="flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.appearance.promo_banner_enabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      appearance: { ...form.appearance, promo_banner_enabled: e.target.checked },
                    })
                  }
                  className="rounded accent-[#5B21B6]"
                />
                Show Customer Homepage Announcement / Offer Strip
              </label>
              <input
                value={form.appearance.promo_banner_text}
                onChange={(e) =>
                  setForm({
                    ...form,
                    appearance: { ...form.appearance, promo_banner_text: e.target.value },
                  })
                }
                placeholder="e.g., Fresh organic vegetables arrived! Free home delivery on orders above ₹500."
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>

            <div className="rounded-lg border border-slate-200 p-4 space-y-2.5 bg-slate-50/70">
              <p className="font-semibold text-sm text-slate-900">Startup Cinematic Intro Experience</p>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-5">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.appearance.intro_enabled !== false}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          appearance: { ...form.appearance, intro_enabled: e.target.checked },
                        })
                      }
                      className="rounded accent-[#5B21B6]"
                    />
                    Play startup intro animation once per browser session
                  </label>
                  <label className="inline-flex items-center gap-2 font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.appearance.intro_reduced_motion)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          appearance: { ...form.appearance, intro_reduced_motion: e.target.checked },
                        })
                      }
                      className="rounded accent-[#5B21B6]"
                    />
                    Default to Reduced Motion mode (accessibility)
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.removeItem('dhanam_intro_played');
                    notify('Session intro flag cleared — reload page to preview startup animation.', 'info');
                  }}
                  className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-medium text-slate-700"
                >
                  Replay Intro Next Load
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* J. PRINTER & BARCODE LABEL SETTINGS */}
      {tab === 'printer' && (
        <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6 max-w-4xl text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-sm text-slate-900">
                Windows Local Print Agent · {agentStatus?.printer_name || form.printer_model || 'Canon PIXMA G3010'}
              </p>
              <p className="text-slate-600 mt-0.5">
                {agentStatus?.connected
                  ? 'Local Windows Print Agent is connected and polling print jobs for direct printing.'
                  : 'Browser A4 Print & PDF export is always active. Start the Windows Print Agent from Print Services when printing silently on Canon PIXMA G3010.'}
              </p>
            </div>
            <StatusText status={agentStatus?.connected ? 'Active' : 'Pending'} />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Canon PIXMA G3010 &amp; A4 Print Configuration</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Selected Store Printer</label>
                <input value={form.printer_model} onChange={(e) => setForm({ ...form, printer_model: e.target.value })} className="w-full h-9 px-3 rounded-lg border border-slate-300" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Default Invoice Layout</label>
                <select value={form.default_invoice_layout} onChange={(e) => setForm({ ...form, default_invoice_layout: e.target.value as 'a4' | 'compact' })} className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white">
                  <option value="a4">Full A4 Invoice</option>
                  <option value="compact">Compact A4 Half Bill</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Paper Size</label>
                <select
                  value={form.printer_config.paper_size}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: { ...form.printer_config, paper_size: e.target.value as 'A4' | 'Letter' },
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="A4">A4 (210mm × 297mm)</option>
                  <option value="Letter">Letter</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Print Orientation</label>
                <select
                  value={form.printer_config.orientation}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: { ...form.printer_config, orientation: e.target.value as 'portrait' | 'landscape' },
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Margin (mm)</label>
                  <input
                    type="number"
                    min="4"
                    max="25"
                    value={form.printer_config.margin_mm}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        printer_config: { ...form.printer_config, margin_mm: Number(e.target.value) },
                      })
                    }
                    className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Default Copies</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={form.printer_config.default_copies}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        printer_config: { ...form.printer_config, default_copies: Number(e.target.value) },
                      })
                    }
                    className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Windows PC Printer App Integration</h2>
              <p className="text-slate-500 mt-0.5">
                Configure how &ldquo;Open Windows Printer App&rdquo; launches the Canon / Windows printer utility on the counter PC when the Windows Local Print Agent is connected.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Default Print Launch Mode</label>
                <select
                  value={form.printer_config.printer_launch_mode || 'open_app'}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: {
                        ...form.printer_config,
                        printer_launch_mode: e.target.value as 'open_app' | 'silent_print' | 'browser',
                      },
                    })
                  }
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="open_app">Open Windows Printer Application (Agent)</option>
                  <option value="silent_print">Direct Silent Print via Canon Driver (Agent)</option>
                  <option value="browser">Standard Browser Print Preview</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Printer App Display Name</label>
                <input
                  value={form.printer_config.printer_app_name || ''}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: { ...form.printer_config, printer_app_name: e.target.value },
                    })
                  }
                  placeholder="Canon Print App / Windows Print Queue"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Windows Printer Application Executable Path (optional)</label>
                <input
                  value={form.printer_config.printer_app_path || ''}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: { ...form.printer_config, printer_app_path: e.target.value },
                    })
                  }
                  placeholder="C:\Program Files\Canon\Easy-PhotoPrint Editor\eppeditor.exe"
                  className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">App URI Protocol Fallback (optional)</label>
                <input
                  value={form.printer_config.printer_app_protocol || ''}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: { ...form.printer_config, printer_app_protocol: e.target.value },
                    })
                  }
                  placeholder="canonprint:"
                  className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Default A4 Barcode Label Layout</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div>
                <label className="block text-slate-600 mb-1">Label Width (mm)</label>
                <input
                  type="number"
                  min="30"
                  max="95"
                  value={form.printer_config.barcode_label.label_width_mm}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: {
                        ...form.printer_config,
                        barcode_label: { ...form.printer_config.barcode_label, label_width_mm: Number(e.target.value) },
                      },
                    })
                  }
                  className="w-full h-8 px-2 font-mono rounded border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Label Height (mm)</label>
                <input
                  type="number"
                  min="18"
                  max="60"
                  value={form.printer_config.barcode_label.label_height_mm}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: {
                        ...form.printer_config,
                        barcode_label: { ...form.printer_config.barcode_label, label_height_mm: Number(e.target.value) },
                      },
                    })
                  }
                  className="w-full h-8 px-2 font-mono rounded border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Sheet Margin (mm)</label>
                <input
                  type="number"
                  min="4"
                  max="20"
                  value={form.printer_config.barcode_label.sheet_margin_mm}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: {
                        ...form.printer_config,
                        barcode_label: { ...form.printer_config.barcode_label, sheet_margin_mm: Number(e.target.value) },
                      },
                    })
                  }
                  className="w-full h-8 px-2 font-mono rounded border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Bar Width</label>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  max="2.5"
                  value={form.printer_config.barcode_label.bar_width}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: {
                        ...form.printer_config,
                        barcode_label: { ...form.printer_config.barcode_label, bar_width: Number(e.target.value) },
                      },
                    })
                  }
                  className="w-full h-8 px-2 font-mono rounded border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Bar Height (px)</label>
                <input
                  type="number"
                  min="22"
                  max="60"
                  value={form.printer_config.barcode_label.bar_height_px}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: {
                        ...form.printer_config,
                        barcode_label: { ...form.printer_config.barcode_label, bar_height_px: Number(e.target.value) },
                      },
                    })
                  }
                  className="w-full h-8 px-2 font-mono rounded border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Font Size (px)</label>
                <input
                  type="number"
                  min="8"
                  max="14"
                  value={form.printer_config.barcode_label.font_size_px}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      printer_config: {
                        ...form.printer_config,
                        barcode_label: { ...form.printer_config.barcode_label, font_size_px: Number(e.target.value) },
                      },
                    })
                  }
                  className="w-full h-8 px-2 font-mono rounded border border-slate-300"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-1 text-slate-700">
              {(
                [
                  ['show_store_name', 'Store Name'],
                  ['show_product_name', 'Product Name'],
                  ['show_tamil_name', 'Tamil Name'],
                  ['show_price', 'Selling Price'],
                  ['show_product_id', 'Product ID'],
                ] as const
              ).map(([k, lbl]) => (
                <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.printer_config.barcode_label[k]}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        printer_config: {
                          ...form.printer_config,
                          barcode_label: { ...form.printer_config.barcode_label, [k]: e.target.checked },
                        },
                      })
                    }
                    className="rounded accent-[#5B21B6]"
                  />
                  {lbl}
                </label>
              ))}
            </div>
          </div>
        </form>
      )}

      {/* SYSTEM, BACKUP & AUDIT LOGS */}
      {tab === 'system' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Database className="w-5 h-5 text-[#5B21B6]" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Database &amp; Full Backup</h2>
                  <p className="text-xs text-slate-500">
                    {integrations?.database.engine || 'SQLite'} · Path: <code>{integrations?.database.path}</code>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON Backup
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              {integrations?.database.note}
            </p>
          </div>

          <GoogleDriveBackupPanel />

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">External Service Integration Status</h2>
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-5 py-2.5 text-left font-medium">Service</th>
                  <th className="px-5 py-2.5 text-left font-medium">Status</th>
                  <th className="px-5 py-2.5 text-left font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="px-5 py-3 font-medium text-slate-900">SQLite Server Database</td>
                  <td className="px-5 py-3"><StatusText status={integrations?.database.connected ? 'Active' : 'Pending'} /></td>
                  <td className="px-5 py-3 text-slate-600">ACID persistence active on server disk.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3 font-medium text-slate-900">Google Drive Cloud Backup</td>
                  <td className="px-5 py-3"><StatusText status={integrations?.google_drive?.configured ? 'Active' : 'Pending'} /></td>
                  <td className="px-5 py-3 text-slate-600">Client-side Google Sign-In for JSON backups &amp; file archiving.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3 font-medium text-slate-900">Google Maps Platform</td>
                  <td className="px-5 py-3"><StatusText status={integrations?.google_maps?.configured ? 'Active' : 'Pending'} /></td>
                  <td className="px-5 py-3 text-slate-600">Address autocomplete, delivery pin picker &amp; live route ETA maps.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3 font-medium text-slate-900">WhatsApp Business Cloud API</td>
                  <td className="px-5 py-3"><StatusText status={integrations?.whatsapp?.cloud_api_configured ? 'Active' : 'Pending'} /></td>
                  <td className="px-5 py-3 text-slate-600">
                    {integrations?.whatsapp?.cloud_api_configured
                      ? `Cloud API connected · Number ${integrations.whatsapp.number || form.whatsapp_number}`
                      : `Server Cloud API secrets not set; wa.me Click-to-Chat (${integrations?.whatsapp?.number || form.whatsapp_number || '9944491416'}) active.`}
                  </td>
                </tr>
                <tr>
                  <td className="px-5 py-3 font-medium text-slate-900">Paytm UPI QR</td>
                  <td className="px-5 py-3"><StatusText status={integrations?.paytm.upi_qr_configured ? 'Active' : 'Pending'} /></td>
                  <td className="px-5 py-3 text-slate-600">Configured via Payment Settings VPA.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3 font-medium text-slate-900">Razorpay Gateway</td>
                  <td className="px-5 py-3"><StatusText status={integrations?.razorpay.configured ? 'Active' : 'Pending'} /></td>
                  <td className="px-5 py-3 text-slate-600">Server-side HMAC signature verification.</td>
                </tr>
                <tr>
                  <td className="px-5 py-3 font-medium text-slate-900">Canon PIXMA G3010 Printer</td>
                  <td className="px-5 py-3"><StatusText status="Active" /></td>
                  <td className="px-5 py-3 text-slate-600">A4 Invoice &amp; Barcode Sheet print &amp; PDF export ready.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Recent Security &amp; Configuration Audit Logs</h2>
            </div>
            {logs.length === 0 ? (
              <EmptyState icon={<History className="w-5 h-5" />} title="No audit events yet" description="Account updates, settings saves, and transactions appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Timestamp</th>
                      <th className="px-4 py-2.5 text-left font-medium">User · Role</th>
                      <th className="px-4 py-2.5 text-left font-medium">Action</th>
                      <th className="px-4 py-2.5 text-left font-medium">Entity</th>
                      <th className="px-4 py-2.5 text-left font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTimeIST(l.created_at)}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                          {l.user_name} <span className="text-slate-400 font-normal capitalize">· {l.user_role}</span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">{l.action}</td>
                        <td className="px-4 py-2.5 text-slate-600">{l.entity_type} {l.entity_id ? `#${l.entity_id}` : ''}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 max-w-xs truncate">{l.details_json}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom Sticky Save Bar when editing any config section */}
      {showSaveButton && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveSettings()}
            className="inline-flex items-center gap-1.5 h-9 px-5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-semibold shadow-sm"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      )}



      {/* Confirm Reset to Safe Defaults */}
      <Modal
        open={confirmResetOpen}
        onClose={() => setConfirmResetOpen(false)}
        title="Reset Configuration to Defaults?"
        size="sm"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <p className="leading-relaxed">
              This will restore business hours, print pricing, discount rules, delivery thresholds, appearance, and printer layout to factory defaults. Products, orders, customers, and financial records will NOT be affected.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmResetOpen(false)} className="h-9 px-3.5 rounded-lg border border-slate-200 font-medium">Cancel</button>
            <button
              type="button"
              disabled={saving}
              onClick={handleResetDefaults}
              className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium"
            >
              {saving ? 'Resetting...' : 'Reset Settings'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
