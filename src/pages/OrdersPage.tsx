import { useEffect, useState } from 'react';
import { Printer, Truck, CheckCircle2, MessageSquarePlus, RefreshCw, Image as ImageIcon, ClipboardCheck } from 'lucide-react';
import { ORDER_STATUSES, type OrderRecord, type ProductRequestRecord, type StoreSettings } from '../types';
import { apiFetch, formatDateTimeIST, formatINR, resolveApiUrl } from '../lib/api';
import { ConfirmModal, EmptyState, Modal, StatusText, TableSkeleton, useToast } from '../components/UiPrimitives';
import { InvoiceModal } from '../components/InvoiceModal';
import { PrintDispatchModal, type PrintDispatchRequest } from '../components/PrintDispatchModal';

export function OrdersPage({
  settings,
  canManageOrders = true,
  canManageDelivery = true,
  canCancelBills = true,
  canPrint = true,
  onVerifyOrder,
}: {
  settings: StoreSettings | null;
  canManageOrders?: boolean;
  canManageDelivery?: boolean;
  canCancelBills?: boolean;
  canPrint?: boolean;
  onVerifyOrder?: (orderId: number) => void;
}) {
  const { notify } = useToast();
  const [tab, setTab] = useState<'all' | 'delivery' | 'requests'>('all');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [deliveryTeam, setDeliveryTeam] = useState<Array<{ id: number; full_name: string; mobile: string; delivery_area?: string }>>([]);
  const [requests, setRequests] = useState<ProductRequestRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [channelFilter, setChannelFilter] = useState<'all' | 'pos' | 'online'>('all');
  const [loading, setLoading] = useState(true);
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);
  const [printReceiptReq, setPrintReceiptReq] = useState<PrintDispatchRequest | null>(null);
  const [proofPreviewOrder, setProofPreviewOrder] = useState<OrderRecord | null>(null);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<OrderRecord | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [oRes, dRes, rRes] = await Promise.all([
        apiFetch<{ orders: OrderRecord[] }>('/api/orders'),
        apiFetch<{ delivery_persons: any[] }>('/api/users/delivery-team'),
        apiFetch<{ requests: ProductRequestRecord[] }>('/api/product-requests'),
      ]);
      setOrders(oRes.orders || []);
      setDeliveryTeam(dRes.delivery_persons || []);
      setRequests(rRes.requests || []);
    } catch (err: any) {
      notify(err.message || 'Could not load orders.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleStatusChange = async (orderId: number, nextStatus: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        json: { order_status: nextStatus },
      });
      notify(
        nextStatus === 'Cancelled'
          ? 'Order cancelled and stock automatically restored.'
          : `Order updated to ${nextStatus}.`,
        'success'
      );
      load();
    } catch (err: any) {
      notify(err.message || 'Status update failed.', 'error');
    }
  };

  const handleAssignDelivery = async (orderId: number, deliveryPersonId: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/assign-delivery`, {
        method: 'PATCH',
        json: { delivery_person_id: deliveryPersonId ? Number(deliveryPersonId) : null },
      });
      notify('Delivery assignment updated.', 'success');
      load();
    } catch (err: any) {
      notify(err.message || 'Assignment failed.', 'error');
    }
  };

  const handleVerifyCashHandoff = async (orderId: number) => {
    try {
      await apiFetch(`/api/orders/${orderId}/verify-cash`, { method: 'PATCH' });
      notify('Cash collection verified and order marked Paid.', 'success');
      load();
    } catch (err: any) {
      notify(err.message || 'Verification failed.', 'error');
    }
  };

  const handleRequestStatus = async (id: number, status: ProductRequestRecord['status']) => {
    try {
      await apiFetch(`/api/product-requests/${id}`, { method: 'PATCH', json: { status } });
      notify(`Request marked ${status}.`, 'success');
      load();
    } catch (err: any) {
      notify(err.message || 'Could not update request.', 'error');
    }
  };

  const visibleOrders = orders.filter((o) => {
    if (tab === 'delivery' && o.delivery_type !== 'delivery') return false;
    if (statusFilter !== 'All' && o.order_status !== statusFilter) return false;
    if (channelFilter !== 'all' && o.channel !== channelFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252525] tracking-tight">Orders, Delivery &amp; Requests</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            {orders.length} total bills &amp; orders · {requests.filter((r) => r.status === 'Pending').length} pending product requests
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F4F4F5] border border-[#E4E4E7] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                tab === 'all' ? 'bg-white text-[#B91C1C] font-semibold shadow-sm' : 'text-[#71717A]'
              }`}
            >
              All Orders
            </button>
            <button
              type="button"
              onClick={() => setTab('delivery')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                tab === 'delivery' ? 'bg-white text-[#B91C1C] font-semibold shadow-sm' : 'text-[#71717A]'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              Deliveries
            </button>
            <button
              type="button"
              onClick={() => setTab('requests')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                tab === 'requests' ? 'bg-white text-[#B91C1C] font-semibold shadow-sm' : 'text-[#71717A]'
              }`}
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              Requests ({requests.length})
            </button>
          </div>
          <button
            type="button"
            onClick={load}
            className="h-9 px-3 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-medium text-[#252525]"
            aria-label="Refresh orders"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {tab !== 'requests' ? (
        <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="All">All Statuses</option>
                {ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value as any)}
                className="h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="all">POS + Online</option>
                <option value="pos">POS Counter Only</option>
                <option value="online">Customer Online Only</option>
              </select>
            </div>
            <p className="text-xs text-slate-500">
              Showing <strong className="font-mono">{visibleOrders.length}</strong> record(s)
            </p>
          </div>

          {loading ? (
            <TableSkeleton rows={5} cols={7} />
          ) : visibleOrders.length === 0 ? (
            <EmptyState
              title="No orders match this view"
              description="Completed POS bills and customer online orders appear here in real time."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A]">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Invoice / Time</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-left font-medium">Type</th>
                    <th className="px-4 py-2.5 text-left font-medium">Order Status</th>
                    <th className="px-4 py-2.5 text-left font-medium">Delivery Person</th>
                    <th className="px-4 py-2.5 text-left font-medium">Payment</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                    <th className="px-4 py-2.5 text-right font-medium">Bill</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F4F5]">
                  {visibleOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#F7F7F8]/70">
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <p className="font-mono font-medium text-[#252525]">{o.invoice_number}</p>
                        <p className="text-[10px] text-[#71717A]">{formatDateTimeIST(o.created_at)}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-[#252525]">{o.customer_name}</p>
                        <p className="text-[11px] text-[#71717A] font-mono">{o.customer_mobile || 'Walk-in'}</p>
                        {o.delivery_address && o.delivery_type === 'delivery' && (
                          <p className="text-[10px] text-[#71717A]/80 truncate max-w-[180px]">{o.delivery_address}</p>
                        )}
                        {o.failure_reason && (
                          <p className="text-[10px] text-red-700 font-medium mt-0.5">Failed: {o.failure_reason}</p>
                        )}
                        {o.delivery_notes && (
                          <p className="text-[10px] text-[#71717A] mt-0.5">Note: {o.delivery_notes}</p>
                        )}
                        {o.proof_image_url && (
                          <button
                            type="button"
                            onClick={() => setProofPreviewOrder(o)}
                            className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-medium text-[#B91C1C] hover:underline"
                          >
                            <ImageIcon className="w-3 h-3" />
                            View Proof Photo
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-[#71717A] capitalize whitespace-nowrap">
                        <p>{o.channel} · {o.delivery_type}</p>
                        {o.delivery_time_slot && (
                          <p className="text-[10px] text-[#B91C1C] font-normal normal-case">{o.delivery_time_slot}</p>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {canManageOrders ? (
                          <select
                            value={o.order_status}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'Cancelled' && o.order_status !== 'Cancelled') {
                                setCancelOrderTarget(o);
                              } else {
                                handleStatusChange(o.id, val);
                              }
                            }}
                            className="h-7 px-2 text-[11px] rounded border border-slate-200 bg-white font-medium text-slate-800"
                          >
                            {ORDER_STATUSES.filter((s) => s !== 'Cancelled' || canCancelBills || o.order_status === 'Cancelled').map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        ) : (
                          <StatusText status={o.order_status} />
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {o.delivery_type === 'delivery' ? (
                          canManageDelivery ? (
                            <select
                              value={o.assigned_delivery_id || ''}
                              onChange={(e) => handleAssignDelivery(o.id, e.target.value)}
                              className="h-7 px-2 text-[11px] rounded border border-slate-200 bg-white text-slate-700"
                            >
                              <option value="">Unassigned</option>
                              {deliveryTeam.map((dp) => (
                                <option key={dp.id} value={dp.id}>
                                  {dp.full_name}{dp.delivery_area ? ` (${dp.delivery_area})` : ''}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-slate-600">{o.assigned_delivery_name || 'Unassigned'}</span>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="uppercase text-[10px] text-slate-500">{o.payment_method.replace('_', ' ')}</div>
                        <StatusText status={o.payment_status} />
                        {o.payment_reference && (
                          <p className="text-[10px] font-mono text-slate-600 mt-0.5">UTR: {o.payment_reference}</p>
                        )}
                        {o.cash_collected_by_delivery > 0 && !o.cash_handoff_verified && (
                          <button
                            type="button"
                            onClick={() => handleVerifyCashHandoff(o.id)}
                            className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 hover:underline"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Verify ₹{o.cash_collected_by_delivery} cash
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        <p>{formatINR(o.total_amount)}</p>
                        {o.verification_status && (
                          <span
                            className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                              o.verification_status === 'Verified'
                                ? 'bg-emerald-100 text-emerald-800'
                                : o.verification_status === 'Discrepancy'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {o.verification_status}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                        {onVerifyOrder && o.order_status !== 'Cancelled' && (
                          <button
                            type="button"
                            onClick={() => onVerifyOrder(o.id)}
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-[#D97706]/50 bg-[#FEF2F2] hover:bg-[#F4F4F5] text-[#B91C1C] font-medium"
                            title="Verify Order & Packed Items"
                          >
                            <ClipboardCheck className="w-3 h-3" />
                            Verify
                          </button>
                        )}
                        {canPrint && (
                          <>
                            <button
                              type="button"
                              onClick={() => setInvoiceOrder(o)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium"
                            >
                              <Printer className="w-3 h-3" />
                              A4 Bill
                            </button>
                            {o.delivery_type === 'delivery' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPrintReceiptReq({
                                    jobType: 'delivery_receipt',
                                    title: `Delivery Dispatch Slip · ${o.invoice_number}`,
                                    sourceRef: o.invoice_number,
                                    defaultPaperSize: 'A5',
                                    bodyHtml: `<div class="header"><div><h2>${(settings?.store_name || 'DHANAM STORES').replace(/</g, '&lt;')} — Delivery Dispatch Slip</h2><p class="muted">Order: ${o.invoice_number}</p></div><div class="mono">${o.order_status}</div></div>
                                    <p><strong>Customer:</strong> ${o.customer_name.replace(/</g, '&lt;')} (${o.customer_mobile || '—'})</p>
                                    <p><strong>Address:</strong> ${(o.delivery_address || '—').replace(/</g, '&lt;')}</p>
                                    <p><strong>Assigned Delivery:</strong> ${(o.assigned_delivery_name || 'Unassigned').replace(/</g, '&lt;')}</p>
                                    <table><thead><tr><th>Item</th><th class="text-right">Qty</th><th class="text-right">Amount</th></tr></thead><tbody>${(o.items || []).map((it) => `<tr><td>${it.name.replace(/</g, '&lt;')}</td><td class="text-right mono">${it.weight_label || `${it.quantity} ${it.unit}`}</td><td class="text-right mono">${formatINR(it.line_total)}</td></tr>`).join('')}</tbody></table>
                                    <div class="total-box"><div class="total-inner"><div class="row-between"><strong>Total</strong><strong class="mono">${formatINR(o.total_amount)}</strong></div><div class="row-between"><span>Payment</span><span>${o.payment_method.toUpperCase()} (${o.payment_status})</span></div></div></div>`,
                                  })
                                }
                                className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium"
                                title="Print Delivery Slip"
                              >
                                <Truck className="w-3 h-3" />
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* CUSTOMER PRODUCT REQUESTS TAB */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {requests.length === 0 ? (
            <EmptyState
              icon={<MessageSquarePlus className="w-5 h-5" />}
              title="No unavailable product requests yet"
              description="When customers request products that aren't currently in stock, approve, reject, or mark them available here."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {requests.map((r) => (
                <div key={r.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-slate-900">{r.product_name}</p>
                    <p className="text-slate-500 mt-0.5">
                      {r.customer_name}{r.customer_mobile ? ` · ${r.customer_mobile}` : ''} · {formatDateTimeIST(r.created_at)}
                    </p>
                    {(r.brand_or_details || r.quantity_needed) && (
                      <p className="text-slate-600 mt-0.5">
                        {[r.quantity_needed ? `Qty: ${r.quantity_needed}` : '', r.brand_or_details].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusText status={r.status} />
                    <div className="flex items-center gap-1 ml-2">
                      {(['Approved', 'Available', 'Rejected'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleRequestStatus(r.id, st)}
                          className={`h-7 px-2.5 rounded-md border text-[11px] font-medium ${
                            r.status === st
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <InvoiceModal order={invoiceOrder} settings={settings} canPrint={canPrint} onClose={() => setInvoiceOrder(null)} />

      <PrintDispatchModal
        open={Boolean(printReceiptReq)}
        onClose={() => setPrintReceiptReq(null)}
        request={printReceiptReq}
        settings={settings}
      />

      <Modal
        open={Boolean(proofPreviewOrder)}
        onClose={() => setProofPreviewOrder(null)}
        title={proofPreviewOrder ? `Delivery Proof · ${proofPreviewOrder.invoice_number}` : 'Proof'}
        size="md"
      >
        {proofPreviewOrder && (
          <div className="space-y-3 text-xs">
            <img
              src={resolveApiUrl(proofPreviewOrder.proof_image_url)}
              alt="Delivery proof"
              className="w-full max-h-96 object-contain rounded-lg border border-slate-200 bg-slate-50"
            />
            {proofPreviewOrder.delivery_notes && (
              <p className="text-slate-700"><strong>Notes:</strong> {proofPreviewOrder.delivery_notes}</p>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(cancelOrderTarget)}
        onClose={() => setCancelOrderTarget(null)}
        onConfirm={async () => {
          if (!cancelOrderTarget) return;
          setCancellingOrder(true);
          try {
            await handleStatusChange(cancelOrderTarget.id, 'Cancelled');
            setCancelOrderTarget(null);
          } finally {
            setCancellingOrder(false);
          }
        }}
        title="Cancel Order & Restore Stock"
        message={
          cancelOrderTarget
            ? `Cancel order ${cancelOrderTarget.invoice_number} (${formatINR(cancelOrderTarget.total_amount)})? Stock quantities for all items in this order will be restored automatically.`
            : ''
        }
        confirmLabel="Cancel Order"
        tone="danger"
        busy={cancellingOrder}
      />
    </div>
  );
}
