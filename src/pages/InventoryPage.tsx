import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { SlidersHorizontal, Plus, Truck, AlertTriangle, History, Trash2, IndianRupee, Search, Camera, Barcode, Printer } from 'lucide-react';
import type { Product, StoreSettings, SupplierRecord } from '../types';
import { apiFetch, formatDateTimeIST, formatINR, formatNumberIN } from '../lib/api';
import { lookupProductByBarcode } from '../lib/barcodeLookup';
import { EmptyState, Modal, SafeImage, StatusText, useToast } from '../components/UiPrimitives';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { BarcodeSheetModal } from '../components/BarcodeSheetModal';
import { PrintDispatchModal, type PrintDispatchRequest } from '../components/PrintDispatchModal';
import { BulkProductManager } from '../components/BulkProductManager';

export function InventoryPage({
  isAdmin,
  canManageProducts = false,
  canPrint = true,
  canViewFinancials = true,
  settings = null,
}: {
  isAdmin: boolean;
  canManageProducts?: boolean;
  canGenerateBarcodes?: boolean;
  canPrint?: boolean;
  canViewFinancials?: boolean;
  settings?: StoreSettings | null;
}) {
  const { notify } = useToast();
  const [tab, setTab] = useState<'stock' | 'alerts' | 'history' | 'suppliers' | 'bulk'>('stock');
  const [products, setProducts] = useState<Product[]>([]);
  const [adjustments, setAdjustments] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [stockSearch, setStockSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [printRequest, setPrintRequest] = useState<PrintDispatchRequest | null>(null);

  // Adjust stock modal
  const [adjProduct, setAdjProduct] = useState<Product | null>(null);
  const [adjDelta, setAdjDelta] = useState('');
  const [adjReason, setAdjReason] = useState('Physical stock recount');

  // Add supplier modal
  const [supModal, setSupModal] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', mobile: '', email: '', address: '', gstin: '', products_supplied: '', notes: '' });

  // Purchase entry modal
  const [purModal, setPurModal] = useState<SupplierRecord | null>(null);
  const [purRef, setPurRef] = useState('');
  const [purPaid, setPurPaid] = useState('0');
  const [purMethod, setPurMethod] = useState('cash');
  const [purStatus, setPurStatus] = useState<'confirmed' | 'draft'>('confirmed');
  const [purItems, setPurItems] = useState<Array<{ product_id: number; quantity: number; buying_price: number }>>([]);

  // Supplier payment modal
  const [paySup, setPaySup] = useState<SupplierRecord | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payRef, setPayRef] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [pRes, aRes, sRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/api/products'),
        apiFetch<{ adjustments: any[] }>('/api/stock-adjustments'),
        apiFetch<{ suppliers: SupplierRecord[]; purchases: any[] }>('/api/suppliers'),
      ]);
      setProducts(pRes.products || []);
      setAdjustments(aRes.adjustments || []);
      setSuppliers(sRes.suppliers || []);
      setPurchases(sRes.purchases || []);
    } catch (err: any) {
      notify(err.message || 'Could not load inventory.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filteredStockProducts = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.english_name.toLowerCase().includes(q) ||
        (p.tamil_name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        (p.rack_number || '').toLowerCase().includes(q)
    );
  }, [products, stockSearch]);

  const handleScanStock = async (code: string) => {
    setScannerOpen(false);
    const res = await lookupProductByBarcode(code, products);
    if (res.found && res.product) {
      setTab('stock');
      setStockSearch(res.product.barcode || res.product.product_code);
      notify(`Matched "${res.product.english_name}" · Stock: ${res.product.stock_quantity} ${res.product.unit}`, 'success');
    } else {
      setStockSearch(code);
      notify(res.message || `Unknown barcode "${code}".`, 'error');
    }
  };

  const handlePrintInventoryReport = () => {
    const rowsHtml = filteredStockProducts
      .map(
        (p, idx) => `<tr>
          <td>${idx + 1}</td>
          <td class="mono">${(p.barcode || p.product_code).replace(/</g, '&lt;')}</td>
          <td><strong>${p.english_name.replace(/</g, '&lt;')}</strong></td>
          <td>${p.category.replace(/</g, '&lt;')}${p.rack_number ? ` · Rack ${p.rack_number.replace(/</g, '&lt;')}` : ''}</td>
          <td class="text-right mono">${Number(p.stock_quantity).toFixed(2)} ${p.unit}</td>
          <td class="text-right mono">${p.low_stock_threshold} ${p.unit}</td>
          <td class="text-right mono">₹${(Number(p.stock_quantity) * Number(p.selling_price)).toFixed(2)}</td>
        </tr>`
      )
      .join('');

    setPrintRequest({
      jobType: 'inventory_report',
      title: `Inventory Valuation & Stock Report (${filteredStockProducts.length} SKUs)`,
      sourceRef: `Retail ₹${totalRetailVal.toFixed(2)}`,
      bodyHtml: `
        <div class="header">
          <div>
            <h2>${(settings?.store_name || 'DHANAM STORES').replace(/</g, '&lt;')} — Inventory Stock Report</h2>
            <p class="muted">Active SKUs: ${filteredStockProducts.length} · Alerts: ${alertProducts.length}</p>
          </div>
          <div class="mono">Retail Value: ₹${totalRetailVal.toFixed(2)}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Code / Barcode</th>
              <th>Product</th>
              <th>Category / Rack</th>
              <th class="text-right">In Stock</th>
              <th class="text-right">Min Alert</th>
              <th class="text-right">Retail Value</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `,
    });
  };

  const totalCostVal = products.reduce((s, p) => s + Number(p.stock_quantity) * Number(p.buying_price || 0), 0);
  const totalRetailVal = products.reduce((s, p) => s + Number(p.stock_quantity) * Number(p.selling_price || 0), 0);
  const alertProducts = products.filter((p) => {
    const lowOrOut = p.stock_quantity <= p.low_stock_threshold;
    const expiring = p.expiry_date ? (new Date(p.expiry_date).getTime() - Date.now()) / 86400000 <= 30 : false;
    return lowOrOut || expiring;
  });

  const handleAdjust = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjProduct) return;
    try {
      await apiFetch(`/api/products/${adjProduct.id}/adjust-stock`, {
        method: 'POST',
        json: { delta: Number(adjDelta), reason: adjReason },
      });
      notify(`Adjusted stock for ${adjProduct.english_name}.`, 'success');
      setAdjProduct(null);
      setAdjDelta('');
      load();
    } catch (err: any) {
      notify(err.message || 'Adjustment failed.', 'error');
    }
  };

  const handleAddSupplier = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/suppliers', { method: 'POST', json: supForm });
      notify(`Added supplier "${supForm.name}".`, 'success');
      setSupModal(false);
      setSupForm({ name: '', mobile: '', email: '', address: '', gstin: '', products_supplied: '', notes: '' });
      load();
    } catch (err: any) {
      notify(err.message || 'Could not add supplier.', 'error');
    }
  };

  const purTotal = purItems.reduce((s, it) => s + it.quantity * it.buying_price, 0);

  const handleRecordPurchase = async (e: FormEvent) => {
    e.preventDefault();
    if (!purModal) return;
    try {
      await apiFetch(`/api/suppliers/${purModal.id}/purchases`, {
        method: 'POST',
        json: {
          invoice_ref: purRef,
          items: purItems,
          paid_amount: Number(purPaid || 0),
          payment_method: purMethod,
          status: purStatus,
        },
      });
      notify(
        purStatus === 'confirmed'
          ? 'Purchase confirmed & inventory increased atomically.'
          : 'Saved as draft (inventory NOT changed until confirmed).',
        'success'
      );
      setPurModal(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Failed to save purchase.', 'error');
    }
  };

  const handleSupplierPay = async (e: FormEvent) => {
    e.preventDefault();
    if (!paySup) return;
    try {
      await apiFetch(`/api/suppliers/${paySup.id}/payments`, {
        method: 'POST',
        json: { amount: Number(payAmt), payment_method: payMethod, reference_no: payRef },
      });
      notify('Supplier payment recorded.', 'success');
      setPaySup(null);
      setPayAmt('');
      setPayRef('');
      load();
    } catch (err: any) {
      notify(err.message || 'Could not record payment.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252525] tracking-tight">Inventory &amp; Suppliers</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            Stock adjustments, expiry alerts, supplier directory &amp; confirmed purchase entries
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F4F4F5] border border-[#E4E4E7] rounded-lg self-start sm:self-auto overflow-x-auto max-w-full">
          {(
            [
              ['stock', 'Stock Levels'],
              ['alerts', `Alerts (${alertProducts.length})`],
              ['history', 'Stock Log'],
              ['suppliers', `Suppliers (${suppliers.length})`],
              ['bulk', 'Bulk Manager & AI Photos'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                tab === key ? 'bg-white text-[#B91C1C] font-semibold shadow-sm' : 'text-[#71717A] hover:text-[#252525]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Valuation Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <p className="text-xs text-[#71717A]">Active SKUs</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#252525] mt-1">{products.length}</p>
        </div>
        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <p className="text-xs text-[#71717A]">Inventory Cost Value</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#252525] mt-1">
            {canViewFinancials ? formatINR(totalCostVal) : 'Restricted'}
          </p>
        </div>
        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <p className="text-xs text-[#71717A]">Inventory Retail Value</p>
          <p className="text-xl font-bold font-mono tabular-nums text-[#B91C1C] mt-1">{formatINR(totalRetailVal)}</p>
        </div>
        <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
          <p className="text-xs text-[#71717A]">Supplier Balance Due</p>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {canViewFinancials
              ? formatINR(suppliers.reduce((s, x) => s + Number(x.outstanding_balance || 0), 0))
              : 'Restricted'}
          </p>
        </div>
      </div>

      {tab === 'stock' && (
        <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                  placeholder="Filter stock by product name, Tamil name, barcode or rack..."
                  className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-[#E4E4E7] bg-[#F7F7F8] focus:bg-white focus:border-[#B91C1C] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-medium text-[#252525] whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-[#B91C1C]" />
                Scan Barcode
              </button>
            </div>
            {canPrint && (
              <div className="flex items-center gap-2">
                {settings && (
                  <button
                    type="button"
                    onClick={() => setSheetOpen(true)}
                    disabled={products.length === 0}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] disabled:opacity-50 text-xs font-medium text-[#252525] whitespace-nowrap"
                  >
                    <Barcode className="w-3.5 h-3.5 text-[#B91C1C]" />
                    Print Barcode Labels
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePrintInventoryReport}
                  disabled={filteredStockProducts.length === 0}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Inventory Report
                </button>
              </div>
            )}
          </div>
          {!loading && filteredStockProducts.length === 0 ? (
            <EmptyState title="No matching stock records" description="Add products in the Products tab, clear search, or record a supplier purchase entry to populate stock." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A]">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Product</th>
                    <th className="px-4 py-2.5 text-left font-medium">Category · Rack</th>
                    <th className="px-4 py-2.5 text-right font-medium">Stock</th>
                    <th className="px-4 py-2.5 text-right font-medium">Threshold</th>
                    <th className="px-4 py-2.5 text-left font-medium">Expiry</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    {isAdmin && <th className="px-4 py-2.5 text-right font-medium">Adjust</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F4F5]">
                  {filteredStockProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5 min-w-[180px]">
                          <SafeImage
                            src={p.image_url}
                            alt={p.english_name}
                            className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 truncate">{p.english_name}</p>
                            {(p.tamil_name || p.brand || p.product_size) && (
                              <p className="text-[11px] text-slate-500 truncate">
                                {[p.brand, p.product_size, p.tamil_name].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {p.category}{p.rack_number ? ` · Rack ${p.rack_number}` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumberIN(p.stock_quantity, 2)} {p.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-500">
                        {p.low_stock_threshold} {p.unit}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">{p.expiry_date || '—'}</td>
                      <td className="px-4 py-2.5">
                        <StatusText
                          status={
                            p.stock_quantity <= 0
                              ? 'Out of Stock'
                              : p.stock_quantity <= p.low_stock_threshold
                              ? 'Low Stock'
                              : 'Active'
                          }
                        />
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjProduct(p);
                              setAdjDelta('');
                              setAdjReason('Physical stock recount');
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            Adjust
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'alerts' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {alertProducts.length === 0 ? (
            <EmptyState
              icon={<AlertTriangle className="w-5 h-5" />}
              title="No low stock or expiry alerts"
              description="Products below minimum stock threshold or expiring within 30 days are flagged here automatically."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {alertProducts.map((p) => {
                const daysToExp = p.expiry_date
                  ? Math.ceil((new Date(p.expiry_date).getTime() - Date.now()) / 86400000)
                  : null;
                return (
                  <div key={p.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">{p.english_name}</p>
                      <p className="text-slate-500">
                        {p.category} · Rack {p.rack_number || '—'} · Supplier: {p.supplier_name || 'Unassigned'}
                      </p>
                    </div>
                    <div className="flex items-center gap-6">
                      <div className="text-right">
                        <p className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatNumberIN(p.stock_quantity, 2)} / {p.low_stock_threshold} {p.unit}
                        </p>
                        {p.stock_quantity <= 0 && <span className="text-red-700 font-medium">Out of Stock</span>}
                        {p.stock_quantity > 0 && p.stock_quantity <= p.low_stock_threshold && (
                          <span className="text-amber-700 font-medium">Low Stock</span>
                        )}
                      </div>
                      {daysToExp !== null && daysToExp <= 30 && (
                        <div className="text-right text-red-700 font-medium">
                          {daysToExp < 0 ? `Expired (${p.expiry_date})` : `Expires in ${daysToExp}d`}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {adjustments.length === 0 ? (
            <EmptyState icon={<History className="w-5 h-5" />} title="No stock movements yet" description="Every sale, cancellation, purchase, and manual stock adjustment is logged with timestamp." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Date / Time</th>
                    <th className="px-4 py-2.5 text-left font-medium">Product</th>
                    <th className="px-4 py-2.5 text-right font-medium">Change</th>
                    <th className="px-4 py-2.5 text-right font-medium">Before → After</th>
                    <th className="px-4 py-2.5 text-left font-medium">Reason / Ref</th>
                    <th className="px-4 py-2.5 text-left font-medium">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {adjustments.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTimeIST(a.created_at)}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{a.product_name}</td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${a.delta >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {a.delta >= 0 ? `+${formatNumberIN(a.delta, 3)}` : formatNumberIN(a.delta, 3)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                        {formatNumberIN(a.previous_qty, 2)} → {formatNumberIN(a.new_qty, 2)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {a.reason}{a.reference_id ? ` · ${a.reference_id}` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">{a.performed_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSupModal(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Supplier
              </button>
            </div>
          )}
          <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
            {suppliers.length === 0 ? (
              <EmptyState
                icon={<Truck className="w-5 h-5" />}
                title="No suppliers registered yet"
                description="Register wholesale suppliers to record confirmed incoming stock purchases and track outstanding payables."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A]">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-medium">Supplier</th>
                      <th className="px-4 py-2.5 text-left font-medium">Contact</th>
                      <th className="px-4 py-2.5 text-left font-medium">Products Supplied</th>
                      {canViewFinancials && <th className="px-4 py-2.5 text-right font-medium">Outstanding Due</th>}
                      {isAdmin && <th className="px-4 py-2.5 text-right font-medium">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4F4F5]">
                    {suppliers.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-[#252525]">{s.name}</p>
                          {s.gstin && <p className="text-[11px] font-mono text-[#71717A]">GSTIN: {s.gstin}</p>}
                        </td>
                        <td className="px-4 py-2.5 text-[#71717A]">
                          <p className="font-mono">{s.mobile || '—'}</p>
                          <p className="text-[11px] text-[#71717A]/80 truncate max-w-[200px]">{s.address}</p>
                        </td>
                        <td className="px-4 py-2.5 text-[#71717A] max-w-[220px] truncate">{s.products_supplied || '—'}</td>
                        {canViewFinancials && (
                          <td className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${s.outstanding_balance > 0 ? 'text-amber-700' : 'text-[#16803C]'}`}>
                            {formatINR(s.outstanding_balance)}
                          </td>
                        )}
                        {isAdmin && (
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  if (products.length === 0) {
                                    notify('Create at least one product before recording a purchase.', 'info');
                                    return;
                                  }
                                  setPurModal(s);
                                  setPurRef('');
                                  setPurPaid('0');
                                  setPurStatus('confirmed');
                                  setPurItems([{ product_id: products[0].id, quantity: 10, buying_price: products[0].buying_price }]);
                                }}
                                className="h-7 px-2.5 rounded-md bg-[#B91C1C] hover:bg-[#991B1B] text-white font-medium"
                              >
                                Record Purchase
                              </button>
                              {s.outstanding_balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPaySup(s);
                                    setPayAmt(String(s.outstanding_balance));
                                  }}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[#E4E4E7] hover:bg-[#F7F7F8] text-[#252525] font-medium"
                                >
                                  <IndianRupee className="w-3 h-3" />
                                  Pay
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {purchases.length > 0 && canViewFinancials && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">Purchase History</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">Date</th>
                      <th className="px-4 py-2 text-left font-medium">Supplier</th>
                      <th className="px-4 py-2 text-left font-medium">Invoice Ref</th>
                      <th className="px-4 py-2 text-left font-medium">Status</th>
                      <th className="px-4 py-2 text-right font-medium">Total</th>
                      <th className="px-4 py-2 text-right font-medium">Paid</th>
                      <th className="px-4 py-2 text-right font-medium">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {purchases.map((pu) => (
                      <tr key={pu.id}>
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTimeIST(pu.created_at)}</td>
                        <td className="px-4 py-2.5 font-medium text-slate-900">{pu.supplier_name}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{pu.invoice_ref}</td>
                        <td className="px-4 py-2.5"><StatusText status={pu.status === 'confirmed' ? 'Confirmed' : 'Pending'} /></td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatINR(pu.total_amount)}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700">{formatINR(pu.paid_amount)}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-amber-700">{formatINR(pu.balance_due)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'bulk' && (
        <BulkProductManager
          products={products}
          settings={settings}
          isAdmin={isAdmin || canManageProducts}
          onReloadProducts={load}
        />
      )}

      {/* Adjust Stock Modal */}
      <Modal
        open={Boolean(adjProduct)}
        onClose={() => setAdjProduct(null)}
        title={adjProduct ? `Adjust Stock · ${adjProduct.english_name}` : 'Adjust Stock'}
        size="sm"
      >
        {adjProduct && (
          <form onSubmit={handleAdjust} className="space-y-4">
            <p className="text-xs text-slate-600">
              Current Stock: <strong className="font-mono">{adjProduct.stock_quantity} {adjProduct.unit}</strong>
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Quantity Change (use negative to deduct, e.g. -2 or +10)
              </label>
              <input
                type="number"
                step="0.01"
                required
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                placeholder="+10 or -2"
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason *</label>
              <input
                type="text"
                required
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjProduct(null)} className="h-9 px-3.5 rounded-lg border border-[#E4E4E7] text-xs font-medium text-[#252525]">Cancel</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium">Update Stock</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Add Supplier Modal */}
      <Modal open={supModal} onClose={() => setSupModal(false)} title="Register Supplier" size="md">
        <form onSubmit={handleAddSupplier} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Name *</label>
            <input required value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mobile</label>
              <input value={supForm.mobile} onChange={(e) => setSupForm({ ...supForm, mobile: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
              <input value={supForm.gstin} onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Products Supplied</label>
            <input value={supForm.products_supplied} onChange={(e) => setSupForm({ ...supForm, products_supplied: e.target.value })} placeholder="e.g., Rice bags, cooking oil, dals" className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <textarea rows={2} value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 resize-none" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSupModal(false)} className="h-9 px-3.5 rounded-lg border border-[#E4E4E7] text-xs font-medium text-[#252525]">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium">Save Supplier</button>
          </div>
        </form>
      </Modal>

      {/* Record Supplier Purchase Modal */}
      <Modal
        open={Boolean(purModal)}
        onClose={() => setPurModal(null)}
        title={purModal ? `Stock Purchase · ${purModal.name}` : 'Purchase'}
        subtitle="Inventory is incremented only for Confirmed purchase entries"
        size="lg"
      >
        <form onSubmit={handleRecordPurchase} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Invoice Ref</label>
              <input value={purRef} onChange={(e) => setPurRef(e.target.value)} placeholder="e.g., INV-4412" className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Entry Status</label>
              <select value={purStatus} onChange={(e) => setPurStatus(e.target.value as any)} className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="confirmed">Confirmed (Update Stock)</option>
                <option value="draft">Draft (Hold Stock)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method</label>
              <select value={purMethod} onChange={(e) => setPurMethod(e.target.value)} className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="cash">Cash</option>
                <option value="upi">UPI / Bank Transfer</option>
                <option value="credit">On Credit</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">Purchased Items</span>
              <button
                type="button"
                onClick={() =>
                  products[0] &&
                  setPurItems((prev) => [...prev, { product_id: products[0].id, quantity: 1, buying_price: products[0].buying_price }])
                }
                className="text-xs font-medium text-[#B91C1C] hover:underline"
              >
                + Add Item
              </button>
            </div>
            {purItems.map((it, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <select
                  value={it.product_id}
                  onChange={(e) => {
                    const pid = Number(e.target.value);
                    const p = products.find((x) => x.id === pid);
                    setPurItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, product_id: pid, buying_price: p?.buying_price ?? row.buying_price } : row
                      )
                    );
                  }}
                  className="flex-1 h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.english_name} ({p.unit})</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={it.quantity}
                  onChange={(e) => setPurItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r)))}
                  placeholder="Qty"
                  className="w-20 h-9 px-2 text-xs font-mono rounded-lg border border-slate-300"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={it.buying_price}
                  onChange={(e) => setPurItems((prev) => prev.map((r, i) => (i === idx ? { ...r, buying_price: Number(e.target.value) } : r)))}
                  placeholder="Rate ₹"
                  className="w-24 h-9 px-2 text-xs font-mono rounded-lg border border-slate-300"
                />
                <button type="button" onClick={() => setPurItems((p) => p.filter((_, i) => i !== idx))} className="p-2 text-slate-400 hover:text-red-700">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
            <div className="text-xs">
              Total: <strong className="font-mono text-sm">{formatINR(purTotal)}</strong>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-600">Paid Now (₹):</label>
              <input type="number" step="0.01" min="0" value={purPaid} onChange={(e) => setPurPaid(e.target.value)} className="w-28 h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPurModal(null)} className="h-9 px-3.5 rounded-lg border border-[#E4E4E7] text-xs font-medium text-[#252525]">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium">Save Purchase</button>
          </div>
        </form>
      </Modal>

      {/* Supplier Payment Modal */}
      <Modal open={Boolean(paySup)} onClose={() => setPaySup(null)} title={paySup ? `Pay Supplier · ${paySup.name}` : 'Pay'} size="sm">
        {paySup && (
          <form onSubmit={handleSupplierPay} className="space-y-3.5">
            <p className="text-xs text-[#71717A]">Outstanding: <strong className="font-mono text-amber-700">{formatINR(paySup.outstanding_balance)}</strong></p>
            <div>
              <label className="block text-xs font-medium text-[#252525] mb-1">Amount Paid (₹) *</label>
              <input type="number" step="0.01" min="1" required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-[#E4E4E7]" />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#252525] mb-1">Method</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="w-full h-9 px-3 text-xs rounded-lg border border-[#E4E4E7] bg-white">
                <option value="cash">Cash</option>
                <option value="upi">UPI / Paytm</option>
                <option value="bank">Bank Transfer</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#252525] mb-1">Reference No.</label>
              <input value={payRef} onChange={(e) => setPayRef(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-[#E4E4E7]" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPaySup(null)} className="h-9 px-3.5 rounded-lg border border-[#E4E4E7] text-xs font-medium text-[#252525]">Cancel</button>
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium">Record Payment</button>
            </div>
          </form>
        )}
      </Modal>

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleScanStock}
        title="Scan Barcode to Check Stock"
        subtitle="Scan any barcode to verify physical inventory level or adjust stock."
      />

      {sheetOpen && settings && (
        <BarcodeSheetModal
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          products={products}
          settings={settings}
          onNotify={(msg, tone) => notify(msg, tone || 'info')}
        />
      )}

      <PrintDispatchModal
        open={Boolean(printRequest)}
        onClose={() => setPrintRequest(null)}
        request={printRequest}
        settings={settings}
      />
    </div>
  );
}
