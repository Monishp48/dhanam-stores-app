import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Barcode,
  Camera,
  CheckCircle2,
  ImagePlus,
  Package,
  Plus,
  Save,
  Trash2,
  Wand2,
  X,
  AlertCircle,
} from 'lucide-react';
import type { BarcodeFormat, Product, ProductVariant, StoreSettings } from '../types';
import { apiFetch, formatINR, isMissingEndpointError } from '../lib/api';
import { detectBarcodeFormat, generateBarcodeValue } from '../lib/barcode';
import { Modal, SafeImage, useToast } from './UiPrimitives';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface VariantManagerModalProps {
  open: boolean;
  product: Product | null;
  settings: StoreSettings | null;
  canManageProducts: boolean;
  canGenerateBarcodes: boolean;
  canViewFinancials: boolean;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  initialAssignVariantId?: number | null;
}

interface VariantDraft {
  label: string;
  unit: string;
  mrp: string;
  selling_price: string;
  purchase_price: string;
  wholesale_price: string;
  stock_quantity: string;
  low_stock_threshold: string;
}

function toDraft(v: ProductVariant): VariantDraft {
  return {
    label: v.label || '',
    unit: v.unit || 'pcs',
    mrp: v.mrp !== null && v.mrp !== undefined ? String(v.mrp) : '',
    selling_price: v.selling_price !== null && v.selling_price !== undefined ? String(v.selling_price) : '',
    purchase_price: v.purchase_price !== null && v.purchase_price !== undefined ? String(v.purchase_price) : '',
    wholesale_price: v.wholesale_price !== null && v.wholesale_price !== undefined ? String(v.wholesale_price) : '',
    stock_quantity: String(v.stock_quantity ?? 0),
    low_stock_threshold: String(v.low_stock_threshold ?? 5),
  };
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function VariantManagerModal({
  open,
  product,
  settings,
  canManageProducts,
  canGenerateBarcodes,
  canViewFinancials,
  onClose,
  onSaved,
  initialAssignVariantId = null,
}: VariantManagerModalProps) {
  const { notify } = useToast();
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [drafts, setDrafts] = useState<Record<number, VariantDraft>>({});
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [deactivatingId, setDeactivatingId] = useState<number | null>(null);

  // Assign Barcode state (Brontix X2 keyboard-wedge ready)
  const [assignVariantId, setAssignVariantId] = useState<number | null>(null);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeError, setBarcodeError] = useState('');
  const [barcodeSuccess, setBarcodeSuccess] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  // Photo upload state
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [localImageUrl, setLocalImageUrl] = useState('');

  // Add new variant form
  const [showAddForm, setShowAddForm] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newVariant, setNewVariant] = useState({
    label: '',
    unit: 'pcs',
    mrp: '',
    selling_price: '',
    purchase_price: '',
    wholesale_price: '',
    stock_quantity: '0',
    barcode: '',
  });

  const loadVariants = async (productId: number) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ variants: ProductVariant[] }>(`/api/products/${productId}/variants`);
      const list = (res.variants || []).filter((v) => v.is_active !== 0);
      setVariants(list);
      const nextDrafts: Record<number, VariantDraft> = {};
      for (const v of list) nextDrafts[v.id] = toDraft(v);
      setDrafts(nextDrafts);
      if (initialAssignVariantId && list.some((v) => v.id === initialAssignVariantId)) {
        setAssignVariantId(initialAssignVariantId);
      } else if (assignVariantId && !list.some((v) => v.id === assignVariantId)) {
        setAssignVariantId(null);
      }
    } catch (err: any) {
      if (isMissingEndpointError(err)) {
        const list = ((product?.variants || []) as ProductVariant[]).filter((v) => v.is_active !== 0);
        setVariants(list);
        const nextDrafts: Record<number, VariantDraft> = {};
        for (const v of list) nextDrafts[v.id] = toDraft(v);
        setDrafts(nextDrafts);
        return;
      }
      notify(err.message || 'Could not load variants.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && product) {
      setLocalImageUrl(product.image_url || '');
      setBarcodeInput('');
      setBarcodeError('');
      setBarcodeSuccess('');
      setShowAddForm(false);
      setNewVariant({
        label: '',
        unit: product.unit || 'pcs',
        mrp: '',
        selling_price: '',
        purchase_price: '',
        wholesale_price: '',
        stock_quantity: '0',
        barcode: '',
      });
      setAssignVariantId(initialAssignVariantId);
      loadVariants(product.id);
    }
  }, [open, product?.id, initialAssignVariantId]);

  useEffect(() => {
    if (assignVariantId !== null) {
      const t = setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(t);
    }
  }, [assignVariantId]);

  if (!product) return null;

  const updateDraftField = (variantId: number, field: keyof VariantDraft, value: string) => {
    setDrafts((prev) => ({
      ...prev,
      [variantId]: {
        ...(prev[variantId] || toDraft(variants.find((x) => x.id === variantId)!)),
        [field]: value,
      },
    }));
  };

  const handleSaveVariant = async (variant: ProductVariant) => {
    const d = drafts[variant.id];
    if (!d) return;
    setSavingId(variant.id);
    try {
      await apiFetch(`/api/variants/${variant.id}`, {
        method: 'PUT',
        json: {
          label: d.label.trim() || variant.label,
          unit: d.unit.trim() || variant.unit,
          mrp: parseOptionalNumber(d.mrp),
          selling_price: parseOptionalNumber(d.selling_price),
          purchase_price: parseOptionalNumber(d.purchase_price),
          wholesale_price: parseOptionalNumber(d.wholesale_price),
          stock_quantity: Math.max(0, Number(d.stock_quantity || 0)),
          low_stock_threshold: Math.max(0, Number(d.low_stock_threshold || 5)),
        },
      });
      notify(`Saved "${product.english_name} (${d.label || variant.label})".`, 'success');
      await loadVariants(product.id);
      await onSaved();
    } catch (err: any) {
      notify(
        isMissingEndpointError(err)
          ? 'Variant editing is not yet available on the live server. Edit the main product directly.'
          : err.message || 'Could not save variant.',
        'error'
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleAssignBarcode = async (rawCode?: string) => {
    const targetId = assignVariantId;
    const code = (rawCode ?? barcodeInput).trim();
    if (!targetId) return;
    if (!code || code.length < 3) {
      setBarcodeError('Scan or enter a valid barcode (at least 3 characters).');
      return;
    }
    setBarcodeError('');
    setBarcodeSuccess('');
    setAssigning(true);
    try {
      const fmt: BarcodeFormat = detectBarcodeFormat(code, settings?.barcode_format || 'CODE128');
      const res = await apiFetch<{ message: string; variant: ProductVariant }>(
        `/api/variants/${targetId}/assign-barcode`,
        {
          method: 'POST',
          json: { barcode: code, barcode_format: fmt },
        }
      );
      setBarcodeSuccess(res.message || `Assigned ${code}.`);
      setBarcodeInput('');
      notify(res.message || `Barcode ${code} assigned!`, 'success');
      await loadVariants(product.id);
      await onSaved();
      // Keep capture smooth: auto-advance to next unassigned variant
      const nextUnassigned = variants.find((v) => v.id !== targetId && !v.barcode);
      if (nextUnassigned) {
        setAssignVariantId(nextUnassigned.id);
      } else {
        setAssignVariantId(null);
      }
    } catch (err: any) {
      const msg = isMissingEndpointError(err)
        ? 'Variant barcode assignment is not yet available on the live server. Edit the main product barcode directly.'
        : err.message || 'Could not assign barcode.';
      setBarcodeError(msg);
      notify(msg, 'error');
      barcodeInputRef.current?.select();
    } finally {
      setAssigning(false);
    }
  };

  const handleGenerateOwnBarcode = (variantId: number) => {
    const fmt: BarcodeFormat = settings?.barcode_format || 'CODE128';
    const generated = generateBarcodeValue(fmt, settings?.barcode_prefix || 'DHN');
    setAssignVariantId(variantId);
    setBarcodeInput(generated);
    setBarcodeError('');
    setBarcodeSuccess('');
    setTimeout(() => barcodeInputRef.current?.focus(), 40);
  };

  const handleAddVariant = async (e: FormEvent) => {
    e.preventDefault();
    if (!newVariant.label.trim()) {
      notify('Enter pack size label (e.g., 250g, 1L, ₹10 Pack).', 'error');
      return;
    }
    setAdding(true);
    try {
      await apiFetch(`/api/products/${product.id}/variants`, {
        method: 'POST',
        json: {
          label: newVariant.label.trim(),
          unit: newVariant.unit.trim() || product.unit || 'pcs',
          mrp: parseOptionalNumber(newVariant.mrp),
          selling_price: parseOptionalNumber(newVariant.selling_price),
          purchase_price: parseOptionalNumber(newVariant.purchase_price),
          wholesale_price: parseOptionalNumber(newVariant.wholesale_price),
          stock_quantity: Math.max(0, Number(newVariant.stock_quantity || 0)),
          barcode: newVariant.barcode.trim() || null,
          barcode_format: newVariant.barcode.trim()
            ? detectBarcodeFormat(newVariant.barcode.trim(), settings?.barcode_format || 'CODE128')
            : settings?.barcode_format || 'CODE128',
        },
      });
      notify(`Added size variant "${newVariant.label.trim()}".`, 'success');
      setShowAddForm(false);
      setNewVariant({
        label: '',
        unit: product.unit || 'pcs',
        mrp: '',
        selling_price: '',
        purchase_price: '',
        wholesale_price: '',
        stock_quantity: '0',
        barcode: '',
      });
      await loadVariants(product.id);
      await onSaved();
    } catch (err: any) {
      notify(
        isMissingEndpointError(err)
          ? 'Adding pack variants is not yet available on the live server.'
          : err.message || 'Could not add variant.',
        'error'
      );
    } finally {
      setAdding(false);
    }
  };

  const handleDeactivateVariant = async (variant: ProductVariant) => {
    if (variants.length <= 1) {
      notify('A product must keep at least one active pack size.', 'info');
      return;
    }
    setDeactivatingId(variant.id);
    try {
      await apiFetch(`/api/variants/${variant.id}`, { method: 'DELETE' });
      notify(`Removed pack size "${variant.label}".`, 'info');
      await loadVariants(product.id);
      await onSaved();
    } catch (err: any) {
      notify(
        isMissingEndpointError(err)
          ? 'Variant removal is not yet available on the live server.'
          : err.message || 'Could not deactivate variant.',
        'error'
      );
    } finally {
      setDeactivatingId(null);
    }
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const up = await apiFetch<{ url: string }>('/api/uploads/product-image', {
        method: 'POST',
        body: fd,
      });
      await apiFetch(`/api/products/${product.id}`, {
        method: 'PUT',
        json: { image_url: up.url, image_verified: 1, image_status: 'verified' },
      });
      setLocalImageUrl(up.url);
      notify(`Updated photo for "${product.english_name}".`, 'success');
      await onSaved();
    } catch (err: any) {
      notify(err.message || 'Photo upload failed.', 'error');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const assignedCount = variants.filter((v) => v.barcode && v.barcode.trim()).length;
  const pricedCount = variants.filter((v) => v.selling_price !== null && v.selling_price !== undefined && Number(v.selling_price) > 0).length;
  const activeAssignVariant = variants.find((v) => v.id === assignVariantId) || null;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={product.english_name}
        subtitle={`${product.category}${product.brand ? ` · ${product.brand}` : ''} · ${product.product_code}`}
        size="xl"
      >
        <div className="space-y-4">
          {/* Parent Summary + Photo Upload Card */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 rounded-2xl border border-[#E4E4E7] bg-[#F7F7F8]">
            <div className="flex items-center gap-3.5 flex-1 min-w-0">
              {localImageUrl ? (
                <SafeImage
                  src={localImageUrl}
                  alt={product.english_name}
                  fallbackLabel={product.english_name}
                  className="w-16 h-16 rounded-2xl object-contain bg-white border border-[#E4E4E7] p-1 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-white border border-dashed border-[#D4D4D8] flex flex-col items-center justify-center text-[#71717A] shrink-0">
                  <Package className="w-5 h-5 mb-0.5 opacity-60" />
                  <span className="text-[9px] font-semibold">No Photo</span>
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-[#252525] truncate">{product.english_name}</p>
                  {product.tamil_name && (
                    <span className="text-xs text-[#71717A] truncate">{product.tamil_name}</span>
                  )}
                </div>
                <p className="text-xs text-[#71717A] mt-1 tabular-nums">
                  <span className="font-semibold text-[#252525]">{variants.length}</span> pack sizes ·{' '}
                  <span className={assignedCount === variants.length && variants.length > 0 ? 'text-[#16803C] font-semibold' : 'text-[#D97706] font-semibold'}>
                    {assignedCount}/{variants.length} barcodes assigned
                  </span>{' '}
                  ·{' '}
                  <span className={pricedCount === variants.length && variants.length > 0 ? 'text-[#16803C] font-semibold' : 'text-[#D97706] font-semibold'}>
                    {pricedCount}/{variants.length} priced
                  </span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canManageProducts && (
                <label className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#FEF2F2] hover:border-[#B91C1C]/30 text-xs font-semibold text-[#252525] cursor-pointer transition-colors whitespace-nowrap">
                  <ImagePlus className="w-3.5 h-3.5 text-[#B91C1C]" />
                  {uploadingPhoto ? 'Uploading...' : localImageUrl ? 'Replace Photo' : 'Upload Photo'}
                  <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} disabled={uploadingPhoto} />
                </label>
              )}
              {canManageProducts && (
                <button
                  type="button"
                  onClick={() => setShowAddForm((s) => !s)}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Size Variant
                </button>
              )}
            </div>
          </div>

          {/* Dedicated Brontix X2 Assign Barcode Capture Bar */}
          {activeAssignVariant && (
            <div className="p-4 rounded-2xl border-2 border-[#B91C1C] bg-[#FEF2F2] space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-[#991B1B] flex items-center gap-1.5">
                    <Barcode className="w-4 h-4" />
                    Assign Barcode — {product.english_name} ({activeAssignVariant.label})
                  </p>
                  <p className="text-[11px] text-[#71717A] mt-0.5">
                    Scan the physical packet with your <strong className="text-[#252525]">Brontix X2</strong> scanner (auto-submits on Enter), use camera, or type manually.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAssignVariantId(null);
                    setBarcodeError('');
                  }}
                  className="p-1 rounded-full text-[#71717A] hover:text-[#252525] hover:bg-white"
                  aria-label="Close barcode capture"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAssignBarcode();
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  ref={barcodeInputRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => {
                    setBarcodeInput(e.target.value);
                    setBarcodeError('');
                  }}
                  placeholder="Point Brontix X2 scanner here and pull trigger..."
                  className="flex-1 h-10 px-4 text-sm font-mono rounded-full border border-[#FCA5A5] bg-white text-[#252525] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/30 focus:border-[#B91C1C]"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-semibold text-[#252525] whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5 text-[#B91C1C]" />
                  Camera
                </button>
                {canGenerateBarcodes && (
                  <button
                    type="button"
                    onClick={() => handleGenerateOwnBarcode(activeAssignVariant.id)}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-semibold text-[#252525] whitespace-nowrap"
                    title="Generate a store barcode for loose/unbranded items"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[#D97706]" />
                    Own Code
                  </button>
                )}
                <button
                  type="submit"
                  disabled={assigning}
                  className="inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {assigning ? 'Saving...' : 'Save Barcode'}
                </button>
              </form>
              {barcodeError && (
                <p className="text-xs font-semibold text-[#B91C1C] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {barcodeError}
                </p>
              )}
            </div>
          )}

          {barcodeSuccess && !activeAssignVariant && (
            <div className="p-3 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#16803C] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {barcodeSuccess}
            </div>
          )}

          {/* Add New Variant Form */}
          {showAddForm && canManageProducts && (
            <form onSubmit={handleAddVariant} className="p-4 rounded-2xl border border-[#E4E4E7] bg-white space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#252525]">Add New Pack Size Variant</p>
                <button type="button" onClick={() => setShowAddForm(false)} className="text-xs text-[#71717A] hover:text-[#252525]">
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <input
                  type="text"
                  required
                  value={newVariant.label}
                  onChange={(e) => setNewVariant((f) => ({ ...f, label: e.target.value }))}
                  placeholder="Size (e.g. 250g)"
                  className="h-9 px-3 text-xs rounded-xl border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                />
                <input
                  type="text"
                  value={newVariant.unit}
                  onChange={(e) => setNewVariant((f) => ({ ...f, unit: e.target.value }))}
                  placeholder="Unit (pkt/kg/ml)"
                  className="h-9 px-3 text-xs rounded-xl border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newVariant.mrp}
                  onChange={(e) => setNewVariant((f) => ({ ...f, mrp: e.target.value }))}
                  placeholder="MRP (₹ optional)"
                  className="h-9 px-3 text-xs font-mono rounded-xl border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newVariant.selling_price}
                  onChange={(e) => setNewVariant((f) => ({ ...f, selling_price: e.target.value }))}
                  placeholder="Retail Price (₹)"
                  className="h-9 px-3 text-xs font-mono rounded-xl border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                />
                {canViewFinancials && (
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newVariant.purchase_price}
                    onChange={(e) => setNewVariant((f) => ({ ...f, purchase_price: e.target.value }))}
                    placeholder="Buying Price (₹)"
                    className="h-9 px-3 text-xs font-mono rounded-xl border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                  />
                )}
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newVariant.wholesale_price}
                  onChange={(e) => setNewVariant((f) => ({ ...f, wholesale_price: e.target.value }))}
                  placeholder="Wholesale (₹)"
                  className="h-9 px-3 text-xs font-mono rounded-xl border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newVariant.stock_quantity}
                  onChange={(e) => setNewVariant((f) => ({ ...f, stock_quantity: e.target.value }))}
                  placeholder="Stock Qty"
                  className="h-9 px-3 text-xs font-mono rounded-xl border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                />
                <input
                  type="text"
                  value={newVariant.barcode}
                  onChange={(e) => setNewVariant((f) => ({ ...f, barcode: e.target.value }))}
                  placeholder="Barcode (optional)"
                  className="h-9 px-3 text-xs font-mono rounded-xl border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={adding}
                  className="h-8 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
                >
                  {adding ? 'Adding...' : 'Add Variant'}
                </button>
              </div>
            </form>
          )}

          {/* Variants Table */}
          {loading ? (
            <div className="py-10 text-center text-xs text-[#71717A]">Loading pack size variants...</div>
          ) : variants.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#71717A]">No variants configured yet. Add a pack size above.</div>
          ) : (
            <div className="overflow-x-auto border border-[#E4E4E7] rounded-2xl bg-white">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A]">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-semibold">Pack Size</th>
                    <th className="px-3 py-2.5 text-left font-semibold">Barcode</th>
                    <th className="px-3 py-2.5 text-right font-semibold">MRP (₹)</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Retail (₹)</th>
                    {canViewFinancials && <th className="px-3 py-2.5 text-right font-semibold">Buying (₹)</th>}
                    <th className="px-3 py-2.5 text-right font-semibold">Wholesale</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Stock</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F4F5]">
                  {variants.map((v) => {
                    const d = drafts[v.id] || toDraft(v);
                    const isUnpriced = v.selling_price === null || v.selling_price === undefined || Number(v.selling_price) <= 0;
                    const isCapturing = assignVariantId === v.id;
                    return (
                      <tr key={v.id} className={isCapturing ? 'bg-[#FEF2F2]/60' : 'hover:bg-[#F7F7F8]/60'}>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5 min-w-[130px]">
                            {canManageProducts ? (
                              <>
                                <input
                                  type="text"
                                  value={d.label}
                                  onChange={(e) => updateDraftField(v.id, 'label', e.target.value)}
                                  className="w-20 h-8 px-2 text-xs font-semibold rounded-lg border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                                />
                                <input
                                  type="text"
                                  value={d.unit}
                                  onChange={(e) => updateDraftField(v.id, 'unit', e.target.value)}
                                  className="w-12 h-8 px-1.5 text-[11px] rounded-lg border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                                />
                              </>
                            ) : (
                              <span className="font-semibold text-[#252525]">
                                {v.label} <span className="text-[#71717A] font-normal">({v.unit})</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {v.barcode ? (
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[#252525] font-medium">{v.barcode}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setAssignVariantId(v.id);
                                  setBarcodeInput(v.barcode || '');
                                  setBarcodeError('');
                                }}
                                className="text-[10px] font-semibold text-[#B91C1C] hover:underline"
                              >
                                Change
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setAssignVariantId(v.id);
                                setBarcodeInput('');
                                setBarcodeError('');
                                setBarcodeSuccess('');
                              }}
                              className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-[10px] font-semibold whitespace-nowrap transition-colors"
                            >
                              <Barcode className="w-3 h-3" />
                              Assign Barcode
                            </button>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {canManageProducts ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={d.mrp}
                              onChange={(e) => updateDraftField(v.id, 'mrp', e.target.value)}
                              placeholder="MRP"
                              className="w-20 h-8 px-2 text-right text-xs font-mono rounded-lg border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                            />
                          ) : (
                            <span className="font-mono">{v.mrp != null ? formatINR(v.mrp) : '—'}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {canManageProducts ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={d.selling_price}
                              onChange={(e) => updateDraftField(v.id, 'selling_price', e.target.value)}
                              placeholder="Set price"
                              className={`w-24 h-8 px-2 text-right text-xs font-mono rounded-lg border focus:outline-none focus:border-[#B91C1C] ${
                                isUnpriced ? 'border-[#FCD34D] bg-[#FFFBEB]' : 'border-[#E4E4E7]'
                              }`}
                            />
                          ) : (
                            <span className="font-mono">{isUnpriced ? 'Pending' : formatINR(v.selling_price!)}</span>
                          )}
                        </td>
                        {canViewFinancials && (
                          <td className="px-3 py-2 text-right">
                            {canManageProducts ? (
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={d.purchase_price}
                                onChange={(e) => updateDraftField(v.id, 'purchase_price', e.target.value)}
                                placeholder="Buy"
                                className="w-20 h-8 px-2 text-right text-xs font-mono rounded-lg border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                              />
                            ) : (
                              <span className="font-mono">{v.purchase_price != null ? formatINR(v.purchase_price) : '—'}</span>
                            )}
                          </td>
                        )}
                        <td className="px-3 py-2 text-right">
                          {canManageProducts ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={d.wholesale_price}
                              onChange={(e) => updateDraftField(v.id, 'wholesale_price', e.target.value)}
                              placeholder="Whls"
                              className="w-20 h-8 px-2 text-right text-xs font-mono rounded-lg border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                            />
                          ) : (
                            <span className="font-mono">{v.wholesale_price != null ? formatINR(v.wholesale_price) : '—'}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {canManageProducts ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={d.stock_quantity}
                              onChange={(e) => updateDraftField(v.id, 'stock_quantity', e.target.value)}
                              className="w-20 h-8 px-2 text-right text-xs font-mono rounded-lg border border-[#E4E4E7] focus:outline-none focus:border-[#B91C1C]"
                            />
                          ) : (
                            <span className="font-mono">{v.stock_quantity}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {canManageProducts && (
                              <button
                                type="button"
                                disabled={savingId === v.id}
                                onClick={() => handleSaveVariant(v)}
                                className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-[#16803C] hover:bg-[#14532D] disabled:opacity-50 text-white text-[10px] font-semibold"
                              >
                                <Save className="w-3 h-3" />
                                {savingId === v.id ? '...' : 'Save'}
                              </button>
                            )}
                            {canManageProducts && variants.length > 1 && (
                              <button
                                type="button"
                                disabled={deactivatingId === v.id}
                                onClick={() => handleDeactivateVariant(v)}
                                title="Deactivate this size variant"
                                className="p-1.5 rounded-full text-[#71717A] hover:text-[#B91C1C] hover:bg-[#FEF2F2]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-5 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-semibold text-[#252525]"
            >
              Done
            </button>
          </div>
        </div>
      </Modal>

      <BarcodeScannerModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onDetected={(code) => {
          setCameraOpen(false);
          setBarcodeInput(code);
          handleAssignBarcode(code);
        }}
        title="Scan Packet Barcode"
        subtitle="Point your camera at the manufacturer barcode on the packet."
      />
    </>
  );
}
