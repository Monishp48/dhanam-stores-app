import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  Search,
  ScanBarcode,
  Mic,
  MicOff,
  Plus,
  Minus,
  Trash2,
  UserPlus,
  PauseCircle,
  PlayCircle,
  Banknote,
  QrCode,
  BookOpen,
  CheckCircle2,
  Scale,
  RotateCcw,
  Keyboard,
  Layers,
  Camera,
  AlertCircle,
  Copy,
  Tag,
  Printer,
  Volume2,
  VolumeX,
  Maximize2,
  LayoutGrid,
  Barcode,
} from 'lucide-react';
import type {
  Combo,
  CustomerRecord,
  HeldBill,
  OrderRecord,
  PaymentMethod,
  PosCartItem,
  PosTransferItem,
  PricingCalculationResult,
  PricingTier,
  Product,
  ProductVariant,
  StoreSettings,
} from '../types';
import {
  apiFetch,
  buildUpiUri,
  formatINR,
  formatNumberIN,
  isMissingEndpointError,
  parseVoiceProductQuery,
  type ParsedVoiceCommand,
} from '../lib/api';
import { lookupProductByBarcode, normalizeScannedBarcode } from '../lib/barcodeLookup';
import { STORE_ASSETS } from '../lib/assets';
import { ConfirmModal, EmptyState, Modal, SafeImage, useToast } from '../components/UiPrimitives';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import { InvoiceModal } from '../components/InvoiceModal';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { BarcodeSheetModal } from '../components/BarcodeSheetModal';
import {
  isScannerSoundEnabled,
  playBarcodeErrorSound,
  playBarcodeScanSound,
  playBillCompleteSound,
  setScannerSoundEnabled,
} from '../lib/sound';

interface PosBillingProps {
  settings: StoreSettings | null;
  cashierName?: string;
  canBarcode: boolean;
  canCreateBills?: boolean;
  canApplyDiscounts?: boolean;
  canManageProducts?: boolean;
  canPrint?: boolean;
  pendingCalculatorItem?: PosTransferItem | null;
  onConsumeCalculatorItem?: () => void;
  onNavigateToProducts?: () => void;
}

function computeUnitPrice(item: PosCartItem, qty: number, mode: PricingTier, specialDiscPct: number): number {
  if (item.custom_price_override !== undefined && Number.isFinite(item.custom_price_override) && item.custom_price_override > 0) {
    return item.custom_price_override;
  }
  if (mode === 'special') {
    if (item.special_price && item.special_price > 0) return item.special_price;
    if (specialDiscPct > 0) return Number((item.retail_price * (1 - Math.min(specialDiscPct, 50) / 100)).toFixed(2));
    return item.wholesale_price > 0 ? Math.min(item.retail_price, item.wholesale_price) : item.retail_price;
  }
  if (mode === 'wholesale' && item.wholesale_price > 0) return item.wholesale_price;
  if (item.wholesale_price > 0 && item.wholesale_min_qty > 0 && qty >= item.wholesale_min_qty) {
    return item.wholesale_price;
  }
  return item.retail_price;
}

const WEIGHT_PRESETS = [
  { label: '100g', qtyKg: 0.1 },
  { label: '250g', qtyKg: 0.25 },
  { label: '500g', qtyKg: 0.5 },
  { label: '750g', qtyKg: 0.75 },
  { label: '1kg', qtyKg: 1 },
];

const RUPEE_PRESETS = [10, 20, 30];

export function PosBilling({
  settings,
  cashierName = 'POS Counter',
  canBarcode,
  canCreateBills = true,
  canApplyDiscounts = true,
  canManageProducts = false,
  canPrint = true,
  pendingCalculatorItem = null,
  onConsumeCalculatorItem,
  onNavigateToProducts,
}: PosBillingProps) {
  const { notify } = useToast();

  // Catalog data
  const [products, setProducts] = useState<Product[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [loading, setLoading] = useState(true);

  // Left panel filters
  const [catalogMode, setCatalogMode] = useState<'products' | 'quick' | 'combos'>('products');
  const [search, setSearch] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [category, setCategory] = useState('All');

  // Voice recognition state (Web Speech API — Tamil & English)
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'ta-IN'>('en-IN');
  const [listening, setListening] = useState(false);
  const [voiceParsed, setVoiceParsed] = useState<ParsedVoiceCommand | null>(null);
  const recognitionRef = useRef<any>(null);

  // Current bill state (active cart & reserved bill # persisted in sessionStorage)
  const [billKey, setBillKey] = useState<string>(() => crypto.randomUUID());
  const [reservedBillNumber, setReservedBillNumber] = useState<string>(() => {
    try {
      return sessionStorage.getItem('dhanam_pos_bill_no_v1') || '';
    } catch {
      return '';
    }
  });
  const [startingNewBill, setStartingNewBill] = useState(false);
  const [newBillConfirmOpen, setNewBillConfirmOpen] = useState(false);
  const [scanStatus, setScanStatus] = useState<'ready' | 'scanning' | 'matched' | 'error'>('ready');
  const [istNow, setIstNow] = useState<string>(() =>
    new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  );
  const [cart, setCart] = useState<PosCartItem[]>(() => {
    try {
      const saved = sessionStorage.getItem('dhanam_pos_cart_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage restrictions
    }
    return [];
  });
  const [pricingMode, setPricingMode] = useState<PricingTier>('retail');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null);
  const [discountAmount, setDiscountAmount] = useState<string>('0');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [pricingResult, setPricingResult] = useState<PricingCalculationResult | null>(null);
  const [pricingLoading, setPricingLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [soundboxVerified, setSoundboxVerified] = useState(false);
  const [cashTendered, setCashTendered] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [splitUpi, setSplitUpi] = useState('');
  const [splitUpiRef, setSplitUpiRef] = useState('');
  const [splitCredit, setSplitCredit] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [creditDueDate, setCreditDueDate] = useState('');
  const [billNotes, setBillNotes] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);

  // Modals
  const [weightProduct, setWeightProduct] = useState<Product | null>(null);
  const [variantPickerProduct, setVariantPickerProduct] = useState<Product | null>(null);
  const [variantPickerQty, setVariantPickerQty] = useState<number>(1);
  const [assignBarcodeModal, setAssignBarcodeModal] = useState<{
    code: string;
    search: string;
    selectedProduct: Product | null;
    selectedVariantId: number | null;
    saving: boolean;
  } | null>(null);
  const [customGrams, setCustomGrams] = useState('');
  const [customRupees, setCustomRupees] = useState('');
  const [customerModal, setCustomerModal] = useState(false);
  const [custSearch, setCustSearch] = useState('');
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustMobile, setQuickCustMobile] = useState('');
  const [heldModal, setHeldModal] = useState(false);
  const [discardHeldTarget, setDiscardHeldTarget] = useState<HeldBill | null>(null);
  const [discardingHeld, setDiscardingHeld] = useState(false);
  const [lastScannedProduct, setLastScannedProduct] = useState<Product | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<{ code: string; message: string; reason?: string } | null>(null);
  const [quickRegOpen, setQuickRegOpen] = useState(false);
  const [quickRegSaving, setQuickRegSaving] = useState(false);
  const [quickRegForm, setQuickRegForm] = useState({
    english_name: '',
    tamil_name: '',
    barcode: '',
    category: 'Grocery',
    unit: 'pcs',
    buying_price: '',
    selling_price: '',
    stock_quantity: '25',
    is_weight_based: false,
  });
  const [cameraScanOpen, setCameraScanOpen] = useState(false);
  const [qrModal, setQrModal] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<OrderRecord | null>(null);
  const [draftPrintOrder, setDraftPrintOrder] = useState<OrderRecord | null>(null);
  const [viewMode, setViewMode] = useState<'split' | 'full_bill'>('split');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isScannerSoundEnabled());
  const [barcodeSheetOpen, setBarcodeSheetOpen] = useState(false);

  // Input refs & USB HID burst buffer + rapid scan queue
  const searchRef = useRef<HTMLInputElement | null>(null);
  const barcodeRef = useRef<HTMLInputElement | null>(null);
  const discountRef = useRef<HTMLInputElement | null>(null);
  const hidBufferRef = useRef<{ chars: string; lastTs: number }>({ chars: '', lastTs: 0 });
  const lastScanToastRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const scanChainRef = useRef<Promise<void>>(Promise.resolve());

  const loadPosData = useCallback(async () => {
    try {
      const [pRes, cRes, cuRes, hRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/api/products'),
        apiFetch<{ combos: Combo[] }>('/api/combos'),
        apiFetch<{ customers: CustomerRecord[] }>('/api/customers/pos-lookup'),
        apiFetch<{ held_bills: HeldBill[] }>('/api/pos/held-bills'),
      ]);
      setProducts(pRes.products || []);
      setCombos(cRes.combos || []);
      setCustomers(cuRes.customers || []);
      setHeldBills(hRes.held_bills || []);
    } catch (err: any) {
      notify(err.message || 'Could not load POS data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadPosData();
  }, [loadPosData]);

  useEffect(() => {
    try {
      if (cart.length > 0) {
        sessionStorage.setItem('dhanam_pos_cart_v1', JSON.stringify(cart));
      } else {
        sessionStorage.removeItem('dhanam_pos_cart_v1');
      }
    } catch {
      // ignore storage restrictions
    }
  }, [cart]);

  useEffect(() => {
    try {
      if (reservedBillNumber) {
        sessionStorage.setItem('dhanam_pos_bill_no_v1', reservedBillNumber);
      } else {
        sessionStorage.removeItem('dhanam_pos_bill_no_v1');
      }
    } catch {
      // ignore
    }
  }, [reservedBillNumber]);

  useEffect(() => {
    const id = setInterval(() => {
      setIstNow(
        new Date().toLocaleString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        })
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const focusBarcodeSoon = useCallback(() => {
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        barcodeRef.current?.focus();
      }, 20);
    });
  }, []);

  // Keep selected paymentMethod aligned with store payment settings
  useEffect(() => {
    if (!settings) return;
    if (paymentMethod === 'cash' && !settings.payment_cash_enabled) {
      setPaymentMethod(settings.payment_paytm_enabled ? 'paytm_upi' : 'credit');
    } else if (paymentMethod === 'paytm_upi' && !settings.payment_paytm_enabled) {
      setPaymentMethod(settings.payment_cash_enabled ? 'cash' : 'credit');
    }
  }, [settings, paymentMethod]);

  // Recalculate unit prices when pricingMode or customer changes
  useEffect(() => {
    const discPct = selectedCustomer?.special_discount_pct || 0;
    setCart((prev) =>
      prev.map((item) =>
        item.item_type === 'product'
          ? { ...item, unit_price: computeUnitPrice(item, item.quantity, pricingMode, discPct) }
          : item
      )
    );
  }, [pricingMode, selectedCustomer]);

  const categories = useMemo(() => {
    const base = settings?.categories?.length ? settings.categories : Array.from(new Set(products.map((p) => p.category)));
    return ['All', ...base];
  }, [settings, products]);

  const visibleProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (catalogMode === 'quick' && !p.is_quick_item) return false;
      if (category !== 'All' && p.category !== category) return false;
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
        (p.brand || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q)
      );
    });
  }, [products, search, category, catalogMode]);

  const addProductToCart = useCallback(
    (
      p: Product,
      qty = 1,
      weightLabel = '',
      forceCustomKey = false,
      customPriceOverride?: number,
      variant?: ProductVariant | null,
      scannedBarcode = ''
    ) => {
      const stockCap = variant ? Number(variant.stock_quantity ?? 0) : Number(p.stock_quantity ?? 0);
      const unitLbl = variant?.unit || p.unit;
      const displayLabel = variant ? `${p.english_name} (${variant.label})` : p.english_name;
      const rawRetail = variant
        ? variant.selling_price
        : Number(p.price_pending) === 1
        ? null
        : p.selling_price;
      const retailPrice = rawRetail !== null && rawRetail !== undefined ? Number(rawRetail) : 0;
      const effectivePrice =
        customPriceOverride !== undefined && Number.isFinite(customPriceOverride) && customPriceOverride > 0
          ? customPriceOverride
          : retailPrice;

      if (effectivePrice <= 0) {
        notify(`Price pending for "${displayLabel}". Set selling price in Products first.`, 'error');
        return;
      }
      if (stockCap <= 0) {
        notify(`"${displayLabel}" is out of stock.`, 'error');
        return;
      }
      const discPct = selectedCustomer?.special_discount_pct || 0;
      const wholesalePrice = variant ? Number(variant.wholesale_price ?? retailPrice) : Number(p.wholesale_price || retailPrice);
      const key = forceCustomKey
        ? `p-${p.id}-${variant?.id || 'base'}-${weightLabel}-${Date.now()}`
        : variant
        ? `p-${p.id}-v-${variant.id}`
        : `p-${p.id}`;

      setCart((prev) => {
        const existingIdx = prev.findIndex((i) => i.key === key);
        if (existingIdx >= 0) {
          const cur = prev[existingIdx];
          const nextQty = Number((cur.quantity + qty).toFixed(4));
          if (nextQty > stockCap + 0.0001) {
            notify(`Only ${stockCap} ${unitLbl} of "${displayLabel}" available.`, 'error');
            return prev;
          }
          const updated = {
            ...cur,
            quantity: nextQty,
            unit_price: computeUnitPrice(cur, nextQty, pricingMode, discPct),
          };
          return prev.map((it, i) => (i === existingIdx ? updated : it));
        }
        if (qty > stockCap + 0.0001) {
          notify(`Only ${stockCap} ${unitLbl} of "${displayLabel}" available.`, 'error');
          return prev;
        }
        const draft: PosCartItem = {
          key,
          item_type: 'product',
          product_id: p.id,
          variant_id: variant ? variant.id : null,
          variant_label: variant ? variant.label : weightLabel,
          barcode_scanned: scannedBarcode || variant?.barcode || p.barcode || '',
          category: p.category,
          image_url: p.image_url || '',
          name: displayLabel,
          tamil_name: p.tamil_name || '',
          unit: unitLbl,
          quantity: Number(qty.toFixed(4)),
          retail_price: retailPrice,
          wholesale_price: wholesalePrice,
          wholesale_min_qty: p.wholesale_min_qty,
          special_price: p.special_price,
          unit_price: retailPrice,
          max_stock: stockCap,
          discount_amount: 0,
          weight_label: weightLabel || (variant ? variant.label : ''),
          is_weight_based: Boolean(p.is_weight_based),
          custom_price_override: customPriceOverride,
        };
        draft.unit_price = computeUnitPrice(draft, draft.quantity, pricingMode, discPct);
        return [...prev, draft];
      });
    },
    [notify, pricingMode, selectedCustomer]
  );

  // Consume item sent from Smart Weight & Price Calculator into active POS bill
  useEffect(() => {
    if (!pendingCalculatorItem) return;
    addProductToCart(
      pendingCalculatorItem.product,
      pendingCalculatorItem.quantity,
      pendingCalculatorItem.weight_label,
      true,
      pendingCalculatorItem.custom_price_override
    );
    onConsumeCalculatorItem?.();
  }, [pendingCalculatorItem, addProductToCart, onConsumeCalculatorItem]);

  const handleProductClick = (p: Product) => {
    const activeVariants = (p.variants || []).filter((v) => v.is_active !== 0);
    if (activeVariants.length > 1) {
      setVariantPickerQty(1);
      setVariantPickerProduct(p);
      return;
    }
    const singleVariant = activeVariants.length === 1 ? activeVariants[0] : null;
    const stockCap = singleVariant ? Number(singleVariant.stock_quantity ?? 0) : Number(p.stock_quantity ?? 0);
    if (stockCap <= 0) {
      playBarcodeErrorSound();
      notify(`"${p.english_name}" is out of stock.`, 'error');
      return;
    }
    if (p.is_weight_based || p.unit === 'kg') {
      setWeightProduct(p);
      setCustomGrams('');
      setCustomRupees('');
    } else {
      addProductToCart(p, 1, '', false, undefined, singleVariant);
      playBarcodeScanSound();
      setLastScannedProduct(p);
      setViewMode('full_bill');
    }
  };

  const addComboToCart = (c: Combo) => {
    if (c.available_stock <= 0) {
      notify(`Insufficient ingredient stock to sell "${c.name}".`, 'error');
      return;
    }
    const key = `c-${c.id}`;
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.key === key);
      if (idx >= 0) {
        const nextQty = prev[idx].quantity + 1;
        if (nextQty > c.available_stock) {
          notify(`Only ${c.available_stock} "${c.name}" pack(s) buildable from current stock.`, 'error');
          return prev;
        }
        return prev.map((x, i) => (i === idx ? { ...x, quantity: nextQty } : x));
      }
      return [
        ...prev,
        {
          key,
          item_type: 'combo',
          combo_id: c.id,
          name: c.name,
          tamil_name: c.tamil_name || '',
          unit: 'combo',
          quantity: 1,
          retail_price: c.selling_price,
          wholesale_price: c.selling_price,
          wholesale_min_qty: 9999,
          special_price: null,
          unit_price: c.selling_price,
          max_stock: c.available_stock,
          discount_amount: 0,
          weight_label: '',
          is_weight_based: false,
        },
      ];
    });
  };

  const liveBarcodeMatch = useMemo(() => {
    const code = barcodeInput.trim().toLowerCase();
    if (!code) return null;
    return (
      products.find(
        (p) => (p.barcode || '').toLowerCase() === code || p.product_code.toLowerCase() === code
      ) || null
    );
  }, [barcodeInput, products]);

  // Unified barcode resolution path (Camera + Brontix X2 USB HID + manual entry) with rapid-scan queue
  const processScannedBarcode = useCallback(
    async (rawCode: string) => {
      if (!canBarcode) {
        notify('Barcode scanning permission is disabled for your account.', 'error');
        return;
      }
      const code = normalizeScannedBarcode(rawCode);
      if (!code) {
        focusBarcodeSoon();
        return;
      }

      const now = Date.now();
      if (lastScanToastRef.current.code === code && now - lastScanToastRef.current.at < 260) {
        focusBarcodeSoon();
        return;
      }
      lastScanToastRef.current = { code, at: now };

      const run = async () => {
        setScanStatus('scanning');
        try {
          const result = await lookupProductByBarcode(code, products);
          if (result.found && result.product) {
            setUnknownBarcode(null);
            setLastScannedProduct(result.product);
            const matchedVariant = result.variant || null;
            addProductToCart(result.product, 1, '', false, undefined, matchedVariant, code);
            playBarcodeScanSound();
            setScanStatus('matched');
            setViewMode('full_bill');
            notify(
              matchedVariant
                ? `Scanned: ${result.product.english_name} (${matchedVariant.label})`
                : `Scanned: ${result.product.english_name}`,
              'success'
            );
            window.setTimeout(() => setScanStatus('ready'), 900);
          } else {
            setLastScannedProduct(null);
            playBarcodeErrorSound();
            setScanStatus('error');
            setUnknownBarcode({
              code: result.code || code,
              reason: result.reason,
              message: result.message || `Barcode "${code}" not found.`,
            });
            notify(result.message || `Barcode "${code}" not found.`, 'error');
            window.setTimeout(() => setScanStatus('ready'), 1600);
          }
        } finally {
          focusBarcodeSoon();
        }
      };

      scanChainRef.current = scanChainRef.current.then(run, run);
      await scanChainRef.current;
    },
    [canBarcode, products, addProductToCart, notify, focusBarcodeSoon]
  );

  // USB Barcode Scanner handler (focused barcode input + Enter)
  const handleBarcodeScan = async (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    setBarcodeInput('');
    await processScannedBarcode(code);
  };

  // Global non-blocking USB HID scanner burst detector (works anywhere in POS even without focusing F3)
  useEffect(() => {
    if (!canBarcode) return;
    const onKeyPress = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab'].includes(e.key)) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      const now = Date.now();
      if (e.key === 'Enter') {
        const buf = hidBufferRef.current.chars;
        const gap = now - hidBufferRef.current.lastTs;
        hidBufferRef.current = { chars: '', lastTs: 0 };
        if (buf.length >= 4 && gap < 150) {
          e.preventDefault();
          processScannedBarcode(buf);
        }
        return;
      }
      if (e.key.length === 1) {
        const gap = now - hidBufferRef.current.lastTs;
        if (gap > 120) {
          hidBufferRef.current = { chars: e.key, lastTs: now };
        } else {
          hidBufferRef.current = { chars: hidBufferRef.current.chars + e.key, lastTs: now };
        }
      }
    };
    window.addEventListener('keydown', onKeyPress);
    return () => window.removeEventListener('keydown', onKeyPress);
  }, [canBarcode, processScannedBarcode]);

  // Tamil / English Voice Billing Search (with manual confirmation)
  const toggleVoiceSearch = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      notify('Speech recognition is not supported in this browser. Try Chrome or Edge on desktop/Android.', 'error');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = voiceLang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      notify('Voice capture stopped. Please allow microphone access and try again.', 'error');
    };
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (!transcript) return;
      const parsed = parseVoiceProductQuery(transcript);
      setVoiceParsed(parsed);
      setSearch(parsed.query);
    };
    recognitionRef.current = rec;
    rec.start();
  };

  const updateItemQty = (key: string, nextQty: number) => {
    const discPct = selectedCustomer?.special_discount_pct || 0;
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((x) => x.key !== key));
      return;
    }
    setCart((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        if (nextQty > item.max_stock + 0.0001) {
          notify(`Max available stock is ${item.max_stock} ${item.unit}.`, 'error');
          return item;
        }
        const q = Number(nextQty.toFixed(3));
        return {
          ...item,
          quantity: q,
          weight_label: item.is_weight_based ? (q < 1 ? `${Math.round(q * 1000)}g` : `${q}kg`) : item.weight_label,
          unit_price: item.item_type === 'product' ? computeUnitPrice(item, q, pricingMode, discPct) : item.unit_price,
        };
      })
    );
  };

  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

  const billCalc = useMemo(() => {
    const maxPct = Number(settings?.max_discount_pct || 50);
    const catDiscounts = settings?.discounts?.category_discounts || {};
    let subtotal = 0;
    let categoryAutoSavings = 0;

    for (const item of cart) {
      const gross = round2(item.unit_price * item.quantity);
      let catAmt = 0;
      if (item.item_type === 'product') {
        const catName =
          item.category || products.find((p) => p.id === item.product_id)?.category || '';
        const catPct = Math.min(maxPct, Math.max(0, Number(catDiscounts[catName] || 0)));
        if (catPct > 0) catAmt = round2(gross * (catPct / 100));
      }
      const lineDisc = Math.min(round2(catAmt + item.discount_amount), round2(gross * (maxPct / 100)));
      categoryAutoSavings = round2(categoryAutoSavings + catAmt);
      subtotal = round2(subtotal + (gross - lineDisc));
    }

    const dCfg = settings?.discounts;
    let autoBillDiscount = 0;
    const autoRules: string[] = [];
    if (categoryAutoSavings > 0) {
      autoRules.push(`Category Discounts (${formatINR(categoryAutoSavings)})`);
    }
    if (dCfg?.global_discount_enabled && Number(dCfg.global_discount_value || 0) > 0) {
      const gAmt =
        dCfg.global_discount_type === 'percentage'
          ? round2(subtotal * (Number(dCfg.global_discount_value) / 100))
          : round2(Number(dCfg.global_discount_value));
      if (gAmt > 0) {
        autoBillDiscount = round2(autoBillDiscount + gAmt);
        autoRules.push(
          dCfg.global_discount_type === 'percentage'
            ? `Store ${dCfg.global_discount_value}%`
            : `Store ₹${dCfg.global_discount_value}`
        );
      }
    }
    if (
      dCfg &&
      Number(dCfg.min_order_discount_value || 0) > 0 &&
      subtotal >= Number(dCfg.min_order_discount_threshold || 0)
    ) {
      const mAmt =
        dCfg.min_order_discount_type === 'percentage'
          ? round2(subtotal * (Number(dCfg.min_order_discount_value) / 100))
          : round2(Number(dCfg.min_order_discount_value));
      if (mAmt > 0) {
        autoBillDiscount = round2(autoBillDiscount + mAmt);
        autoRules.push(`Min ₹${dCfg.min_order_discount_threshold}+`);
      }
    }
    if (pricingMode === 'wholesale' && Number(dCfg?.wholesale_extra_discount_pct || 0) > 0) {
      const wAmt = round2(subtotal * (Number(dCfg?.wholesale_extra_discount_pct || 0) / 100));
      if (wAmt > 0) {
        autoBillDiscount = round2(autoBillDiscount + wAmt);
        autoRules.push(`Wholesale ${dCfg?.wholesale_extra_discount_pct}%`);
      }
    }

    const maxDisc = round2(subtotal * (maxPct / 100));
    const manualDisc = Math.max(0, round2(Number(discountAmount || 0) || 0));
    const effectiveDiscount = Math.min(Math.max(autoBillDiscount, manualDisc), maxDisc);
    const taxableBase = Math.max(0, round2(subtotal - effectiveDiscount));
    const taxAmount = settings?.tax_enabled
      ? round2(taxableBase * (Number(settings.default_tax_pct || 0) / 100))
      : 0;
    const grandTotal = round2(taxableBase + taxAmount);

    return {
      subtotal,
      manualDisc,
      autoBillDiscount: Math.min(autoBillDiscount, maxDisc),
      effectiveDiscount,
      categoryAutoSavings,
      autoRules,
      taxAmount,
      grandTotal,
    };
  }, [cart, products, settings, pricingMode, discountAmount]);

  // Live server-side pricing sync (matches POST /api/pos/checkout and applies product offers, BOGO & coupons)
  useEffect(() => {
    if (cart.length === 0) {
      setPricingResult(null);
      setPricingLoading(false);
      return;
    }
    let cancelled = false;
    setPricingLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<PricingCalculationResult>('/api/pricing/calculate', {
          method: 'POST',
          json: {
            channel: 'pos',
            delivery_type: 'counter',
            customer_id: selectedCustomer?.id ?? null,
            pricing_mode: pricingMode,
            discount_amount: canApplyDiscounts ? billCalc.manualDisc : 0,
            coupon_code: appliedCouponCode || undefined,
            items: cart.map((i) => ({
              item_type: i.item_type,
              product_id: i.product_id,
              variant_id: i.variant_id ?? undefined,
              variant_label: i.variant_label || undefined,
              barcode_scanned: i.barcode_scanned || undefined,
              combo_id: i.combo_id,
              quantity: i.quantity,
              discount_amount: i.discount_amount,
              weight_label: i.weight_label,
              custom_price_override: i.custom_price_override,
            })),
          },
        });
        if (!cancelled) {
          setPricingResult(res);
        }
      } catch {
        if (!cancelled) {
          setPricingResult(null);
        }
      } finally {
        if (!cancelled) setPricingLoading(false);
      }
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cart, selectedCustomer, pricingMode, canApplyDiscounts, billCalc.manualDisc, appliedCouponCode]);

  const subtotal = pricingResult && cart.length > 0 ? pricingResult.subtotal : billCalc.subtotal;
  const parsedDiscount = billCalc.manualDisc;
  const taxAmount = pricingResult && cart.length > 0 ? pricingResult.tax_amount : billCalc.taxAmount;
  const grandTotal = pricingResult && cart.length > 0 ? pricingResult.total_amount : billCalc.grandTotal;

  const splitCashNum = Math.max(0, Number(splitCash || 0) || 0);
  const splitUpiNum = Math.max(0, Number(splitUpi || 0) || 0);
  const splitCreditNum = Math.max(0, Number(splitCredit || 0) || 0);
  const splitAllocatedTotal = Number((splitCashNum + splitUpiNum + splitCreditNum).toFixed(2));
  const splitRemaining = Number(Math.max(0, grandTotal - splitAllocatedTotal).toFixed(2));
  const splitChange = Number(Math.max(0, splitAllocatedTotal - grandTotal).toFixed(2));
  const cashTenderedNum = cashTendered.trim() === '' ? grandTotal : Math.max(0, Number(cashTendered || 0) || 0);
  const cashChangeReturn = Number(Math.max(0, cashTenderedNum - grandTotal).toFixed(2));

  const resetBill = useCallback(() => {
    setCart([]);
    try {
      sessionStorage.removeItem('dhanam_pos_cart_v1');
    } catch {
      // ignore
    }
    setSelectedCustomer(null);
    setPricingMode('retail');
    setDiscountAmount('0');
    setCouponInput('');
    setAppliedCouponCode('');
    setPricingResult(null);
    setPaymentMethod(
      settings?.payment_cash_enabled === false
        ? settings?.payment_paytm_enabled
          ? 'paytm_upi'
          : 'credit'
        : 'cash'
    );
    setPaymentRef('');
    setSoundboxVerified(false);
    setCashTendered('');
    setSplitCash('');
    setSplitUpi('');
    setSplitUpiRef('');
    setSplitCredit('');
    setPaidNow('');
    setCreditDueDate('');
    setBillNotes('');
    setVoiceParsed(null);
    setUnknownBarcode(null);
    setLastScannedProduct(null);
    setBarcodeInput('');
    setReservedBillNumber('');
    try {
      sessionStorage.removeItem('dhanam_pos_bill_no_v1');
    } catch {
      // ignore
    }
    setScanStatus('ready');
    setBillKey(crypto.randomUUID());
  }, [settings]);

  const executeStartNewBill = useCallback(async () => {
    setStartingNewBill(true);
    try {
      resetBill();
      const res = await apiFetch<{ bill_number: string; reserved_at: string; cashier_name: string }>(
        '/api/pos/new-bill',
        { method: 'POST' }
      );
      setReservedBillNumber(res.bill_number);
      setScanStatus('ready');
      setViewMode('full_bill');
      notify(`New bill ${res.bill_number} started — Ready to Scan.`, 'success');
      focusBarcodeSoon();
    } catch (err: any) {
      if (isMissingEndpointError(err)) {
        setScanStatus('ready');
        setViewMode('full_bill');
        notify('New bill started — Ready to Scan.', 'success');
        focusBarcodeSoon();
        return;
      }
      notify(err.message || 'Could not reserve a new bill number.', 'error');
    } finally {
      setStartingNewBill(false);
    }
  }, [resetBill, notify, focusBarcodeSoon]);

  const handleStartNewBillClick = useCallback(() => {
    if (cart.length > 0) {
      setNewBillConfirmOpen(true);
      return;
    }
    void executeStartNewBill();
  }, [cart.length, executeStartNewBill]);

  const handleAssignBarcodeToVariant = async () => {
    if (!assignBarcodeModal || !assignBarcodeModal.selectedProduct || !assignBarcodeModal.selectedVariantId) return;
    setAssignBarcodeModal((m) => (m ? { ...m, saving: true } : m));
    try {
      const res = await apiFetch<{ ok: boolean; message: string; variant: ProductVariant }>(
        `/api/variants/${assignBarcodeModal.selectedVariantId}/assign-barcode`,
        {
          method: 'POST',
          json: {
            barcode: assignBarcodeModal.code,
            barcode_format: /^\d{12,13}$/.test(assignBarcodeModal.code) ? 'EAN13' : 'CODE128',
          },
        }
      );
      notify(res.message || 'Barcode assigned successfully.', 'success');
      const prod = assignBarcodeModal.selectedProduct;
      const code = assignBarcodeModal.code;
      setAssignBarcodeModal(null);
      setUnknownBarcode(null);
      await loadPosData();
      const matchedVar = res.variant;
      addProductToCart(prod, 1, '', false, undefined, matchedVar, code);
      playBarcodeScanSound();
      setLastScannedProduct(prod);
      setViewMode('full_bill');
      focusBarcodeSoon();
    } catch (err: any) {
      playBarcodeErrorSound();
      notify(
        isMissingEndpointError(err)
          ? 'Variant barcode assignment is not yet available on the live server. Edit the main product barcode in Products.'
          : err.message || 'Could not assign barcode.',
        'error'
      );
      setAssignBarcodeModal((m) => (m ? { ...m, saving: false } : m));
    }
  };

  const handleHoldBill = useCallback(async () => {
    if (cart.length === 0) {
      notify('Add items before holding a bill.', 'info');
      return;
    }
    try {
      await apiFetch('/api/pos/held-bills', {
        method: 'POST',
        json: {
          label: selectedCustomer ? selectedCustomer.full_name : `Counter (${cart.length} items)`,
          customer_id: selectedCustomer?.id ?? null,
          customer_name: selectedCustomer?.full_name || 'Walk-in Customer',
          pricing_mode: pricingMode,
          discount_amount: parsedDiscount,
          items: cart,
          notes: billNotes,
        },
      });
      notify('Bill put on hold.', 'success');
      resetBill();
      loadPosData();
    } catch (err: any) {
      notify(err.message || 'Could not hold bill.', 'error');
    }
  }, [cart, selectedCustomer, pricingMode, parsedDiscount, billNotes, notify, resetBill, loadPosData]);

  const handleResumeBill = async (hb: HeldBill) => {
    try {
      await apiFetch(`/api/pos/held-bills/${hb.id}`, { method: 'DELETE' });
      setCart(hb.items || []);
      setPricingMode(hb.pricing_mode || 'retail');
      setDiscountAmount(String(hb.discount_amount || 0));
      setBillNotes(hb.notes || '');
      if (hb.customer_id) {
        const match = customers.find((c) => c.id === hb.customer_id) || null;
        setSelectedCustomer(match);
      } else {
        setSelectedCustomer(null);
      }
      setBillKey(crypto.randomUUID());
      setHeldModal(false);
      await loadPosData();
      notify('Held bill resumed.', 'info');
    } catch (err: any) {
      notify(err.message || 'Could not resume held bill.', 'error');
    }
  };

  const handleDiscardHeldBill = async () => {
    if (!discardHeldTarget) return;
    setDiscardingHeld(true);
    try {
      await apiFetch(`/api/pos/held-bills/${discardHeldTarget.id}`, { method: 'DELETE' });
      setDiscardHeldTarget(null);
      await loadPosData();
      notify('Held bill discarded.', 'info');
    } catch (err: any) {
      notify(err.message || 'Could not discard held bill.', 'error');
    } finally {
      setDiscardingHeld(false);
    }
  };

  const handleCompleteBill = useCallback(async () => {
    if (checkingOut) return;
    if (cart.length === 0) {
      notify('Add at least one item to complete the bill.', 'error');
      return;
    }
    if (paymentMethod === 'credit' && !selectedCustomer) {
      notify('Select or add a customer (F4) for credit ledger billing.', 'error');
      setCustomerModal(true);
      return;
    }
    if (paymentMethod === 'split') {
      if (splitAllocatedTotal + 0.01 < grandTotal) {
        notify(`Split payment is short by ₹${(grandTotal - splitAllocatedTotal).toFixed(2)}.`, 'error');
        return;
      }
      if (splitCreditNum > 0 && !selectedCustomer) {
        notify('Select a customer (F4) before assigning a credit portion.', 'error');
        setCustomerModal(true);
        return;
      }
      if (splitUpiNum + splitCreditNum - 0.01 > grandTotal) {
        notify('UPI + Credit cannot exceed the bill total. Overpayment is allowed only on Cash.', 'error');
        return;
      }
    }
    if (paymentMethod === 'cash' && cashTendered.trim() !== '' && cashTenderedNum + 0.01 < grandTotal) {
      notify('Cash received is less than bill total. Switch to Split or Credit for partial payment.', 'error');
      return;
    }

    const paymentSplits =
      paymentMethod === 'split'
        ? [
            ...(splitCashNum > 0 ? [{ method: 'cash' as const, amount: splitCashNum }] : []),
            ...(splitUpiNum > 0
              ? [{ method: 'paytm_upi' as const, amount: splitUpiNum, reference: splitUpiRef.trim() || paymentRef.trim() }]
              : []),
            ...(splitCreditNum > 0 ? [{ method: 'credit' as const, amount: splitCreditNum }] : []),
          ]
        : undefined;

    setCheckingOut(true);
    try {
      const res = await apiFetch<{ order: OrderRecord; duplicate: boolean }>('/api/pos/checkout', {
        method: 'POST',
        json: {
          idempotency_key: billKey,
          reserved_bill_number: reservedBillNumber || undefined,
          customer_id: selectedCustomer?.id ?? null,
          customer_name: selectedCustomer?.full_name || 'Walk-in Customer',
          customer_mobile: selectedCustomer?.mobile || '',
          delivery_address: selectedCustomer?.address || '',
          delivery_type: 'counter',
          pricing_mode: pricingMode,
          discount_amount: parsedDiscount,
          coupon_code: appliedCouponCode || undefined,
          payment_method: paymentMethod,
          payment_reference: (splitUpiRef.trim() || paymentRef.trim()),
          payment_splits: paymentSplits,
          paid_amount:
            paymentMethod === 'credit'
              ? Number(paidNow || 0)
              : paymentMethod === 'cash'
              ? cashTenderedNum
              : undefined,
          mark_paid_confirmed:
            paymentMethod === 'cash'
              ? true
              : paymentMethod === 'paytm_upi'
              ? soundboxVerified
              : paymentMethod === 'split'
              ? splitUpiNum > 0
                ? soundboxVerified || Boolean(splitUpiRef.trim() || paymentRef.trim())
                : true
              : false,
          credit_due_date: creditDueDate || null,
          notes: billNotes,
          items: cart.map((i) => ({
            item_type: i.item_type,
            product_id: i.product_id,
            variant_id: i.variant_id ?? undefined,
            variant_label: i.variant_label || undefined,
            barcode_scanned: i.barcode_scanned || undefined,
            combo_id: i.combo_id,
            quantity: i.quantity,
            discount_amount: i.discount_amount,
            weight_label: i.weight_label,
            custom_price_override: i.custom_price_override,
          })),
        },
      });
      notify(
        res.duplicate
          ? `Invoice ${res.order.invoice_number} already processed (duplicate prevented).`
          : `Bill ${res.order.invoice_number} completed & inventory updated.`,
        'success'
      );
      playBillCompleteSound();
      setCompletedOrder(res.order);
      setQrModal(false);
      resetBill();
      setViewMode('split');
      await loadPosData();
    } catch (err: any) {
      notify(err.message || 'Billing failed. No stock was deducted.', 'error');
    } finally {
      setCheckingOut(false);
    }
  }, [
    checkingOut,
    cart,
    paymentMethod,
    selectedCustomer,
    splitAllocatedTotal,
    splitCashNum,
    splitUpiNum,
    splitUpiRef,
    splitCreditNum,
    grandTotal,
    cashTendered,
    cashTenderedNum,
    billKey,
    reservedBillNumber,
    pricingMode,
    parsedDiscount,
    appliedCouponCode,
    paymentRef,
    paidNow,
    soundboxVerified,
    creditDueDate,
    billNotes,
    notify,
    resetBill,
    loadPosData,
  ]);

  // Global POS Keyboard Shortcuts (F1–F10, Esc)
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        handleStartNewBillClick();
      } else if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F3') {
        e.preventDefault();
        barcodeRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        setCustomerModal(true);
      } else if (e.key === 'F5') {
        e.preventDefault();
        discountRef.current?.focus();
        discountRef.current?.select();
      } else if (e.key === 'F6') {
        e.preventDefault();
        handleHoldBill();
      } else if (e.key === 'F7') {
        e.preventDefault();
        setHeldModal(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (settings?.payment_cash_enabled === false) {
          notify('Cash payment is disabled by Store Admin.', 'error');
        } else {
          setPaymentMethod('cash');
        }
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (settings?.payment_paytm_enabled === false) {
          notify('Paytm / UPI is disabled by Store Admin.', 'error');
        } else {
          setPaymentMethod('paytm_upi');
          setQrModal(true);
        }
      } else if (e.key === 'F10') {
        e.preventDefault();
        if (!checkingOut && cart.length > 0) handleCompleteBill();
      } else if (e.key === 'Escape') {
        setWeightProduct(null);
        setCustomerModal(false);
        setHeldModal(false);
        setQrModal(false);
        setShortcutsOpen(false);
        setCompletedOrder(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resetBill, handleHoldBill, handleCompleteBill, checkingOut, cart.length, notify, settings]);

  const handleQuickAddCustomer = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickCustName.trim()) return;
    try {
      const res = await apiFetch<{ customer: CustomerRecord }>('/api/customers', {
        method: 'POST',
        json: { full_name: quickCustName.trim(), mobile: quickCustMobile.trim() },
      });
      setCustomers((prev) => [res.customer, ...prev]);
      setSelectedCustomer(res.customer);
      setPricingMode(res.customer.pricing_tier || 'retail');
      setQuickCustName('');
      setQuickCustMobile('');
      setCustomerModal(false);
      notify(`Customer "${res.customer.full_name}" added & selected.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Could not add customer.', 'error');
    }
  };

  const openQuickRegisterModal = (code: string) => {
    setQuickRegForm({
      english_name: '',
      tamil_name: '',
      barcode: code,
      category: settings?.categories?.[0] || 'Grocery',
      unit: 'pcs',
      buying_price: '',
      selling_price: '',
      stock_quantity: '25',
      is_weight_based: false,
    });
    setQuickRegOpen(true);
  };

  const handleQuickRegisterProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickRegForm.english_name.trim() || Number(quickRegForm.selling_price) <= 0) {
      notify('Enter a valid product name and selling price.', 'error');
      return;
    }
    setQuickRegSaving(true);
    try {
      const code = quickRegForm.barcode.trim();
      const barcodeFormat = /^\d{13}$/.test(code) ? 'EAN13' : 'CODE128';
      const selling = Number(quickRegForm.selling_price);
      const buying = Number(quickRegForm.buying_price) > 0 ? Number(quickRegForm.buying_price) : Number((selling * 0.85).toFixed(2));
      const res = await apiFetch<{ product: Product }>('/api/products', {
        method: 'POST',
        json: {
          english_name: quickRegForm.english_name.trim(),
          tamil_name: quickRegForm.tamil_name.trim(),
          barcode: code || null,
          barcode_format: barcodeFormat,
          category: quickRegForm.category,
          unit: quickRegForm.unit,
          buying_price: buying,
          selling_price: selling,
          stock_quantity: Math.max(1, Number(quickRegForm.stock_quantity) || 1),
          is_weight_based: quickRegForm.is_weight_based,
        },
      });
      setUnknownBarcode(null);
      setQuickRegOpen(false);
      await loadPosData();
      setLastScannedProduct(res.product);
      addProductToCart(res.product, 1);
      notify(`Registered "${res.product.english_name}" (${code}) and added to POS bill.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Could not register product.', 'error');
    } finally {
      setQuickRegSaving(false);
    }
  };

  const upiString =
    settings?.paytm_upi_id && grandTotal > 0
      ? buildUpiUri(settings.paytm_upi_id, settings.paytm_merchant_name || 'DHANAM STORES', grandTotal, 'POS Bill')
      : '';

  const filteredCustomers = customers.filter(
    (c) =>
      c.full_name.toLowerCase().includes(custSearch.toLowerCase()) ||
      (c.mobile || '').includes(custSearch)
  );

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setScannerSoundEnabled(next);
    if (next) playBarcodeScanSound(true);
    notify(next ? 'Barcode scan sound enabled.' : 'Barcode scan sound muted.', 'info');
  };

  const handlePrintDraftBill = () => {
    if (cart.length === 0) {
      notify('Add at least one item before printing a bill.', 'info');
      return;
    }
    const nowIso = new Date().toISOString();
    const previewOrder: OrderRecord = {
      id: 0,
      invoice_number: `EST-${String(Date.now()).slice(-6)}`,
      channel: 'pos',
      customer_id: selectedCustomer?.id ?? null,
      customer_user_id: null,
      customer_name: selectedCustomer?.full_name || 'Walk-in Customer',
      customer_mobile: selectedCustomer?.mobile || '',
      delivery_address: selectedCustomer?.address || '',
      delivery_lat: null,
      delivery_lng: null,
      delivery_type: 'counter',
      pricing_mode: pricingMode,
      subtotal,
      discount_amount: parsedDiscount + (pricingResult?.item_discount_total || 0) + (pricingResult?.bill_discount || 0) + (pricingResult?.coupon_discount || 0),
      tax_amount: taxAmount,
      delivery_charge: 0,
      total_amount: grandTotal,
      cost_total: 0,
      paid_amount: paymentMethod === 'credit' ? Number(paidNow || 0) : grandTotal,
      credit_amount: paymentMethod === 'credit' ? Math.max(0, grandTotal - Number(paidNow || 0)) : 0,
      payment_method: paymentMethod,
      payment_status: paymentMethod === 'cash' ? 'Paid' : 'Pending',
      payment_reference: paymentRef.trim(),
      order_status: 'Preparing',
      assigned_delivery_id: null,
      assigned_delivery_name: '',
      cash_collected_by_delivery: 0,
      cash_handoff_verified: 0,
      notes: billNotes || 'Customer bill copy (preview)',
      created_by: 'POS Counter',
      created_at: nowIso,
      updated_at: nowIso,
      items: cart.map((it, idx) => ({
        id: idx + 1,
        order_id: 0,
        item_type: it.item_type,
        product_id: it.product_id ?? null,
        combo_id: it.combo_id ?? null,
        name: it.name,
        tamil_name: it.tamil_name || '',
        unit: it.unit,
        quantity: it.quantity,
        unit_price: it.unit_price,
        buying_price: 0,
        discount_amount: it.discount_amount || 0,
        line_total: Number((it.unit_price * it.quantity - (it.discount_amount || 0)).toFixed(2)),
        weight_label: it.weight_label || '',
      })),
    };
    setDraftPrintOrder(previewOrder);
  };

  return (
    <div className="space-y-4">
      {/* Compact POS Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleStartNewBillClick}
            disabled={startingNewBill || !canCreateBills}
            className="inline-flex items-center gap-2 h-11 px-6 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-50 text-white text-sm font-bold tracking-wide shadow-md shadow-[#B91C1C]/20 transition-all active:scale-[0.98]"
          >
            <Plus className="w-4 h-4 stroke-[2.75]" />
            {startingNewBill ? 'Starting...' : 'NEW BILL'}
          </button>
          <div>
            <h1 className="font-editorial text-xl sm:text-2xl font-bold text-[#252525] tracking-tight leading-tight">
              POS Billing Counter
            </h1>
            <p className="text-[11px] text-[#71717A]">
              Brontix X2 scanner &amp; manual entry ready · F1 New Bill · F3 Scan
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-full bg-[#F4F4F5] border border-[#E4E4E7]">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors ${
                viewMode === 'split'
                  ? 'bg-white text-[#B91C1C] shadow-sm font-semibold'
                  : 'text-[#71717A] hover:text-[#252525]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Catalog
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('full_bill');
                focusBarcodeSoon();
              }}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors ${
                viewMode === 'full_bill'
                  ? 'bg-[#B91C1C] text-white shadow-sm font-semibold'
                  : 'text-[#71717A] hover:text-[#252525]'
              }`}
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Live Bill ({cart.length})
            </button>
          </div>
          <button
            type="button"
            onClick={handleToggleSound}
            title={soundEnabled ? 'Mute barcode scan chime' : 'Unmute barcode scan chime'}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-medium transition-colors ${
              soundEnabled
                ? 'border-[#16803C]/40 bg-[#16803C]/10 text-[#16803C]'
                : 'border-[#E4E4E7] bg-white text-[#71717A]'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            {soundEnabled ? 'Sound On' : 'Muted'}
          </button>
          <button
            type="button"
            onClick={() => setBarcodeSheetOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-medium text-[#252525]"
          >
            <Barcode className="w-3.5 h-3.5 text-[#B91C1C]" />
            Labels
          </button>
          <button
            type="button"
            onClick={handlePrintDraftBill}
            disabled={cart.length === 0}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#D97706]/50 bg-[#FEF2F2] hover:bg-[#FEE2E2] disabled:opacity-45 text-xs font-semibold text-[#252525]"
          >
            <Printer className="w-3.5 h-3.5 text-[#B91C1C]" />
            Print
          </button>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-medium text-[#252525]"
          >
            <Keyboard className="w-3.5 h-3.5" />
            F1–F10
          </button>
          <button
            type="button"
            onClick={() => setHeldModal(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-medium text-[#252525]"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            Hold ({heldBills.length})
          </button>
        </div>
      </div>

      {/* Live Active Bill Status Strip */}
      <div className="no-print bg-white border border-[#E4E4E7] rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#B91C1C]/10 text-[#B91C1C] font-bold tracking-wider uppercase text-[10px]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#B91C1C] animate-pulse" />
            {reservedBillNumber ? 'NEW BILL ACTIVE' : 'COUNTER STANDBY'}
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-[#71717A] font-medium">Bill #:</span>
            <span className="font-mono font-bold text-[#252525] text-sm">
              {reservedBillNumber || 'Click NEW BILL to reserve'}
            </span>
          </div>
          <span className="hidden sm:inline text-[#E4E4E7]">|</span>
          <div className="flex items-center gap-1.5 text-[#252525]">
            <span className="text-[#71717A] font-medium">Date &amp; Time:</span>
            <span className="font-mono tabular-nums font-medium">{istNow} IST</span>
          </div>
          <span className="hidden sm:inline text-[#E4E4E7]">|</span>
          <div className="flex items-center gap-1.5 text-[#252525]">
            <span className="text-[#71717A] font-medium">Cashier:</span>
            <span className="font-semibold">{cashierName}</span>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-semibold text-[11px] ${
            scanStatus === 'error'
              ? 'bg-rose-100 text-rose-800'
              : scanStatus === 'scanning'
              ? 'bg-amber-100 text-amber-800'
              : 'bg-[#ECFDF5] text-[#16803C]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              scanStatus === 'error'
                ? 'bg-rose-600'
                : scanStatus === 'scanning'
                ? 'bg-amber-500 animate-ping'
                : 'bg-[#16803C]'
            }`}
          />
          {scanStatus === 'error'
            ? 'Barcode Not Found'
            : scanStatus === 'scanning'
            ? 'Looking Up...'
            : scanStatus === 'matched'
            ? 'Item Added!'
            : 'Ready to Scan'}
        </span>
      </div>

      {/* FULL-PAGE LIVE BILL VIEW (opens automatically on scan/add so price & items are clearly visible) */}
      {viewMode === 'full_bill' && (
        <div id="pos-live-bill-sheet" className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden shadow-sm">
          {/* Pinned Quick Scan & Search Bar */}
          <div className="no-print p-4 bg-[#B91C1C] text-white flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="flex-1 flex flex-wrap sm:flex-nowrap items-center gap-2">
              {canBarcode && (
                <div className="relative flex-1 min-w-[200px]">
                  <ScanBarcode className="w-4 h-4 text-[#D97706] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={barcodeRef}
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    onKeyDown={handleBarcodeScan}
                    placeholder="Scan next barcode or type code & press Enter (F3)..."
                    className="w-full h-11 pl-9 pr-3 text-sm font-mono rounded-lg border border-white/20 bg-white text-[#252525] placeholder:text-[#71717A]"
                    autoFocus
                  />
                </div>
              )}
              {canBarcode && (
                <button
                  type="button"
                  onClick={() => setCameraScanOpen(true)}
                  className="inline-flex items-center gap-1.5 h-11 px-4 rounded-lg bg-[#16803C] hover:bg-[#14532D] text-white text-xs font-semibold shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  Camera Scan
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className="inline-flex items-center gap-1.5 h-11 px-4 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold shrink-0"
              >
                <Plus className="w-4 h-4" />
                Add from Catalog
              </button>
            </div>
            <div className="text-right shrink-0 pl-2">
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#D97706] font-semibold">
                Live Grand Total · {cart.length} Item{cart.length === 1 ? '' : 's'}
              </div>
              <div className="text-3xl sm:text-4xl font-mono font-bold tabular-nums leading-none mt-1">
                {formatINR(grandTotal)}
              </div>
            </div>
          </div>

          {/* Quick Live Barcode Match Suggestion */}
          {liveBarcodeMatch && (
            <div className="no-print px-4 py-2.5 bg-[#FEF2F2] border-b border-[#D97706]/35 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#252525]">
                Match: <strong>{liveBarcodeMatch.english_name}</strong>{' '}
                {liveBarcodeMatch.tamil_name ? `(${liveBarcodeMatch.tamil_name})` : ''} ·{' '}
                <span className="font-mono font-bold">{formatINR(liveBarcodeMatch.selling_price)}/{liveBarcodeMatch.unit}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  addProductToCart(liveBarcodeMatch, 1);
                  playBarcodeScanSound();
                  setLastScannedProduct(liveBarcodeMatch);
                  setBarcodeInput('');
                }}
                className="h-8 px-3 rounded-lg bg-[#B91C1C] text-white font-semibold"
              >
                Add to Bill
              </button>
            </div>
          )}

          {/* Unknown Barcode Notice inside Full-Page Bill */}
          {unknownBarcode && (
            <div className="no-print px-4 py-2.5 bg-rose-50 border-b border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
              <span>
                <strong className="font-mono">{unknownBarcode.code}</strong>: {unknownBarcode.message}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {unknownBarcode.reason === 'not_found' && (
                  <button
                    type="button"
                    onClick={() =>
                      setAssignBarcodeModal({
                        code: unknownBarcode.code,
                        search: '',
                        selectedProduct: null,
                        selectedVariantId: null,
                        saving: false,
                      })
                    }
                    className="h-7 px-3 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold"
                  >
                    Assign Barcode to Existing Variant
                  </button>
                )}
                {canManageProducts && unknownBarcode.reason === 'not_found' && (
                  <button
                    type="button"
                    onClick={() => openQuickRegisterModal(unknownBarcode.code)}
                    className="h-7 px-3 rounded-full border border-[#B91C1C]/40 bg-white text-[#B91C1C] font-medium hover:bg-rose-50"
                  >
                    Register New
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setUnknownBarcode(null)}
                  className="text-rose-700 hover:underline px-1"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Full-Width Large Readable Bill Table */}
          <div className="overflow-x-auto min-h-[340px]">
            {cart.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-3">
                <ScanBarcode className="w-10 h-10 text-[#16803C] mx-auto" />
                <p className="text-base font-semibold text-[#252525]">Your live bill is ready</p>
                <p className="text-xs text-[#71717A] max-w-md mx-auto">
                  Scan a product barcode or switch to the Catalog tab to add groceries, snacks, chapati/batter, vegetables, bananas, stationery, or water cans.
                </p>
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className="inline-flex items-center gap-1.5 h-10 px-5 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
                >
                  Browse Catalog
                </button>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A] text-xs uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4 text-left w-12">#</th>
                    <th className="py-3 px-4 text-left">Product / பொருள்</th>
                    <th className="py-3 px-4 text-right">Rate</th>
                    <th className="py-3 px-4 text-center">Qty</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="no-print py-3 px-4 text-center w-14">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {cart.map((item, idx) => {
                    const lineTotal = item.unit_price * item.quantity - item.discount_amount;
                    const isLast = lastScannedProduct?.id === item.product_id;
                    return (
                      <tr
                        key={item.key}
                        className={isLast ? 'bg-[#FEF2F2]/55' : 'hover:bg-[#F7F7F8]/70'}
                      >
                        <td className="py-3.5 px-4 font-mono text-xs text-[#71717A]">{idx + 1}</td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            {item.image_url ? (
                              <SafeImage
                                src={item.image_url}
                                alt={item.name}
                                className="w-10 h-10 rounded-lg object-contain border border-[#E4E4E7] bg-white shrink-0 p-0.5"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg border border-dashed border-[#E4E4E7] bg-[#F7F7F8] flex items-center justify-center text-[9px] text-[#71717A] shrink-0 text-center leading-tight px-0.5">
                                No Pic
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-[#252525] text-base leading-snug">{item.name}</div>
                              <div className="text-xs text-[#71717A]">
                                {item.tamil_name ? `${item.tamil_name} · ` : ''}
                                {item.category || 'Item'}
                                {item.weight_label ? ` · ${item.weight_label}` : ''}
                                {item.discount_amount > 0 ? ` · Disc -${formatINR(item.discount_amount)}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-base text-[#252525] whitespace-nowrap">
                          {formatINR(item.unit_price)}
                          <span className="text-xs text-[#71717A]">/{item.unit}</span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateItemQty(item.key, item.quantity - (item.is_weight_based ? 0.25 : 1))}
                              className="no-print w-8 h-8 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] flex items-center justify-center"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              step={item.is_weight_based ? '0.05' : '1'}
                              min="0.01"
                              value={item.quantity}
                              onChange={(e) => updateItemQty(item.key, Number(e.target.value))}
                              className="w-16 h-8 text-center font-mono font-semibold text-sm tabular-nums border border-[#E4E4E7] rounded-lg bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => updateItemQty(item.key, item.quantity + (item.is_weight_based ? 0.25 : 1))}
                              className="no-print w-8 h-8 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#F4F4F5] flex items-center justify-center"
                              aria-label="Increase quantity"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-lg text-[#B91C1C] whitespace-nowrap">
                          {formatINR(lineTotal)}
                        </td>
                        <td className="no-print py-3.5 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => setCart((p) => p.filter((x) => x.key !== item.key))}
                            className="p-2 text-[#71717A] hover:text-rose-700 rounded-lg hover:bg-rose-50"
                            aria-label={`Remove ${item.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Full-Page Checkout & Grand Total Footer */}
          <div className="p-5 bg-[#F7F7F8] border-t border-[#E4E4E7] grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
            <div className="no-print lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCustomerModal(true)}
                  className="inline-flex items-center gap-2 h-10 px-3.5 rounded-lg border border-[#E4E4E7] bg-white text-xs font-semibold text-[#252525] hover:bg-[#F4F4F5]"
                >
                  <UserPlus className="w-4 h-4 text-[#16803C]" />
                  {selectedCustomer ? selectedCustomer.full_name : 'Walk-in Customer (F4)'}
                </button>
                <div className="inline-flex items-center p-1 rounded-lg bg-[#F4F4F5] border border-[#E4E4E7]">
                  {(['retail', 'wholesale', 'special'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setPricingMode(tier)}
                      className={`px-3 py-1 text-xs font-medium rounded-md capitalize ${
                        pricingMode === tier ? 'bg-white text-[#B91C1C] shadow-sm font-semibold' : 'text-[#71717A]'
                      }`}
                    >
                      {tier}
                    </button>
                  ))}
                </div>
                <div className="inline-flex items-center gap-1.5 text-xs text-[#71717A] ml-auto">
                  <label htmlFor="fullbill-discount">Discount ₹</label>
                  <input
                    id="fullbill-discount"
                    type="number"
                    min="0"
                    max={subtotal}
                    disabled={!canApplyDiscounts}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    className="w-24 h-9 px-2.5 text-right font-mono tabular-nums rounded-lg border border-[#E4E4E7] bg-white disabled:bg-[#F4F4F5]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={settings?.payment_cash_enabled === false}
                  onClick={() => setPaymentMethod('cash')}
                  className={`flex items-center justify-center gap-1.5 h-11 rounded-full text-xs font-semibold border transition-colors ${
                    paymentMethod === 'cash'
                      ? 'bg-[#B91C1C] text-white border-[#B91C1C] shadow-sm'
                      : 'bg-white text-[#252525] border-[#E4E4E7] hover:bg-[#F7F7F8]'
                  }`}
                >
                  <Banknote className="w-4 h-4" />
                  Cash · F8
                </button>
                <button
                  type="button"
                  disabled={settings?.payment_paytm_enabled === false}
                  onClick={() => {
                    setPaymentMethod('paytm_upi');
                    if (grandTotal > 0) setQrModal(true);
                  }}
                  className={`flex items-center justify-center gap-1.5 h-11 rounded-full text-xs font-semibold border transition-colors ${
                    paymentMethod === 'paytm_upi'
                      ? 'bg-[#16803C] text-white border-[#16803C] shadow-sm'
                      : 'bg-white text-[#252525] border-[#E4E4E7] hover:bg-[#F7F7F8]'
                  }`}
                >
                  <QrCode className="w-4 h-4" />
                  UPI · F9
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('credit')}
                  className={`flex items-center justify-center gap-1.5 h-11 rounded-full text-xs font-semibold border transition-colors ${
                    paymentMethod === 'credit'
                      ? 'bg-[#D97706] text-white border-[#D97706] shadow-sm'
                      : 'bg-white text-[#252525] border-[#E4E4E7] hover:bg-[#F7F7F8]'
                  }`}
                >
                  <BookOpen className="w-4 h-4" />
                  Credit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('split');
                    if (splitCash === '' && splitUpi === '' && splitCredit === '' && grandTotal > 0) {
                      const half = Math.floor(grandTotal / 2);
                      setSplitCash(String(half));
                      setSplitUpi(String(Number((grandTotal - half).toFixed(2))));
                    }
                  }}
                  className={`flex items-center justify-center gap-1.5 h-11 rounded-full text-xs font-semibold border transition-colors ${
                    paymentMethod === 'split'
                      ? 'bg-[#252525] text-white border-[#252525] shadow-sm'
                      : 'bg-white text-[#252525] border-[#E4E4E7] hover:bg-[#F7F7F8]'
                  }`}
                >
                  Split Pay
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-baseline justify-between border-b border-[#E4E4E7] pb-2">
                <span className="text-sm font-medium text-[#71717A]">Subtotal ({cart.length} lines)</span>
                <span className="font-mono text-base font-semibold tabular-nums text-[#252525]">{formatINR(subtotal)}</span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-base font-bold text-[#252525]">Total Payable</span>
                <span className="font-mono text-4xl sm:text-5xl font-bold tabular-nums text-[#B91C1C]">
                  {formatINR(grandTotal)}
                </span>
              </div>
              <div className="no-print grid grid-cols-12 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handlePrintDraftBill}
                  disabled={cart.length === 0}
                  className="col-span-5 inline-flex items-center justify-center gap-1.5 h-12 rounded-xl border border-[#D97706]/60 bg-[#FEF2F2] hover:bg-[#F5E7C3] disabled:opacity-45 text-[#252525] text-xs font-bold"
                >
                  <Printer className="w-4 h-4" />
                  Print Bill
                </button>
                <button
                  type="button"
                  onClick={handleCompleteBill}
                  disabled={!canCreateBills || checkingOut || cart.length === 0}
                  className="col-span-7 inline-flex items-center justify-center gap-2 h-12 rounded-xl bg-[#16803C] hover:bg-[#14532D] disabled:opacity-45 text-white text-sm font-bold shadow-sm"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {checkingOut ? 'Processing...' : 'Complete & Invoice · F10'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main 2-Column POS Split */}
      <div className={`${viewMode === 'full_bill' ? 'hidden' : 'grid'} grid-cols-1 xl:grid-cols-12 gap-4 items-stretch`}>
        {/* LEFT SECTION: Search, Barcode, Voice, Categories, Product Grid */}
        <div className="xl:col-span-7 2xl:col-span-8 bg-white border border-[#E4E4E7] rounded-xl p-4 flex flex-col gap-3.5 min-h-[620px]">
          {/* Dual Input Bar: Search (F2) + Barcode Scanner (F3) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-7 relative flex gap-1.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search product / தமிழ் பெயர் (F2)..."
                  className="w-full h-10 pl-9 pr-3 text-sm rounded-lg border border-slate-300 bg-white"
                />
              </div>
              {/* Tamil/English Voice Search */}
              <button
                type="button"
                onClick={() => setVoiceLang((l) => (l === 'en-IN' ? 'ta-IN' : 'en-IN'))}
                title="Switch voice language between English and Tamil"
                className="h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-[11px] font-mono font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
              >
                {voiceLang === 'en-IN' ? 'EN' : 'தமிழ்'}
              </button>
              <button
                type="button"
                onClick={toggleVoiceSearch}
                title={`Voice search (${voiceLang === 'en-IN' ? 'English' : 'Tamil'})`}
                className={`h-10 w-10 rounded-lg flex items-center justify-center border shrink-0 transition-colors ${
                  listening
                    ? 'bg-red-600 border-red-600 text-white'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
                aria-label="Toggle voice product search"
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>

            {canBarcode && (
              <div className="md:col-span-5 flex items-center gap-1.5">
                <div className="relative flex-1">
                  <ScanBarcode className="w-4 h-4 text-[#B91C1C] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={barcodeRef}
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    onKeyDown={handleBarcodeScan}
                    placeholder="USB scan / enter barcode (F3)"
                    className="w-full h-10 pl-9 pr-3 text-sm font-mono rounded-lg border border-[#16803C]/45 bg-[#F7F7F8] focus:bg-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setCameraScanOpen(true)}
                  title="Scan barcode using phone or device camera"
                  className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium shrink-0"
                >
                  <Camera className="w-4 h-4" />
                  <span className="hidden sm:inline">Camera</span>
                </button>
              </div>
            )}
          </div>

          {/* Unknown / Inactive / Invalid Barcode Banner */}
          {unknownBarcode && (
            <div className="px-3 py-2.5 rounded-lg bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span className="truncate">
                  <strong className="font-mono">{unknownBarcode.code}</strong>: {unknownBarcode.message}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {unknownBarcode.reason === 'not_found' && (
                  <button
                    type="button"
                    onClick={() =>
                      setAssignBarcodeModal({
                        code: unknownBarcode.code,
                        search: '',
                        selectedProduct: null,
                        selectedVariantId: null,
                        saving: false,
                      })
                    }
                    className="h-7 px-3 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold"
                  >
                    Assign to Existing Variant
                  </button>
                )}
                {canManageProducts && unknownBarcode.reason === 'not_found' && (
                  <>
                    <button
                      type="button"
                      onClick={() => openQuickRegisterModal(unknownBarcode.code)}
                      className="h-7 px-3 rounded-full border border-[#B91C1C]/40 bg-white text-[#B91C1C] font-medium hover:bg-rose-50"
                    >
                      Quick Register
                    </button>
                    {onNavigateToProducts && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(unknownBarcode.code).catch(() => {});
                          notify(`Barcode ${unknownBarcode.code} copied — register it in Products.`, 'info');
                          onNavigateToProducts();
                        }}
                        className="h-7 px-3 rounded-full bg-rose-700 hover:bg-rose-800 text-white font-medium"
                      >
                        Products
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setUnknownBarcode(null)}
                  className="text-rose-700 hover:underline px-1"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Live Barcode Match / Last Scanned Preview */}
          {(liveBarcodeMatch || lastScannedProduct) && (
            <div className="px-3 py-2 rounded-lg bg-[#FEF2F2]/70 border border-[#D97706]/50 flex flex-wrap items-center justify-between gap-2 text-xs">
              {(() => {
                const target = liveBarcodeMatch || lastScannedProduct!;
                return (
                  <>
                    <div className="flex items-center gap-2 min-w-0">
                      <ScanBarcode className="w-3.5 h-3.5 text-[#B91C1C] shrink-0" />
                      <span className="font-mono text-[11px] text-[#B91C1C] font-semibold shrink-0">
                        {target.barcode || target.product_code}
                      </span>
                      <span className="font-semibold text-[#252525] truncate">
                        {target.english_name}
                        {target.tamil_name ? ` (${target.tamil_name})` : ''}
                      </span>
                      <span className="font-mono text-[#71717A] shrink-0">
                        {formatINR(target.selling_price)}/{target.unit} · Stock {formatNumberIN(target.stock_quantity, 2)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {liveBarcodeMatch && (
                        <button
                          type="button"
                          onClick={() => {
                            addProductToCart(liveBarcodeMatch, 1);
                            setLastScannedProduct(liveBarcodeMatch);
                            setBarcodeInput('');
                          }}
                          className="h-7 px-2.5 rounded-md bg-[#B91C1C] hover:bg-[#991B1B] text-white font-medium"
                        >
                          Add to Bill
                        </button>
                      )}
                      {!liveBarcodeMatch && (
                        <button
                          type="button"
                          onClick={() => setLastScannedProduct(null)}
                          className="text-[#71717A] hover:text-[#252525]"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          )}

          {/* Manual Confirmation Banner for Voice Billing */}
          {voiceParsed && (
            <div className="p-3 rounded-lg bg-[#F7F7F8] border border-[#E4E4E7] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-[#71717A]">Heard:</span>{' '}
                <strong className="text-[#252525]">&ldquo;{voiceParsed.raw}&rdquo;</strong>
                {voiceParsed.quantity !== null && (
                  <span className="text-[#B91C1C] font-mono ml-2">
                    Qty detected: {voiceParsed.weightLabel || voiceParsed.quantity}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {visibleProducts[0] && (
                  <button
                    type="button"
                    onClick={() => {
                      addProductToCart(
                        visibleProducts[0],
                        voiceParsed.quantity ?? 1,
                        voiceParsed.weightLabel
                      );
                      setVoiceParsed(null);
                      setSearch('');
                    }}
                    className="h-7 px-3 rounded-md bg-[#B91C1C] hover:bg-[#991B1B] text-white font-medium"
                  >
                    Confirm &amp; Add {visibleProducts[0].english_name}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setVoiceParsed(null);
                    setSearch('');
                  }}
                  className="text-[#71717A] hover:text-[#252525]"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Mode Tabs & Category Shortcuts */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E4E4E7]">
            <div className="flex items-center gap-1 p-1 bg-[#F4F4F5] rounded-lg">
              <button
                type="button"
                onClick={() => setCatalogMode('products')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                  catalogMode === 'products' ? 'bg-white text-[#B91C1C] font-semibold shadow-sm' : 'text-[#71717A]'
                }`}
              >
                All ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setCatalogMode('quick')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                  catalogMode === 'quick' ? 'bg-white text-[#B91C1C] font-semibold shadow-sm' : 'text-[#71717A]'
                }`}
              >
                Quick Items
              </button>
              <button
                type="button"
                onClick={() => setCatalogMode('combos')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md ${
                  catalogMode === 'combos' ? 'bg-white text-[#B91C1C] font-semibold shadow-sm' : 'text-[#71717A]'
                }`}
              >
                <Layers className="w-3 h-3" />
                Combos ({combos.length})
              </button>
            </div>

            {catalogMode !== 'combos' && (
              <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      category === cat
                        ? 'bg-[#B91C1C] text-white'
                        : 'text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#252525]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Product / Combo Grid */}
          <div className="flex-1 overflow-y-auto max-h-[540px] pr-0.5">
            {loading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-32 rounded-lg bg-[#F4F4F5] animate-pulse" />
                ))}
              </div>
            ) : catalogMode === 'combos' ? (
              combos.length === 0 ? (
                <EmptyState title="No combos created yet" description="Create custom combos in Products → Combo Offers to sell them from POS." />
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {combos.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={c.available_stock <= 0}
                      onClick={() => addComboToCart(c)}
                      className="text-left p-3 rounded-lg border border-[#E4E4E7] hover:border-[#B91C1C] hover:bg-[#F7F7F8] disabled:opacity-50 transition-colors flex flex-col justify-between min-h-[116px]"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#252525] line-clamp-1">{c.name}</p>
                        {c.tamil_name && <p className="text-[11px] text-[#71717A] line-clamp-1">{c.tamil_name}</p>}
                        <p className="text-[10px] text-[#71717A] mt-1">{c.items.length} ingredients</p>
                      </div>
                      <div className="flex items-end justify-between mt-3 pt-2 border-t border-[#E4E4E7]">
                        <span className="text-sm font-mono font-bold text-[#252525] tabular-nums">
                          {formatINR(c.selling_price)}
                        </span>
                        <span className={`text-[10px] font-mono ${c.available_stock > 0 ? 'text-[#B91C1C]' : 'text-red-700'}`}>
                          {c.available_stock} left
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )
            ) : visibleProducts.length === 0 ? (
              <EmptyState
                title={products.length === 0 ? 'Add products to start POS billing' : 'No matching products'}
                description={
                  products.length === 0
                    ? 'Go to Products to add items manually or bulk import from Excel.'
                    : 'No items match your current search or category filter.'
                }
              />
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {visibleProducts.map((p) => {
                  const activeVariants = (p.variants || []).filter((v) => v.is_active !== 0);
                  const out = p.stock_quantity <= 0;
                  const low = !out && p.stock_quantity <= p.low_stock_threshold;
                  const pricedVars = activeVariants.filter((v) => v.selling_price !== null && v.selling_price !== undefined && Number(v.selling_price) > 0);
                  const isPendingPrice =
                    activeVariants.length > 0
                      ? pricedVars.length === 0
                      : Number(p.price_pending) === 1 || Number(p.selling_price || 0) <= 0;
                  const showPrice = pricingMode === 'wholesale' && p.wholesale_price > 0 ? p.wholesale_price : p.selling_price;
                  const minVPrice = pricedVars.length > 0 ? Math.min(...pricedVars.map((v) => Number(v.selling_price))) : showPrice;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={out && activeVariants.length <= 1}
                      onClick={() => handleProductClick(p)}
                      className="text-left rounded-2xl border border-[#E4E4E7] hover:border-[#B91C1C] hover:bg-[#FEF2F2]/30 disabled:opacity-45 disabled:cursor-not-allowed transition-colors overflow-hidden flex flex-col bg-white"
                    >
                      {p.image_url && (
                        <SafeImage src={p.image_url} alt={p.english_name} className="w-full h-20 object-contain bg-white p-1 border-b border-[#F4F4F5]" />
                      )}
                      <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#252525] line-clamp-2 leading-snug">
                            {p.english_name}
                          </p>
                          {(p.brand || activeVariants.length > 1) && (
                            <p className="text-[10px] font-medium text-[#B91C1C] line-clamp-1 mt-0.5">
                              {[p.brand, activeVariants.length > 1 ? `${activeVariants.length} sizes` : p.product_size].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          {p.tamil_name && (
                            <p className="text-[11px] text-[#71717A] line-clamp-1 mt-0.5">{p.tamil_name}</p>
                          )}
                        </div>
                        <div className="flex items-baseline justify-between gap-1 pt-1.5 border-t border-[#F4F4F5]">
                          {isPendingPrice ? (
                            <span className="text-[10px] font-semibold text-[#D97706]">Price Pending</span>
                          ) : (
                            <span className="text-xs font-mono font-bold text-[#252525] tabular-nums">
                              {activeVariants.length > 1 ? `From ${formatINR(minVPrice)}` : formatINR(showPrice)}
                              {activeVariants.length <= 1 && (
                                <span className="text-[10px] font-normal text-[#71717A]">/{p.unit}</span>
                              )}
                            </span>
                          )}
                          <span
                            className={`text-[10px] font-mono tabular-nums ${
                              out ? 'text-[#B91C1C]' : low ? 'text-[#D97706]' : 'text-[#71717A]'
                            }`}
                          >
                            {out ? 'Out' : `${formatNumberIN(p.stock_quantity, 1)}`}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT SECTION: Active Bill, Pricing Tier, Totals & Payment Actions */}
        <div className="xl:col-span-5 2xl:col-span-4 bg-white border border-slate-200 rounded-xl flex flex-col min-h-[620px]">
          {/* Bill Header: Customer & Pricing Mode */}
          <div className="p-4 border-b border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setCustomerModal(true)}
                className="flex-1 flex items-center justify-between gap-2 h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs text-left min-w-0"
              >
                <span className="flex items-center gap-2 truncate">
                  <UserPlus className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="font-medium text-slate-900 truncate">
                    {selectedCustomer ? selectedCustomer.full_name : 'Walk-in Customer'}
                  </span>
                </span>
                <span className="text-[10px] font-mono text-slate-400 shrink-0">F4</span>
              </button>
              {selectedCustomer && (
                <button
                  type="button"
                  onClick={() => setSelectedCustomer(null)}
                  className="text-[11px] text-slate-500 hover:text-red-700 px-1.5"
                >
                  Clear
                </button>
              )}
            </div>
            {selectedCustomer && selectedCustomer.outstanding_balance > 0 && (
              <p className="text-[11px] text-amber-700 font-mono">
                Previous credit due: {formatINR(selectedCustomer.outstanding_balance)}
              </p>
            )}

            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
              {(['retail', 'wholesale', 'special'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setPricingMode(tier)}
                  className={`py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    pricingMode === tier ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          {/* Line Items */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[300px] xl:max-h-[330px]">
            {cart.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-slate-400">
                Scan a barcode (F3), speak a product name, or click an item on the left to add to the bill.
              </div>
            ) : (
              cart.map((item) => {
                const lineTotal = item.unit_price * item.quantity - item.discount_amount;
                const autoWholesale =
                  item.item_type === 'product' &&
                  pricingMode === 'retail' &&
                  item.wholesale_price > 0 &&
                  item.quantity >= item.wholesale_min_qty;
                return (
                  <div key={item.key} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900 truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {formatINR(item.unit_price)}/{item.unit}
                        {autoWholesale && <span className="ml-1.5 text-emerald-700 font-sans">Wholesale rate</span>}
                        {item.weight_label && <span className="ml-1.5 text-slate-400">· {item.weight_label}</span>}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateItemQty(item.key, item.quantity - (item.is_weight_based ? 0.25 : 1))}
                        className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="number"
                        step={item.is_weight_based ? '0.05' : '1'}
                        min="0.01"
                        value={item.quantity}
                        onChange={(e) => updateItemQty(item.key, Number(e.target.value))}
                        className="w-12 h-6 text-center text-xs font-mono tabular-nums border border-slate-200 rounded"
                        aria-label={`Quantity for ${item.name}`}
                      />
                      <button
                        type="button"
                        onClick={() => updateItemQty(item.key, item.quantity + (item.is_weight_based ? 0.25 : 1))}
                        className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center hover:bg-slate-100"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="w-18 text-right font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                      {formatINR(lineTotal)}
                    </div>
                    <button
                      type="button"
                      onClick={() => setCart((p) => p.filter((x) => x.key !== item.key))}
                      className="p-1 text-slate-400 hover:text-red-700 shrink-0"
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Totals & Payment Footer */}
          <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3 rounded-b-xl">
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Items ({cart.length}) · Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(subtotal)}</span>
              </div>

              {pricingResult && cart.length > 0 ? (
                <>
                  {pricingResult.item_discount_total > 0 && (
                    <div className="flex justify-between text-emerald-700 text-[11px]">
                      <span>Product / Offer Discounts</span>
                      <span className="font-mono tabular-nums">-{formatINR(pricingResult.item_discount_total)}</span>
                    </div>
                  )}
                  {pricingResult.bill_discount > 0 && (
                    <div className="flex justify-between text-emerald-700 text-[11px]">
                      <span>Bill / Store Offers</span>
                      <span className="font-mono tabular-nums">-{formatINR(pricingResult.bill_discount)}</span>
                    </div>
                  )}
                  {pricingResult.coupon_discount > 0 && (
                    <div className="flex justify-between text-emerald-700 text-[11px]">
                      <span>Coupon ({pricingResult.coupon_applied?.code || appliedCouponCode})</span>
                      <span className="font-mono tabular-nums">-{formatINR(pricingResult.coupon_discount)}</span>
                    </div>
                  )}
                  {pricingResult.applied_rules.length > 0 && (
                    <p className="text-[10px] text-[#B91C1C] leading-snug">
                      Applied: {pricingResult.applied_rules.join(' · ')}
                    </p>
                  )}
                </>
              ) : (
                billCalc.autoRules.length > 0 && (
                  <div className="flex justify-between text-emerald-700 text-[11px]">
                    <span className="truncate pr-2">Auto Rules: {billCalc.autoRules.join(', ')}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      -{formatINR(billCalc.autoBillDiscount + billCalc.categoryAutoSavings)}
                    </span>
                  </div>
                )
              )}

              {/* Promo Coupon Entry */}
              <div className="pt-1 space-y-1">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Tag className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Promo coupon code"
                      className="w-full h-7 pl-6 pr-2 text-[11px] font-mono uppercase rounded border border-slate-300 bg-white"
                    />
                  </div>
                  {appliedCouponCode ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedCouponCode('');
                        setCouponInput('');
                      }}
                      className="h-7 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700"
                    >
                      Clear
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!couponInput.trim() || cart.length === 0}
                      onClick={() => setAppliedCouponCode(couponInput.trim().toUpperCase())}
                      className="h-7 px-2.5 rounded bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-45 text-white text-[11px] font-medium"
                    >
                      Apply
                    </button>
                  )}
                </div>
                {pricingResult?.coupon_applied && (
                  <p className="text-[11px] text-emerald-700 font-medium">
                    Coupon {pricingResult.coupon_applied.code} active (-{formatINR(pricingResult.coupon_applied.discount_amount)})
                  </p>
                )}
                {pricingResult?.coupon_error && (
                  <p className="text-[11px] text-rose-600">{pricingResult.coupon_error}</p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-slate-600">
                <label htmlFor="pos-discount" className="whitespace-nowrap">
                  Bill Discount ₹ (F5){!canApplyDiscounts ? ' · Locked' : ''}
                </label>
                <input
                  id="pos-discount"
                  ref={discountRef}
                  type="number"
                  step="1"
                  min="0"
                  max={subtotal}
                  disabled={!canApplyDiscounts}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="w-24 h-7 px-2 text-right font-mono tabular-nums text-xs rounded border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
              {settings?.tax_enabled && (
                <div className="flex justify-between text-slate-600">
                  <span>Tax ({settings.default_tax_pct}%)</span>
                  <span className="font-mono tabular-nums">{formatINR(taxAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-[#252525] pt-2 border-t border-[#E4E4E7]">
                <span>Total Payable {pricingLoading && cart.length > 0 ? '…' : ''}</span>
                <span className="font-mono tabular-nums text-[#B91C1C]">{formatINR(grandTotal)}</span>
              </div>
            </div>

            {/* Payment Method Pill Buttons */}
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                disabled={settings?.payment_cash_enabled === false}
                onClick={() => setPaymentMethod('cash')}
                className={`flex items-center justify-center gap-1 h-9 rounded-full text-[11px] font-semibold border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  paymentMethod === 'cash'
                    ? 'bg-[#B91C1C] text-white border-[#B91C1C] shadow-sm'
                    : 'bg-white text-[#252525] border-[#E4E4E7] hover:bg-[#F7F7F8]'
                }`}
              >
                <Banknote className="w-3.5 h-3.5" />
                Cash
              </button>
              <button
                type="button"
                disabled={settings?.payment_paytm_enabled === false}
                onClick={() => {
                  setPaymentMethod('paytm_upi');
                  if (grandTotal > 0) setQrModal(true);
                }}
                className={`flex items-center justify-center gap-1 h-9 rounded-full text-[11px] font-semibold border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  paymentMethod === 'paytm_upi'
                    ? 'bg-[#16803C] text-white border-[#16803C] shadow-sm'
                    : 'bg-white text-[#252525] border-[#E4E4E7] hover:bg-[#F7F7F8]'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                UPI
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('credit')}
                className={`flex items-center justify-center gap-1 h-9 rounded-full text-[11px] font-semibold border transition-colors ${
                  paymentMethod === 'credit'
                    ? 'bg-[#D97706] text-white border-[#D97706] shadow-sm'
                    : 'bg-white text-[#252525] border-[#E4E4E7] hover:bg-[#F7F7F8]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                Credit
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('split');
                  if (splitCash === '' && splitUpi === '' && splitCredit === '' && grandTotal > 0) {
                    const half = Math.floor(grandTotal / 2);
                    setSplitCash(String(half));
                    setSplitUpi(String(Number((grandTotal - half).toFixed(2))));
                  }
                }}
                className={`flex items-center justify-center gap-1 h-9 rounded-full text-[11px] font-semibold border transition-colors ${
                  paymentMethod === 'split'
                    ? 'bg-[#252525] text-white border-[#252525] shadow-sm'
                    : 'bg-white text-[#252525] border-[#E4E4E7] hover:bg-[#F7F7F8]'
                }`}
              >
                Split
              </button>
            </div>

            {/* Contextual Payment Inputs */}
            {paymentMethod === 'cash' && grandTotal > 0 && (
              <div className="p-2.5 rounded-xl bg-white border border-[#E4E4E7] flex items-center justify-between gap-2 text-xs">
                <div className="flex-1">
                  <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">
                    Cash Received (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={cashTendered}
                    onChange={(e) => setCashTendered(e.target.value)}
                    placeholder={grandTotal.toFixed(0)}
                    className="w-full h-8 px-2.5 font-mono font-semibold text-xs rounded-full border border-[#E4E4E7]"
                  />
                </div>
                <div className="text-right shrink-0 pl-2">
                  <span className="block text-[10px] font-semibold text-[#71717A]">Change Return</span>
                  <span className={`font-mono text-sm font-bold tabular-nums ${cashChangeReturn > 0 ? 'text-[#16803C]' : 'text-[#252525]'}`}>
                    {formatINR(cashChangeReturn)}
                  </span>
                </div>
              </div>
            )}

            {paymentMethod === 'paytm_upi' && (
              <div className="p-2.5 rounded-xl bg-white border border-[#E4E4E7] space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#252525]">Paytm / UPI Reference</span>
                  <button type="button" onClick={() => setQrModal(true)} className="text-[#B91C1C] hover:underline font-semibold">
                    Show Store QR
                  </button>
                </div>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="UTR / Paytm transaction ref"
                  className="w-full h-8 px-3 font-mono text-xs rounded-full border border-[#E4E4E7]"
                />
                <label className="flex items-start gap-2 text-[11px] text-[#71717A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={soundboxVerified}
                    onChange={(e) => setSoundboxVerified(e.target.checked)}
                    className="mt-0.5 rounded border-[#E4E4E7] accent-[#B91C1C]"
                  />
                  <span>
                    Confirmed on Paytm Soundbox / merchant app
                    {settings?.payment_verification_required_for_upi && !paymentRef.trim()
                      ? ' (enter UTR above to mark Paid immediately; blank UTR saves as Verification Required)'
                      : ' (unchecked saves as Verification Required)'}
                  </span>
                </label>
              </div>
            )}

            {paymentMethod === 'credit' && (
              <div className="p-2.5 rounded-xl bg-white border border-[#E4E4E7] grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">Paid Now (₹)</label>
                  <input
                    type="number"
                    min="0"
                    max={grandTotal}
                    value={paidNow}
                    onChange={(e) => setPaidNow(e.target.value)}
                    placeholder="0"
                    className="w-full h-8 px-2.5 font-mono rounded-full border border-[#E4E4E7]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">Due Date</label>
                  <input
                    type="date"
                    value={creditDueDate}
                    onChange={(e) => setCreditDueDate(e.target.value)}
                    className="w-full h-8 px-2.5 font-mono rounded-full border border-[#E4E4E7]"
                  />
                </div>
              </div>
            )}

            {paymentMethod === 'split' && (
              <div className="p-3 rounded-2xl bg-white border border-[#E4E4E7] space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#252525]">Split Payment Allocation</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const half = Math.floor(grandTotal / 2);
                        setSplitCash(String(half));
                        setSplitUpi(String(Number((grandTotal - half).toFixed(2))));
                        setSplitCredit('');
                      }}
                      className="px-2 py-0.5 rounded-full bg-[#F4F4F5] hover:bg-zinc-200 text-[10px] font-semibold text-[#252525]"
                    >
                      50/50
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const rem = Math.max(0, Number((grandTotal - splitCashNum - splitUpiNum).toFixed(2)));
                        setSplitCredit(rem > 0 ? String(rem) : '');
                      }}
                      className="px-2 py-0.5 rounded-full bg-amber-50 hover:bg-amber-100 text-[10px] font-semibold text-[#D97706]"
                    >
                      Bal→Credit
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">Cash (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={splitCash}
                      onChange={(e) => setSplitCash(e.target.value)}
                      placeholder="0"
                      className="w-full h-8 px-2.5 font-mono text-xs rounded-full border border-[#E4E4E7]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">UPI (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={splitUpi}
                      onChange={(e) => setSplitUpi(e.target.value)}
                      placeholder="0"
                      className="w-full h-8 px-2.5 font-mono text-xs rounded-full border border-[#E4E4E7]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#71717A] mb-0.5">Credit (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={splitCredit}
                      onChange={(e) => setSplitCredit(e.target.value)}
                      placeholder="0"
                      className="w-full h-8 px-2.5 font-mono text-xs rounded-full border border-[#E4E4E7]"
                    />
                  </div>
                </div>

                {splitUpiNum > 0 && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={splitUpiRef}
                      onChange={(e) => setSplitUpiRef(e.target.value)}
                      placeholder="UPI UTR / ref (optional)"
                      className="flex-1 h-7 px-2.5 font-mono text-[11px] rounded-full border border-[#E4E4E7]"
                    />
                    <button
                      type="button"
                      onClick={() => setQrModal(true)}
                      className="text-[11px] font-semibold text-[#B91C1C] hover:underline shrink-0"
                    >
                      QR
                    </button>
                  </div>
                )}

                {splitCreditNum > 0 && !selectedCustomer && (
                  <button
                    type="button"
                    onClick={() => setCustomerModal(true)}
                    className="w-full text-left px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-[#D97706]"
                  >
                    Select a customer (F4) for ₹{splitCreditNum.toFixed(2)} credit balance →
                  </button>
                )}

                <div className="flex items-center justify-between pt-1.5 border-t border-zinc-100 text-[11px] font-mono tabular-nums">
                  <span className="text-[#71717A]">
                    Alloc: <strong className="text-[#252525]">{formatINR(splitAllocatedTotal)}</strong>
                  </span>
                  {splitRemaining > 0.01 ? (
                    <span className="text-[#B91C1C] font-bold">Due: {formatINR(splitRemaining)}</span>
                  ) : splitChange > 0.01 ? (
                    <span className="text-[#16803C] font-bold">Change: {formatINR(splitChange)}</span>
                  ) : (
                    <span className="text-[#16803C] font-bold">Matched ✓</span>
                  )}
                </div>
              </div>
            )}

            {/* Hold & Complete Actions */}
            <div className="grid grid-cols-12 gap-2 pt-1">
              <button
                type="button"
                onClick={handleHoldBill}
                disabled={cart.length === 0}
                className="col-span-4 inline-flex items-center justify-center gap-1 h-10 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] disabled:opacity-50 text-xs font-semibold text-[#252525]"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                Hold · F6
              </button>
              <button
                type="button"
                onClick={handleCompleteBill}
                disabled={!canCreateBills || checkingOut || cart.length === 0}
                title={!canCreateBills ? 'Requires Create Bills permission' : undefined}
                className="col-span-8 inline-flex items-center justify-center gap-1.5 h-10 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-50 text-white text-xs font-bold transition-colors shadow-sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                {!canCreateBills
                  ? 'Billing Locked'
                  : checkingOut
                  ? 'Processing...'
                  : 'Complete Bill · F10'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* WEIGHT-BASED & PRESET RUPEE PRICING MODAL */}
      <Modal
        open={Boolean(weightProduct)}
        onClose={() => setWeightProduct(null)}
        title={weightProduct ? `Select Weight · ${weightProduct.english_name}` : 'Weight'}
        subtitle={
          weightProduct
            ? `Rate: ${formatINR(pricingMode === 'wholesale' && weightProduct.wholesale_price > 0 ? weightProduct.wholesale_price : weightProduct.selling_price)} / ${weightProduct.unit} · Stock: ${weightProduct.stock_quantity} ${weightProduct.unit}`
            : ''
        }
        size="sm"
      >
        {weightProduct && (
          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium text-slate-700 mb-2">Quick Weights</p>
              <div className="grid grid-cols-5 gap-1.5">
                {WEIGHT_PRESETS.map((w) => {
                  const rate = pricingMode === 'wholesale' && weightProduct.wholesale_price > 0 ? weightProduct.wholesale_price : weightProduct.selling_price;
                  return (
                    <button
                      key={w.label}
                      type="button"
                      onClick={() => {
                        addProductToCart(weightProduct, w.qtyKg, w.label, true);
                        setWeightProduct(null);
                      }}
                      className="py-2 px-1 rounded-lg border border-[#E4E4E7] hover:border-[#B91C1C] hover:bg-[#FEF2F2]/60 text-center"
                    >
                      <div className="text-xs font-semibold text-[#252525]">{w.label}</div>
                      <div className="text-[10px] font-mono text-[#71717A]">₹{(rate * w.qtyKg).toFixed(0)}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#252525] mb-2">Preset Rupee Amounts</p>
              <div className="grid grid-cols-3 gap-2">
                {RUPEE_PRESETS.map((rs) => {
                  const rate = weightProduct.selling_price || 1;
                  const kg = Number((rs / rate).toFixed(3));
                  return (
                    <button
                      key={rs}
                      type="button"
                      onClick={() => {
                        addProductToCart(weightProduct, kg, `₹${rs} (${Math.round(kg * 1000)}g)`, true);
                        setWeightProduct(null);
                      }}
                      className="py-2 rounded-lg border border-[#E4E4E7] hover:border-[#B91C1C] hover:bg-[#FEF2F2]/60 text-center"
                    >
                      <div className="text-xs font-mono font-bold text-[#252525]">₹{rs}</div>
                      <div className="text-[10px] font-mono text-[#71717A]">≈ {Math.round(kg * 1000)}g</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#E4E4E7]">
              <div>
                <label className="block text-xs font-medium text-[#252525] mb-1">Custom Grams (g)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="10"
                    value={customGrams}
                    onChange={(e) => setCustomGrams(e.target.value)}
                    placeholder="e.g., 350"
                    className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-[#E4E4E7]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const g = Number(customGrams);
                      if (g > 0) {
                        addProductToCart(weightProduct, g / 1000, `${g}g`, true);
                        setWeightProduct(null);
                      }
                    }}
                    className="px-2.5 h-9 rounded-lg bg-[#252525] hover:bg-[#B91C1C] text-white text-xs font-medium"
                  >
                    Add
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#252525] mb-1">Custom Amount (₹)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="1"
                    value={customRupees}
                    onChange={(e) => setCustomRupees(e.target.value)}
                    placeholder="e.g., 50"
                    className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-[#E4E4E7]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const rs = Number(customRupees);
                      const rate = weightProduct.selling_price || 1;
                      if (rs > 0) {
                        const kg = Number((rs / rate).toFixed(3));
                        addProductToCart(weightProduct, kg, `₹${rs} (${Math.round(kg * 1000)}g)`, true);
                        setWeightProduct(null);
                      }
                    }}
                    className="px-2.5 h-9 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
              <Scale className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                Digital weighing scale ready (Web Serial API {'serial' in navigator ? 'supported on this browser' : 'requires Chrome/Edge desktop'}).
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* CUSTOMER SELECT / QUICK ADD MODAL (F4) */}
      <Modal open={customerModal} onClose={() => setCustomerModal(false)} title="Select or Add Customer (F4)" size="md">
        <div className="space-y-4">
          <input
            type="text"
            value={custSearch}
            onChange={(e) => setCustSearch(e.target.value)}
            placeholder="Search customer by name or mobile..."
            className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300"
          />
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {filteredCustomers.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No customers found. Create one below.</p>
            ) : (
              filteredCustomers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCustomer(c);
                    setPricingMode(c.pricing_tier || 'retail');
                    setCustomerModal(false);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-slate-50 text-xs"
                >
                  <div>
                    <p className="font-medium text-slate-900">{c.full_name}</p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      {c.mobile || 'No mobile'} · {c.pricing_tier}
                    </p>
                  </div>
                  {c.outstanding_balance > 0 && (
                    <span className="font-mono text-amber-700 font-medium">Due {formatINR(c.outstanding_balance)}</span>
                  )}
                </button>
              ))
            )}
          </div>
          <form onSubmit={handleQuickAddCustomer} className="pt-3 border-t border-slate-200 space-y-2.5">
            <p className="text-xs font-semibold text-slate-800">Quick Add New Customer</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                required
                value={quickCustName}
                onChange={(e) => setQuickCustName(e.target.value)}
                placeholder="Customer full name"
                className="h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
              <input
                value={quickCustMobile}
                onChange={(e) => setQuickCustMobile(e.target.value)}
                placeholder="Mobile number"
                className="h-9 px-3 text-xs font-mono rounded-lg border border-slate-300"
              />
            </div>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium">
              Add &amp; Select Customer
            </button>
          </form>
        </div>
      </Modal>

      {/* RESUME HELD BILL MODAL (F7) */}
      <Modal open={heldModal} onClose={() => setHeldModal(false)} title="Held Bills (F7)" size="md">
        {heldBills.length === 0 ? (
          <EmptyState title="No held bills" description="Press F6 while billing to temporarily park a customer's bill and serve the next customer." />
        ) : (
          <div className="divide-y divide-slate-100">
            {heldBills.map((hb) => (
              <div key={hb.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{hb.label}</p>
                  <p className="text-slate-500">
                    {hb.items.length} item(s) · {hb.pricing_mode} · Held by {hb.held_by}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleResumeBill(hb)}
                    className="h-8 px-3 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white font-medium"
                  >
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscardHeldTarget(hb)}
                    className="p-1.5 text-slate-400 hover:text-red-700"
                    aria-label="Discard held bill"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* PAYTM / UPI QR MODAL (F9) */}
      <Modal open={qrModal} onClose={() => setQrModal(false)} title="Paytm / UPI In-Store Payment" size="md">
        <div className="text-center space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
            <div className="text-left">
              <p className="text-[11px] text-slate-500">Payable Amount</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#B91C1C]">{formatINR(grandTotal)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs font-bold text-slate-900">{settings?.paytm_merchant_name || 'KAMALESH P'}</p>
              <div className="flex items-center justify-end gap-1.5 mt-0.5">
                <code className="text-[11px] font-mono text-slate-700 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                  {settings?.paytm_upi_id || 'paytm.s38mno4@pty'}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(settings?.paytm_upi_id || 'paytm.s38mno4@pty').catch(() => {});
                    notify('UPI ID copied to clipboard.', 'success');
                  }}
                  className="p-1 text-slate-500 hover:text-[#B91C1C]"
                  title="Copy UPI ID"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="rounded-lg border border-slate-200 p-2 bg-slate-50/70">
              <p className="text-[11px] font-semibold text-slate-700 mb-1.5">Official Store Paytm QR</p>
              <QrCodeDisplay
                src={settings?.paytm_qr_image_url || STORE_ASSETS.paytmQr}
                merchantName={settings?.paytm_merchant_name || 'KAMALESH P'}
                label={settings?.paytm_upi_id || 'paytm.s38mno4@pty'}
                size={190}
              />
            </div>
            <div className="rounded-lg border border-slate-200 p-2 bg-slate-50/70">
              <p className="text-[11px] font-semibold text-slate-700 mb-1.5">Exact Bill Amount QR</p>
              {upiString ? (
                <QrCodeDisplay value={upiString} size={172} label={`Pay exact ${formatINR(grandTotal)}`} />
              ) : (
                <div className="p-4 text-xs text-slate-500">Add items to generate exact-amount QR.</div>
              )}
            </div>
          </div>

          <div className="text-left space-y-2 text-xs pt-2 border-t border-slate-200">
            <label className="block font-medium text-slate-700">Transaction Reference / UTR Number</label>
            <input
              type="text"
              value={paymentRef}
              onChange={(e) => setPaymentRef(e.target.value)}
              placeholder="Enter 12-digit Paytm / UPI UTR reference"
              className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
            />
            <label className="flex items-start gap-2 text-[11px] text-slate-600 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={soundboxVerified}
                onChange={(e) => setSoundboxVerified(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 accent-[#B91C1C]"
              />
              <span>
                I heard the Paytm Soundbox alert / verified credit in the merchant app.
                {settings?.payment_verification_required_for_upi && !paymentRef.trim()
                  ? ' (Enter UTR above to confirm Paid immediately; blank UTR marks Verification Required.)'
                  : ' (Unchecked marks bill as "Verification Required".)'}
              </span>
            </label>
          </div>
          <button
            type="button"
            onClick={handleCompleteBill}
            disabled={checkingOut || cart.length === 0}
            className="w-full h-10 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
          >
            {checkingOut
              ? 'Saving...'
              : soundboxVerified && (!settings?.payment_verification_required_for_upi || paymentRef.trim())
              ? 'Confirm Paid & Print Bill'
              : 'Save as Verification Required'}
          </button>
        </div>
      </Modal>

      {/* KEYBOARD SHORTCUTS REFERENCE */}
      <Modal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} title="POS Keyboard Shortcuts" size="sm">
        <div className="grid grid-cols-2 gap-2 text-xs">
          {[
            ['F1', 'New Bill'],
            ['F2', 'Search Product'],
            ['F3', 'Barcode Entry'],
            ['F4', 'Customer Details'],
            ['F5', 'Bill Discount'],
            ['F6', 'Hold Bill'],
            ['F7', 'Resume Held Bill'],
            ['F8', 'Cash Payment'],
            ['F9', 'Paytm / Online QR'],
            ['F10', 'Complete Bill'],
            ['Esc', 'Close Popup'],
          ].map(([k, desc]) => (
            <div key={k} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-slate-700">{desc}</span>
              <kbd className="font-mono font-semibold text-slate-900 bg-white border border-slate-300 rounded px-1.5 py-0.5 text-[11px]">
                {k}
              </kbd>
            </div>
          ))}
        </div>
      </Modal>

      {/* PRINTABLE A4 / COMPACT INVOICE PREVIEW (Completed or Draft Customer Bill) */}
      <InvoiceModal
        order={completedOrder || draftPrintOrder}
        settings={settings}
        canPrint={canPrint}
        onClose={() => {
          setCompletedOrder(null);
          setDraftPrintOrder(null);
        }}
      />

      {/* A4 BARCODE LABEL SHEET DESIGNER (Generate & print sticky labels for barcode-less products) */}
      {barcodeSheetOpen && settings && (
        <BarcodeSheetModal
          open={barcodeSheetOpen}
          onClose={() => setBarcodeSheetOpen(false)}
          products={products}
          settings={settings}
          onProductsUpdated={loadPosData}
          onNotify={(msg, tone) => notify(msg, tone || 'info')}
        />
      )}

      {/* MOBILE CAMERA BARCODE SCANNER (CONTINUOUS) */}
      <BarcodeScannerModal
        open={cameraScanOpen}
        onClose={() => setCameraScanOpen(false)}
        onDetected={processScannedBarcode}
        continuous
        title="POS Camera Barcode Scanner"
        subtitle="Scan product barcodes continuously to add directly to full-page bill"
      />

      <ConfirmModal
        open={Boolean(discardHeldTarget)}
        onClose={() => setDiscardHeldTarget(null)}
        onConfirm={handleDiscardHeldBill}
        title="Discard Held Bill"
        message={
          discardHeldTarget
            ? `Discard held bill "${discardHeldTarget.label}" (${discardHeldTarget.items.length} items)?`
            : ''
        }
        confirmLabel="Discard"
        tone="danger"
        busy={discardingHeld}
      />

      {/* QUICK REGISTER UNKNOWN BARCODE PRODUCT MODAL */}
      <Modal
        open={quickRegOpen}
        onClose={() => setQuickRegOpen(false)}
        title="Quick Register Scanned Barcode"
        subtitle="Create product immediately and add it to the active POS bill"
        size="md"
      >
        <form onSubmit={handleQuickRegisterProduct} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Scanned Barcode *</label>
              <input
                required
                value={quickRegForm.barcode}
                onChange={(e) => setQuickRegForm({ ...quickRegForm, barcode: e.target.value })}
                className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Category *</label>
              <select
                value={quickRegForm.category}
                onChange={(e) => setQuickRegForm({ ...quickRegForm, category: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                {(settings?.categories?.length ? settings.categories : ['Grocery', 'Vegetables', 'Stationery', 'Household', 'Other Products']).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Product Name (English) *</label>
              <input
                required
                value={quickRegForm.english_name}
                onChange={(e) => setQuickRegForm({ ...quickRegForm, english_name: e.target.value })}
                placeholder="e.g., Britannia Good Day 100g"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Tamil Name (optional)</label>
              <input
                value={quickRegForm.tamil_name}
                onChange={(e) => setQuickRegForm({ ...quickRegForm, tamil_name: e.target.value })}
                placeholder="தமிழ் பெயர்"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Unit</label>
              <select
                value={quickRegForm.unit}
                onChange={(e) => setQuickRegForm({ ...quickRegForm, unit: e.target.value })}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
              >
                {(settings?.product_units?.length ? settings.product_units : ['pcs', 'pack', 'kg', 'g', 'l', 'ml', 'box']).map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Selling Price (₹) *</label>
              <input
                type="number"
                required
                min="0.5"
                step="0.5"
                value={quickRegForm.selling_price}
                onChange={(e) => setQuickRegForm({ ...quickRegForm, selling_price: e.target.value })}
                className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Buying Cost (₹)</label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={quickRegForm.buying_price}
                onChange={(e) => setQuickRegForm({ ...quickRegForm, buying_price: e.target.value })}
                placeholder="Auto 85%"
                className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Opening Stock *</label>
              <input
                type="number"
                required
                min="1"
                value={quickRegForm.stock_quantity}
                onChange={(e) => setQuickRegForm({ ...quickRegForm, stock_quantity: e.target.value })}
                className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={quickRegForm.is_weight_based}
              onChange={(e) => setQuickRegForm({ ...quickRegForm, is_weight_based: e.target.checked })}
              className="rounded accent-[#B91C1C]"
            />
            Loose / weight-based item (sold by grams/kg)
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setQuickRegOpen(false)} className="h-9 px-3.5 rounded-lg border border-slate-200 font-medium">
              Cancel
            </button>
            <button
              type="submit"
              disabled={quickRegSaving}
              className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold"
            >
              {quickRegSaving ? 'Saving...' : 'Save & Add to Bill'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Pack-Size Variant Picker Modal */}
      <Modal
        open={Boolean(variantPickerProduct)}
        onClose={() => setVariantPickerProduct(null)}
        title={variantPickerProduct?.english_name || 'Select Pack Size'}
        subtitle={
          variantPickerProduct
            ? `${variantPickerProduct.brand ? `${variantPickerProduct.brand} · ` : ''}Set quantity and tap a pack size to add to the bill`
            : ''
        }
        size="md"
      >
        {variantPickerProduct && (
          <div className="space-y-4">
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-[#F7F7F8] border border-[#E4E4E7]">
              <span className="text-xs font-semibold text-[#252525]">Quantity to Add</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVariantPickerQty((q) => Math.max(1, q - 1))}
                  className="w-8 h-8 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#FEE2E2] flex items-center justify-center"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-10 text-center font-mono font-bold text-sm text-[#252525]">
                  {variantPickerQty}
                </span>
                <button
                  type="button"
                  onClick={() => setVariantPickerQty((q) => Math.min(99, q + 1))}
                  className="w-8 h-8 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#FEE2E2] flex items-center justify-center"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(variantPickerProduct.variants || [])
                .filter((v) => v.is_active !== 0)
                .map((v) => {
                  const unpriced =
                    v.selling_price === null || v.selling_price === undefined || Number(v.selling_price) <= 0;
                  const noStock = Number(v.stock_quantity ?? 0) <= 0;
                  const disabled = unpriced || noStock;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        addProductToCart(
                          variantPickerProduct,
                          variantPickerQty,
                          '',
                          false,
                          undefined,
                          v,
                          v.barcode || ''
                        );
                        playBarcodeScanSound();
                        setLastScannedProduct(variantPickerProduct);
                        setVariantPickerProduct(null);
                        setVariantPickerQty(1);
                        setViewMode('full_bill');
                        focusBarcodeSoon();
                      }}
                      className="p-3.5 rounded-2xl border border-[#E4E4E7] hover:border-[#B91C1C] hover:bg-[#FEF2F2]/40 disabled:opacity-50 disabled:cursor-not-allowed text-left flex flex-col gap-1.5 transition-colors bg-white"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#252525]">{v.label}</span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            noStock
                              ? 'bg-[#FEF2F2] text-[#B91C1C]'
                              : unpriced
                              ? 'bg-[#FFFBEB] text-[#D97706]'
                              : 'bg-[#ECFDF5] text-[#16803C]'
                          }`}
                        >
                          {noStock ? 'Out' : unpriced ? 'Price Pending' : `${v.stock_quantity} ${v.unit}`}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-mono font-bold text-[#B91C1C]">
                          {unpriced ? 'Set price in Products' : formatINR(Number(v.selling_price))}
                        </span>
                        {v.mrp && v.selling_price && v.mrp > v.selling_price && (
                          <span className="text-[10px] font-mono line-through text-[#71717A]">
                            {formatINR(v.mrp)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] font-mono text-[#71717A] truncate">
                          {v.barcode ? `BC: ${v.barcode}` : 'No barcode yet'}
                        </span>
                        {!disabled && (
                          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#B91C1C] text-white">
                            Add {variantPickerQty}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </Modal>

      {/* NEW BILL Confirmation Guard when Active Cart is Non-Empty */}
      <Modal
        open={newBillConfirmOpen}
        onClose={() => setNewBillConfirmOpen(false)}
        title="Current Bill Has Unsaved Items"
        subtitle={`${cart.length} item(s) totaling ${formatINR(grandTotal)} are currently in this bill.`}
        size="sm"
      >
        <div className="space-y-3 text-xs text-[#71717A]">
          <p>
            Choose whether to put the current bill on hold so you can resume it later, or clear it and start a fresh bill number.
          </p>
          <div className="flex flex-col gap-2 pt-2">
            <button
              type="button"
              onClick={async () => {
                setNewBillConfirmOpen(false);
                await handleHoldBill();
                await executeStartNewBill();
              }}
              className="w-full h-10 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold"
            >
              Hold Current Bill &amp; Start NEW BILL
            </button>
            <button
              type="button"
              onClick={async () => {
                setNewBillConfirmOpen(false);
                await executeStartNewBill();
              }}
              className="w-full h-10 rounded-full border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-semibold"
            >
              Discard Current Items &amp; Start NEW BILL
            </button>
            <button
              type="button"
              onClick={() => setNewBillConfirmOpen(false)}
              className="w-full h-9 rounded-full border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-[#252525] font-medium"
            >
              Cancel &amp; Keep Current Bill
            </button>
          </div>
        </div>
      </Modal>

      {/* Unknown Barcode -> Assign to Existing Product Variant Modal (never creates duplicate products) */}
      <Modal
        open={Boolean(assignBarcodeModal)}
        onClose={() => setAssignBarcodeModal(null)}
        title="Assign Scanned Barcode to Existing Variant"
        subtitle={
          assignBarcodeModal
            ? `Barcode: ${assignBarcodeModal.code} · Search and attach to the exact existing pack size.`
            : ''
        }
        size="md"
      >
        {assignBarcodeModal && (
          <div className="space-y-3.5 text-xs">
            <div className="relative">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={assignBarcodeModal.search}
                onChange={(e) =>
                  setAssignBarcodeModal((m) =>
                    m ? { ...m, search: e.target.value, selectedProduct: null, selectedVariantId: null } : m
                  )
                }
                placeholder="Search existing product by English/Tamil name, brand, or code..."
                className="w-full h-10 pl-9 pr-3 rounded-full border border-[#E4E4E7] bg-white"
              />
            </div>

            {!assignBarcodeModal.selectedProduct ? (
              <div className="max-h-64 overflow-y-auto divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-2xl">
                {products
                  .filter((p) => {
                    const q = assignBarcodeModal.search.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.english_name.toLowerCase().includes(q) ||
                      (p.tamil_name || '').toLowerCase().includes(q) ||
                      (p.brand || '').toLowerCase().includes(q) ||
                      p.product_code.toLowerCase().includes(q)
                    );
                  })
                  .slice(0, 25)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        const firstVar = (p.variants || []).find((v) => v.is_active !== 0) || null;
                        setAssignBarcodeModal((m) =>
                          m
                            ? {
                                ...m,
                                selectedProduct: p,
                                selectedVariantId: firstVar?.id ?? null,
                              }
                            : m
                        );
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-[#FEF2F2]/60 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#252525] truncate">{p.english_name}</div>
                        <div className="text-[11px] text-[#71717A] truncate">
                          {p.brand ? `${p.brand} · ` : ''}
                          {p.category} · {p.product_code}
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F4F4F5] text-[#252525] shrink-0">
                        {(p.variants || []).length} size{(p.variants || []).length === 1 ? '' : 's'}
                      </span>
                    </button>
                  ))}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-[#F7F7F8] border border-[#E4E4E7] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#252525]">{assignBarcodeModal.selectedProduct.english_name}</div>
                    <div className="text-[11px] text-[#71717A]">
                      {assignBarcodeModal.selectedProduct.brand} · {assignBarcodeModal.selectedProduct.product_code}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAssignBarcodeModal((m) =>
                        m ? { ...m, selectedProduct: null, selectedVariantId: null } : m
                      )
                    }
                    className="text-[#B91C1C] font-semibold hover:underline"
                  >
                    Change
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(assignBarcodeModal.selectedProduct.variants || [])
                    .filter((v) => v.is_active !== 0)
                    .map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() =>
                          setAssignBarcodeModal((m) => (m ? { ...m, selectedVariantId: v.id } : m))
                        }
                        className={`p-3 rounded-2xl border text-left transition-colors ${
                          assignBarcodeModal.selectedVariantId === v.id
                            ? 'border-[#B91C1C] bg-[#FEF2F2]'
                            : 'border-[#E4E4E7] bg-white hover:bg-[#F7F7F8]'
                        }`}
                      >
                        <div className="font-bold text-[#252525]">{v.label}</div>
                        <div className="text-[11px] text-[#71717A] font-mono">
                          Stock: {v.stock_quantity} {v.unit} · {v.barcode ? `Current: ${v.barcode}` : 'Unassigned'}
                        </div>
                      </button>
                    ))}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[#E4E4E7]">
                  <button
                    type="button"
                    onClick={() => setAssignBarcodeModal(null)}
                    className="h-9 px-4 rounded-full border border-[#E4E4E7] bg-white text-[#252525] font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!assignBarcodeModal.selectedVariantId || assignBarcodeModal.saving}
                    onClick={handleAssignBarcodeToVariant}
                    className="h-9 px-5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-50 text-white font-semibold"
                  >
                    {assignBarcodeModal.saving ? 'Assigning...' : 'Assign Barcode & Add to Bill'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
