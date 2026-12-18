import { useEffect, useState, type FormEvent } from 'react';
import JsBarcode from 'jsbarcode';
import { Droplets, Plus, Printer, IndianRupee, Camera } from 'lucide-react';
import type { StoreSettings, WaterDelivery } from '../types';
import { apiFetch, formatDateTimeIST, formatINR, formatNumberIN } from '../lib/api';
import { STORE_ASSETS } from '../lib/assets';
import { lookupProductByBarcode } from '../lib/barcodeLookup';
import { BarcodeDisplay } from '../components/BarcodeDisplay';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { PrintDispatchModal, type PrintDispatchRequest } from '../components/PrintDispatchModal';
import { EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';

interface WaterOverview {
  config: {
    barcode: string;
    unit_price: number;
    deposit_amount: number;
    deposit_enabled: boolean;
  };
  summary: {
    total_delivered: number;
    total_returned: number;
    total_billed: number;
    total_collected: number;
    pending_empty_cans: number;
    total_deposits_held: number;
    pending_water_balance: number;
  };
  deliveries: WaterDelivery[];
  customers: Array<{
    id: number;
    full_name: string;
    mobile: string;
    address: string;
    water_pending_cans: number;
    water_deposit_held: number;
    water_balance: number;
  }>;
  payments: any[];
  monthly: Array<{
    month: string;
    cans_delivered: number;
    empty_cans_returned: number;
    revenue: number;
    collected: number;
  }>;
}

export function WaterSupplyPage({
  isAdmin,
  settings = null,
  canPrint = true,
}: {
  isAdmin: boolean;
  settings?: StoreSettings | null;
  canPrint?: boolean;
}) {
  const { notify } = useToast();
  const [data, setData] = useState<WaterOverview | null>(null);
  const [deliveryTeam, setDeliveryTeam] = useState<Array<{ id: number; full_name: string }>>([]);
  const [tab, setTab] = useState<'deliveries' | 'customers' | 'payments' | 'monthly'>('deliveries');
  const [loading, setLoading] = useState(true);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [printRequest, setPrintRequest] = useState<PrintDispatchRequest | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [cansDelivered, setCansDelivered] = useState('1');
  const [emptyReturned, setEmptyReturned] = useState('1');
  const [unitPrice, setUnitPrice] = useState('40');
  const [depositCharged, setDepositCharged] = useState('0');
  const [depositRefunded, setDepositRefunded] = useState('0');
  const [paidAmount, setPaidAmount] = useState('40');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [assignedId, setAssignedId] = useState('');
  const [status, setStatus] = useState<'Delivered' | 'Scheduled' | 'Out for Delivery'>('Delivered');
  const [notes, setNotes] = useState('');

  // Quick add water customer
  const [addCustOpen, setAddCustOpen] = useState(false);
  const [newCust, setNewCust] = useState({ full_name: '', mobile: '', address: '' });

  // Water balance payment modal
  const [payCust, setPayCust] = useState<WaterOverview['customers'][0] | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('cash');

  const load = async () => {
    setLoading(true);
    try {
      const [wRes, dRes] = await Promise.all([
        apiFetch<WaterOverview>('/api/water/overview'),
        apiFetch<{ delivery_persons: any[] }>('/api/users/delivery-team'),
      ]);
      setData(wRes);
      setDeliveryTeam(dRes.delivery_persons || []);
      setUnitPrice(String(wRes.config.unit_price));
      if (!customerId && wRes.customers.length > 0) {
        setCustomerId(String(wRes.customers[0].id));
      }
    } catch (err: any) {
      notify(err.message || 'Could not load Dhanam Waters data.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const computedTotal =
    (Number(cansDelivered) || 0) * (Number(unitPrice) || 0) +
    (Number(depositCharged) || 0) -
    (Number(depositRefunded) || 0);

  const handleCreateDelivery = async (e: FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      notify('Select or add a water customer first.', 'error');
      return;
    }
    try {
      await apiFetch('/api/water/deliveries', {
        method: 'POST',
        json: {
          customer_id: Number(customerId),
          cans_delivered: Number(cansDelivered || 0),
          empty_cans_returned: Number(emptyReturned || 0),
          unit_price: Number(unitPrice || 40),
          deposit_charged: Number(depositCharged || 0),
          deposit_refunded: Number(depositRefunded || 0),
          paid_amount: Number(paidAmount || 0),
          payment_method: paymentMethod,
          assigned_delivery_id: assignedId ? Number(assignedId) : null,
          status,
          notes,
        },
      });
      notify('Water delivery record saved.', 'success');
      setModalOpen(false);
      setNotes('');
      setDepositCharged('0');
      setDepositRefunded('0');
      load();
    } catch (err: any) {
      notify(err.message || 'Could not save water delivery.', 'error');
    }
  };

  const handleQuickAddCustomer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ customer: any }>('/api/customers', {
        method: 'POST',
        json: newCust,
      });
      notify(`Customer "${newCust.full_name}" added.`, 'success');
      setAddCustOpen(false);
      setNewCust({ full_name: '', mobile: '', address: '' });
      setCustomerId(String(res.customer.id));
      load();
    } catch (err: any) {
      notify(err.message || 'Could not create customer.', 'error');
    }
  };

  const handleCollectWaterPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payCust) return;
    try {
      await apiFetch(`/api/customers/${payCust.id}/ledger`, {
        method: 'POST',
        json: {
          entry_type: 'water_payment',
          amount: Number(payAmt),
          payment_method: payMethod,
          notes: 'Dhanam Waters 20L balance payment',
        },
      });
      notify('Water payment recorded.', 'success');
      setPayCust(null);
      setPayAmt('');
      load();
    } catch (err: any) {
      notify(err.message || 'Failed to collect payment.', 'error');
    }
  };

  const handleMarkDelivered = async (w: WaterDelivery) => {
    try {
      await apiFetch(`/api/water/deliveries/${w.id}`, {
        method: 'PATCH',
        json: { status: 'Delivered', empty_cans_returned: w.empty_cans_returned, paid_amount: w.total_amount },
      });
      notify('Marked delivered & customer empty cans updated.', 'success');
      load();
    } catch (err: any) {
      notify(err.message || 'Update failed.', 'error');
    }
  };

  const s = data?.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight">Dhanam Waters</h1>
          <p className="text-xs text-[#5A635C] mt-0.5">
            20 Litre Drinking Water Can supply, empty can returns, deposits &amp; monthly ledger
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddCustOpen(true)}
            className="h-9 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
          >
            + Water Customer
          </button>
          <button
            type="button"
            onClick={() => {
              if (!data?.customers.length) {
                setAddCustOpen(true);
                notify('Add a customer first to log a water delivery.', 'info');
                return;
              }
              const p = data.config.unit_price;
              setUnitPrice(String(p));
              setCansDelivered('1');
              setEmptyReturned('1');
              setPaidAmount(String(p));
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            Log Can Delivery
          </button>
        </div>
      </div>

      {/* Product Identity & Single Unique 1D Barcode Card */}
      <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-3 bg-[#EFECE0]">
          <img
            src={STORE_ASSETS.waterCan}
            alt="20 Litre Drinking Water Can"
            referrerPolicy="no-referrer"
            className="w-full h-44 lg:h-full object-cover"
          />
        </div>
        <div className="lg:col-span-5 p-5 flex flex-col justify-between gap-3">
          <div>
            <p className="text-xs text-[#174D35] font-semibold">Standard SKU · Drinking Water Supply</p>
            <h2 className="font-editorial text-lg font-bold text-[#252B27] mt-0.5">20 Litre Drinking Water Can</h2>
            <p className="text-xs text-[#5A635C] mt-1 leading-relaxed">
              This single 1D product barcode identifies the 20L water can SKU for quick POS scanning. Physical empty can counts are tracked per customer account below rather than individual plastic jar serials.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 pt-3 border-t border-[#EFECE0] text-xs">
            <div>
              <span className="text-[#5A635C]">Default Refill Rate</span>
              <p className="font-mono font-bold text-[#252B27] text-sm">{formatINR(data?.config.unit_price ?? 40)} / can</p>
            </div>
            <div>
              <span className="text-[#5A635C]">Refundable Deposit</span>
              <p className="font-mono font-bold text-[#252B27] text-sm">
                {data?.config.deposit_enabled ? `${formatINR(data?.config.deposit_amount ?? 150)} (optional)` : 'Disabled'}
              </p>
            </div>
          </div>
        </div>
        <div className="lg:col-span-4 p-5 border-t lg:border-t-0 lg:border-l border-[#E6E2D3] flex flex-col items-center justify-center bg-[#FAF8F0]">
          <p className="text-[11px] font-medium text-[#5A635C] mb-2">Unique 1D Product Barcode (DHN-WTR20L)</p>
          <div className="bg-white border border-[#E6E2D3] rounded-lg p-3">
            <BarcodeDisplay value={data?.config.barcode || '8906001200017'} height={48} />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-3 no-print">
            {canPrint && (
              <button
                type="button"
                onClick={() => {
                  const barcode = data?.config.barcode || '8906001200017';
                  const price = Number(data?.config.unit_price ?? 40).toFixed(2);
                  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                  JsBarcode(svg, barcode, {
                    format: /^\d{13}$/.test(barcode) ? 'EAN13' : 'CODE128',
                    width: 1.8,
                    height: 44,
                    displayValue: true,
                    fontSize: 11,
                  });
                  const cell = `<div style="width:60mm;height:36mm;border:1px dashed #cbd5e1;padding:3mm;display:flex;flex-direction:column;justify-content:space-between;align-items:center;text-align:center;">
                    <div style="font-size:9px;font-weight:700;color:#174D35;">${(settings?.store_name || 'DHANAM STORES').replace(/</g, '&lt;')}</div>
                    <div style="font-size:10px;font-weight:700;">20 Litre Drinking Water Can</div>
                    <div>${svg.outerHTML}</div>
                    <div style="font-size:9px;font-weight:700;">₹${price} / can · DHN-WTR20L</div>
                  </div>`;
                  setPrintRequest({
                    jobType: 'barcode_labels',
                    title: 'Dhanam Waters 20L Can Barcode Labels (6 stickers)',
                    sourceRef: barcode,
                    bodyHtml: `<div style="display:flex;flex-wrap:wrap;gap:4mm;">${Array(6).fill(cell).join('')}</div>`,
                  });
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#174D35] hover:underline"
              >
                <Printer className="w-3.5 h-3.5" />
                Print product barcode
              </button>
            )}
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#252B27] hover:underline"
            >
              <Camera className="w-3.5 h-3.5 text-[#174D35]" />
              Scan Can Barcode
            </button>
          </div>
          {isAdmin && (
            <p className="text-[10px] text-[#5A635C] mt-1">Change barcode or deposit under Settings</p>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-xs text-[#5A635C]">Total Cans Delivered</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#252B27] mt-1">
            {formatNumberIN(s?.total_delivered, 0)}
          </p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-xs text-[#5A635C]">Pending Empty Cans</p>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {formatNumberIN(s?.pending_empty_cans, 0)}
          </p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-xs text-[#5A635C]">Customer Water Balance Due</p>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {formatINR(s?.pending_water_balance)}
          </p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-xs text-[#5A635C]">Refundable Deposits Held</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#39865A] mt-1">
            {formatINR(s?.total_deposits_held)}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E6E2D3] flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1 p-1 bg-[#EFECE0] border border-[#E6E2D3] rounded-lg">
            {(
              [
                ['deliveries', 'Delivery Log'],
                ['customers', 'Customer Cans & Balances'],
                ['payments', 'Payment History'],
                ['monthly', 'Monthly Report'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                  tab === k ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {tab === 'deliveries' && (
          !loading && (data?.deliveries || []).length === 0 ? (
            <EmptyState
              icon={<Droplets className="w-5 h-5" />}
              title="No water deliveries recorded yet"
              description="Log a 20L water can delivery or empty can return to track customer pending cans and water balances."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Date</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-right font-medium">Delivered</th>
                    <th className="px-4 py-2.5 text-right font-medium">Empty Ret.</th>
                    <th className="px-4 py-2.5 text-left font-medium">Assigned To</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total / Paid</th>
                    <th className="px-4 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.deliveries || []).map((w) => (
                    <tr key={w.id}>
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTimeIST(w.created_at)}</td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">{w.customer_name}</p>
                        <p className="text-[11px] font-mono text-slate-400">{w.customer_mobile || '—'}</p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">{w.cans_delivered}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">{w.empty_cans_returned}</td>
                      <td className="px-4 py-2.5 text-slate-600">{w.assigned_delivery_name || 'Counter'}</td>
                      <td className="px-4 py-2.5"><StatusText status={w.status} /></td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{formatINR(w.total_amount)}</div>
                        <div className="text-[10px] text-slate-400">Paid: {formatINR(w.paid_amount)}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {w.status !== 'Delivered' && w.status !== 'Cancelled' ? (
                          <button
                            type="button"
                            onClick={() => handleMarkDelivered(w)}
                            className="h-7 px-2.5 rounded-md bg-[#174D35] hover:bg-[#113B29] text-white text-[11px] font-medium"
                          >
                            Mark Delivered
                          </button>
                        ) : (
                          <StatusText status={w.payment_status} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {tab === 'customers' && (
          (data?.customers || []).length === 0 ? (
            <EmptyState title="No water customers yet" description="Add customers to monitor pending empty cans, refundable deposits, and monthly water dues." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-left font-medium">Mobile · Address</th>
                    <th className="px-4 py-2.5 text-right font-medium">Pending Empty Cans</th>
                    <th className="px-4 py-2.5 text-right font-medium">Deposit Held</th>
                    <th className="px-4 py-2.5 text-right font-medium">Water Balance Due</th>
                    <th className="px-4 py-2.5 text-right font-medium">Collect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.customers || []).map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{c.full_name}</td>
                      <td className="px-4 py-2.5 text-slate-600">
                        <span className="font-mono">{c.mobile || '—'}</span>
                        {c.address && <span className="text-slate-400"> · {c.address}</span>}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${c.water_pending_cans > 0 ? 'text-amber-700' : 'text-slate-700'}`}>
                        {c.water_pending_cans}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">{formatINR(c.water_deposit_held)}</td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${c.water_balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {formatINR(c.water_balance)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {c.water_balance > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayCust(c);
                              setPayAmt(String(c.water_balance));
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium"
                          >
                            <IndianRupee className="w-3 h-3" />
                            Pay
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {tab === 'payments' && (
          (data?.payments || []).length === 0 ? (
            <EmptyState title="No water payments recorded yet" description="Payments collected on water deliveries or balances will appear here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Date</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-left font-medium">Ref / Method</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.payments || []).map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTimeIST(p.created_at)}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{p.customer_name}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{p.transaction_ref} · {p.provider}</td>
                      <td className="px-4 py-2.5"><StatusText status={p.status} /></td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700">{formatINR(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {tab === 'monthly' && (
          (data?.monthly || []).length === 0 ? (
            <EmptyState title="No monthly water data yet" description="Monthly summaries of cans delivered, returned, and collected revenue appear here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Month</th>
                    <th className="px-4 py-2.5 text-right font-medium">Cans Delivered</th>
                    <th className="px-4 py-2.5 text-right font-medium">Empty Returned</th>
                    <th className="px-4 py-2.5 text-right font-medium">Billed Revenue</th>
                    <th className="px-4 py-2.5 text-right font-medium">Collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.monthly || []).map((m) => (
                    <tr key={m.month}>
                      <td className="px-4 py-2.5 font-mono font-medium text-slate-900">{m.month}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{m.cans_delivered}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{m.empty_cans_returned}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">{formatINR(m.revenue)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">{formatINR(m.collected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {/* Log Can Delivery Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Log 20L Water Can Delivery" size="md">
        <form onSubmit={handleCreateDelivery} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Customer *</label>
            <select required value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white">
              <option value="">Select customer</option>
              {(data?.customers || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name} ({c.mobile || 'No phone'}) · Pending empty: {c.water_pending_cans}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cans Delivered</label>
              <input
                type="number"
                min="0"
                value={cansDelivered}
                onChange={(e) => {
                  setCansDelivered(e.target.value);
                  const next = (Number(e.target.value) || 0) * (Number(unitPrice) || 0);
                  setPaidAmount(String(next));
                }}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Empty Returned</label>
              <input type="number" min="0" value={emptyReturned} onChange={(e) => setEmptyReturned(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rate / Can (₹)</label>
              <input type="number" min="0" step="0.5" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
          </div>

          {data?.config.deposit_enabled && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">New Deposit Charged (₹)</label>
                <input type="number" min="0" value={depositCharged} onChange={(e) => setDepositCharged(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Deposit Refunded (₹)</label>
                <input type="number" min="0" value={depositRefunded} onChange={(e) => setDepositRefunded(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as any)} className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="Delivered">Delivered Now</option>
                <option value="Scheduled">Scheduled</option>
                <option value="Out for Delivery">Out for Delivery</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assign Delivery Person</label>
              <select value={assignedId} onChange={(e) => setAssignedId(e.target.value)} className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="">Counter / Self</option>
                {deliveryTeam.map((dp) => (
                  <option key={dp.id} value={dp.id}>{dp.full_name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Paid Now (₹) · Total {formatINR(computedTotal)}</label>
              <input type="number" min="0" step="0.5" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method</label>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="cash">Cash</option>
                <option value="paytm">Paytm / UPI</option>
                <option value="credit">Add to Water Balance</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27]">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium">Save Record</button>
          </div>
        </form>
      </Modal>

      {/* Quick Add Water Customer Modal */}
      <Modal open={addCustOpen} onClose={() => setAddCustOpen(false)} title="Add Water Customer" size="sm">
        <form onSubmit={handleQuickAddCustomer} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[#252B27] mb-1">Full Name *</label>
            <input required value={newCust.full_name} onChange={(e) => setNewCust({ ...newCust, full_name: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-[#E6E2D3]" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#252B27] mb-1">Mobile *</label>
            <input required value={newCust.mobile} onChange={(e) => setNewCust({ ...newCust, mobile: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-[#E6E2D3]" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#252B27] mb-1">Delivery Address</label>
            <textarea rows={2} value={newCust.address} onChange={(e) => setNewCust({ ...newCust, address: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E6E2D3] resize-none" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddCustOpen(false)} className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27]">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium">Save</button>
          </div>
        </form>
      </Modal>

      {/* Collect Water Balance Payment */}
      <Modal open={Boolean(payCust)} onClose={() => setPayCust(null)} title={payCust ? `Collect Water Balance · ${payCust.full_name}` : 'Pay'} size="sm">
        {payCust && (
          <form onSubmit={handleCollectWaterPayment} className="space-y-3">
            <p className="text-xs text-[#5A635C]">Water balance due: <strong className="font-mono text-amber-700">{formatINR(payCust.water_balance)}</strong></p>
            <div>
              <label className="block text-xs font-medium text-[#252B27] mb-1">Amount Collected (₹) *</label>
              <input type="number" step="0.5" min="1" required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-[#E6E2D3]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#252B27] mb-1">Payment Method</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="w-full h-9 px-3 text-xs rounded-lg border border-[#E6E2D3] bg-white">
                <option value="cash">Cash</option>
                <option value="paytm">Paytm / UPI</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayCust(null)} className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27]">Cancel</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium">Record Payment</button>
            </div>
          </form>
        )}
      </Modal>

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={async (code) => {
          setScannerOpen(false);
          const res = await lookupProductByBarcode(code);
          if (res.found && res.product) {
            if (res.product.product_code === 'DHN-WTR20L' || res.product.barcode === (data?.config.barcode || '8906001200017')) {
              notify(`Verified 20L Water Can SKU (${res.product.barcode || res.product.product_code}). Opening delivery log.`, 'success');
              if (data?.customers.length) {
                setUnitPrice(String(data.config.unit_price));
                setModalOpen(true);
              }
            } else {
              notify(`Scanned "${res.product.english_name}" (${res.code}), which is not the 20L Water Can SKU.`, 'info');
            }
          } else {
            notify(res.message || `Unknown barcode "${code}".`, 'error');
          }
        }}
        title="Scan 20L Water Can Barcode"
        subtitle="Verify the DHN-WTR20L product label or open quick delivery logging."
      />

      <PrintDispatchModal
        open={Boolean(printRequest)}
        onClose={() => setPrintRequest(null)}
        request={printRequest}
        settings={settings}
      />
    </div>
  );
}
