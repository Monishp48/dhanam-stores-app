import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Scale,
  ScanBarcode,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  OrderRecord,
  OrderVerificationRecord,
  Product,
  StoreSettings,
  VerificationComparisonResult,
  VerificationLineComparison,
  VerificationScannedItem,
} from '../types';
import { apiFetch, formatDateTimeIST, formatINR, round2 } from '../lib/api';
import { lookupProductByBarcode, normalizeScannedBarcode } from '../lib/barcodeLookup';
import { EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { InvoiceModal } from '../components/InvoiceModal';

interface VerificationResponse {
  order: OrderRecord;
  verification: OrderVerificationRecord;
  comparison: VerificationComparisonResult;
}

const STATUS_STYLE: Record<VerificationLineComparison['status'], string> = {
  MATCHED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  MISSING: 'bg-red-100 text-red-800 border-red-200',
  'EXTRA ITEM': 'bg-[#F5EDD6] text-[#8C6518] border-[#D5A642]/50',
  'QUANTITY MISMATCH': 'bg-amber-100 text-amber-800 border-amber-200',
  'PRICE MISMATCH': 'bg-orange-100 text-orange-800 border-orange-200',
};

export function OrderVerificationPage({
  settings,
  initialOrderId = null,
  canResolveExceptions = false,
  canPrint = true,
}: {
  settings: StoreSettings | null;
  initialOrderId?: number | null;
  canResolveExceptions?: boolean;
  canPrint?: boolean;
}) {
  const { notify } = useToast();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(initialOrderId);
  const [data, setData] = useState<VerificationResponse | null>(null);
  const [scannedItems, setScannedItems] = useState<VerificationScannedItem[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  // Scanners & lookup
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [lastScanNotice, setLastScanNotice] = useState('');

  // Loose / Weight-based quick scan adder modal
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [weightProductId, setWeightProductId] = useState<string>('');
  const [weightGrams, setWeightGrams] = useState('500');
  const [weightUnitMode, setWeightUnitMode] = useState<'g' | 'kg' | 'unit'>('g');

  // Exception Resolution modal
  const [resolveTarget, setResolveTarget] = useState<VerificationLineComparison | null>(null);
  const [resolveAction, setResolveAction] = useState<
    'partial_fulfillment' | 'approved_substitution' | 'price_override_approved'
  >('partial_fulfillment');
  const [resolveLineNote, setResolveLineNote] = useState('');
  const [resolveReason, setResolveReason] = useState('');
  const [resolving, setResolving] = useState(false);

  // Final invoice preview
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);

  const loadOrdersAndProducts = useCallback(async () => {
    setLoadingOrders(true);
    try {
      const [oRes, pRes] = await Promise.all([
        apiFetch<{ orders: OrderRecord[] }>('/api/orders'),
        apiFetch<{ products: Product[] }>('/api/products'),
      ]);
      const validOrders = (oRes.orders || []).filter((o) => o.order_status !== 'Cancelled');
      setOrders(validOrders);
      setProducts(pRes.products || []);
      if (initialOrderId) {
        setSelectedOrderId(initialOrderId);
      } else if (!selectedOrderId && validOrders.length > 0) {
        const unverified = validOrders.find((o) => o.verification_status !== 'Verified');
        setSelectedOrderId((unverified || validOrders[0]).id);
      }
    } catch (err: any) {
      notify(err?.message || 'Failed to load orders for verification.', 'error');
    } finally {
      setLoadingOrders(false);
    }
  }, [initialOrderId, notify, selectedOrderId]);

  useEffect(() => {
    loadOrdersAndProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialOrderId) {
      setSelectedOrderId(initialOrderId);
    }
  }, [initialOrderId]);

  const loadOrderVerification = useCallback(
    async (orderId: number) => {
      setLoadingDetails(true);
      try {
        const res = await apiFetch<VerificationResponse>(`/api/orders/${orderId}/verification`);
        setData(res);
        setScannedItems(res.verification.scanned_items || []);
        setLastScanNotice('');
      } catch (err: any) {
        notify(err?.message || 'Could not load order verification details.', 'error');
      } finally {
        setLoadingDetails(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    if (selectedOrderId) {
      loadOrderVerification(selectedOrderId);
    }
  }, [selectedOrderId, loadOrderVerification]);

  const persistScannedItems = useCallback(
    async (nextItems: VerificationScannedItem[]) => {
      if (!selectedOrderId) return;
      setScannedItems(nextItems);
      setSaving(true);
      try {
        const res = await apiFetch<VerificationResponse>(`/api/orders/${selectedOrderId}/verification/save`, {
          method: 'POST',
          json: { scanned_items: nextItems },
        });
        setData(res);
        setOrders((prev) =>
          prev.map((o) =>
            o.id === selectedOrderId
              ? { ...o, verification_status: res.order.verification_status }
              : o
          )
        );
      } catch (err: any) {
        notify(err?.message || 'Could not save verification scan.', 'error');
      } finally {
        setSaving(false);
      }
    },
    [notify, selectedOrderId]
  );

  const isLocked = data?.verification?.status === 'Verified & Finalized';

  const handleScannedBarcode = useCallback(
    async (rawCode: string, qtyOverride?: number) => {
      if (!data || isLocked) return;
      const code = normalizeScannedBarcode(rawCode);
      if (!code) return;

      const lookup = await lookupProductByBarcode(code, products);
      if (!lookup.found || !lookup.product) {
        setLastScanNotice(`Unknown barcode "${code}" — not found in Store Catalogue.`);
        notify(`Unknown barcode "${code}".`, 'error');
        return;
      }

      const prod = lookup.product;
      const key = `product-${prod.id}`;
      // Use billed order unit price if item belongs to this order (respects wholesale/special tier), else selling price
      const origMatch = data.verification.original_items.find(
        (o) => o.key === key || (o.barcode && o.barcode === code)
      );
      const unitPrice = origMatch ? origMatch.unit_price : Number(prod.selling_price || 0);
      const stepQty = qtyOverride !== undefined ? qtyOverride : 1;

      const next = [...scannedItems];
      const idx = next.findIndex((s) => s.key === key || (s.barcode && s.barcode === code));
      if (idx >= 0) {
        const newQty = round2(next[idx].scanned_qty + stepQty);
        next[idx] = {
          ...next[idx],
          scanned_qty: newQty,
          scanned_unit_price: unitPrice,
          scanned_total: round2(newQty * unitPrice),
        };
      } else {
        next.push({
          key,
          item_type: 'product',
          product_id: prod.id,
          combo_id: null,
          barcode: prod.barcode || prod.product_code,
          name: prod.english_name,
          unit: prod.unit,
          scanned_qty: round2(stepQty),
          scanned_unit_price: round2(unitPrice),
          scanned_total: round2(stepQty * unitPrice),
        });
      }

      setLastScanNotice(`Scanned ${prod.english_name} (+${stepQty} ${prod.unit})`);
      await persistScannedItems(next);
    },
    [data, isLocked, notify, persistScannedItems, products, scannedItems]
  );

  // Global USB HID Barcode Scanner Listener
  const hidBufRef = useRef('');
  const hidLastKeyRef = useRef(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLocked || !data) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;

      const now = Date.now();
      if (now - hidLastKeyRef.current > 120) {
        hidBufRef.current = '';
      }
      hidLastKeyRef.current = now;

      if (e.key === 'Enter' && hidBufRef.current.length >= 3) {
        e.preventDefault();
        const code = hidBufRef.current;
        hidBufRef.current = '';
        handleScannedBarcode(code);
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        hidBufRef.current += e.key;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [data, handleScannedBarcode, isLocked]);

  const handleAdjustScannedQty = async (line: VerificationLineComparison, delta: number) => {
    if (!data || isLocked) return;
    const next = [...scannedItems];
    const idx = next.findIndex((s) => s.key === line.key);
    if (idx >= 0) {
      const updatedQty = round2(Math.max(0, next[idx].scanned_qty + delta));
      if (updatedQty <= 0) {
        next.splice(idx, 1);
      } else {
        next[idx] = {
          ...next[idx],
          scanned_qty: updatedQty,
          scanned_total: round2(updatedQty * next[idx].scanned_unit_price),
        };
      }
    } else if (delta > 0) {
      next.push({
        key: line.key,
        item_type: line.combo_id ? 'combo' : 'product',
        product_id: line.product_id,
        combo_id: line.combo_id,
        barcode: line.barcode,
        name: line.name,
        unit: line.unit,
        scanned_qty: round2(delta),
        scanned_unit_price: line.ordered_unit_price,
        scanned_total: round2(delta * line.ordered_unit_price),
      });
    }
    await persistScannedItems(next);
  };

  const handleRemoveScannedLine = async (key: string) => {
    if (!data || isLocked) return;
    const next = scannedItems.filter((s) => s.key !== key);
    await persistScannedItems(next);
  };

  const handleAddWeightProduct = async () => {
    if (!data || isLocked) return;
    const prod = products.find((p) => String(p.id) === weightProductId);
    if (!prod) {
      notify('Select a product first.', 'error');
      return;
    }
    const rawVal = Number(weightGrams);
    if (!Number.isFinite(rawVal) || rawVal <= 0) {
      notify('Enter a valid positive weight or quantity.', 'error');
      return;
    }

    let qtyInProductUnit = rawVal;
    const u = prod.unit.toLowerCase();
    if (weightUnitMode === 'g') {
      qtyInProductUnit = u === 'g' ? rawVal : round2(rawVal / 1000);
    } else if (weightUnitMode === 'kg') {
      qtyInProductUnit = u === 'g' ? round2(rawVal * 1000) : rawVal;
    }

    await handleScannedBarcode(prod.barcode || prod.product_code, qtyInProductUnit);
    setWeightModalOpen(false);
  };

  const handleResolveException = async () => {
    if (!selectedOrderId || !resolveTarget) return;
    if (resolveLineNote.trim().length < 3 || resolveReason.trim().length < 5) {
      notify('Provide both a specific item note and an overall resolution reason (min 5 characters).', 'error');
      return;
    }
    setResolving(true);
    try {
      const res = await apiFetch<VerificationResponse>(`/api/orders/${selectedOrderId}/verification/resolve`, {
        method: 'POST',
        json: {
          resolution_reason: resolveReason.trim(),
          exceptions: [
            {
              key: resolveTarget.key,
              action: resolveAction,
              note: resolveLineNote.trim(),
            },
          ],
        },
      });
      setData(res);
      setResolveTarget(null);
      setResolveLineNote('');
      notify('Authorized exception recorded in audit log.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not resolve exception.', 'error');
    } finally {
      setResolving(false);
    }
  };

  const handleFinalizeBill = async () => {
    if (!selectedOrderId || !data) return;
    setFinalizing(true);
    try {
      const res = await apiFetch<VerificationResponse>(`/api/orders/${selectedOrderId}/verification/finalize`, {
        method: 'POST',
      });
      setData(res);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === selectedOrderId ? { ...o, verification_status: 'Verified' } : o
        )
      );
      notify(`Bill ${res.order.invoice_number} verified and finalized!`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Cannot finalize while discrepancies remain.', 'error');
    } finally {
      setFinalizing(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.invoice_number.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.customer_mobile.toLowerCase().includes(q)
    );
  }, [orders, orderSearch]);

  const comparison = data?.comparison;
  const summary = comparison?.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#174D35]" />
            Order &amp; Bill Verification
          </h1>
          <p className="text-xs text-[#5A635C] mt-0.5">
            Scan packed items against original billed items · Detects missing, extra, quantity, or price discrepancies before finalizing
          </p>
        </div>
        <button
          type="button"
          onClick={loadOrdersAndProducts}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27] self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingOrders ? 'animate-spin' : ''}`} />
          Refresh Bills
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Order Selector */}
        <div className="lg:col-span-4 bg-white border border-[#E6E2D3] rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-[#E6E2D3] space-y-2.5 bg-[#FAF8F0]">
            <h2 className="text-xs font-semibold text-[#252B27]">Select Order / Bill to Verify</h2>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#5A635C] absolute left-2.5 top-2.5" />
              <input
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search invoice, customer, mobile..."
                className="w-full h-8 pl-8 pr-3 text-xs rounded-lg border border-[#E6E2D3] bg-white focus:border-[#174D35] focus:outline-none"
              />
            </div>
          </div>
          <div className="max-h-[540px] overflow-y-auto divide-y divide-[#EFECE0]">
            {loadingOrders ? (
              <p className="p-6 text-center text-xs text-[#5A635C]">Loading bills...</p>
            ) : filteredOrders.length === 0 ? (
              <p className="p-6 text-center text-xs text-[#5A635C]">No orders match this search.</p>
            ) : (
              filteredOrders.map((o) => {
                const active = selectedOrderId === o.id;
                const badge = o.verification_status || 'Unverified';
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => setSelectedOrderId(o.id)}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors ${
                      active ? 'bg-[#F5EDD6]/60 border-l-4 border-l-[#174D35]' : 'hover:bg-[#FAF8F0]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900">{o.invoice_number}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          badge === 'Verified'
                            ? 'bg-emerald-100 text-emerald-800'
                            : badge === 'Discrepancy'
                            ? 'bg-red-100 text-red-800'
                            : badge === 'In Progress'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {badge}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-600">
                      <span className="truncate">{o.customer_name}</span>
                      <span className="font-mono font-semibold text-slate-900">{formatINR(o.total_amount)}</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {o.channel.toUpperCase()} · {o.order_status} · {formatDateTimeIST(o.created_at)}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Verification Workstation */}
        <div className="lg:col-span-8 space-y-4">
          {!data || loadingDetails ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              {loadingDetails ? 'Loading order items...' : 'Select an order on the left to start barcode verification.'}
            </div>
          ) : (
            <>
              {/* Prominent Discrepancy / Incomplete Order Alert */}
              {summary && summary.missing_count > 0 && !isLocked && (
                <div className="rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 flex items-start gap-3 text-red-900">
                  <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-bold text-sm tracking-tight uppercase">
                      ORDER INCOMPLETE – {summary.missing_count} PRODUCT{summary.missing_count > 1 ? 'S' : ''} MISSING
                    </p>
                    <p className="mt-0.5 text-red-800">
                      Scan every missing product or resolve with an authorized exception reason before finalizing this bill.
                    </p>
                  </div>
                </div>
              )}

              {summary && summary.missing_count === 0 && summary.unresolved_count > 0 && !isLocked && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex items-start gap-3 text-amber-900">
                  <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-bold">
                      {summary.unresolved_count} UNRESOLVED DISCREPANCY ({summary.qty_mismatch_count} Qty Mismatch · {summary.extra_count} Extra · {summary.price_mismatch_count} Price Mismatch)
                    </p>
                    <p className="mt-0.5">Adjust scanned items or record an authorized exception reason to unlock finalization.</p>
                  </div>
                </div>
              )}

              {isLocked && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-emerald-900">
                  <div className="flex items-start gap-2.5 text-xs">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-sm">BILL VERIFIED &amp; FINALIZED</p>
                      <p className="text-emerald-800 mt-0.5">
                        Verified by <strong>{data.verification.verified_by}</strong> on{' '}
                        {formatDateTimeIST(data.verification.finalized_at)}
                        {data.verification.resolution_reason
                          ? ` · Exception Note: ${data.verification.resolution_reason}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  {canPrint && (
                    <button
                      type="button"
                      onClick={() => setInvoiceOrder(data.order)}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print / View Verified Bill
                    </button>
                  )}
                </div>
              )}

              {/* Order Summary + Scan Controls */}
              <div className="bg-white border border-[#E6E2D3] rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-slate-900">{data.order.invoice_number}</span>
                      <StatusText status={data.order.order_status} />
                      <StatusText status={data.order.payment_status} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {data.order.customer_name} {data.order.customer_mobile ? `· ${data.order.customer_mobile}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">Original Items</p>
                      <p className="font-mono font-bold text-slate-900">{formatINR(summary?.ordered_total || 0)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500">Scanned Value</p>
                      <p className="font-mono font-bold text-emerald-700">{formatINR(summary?.scanned_total || 0)}</p>
                    </div>
                  </div>
                </div>

                {/* Barcode Input + Camera + Loose Weight */}
                {!isLocked && (
                  <div className="flex flex-wrap items-center gap-2">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (barcodeInput.trim()) {
                          handleScannedBarcode(barcodeInput);
                          setBarcodeInput('');
                        }
                      }}
                      className="flex-1 min-w-[210px] flex items-center gap-2"
                    >
                      <div className="relative flex-1">
                        <ScanBarcode className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          value={barcodeInput}
                          onChange={(e) => setBarcodeInput(e.target.value)}
                          placeholder="Scan USB barcode or type SKU + Enter..."
                          className="w-full h-9 pl-8 pr-3 text-xs font-mono rounded-lg border border-slate-300"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={saving}
                        className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap"
                      >
                        Add Scan
                      </button>
                    </form>
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#D5A642]/50 bg-[#F5EDD6] hover:bg-[#EFECE0] text-[#174D35] text-xs font-medium whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Camera Scan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const firstWeight =
                          data.verification.original_items.find((o) => o.is_weight_based)?.product_id ||
                          products.find((p) => p.is_weight_based)?.id ||
                          products[0]?.id;
                        setWeightProductId(firstWeight ? String(firstWeight) : '');
                        setWeightGrams('500');
                        setWeightUnitMode('g');
                        setWeightModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-[#252B27] text-xs font-medium whitespace-nowrap"
                    >
                      <Scale className="w-3.5 h-3.5" />
                      Loose Weight Item
                    </button>
                  </div>
                )}

                {lastScanNotice && (
                  <p className="text-[11px] font-medium text-[#174D35] bg-[#F5EDD6] border border-[#D5A642]/50 rounded-lg px-3 py-1.5">
                    {lastScanNotice}
                  </p>
                )}

                {/* Comparison Table */}
                {comparison && comparison.lines.length === 0 ? (
                  <EmptyState
                    icon={<ClipboardCheck className="w-5 h-5" />}
                    title="No items in this order"
                    description="Select another bill to verify."
                  />
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 text-left font-medium">Product / Barcode</th>
                          <th className="px-3 py-2 text-right font-medium">Ordered</th>
                          <th className="px-3 py-2 text-center font-medium">Scanned Qty</th>
                          <th className="px-3 py-2 text-right font-medium">Billed vs Scanned</th>
                          <th className="px-3 py-2 text-left font-medium">Status</th>
                          <th className="px-3 py-2 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {comparison?.lines.map((line) => (
                          <tr key={line.key} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2.5">
                              <p className="font-semibold text-slate-900">{line.name}</p>
                              <p className="text-[10px] font-mono text-slate-500">
                                {line.barcode || 'No barcode'} · {line.unit}
                              </p>
                              {line.resolution && (
                                <p className="text-[10px] text-emerald-700 font-medium mt-0.5">
                                  Approved ({line.resolution.action.replace('_', ' ')}): {line.resolution.note}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">
                              {line.ordered_qty > 0 ? `${line.ordered_qty} ${line.unit}` : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {!isLocked ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustScannedQty(line, -1)}
                                    disabled={line.scanned_qty <= 0 || saving}
                                    className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100 disabled:opacity-40"
                                    title="Decrease scanned qty"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <span className="min-w-[44px] font-mono font-bold text-slate-900">
                                    {line.scanned_qty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleAdjustScannedQty(line, 1)}
                                    disabled={saving}
                                    className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100 disabled:opacity-40"
                                    title="Increment scanned qty"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <span className="font-mono font-bold">
                                  {line.scanned_qty} {line.unit}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                              <span className="text-slate-600">{formatINR(line.ordered_total)}</span>
                              <span className="mx-1 text-slate-300">/</span>
                              <span className="font-semibold text-slate-900">{formatINR(line.scanned_total)}</span>
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${
                                  STATUS_STYLE[line.status]
                                }`}
                              >
                                {line.status}
                              </span>
                              {line.status !== 'MATCHED' && (
                                <p className="text-[10px] text-slate-500 mt-0.5">{line.issue_detail}</p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                              {!isLocked && line.status !== 'MATCHED' && canResolveExceptions && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResolveTarget(line);
                                    setResolveAction(
                                      line.status === 'PRICE MISMATCH'
                                        ? 'price_override_approved'
                                        : line.status === 'EXTRA ITEM'
                                        ? 'approved_substitution'
                                        : 'partial_fulfillment'
                                    );
                                    setResolveLineNote(line.resolution?.note || '');
                                    setResolveReason(data.verification.resolution_reason || '');
                                  }}
                                  className="h-7 px-2 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-medium"
                                >
                                  Resolve
                                </button>
                              )}
                              {!isLocked && line.status === 'EXTRA ITEM' && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveScannedLine(line.key)}
                                  className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                                  title="Remove extra scanned item"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Finalization Gate Bar */}
                {!isLocked && summary && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                    <div className="text-xs text-slate-600">
                      Matched: <strong className="font-mono text-emerald-700">{summary.matched_count}</strong> /{' '}
                      <strong className="font-mono">{summary.ordered_lines}</strong> · Unresolved:{' '}
                      <strong className={`font-mono ${summary.unresolved_count > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                        {summary.unresolved_count}
                      </strong>
                    </div>
                    <button
                      type="button"
                      disabled={!summary.can_finalize || finalizing || saving}
                      onClick={handleFinalizeBill}
                      className={`inline-flex items-center gap-1.5 h-10 px-4 rounded-lg text-xs font-semibold transition-colors ${
                        summary.can_finalize
                          ? 'bg-[#174D35] hover:bg-[#113B29] text-white'
                          : 'bg-[#EFECE0] text-[#5A635C] cursor-not-allowed'
                      }`}
                    >
                      {summary.can_finalize ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <Lock className="w-4 h-4" />
                      )}
                      {finalizing
                        ? 'Finalizing...'
                        : summary.can_finalize
                        ? 'Finalize Verified Bill'
                        : `Blocked (${summary.unresolved_count} Unresolved)`}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Mobile Camera Scanner (Continuous mode) */}
      <BarcodeScannerModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        continuous={true}
        title="Scan Packed Items (Continuous)"
        subtitle="Scan each packed product barcode to verify against the original bill"
        onDetected={(code) => handleScannedBarcode(code)}
      />

      {/* Loose / Weight-Based Product Adder */}
      <Modal
        open={weightModalOpen}
        onClose={() => setWeightModalOpen(false)}
        title="Add Loose / Weight-Based Scan"
        subtitle="Enter exact weighed quantity for fruits, vegetables, or loose groceries"
        size="sm"
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Product</label>
            <select
              value={weightProductId}
              onChange={(e) => setWeightProductId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.english_name} ({p.unit}) — {formatINR(p.selling_price)}/{p.unit}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Measured Value</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={weightGrams}
                onChange={(e) => setWeightGrams(e.target.value)}
                className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Unit</label>
              <select
                value={weightUnitMode}
                onChange={(e) => setWeightUnitMode(e.target.value as any)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="g">Grams (g)</option>
                <option value="kg">Kilograms (kg)</option>
                <option value="unit">Product Unit / Pcs</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setWeightModalOpen(false)}
              className="h-9 px-3 rounded-lg border border-slate-200"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleAddWeightProduct}
              className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white font-semibold"
            >
              Record Weighed Scan
            </button>
          </div>
        </div>
      </Modal>

      {/* Authorized Exception Resolution Modal */}
      <Modal
        open={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        title="Resolve Verification Discrepancy"
        subtitle={resolveTarget ? `${resolveTarget.name} (${resolveTarget.status})` : ''}
        size="md"
      >
        {resolveTarget && (
          <div className="space-y-3.5 text-xs">
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-amber-900">
              Original billed items remain preserved unchanged for audit comparison. An authorized exception note and mandatory resolution reason are recorded in Audit Logs.
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Authorized Action</label>
              <select
                value={resolveAction}
                onChange={(e) => setResolveAction(e.target.value as any)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                <option value="partial_fulfillment">Partial Fulfillment / Out-of-stock Adjustment</option>
                <option value="approved_substitution">Customer-Approved Substitution / Extra Item</option>
                <option value="price_override_approved">Manager Price Override Approved</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Item Exception Detail *</label>
              <input
                value={resolveLineNote}
                onChange={(e) => setResolveLineNote(e.target.value)}
                placeholder="e.g. Customer agreed to 1 pack substitution / 250g short due to stock"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Mandatory Bill Resolution Reason *</label>
              <textarea
                rows={2}
                value={resolveReason}
                onChange={(e) => setResolveReason(e.target.value)}
                placeholder="Minimum 5 characters explaining why discrepancy is approved..."
                className="w-full p-2.5 rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResolveTarget(null)}
                className="h-9 px-3 rounded-lg border border-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resolving}
                onClick={handleResolveException}
                className="h-9 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
              >
                {resolving ? 'Saving...' : 'Approve Exception & Log'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <InvoiceModal
        order={invoiceOrder}
        settings={settings}
        canPrint={canPrint}
        onClose={() => setInvoiceOrder(null)}
      />
    </div>
  );
}
