import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  Search,
  Upload,
  Download,
  Edit2,
  Trash2,
  Barcode,
  Printer,
  Layers,
  ImagePlus,
  Wand2,
  Package,
  AlertCircle,
  CheckCircle2,
  Camera,
  Tag,
  History,
  Power,
  RotateCcw,
  FileSpreadsheet,
  Copy,
  Eye,
  TrendingUp,
  ShoppingCart,
  ArrowUpDown,
} from 'lucide-react';
import {
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
  type BarcodeFormat,
  type Combo,
  type ComboIngredient,
  type Product,
  type ProductHistoryResponse,
  type ProductOfferType,
  type StoreSettings,
  type SupplierRecord,
} from '../types';
import { apiFetch, exportToExcel, formatDateTimeIST, formatINR, formatNumberIN, isMissingEndpointError } from '../lib/api';
import { detectBarcodeFormat, generateBarcodeValue, verifyBarcodePattern } from '../lib/barcode';
import { getCategoryVisualAsset } from '../lib/assets';
import { lookupProductByBarcode } from '../lib/barcodeLookup';
import { ConfirmModal, EmptyState, Modal, SafeImage, StatusText, TableSkeleton, useToast } from '../components/UiPrimitives';
import { BarcodeDisplay } from '../components/BarcodeDisplay';
import { BarcodeSheetModal } from '../components/BarcodeSheetModal';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { PrintDispatchModal, type PrintDispatchRequest } from '../components/PrintDispatchModal';
import { BulkProductManager } from '../components/BulkProductManager';
import { VariantManagerModal } from '../components/VariantManagerModal';

interface ProductsPageProps {
  isAdmin: boolean;
  canManageProducts?: boolean;
  canGenerateBarcodes?: boolean;
  canPrint?: boolean;
  canViewFinancials?: boolean;
  settings: StoreSettings | null;
}

type ProductModalTab = 'basic' | 'pricing' | 'stock' | 'media';
type HistoryTab = 'sales' | 'purchases' | 'adjustments' | 'variants';

const PACK_SIZE_PRESETS = ['100g', '250g', '500g', '750g', '1kg', '₹10 Pack', '₹20 Pack', '₹30 Pack'];

const EMPTY_PRODUCT_FORM = {
  english_name: '',
  tamil_name: '',
  barcode: '',
  barcode_format: 'CODE128' as BarcodeFormat,
  image_url: '',
  back_image_url: '',
  category: 'Grocery',
  subcategory: '',
  brand: '',
  product_size: '',
  base_product_group: '',
  description: '',
  buying_price: '',
  selling_price: '',
  wholesale_price: '',
  wholesale_min_qty: '10',
  special_price: '',
  stock_quantity: '0',
  low_stock_threshold: '5',
  max_stock: '100',
  unit: 'pcs',
  custom_unit: '',
  is_weight_based: false,
  rack_number: '',
  supplier_name: '',
  expiry_date: '',
  is_quick_item: false,
  is_visible: true,
  is_available: true,
  original_price: '',
  offer_active: false,
  offer_type: 'none' as ProductOfferType,
  offer_value: '0',
  offer_buy_qty: '1',
  offer_get_qty: '0',
  offer_min_qty: '1',
  offer_max_qty: '0',
  offer_start_at: '',
  offer_end_at: '',
  offer_badge: '',
  offer_description: '',
};

interface ImportPreviewRow {
  rowNum: number;
  english_name: string;
  tamil_name: string;
  barcode: string;
  category: string;
  buying_price: number;
  selling_price: number;
  wholesale_price: number;
  stock_quantity: number;
  unit: string;
  rack_number: string;
  issue?: string;
}

export function ProductsPage({
  isAdmin,
  canManageProducts,
  canGenerateBarcodes,
  canPrint = true,
  canViewFinancials = true,
  settings,
}: ProductsPageProps) {
  const allowManage = canManageProducts ?? isAdmin;
  const allowBarcodeGen = canGenerateBarcodes ?? allowManage;
  const allowPrint = canPrint ?? true;
  const { notify } = useToast();

  const [tab, setTab] = useState<'products' | 'combos' | 'bulk'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('All');
  const [brandFilter, setBrandFilter] = useState('All');
  const [stockFilter, setStockFilter] = useState<'all' | 'active' | 'low' | 'out' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;
  const [scannerMode, setScannerMode] = useState<'search' | 'form' | null>(null);
  const [bulkFormat, setBulkFormat] = useState<BarcodeFormat>(settings?.barcode_format || 'CODE128');
  const [bulkGenerating, setBulkGenerating] = useState(false);
  const [printRequest, setPrintRequest] = useState<PrintDispatchRequest | null>(null);

  // Tabbed Add / Edit Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<ProductModalTab>('basic');
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(EMPTY_PRODUCT_FORM);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);

  // Product History & View modal
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);
  const [historyData, setHistoryData] = useState<ProductHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyTab, setHistoryTab] = useState<HistoryTab>('sales');

  // Barcode modal & A4 Sheet Designer
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetInitialIds, setSheetInitialIds] = useState<number[]>([]);

  // Pack-size Variant Manager & Assign Barcode (Brontix X2) modal
  const [variantProduct, setVariantProduct] = useState<Product | null>(null);
  const [variantAssignId, setVariantAssignId] = useState<number | null>(null);

  // Confirmation dialogs
  const [confirmArchiveProduct, setConfirmArchiveProduct] = useState<Product | null>(null);
  const [confirmDeleteCombo, setConfirmDeleteCombo] = useState<Combo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingStatusId, setTogglingStatusId] = useState<number | null>(null);

  // Quick Excel import modal
  const [importOpen, setImportOpen] = useState(false);
  const [previewRows, setPreviewRows] = useState<ImportPreviewRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ imported_count: number; error_count: number; errors: any[] } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Combo modal
  const [comboOpen, setComboOpen] = useState(false);
  const [comboName, setComboName] = useState('');
  const [comboTamil, setComboTamil] = useState('');
  const [comboDesc, setComboDesc] = useState('');
  const [comboPrice, setComboPrice] = useState('');
  const [comboImage, setComboImage] = useState('');
  const [comboItems, setComboItems] = useState<Array<{ product_id: number; quantity: number }>>([]);

  const categories = settings?.categories?.length ? settings.categories : [...PRODUCT_CATEGORIES];
  const baseUnits = settings?.product_units?.length ? settings.product_units : [...PRODUCT_UNITS];

  const loadAll = async () => {
    setLoading(true);
    try {
      const qs = allowManage ? '?include_inactive=1' : '';
      const [pRes, cRes] = await Promise.all([
        apiFetch<{ products: Product[] }>(`/api/products${qs}`),
        apiFetch<{ combos: Combo[] }>('/api/combos'),
      ]);
      setProducts(pRes.products || []);
      setCombos(cRes.combos || []);
      if (allowManage) {
        apiFetch<{ suppliers: SupplierRecord[] }>('/api/suppliers')
          .then((sRes) => setSuppliers(sRes.suppliers || []))
          .catch(() => {});
      }
    } catch (err: any) {
      notify(err.message || 'Could not load products.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [allowManage]);

  const brands = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      const b = (p.brand || '').trim();
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const summaryStats = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let low = 0;
    let out = 0;
    let missingBarcode = 0;
    let totalVariants = 0;
    let pendingPrice = 0;
    let pendingPhoto = 0;
    for (const p of products) {
      if (p.is_active === 0) {
        inactive += 1;
        continue;
      }
      active += 1;
      const vList = (p.variants || []).filter((v) => v.is_active !== 0);
      if (vList.length > 0) {
        totalVariants += vList.length;
        const assigned = vList.filter((v) => v.barcode && v.barcode.trim()).length;
        if (assigned < vList.length) missingBarcode += 1;
        const priced = vList.filter((v) => v.selling_price !== null && v.selling_price !== undefined && Number(v.selling_price) > 0).length;
        if (priced === 0) pendingPrice += 1;
      } else {
        if (!p.barcode || !p.barcode.trim()) missingBarcode += 1;
        if (!p.selling_price || Number(p.selling_price) <= 0 || Number(p.price_pending) === 1) pendingPrice += 1;
      }
      if (!p.image_url || !p.image_url.trim()) pendingPhoto += 1;
      if (p.stock_quantity <= 0) out += 1;
      else if (p.stock_quantity <= p.low_stock_threshold) low += 1;
    }
    return { active, inactive, low, out, missingBarcode, totalVariants, pendingPrice, pendingPhoto };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter !== 'All' && p.category !== catFilter) return false;
      if (brandFilter !== 'All' && (p.brand || '').trim() !== brandFilter) return false;
      if (stockFilter === 'active' && p.is_active === 0) return false;
      if (stockFilter === 'inactive' && p.is_active !== 0) return false;
      if (stockFilter === 'low' && (p.is_active === 0 || !(p.stock_quantity > 0 && p.stock_quantity <= p.low_stock_threshold))) return false;
      if (stockFilter === 'out' && (p.is_active === 0 || p.stock_quantity > 0)) return false;
      if (!q) return true;
      const vMatch = (p.variants || []).some(
        (v) =>
          (v.barcode || '').toLowerCase().includes(q) ||
          (v.label || '').toLowerCase().includes(q) ||
          (v.sku || '').toLowerCase().includes(q)
      );
      return (
        vMatch ||
        p.english_name.toLowerCase().includes(q) ||
        (p.tamil_name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        (p.rack_number || '').toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        (p.base_product_group || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, catFilter, brandFilter, stockFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, catFilter, brandFilter, stockFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedProducts = useMemo(
    () => filteredProducts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredProducts, safePage]
  );

  const barcodeValidation = useMemo(() => {
    const code = form.barcode.trim();
    if (!code) return null;
    return verifyBarcodePattern(code, form.barcode_format);
  }, [form.barcode, form.barcode_format]);

  const duplicateBarcodeMatch = useMemo(() => {
    const code = form.barcode.trim().toLowerCase();
    if (!code) return null;
    return (
      products.find(
        (p) =>
          p.is_active !== 0 &&
          p.id !== editing?.id &&
          (p.barcode || '').trim().toLowerCase() === code
      ) || null
    );
  }, [form.barcode, products, editing]);

  const marginPreview = useMemo(() => {
    const buy = Number(form.buying_price || 0);
    const sell = Number(form.selling_price || 0);
    if (!Number.isFinite(buy) || !Number.isFinite(sell) || sell <= 0) return null;
    const profit = sell - buy;
    const pct = (profit / sell) * 100;
    return { profit, pct };
  }, [form.buying_price, form.selling_price]);

  const openAdd = () => {
    setEditing(null);
    setModalTab('basic');
    setForm({
      ...EMPTY_PRODUCT_FORM,
      category: categories[0] || 'Grocery',
      barcode_format: settings?.barcode_format || 'CODE128',
      wholesale_min_qty: String(settings?.default_wholesale_min_qty || 10),
      low_stock_threshold: String(settings?.default_min_stock ?? 5),
      max_stock: String(settings?.default_max_stock ?? 100),
      rack_number: settings?.default_rack || '',
      is_visible: settings?.default_product_visible !== false,
      is_available: settings?.default_product_available !== false,
    });
    setModalOpen(true);
  };

  const openAddPackVariant = (base: Product, sizePreset = '') => {
    setEditing(null);
    setModalTab('pricing');
    const groupKey = (base.base_product_group || base.english_name.split(' - ')[0] || base.english_name).trim();
    const isCustomUnit = !baseUnits.includes((base.unit || 'pcs') as any);
    setForm({
      ...EMPTY_PRODUCT_FORM,
      english_name: sizePreset ? `${groupKey} ${sizePreset}` : `${groupKey} `,
      tamil_name: base.tamil_name || '',
      barcode: '',
      barcode_format: base.barcode_format || settings?.barcode_format || 'CODE128',
      image_url: base.image_url || '',
      back_image_url: base.back_image_url || '',
      category: base.category || 'Grocery',
      subcategory: base.subcategory || '',
      brand: base.brand || '',
      product_size: sizePreset,
      base_product_group: groupKey,
      description: base.description || '',
      buying_price: '',
      selling_price: '',
      wholesale_price: '',
      wholesale_min_qty: String(base.wholesale_min_qty ?? 10),
      stock_quantity: '30',
      low_stock_threshold: String(base.low_stock_threshold ?? 5),
      max_stock: String(base.max_stock ?? 100),
      unit: isCustomUnit ? '__custom__' : base.unit || 'pcs',
      custom_unit: isCustomUnit ? base.unit || '' : '',
      is_weight_based: Boolean(base.is_weight_based),
      rack_number: base.rack_number || '',
      supplier_name: base.supplier_name || '',
      is_quick_item: Boolean(base.is_quick_item),
      is_visible: base.is_visible !== 0,
      is_available: base.is_available !== 0,
    });
    setHistoryProduct(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setModalTab('basic');
    const detectedFmt = p.barcode_format || detectBarcodeFormat(p.barcode || '', settings?.barcode_format || 'CODE128');
    const isCustomUnit = Boolean(p.unit) && !baseUnits.includes(p.unit as any);
    setForm({
      english_name: p.english_name,
      tamil_name: p.tamil_name || '',
      barcode: p.barcode || '',
      barcode_format: detectedFmt,
      image_url: p.image_url || '',
      back_image_url: p.back_image_url || '',
      category: p.category || 'Grocery',
      subcategory: p.subcategory || '',
      brand: p.brand || '',
      product_size: p.product_size || '',
      base_product_group: p.base_product_group || '',
      description: p.description || '',
      buying_price: String(p.buying_price ?? 0),
      selling_price: String(p.selling_price ?? 0),
      wholesale_price: String(p.wholesale_price ?? 0),
      wholesale_min_qty: String(p.wholesale_min_qty ?? 10),
      special_price: p.special_price !== null && p.special_price !== undefined ? String(p.special_price) : '',
      stock_quantity: String(p.stock_quantity ?? 0),
      low_stock_threshold: String(p.low_stock_threshold ?? 5),
      max_stock: String(p.max_stock ?? 100),
      unit: isCustomUnit ? '__custom__' : p.unit || 'pcs',
      custom_unit: isCustomUnit ? p.unit : '',
      is_weight_based: Boolean(p.is_weight_based),
      rack_number: p.rack_number || '',
      supplier_name: p.supplier_name || '',
      expiry_date: p.expiry_date || '',
      is_quick_item: Boolean(p.is_quick_item),
      is_visible: p.is_visible !== 0,
      is_available: p.is_available !== 0,
      original_price: p.original_price !== null && p.original_price !== undefined ? String(p.original_price) : '',
      offer_active: Boolean(p.offer_active),
      offer_type: (p.offer_type || 'none') as ProductOfferType,
      offer_value: String(p.offer_value ?? 0),
      offer_buy_qty: String(p.offer_buy_qty ?? 1),
      offer_get_qty: String(p.offer_get_qty ?? 0),
      offer_min_qty: String(p.offer_min_qty ?? 1),
      offer_max_qty: String(p.offer_max_qty ?? 0),
      offer_start_at: p.offer_start_at ? String(p.offer_start_at).slice(0, 10) : '',
      offer_end_at: p.offer_end_at ? String(p.offer_end_at).slice(0, 10) : '',
      offer_badge: p.offer_badge || '',
      offer_description: p.offer_description || '',
    });
    setModalOpen(true);
  };

  const openHistory = async (p: Product) => {
    setHistoryProduct(p);
    setHistoryData(null);
    setHistoryTab('sales');
    setHistoryLoading(true);
    try {
      const res = await apiFetch<ProductHistoryResponse>(`/api/products/${p.id}/history`);
      setHistoryData(res);
    } catch (err: any) {
      if (isMissingEndpointError(err)) {
        try {
          const [adjRes, ordRes, supRes] = await Promise.all([
            apiFetch<{ adjustments: any[] }>('/api/stock-adjustments').catch(() => ({ adjustments: [] })),
            apiFetch<{ orders: any[] }>('/api/orders').catch(() => ({ orders: [] })),
            apiFetch<{ purchases: any[] }>('/api/suppliers').catch(() => ({ purchases: [] })),
          ]);
          const adjustments = (adjRes.adjustments || []).filter((a: any) => Number(a.product_id) === Number(p.id));
          const sales: any[] = [];
          for (const o of ordRes.orders || []) {
            const items = Array.isArray(o.items) ? o.items : [];
            for (const it of items) {
              if (Number(it.product_id) === Number(p.id)) {
                sales.push({
                  order_id: o.id,
                  invoice_number: o.invoice_number,
                  channel: o.channel,
                  customer_name: o.customer_name,
                  quantity: Number(it.quantity || 0),
                  unit_price: Number(it.unit_price || 0),
                  line_total: Number(it.line_total || 0),
                  payment_status: o.payment_status,
                  order_status: o.order_status,
                  created_at: o.created_at,
                });
              }
            }
          }
          const purchases: any[] = [];
          for (const pur of supRes.purchases || []) {
            try {
              const items = typeof pur.items_json === 'string' ? JSON.parse(pur.items_json || '[]') : pur.items || [];
              for (const it of items) {
                if (Number(it.product_id) === Number(p.id)) {
                  purchases.push({
                    id: pur.id,
                    supplier_name: pur.supplier_name,
                    invoice_ref: pur.invoice_ref || '',
                    quantity: Number(it.quantity || 0),
                    buying_price: Number(it.buying_price || 0),
                    line_total: Number(it.quantity || 0) * Number(it.buying_price || 0),
                    status: pur.status,
                    created_at: pur.created_at,
                  });
                }
              }
            } catch {
              // ignore malformed purchase JSON
            }
          }
          const groupKey = String(p.base_product_group || '').trim();
          const variants = groupKey
            ? products.filter((x) => x.id !== p.id && x.is_active !== 0 && String(x.base_product_group || '').trim() === groupKey)
            : [];
          setHistoryData({ product: p, variants, sales, purchases, adjustments });
          return;
        } catch {
          // fall through to notify below
        }
      }
      notify(err.message || 'Could not load product history.', 'error');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleToggleActiveStatus = async (p: Product) => {
    const nextActive = p.is_active === 0;
    setTogglingStatusId(p.id);
    try {
      try {
        await apiFetch(`/api/products/${p.id}/status`, {
          method: 'PATCH',
          json: { is_active: nextActive },
        });
      } catch (err: any) {
        if (!isMissingEndpointError(err)) throw err;
        if (!nextActive) {
          // Live Hostinger API exposes DELETE /api/products/:id as a soft-deactivate (preserves history)
          await apiFetch(`/api/products/${p.id}`, { method: 'DELETE' });
        } else {
          await apiFetch(`/api/products/${p.id}`, {
            method: 'PUT',
            json: { is_active: true },
          });
        }
      }
      notify(
        nextActive
          ? `Reactivated "${p.english_name}".`
          : `Deactivated "${p.english_name}". All sales and stock history preserved.`,
        nextActive ? 'success' : 'info'
      );
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not update product status.', 'error');
    } finally {
      setTogglingStatusId(null);
    }
  };

  const handleGenerateBarcode = () => {
    const val = generateBarcodeValue(form.barcode_format, settings?.barcode_prefix || 'DHN');
    setForm((f) => ({ ...f, barcode: val }));
  };

  const handleQuickGenerateRowBarcode = async (p: Product) => {
    try {
      const fmt: BarcodeFormat = settings?.barcode_format || 'CODE128';
      const val = generateBarcodeValue(fmt, settings?.barcode_prefix || 'DHN');
      await apiFetch(`/api/products/${p.id}`, {
        method: 'PUT',
        json: { barcode: val, barcode_format: fmt },
      });
      notify(`Generated barcode ${val} for "${p.english_name}". Ready to print label!`, 'success');
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not generate barcode.', 'error');
    }
  };

  const handleBulkGenerateMissing = async () => {
    if (summaryStats.missingBarcode === 0) {
      notify('Every active product already has a barcode assigned.', 'info');
      return;
    }
    setBulkGenerating(true);
    try {
      const res = await apiFetch<{ updated_count: number; format: BarcodeFormat }>(
        '/api/products/bulk-generate-barcodes',
        {
          method: 'POST',
          json: { format: bulkFormat },
        }
      );
      notify(`Generated ${res.format} barcodes for ${res.updated_count} product(s).`, 'success');
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not auto-generate barcodes.', 'error');
    } finally {
      setBulkGenerating(false);
    }
  };

  const handlePrintCatalogue = () => {
    const rowsHtml = filteredProducts
      .map(
        (p, idx) => `<tr>
          <td>${idx + 1}</td>
          <td class="mono">${(p.barcode || p.product_code).replace(/</g, '&lt;')}</td>
          <td><strong>${p.english_name.replace(/</g, '&lt;')}</strong>${p.tamil_name ? `<br/><span class="muted">${p.tamil_name.replace(/</g, '&lt;')}</span>` : ''}</td>
          <td>${p.category.replace(/</g, '&lt;')}</td>
          <td class="text-right mono">₹${Number(p.selling_price).toFixed(2)}/${p.unit}</td>
          <td class="text-right mono">₹${Number(p.wholesale_price).toFixed(2)}</td>
          <td class="text-right mono">${Number(p.stock_quantity).toFixed(2)} ${p.unit}</td>
        </tr>`
      )
      .join('');

    setPrintRequest({
      jobType: 'product_list',
      title: `Product Catalogue (${filteredProducts.length} items)`,
      sourceRef: `${catFilter} · ${brandFilter} · ${stockFilter}`,
      bodyHtml: `
        <div class="header">
          <div>
            <h2>${(settings?.store_name || 'DHANAM STORES').replace(/</g, '&lt;')} — Product Price &amp; Stock List</h2>
            <p class="muted">Category: ${catFilter} · Brand: ${brandFilter} · Status: ${stockFilter}</p>
          </div>
          <div class="mono">Total SKUs: ${filteredProducts.length}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Barcode / Code</th>
              <th>Product</th>
              <th>Category</th>
              <th class="text-right">Retail</th>
              <th class="text-right">Wholesale</th>
              <th class="text-right">Stock</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `,
    });
  };

  const handleScannerDetected = async (code: string) => {
    if (scannerMode === 'form') {
      const detectedFmt = detectBarcodeFormat(code, form.barcode_format);
      setForm((f) => ({ ...f, barcode: code, barcode_format: detectedFmt }));
      setScannerMode(null);
      notify(`Scanned barcode ${code} into product form.`, 'success');
      return;
    }
    const res = await lookupProductByBarcode(code, products);
    setScannerMode(null);
    if (res.found && res.product) {
      setSearch(res.product.barcode || res.product.product_code);
      setCatFilter('All');
      setBrandFilter('All');
      setStockFilter('all');
      notify(`Matched "${res.product.english_name}" (${res.code}).`, 'success');
    } else {
      setSearch(code);
      notify(res.message || `Unknown barcode "${code}".`, 'error');
    }
  };

  const handleImageUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    target: 'product' | 'product_back' | 'combo'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await apiFetch<{ url: string }>('/api/uploads/product-image', {
        method: 'POST',
        body: fd,
      });
      if (target === 'product') setForm((f) => ({ ...f, image_url: res.url }));
      else if (target === 'product_back') setForm((f) => ({ ...f, back_image_url: res.url }));
      else setComboImage(res.url);
      notify(target === 'product_back' ? 'Back-side image uploaded.' : 'Image uploaded successfully.', 'success');
    } catch (err: any) {
      notify(err.message || 'Image upload failed.', 'error');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.english_name.trim()) {
      setModalTab('basic');
      notify('Enter English product name.', 'error');
      return;
    }
    if (form.barcode.trim() && barcodeValidation && !barcodeValidation.valid) {
      setModalTab('basic');
      notify(barcodeValidation.reason || 'Invalid barcode format.', 'error');
      return;
    }
    if (duplicateBarcodeMatch) {
      setModalTab('basic');
      notify(`Barcode already used by "${duplicateBarcodeMatch.english_name}".`, 'error');
      return;
    }
    const resolvedUnit = form.unit === '__custom__' ? form.custom_unit.trim().toLowerCase() || 'pcs' : form.unit;
    setSaving(true);
    try {
      const payload = {
        english_name: form.english_name.trim(),
        tamil_name: form.tamil_name.trim(),
        barcode: form.barcode.trim() || null,
        barcode_format: form.barcode_format,
        image_url: form.image_url.trim(),
        back_image_url: form.back_image_url.trim(),
        category: form.category,
        subcategory: form.subcategory.trim(),
        brand: form.brand.trim(),
        product_size: form.product_size.trim(),
        base_product_group: form.base_product_group.trim(),
        description: form.description.trim(),
        buying_price: Number(form.buying_price || 0),
        selling_price: Number(form.selling_price || 0),
        wholesale_price: Number(form.wholesale_price || form.selling_price || 0),
        wholesale_min_qty: Math.max(1, Number(form.wholesale_min_qty || 10)),
        special_price: form.special_price ? Number(form.special_price) : null,
        stock_quantity: Number(form.stock_quantity || 0),
        low_stock_threshold: Number(form.low_stock_threshold || 5),
        max_stock: Number(form.max_stock || 100),
        unit: resolvedUnit,
        is_weight_based: form.is_weight_based,
        rack_number: form.rack_number.trim(),
        supplier_name: form.supplier_name.trim(),
        expiry_date: form.expiry_date || null,
        is_quick_item: form.is_quick_item,
        is_visible: form.is_visible,
        is_available: form.is_available,
        original_price: form.original_price ? Number(form.original_price) : null,
        offer_active: form.offer_active,
        offer_type: form.offer_type,
        offer_value: Math.max(0, Number(form.offer_value || 0)),
        offer_buy_qty: Math.max(1, Math.trunc(Number(form.offer_buy_qty || 1))),
        offer_get_qty: Math.max(0, Math.trunc(Number(form.offer_get_qty || 0))),
        offer_min_qty: Math.max(0, Number(form.offer_min_qty || 1)),
        offer_max_qty: Math.max(0, Number(form.offer_max_qty || 0)),
        offer_start_at: form.offer_start_at ? form.offer_start_at : null,
        offer_end_at: form.offer_end_at ? form.offer_end_at : null,
        offer_badge: form.offer_badge.trim(),
        offer_description: form.offer_description.trim(),
      };
      if (editing) {
        await apiFetch(`/api/products/${editing.id}`, { method: 'PUT', json: payload });
        notify(`Updated "${payload.english_name}".`, 'success');
      } else {
        await apiFetch('/api/products', { method: 'POST', json: payload });
        notify(`Added "${payload.english_name}" to database.`, 'success');
      }
      setModalOpen(false);
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Failed to save product.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmArchiveProduct = async () => {
    if (!confirmArchiveProduct) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/products/${confirmArchiveProduct.id}`, { method: 'DELETE' });
      notify(`Deactivated "${confirmArchiveProduct.english_name}". Historical bills are preserved.`, 'info');
      setConfirmArchiveProduct(null);
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not deactivate product.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  // Excel template & export
  const handleDownloadTemplate = () => {
    exportToExcel(
      [
        {
          'Product Name': 'Ponni Raw Rice',
          'Tamil Name': 'பொன்னி பச்சரிசி',
          Barcode: '8901234560011',
          Category: 'Grocery',
          'Buying Price': 54,
          'Selling Price': 62,
          'Wholesale Price': 58,
          Quantity: 50,
          Unit: 'kg',
          'Rack Number': 'A-1',
        },
      ],
      'Template',
      'dhanam-products-import-template.xlsx'
    );
  };

  const handleExportProducts = () => {
    if (products.length === 0) {
      notify('No products available to export.', 'info');
      return;
    }
    exportToExcel(
      products.map((p) => {
        const base: Record<string, any> = {
          'Product ID': p.product_code,
          'Product Name': p.english_name,
          'Tamil Name': p.tamil_name,
          Barcode: p.barcode || '',
          'Barcode Format': p.barcode_format || 'CODE128',
          Category: p.category,
          Subcategory: p.subcategory,
          Brand: p.brand || '',
          'Pack Size': p.product_size || '',
          'Product Group': p.base_product_group || '',
        };
        if (canViewFinancials) {
          base['Buying Price'] = p.buying_price;
        }
        base['MRP'] = p.original_price ?? '';
        base['Selling Price'] = p.selling_price;
        base['Wholesale Price'] = p.wholesale_price;
        base['Wholesale Min Qty'] = p.wholesale_min_qty;
        base['Quantity'] = p.stock_quantity;
        base['Max Stock'] = p.max_stock ?? 100;
        base['Unit'] = p.unit;
        base['Rack Number'] = p.rack_number;
        base['Status'] = p.is_active === 0 ? 'Inactive' : 'Active';
        base['Visible in Store'] = p.is_visible === 0 ? 'No' : 'Yes';
        base['Available for Order'] = p.is_available === 0 ? 'No' : 'Yes';
        if (canViewFinancials) {
          base['Supplier'] = p.supplier_name;
        }
        base['Expiry Date'] = p.expiry_date || '';
        return base;
      }),
      'Products',
      'dhanam-stores-products.xlsx'
    );
  };

  const handleExcelFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportResult(null);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });

      const existingBarcodes = new Set(products.map((p) => (p.barcode || '').toLowerCase()).filter(Boolean));
      const existingNames = new Set(products.map((p) => p.english_name.toLowerCase()));
      const seenBarcodes = new Set<string>();
      const seenNames = new Set<string>();

      const mapped: ImportPreviewRow[] = raw.map((r, i) => {
        const name = String(r['Product Name'] || r['English Name'] || r['english_name'] || '').trim();
        const tamil = String(r['Tamil Name'] || r['tamil_name'] || '').trim();
        const barcode = String(r['Barcode'] || r['barcode'] || '').trim();
        const category = String(r['Category'] || r['category'] || 'Grocery').trim() || 'Grocery';
        const buying = Number(r['Buying Price'] ?? r['buying_price'] ?? 0);
        const selling = Number(r['Selling Price'] ?? r['selling_price'] ?? 0);
        const wholesale = Number(r['Wholesale Price'] ?? r['wholesale_price'] ?? selling);
        const qty = Number(r['Quantity'] ?? r['Stock Quantity'] ?? r['stock_quantity'] ?? 0);
        const unit = String(r['Unit'] || r['unit'] || 'pcs').trim().toLowerCase() || 'pcs';
        const rack = String(r['Rack Number'] || r['rack_number'] || '').trim();

        let issue: string | undefined;
        if (!name) issue = 'Missing Product Name';
        else if (!Number.isFinite(buying) || buying < 0 || !Number.isFinite(selling) || selling < 0 || !Number.isFinite(qty) || qty < 0)
          issue = 'Invalid numeric value';
        else if (barcode && (existingBarcodes.has(barcode.toLowerCase()) || seenBarcodes.has(barcode.toLowerCase())))
          issue = `Duplicate barcode (${barcode})`;
        else if (existingNames.has(name.toLowerCase()) || seenNames.has(name.toLowerCase()))
          issue = 'Duplicate product name';

        if (barcode) seenBarcodes.add(barcode.toLowerCase());
        if (name) seenNames.add(name.toLowerCase());

        return {
          rowNum: i + 2,
          english_name: name,
          tamil_name: tamil,
          barcode,
          category,
          buying_price: Number.isFinite(buying) ? buying : 0,
          selling_price: Number.isFinite(selling) ? selling : 0,
          wholesale_price: Number.isFinite(wholesale) ? wholesale : 0,
          stock_quantity: Number.isFinite(qty) ? qty : 0,
          unit,
          rack_number: rack,
          issue,
        };
      });

      setPreviewRows(mapped);
    } catch {
      notify('Could not read Excel/CSV file. Verify format and try again.', 'error');
    }
  };

  const handleConfirmImport = async () => {
    const valid = previewRows.filter((r) => !r.issue);
    if (valid.length === 0) {
      notify('No valid rows to import.', 'error');
      return;
    }
    setImporting(true);
    try {
      const res = await apiFetch<{ imported_count: number; error_count: number; errors: any[] }>('/api/products/import', {
        method: 'POST',
        json: { rows: valid },
      });
      setImportResult(res);
      notify(`Imported ${res.imported_count} product(s) successfully.`, 'success');
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Import failed.', 'error');
    } finally {
      setImporting(false);
    }
  };

  // Combo save
  const comboRegularTotal = useMemo(() => {
    return comboItems.reduce((sum, ci) => {
      const p = products.find((x) => x.id === ci.product_id);
      return sum + (p ? p.selling_price * ci.quantity : 0);
    }, 0);
  }, [comboItems, products]);

  const handleSaveCombo = async (e: FormEvent) => {
    e.preventDefault();
    if (comboItems.length === 0) {
      notify('Add at least one ingredient product to the combo.', 'error');
      return;
    }
    setSaving(true);
    try {
      const selling = Number(comboPrice || 0);
      await apiFetch('/api/combos', {
        method: 'POST',
        json: {
          name: comboName.trim(),
          tamil_name: comboTamil.trim(),
          description: comboDesc.trim(),
          image_url: comboImage,
          selling_price: selling,
          discount_amount: Math.max(0, Number((comboRegularTotal - selling).toFixed(2))),
          items: comboItems,
        },
      });
      notify(`Combo "${comboName}" created.`, 'success');
      setComboOpen(false);
      setComboName('');
      setComboTamil('');
      setComboDesc('');
      setComboPrice('');
      setComboImage('');
      setComboItems([]);
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not create combo.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteCombo = async () => {
    if (!confirmDeleteCombo) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/combos/${confirmDeleteCombo.id}`, { method: 'DELETE' });
      notify(`Removed combo "${confirmDeleteCombo.name}".`, 'info');
      setConfirmDeleteCombo(null);
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not delete combo.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const isExpiringSoon = (exp: string | null) => {
    if (!exp) return false;
    const diff = (new Date(exp).getTime() - Date.now()) / 86400000;
    return diff <= 30;
  };

  const inputCls =
    'w-full h-10 px-3.5 text-sm rounded-xl border border-[#E4E4E7] bg-white text-[#252525] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 focus:border-[#B91C1C] transition-colors';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#252525] tracking-tight">Product Management</h1>
          <p className="text-xs text-[#71717A] mt-0.5 tabular-nums">
            <span className="font-semibold text-[#252525]">{summaryStats.active}</span> products ·{' '}
            <span className="font-semibold text-[#252525]">{summaryStats.totalVariants}</span> variants ·{' '}
            <span className="font-semibold text-[#D97706]">{summaryStats.pendingPrice}</span> price pending ·{' '}
            <span className="font-semibold text-[#D97706]">{summaryStats.pendingPhoto}</span> photo pending ·{' '}
            <span className="font-semibold text-[#B91C1C]">{summaryStats.missingBarcode}</span> need barcodes
            {summaryStats.inactive > 0 ? ` · ${summaryStats.inactive} inactive` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Pill Tab Switcher */}
          <div className="flex items-center gap-1 p-1 bg-[#E4E4E7]/70 rounded-full">
            {(
              [
                ['products', 'Products'],
                ['combos', 'Combos'],
                ...(allowManage ? ([['bulk', 'Bulk & AI Photos']] as const) : []),
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
                  tab === key
                    ? 'bg-white text-[#B91C1C] shadow-xs'
                    : 'text-[#71717A] hover:text-[#252525]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'products' ? (
            <>
              {allowPrint && (
                <>
                  <button
                    type="button"
                    onClick={handlePrintCatalogue}
                    disabled={filteredProducts.length === 0}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] disabled:opacity-50 text-xs font-medium text-[#252525] whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print List
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSheetInitialIds([]);
                      setSheetOpen(true);
                    }}
                    disabled={products.length === 0}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] disabled:opacity-50 text-xs font-medium text-[#252525] whitespace-nowrap"
                  >
                    <Barcode className="w-3.5 h-3.5" />
                    Barcode Sheet
                  </button>
                </>
              )}
              {allowBarcodeGen && summaryStats.missingBarcode > 0 && (
                <div className="inline-flex items-center rounded-full border border-[#E4E4E7] bg-white overflow-hidden">
                  <select
                    value={bulkFormat}
                    onChange={(e) => setBulkFormat(e.target.value as BarcodeFormat)}
                    aria-label="Bulk barcode format"
                    className="h-9 pl-3 pr-2 text-xs bg-[#F7F7F8] border-r border-[#E4E4E7] text-[#252525] focus:outline-none"
                  >
                    <option value="CODE128">CODE128</option>
                    <option value="EAN13">EAN-13</option>
                  </select>
                  <button
                    type="button"
                    disabled={bulkGenerating}
                    onClick={handleBulkGenerateMissing}
                    className="inline-flex items-center gap-1 h-9 px-3 hover:bg-[#FEF2F2] disabled:opacity-50 text-xs font-semibold text-[#B91C1C] whitespace-nowrap"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    {bulkGenerating ? 'Generating...' : `Gen Missing (${summaryStats.missingBarcode})`}
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={handleExportProducts}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-medium text-[#252525] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
              {allowManage && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewRows([]);
                      setImportResult(null);
                      setImportOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-medium text-[#252525] whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Quick Import
                  </button>
                  <button
                    type="button"
                    onClick={openAdd}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold shadow-xs whitespace-nowrap transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Product
                  </button>
                </>
              )}
            </>
          ) : tab === 'combos' ? (
            allowManage && (
              <button
                type="button"
                onClick={() => {
                  setComboItems(products[0] ? [{ product_id: products[0].id, quantity: 1 }] : []);
                  setComboOpen(true);
                }}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                Create Combo
              </button>
            )
          ) : null}
        </div>
      </div>

      {tab === 'bulk' ? (
        <BulkProductManager
          products={products}
          settings={settings}
          isAdmin={allowManage}
          onReloadProducts={loadAll}
        />
      ) : tab === 'products' ? (
        <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden shadow-xs">
          {/* Filter Toolbar */}
          <div className="p-4 border-b border-[#E4E4E7] flex flex-col xl:flex-row xl:items-center gap-3">
            <div className="flex flex-1 gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, Tamil name (தமிழ்), barcode, ID, brand, or rack..."
                  className="w-full h-10 pl-10 pr-4 text-xs rounded-full border border-[#E4E4E7] bg-[#F7F7F8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 focus:border-[#B91C1C]"
                />
              </div>
              <button
                type="button"
                onClick={() => setScannerMode('search')}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#FEF2F2] text-xs font-semibold text-[#252525] whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-[#B91C1C]" />
                Scan
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="h-9 px-3.5 text-xs rounded-full border border-[#E4E4E7] bg-white text-[#252525] focus:outline-none focus:border-[#B91C1C]"
                aria-label="Filter by category"
              >
                <option value="All">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              {brands.length > 0 && (
                <select
                  value={brandFilter}
                  onChange={(e) => setBrandFilter(e.target.value)}
                  className="h-9 px-3.5 text-xs rounded-full border border-[#E4E4E7] bg-white text-[#252525] focus:outline-none focus:border-[#B91C1C] max-w-[180px]"
                  aria-label="Filter by brand"
                >
                  <option value="All">All Brands</option>
                  {brands.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              )}
              <div className="flex items-center gap-1 p-1 bg-[#F4F4F5] rounded-full">
                {(
                  [
                    ['all', 'All'],
                    ['active', 'Active'],
                    ['low', 'Low'],
                    ['out', 'Out'],
                    ...(allowManage ? ([['inactive', 'Inactive']] as const) : []),
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStockFilter(k)}
                    className={`px-3 py-1 text-xs font-semibold rounded-full whitespace-nowrap transition-all ${
                      stockFilter === k
                        ? 'bg-white text-[#B91C1C] shadow-xs'
                        : 'text-[#71717A] hover:text-[#252525]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={6} cols={8} />
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              icon={<Package className="w-5 h-5" />}
              title={products.length === 0 ? 'No products in your store database yet' : 'No matching products'}
              description={
                products.length === 0
                  ? 'Add products manually or bulk import your inventory from an Excel spreadsheet to start POS billing and online ordering.'
                  : 'Try clearing your search, brand, category, or status filter.'
              }
              action={
                allowManage && products.length === 0 ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={openAdd}
                      className="h-9 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
                    >
                      Add First Product
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('bulk')}
                      className="h-9 px-4 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-[#252525] text-xs font-medium"
                    >
                      Bulk Excel Import
                    </button>
                  </div>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A]">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold">Product</th>
                    <th className="px-4 py-3 text-left font-semibold">Barcode / Rack</th>
                    <th className="px-4 py-3 text-left font-semibold">Category</th>
                    {canViewFinancials && <th className="px-4 py-3 text-right font-semibold">Buying</th>}
                    <th className="px-4 py-3 text-right font-semibold">Retail / MRP</th>
                    <th className="px-4 py-3 text-right font-semibold">Wholesale</th>
                    <th className="px-4 py-3 text-right font-semibold">Stock / Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F4F5]">
                  {paginatedProducts.map((p) => {
                    const inactive = p.is_active === 0;
                    const out = p.stock_quantity <= 0;
                    const low = !out && p.stock_quantity <= p.low_stock_threshold;
                    const activeVariants = (p.variants || []).filter((v) => v.is_active !== 0);
                    const assignedBarcodes = activeVariants.filter((v) => v.barcode && v.barcode.trim()).length;
                    const firstUnassignedVariant = activeVariants.find((v) => !v.barcode || !v.barcode.trim()) || activeVariants[0] || null;
                    const pricedVariants = activeVariants.filter(
                      (v) => v.selling_price !== null && v.selling_price !== undefined && Number(v.selling_price) > 0
                    );
                    const minPrice = pricedVariants.length > 0 ? Math.min(...pricedVariants.map((v) => Number(v.selling_price))) : null;
                    const maxPrice = pricedVariants.length > 0 ? Math.max(...pricedVariants.map((v) => Number(v.selling_price))) : null;
                    const isPricePending =
                      activeVariants.length > 0
                        ? pricedVariants.length === 0
                        : Number(p.price_pending) === 1 || Number(p.selling_price || 0) <= 0;

                    return (
                      <tr
                        key={p.id}
                        className={`hover:bg-[#FEF2F2]/30 transition-colors ${inactive ? 'opacity-65 bg-[#F7F7F8]/60' : ''}`}
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-3 min-w-[230px]">
                            {p.image_url ? (
                              <SafeImage
                                src={p.image_url}
                                alt={p.english_name}
                                fallbackLabel={p.category}
                                className="w-11 h-11 rounded-xl object-contain border border-[#E4E4E7] shrink-0 bg-white p-0.5"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setVariantAssignId(null);
                                  setVariantProduct(p);
                                }}
                                title="Upload authentic packet photo"
                                className="w-11 h-11 rounded-xl border border-dashed border-[#D4D4D8] bg-[#F7F7F8] hover:border-[#B91C1C] hover:bg-[#FEF2F2] flex flex-col items-center justify-center text-[#71717A] hover:text-[#B91C1C] shrink-0 transition-colors"
                              >
                                <ImagePlus className="w-3.5 h-3.5" />
                                <span className="text-[8px] font-semibold leading-tight mt-0.5">Photo</span>
                              </button>
                            )}
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setVariantAssignId(null);
                                  setVariantProduct(p);
                                }}
                                className="font-semibold text-[#252525] hover:text-[#B91C1C] truncate block text-left"
                              >
                                {p.english_name}
                              </button>
                              <p className="text-[11px] text-[#71717A] truncate">
                                {[p.brand, p.tamil_name || p.product_code].filter(Boolean).join(' · ')}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                {activeVariants.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setVariantAssignId(null);
                                      setVariantProduct(p);
                                    }}
                                    className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#F4F4F5] hover:bg-[#FEF2F2] text-[#252525] hover:text-[#B91C1C] text-[10px] font-semibold transition-colors"
                                  >
                                    {activeVariants.length} {activeVariants.length === 1 ? 'size' : 'sizes'}
                                  </button>
                                )}
                                {!p.image_url && (
                                  <span className="text-[10px] font-medium text-[#D97706]">Photo pending</span>
                                )}
                                {p.expiry_date && (
                                  <span className={`text-[10px] font-mono ${isExpiringSoon(p.expiry_date) ? 'text-[#B91C1C] font-semibold' : 'text-[#71717A]'}`}>
                                    Exp: {p.expiry_date}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {activeVariants.length > 0 ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-[11px] font-semibold tabular-nums ${
                                    assignedBarcodes === activeVariants.length
                                      ? 'text-[#16803C]'
                                      : 'text-[#D97706]'
                                  }`}
                                >
                                  {assignedBarcodes}/{activeVariants.length} assigned
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVariantAssignId(firstUnassignedVariant?.id ?? null);
                                    setVariantProduct(p);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-[10px] font-semibold transition-colors"
                                >
                                  <Barcode className="w-2.5 h-2.5" />
                                  {assignedBarcodes === activeVariants.length ? 'Manage' : 'Assign Barcode'}
                                </button>
                              </div>
                              <p className="text-[11px] text-[#71717A] font-mono">
                                {p.product_code}
                                {p.rack_number ? ` · Rack ${p.rack_number}` : ''}
                              </p>
                            </div>
                          ) : p.barcode ? (
                            <>
                              <p className="font-mono text-[#252525] font-medium">{p.barcode}</p>
                              <p className="text-[11px] text-[#71717A] font-mono">
                                {p.product_code}
                                {p.barcode_format ? ` · ${p.barcode_format}` : ''}
                                {p.rack_number ? ` · Rack ${p.rack_number}` : ''}
                              </p>
                            </>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] text-[#D97706] font-semibold">Unassigned</span>
                                {allowBarcodeGen && (
                                  <button
                                    type="button"
                                    onClick={() => handleQuickGenerateRowBarcode(p)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-[10px] font-semibold"
                                  >
                                    <Wand2 className="w-2.5 h-2.5" />
                                    Own Code
                                  </button>
                                )}
                              </div>
                              <p className="text-[11px] text-[#71717A] font-mono">
                                {p.product_code}
                                {p.rack_number ? ` · Rack ${p.rack_number}` : ''}
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-[#252525] whitespace-nowrap">
                          {p.category}
                          {p.subcategory && <span className="text-[#71717A]"> / {p.subcategory}</span>}
                        </td>
                        {canViewFinancials && (
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#71717A] whitespace-nowrap">
                            {p.buying_price > 0 ? formatINR(p.buying_price) : '—'}
                          </td>
                        )}
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-[#252525] whitespace-nowrap">
                          {isPricePending ? (
                            <button
                              type="button"
                              onClick={() => {
                                setVariantAssignId(null);
                                setVariantProduct(p);
                              }}
                              className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A] text-[10px] font-sans font-semibold hover:bg-[#FEF3C7]"
                            >
                              Price Pending
                            </button>
                          ) : minPrice !== null && maxPrice !== null && activeVariants.length > 0 ? (
                            <div>
                              {minPrice === maxPrice
                                ? formatINR(minPrice)
                                : `${formatINR(minPrice)} – ${formatINR(maxPrice)}`}
                            </div>
                          ) : (
                            <div>
                              {formatINR(p.selling_price)}/{p.unit}
                              {p.original_price && p.original_price > p.selling_price && (
                                <span className="ml-1.5 text-[10px] text-[#71717A] line-through font-normal">
                                  {formatINR(p.original_price)}
                                </span>
                              )}
                            </div>
                          )}
                          {Boolean(p.offer_active) && (
                            <div className="mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-[10px] font-sans font-semibold">
                              <Tag className="w-2.5 h-2.5" />
                              {p.offer_badge ||
                                (p.offer_type === 'percentage'
                                  ? `${p.offer_value || 0}% OFF`
                                  : p.offer_type === 'flat'
                                  ? `₹${p.offer_value || 0} OFF`
                                  : p.offer_type === 'bogo'
                                  ? `Buy ${p.offer_buy_qty || 1} Get ${p.offer_get_qty || 1}`
                                  : p.offer_type === 'quantity_tier'
                                  ? `Qty ${p.offer_min_qty || 1}+ Deal`
                                  : 'Offer')}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#71717A] whitespace-nowrap">
                          {p.wholesale_price > 0 ? (
                            <>
                              <div>{formatINR(p.wholesale_price)}</div>
                              <div className="text-[10px]">≥ {p.wholesale_min_qty} {p.unit}</div>
                            </>
                          ) : (
                            <span>—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="font-mono tabular-nums font-semibold text-[#252525]">
                            {formatNumberIN(p.stock_quantity, 2)} {p.unit}
                          </div>
                          <StatusText
                            status={
                              inactive
                                ? 'Inactive'
                                : p.is_available === 0
                                ? 'Order Paused'
                                : out
                                ? 'Out of Stock'
                                : low
                                ? 'Low Stock'
                                : 'Active'
                            }
                          />
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setVariantAssignId(null);
                                setVariantProduct(p);
                              }}
                              title="Manage pack sizes, prices, photos & assign barcodes"
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#FEF2F2] hover:border-[#B91C1C]/30 text-[10px] font-semibold text-[#252525] hover:text-[#B91C1C] transition-colors"
                            >
                              <Layers className="w-3 h-3" />
                              Variants
                            </button>
                            <button
                              type="button"
                              onClick={() => openHistory(p)}
                              title="View details, sales, purchases & stock history"
                              className="p-1.5 text-[#71717A] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-full transition-colors"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            {allowPrint && (
                              <button
                                type="button"
                                onClick={() => setBarcodeProduct(p)}
                                title="View / Print barcode label"
                                className="p-1.5 text-[#71717A] hover:text-[#252525] hover:bg-[#F4F4F5] rounded-full transition-colors"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {allowManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(p)}
                                  title="Edit parent product details"
                                  className="p-1.5 text-[#71717A] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-full transition-colors"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={togglingStatusId === p.id}
                                  onClick={() => handleToggleActiveStatus(p)}
                                  title={inactive ? 'Reactivate product' : 'Deactivate product'}
                                  className={`p-1.5 rounded-full transition-colors disabled:opacity-40 ${
                                    inactive
                                      ? 'text-[#16803C] hover:bg-[#ECFDF5]'
                                      : 'text-[#71717A] hover:text-[#B91C1C] hover:bg-[#FEF2F2]'
                                  }`}
                                >
                                  {inactive ? <RotateCcw className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[#E4E4E7] bg-[#F7F7F8] text-xs text-[#71717A]">
                  <span>
                    Showing{' '}
                    <span className="font-mono tabular-nums font-semibold text-[#252525]">
                      {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredProducts.length)}
                    </span>{' '}
                    of <span className="font-mono tabular-nums font-semibold text-[#252525]">{filteredProducts.length}</span> SKUs
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="h-8 px-4 rounded-full border border-[#E4E4E7] bg-white text-[#252525] font-semibold disabled:opacity-40 hover:bg-[#F7F7F8]"
                    >
                      Previous
                    </button>
                    <span className="font-mono tabular-nums px-1">
                      Page {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="h-8 px-4 rounded-full border border-[#E4E4E7] bg-white text-[#252525] font-semibold disabled:opacity-40 hover:bg-[#F7F7F8]"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* COMBO OFFERS TAB */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {combos.length === 0 ? (
            <div className="md:col-span-2 xl:col-span-3 bg-white border border-[#E4E4E7] rounded-2xl">
              <EmptyState
                icon={<Layers className="w-5 h-5" />}
                title="No custom combos created yet"
                description="Bundle ingredient products (for example: Fish Fry Combo = Fish + Chilli Powder + Ginger Garlic Paste + Cornflour). Selling a combo deducts each ingredient's stock atomically."
                action={
                  allowManage ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (products.length === 0) {
                          notify('Add at least one product first before building a combo.', 'info');
                          return;
                        }
                        setComboItems([{ product_id: products[0].id, quantity: 1 }]);
                        setComboOpen(true);
                      }}
                      className="h-9 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
                    >
                      Create First Combo
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            combos.map((c) => (
              <div key={c.id} className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden flex flex-col">
                <SafeImage
                  src={c.image_url}
                  alt={c.name}
                  fallbackLabel={c.name}
                  className="w-full h-36 object-cover border-b border-[#E4E4E7]"
                />
                <div className="p-4 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#252525]">{c.name}</h3>
                      {c.tamil_name && <p className="text-xs text-[#71717A]">{c.tamil_name}</p>}
                    </div>
                    {allowManage && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCombo(c)}
                        className="p-1.5 text-[#71717A] hover:text-[#B91C1C] rounded-full"
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {c.description && <p className="text-xs text-[#71717A] mt-1">{c.description}</p>}

                  <div className="mt-3 pt-3 border-t border-[#F4F4F5] space-y-1 text-xs flex-1">
                    <p className="text-[11px] font-semibold text-[#71717A]">Ingredients deducted on sale:</p>
                    {c.items.map((ing: ComboIngredient, idx: number) => (
                      <div key={idx} className="flex justify-between text-[#252525]">
                        <span className="truncate pr-2">{ing.english_name}</span>
                        <span className="font-mono tabular-nums text-[#71717A] shrink-0">
                          {formatNumberIN(ing.quantity, 3)} {ing.unit}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 pt-3 border-t border-[#E4E4E7] flex items-center justify-between text-xs">
                    <div>
                      <span className="text-base font-bold font-mono tabular-nums text-[#252525]">
                        {formatINR(c.selling_price)}
                      </span>
                      {c.regular_total > c.selling_price && (
                        <span className="ml-2 text-[#71717A] line-through font-mono tabular-nums">
                          {formatINR(c.regular_total)}
                        </span>
                      )}
                    </div>
                    <span className={`font-mono tabular-nums font-semibold ${c.available_stock > 0 ? 'text-[#16803C]' : 'text-[#B91C1C]'}`}>
                      {c.available_stock > 0 ? `${c.available_stock} buildable` : 'Insufficient stock'}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TABBED ADD / EDIT PRODUCT MODAL */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Product · ${editing.product_code}` : 'Register New Product'}
        subtitle={
          editing
            ? 'Changes synchronize live with POS, storefront, and inventory history'
            : 'Unique product ID is auto-generated safely when saved'
        }
        size="xl"
      >
        <form id="product-form" onSubmit={handleSaveProduct} className="space-y-5">
          {/* Modal Section Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F4F4F5] rounded-full">
            {(
              [
                ['basic', '1. Basic & Barcode'],
                ['pricing', '2. Pricing & Pack Sizes'],
                ['stock', '3. Stock & Supplier'],
                ['media', '4. Photos'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setModalTab(key)}
                className={`flex-1 min-w-[120px] px-3 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                  modalTab === key
                    ? 'bg-white text-[#B91C1C] shadow-xs'
                    : 'text-[#71717A] hover:text-[#252525]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {modalTab === 'basic' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Product Name (English) *</label>
                  <input
                    type="text"
                    required
                    value={form.english_name}
                    onChange={(e) => setForm({ ...form, english_name: e.target.value })}
                    placeholder="e.g., Ponni Raw Rice 1kg"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Product Name (Tamil / தமிழ்)</label>
                  <input
                    type="text"
                    value={form.tamil_name}
                    onChange={(e) => setForm({ ...form, tamil_name: e.target.value })}
                    placeholder="e.g., பொன்னி பச்சரிசி"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Barcode Format</label>
                  <select
                    value={form.barcode_format}
                    onChange={(e) => setForm({ ...form, barcode_format: e.target.value as BarcodeFormat })}
                    className={inputCls}
                  >
                    <option value="CODE128">CODE128</option>
                    <option value="EAN13">EAN-13 (13 Digits)</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">
                    Barcode (Manufacturer Scan / Own Generated)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.barcode}
                      onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                      placeholder={form.barcode_format === 'EAN13' ? '13-digit EAN-13' : 'Scan with Brontix X2 or generate'}
                      className={`${inputCls} font-mono flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() => setScannerMode('form')}
                      className="inline-flex items-center justify-center h-10 px-3.5 rounded-full border border-[#E4E4E7] hover:bg-[#FEF2F2] text-[#B91C1C] shrink-0"
                      title="Scan barcode via camera"
                    >
                      <Camera className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleGenerateBarcode}
                      className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[#252525] hover:bg-[#18181B] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      Generate
                    </button>
                  </div>
                  {barcodeValidation && (
                    <div className={`mt-1.5 flex items-center gap-1.5 text-[11px] font-medium ${barcodeValidation.valid ? 'text-[#16803C]' : 'text-[#B91C1C]'}`}>
                      {barcodeValidation.valid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                      <span>{barcodeValidation.valid ? `${form.barcode_format} format valid` : barcodeValidation.reason}</span>
                    </div>
                  )}
                  {duplicateBarcodeMatch && (
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#B91C1C]">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Duplicate barcode! Already assigned to &ldquo;{duplicateBarcodeMatch.english_name}&rdquo; ({duplicateBarcodeMatch.product_code}).</span>
                    </div>
                  )}
                </div>
              </div>

              {form.barcode.trim() && barcodeValidation?.valid && !duplicateBarcodeMatch && (
                <div className="flex items-center justify-center rounded-2xl border border-[#E4E4E7] bg-[#F7F7F8] py-3">
                  <BarcodeDisplay value={form.barcode.trim()} format={form.barcode_format} height={38} />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Category *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className={inputCls}
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Subcategory</label>
                  <input
                    type="text"
                    value={form.subcategory}
                    onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                    placeholder="e.g., Chilli & Powders"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Brand</label>
                  <input
                    type="text"
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    placeholder="e.g., Sakthi, Aavin, Lays"
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#252525] mb-1.5">Product Description / Notes</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional pack details, ingredients, or billing note..."
                  className="w-full p-3 text-sm rounded-xl border border-[#E4E4E7] bg-white text-[#252525] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 focus:border-[#B91C1C]"
                />
              </div>
            </div>
          )}

          {modalTab === 'pricing' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Buying Price (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.buying_price}
                    onChange={(e) => setForm({ ...form, buying_price: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">MRP (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.original_price}
                    onChange={(e) => setForm({ ...form, original_price: e.target.value })}
                    placeholder="Printed MRP"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Retail Selling (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.selling_price}
                    onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Special Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.special_price}
                    onChange={(e) => setForm({ ...form, special_price: e.target.value })}
                    placeholder="Optional"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              {marginPreview && (
                <div className={`px-3.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between ${marginPreview.profit >= 0 ? 'bg-[#ECFDF5] text-[#16803C]' : 'bg-[#FEF2F2] text-[#B91C1C]'}`}>
                  <span>Live Retail Margin</span>
                  <span className="font-mono font-bold">
                    {formatINR(marginPreview.profit)} ({marginPreview.pct.toFixed(1)}%)
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Wholesale Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.wholesale_price}
                    onChange={(e) => setForm({ ...form, wholesale_price: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Wholesale Min Qty</label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={form.wholesale_min_qty}
                    onChange={(e) => setForm({ ...form, wholesale_min_qty: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              {/* Pack Size & Variant Group */}
              <div className="rounded-2xl border border-[#E4E4E7] bg-[#F7F7F8] p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#252525] mb-1">Base Product Group (for linking pack sizes)</label>
                    <input
                      type="text"
                      value={form.base_product_group}
                      onChange={(e) => setForm({ ...form, base_product_group: e.target.value })}
                      placeholder="e.g., Sakthi Chilli Powder"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#252525] mb-1">Pack Size / Variant Label</label>
                    <input
                      type="text"
                      value={form.product_size}
                      onChange={(e) => setForm({ ...form, product_size: e.target.value })}
                      placeholder="e.g., 500g, 1kg, ₹10 Pack"
                      className={inputCls}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-[#71717A] mr-1">Quick preset:</span>
                  {PACK_SIZE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, product_size: preset }))}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                        form.product_size === preset
                          ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                          : 'bg-white border-[#E4E4E7] text-[#252525] hover:border-[#B91C1C]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Offer & Promotion Pricing */}
              <div className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2]/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Tag className="w-4 h-4 text-[#B91C1C]" />
                    <div>
                      <p className="text-xs font-semibold text-[#252525]">Offer &amp; Promotion Pricing</p>
                      <p className="text-[11px] text-[#71717A]">Show percentage, flat, BOGO, or quantity tier discounts</p>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#B91C1C] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.offer_active}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          offer_active: e.target.checked,
                          offer_type: e.target.checked && form.offer_type === 'none' ? 'percentage' : form.offer_type,
                        })
                      }
                      className="rounded accent-[#B91C1C]"
                    />
                    Enable Offer
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-[#252525] mb-1">Offer Rule Type</label>
                    <select
                      value={form.offer_type}
                      onChange={(e) => setForm({ ...form, offer_type: e.target.value as ProductOfferType })}
                      className="w-full h-9 px-3 rounded-xl border border-[#E4E4E7] bg-white"
                    >
                      <option value="none">None (MRP Display Only)</option>
                      <option value="percentage">Percentage Off (%)</option>
                      <option value="flat">Flat Discount (₹ per unit)</option>
                      <option value="bogo">Buy X Get Y Free (BOGO)</option>
                      <option value="quantity_tier">Quantity Tier Discount (%)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#252525] mb-1">Custom Badge Label</label>
                    <input
                      type="text"
                      maxLength={60}
                      value={form.offer_badge}
                      onChange={(e) => setForm({ ...form, offer_badge: e.target.value })}
                      placeholder="e.g., 15% OFF, BUY 2 GET 1"
                      className="w-full h-9 px-3 rounded-xl border border-[#E4E4E7] bg-white"
                    />
                  </div>
                </div>

                {(form.offer_active || form.offer_type !== 'none') && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    {form.offer_type !== 'bogo' ? (
                      <div>
                        <label className="block font-medium text-[#252525] mb-1">
                          {form.offer_type === 'flat' ? 'Discount (₹)' : 'Discount (%)'}
                        </label>
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={form.offer_value}
                          onChange={(e) => setForm({ ...form, offer_value: e.target.value })}
                          className="w-full h-9 px-3 font-mono rounded-xl border border-[#E4E4E7] bg-white"
                        />
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="block font-medium text-[#252525] mb-1">Buy Qty</label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={form.offer_buy_qty}
                            onChange={(e) => setForm({ ...form, offer_buy_qty: e.target.value })}
                            className="w-full h-9 px-3 font-mono rounded-xl border border-[#E4E4E7] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-[#252525] mb-1">Get Free</label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={form.offer_get_qty}
                            onChange={(e) => setForm({ ...form, offer_get_qty: e.target.value })}
                            className="w-full h-9 px-3 font-mono rounded-xl border border-[#E4E4E7] bg-white"
                          />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block font-medium text-[#252525] mb-1">Offer Start</label>
                      <input
                        type="date"
                        value={form.offer_start_at}
                        onChange={(e) => setForm({ ...form, offer_start_at: e.target.value })}
                        className="w-full h-9 px-2.5 font-mono rounded-xl border border-[#E4E4E7] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#252525] mb-1">Offer End</label>
                      <input
                        type="date"
                        value={form.offer_end_at}
                        onChange={(e) => setForm({ ...form, offer_end_at: e.target.value })}
                        className="w-full h-9 px-2.5 font-mono rounded-xl border border-[#E4E4E7] bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {modalTab === 'stock' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">
                    {editing ? 'Current Stock Qty *' : 'Initial Stock Qty *'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.stock_quantity}
                    onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Unit *</label>
                  <select
                    value={form.unit}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        unit: e.target.value,
                        is_weight_based: e.target.value === 'kg' || e.target.value === 'g' ? true : form.is_weight_based,
                      })
                    }
                    className={inputCls}
                  >
                    {baseUnits.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                    <option value="__custom__">Custom unit...</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Min Alert Qty</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={form.low_stock_threshold}
                    onChange={(e) => setForm({ ...form, low_stock_threshold: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Max Stock</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={form.max_stock}
                    onChange={(e) => setForm({ ...form, max_stock: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              {form.unit === '__custom__' && (
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Custom Unit Label *</label>
                  <input
                    type="text"
                    required
                    value={form.custom_unit}
                    onChange={(e) => setForm({ ...form, custom_unit: e.target.value })}
                    placeholder="e.g., tray, strip, tin, pouch"
                    className={inputCls}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Rack Number</label>
                  <input
                    type="text"
                    value={form.rack_number}
                    onChange={(e) => setForm({ ...form, rack_number: e.target.value })}
                    placeholder="e.g., A-2"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Supplier</label>
                  <input
                    list="supplier-options"
                    type="text"
                    value={form.supplier_name}
                    onChange={(e) => setForm({ ...form, supplier_name: e.target.value })}
                    placeholder="Select or type supplier"
                    className={inputCls}
                  />
                  <datalist id="supplier-options">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#252525] mb-1.5">Expiry Date</label>
                  <input
                    type="date"
                    value={form.expiry_date}
                    onChange={(e) => setForm({ ...form, expiry_date: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs text-[#252525]">
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#E4E4E7] bg-[#F7F7F8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_weight_based}
                    onChange={(e) => setForm({ ...form, is_weight_based: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Weight-based POS pricing (100g–1kg, ₹10/₹20/₹30)
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#E4E4E7] bg-[#F7F7F8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_quick_item}
                    onChange={(e) => setForm({ ...form, is_quick_item: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Pin as Quick Item in POS
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#E4E4E7] bg-[#F7F7F8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_visible}
                    onChange={(e) => setForm({ ...form, is_visible: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Visible in Customer Online Storefront
                </label>
                <label className="flex items-center gap-2.5 p-3 rounded-xl border border-[#E4E4E7] bg-[#F7F7F8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_available}
                    onChange={(e) => setForm({ ...form, is_available: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Available for online ordering
                </label>
              </div>
            </div>
          )}

          {modalTab === 'media' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-[#E4E4E7] p-4 space-y-3 bg-[#F7F7F8]">
                <p className="text-xs font-semibold text-[#252525]">Front Side Packaging Photo</p>
                <div className="h-44 rounded-xl bg-white border border-[#E4E4E7] flex items-center justify-center overflow-hidden">
                  <SafeImage
                    src={form.image_url || getCategoryVisualAsset(form.category, form.subcategory, form.english_name)}
                    alt="Front preview"
                    fallbackLabel="No front photo"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0">
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploadingImg ? 'Uploading...' : 'Upload Front'}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, 'product')} />
                  </label>
                  <input
                    type="text"
                    value={form.image_url}
                    onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                    placeholder="Image path or URL"
                    className="flex-1 h-9 px-3 text-xs rounded-full border border-[#E4E4E7] bg-white min-w-0"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-[#E4E4E7] p-4 space-y-3 bg-[#F7F7F8]">
                <p className="text-xs font-semibold text-[#252525]">Back Side Photo (Nutrition / Label)</p>
                <div className="h-44 rounded-xl bg-white border border-[#E4E4E7] flex items-center justify-center overflow-hidden">
                  {form.back_image_url ? (
                    <SafeImage src={form.back_image_url} alt="Back preview" className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-xs text-[#71717A]">Optional back-side packaging image</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#252525] hover:bg-[#18181B] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0">
                    <ImagePlus className="w-3.5 h-3.5" />
                    {uploadingImg ? 'Uploading...' : 'Upload Back'}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, 'product_back')} />
                  </label>
                  <input
                    type="text"
                    value={form.back_image_url}
                    onChange={(e) => setForm({ ...form, back_image_url: e.target.value })}
                    placeholder="Back image path or URL"
                    className="flex-1 h-9 px-3 text-xs rounded-full border border-[#E4E4E7] bg-white min-w-0"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E4E4E7]">
            <div className="flex items-center gap-2">
              {modalTab !== 'basic' && (
                <button
                  type="button"
                  onClick={() =>
                    setModalTab(modalTab === 'media' ? 'stock' : modalTab === 'stock' ? 'pricing' : 'basic')
                  }
                  className="h-9 px-4 rounded-full border border-[#E4E4E7] text-xs font-medium text-[#252525] hover:bg-[#F7F7F8]"
                >
                  Previous Section
                </button>
              )}
              {modalTab !== 'media' && (
                <button
                  type="button"
                  onClick={() =>
                    setModalTab(modalTab === 'basic' ? 'pricing' : modalTab === 'pricing' ? 'stock' : 'media')
                  }
                  className="h-9 px-4 rounded-full border border-[#E4E4E7] text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                >
                  Next Section
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 px-4 rounded-full border border-[#E4E4E7] text-xs font-medium text-[#252525] hover:bg-[#F7F7F8]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || Boolean(duplicateBarcodeMatch)}
                className="h-9 px-6 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Product'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* PRODUCT VIEW & HISTORY MODAL */}
      <Modal
        open={Boolean(historyProduct)}
        onClose={() => setHistoryProduct(null)}
        title={historyProduct ? `${historyProduct.english_name} (${historyProduct.product_code})` : 'Product History'}
        subtitle={
          historyProduct
            ? `${historyProduct.category}${historyProduct.brand ? ` · ${historyProduct.brand}` : ''}${historyProduct.product_size ? ` · ${historyProduct.product_size}` : ''}`
            : ''
        }
        size="2xl"
        footer={
          historyProduct && (
            <div className="flex w-full items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {allowManage && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const target = historyProduct;
                        setHistoryProduct(null);
                        openEdit(target);
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-semibold text-[#252525]"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      Edit Product
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddPackVariant(historyProduct)}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#16803C] hover:bg-[#14532D] text-white text-xs font-semibold"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Add Pack Variant
                    </button>
                  </>
                )}
                {allowPrint && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = historyProduct;
                      setHistoryProduct(null);
                      setSheetInitialIds([target.id]);
                      setSheetOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-semibold text-[#252525]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Label
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setHistoryProduct(null)}
                className="h-9 px-5 rounded-full bg-[#252525] text-white text-xs font-semibold"
              >
                Close
              </button>
            </div>
          )
        }
      >
        {historyProduct && (
          <div className="space-y-4">
            {/* Top summary strip */}
            <div className="flex flex-wrap items-center gap-4 p-4 rounded-2xl bg-[#F7F7F8] border border-[#E4E4E7]">
              <SafeImage
                src={historyProduct.image_url || getCategoryVisualAsset(historyProduct.category, historyProduct.subcategory, historyProduct.english_name)}
                alt={historyProduct.english_name}
                className="w-16 h-16 rounded-xl object-contain bg-white border border-[#E4E4E7] shrink-0"
              />
              <div className="flex-1 min-w-[200px] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-[#71717A]">Retail Price</p>
                  <p className="font-mono font-bold text-sm text-[#252525]">{formatINR(historyProduct.selling_price)}/{historyProduct.unit}</p>
                </div>
                <div>
                  <p className="text-[#71717A]">MRP / Wholesale</p>
                  <p className="font-mono font-semibold text-[#252525]">
                    {historyProduct.original_price ? formatINR(historyProduct.original_price) : '—'} / {formatINR(historyProduct.wholesale_price)}
                  </p>
                </div>
                <div>
                  <p className="text-[#71717A]">Current Stock</p>
                  <p className="font-mono font-bold text-sm text-[#252525]">{formatNumberIN(historyProduct.stock_quantity, 2)} {historyProduct.unit}</p>
                </div>
                <div>
                  <p className="text-[#71717A]">Barcode / Rack</p>
                  <p className="font-mono font-medium text-[#252525]">{historyProduct.barcode || 'None'} · {historyProduct.rack_number || '—'}</p>
                </div>
              </div>
            </div>

            {historyProduct.description && (
              <p className="text-xs text-[#71717A] px-1">{historyProduct.description}</p>
            )}

            {/* History Tabs */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F4F4F5] rounded-full">
              {(
                [
                  ['sales', `Sales (${historyData?.sales.length ?? 0})`, TrendingUp],
                  ['purchases', `Purchases (${historyData?.purchases.length ?? 0})`, ShoppingCart],
                  ['adjustments', `Stock Log (${historyData?.adjustments.length ?? 0})`, ArrowUpDown],
                  ['variants', `Pack Variants (${historyData?.variants.length ?? 0})`, Eye],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setHistoryTab(key)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                    historyTab === key
                      ? 'bg-white text-[#B91C1C] shadow-xs'
                      : 'text-[#71717A] hover:text-[#252525]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {historyLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : !historyData ? (
              <p className="text-xs text-[#71717A] text-center py-6">No history loaded.</p>
            ) : historyTab === 'sales' ? (
              historyData.sales.length === 0 ? (
                <p className="text-xs text-[#71717A] text-center py-8">No sales recorded for this product yet.</p>
              ) : (
                <div className="border border-[#E4E4E7] rounded-2xl overflow-x-auto max-h-72">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A] sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left">Invoice</th>
                        <th className="px-3 py-2 text-left">Date</th>
                        <th className="px-3 py-2 text-left">Customer</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">Total</th>
                        <th className="px-3 py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4F4F5]">
                      {historyData.sales.map((s, idx) => (
                        <tr key={`${s.order_id}-${idx}`}>
                          <td className="px-3 py-2 font-mono font-semibold text-[#252525]">{s.invoice_number}</td>
                          <td className="px-3 py-2 text-[#71717A] whitespace-nowrap">{formatDateTimeIST(s.created_at)}</td>
                          <td className="px-3 py-2 text-[#252525]">{s.customer_name || 'Walk-in'}</td>
                          <td className="px-3 py-2 text-right font-mono">{s.quantity}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(s.unit_price)}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">{formatINR(s.line_total)}</td>
                          <td className="px-3 py-2 text-right"><StatusText status={s.order_status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : historyTab === 'purchases' ? (
              historyData.purchases.length === 0 ? (
                <p className="text-xs text-[#71717A] text-center py-8">No supplier purchases recorded for this product yet.</p>
              ) : (
                <div className="border border-[#E4E4E7] rounded-2xl overflow-x-auto max-h-72">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A] sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left">Supplier</th>
                        <th className="px-3 py-2 text-left">Invoice Ref</th>
                        <th className="px-3 py-2 text-left">Date</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Buy Price</th>
                        <th className="px-3 py-2 text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4F4F5]">
                      {historyData.purchases.map((p, idx) => (
                        <tr key={`${p.id}-${idx}`}>
                          <td className="px-3 py-2 font-semibold text-[#252525]">{p.supplier_name}</td>
                          <td className="px-3 py-2 font-mono text-[#71717A]">{p.invoice_ref || '—'}</td>
                          <td className="px-3 py-2 text-[#71717A] whitespace-nowrap">{formatDateTimeIST(p.created_at)}</td>
                          <td className="px-3 py-2 text-right font-mono">{p.quantity}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatINR(p.buying_price)}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">{formatINR(p.line_total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : historyTab === 'adjustments' ? (
              historyData.adjustments.length === 0 ? (
                <p className="text-xs text-[#71717A] text-center py-8">No stock movements recorded yet.</p>
              ) : (
                <div className="border border-[#E4E4E7] rounded-2xl overflow-x-auto max-h-72">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A] sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left">Date</th>
                        <th className="px-3 py-2 text-left">Reason</th>
                        <th className="px-3 py-2 text-left">Ref</th>
                        <th className="px-3 py-2 text-right">Change</th>
                        <th className="px-3 py-2 text-right">New Qty</th>
                        <th className="px-3 py-2 text-left">By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4F4F5]">
                      {historyData.adjustments.map((a) => (
                        <tr key={a.id}>
                          <td className="px-3 py-2 text-[#71717A] whitespace-nowrap">{formatDateTimeIST(a.created_at)}</td>
                          <td className="px-3 py-2 text-[#252525]">{a.reason}</td>
                          <td className="px-3 py-2 font-mono text-[#71717A]">{a.reference_id || a.reference_type}</td>
                          <td className={`px-3 py-2 text-right font-mono font-semibold ${a.delta >= 0 ? 'text-[#16803C]' : 'text-[#B91C1C]'}`}>
                            {a.delta >= 0 ? `+${a.delta}` : a.delta}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{a.new_qty}</td>
                          <td className="px-3 py-2 text-[#71717A]">{a.performed_by}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : historyData.variants.length === 0 ? (
              <div className="text-center py-8 space-y-2">
                <p className="text-xs text-[#71717A]">
                  No linked pack size variants yet. Set the same <strong>Base Product Group</strong> or click &ldquo;Add Pack Variant&rdquo; to link sizes like 100g, 250g, 500g, 1kg, ₹10/₹20/₹30 packs.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {historyData.variants.map((v) => (
                  <div key={v.id} className="flex items-center gap-3 p-3 rounded-2xl border border-[#E4E4E7] bg-white">
                    <SafeImage
                      src={v.image_url || getCategoryVisualAsset(v.category, v.subcategory, v.english_name)}
                      alt={v.english_name}
                      className="w-11 h-11 rounded-xl object-contain border border-[#E4E4E7] shrink-0"
                    />
                    <div className="flex-1 min-w-0 text-xs">
                      <p className="font-semibold text-[#252525] truncate">{v.english_name}</p>
                      <p className="text-[#71717A] font-mono">{v.product_size || v.unit} · {v.barcode || v.product_code}</p>
                    </div>
                    <div className="text-right font-mono text-xs shrink-0">
                      <p className="font-bold text-[#252525]">{formatINR(v.selling_price)}</p>
                      <p className="text-[#71717A]">Stock {v.stock_quantity}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* SINGLE BARCODE PREVIEW MODAL */}
      <Modal
        open={Boolean(barcodeProduct)}
        onClose={() => setBarcodeProduct(null)}
        title={barcodeProduct ? `Barcode Label · ${barcodeProduct.english_name}` : 'Barcode'}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setBarcodeProduct(null)}
              className="h-9 px-4 rounded-full border border-[#E4E4E7] text-xs font-medium text-[#252525]"
            >
              Close
            </button>
            {barcodeProduct && (
              <button
                type="button"
                onClick={() => {
                  const id = barcodeProduct.id;
                  setBarcodeProduct(null);
                  setSheetInitialIds([id]);
                  setSheetOpen(true);
                }}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
              >
                <Printer className="w-3.5 h-3.5" />
                Open Label Sheet / PDF
              </button>
            )}
          </>
        }
      >
        {barcodeProduct && (
          <div className="border border-[#E4E4E7] rounded-2xl p-5 text-center space-y-1 bg-white">
            <p className="text-[11px] font-bold tracking-wide text-[#B91C1C]">{settings?.store_name || 'DHANAM STORES'}</p>
            <p className="text-sm font-semibold text-[#252525]">{barcodeProduct.english_name}</p>
            {barcodeProduct.tamil_name && <p className="text-xs text-[#71717A]">{barcodeProduct.tamil_name}</p>}
            <div className="py-2 flex justify-center">
              <BarcodeDisplay
                value={barcodeProduct.barcode || barcodeProduct.product_code}
                format={barcodeProduct.barcode_format || detectBarcodeFormat(barcodeProduct.barcode || barcodeProduct.product_code)}
              />
            </div>
            <p className="text-sm font-mono font-bold text-[#252525]">
              MRP / Rate: {formatINR(barcodeProduct.selling_price)} / {barcodeProduct.unit}
            </p>
          </div>
        )}
      </Modal>

      {/* A4 MULTI-LABEL BARCODE SHEET & PDF MODAL */}
      {sheetOpen && settings && (
        <BarcodeSheetModal
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          products={products.filter((p) => p.is_active !== 0)}
          initialProductIds={sheetInitialIds}
          settings={settings}
          onProductsUpdated={loadAll}
          onNotify={(msg, tone) => notify(msg, tone || 'info')}
        />
      )}

      {/* QUICK EXCEL IMPORT MODAL */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Quick Excel Product Import"
        subtitle="For multi-template validation, inline cell editing & error report download, open the Bulk & AI Photos tab"
        size="xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-[#F7F7F8] border border-[#E4E4E7] text-xs">
            <div>
              <p className="font-semibold text-[#252525]">Supported Columns</p>
              <p className="text-[#71717A] mt-0.5">
                Product Name · Tamil Name · Barcode · Category · Buying Price · Selling Price · Wholesale Price · Quantity · Unit · Rack Number
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] font-medium text-[#252525]"
              >
                <Download className="w-3.5 h-3.5" />
                Template
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold"
              >
                <Upload className="w-3.5 h-3.5" />
                Select Excel
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleExcelFileChange}
              />
            </div>
          </div>

          {importResult && (
            <div className="p-3.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] text-xs text-[#14532D]">
              Imported <strong>{importResult.imported_count}</strong> product(s). Skipped{' '}
              <strong>{importResult.error_count}</strong> duplicate/invalid row(s).
            </div>
          )}

          {previewRows.length > 0 && (
            <>
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span>
                  Preview: <strong className="text-[#252525]">{previewRows.length}</strong> rows ·{' '}
                  <strong className="text-[#16803C]">{previewRows.filter((r) => !r.issue).length} ready</strong> ·{' '}
                  <strong className="text-[#B91C1C]">{previewRows.filter((r) => r.issue).length} issues</strong>
                </span>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={importing || previewRows.filter((r) => !r.issue).length === 0}
                  className="h-8 px-4 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-50 text-white font-semibold"
                >
                  {importing ? 'Importing...' : `Import ${previewRows.filter((r) => !r.issue).length} Valid Row(s)`}
                </button>
              </div>
              <div className="max-h-72 overflow-auto border border-[#E4E4E7] rounded-2xl">
                <table className="w-full text-xs">
                  <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A] sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left">Row</th>
                      <th className="px-3 py-2 text-left">Product Name</th>
                      <th className="px-3 py-2 text-left">Tamil Name</th>
                      <th className="px-3 py-2 text-left">Barcode</th>
                      <th className="px-3 py-2 text-right">Buy / Sell</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-left">Validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4F4F5]">
                    {previewRows.map((r) => (
                      <tr key={r.rowNum} className={r.issue ? 'bg-[#FEF2F2]/60' : ''}>
                        <td className="px-3 py-2 font-mono text-[#71717A]">{r.rowNum}</td>
                        <td className="px-3 py-2 font-medium text-[#252525]">{r.english_name || '(blank)'}</td>
                        <td className="px-3 py-2 text-[#71717A]">{r.tamil_name || '—'}</td>
                        <td className="px-3 py-2 font-mono text-[#71717A]">{r.barcode || '—'}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          ₹{r.buying_price} / ₹{r.selling_price}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {r.stock_quantity} {r.unit}
                        </td>
                        <td className="px-3 py-2">
                          {r.issue ? (
                            <span className="text-[#B91C1C] font-semibold">{r.issue}</span>
                          ) : (
                            <span className="text-[#16803C] font-semibold">Ready</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* CREATE COMBO MODAL */}
      <Modal
        open={comboOpen}
        onClose={() => setComboOpen(false)}
        title="Create Custom Combo Pack"
        subtitle="Ingredient stocks are verified and deducted atomically whenever this combo is sold"
        size="lg"
      >
        <form onSubmit={handleSaveCombo} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#252525] mb-1">Combo Name *</label>
              <input
                type="text"
                required
                value={comboName}
                onChange={(e) => setComboName(e.target.value)}
                placeholder="e.g., Fish Fry Combo"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#252525] mb-1">Tamil Name</label>
              <input
                type="text"
                value={comboTamil}
                onChange={(e) => setComboTamil(e.target.value)}
                placeholder="e.g., மீன் வறுவல் காம்போ"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#252525] mb-1">Combo Selling Price (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={comboPrice}
                onChange={(e) => setComboPrice(e.target.value)}
                placeholder="Discounted combo price"
                className={`${inputCls} font-mono`}
              />
              <p className="text-[11px] text-[#71717A] mt-1">
                Regular ingredient total: <span className="font-mono font-semibold">{formatINR(comboRegularTotal)}</span>
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#252525] mb-1">Combo Image</label>
              <label className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full border border-[#E4E4E7] hover:bg-[#F7F7F8] text-xs font-semibold text-[#252525] cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5 text-[#B91C1C]" />
                {uploadingImg ? 'Uploading...' : comboImage ? 'Change Photo' : 'Upload Photo'}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, 'combo')} />
              </label>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-[#252525]">Ingredients *</label>
              <button
                type="button"
                onClick={() =>
                  products[0] && setComboItems((prev) => [...prev, { product_id: products[0].id, quantity: 1 }])
                }
                className="text-xs font-semibold text-[#B91C1C] hover:underline"
              >
                + Add Ingredient
              </button>
            </div>
            <div className="space-y-2">
              {comboItems.map((ci, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={ci.product_id}
                    onChange={(e) =>
                      setComboItems((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, product_id: Number(e.target.value) } : row))
                      )
                    }
                    className="flex-1 h-9 px-3 text-xs rounded-xl border border-[#E4E4E7] bg-white"
                  >
                    {products
                      .filter((p) => p.is_active !== 0)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.english_name} ({formatINR(p.selling_price)}/{p.unit} · Stock: {p.stock_quantity})
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    value={ci.quantity}
                    onChange={(e) =>
                      setComboItems((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, quantity: Number(e.target.value) } : row))
                      )
                    }
                    className="w-24 h-9 px-2.5 text-xs font-mono rounded-xl border border-[#E4E4E7]"
                    aria-label="Ingredient quantity"
                  />
                  <button
                    type="button"
                    onClick={() => setComboItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-[#71717A] hover:text-[#B91C1C]"
                    aria-label="Remove ingredient"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E4E7]">
            <button
              type="button"
              onClick={() => setComboOpen(false)}
              className="h-9 px-4 rounded-full border border-[#E4E4E7] text-xs font-medium text-[#252525]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
            >
              {saving ? 'Creating...' : 'Save Combo Pack'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(confirmArchiveProduct)}
        onClose={() => setConfirmArchiveProduct(null)}
        onConfirm={handleConfirmArchiveProduct}
        title="Deactivate Product"
        message={
          confirmArchiveProduct
            ? `Deactivate "${confirmArchiveProduct.english_name}"? It will be hidden from active POS and storefront while preserving its barcode and all historical invoices.`
            : ''
        }
        confirmLabel="Deactivate"
        busy={deleting}
      />

      <ConfirmModal
        open={Boolean(confirmDeleteCombo)}
        onClose={() => setConfirmDeleteCombo(null)}
        onConfirm={handleConfirmDeleteCombo}
        title="Remove Combo Offer"
        message={
          confirmDeleteCombo
            ? `Remove combo pack "${confirmDeleteCombo.name}"? Individual ingredient products will not be affected.`
            : ''
        }
        confirmLabel="Remove Combo"
        busy={deleting}
      />

      <BarcodeScannerModal
        open={Boolean(scannerMode)}
        onClose={() => setScannerMode(null)}
        onDetected={handleScannerDetected}
        title={scannerMode === 'form' ? 'Scan Product Barcode into Form' : 'Scan Barcode to Find Product'}
        subtitle="Use your mobile or webcam rear camera to locate or assign a product barcode."
      />

      <PrintDispatchModal
        open={Boolean(printRequest)}
        onClose={() => setPrintRequest(null)}
        request={printRequest}
        settings={settings}
      />

      <VariantManagerModal
        open={Boolean(variantProduct)}
        product={variantProduct}
        settings={settings}
        canManageProducts={allowManage}
        canGenerateBarcodes={allowBarcodeGen}
        canViewFinancials={canViewFinancials}
        initialAssignVariantId={variantAssignId}
        onClose={() => {
          setVariantProduct(null);
          setVariantAssignId(null);
        }}
        onSaved={loadAll}
      />
    </div>
  );
}
