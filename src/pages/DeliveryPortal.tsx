import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Truck,
  Droplets,
  History,
  Phone,
  Navigation,
  CheckCircle2,
  LogOut,
  RefreshCw,
  Store,
  Package,
  IndianRupee,
  Camera,
  AlertTriangle,
  MapPin,
  Lock,
  Image as ImageIcon,
} from 'lucide-react';
import {
  DEFAULT_DELIVERY_PERMISSIONS,
  type AuthUser,
  type OrderRecord,
  type OrderStatus,
  type WaterDelivery,
} from '../types';
import {
  apiFetch,
  apiFetchRaw,
  buildMapsDirectionUrl,
  formatDateTimeIST,
  formatINR,
  formatNumberIN,
  resolveApiUrl,
  todayIST,
} from '../lib/api';
import { EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';
import { DeliveryRouteMap } from '../components/GoogleMapsWidgets';

type DeliveryTab = 'orders' | 'water' | 'history';

interface DeliveryPortalProps {
  user: AuthUser;
  onLogout: () => void;
}

export function DeliveryPortal({ user, onLogout }: DeliveryPortalProps) {
  const { notify } = useToast();
  const [activeTab, setActiveTab] = useState<DeliveryTab>('orders');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [waterDeliveries, setWaterDeliveries] = useState<WaterDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string>('');
  const [uploadingProofId, setUploadingProofId] = useState<number | null>(null);

  const dp = user.delivery_permissions || DEFAULT_DELIVERY_PERMISSIONS;

  // Per-row inputs
  const [cashInputs, setCashInputs] = useState<Record<number, string>>({});
  const [notesInputs, setNotesInputs] = useState<Record<number, string>>({});
  const [proofUrls, setProofUrls] = useState<Record<number, string>>({});
  const [waterCashInputs, setWaterCashInputs] = useState<Record<number, string>>({});
  const [waterReturnInputs, setWaterReturnInputs] = useState<Record<number, string>>({});

  // Failed delivery modal
  const [failTarget, setFailTarget] = useState<OrderRecord | null>(null);
  const [failReason, setFailReason] = useState('');
  const [previewProofOrder, setPreviewProofOrder] = useState<OrderRecord | null>(null);
  const [openRouteKey, setOpenRouteKey] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ordRes, watRes] = await Promise.all([
        apiFetch<{ orders: OrderRecord[] }>('/api/orders'),
        apiFetch<{ deliveries: WaterDelivery[] }>('/api/water/overview'),
      ]);
      const ordList = ordRes.orders || [];
      const watList = watRes.deliveries || [];
      setOrders(ordList);
      setWaterDeliveries(watList);

      const nextCash: Record<number, string> = {};
      const nextNotes: Record<number, string> = {};
      const nextProofs: Record<number, string> = {};
      for (const o of ordList) {
        const due = o.payment_status === 'Paid' ? 0 : Math.max(0, o.total_amount - o.paid_amount);
        nextCash[o.id] = o.cash_collected_by_delivery > 0 ? String(o.cash_collected_by_delivery) : String(due);
        nextNotes[o.id] = o.delivery_notes || '';
        if (o.proof_image_url) nextProofs[o.id] = o.proof_image_url;
      }
      setCashInputs(nextCash);
      setNotesInputs(nextNotes);
      setProofUrls(nextProofs);

      const nextWCash: Record<number, string> = {};
      const nextWRet: Record<number, string> = {};
      for (const w of watList) {
        nextWCash[w.id] = String(w.paid_amount > 0 ? w.paid_amount : w.total_amount);
        nextWRet[w.id] = String(w.empty_cans_returned > 0 ? w.empty_cans_returned : w.cans_delivered);
      }
      setWaterCashInputs(nextWCash);
      setWaterReturnInputs(nextWRet);
    } catch (err: any) {
      notify(err.message || 'Could not load assigned deliveries.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const activeOrders = useMemo(
    () => orders.filter((o) => !['Delivered', 'Failed Delivery', 'Cancelled'].includes(o.order_status)),
    [orders]
  );

  const completedOrders = useMemo(
    () => orders.filter((o) => ['Delivered', 'Failed Delivery', 'Cancelled'].includes(o.order_status)),
    [orders]
  );

  const activeWater = useMemo(
    () => waterDeliveries.filter((w) => !['Delivered', 'Cancelled'].includes(w.status)),
    [waterDeliveries]
  );

  const completedWater = useMemo(
    () => waterDeliveries.filter((w) => ['Delivered', 'Cancelled'].includes(w.status)),
    [waterDeliveries]
  );

  const metrics = useMemo(() => {
    const today = todayIST();
    const unverifiedCash = orders
      .filter((o) => o.cash_collected_by_delivery > 0 && !o.cash_handoff_verified)
      .reduce((sum, o) => sum + Number(o.cash_collected_by_delivery || 0), 0);
    const deliveredToday =
      completedOrders.filter((o) => o.order_status === 'Delivered' && o.updated_at.startsWith(today)).length +
      completedWater.filter((w) => w.status === 'Delivered' && w.updated_at.startsWith(today)).length;
    const pendingWaterCans = activeWater.reduce((sum, w) => sum + Number(w.cans_delivered || 0), 0);
    return { unverifiedCash, deliveredToday, pendingWaterCans };
  }, [orders, completedOrders, completedWater, activeWater]);

  const handleUploadProofPhoto = async (orderId: number, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingProofId(orderId);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await apiFetchRaw('/api/uploads/delivery-proof', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Proof photo upload failed.');
      setProofUrls((prev) => ({ ...prev, [orderId]: data.url }));
      notify('Delivery proof photo uploaded.', 'success');
    } catch (err: any) {
      notify(err.message || 'Could not upload proof photo.', 'error');
    } finally {
      setUploadingProofId(null);
      e.target.value = '';
    }
  };

  const handleOrderStatus = async (
    order: OrderRecord,
    status: Extract<OrderStatus, 'Accepted' | 'Picked Up' | 'Out for Delivery' | 'Delivered' | 'Failed Delivery'>,
    explicitFailureReason?: string
  ) => {
    setBusyId(`o-${order.id}`);
    try {
      const cashCollected =
        status === 'Delivered' && order.payment_status !== 'Paid' && dp.can_collect_cash
          ? Math.max(0, Number(cashInputs[order.id] || 0))
          : 0;
      const res = await apiFetch<{ order: OrderRecord }>(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        json: {
          order_status: status,
          cash_collected_by_delivery: cashCollected,
          delivery_notes: (notesInputs[order.id] || '').trim(),
          proof_image_url: dp.can_upload_proof ? proofUrls[order.id] || '' : undefined,
          failure_reason: explicitFailureReason,
        },
      });
      notify(
        status === 'Delivered'
          ? `Order ${order.invoice_number} marked Delivered${
              cashCollected > 0 ? ` · Cash ${formatINR(cashCollected)} pending counter verification.` : '.'
            }`
          : status === 'Failed Delivery'
          ? `Reported Failed Delivery for ${order.invoice_number}.`
          : `Order ${order.invoice_number} updated to ${res.order.order_status}.`,
        status === 'Failed Delivery' ? 'info' : 'success'
      );
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not update order status.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const handleSubmitFailedDelivery = async (e: FormEvent) => {
    e.preventDefault();
    if (!failTarget) return;
    if (!failReason.trim()) {
      notify('Enter a clear failure reason.', 'error');
      return;
    }
    const target = failTarget;
    const reason = failReason.trim();
    setFailTarget(null);
    setFailReason('');
    await handleOrderStatus(target, 'Failed Delivery', reason);
  };

  const handleWaterStatus = async (delivery: WaterDelivery, status: 'Out for Delivery' | 'Delivered') => {
    setBusyId(`w-${delivery.id}`);
    try {
      const returned = Math.max(0, Math.floor(Number(waterReturnInputs[delivery.id] || 0)));
      const paid =
        status === 'Delivered' && dp.can_collect_cash
          ? Math.max(0, Number(waterCashInputs[delivery.id] || 0))
          : delivery.paid_amount;
      await apiFetch(`/api/water/deliveries/${delivery.id}`, {
        method: 'PATCH',
        json: {
          status,
          empty_cans_returned: returned,
          paid_amount: paid,
        },
      });
      notify(
        status === 'Delivered'
          ? `Water delivery for ${delivery.customer_name} marked Delivered (${returned} empty cans returned).`
          : `Water delivery marked Out for Delivery.`,
        'success'
      );
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not update water delivery.', 'error');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F0] text-[#252B27] flex flex-col overflow-x-clip">
      {/* Header */}
      <header className="h-14 bg-white border-b border-[#E6E2D3] sticky top-0 z-30">
        <div className="max-w-5xl mx-auto h-full px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#174D35] border border-[#D5A642]/45 text-[#FAF8F0] flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="font-editorial text-sm font-bold tracking-tight text-[#174D35] truncate">
                DHANAM STORES · Delivery
              </p>
              <p className="text-[11px] text-slate-500 truncate flex items-center gap-1.5">
                <span>{user.full_name}</span>
                {user.delivery_area && (
                  <span className="inline-flex items-center gap-0.5 text-sky-700 font-medium">
                    · <MapPin className="w-3 h-3" /> {user.delivery_area}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadAll}
              disabled={loading}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
              aria-label="Refresh deliveries"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:text-red-700 hover:bg-red-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-5 pb-24 space-y-5">
        {/* Unified Hairline Dispatch Summary Strip */}
        <section
          aria-label="Dispatch summary"
          className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E6E2D3]"
        >
          <div className="p-3.5 sm:p-4">
            <p className="text-[11px] font-medium text-[#5A635C] flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-[#174D35]" /> Pending Orders
            </p>
            <p className="text-xl font-bold font-mono tabular-nums text-[#252B27] mt-1">{activeOrders.length}</p>
          </div>
          <div className="p-3.5 sm:p-4">
            <p className="text-[11px] font-medium text-[#5A635C] flex items-center gap-1.5">
              <Droplets className="w-3.5 h-3.5 text-[#39865A]" /> Pending 20L Cans
            </p>
            <p className="text-xl font-bold font-mono tabular-nums text-[#252B27] mt-1">
              {metrics.pendingWaterCans}
            </p>
          </div>
          <div className="p-3.5 sm:p-4">
            <p className="text-[11px] font-medium text-[#5A635C] flex items-center gap-1.5">
              <IndianRupee className="w-3.5 h-3.5 text-[#7A5915]" /> Cash to Hand Over
            </p>
            <p className="text-xl font-bold font-mono tabular-nums text-[#7A5915] mt-1">
              {formatINR(metrics.unverifiedCash)}
            </p>
          </div>
          <div className="p-3.5 sm:p-4">
            <p className="text-[11px] font-medium text-[#5A635C] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#39865A]" /> Delivered Today
            </p>
            <p className="text-xl font-bold font-mono tabular-nums text-[#174D35] mt-1">
              {metrics.deliveredToday}
            </p>
          </div>
        </section>

        {/* Desktop Segmented Tabs */}
        <div className="hidden sm:inline-flex items-center gap-1 p-1 bg-[#EFECE0] border border-[#E6E2D3] rounded-lg">
          {[
            { key: 'orders' as const, label: `Assigned Orders (${activeOrders.length})`, icon: Truck },
            { key: 'water' as const, label: `Water Deliveries (${activeWater.length})`, icon: Droplets },
            {
              key: 'history' as const,
              label: `History (${completedOrders.length + completedWater.length})`,
              icon: History,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-colors ${
                  active ? 'bg-white text-[#174D35] shadow-xs font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* ASSIGNED ORDERS */}
        {activeTab === 'orders' && (
          <div className="space-y-3.5">
            {loading ? (
              <div className="bg-white border border-[#E6E2D3] rounded-xl p-8 text-center text-xs text-[#5A635C]">
                Loading assigned orders...
              </div>
            ) : activeOrders.length === 0 ? (
              <div className="bg-white border border-[#E6E2D3] rounded-xl">
                <EmptyState
                  icon={<Truck className="w-5 h-5" />}
                  title="No pending order deliveries"
                  description="Only orders assigned directly to your account appear here."
                />
              </div>
            ) : (
              [...activeOrders]
                .sort((a, b) => {
                  const aFocus = a.order_status === 'Out for Delivery' ? 0 : 1;
                  const bFocus = b.order_status === 'Out for Delivery' ? 0 : 1;
                  return aFocus - bFocus;
                })
                .map((order, idx) => {
                  const isPaid = order.payment_status === 'Paid';
                  const due = isPaid ? 0 : Math.max(0, order.total_amount - order.paid_amount);
                  const busy = busyId === `o-${order.id}`;
                  const proofUrl = proofUrls[order.id];
                  const isLeadStop = idx === 0;
                  return (
                    <div
                      key={order.id}
                      className={`bg-white border rounded-xl p-4 sm:p-5 space-y-4 ${
                        isLeadStop ? 'border-[#174D35]/45 border-t-2 border-t-[#174D35]' : 'border-[#E6E2D3]'
                      }`}
                    >
                      {isLeadStop && (
                        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.12em] text-[#174D35] pb-2 border-b border-[#EFECE0]">
                          <span>{order.order_status === 'Out for Delivery' ? 'Active Stop · En Route' : 'Next Dispatch Stop'}</span>
                          <span className="font-mono">{order.invoice_number}</span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono text-sm font-semibold text-[#252B27]">
                              {order.invoice_number}
                            </span>
                            <span className="text-[#D8D3C2]">·</span>
                            <StatusText status={order.order_status} />
                            <span className="text-[#D8D3C2]">·</span>
                            <StatusText status={order.payment_status} />
                          </div>
                          <p className="text-base font-display font-bold text-[#252B27] mt-1.5">{order.customer_name}</p>
                          <p className="text-xs text-[#5A635C] mt-0.5 leading-relaxed">
                            {dp.can_view_address
                              ? order.delivery_address || 'No address provided'
                              : 'Address hidden by Admin permissions'}
                          </p>
                          {order.delivery_time_slot && (
                            <p className="text-[11px] text-[#5A635C] mt-0.5">Slot: {order.delivery_time_slot}</p>
                          )}
                          {order.notes && <p className="text-xs text-[#7A5915] mt-1">Order note: {order.notes}</p>}
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs text-[#5A635C]">{isPaid ? 'Prepaid' : 'Amount Due'}</p>
                          <p
                            className={`text-lg font-bold font-mono tabular-nums ${
                              isPaid ? 'text-[#39865A]' : 'text-[#252B27]'
                            }`}
                          >
                            {formatINR(isPaid ? order.total_amount : due)}
                          </p>
                          <p className="text-[11px] text-[#5A635C] uppercase">
                            {order.payment_method.replace('_', ' / ')}
                          </p>
                        </div>
                      </div>

                      {/* Hairline Items List (no nested grey box) */}
                      {order.items && order.items.length > 0 && (
                        <div className="pt-2.5 border-t border-[#EFECE0] text-xs space-y-1">
                          {order.items.map((it) => (
                            <div key={it.id} className="flex justify-between gap-2 text-[#252B27]">
                              <span className="truncate">
                                {it.name} {it.tamil_name ? `(${it.tamil_name})` : ''}
                              </span>
                              <span className="font-mono tabular-nums text-[#5A635C] shrink-0">
                                {it.weight_label || `${formatNumberIN(it.quantity, 2)} ${it.unit}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Contact & Navigation (gated by DeliveryPermissions) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {!dp.can_view_phone ? (
                          <span className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-[#E6E2D3] bg-[#FAF8F0] text-xs text-[#5A635C]">
                            <Lock className="w-3.5 h-3.5" /> Phone hidden
                          </span>
                        ) : order.customer_mobile ? (
                          <a
                            href={`tel:${order.customer_mobile}`}
                            className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27] hover:bg-[#FAF8F0]"
                          >
                            <Phone className="w-3.5 h-3.5 text-[#174D35]" />
                            Call {order.customer_mobile}
                          </a>
                        ) : (
                          <span className="inline-flex items-center justify-center h-10 rounded-lg border border-[#E6E2D3] text-xs text-[#5A635C]">
                            No phone
                          </span>
                        )}

                        {!dp.can_view_map || !dp.can_view_address ? (
                          <span className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-[#E6E2D3] bg-[#FAF8F0] text-xs text-[#5A635C]">
                            <Lock className="w-3.5 h-3.5" /> Maps disabled
                          </span>
                        ) : !order.delivery_address && !order.delivery_lat ? (
                          <span className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-[#E6E2D3] bg-[#FAF8F0] text-xs text-[#5A635C]">
                            <MapPin className="w-3.5 h-3.5" /> No location
                          </span>
                        ) : (
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenRouteKey((prev) => (prev === `o-${order.id}` ? null : `o-${order.id}`))
                              }
                              className={`inline-flex items-center justify-center gap-1 h-10 rounded-lg border text-xs font-medium transition-colors ${
                                openRouteKey === `o-${order.id}`
                                  ? 'border-[#174D35] bg-[#174D35] text-white'
                                  : 'border-[#174D35]/30 bg-[#F5EDD6]/60 text-[#174D35] hover:bg-[#F5EDD6]'
                              }`}
                            >
                              <MapPin className="w-3.5 h-3.5" />
                              {openRouteKey === `o-${order.id}` ? 'Hide Route' : 'Route Map'}
                            </button>
                            <a
                              href={buildMapsDirectionUrl(order.delivery_address, order.delivery_lat, order.delivery_lng)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center gap-1 h-10 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27] hover:bg-[#FAF8F0]"
                            >
                              <Navigation className="w-3.5 h-3.5 text-[#174D35]" />
                              Directions
                            </a>
                          </div>
                        )}
                      </div>

                      {dp.can_view_map && dp.can_view_address && openRouteKey === `o-${order.id}` && (
                        <DeliveryRouteMap
                          destinationAddress={order.delivery_address}
                          destinationLat={order.delivery_lat}
                          destinationLng={order.delivery_lng}
                          customerName={order.customer_name}
                        />
                      )}

                      {/* Delivery Notes & Proof Upload */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t border-[#EFECE0]">
                        <div>
                          <label className="block text-[11px] font-medium text-[#5A635C] mb-1">
                            Delivery Notes (Gate / Handed To / Remarks)
                          </label>
                          <input
                            value={notesInputs[order.id] ?? ''}
                            onChange={(e) => setNotesInputs((prev) => ({ ...prev, [order.id]: e.target.value }))}
                            placeholder="e.g., Handed over at main gate"
                            className="w-full h-9 px-3 text-xs border border-[#D8D3C2] rounded-lg"
                          />
                        </div>

                        {dp.can_upload_proof && (
                          <div>
                            <label className="block text-[11px] font-medium text-[#5A635C] mb-1">
                              Delivery Proof Photo
                            </label>
                            <div className="flex items-center gap-2">
                              <label className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6E2D3] hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27] cursor-pointer flex-1">
                                <Camera className="w-3.5 h-3.5 text-[#174D35]" />
                                {uploadingProofId === order.id
                                  ? 'Uploading...'
                                  : proofUrl
                                  ? 'Replace Proof Photo'
                                  : 'Capture / Upload Proof'}
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  className="hidden"
                                  disabled={uploadingProofId === order.id}
                                  onChange={(e) => handleUploadProofPhoto(order.id, e)}
                                />
                              </label>
                              {proofUrl && (
                                <img
                                  src={resolveApiUrl(proofUrl)}
                                  alt="Delivery proof"
                                  className="w-9 h-9 rounded-lg object-cover border border-[#E6E2D3] shrink-0"
                                />
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Cash Collection & Full Status Progression */}
                      <div className="pt-3 border-t border-[#EFECE0] flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                        {!isPaid ? (
                          dp.can_collect_cash ? (
                            <div className="sm:w-48">
                              <label className="block text-[11px] font-medium text-[#5A635C] mb-1">
                                Cash Collected (₹)
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={cashInputs[order.id] ?? ''}
                                onChange={(e) => setCashInputs((prev) => ({ ...prev, [order.id]: e.target.value }))}
                                className="w-full h-10 px-3 text-sm font-mono border border-[#D8D3C2] rounded-lg"
                              />
                            </div>
                          ) : (
                            <p className="text-xs text-[#5A635C] flex items-center gap-1">
                              <Lock className="w-3.5 h-3.5" /> Cash entry restricted by Admin
                            </p>
                          )
                        ) : (
                          <p className="text-xs text-[#39865A] font-medium">Payment already verified.</p>
                        )}

                        <div className="flex flex-wrap gap-2">
                          {['Order Placed', 'Assigned', 'Ready for Dispatch', 'Preparing'].includes(order.order_status) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleOrderStatus(order, 'Accepted')}
                              className="h-10 px-3.5 rounded-lg border border-[#D8D3C2] text-[#252B27] hover:bg-[#FAF8F0] disabled:opacity-50 text-xs font-medium whitespace-nowrap"
                            >
                              Accept
                            </button>
                          )}
                          {['Order Placed', 'Assigned', 'Accepted', 'Ready for Dispatch'].includes(order.order_status) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleOrderStatus(order, 'Picked Up')}
                              className="h-10 px-3.5 rounded-lg border border-[#D8D3C2] text-[#252B27] hover:bg-[#FAF8F0] disabled:opacity-50 text-xs font-medium whitespace-nowrap"
                            >
                              Picked Up
                            </button>
                          )}
                          {order.order_status !== 'Out for Delivery' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleOrderStatus(order, 'Out for Delivery')}
                              className="h-10 px-3.5 rounded-lg border border-[#174D35] text-[#174D35] hover:bg-[#F5EDD6]/60 disabled:opacity-50 text-xs font-medium whitespace-nowrap"
                            >
                              Out for Delivery
                            </button>
                          )}
                          {dp.can_report_failed && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setFailTarget(order);
                                setFailReason('');
                              }}
                              className="inline-flex items-center justify-center gap-1 h-10 px-3.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50 text-xs font-medium whitespace-nowrap"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Failed
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleOrderStatus(order, 'Delivered')}
                            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {busy ? 'Updating...' : 'Mark Delivered'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        )}

        {/* WATER DELIVERIES */}
        {activeTab === 'water' && (
          <div className="space-y-3">
            {activeWater.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl">
                <EmptyState
                  icon={<Droplets className="w-5 h-5" />}
                  title="No pending water deliveries"
                  description="Assigned Dhanam Waters 20L can deliveries will appear here."
                />
              </div>
            ) : (
              activeWater.map((w) => {
                const busy = busyId === `w-${w.id}`;
                return (
                  <div key={w.id} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900">WTR-{w.id}</span>
                          <span className="text-slate-300">·</span>
                          <StatusText status={w.status} />
                        </div>
                        <p className="text-sm font-semibold text-slate-900 mt-1">{w.customer_name}</p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {dp.can_view_address
                            ? w.delivery_address || 'No address provided'
                            : 'Address hidden by Admin permissions'}
                        </p>
                        {w.notes && <p className="text-xs text-amber-800 mt-1">Note: {w.notes}</p>}
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold font-mono text-slate-900">
                          {w.cans_delivered} × 20L Can{w.cans_delivered === 1 ? '' : 's'}
                        </p>
                        <p className="text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                          {formatINR(w.total_amount)}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {!dp.can_view_phone ? (
                        <span className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-400">
                          <Lock className="w-3.5 h-3.5" /> Phone hidden
                        </span>
                      ) : w.customer_mobile ? (
                        <a
                          href={`tel:${w.customer_mobile}`}
                          className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27] hover:bg-[#FAF8F0]"
                        >
                          <Phone className="w-3.5 h-3.5 text-[#174D35]" />
                          Call {w.customer_mobile}
                        </a>
                      ) : (
                        <span className="inline-flex items-center justify-center h-10 rounded-lg border border-[#E6E2D3] text-xs text-slate-400">
                          No phone
                        </span>
                      )}

                      {!dp.can_view_map || !dp.can_view_address ? (
                        <span className="inline-flex items-center justify-center gap-1.5 h-10 rounded-lg border border-[#E6E2D3] bg-[#FAF8F0] text-xs text-slate-400">
                          <Lock className="w-3.5 h-3.5" /> Maps disabled
                        </span>
                      ) : (
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenRouteKey((prev) => (prev === `w-${w.id}` ? null : `w-${w.id}`))
                            }
                            className={`inline-flex items-center justify-center gap-1 h-10 rounded-lg border text-xs font-medium transition-colors ${
                              openRouteKey === `w-${w.id}`
                                ? 'border-[#174D35] bg-[#174D35] text-white'
                                : 'border-[#174D35]/30 bg-[#F5EDD6]/60 text-[#174D35] hover:bg-[#F5EDD6]'
                            }`}
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            {openRouteKey === `w-${w.id}` ? 'Hide Route' : 'Route Map'}
                          </button>
                          <a
                            href={buildMapsDirectionUrl(w.delivery_address)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1 h-10 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27] hover:bg-[#FAF8F0]"
                          >
                            <Navigation className="w-3.5 h-3.5 text-[#174D35]" />
                            Directions
                          </a>
                        </div>
                      )}
                    </div>

                    {dp.can_view_map && dp.can_view_address && openRouteKey === `w-${w.id}` && w.delivery_address && (
                      <DeliveryRouteMap
                        destinationAddress={w.delivery_address}
                        customerName={w.customer_name}
                      />
                    )}

                    <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">Empty Cans Returned</label>
                        <input
                          type="number"
                          min={0}
                          value={waterReturnInputs[w.id] ?? '0'}
                          onChange={(e) => setWaterReturnInputs((prev) => ({ ...prev, [w.id]: e.target.value }))}
                          className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      {dp.can_collect_cash ? (
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">Cash Collected (₹)</label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={waterCashInputs[w.id] ?? '0'}
                            onChange={(e) => setWaterCashInputs((prev) => ({ ...prev, [w.id]: e.target.value }))}
                            className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                          />
                        </div>
                      ) : (
                        <div className="text-xs text-slate-400 flex items-center gap-1 h-10">
                          <Lock className="w-3.5 h-3.5" /> Cash entry restricted
                        </div>
                      )}
                      {w.status !== 'Out for Delivery' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleWaterStatus(w, 'Out for Delivery')}
                          className="h-10 px-3 rounded-lg border border-slate-900 text-slate-900 hover:bg-slate-100 text-xs font-medium"
                        >
                          Start Trip
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleWaterStatus(w, 'Delivered')}
                        className="h-10 px-3 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Delivered
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* HISTORY */}
        {activeTab === 'history' && (
          <div className="space-y-4">
            {completedOrders.length === 0 && completedWater.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl">
                <EmptyState
                  icon={<History className="w-5 h-5" />}
                  title="No completed deliveries yet"
                  description="Delivered, failed, and water delivery history appears here."
                />
              </div>
            ) : (
              <>
                {completedOrders.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">
                      Store Orders ({completedOrders.length})
                    </div>
                    <div className="divide-y divide-slate-100">
                      {completedOrders.map((o) => (
                        <div key={o.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-slate-900">{o.invoice_number}</span>
                              <span className="text-slate-300">·</span>
                              <StatusText status={o.order_status} />
                            </div>
                            <p className="text-slate-600">
                              {o.customer_name} · {formatDateTimeIST(o.updated_at)}
                            </p>
                            {o.delivery_notes && (
                              <p className="text-[11px] text-slate-500">Note: {o.delivery_notes}</p>
                            )}
                            {o.failure_reason && (
                              <p className="text-[11px] text-rose-700 font-medium">
                                Failure Reason: {o.failure_reason}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            {o.proof_image_url && (
                              <button
                                type="button"
                                onClick={() => setPreviewProofOrder(o)}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-slate-200 hover:bg-slate-50 text-[11px] text-slate-700"
                              >
                                <ImageIcon className="w-3 h-3 text-[#174D35]" />
                                Proof
                              </button>
                            )}
                            <div className="text-right font-mono tabular-nums">
                              <p className="font-semibold text-slate-900">{formatINR(o.total_amount)}</p>
                              {o.cash_collected_by_delivery > 0 && (
                                <p className={o.cash_handoff_verified ? 'text-emerald-700' : 'text-amber-700'}>
                                  Cash {formatINR(o.cash_collected_by_delivery)} ·{' '}
                                  {o.cash_handoff_verified ? 'Verified at counter' : 'Awaiting handoff'}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {completedWater.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">
                      Water Deliveries ({completedWater.length})
                    </div>
                    <div className="divide-y divide-slate-100">
                      {completedWater.map((w) => (
                        <div key={w.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-slate-900">WTR-{w.id}</span>
                              <span className="text-slate-300">·</span>
                              <StatusText status={w.status} />
                            </div>
                            <p className="text-slate-600 mt-0.5">
                              {w.customer_name} · {w.cans_delivered} delivered, {w.empty_cans_returned} empty returned ·{' '}
                              {formatDateTimeIST(w.updated_at)}
                            </p>
                          </div>
                          <p className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatINR(w.paid_amount)} / {formatINR(w.total_amount)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <p className="text-[11px] text-slate-500 text-center pt-2">
          Cash collected on delivery is flagged &ldquo;Verification Required&rdquo; until handed over and verified by the Store Admin or Staff at the counter.
        </p>
      </main>

      {/* Mobile Bottom Tabs */}
      <nav
        className="sm:hidden fixed bottom-0 inset-x-0 h-[52px] bg-white border-t border-[#E6E2D3] grid grid-cols-3 z-30"
        aria-label="Mobile delivery navigation"
      >
        {[
          { key: 'orders' as const, label: `Orders (${activeOrders.length})`, icon: Truck },
          { key: 'water' as const, label: `Water (${activeWater.length})`, icon: Droplets },
          { key: 'history' as const, label: 'History', icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active ? 'text-[#174D35] font-semibold' : 'text-[#5A635C]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Failed Delivery Reason Modal */}
      <Modal
        open={Boolean(failTarget)}
        onClose={() => setFailTarget(null)}
        title={`Report Failed Delivery · ${failTarget?.invoice_number || ''}`}
        size="sm"
      >
        <form onSubmit={handleSubmitFailedDelivery} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Failure Reason *</label>
            <textarea
              required
              rows={3}
              value={failReason}
              onChange={(e) => setFailReason(e.target.value)}
              placeholder="e.g., Customer phone unreachable / Door locked / Rescheduled for tomorrow"
              className="w-full p-2.5 rounded-lg border border-slate-300"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFailTarget(null)}
              className="h-9 px-3.5 rounded-lg border border-slate-200 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium"
            >
              Confirm Failed Delivery
            </button>
          </div>
        </form>
      </Modal>

      {/* Proof Image Preview Modal */}
      <Modal
        open={Boolean(previewProofOrder)}
        onClose={() => setPreviewProofOrder(null)}
        title={`Delivery Proof · ${previewProofOrder?.invoice_number || ''}`}
      >
        {previewProofOrder?.proof_image_url && (
          <div className="space-y-3 text-xs">
            <img
              src={resolveApiUrl(previewProofOrder.proof_image_url)}
              alt={`Proof for ${previewProofOrder.invoice_number}`}
              className="w-full max-h-[65vh] object-contain rounded-lg border border-slate-200 bg-slate-50"
            />
            {previewProofOrder.delivery_notes && (
              <p className="text-slate-600">Notes: {previewProofOrder.delivery_notes}</p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
