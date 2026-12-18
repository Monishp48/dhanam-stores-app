import { useEffect, useState, type FormEvent } from 'react';
import { CreditCard, QrCode, CheckCircle2, XCircle, RotateCcw, Smartphone, Plus, Search } from 'lucide-react';
import type { IntegrationStatus, PaymentRecord, StoreSettings, UtilityTransaction } from '../types';
import { apiFetch, buildUpiUri, formatDateTimeIST, formatINR } from '../lib/api';
import { STORE_ASSETS } from '../lib/assets';
import { ConfirmModal, EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';
import { QrCodeDisplay } from '../components/QrCodeDisplay';

export function PaymentsPage({
  settings,
  isAdmin,
  canViewFinancials = true,
}: {
  settings: StoreSettings | null;
  isAdmin: boolean;
  canViewFinancials?: boolean;
}) {
  const { notify } = useToast();
  const [tab, setTab] = useState<'ledger' | 'paytm' | 'utilities'>('ledger');
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [utilities, setUtilities] = useState<UtilityTransaction[]>([]);
  const [statusInfo, setStatusInfo] = useState<IntegrationStatus | null>(null);
  const [filterStatus, setFilterStatus] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // Quick Paytm QR amount generator
  const [qrAmount, setQrAmount] = useState('');
  const [qrNote, setQrNote] = useState('Dhanam Stores Purchase');

  // Verify payment modal
  const [verifyItem, setVerifyItem] = useState<PaymentRecord | null>(null);
  const [verifyRef, setVerifyRef] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('');

  // Refund confirmation modal
  const [refundTarget, setRefundTarget] = useState<PaymentRecord | null>(null);
  const [refundBusy, setRefundBusy] = useState(false);

  // Utility counter service modal (Money Transfer & Mobile Recharge)
  const [utilOpen, setUtilOpen] = useState(false);
  const [utilForm, setUtilForm] = useState({
    service_type: 'mobile_recharge' as 'money_transfer' | 'mobile_recharge',
    customer_name: '',
    customer_mobile: '',
    recipient_or_operator: '',
    amount: '',
    service_fee: String(settings?.utility_pricing?.mobile_recharge_fee_flat ?? 0),
    payment_method: settings?.payment_cash_enabled === false ? 'paytm' : 'cash',
    reference_no: '',
    notes: '',
  });

  const computeUtilityFee = (serviceType: 'money_transfer' | 'mobile_recharge', amtStr: string): string => {
    const up = settings?.utility_pricing;
    if (!up) return '0';
    if (serviceType === 'mobile_recharge') {
      return String(up.mobile_recharge_fee_flat ?? 0);
    }
    const amt = Number(amtStr || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      return String(up.money_transfer_min_fee ?? 0);
    }
    const pctFee = Math.round(amt * (Number(up.money_transfer_fee_pct || 0) / 100) * 100) / 100;
    return String(Math.max(Number(up.money_transfer_min_fee || 0), pctFee));
  };

  const load = async () => {
    setLoading(true);
    try {
      const [pRes, uRes, iRes] = await Promise.all([
        apiFetch<{ payments: PaymentRecord[] }>('/api/payments'),
        apiFetch<{ transactions: UtilityTransaction[] }>('/api/utilities'),
        apiFetch<IntegrationStatus>('/api/integrations/status'),
      ]);
      setPayments(pRes.payments || []);
      setUtilities(uRes.transactions || []);
      setStatusInfo(iRes);
    } catch (err: any) {
      notify(err.message || 'Could not load payments.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleVerify = async (status: 'Paid' | 'Failed') => {
    if (!verifyItem) return;
    try {
      await apiFetch(`/api/payments/${verifyItem.id}/verify`, {
        method: 'PATCH',
        json: { status, transaction_ref: verifyRef, notes: verifyNotes },
      });
      notify(`Payment marked ${status}.`, 'success');
      setVerifyItem(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Verification failed.', 'error');
    }
  };

  const handleRefund = async (p: PaymentRecord) => {
    setRefundBusy(true);
    try {
      await apiFetch(`/api/payments/${p.id}/refund`, {
        method: 'POST',
        json: { amount: p.amount, reason: 'Refund issued by Store Admin' },
      });
      notify('Refund status recorded.', 'info');
      setRefundTarget(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Refund failed.', 'error');
    } finally {
      setRefundBusy(false);
    }
  };

  const handleSaveUtility = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/utilities', {
        method: 'POST',
        json: {
          ...utilForm,
          amount: Number(utilForm.amount),
          service_fee: Number(utilForm.service_fee || 0),
        },
      });
      notify('Counter service recorded.', 'success');
      setUtilOpen(false);
      setUtilForm({
        service_type: 'mobile_recharge',
        customer_name: '',
        customer_mobile: '',
        recipient_or_operator: '',
        amount: '',
        service_fee: '0',
        payment_method: 'cash',
        reference_no: '',
        notes: '',
      });
      load();
    } catch (err: any) {
      notify(err.message || 'Could not record transaction.', 'error');
    }
  };

  const visiblePayments = payments.filter((p) => {
    if (filterStatus !== 'All' && p.status !== filterStatus) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.invoice_number.toLowerCase().includes(q) ||
      p.transaction_ref.toLowerCase().includes(q) ||
      p.customer_name.toLowerCase().includes(q)
    );
  });
  const pendingVerifications = payments.filter((p) => p.status === 'Verification Required').length;
  const activeUpiId = settings?.paytm_upi_id || 'paytm.s38mno4@pty';
  const activeMerchantName = settings?.paytm_merchant_name || 'KAMALESH P';
  const officialQrUrl = settings?.paytm_qr_image_url || STORE_ASSETS.paytmQr;
  const upiUri = activeUpiId
    ? buildUpiUri(activeUpiId, activeMerchantName, Number(qrAmount || 0), qrNote)
    : '';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight">Payments &amp; Counter Services</h1>
          <p className="text-xs text-[#5A635C] mt-0.5">
            Paytm QR &amp; Soundbox verification · Razorpay online status · Cash · Money Transfer &amp; Recharge
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#EFECE0] border border-[#E6E2D3] rounded-lg self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'ledger' ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
            }`}
          >
            History {pendingVerifications > 0 ? `(${pendingVerifications})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setTab('paytm')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'paytm' ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
            }`}
          >
            Paytm QR &amp; Gateways
          </button>
          <button
            type="button"
            onClick={() => setTab('utilities')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              tab === 'utilities' ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
            }`}
          >
            Transfer &amp; Recharge
          </button>
        </div>
      </div>

      {/* Honest Gateway Integration Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-[#5A635C]">Paytm In-Store (Soundbox)</p>
          <p className="font-semibold text-[#252B27] mt-1">
            {statusInfo?.paytm.upi_qr_configured ? 'Dynamic UPI QR Active' : 'UPI ID Not Configured'}
          </p>
          <p className="text-[11px] text-[#5A635C] mt-1">
            {statusInfo?.paytm.webhook_configured
              ? 'Official Paytm webhook signature active.'
              : 'Manual staff verification via Paytm Soundbox / merchant app.'}
          </p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-[#5A635C]">Razorpay Online Gateway</p>
          <p className={`font-semibold mt-1 ${statusInfo?.razorpay.configured ? 'text-[#39865A]' : 'text-amber-700'}`}>
            {statusInfo?.razorpay.configured ? 'Server Keys Configured' : 'Pending Server Credentials'}
          </p>
          <p className="text-[11px] text-[#5A635C] mt-1">
            HMAC-SHA256 verification route &amp; webhook ready. Set RAZORPAY_KEY_ID &amp; SECRET in server env.
          </p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-[#5A635C]">Cash Counter Policy</p>
          <p className="font-semibold text-[#39865A] mt-1">Authorised Staff Confirmation</p>
          <p className="text-[11px] text-[#5A635C] mt-1">
            Delivery cash collections enter Verification Required until confirmed at the store counter.
          </p>
        </div>
      </div>

      {tab === 'ledger' && (
        <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#E6E2D3] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#EFECE0] rounded-lg overflow-x-auto">
              {['All', 'Verification Required', 'Pending', 'Paid', 'Failed', 'Refunded'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    filterStatus === st ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search UTR, invoice, customer..."
                  className="h-8 pl-8 pr-2.5 text-xs rounded-lg border border-slate-300 w-52"
                />
              </div>
              <span className="text-xs text-slate-500 font-mono">{visiblePayments.length} records</span>
            </div>
          </div>

          {!loading && visiblePayments.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="w-5 h-5" />}
              title="No payment transactions found"
              description="Every POS bill, online order, credit payment, water payment, print payment, and utility fee is recorded here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Date</th>
                    <th className="px-4 py-2.5 text-left font-medium">Source / Ref</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-left font-medium">Provider</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-left font-medium">Verified By</th>
                    <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visiblePayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTimeIST(p.created_at)}</td>
                      <td className="px-4 py-2.5">
                        <p className="font-mono text-slate-900 font-medium">{p.invoice_number || `#${p.id}`}</p>
                        {p.transaction_ref && (
                          <p className="text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 inline-block mt-0.5">
                            UTR: {p.transaction_ref}
                          </p>
                        )}
                        <p className="text-[10px] text-slate-400 capitalize mt-0.5">{p.source_type}</p>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{p.customer_name || '—'}</td>
                      <td className="px-4 py-2.5 uppercase font-mono text-[11px] text-slate-600">{p.provider}</td>
                      <td className="px-4 py-2.5"><StatusText status={p.status} /></td>
                      <td className="px-4 py-2.5 text-slate-500">{p.verified_by || '—'}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">{formatINR(p.amount)}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {(p.status === 'Pending' || p.status === 'Verification Required') && (
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyItem(p);
                                setVerifyRef(p.transaction_ref || '');
                                setVerifyNotes(p.notes || '');
                              }}
                              className="h-7 px-2.5 rounded-md bg-[#174D35] hover:bg-[#113B29] text-white text-[11px] font-medium"
                            >
                              Verify
                            </button>
                          )}
                          {isAdmin && canViewFinancials && p.status === 'Paid' && settings?.refunds_enabled !== false && (
                            <button
                              type="button"
                              onClick={() => setRefundTarget(p)}
                              className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-[#E6E2D3] hover:bg-red-50 hover:text-red-700 text-[#5A635C] text-[11px]"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Refund
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'paytm' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-[#E6E2D3] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#174D35]" />
              <h2 className="text-sm font-semibold text-[#252B27]">Counter Paytm / UPI QR Generator</h2>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Amount (₹, optional)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={qrAmount}
                  onChange={(e) => setQrAmount(e.target.value)}
                  placeholder="Open amount"
                  className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Note</label>
                <input
                  value={qrNote}
                  onChange={(e) => setQrNote(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
            </div>
            <div className="pt-3 flex flex-col items-center gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full items-center">
                <div className="flex flex-col items-center p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-semibold text-slate-700 mb-2">Official Store Paytm QR</span>
                  <QrCodeDisplay
                    src={officialQrUrl}
                    value={upiUri}
                    size={200}
                    merchantName={activeMerchantName}
                    label={activeUpiId}
                  />
                </div>
                <div className="flex flex-col items-center p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-semibold text-slate-700 mb-2">
                    {Number(qrAmount || 0) > 0 ? `Dynamic QR · ${formatINR(Number(qrAmount))}` : 'Dynamic Amount UPI QR'}
                  </span>
                  <QrCodeDisplay
                    value={upiUri}
                    size={175}
                    merchantName={activeMerchantName}
                    label={activeUpiId}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs text-slate-600 leading-relaxed">
            <h2 className="text-sm font-semibold text-slate-900">Official Webhook &amp; Gateway Architecture</h2>
            <div>
              <p className="font-medium text-slate-800">Paytm Soundbox Note</p>
              <p className="mt-0.5">
                A physical Paytm Soundbox announces audio alerts directly over Paytm&apos;s cellular/Wi-Fi network and does not pair directly with browsers. For automatic payment updates, connect official Paytm Merchant Webhooks to:
              </p>
              <code className="block mt-1.5 p-2 rounded bg-slate-100 text-slate-800 font-mono text-[11px] break-all">
                POST /api/payments/paytm/webhook (Header: X-Paytm-Signature)
              </code>
            </div>
            <div className="pt-3 border-t border-slate-200">
              <p className="font-medium text-slate-800">Razorpay Online Checkout</p>
              <p className="mt-0.5">
                Set <code>RAZORPAY_KEY_ID</code>, <code>RAZORPAY_KEY_SECRET</code>, and <code>RAZORPAY_WEBHOOK_SECRET</code> in server environment secrets. Server-side endpoints implemented:
              </p>
              <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-slate-700">
                <li>POST /api/payments/razorpay/create-order</li>
                <li>POST /api/payments/razorpay/verify (HMAC-SHA256)</li>
                <li>POST /api/payments/razorpay/webhook</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {tab === 'utilities' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setUtilForm({
                  service_type: 'mobile_recharge',
                  customer_name: '',
                  customer_mobile: '',
                  recipient_or_operator: '',
                  amount: '',
                  service_fee: computeUtilityFee('mobile_recharge', ''),
                  payment_method: settings?.payment_cash_enabled === false ? 'paytm' : 'cash',
                  reference_no: '',
                  notes: '',
                });
                setUtilOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              Log Transfer / Recharge
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {utilities.length === 0 ? (
              <EmptyState
                icon={<Smartphone className="w-5 h-5" />}
                title="No money transfers or mobile recharges logged"
                description="Track in-store Money Transfer and Mobile Recharge amounts, service commission fees, and UTR references here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Date</th>
                      <th className="px-4 py-2.5 text-left font-medium">Service</th>
                      <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                      <th className="px-4 py-2.5 text-left font-medium">Recipient / Operator</th>
                      <th className="px-4 py-2.5 text-left font-medium">Ref No.</th>
                      <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                      <th className="px-4 py-2.5 text-right font-medium">Service Fee</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {utilities.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTimeIST(u.created_at)}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {u.service_type === 'money_transfer' ? 'Money Transfer' : 'Mobile Recharge'}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {u.customer_name} {u.customer_mobile ? `· ${u.customer_mobile}` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{u.recipient_or_operator}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{u.reference_no}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(u.amount)}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700 font-medium">
                          {formatINR(u.service_fee)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Verify Payment Modal */}
      <Modal
        open={Boolean(verifyItem)}
        onClose={() => setVerifyItem(null)}
        title="Verify Payment"
        subtitle={verifyItem ? `${verifyItem.invoice_number || `#${verifyItem.id}`} · ${formatINR(verifyItem.amount)}` : ''}
        size="sm"
      >
        {verifyItem && (
          <div className="space-y-3.5 text-xs">
            <p className="text-slate-600">
              Confirm this payment only after checking cash in hand, Paytm Soundbox announcement, or your merchant settlement app.
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Transaction Reference / UTR</label>
              <input value={verifyRef} onChange={(e) => setVerifyRef(e.target.value)} className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Verification Notes</label>
              <input value={verifyNotes} onChange={(e) => setVerifyNotes(e.target.value)} className="w-full h-9 px-3 rounded-lg border border-slate-300" />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleVerify('Failed')}
                className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-medium"
              >
                <XCircle className="w-3.5 h-3.5" />
                Mark Failed
              </button>
              <button
                type="button"
                onClick={() => handleVerify('Paid')}
                className="inline-flex items-center gap-1 h-9 px-4 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 font-medium"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Confirm Paid
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Log Utility Transaction Modal */}
      <Modal open={utilOpen} onClose={() => setUtilOpen(false)} title="Log Money Transfer / Mobile Recharge" size="md">
        <form onSubmit={handleSaveUtility} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Service Type</label>
              <select
                value={utilForm.service_type}
                onChange={(e) => {
                  const st = e.target.value as 'money_transfer' | 'mobile_recharge';
                  setUtilForm({
                    ...utilForm,
                    service_type: st,
                    service_fee: computeUtilityFee(st, utilForm.amount),
                  });
                }}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="mobile_recharge">Mobile Recharge</option>
                <option value="money_transfer">Money Transfer</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Paid Via</label>
              <select
                value={utilForm.payment_method}
                onChange={(e) => setUtilForm({ ...utilForm, payment_method: e.target.value })}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {settings?.payment_cash_enabled !== false && <option value="cash">Cash</option>}
                {settings?.payment_paytm_enabled !== false && <option value="paytm">Paytm / UPI</option>}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name *</label>
              <input required value={utilForm.customer_name} onChange={(e) => setUtilForm({ ...utilForm, customer_name: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number</label>
              <input value={utilForm.customer_mobile} onChange={(e) => setUtilForm({ ...utilForm, customer_mobile: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {utilForm.service_type === 'money_transfer' ? 'Recipient Bank / UPI / Name *' : 'Operator & Number (Jio / Airtel / Vi / BSNL) *'}
            </label>
            <input required value={utilForm.recipient_or_operator} onChange={(e) => setUtilForm({ ...utilForm, recipient_or_operator: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={utilForm.amount}
                onChange={(e) => {
                  const amt = e.target.value;
                  setUtilForm({
                    ...utilForm,
                    amount: amt,
                    service_fee: computeUtilityFee(utilForm.service_type, amt),
                  });
                }}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Service Fee (₹)</label>
              <input type="number" step="0.5" min="0" value={utilForm.service_fee} onChange={(e) => setUtilForm({ ...utilForm, service_fee: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference / UTR</label>
              <input value={utilForm.reference_no} onChange={(e) => setUtilForm({ ...utilForm, reference_no: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setUtilOpen(false)} className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27]">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium">Record Entry</button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        onConfirm={() => {
          if (refundTarget) handleRefund(refundTarget);
        }}
        title="Confirm Payment Refund"
        message={
          refundTarget
            ? `Record a full refund of ${formatINR(refundTarget.amount)} for ${refundTarget.invoice_number || refundTarget.customer_name || `payment #${refundTarget.id}`}?`
            : ''
        }
        confirmLabel="Issue Refund"
        tone="danger"
        busy={refundBusy}
      />
    </div>
  );
}
