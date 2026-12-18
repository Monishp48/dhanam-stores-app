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
} from 'lucide-react';
import {
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
  type BarcodeFormat,
  type Combo,
  type ComboIngredient,
  type Product,
  type ProductOfferType,
  type StoreSettings,
} from '../types';
import { apiFetch, exportToExcel, formatINR, formatNumberIN } from '../lib/api';
import { detectBarcodeFormat, generateBarcodeValue, verifyBarcodePattern } from '../lib/barcode';
import { lookupProductByBarcode } from '../lib/barcodeLookup';
import { ConfirmModal, EmptyState, Modal, SafeImage, StatusText, TableSkeleton, useToast } from '../components/UiPrimitives';
import { BarcodeDisplay } from '../components/BarcodeDisplay';
import { BarcodeSheetModal } from '../components/BarcodeSheetModal';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { PrintDispatchModal, type PrintDispatchRequest } from '../components/PrintDispatchModal';

interface ProductsPageProps {
  isAdmin: boolean;
  canManageProducts?: boolean;
  canGenerateBarcodes?: boolean;
  canPrint?: boolean;
  canViewFinancials?: boolean;
  settings: StoreSettings | null;
}

const EMPTY_PRODUCT_FORM = {
  english_name: '',
  tamil_name: '',
  barcode: '',
  barcode_format: 'CODE128' as BarcodeFormat,
  image_url: '',
  category: 'Grocery',
  subcategory: '',
  brand: '',
  product_size: '',
  buying_price: '',
  selling_price: '',
  wholesale_price: '',
  wholesale_min_qty: '10',
  special_price: '',
  stock_quantity: '0',
  low_stock_threshold: '5',
  max_stock: '100',
  unit: 'pcs',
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
  const [tab, setTab] = useState<'products' | 'combos'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('All');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [scannerMode, setScannerMode] = useState<'search' | 'form' | null>(null);
  const [bulkFormat, setBulkFormat] = useState<BarcodeFormat>(settings?.barcode_format || 'CODE128');
  const [bulkGenerating, setBulkGenerating] = useState(false);
  const [printRequest, setPrintRequest] = useState<PrintDispatchRequest | null>(null);

  // Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(EMPTY_PRODUCT_FORM);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);

  // Barcode modal & A4 Sheet Designer
  const [barcodeProduct, setBarcodeProduct] = useState<Product | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetInitialIds, setSheetInitialIds] = useState<number[]>([]);

  // Confirmation dialogs
  const [confirmArchiveProduct, setConfirmArchiveProduct] = useState<Product | null>(null);
  const [confirmDeleteCombo, setConfirmDeleteCombo] = useState<Combo | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Excel import modal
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
  const units = settings?.product_units?.length ? settings.product_units : [...PRODUCT_UNITS];

  const loadAll = async () => {
    setLoading(true);
    try {
      const [pRes, cRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/api/products'),
        apiFetch<{ combos: Combo[] }>('/api/combos'),
      ]);
      setProducts(pRes.products || []);
      setCombos(cRes.combos || []);
    } catch (err: any) {
      notify(err.message || 'Could not load products.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catFilter !== 'All' && p.category !== catFilter) return false;
      if (stockFilter === 'low' && !(p.stock_quantity > 0 && p.stock_quantity <= p.low_stock_threshold)) return false;
      if (stockFilter === 'out' && p.stock_quantity > 0) return false;
      if (!q) return true;
      return (
        p.english_name.toLowerCase().includes(q) ||
        (p.tamil_name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        (p.rack_number || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, catFilter, stockFilter]);

  const barcodeValidation = useMemo(() => {
    const code = form.barcode.trim();
    if (!code) return null;
    return verifyBarcodePattern(code, form.barcode_format);
  }, [form.barcode, form.barcode_format]);

  const openAdd = () => {
    setEditing(null);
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

  const openEdit = (p: Product) => {
    setEditing(p);
    const detectedFmt = p.barcode_format || detectBarcodeFormat(p.barcode || '', settings?.barcode_format || 'CODE128');
    setForm({
      english_name: p.english_name,
      tamil_name: p.tamil_name || '',
      barcode: p.barcode || '',
      barcode_format: detectedFmt,
      image_url: p.image_url || '',
      category: p.category || 'Grocery',
      subcategory: p.subcategory || '',
      brand: p.brand || '',
      product_size: p.product_size || '',
      buying_price: String(p.buying_price ?? 0),
      selling_price: String(p.selling_price ?? 0),
      wholesale_price: String(p.wholesale_price ?? 0),
      wholesale_min_qty: String(p.wholesale_min_qty ?? 10),
      special_price: p.special_price !== null && p.special_price !== undefined ? String(p.special_price) : '',
      stock_quantity: String(p.stock_quantity ?? 0),
      low_stock_threshold: String(p.low_stock_threshold ?? 5),
      max_stock: String(p.max_stock ?? 100),
      unit: p.unit || 'pcs',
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

  const handleGenerateBarcode = () => {
    const val = generateBarcodeValue(form.barcode_format, settings?.barcode_prefix || 'DHN');
    setForm((f) => ({ ...f, barcode: val }));
  };

  const handleBulkGenerateMissing = async () => {
    const missingCount = products.filter((p) => !p.barcode || !p.barcode.trim()).length;
    if (missingCount === 0) {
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
      sourceRef: `${catFilter} · ${stockFilter}`,
      bodyHtml: `
        <div class="header">
          <div>
            <h2>${(settings?.store_name || 'DHANAM STORES').replace(/</g, '&lt;')} — Product Price &amp; Stock List</h2>
            <p class="muted">Category: ${catFilter} · Stock Filter: ${stockFilter}</p>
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
      setStockFilter('all');
      notify(`Matched "${res.product.english_name}" (${res.code}).`, 'success');
    } else {
      setSearch(code);
      notify(res.message || `Unknown barcode "${code}".`, 'error');
    }
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>, target: 'product' | 'combo') => {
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
      else setComboImage(res.url);
      notify('Image uploaded successfully.', 'success');
    } catch (err: any) {
      notify(err.message || 'Image upload failed.', 'error');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (form.barcode.trim() && barcodeValidation && !barcodeValidation.valid) {
      notify(barcodeValidation.reason || 'Invalid barcode format.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        english_name: form.english_name.trim(),
        tamil_name: form.tamil_name.trim(),
        barcode: form.barcode.trim() || null,
        barcode_format: form.barcode_format,
        image_url: form.image_url.trim(),
        category: form.category,
        subcategory: form.subcategory.trim(),
        brand: form.brand.trim(),
        product_size: form.product_size.trim(),
        buying_price: Number(form.buying_price || 0),
        selling_price: Number(form.selling_price || 0),
        wholesale_price: Number(form.wholesale_price || form.selling_price || 0),
        wholesale_min_qty: Math.max(1, Number(form.wholesale_min_qty || 10)),
        special_price: form.special_price ? Number(form.special_price) : null,
        stock_quantity: Number(form.stock_quantity || 0),
        low_stock_threshold: Number(form.low_stock_threshold || 5),
        max_stock: Number(form.max_stock || 100),
        unit: form.unit,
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
      notify(`Archived "${confirmArchiveProduct.english_name}". Historical bills are preserved.`, 'info');
      setConfirmArchiveProduct(null);
      await loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not archive product.', 'error');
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
        };
        if (canViewFinancials) {
          base['Buying Price'] = p.buying_price;
        }
        base['Selling Price'] = p.selling_price;
        base['Wholesale Price'] = p.wholesale_price;
        base['Wholesale Min Qty'] = p.wholesale_min_qty;
        base['Quantity'] = p.stock_quantity;
        base['Max Stock'] = p.max_stock ?? 100;
        base['Unit'] = p.unit;
        base['Rack Number'] = p.rack_number;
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

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight">Products &amp; Combos</h1>
          <p className="text-xs text-[#5A635C] mt-0.5">
            {products.length} active products · {combos.length} custom combo packs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#EFECE0] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('products')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'products' ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
              }`}
            >
              Products
            </button>
            <button
              type="button"
              onClick={() => setTab('combos')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'combos' ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
              }`}
            >
              Combo Offers
            </button>
          </div>

          {tab === 'products' ? (
            <>
              {allowPrint && (
                <>
                  <button
                    type="button"
                    onClick={handlePrintCatalogue}
                    disabled={filteredProducts.length === 0}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 whitespace-nowrap"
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
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 whitespace-nowrap"
                  >
                    <Barcode className="w-3.5 h-3.5" />
                    A4 Barcode Sheet
                  </button>
                </>
              )}
              {allowBarcodeGen && (
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                  <select
                    value={bulkFormat}
                    onChange={(e) => setBulkFormat(e.target.value as BarcodeFormat)}
                    aria-label="Bulk barcode format"
                    className="h-9 px-2 text-xs bg-slate-50 border-r border-slate-200 text-slate-700"
                  >
                    <option value="CODE128">CODE128</option>
                    <option value="EAN13">EAN-13</option>
                  </select>
                  <button
                    type="button"
                    disabled={bulkGenerating}
                    onClick={handleBulkGenerateMissing}
                    className="inline-flex items-center gap-1 h-9 px-2.5 hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 whitespace-nowrap"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-[#174D35]" />
                    {bulkGenerating ? 'Generating...' : 'Auto-Gen Missing'}
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={handleExportProducts}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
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
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27] whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Import Excel
                  </button>
                  <button
                    type="button"
                    onClick={openAdd}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Product
                  </button>
                </>
              )}
            </>
          ) : (
            allowManage && (
              <button
                type="button"
                onClick={() => {
                  setComboItems(products[0] ? [{ product_id: products[0].id, quantity: 1 }] : []);
                  setComboOpen(true);
                }}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                Create Combo
              </button>
            )
          )}
        </div>
      </div>

      {tab === 'products' ? (
        <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden shadow-xs">
          {/* Filter Toolbar */}
          <div className="p-4 border-b border-[#E6E2D3] flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="flex flex-1 gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search English name, Tamil name (தமிழ்), barcode, code, or rack..."
                  className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <button
                type="button"
                onClick={() => setScannerMode('search')}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27] whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-[#174D35]" />
                Scan
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="h-9 px-3 text-xs rounded-lg border border-[#E6E2D3] bg-white text-[#252B27]"
                aria-label="Filter by category"
              >
                <option value="All">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <div className="flex items-center gap-1 p-1 bg-[#EFECE0] rounded-lg">
                {(
                  [
                    ['all', 'All Stock'],
                    ['low', 'Low Stock'],
                    ['out', 'Out'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStockFilter(k)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                      stockFilter === k ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <TableSkeleton rows={6} cols={7} />
          ) : filteredProducts.length === 0 ? (
            <EmptyState
              icon={<Package className="w-5 h-5" />}
              title={products.length === 0 ? 'No products in your store database yet' : 'No matching products'}
              description={
                products.length === 0
                  ? 'Add products manually or bulk import your inventory from an Excel spreadsheet to start POS billing and online ordering.'
                  : 'Try clearing your search or category filter.'
              }
              action={
                allowManage && products.length === 0 ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={openAdd}
                      className="h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
                    >
                      Add First Product
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportOpen(true)}
                      className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-[#252B27] text-xs font-medium"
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
                <thead className="bg-[#FAF8F0] border-b border-[#E6E2D3] text-[#5A635C]">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Product</th>
                    <th className="px-4 py-2.5 text-left font-medium">Barcode / Rack</th>
                    <th className="px-4 py-2.5 text-left font-medium">Category</th>
                    {canViewFinancials && <th className="px-4 py-2.5 text-right font-medium">Buying</th>}
                    <th className="px-4 py-2.5 text-right font-medium">Retail</th>
                    <th className="px-4 py-2.5 text-right font-medium">Wholesale</th>
                    <th className="px-4 py-2.5 text-right font-medium">Stock</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => {
                    const out = p.stock_quantity <= 0;
                    const low = !out && p.stock_quantity <= p.low_stock_threshold;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-3 min-w-[200px]">
                            <SafeImage
                              src={p.image_url}
                              alt={p.english_name}
                              className="w-9 h-9 rounded-md object-cover border border-slate-200 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 truncate">{p.english_name}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {[p.brand, p.product_size, p.tamil_name || p.product_code].filter(Boolean).join(' · ')}
                                {p.is_weight_based ? ' · Weight-based' : ''}
                                {p.is_quick_item ? ' · Quick POS' : ''}
                                {p.is_visible === 0 ? ' · Hidden Online' : ''}
                                {p.is_available === 0 ? ' · Order Paused' : ''}
                              </p>
                              {p.expiry_date && (
                                <p className={`text-[10px] font-mono ${isExpiringSoon(p.expiry_date) ? 'text-red-700 font-medium' : 'text-slate-400'}`}>
                                  Exp: {p.expiry_date}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <p className="font-mono text-slate-800">{p.barcode || '—'}</p>
                          <p className="text-[11px] text-slate-400">
                            {p.product_code}
                            {p.barcode_format ? ` · ${p.barcode_format}` : ''}
                            {p.rack_number ? ` · Rack ${p.rack_number}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                          {p.category}
                          {p.subcategory && <span className="text-slate-400"> / {p.subcategory}</span>}
                        </td>
                        {canViewFinancials && (
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {formatINR(p.buying_price)}
                          </td>
                        )}
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          <div>
                            {formatINR(p.selling_price)}/{p.unit}
                            {p.original_price && p.original_price > p.selling_price && (
                              <span className="ml-1.5 text-[10px] text-slate-400 line-through">
                                {formatINR(p.original_price)}
                              </span>
                            )}
                          </div>
                          {Boolean(p.offer_active) && (
                            <div className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#F5EDD6] text-[#8C6518] border border-[#D5A642]/50 text-[10px] font-sans font-semibold">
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
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          <div>{formatINR(p.wholesale_price)}</div>
                          <div className="text-[10px] text-slate-400">≥ {p.wholesale_min_qty} {p.unit}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="font-mono tabular-nums font-semibold text-slate-900">
                            {formatNumberIN(p.stock_quantity, 2)} {p.unit}
                          </div>
                          <StatusText status={p.is_available === 0 ? 'Inactive' : out ? 'Out of Stock' : low ? 'Low Stock' : 'Active'} />
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {allowPrint && (
                              <button
                                type="button"
                                onClick={() => setBarcodeProduct(p)}
                                title="View / Print barcode label"
                                className="p-1.5 text-slate-500 hover:text-[#252B27] hover:bg-[#FAF8F0] rounded-md"
                              >
                                <Barcode className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {allowManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(p)}
                                  title="Edit product"
                                  className="p-1.5 text-slate-500 hover:text-[#174D35] hover:bg-[#F5EDD6]/60 rounded-md"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmArchiveProduct(p)}
                                  title="Archive product"
                                  className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
            </div>
          )}
        </div>
      ) : (
        /* COMBO OFFERS TAB */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {combos.length === 0 ? (
            <div className="md:col-span-2 xl:col-span-3 bg-white border border-[#E6E2D3] rounded-xl">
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
                      className="h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
                    >
                      Create First Combo
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            combos.map((c) => (
              <div key={c.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <SafeImage
                  src={c.image_url}
                  alt={c.name}
                  fallbackLabel={c.name}
                  className="w-full h-36 object-cover border-b border-slate-200"
                />
                <div className="p-4 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{c.name}</h3>
                      {c.tamil_name && <p className="text-xs text-slate-500">{c.tamil_name}</p>}
                    </div>
                    {allowManage && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCombo(c)}
                        className="p-1 text-slate-400 hover:text-red-700 rounded"
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {c.description && <p className="text-xs text-slate-600 mt-1">{c.description}</p>}

                  <div className="mt-3 pt-3 border-t border-slate-100 space-y-1 text-xs flex-1">
                    <p className="text-[11px] font-medium text-slate-500">Ingredients deducted on sale:</p>
                    {c.items.map((ing: ComboIngredient, idx: number) => (
                      <div key={idx} className="flex justify-between text-slate-700">
                        <span className="truncate pr-2">{ing.english_name}</span>
                        <span className="font-mono tabular-nums text-slate-500 shrink-0">
                          {formatNumberIN(ing.quantity, 3)} {ing.unit}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <span className="text-base font-bold font-mono tabular-nums text-slate-900">
                        {formatINR(c.selling_price)}
                      </span>
                      {c.regular_total > c.selling_price && (
                        <span className="ml-2 text-slate-400 line-through font-mono tabular-nums">
                          {formatINR(c.regular_total)}
                        </span>
                      )}
                    </div>
                    <span className={`font-mono tabular-nums font-medium ${c.available_stock > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {c.available_stock > 0 ? `${c.available_stock} buildable` : 'Insufficient stock'}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ADD / EDIT PRODUCT MODAL */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Product · ${editing.product_code}` : 'Add New Product'}
        subtitle="Saved directly to the live store database"
        size="lg"
      >
        <form id="product-form" onSubmit={handleSaveProduct} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">English Name *</label>
              <input
                type="text"
                required
                value={form.english_name}
                onChange={(e) => setForm({ ...form, english_name: e.target.value })}
                placeholder="e.g., Ponni Raw Rice"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tamil Name (தமிழ் பெயர்)</label>
              <input
                type="text"
                value={form.tamil_name}
                onChange={(e) => setForm({ ...form, tamil_name: e.target.value })}
                placeholder="e.g., பொன்னி பச்சரிசி"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Barcode Format</label>
              <select
                value={form.barcode_format}
                onChange={(e) => setForm({ ...form, barcode_format: e.target.value as BarcodeFormat })}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="CODE128">CODE128</option>
                <option value="EAN13">EAN-13 (13 Digits)</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Barcode (Scan USB or Generate)</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={form.barcode}
                  onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                  placeholder={form.barcode_format === 'EAN13' ? '13-digit EAN-13' : 'Optional for loose items'}
                  className="flex-1 h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
                />
                <button
                  type="button"
                  onClick={() => setScannerMode('form')}
                  className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
                  title="Scan barcode via camera"
                >
                  <Camera className="w-3.5 h-3.5 text-[#174D35]" />
                </button>
                <button
                  type="button"
                  onClick={handleGenerateBarcode}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  Generate
                </button>
              </div>
              {barcodeValidation && (
                <div className={`mt-1 flex items-center gap-1 text-[11px] ${barcodeValidation.valid ? 'text-emerald-700' : 'text-red-700'}`}>
                  {barcodeValidation.valid ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
                  <span>{barcodeValidation.valid ? `${form.barcode_format} verified` : barcodeValidation.reason}</span>
                </div>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rack Number</label>
              <input
                type="text"
                value={form.rack_number}
                onChange={(e) => setForm({ ...form, rack_number: e.target.value })}
                placeholder="e.g., A-2"
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
          </div>

          {form.barcode.trim() && barcodeValidation?.valid && (
            <div className="flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 py-2">
              <BarcodeDisplay value={form.barcode.trim()} format={form.barcode_format} height={36} />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300 bg-white"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Subcategory</label>
              <input
                type="text"
                value={form.subcategory}
                onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                placeholder="e.g., Rice & Grains"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Brand</label>
              <input
                type="text"
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                placeholder="e.g., Aashirvaad"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Size / Pack</label>
              <input
                type="text"
                value={form.product_size}
                onChange={(e) => setForm({ ...form, product_size: e.target.value })}
                placeholder="e.g., 1 kg, 500 ml"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Unit *</label>
              <select
                value={form.unit}
                onChange={(e) =>
                  setForm({
                    ...form,
                    unit: e.target.value,
                    is_weight_based: e.target.value === 'kg' || e.target.value === 'g' ? true : form.is_weight_based,
                  })
                }
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300 bg-white"
              >
                {units.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Buying Price (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.buying_price}
                onChange={(e) => setForm({ ...form, buying_price: e.target.value })}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Selling Price (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.selling_price}
                onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Wholesale Price (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.wholesale_price}
                onChange={(e) => setForm({ ...form, wholesale_price: e.target.value })}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Wholesale Min Qty</label>
              <input
                type="number"
                step="1"
                min="1"
                value={form.wholesale_min_qty}
                onChange={(e) => setForm({ ...form, wholesale_min_qty: e.target.value })}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Special Price (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.special_price}
                onChange={(e) => setForm({ ...form, special_price: e.target.value })}
                placeholder="Optional"
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Stock Qty *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.stock_quantity}
                onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Min Alert At</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={form.low_stock_threshold}
                onChange={(e) => setForm({ ...form, low_stock_threshold: e.target.value })}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Max Stock</label>
              <input
                type="number"
                step="1"
                min="0"
                value={form.max_stock}
                onChange={(e) => setForm({ ...form, max_stock: e.target.value })}
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expiry Date</label>
              <input
                type="date"
                value={form.expiry_date}
                onChange={(e) => setForm({ ...form, expiry_date: e.target.value })}
                className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier</label>
              <input
                type="text"
                value={form.supplier_name}
                onChange={(e) => setForm({ ...form, supplier_name: e.target.value })}
                placeholder="Supplier / distributor name"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Product Image (Upload)</label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap">
                  <ImagePlus className="w-3.5 h-3.5" />
                  {uploadingImg ? 'Uploading...' : 'Upload Photo'}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, 'product')} />
                </label>
                {form.image_url && (
                  <SafeImage src={form.image_url} alt="Preview" className="w-9 h-9 rounded-md object-cover border border-slate-200" />
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_weight_based}
                onChange={(e) => setForm({ ...form, is_weight_based: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              Weight-based pricing in POS (100g–1kg, ₹10/₹20/₹30)
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_quick_item}
                onChange={(e) => setForm({ ...form, is_quick_item: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              Pin as Quick Product button in POS
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_visible}
                onChange={(e) => setForm({ ...form, is_visible: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              Visible in Customer Online Storefront
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_available}
                onChange={(e) => setForm({ ...form, is_available: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              Available for online ordering
            </label>
          </div>

          {/* Product-Level Offer & Promotion Pricing */}
          <div className="rounded-xl border border-[#D5A642]/50 bg-[#F5EDD6]/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-[#174D35]" />
                <div>
                  <p className="text-xs font-semibold text-[#252B27]">Offer &amp; Promotion Pricing</p>
                  <p className="text-[11px] text-[#5A635C]">Show MRP strikethrough, BOGO deals, or quantity discounts across Storefront &amp; POS</p>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#174D35] cursor-pointer">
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
                  className="rounded border-[#E6E2D3] accent-[#174D35]"
                />
                Enable Product Offer
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Original MRP (₹, for strikethrough)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.original_price}
                  onChange={(e) => setForm({ ...form, original_price: e.target.value })}
                  placeholder="Optional MRP > Selling Price"
                  className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Offer Rule Type</label>
                <select
                  value={form.offer_type}
                  onChange={(e) => setForm({ ...form, offer_type: e.target.value as ProductOfferType })}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="none">None (MRP Display Only)</option>
                  <option value="percentage">Percentage Off (%)</option>
                  <option value="flat">Flat Discount (₹ per unit)</option>
                  <option value="bogo">Buy X Get Y Free (BOGO)</option>
                  <option value="quantity_tier">Quantity Tier Discount (%)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Custom Badge Label</label>
                <input
                  type="text"
                  maxLength={60}
                  value={form.offer_badge}
                  onChange={(e) => setForm({ ...form, offer_badge: e.target.value })}
                  placeholder="e.g., 15% OFF, BUY 2 GET 1"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                />
              </div>
            </div>

            {(form.offer_active || form.offer_type !== 'none') && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {form.offer_type !== 'bogo' ? (
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        {form.offer_type === 'flat' ? 'Discount (₹)' : 'Discount (%)'}
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        value={form.offer_value}
                        onChange={(e) => setForm({ ...form, offer_value: e.target.value })}
                        className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Buy Qty</label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={form.offer_buy_qty}
                          onChange={(e) => setForm({ ...form, offer_buy_qty: e.target.value })}
                          className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-1">Get Free Qty</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={form.offer_get_qty}
                          onChange={(e) => setForm({ ...form, offer_get_qty: e.target.value })}
                          className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Min Qty</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={form.offer_min_qty}
                      onChange={(e) => setForm({ ...form, offer_min_qty: e.target.value })}
                      className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Max Qty (0 = unlimited)</label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={form.offer_max_qty}
                      onChange={(e) => setForm({ ...form, offer_max_qty: e.target.value })}
                      className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Offer Start Date</label>
                    <input
                      type="date"
                      value={form.offer_start_at}
                      onChange={(e) => setForm({ ...form, offer_start_at: e.target.value })}
                      className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Offer End Date</label>
                    <input
                      type="date"
                      value={form.offer_end_at}
                      onChange={(e) => setForm({ ...form, offer_end_at: e.target.value })}
                      className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Offer Note / Description</label>
                    <input
                      type="text"
                      maxLength={240}
                      value={form.offer_description}
                      onChange={(e) => setForm({ ...form, offer_description: e.target.value })}
                      placeholder="Short promo line for shoppers"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Product'}
            </button>
          </div>
        </form>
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
              className="h-9 px-3.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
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
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" />
                Open A4 Sheet / PDF
              </button>
            )}
          </>
        }
      >
        {barcodeProduct && (
          <div className="border border-slate-200 rounded-lg p-5 text-center space-y-1 bg-white">
            <p className="text-[11px] font-bold tracking-wide text-slate-700">{settings?.store_name || 'DHANAM STORES'}</p>
            <p className="text-sm font-semibold text-slate-900">{barcodeProduct.english_name}</p>
            {barcodeProduct.tamil_name && <p className="text-xs text-slate-500">{barcodeProduct.tamil_name}</p>}
            <div className="py-2 flex justify-center">
              <BarcodeDisplay
                value={barcodeProduct.barcode || barcodeProduct.product_code}
                format={barcodeProduct.barcode_format || detectBarcodeFormat(barcodeProduct.barcode || barcodeProduct.product_code)}
              />
            </div>
            <p className="text-sm font-mono font-bold text-slate-900">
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
          products={products}
          initialProductIds={sheetInitialIds}
          settings={settings}
          onNotify={(msg, tone) => notify(msg, tone || 'info')}
        />
      )}

      {/* BULK EXCEL IMPORT MODAL */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Bulk Excel Product Import"
        subtitle="Supports .xlsx, .xls, and .csv with automatic duplicate detection and validation preview"
        size="xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs">
            <div>
              <p className="font-medium text-slate-900">Required / Supported Columns</p>
              <p className="text-slate-500 mt-0.5">
                Product Name · Tamil Name · Barcode · Category · Buying Price · Selling Price · Wholesale Price · Quantity · Unit · Rack Number
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-medium text-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                Download Template
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white font-medium"
              >
                <Upload className="w-3.5 h-3.5" />
                Select Excel File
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
            <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
              Imported <strong>{importResult.imported_count}</strong> product(s). Skipped{' '}
              <strong>{importResult.error_count}</strong> duplicate/invalid row(s).
            </div>
          )}

          {previewRows.length > 0 && (
            <>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>
                  Preview: <strong className="text-slate-900">{previewRows.length}</strong> rows ·{' '}
                  <strong className="text-emerald-700">{previewRows.filter((r) => !r.issue).length} ready</strong> ·{' '}
                  <strong className="text-red-700">{previewRows.filter((r) => r.issue).length} issues</strong>
                </span>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={importing || previewRows.filter((r) => !r.issue).length === 0}
                  className="h-8 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] disabled:opacity-50 text-white font-medium"
                >
                  {importing ? 'Importing...' : `Import ${previewRows.filter((r) => !r.issue).length} Valid Row(s)`}
                </button>
              </div>
              <div className="max-h-72 overflow-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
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
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.map((r) => (
                      <tr key={r.rowNum} className={r.issue ? 'bg-red-50/50' : ''}>
                        <td className="px-3 py-2 font-mono text-slate-500">{r.rowNum}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">{r.english_name || '(blank)'}</td>
                        <td className="px-3 py-2 text-slate-600">{r.tamil_name || '—'}</td>
                        <td className="px-3 py-2 font-mono text-slate-600">{r.barcode || '—'}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          ₹{r.buying_price} / ₹{r.selling_price}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {r.stock_quantity} {r.unit}
                        </td>
                        <td className="px-3 py-2">
                          {r.issue ? (
                            <span className="text-red-700 font-medium">{r.issue}</span>
                          ) : (
                            <span className="text-emerald-700 font-medium">Ready</span>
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
              <label className="block text-xs font-medium text-slate-700 mb-1">Combo Name *</label>
              <input
                type="text"
                required
                value={comboName}
                onChange={(e) => setComboName(e.target.value)}
                placeholder="e.g., Fish Fry Combo"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tamil Name</label>
              <input
                type="text"
                value={comboTamil}
                onChange={(e) => setComboTamil(e.target.value)}
                placeholder="e.g., மீன் வறுவல் காம்போ"
                className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Combo Selling Price (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={comboPrice}
                onChange={(e) => setComboPrice(e.target.value)}
                placeholder="Discounted combo price"
                className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Regular ingredient total: <span className="font-mono font-medium">{formatINR(comboRegularTotal)}</span>
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Combo Image</label>
              <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer">
                <ImagePlus className="w-3.5 h-3.5" />
                {uploadingImg ? 'Uploading...' : comboImage ? 'Change Photo' : 'Upload Photo'}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, 'combo')} />
              </label>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-slate-700">Ingredients *</label>
              <button
                type="button"
                onClick={() =>
                  products[0] && setComboItems((prev) => [...prev, { product_id: products[0].id, quantity: 1 }])
                }
                className="text-xs font-medium text-[#174D35] hover:underline"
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
                    className="flex-1 h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white"
                  >
                    {products.map((p) => (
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
                    className="w-24 h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300"
                    aria-label="Ingredient quantity"
                  />
                  <button
                    type="button"
                    onClick={() => setComboItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-slate-400 hover:text-red-700"
                    aria-label="Remove ingredient"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setComboOpen(false)}
              className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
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
        title="Archive Product"
        message={
          confirmArchiveProduct
            ? `Archive "${confirmArchiveProduct.english_name}"? It will be hidden from active inventory and POS while preserving all historical invoices.`
            : ''
        }
        confirmLabel="Archive Product"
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
    </div>
  );
}
