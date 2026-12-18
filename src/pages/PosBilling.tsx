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
  StoreSettings,
} from '../types';
import {
  apiFetch,
  buildUpiUri,
  formatINR,
  formatNumberIN,
  parseVoiceProductQuery,
  type ParsedVoiceCommand,
} from '../lib/api';
import { lookupProductByBarcode, normalizeScannedBarcode } from '../lib/barcodeLookup';
import { STORE_ASSETS } from '../lib/assets';
import { ConfirmModal, EmptyState, Modal, SafeImage, useToast } from '../components/UiPrimitives';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import { InvoiceModal } from '../components/InvoiceModal';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';

interface PosBillingProps {
  settings: StoreSettings | null;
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

  // Current bill state
  const [billKey, setBillKey] = useState<string>(() => crypto.randomUUID());
  const [cart, setCart] = useState<PosCartItem[]>([]);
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
  const [paidNow, setPaidNow] = useState('');
  const [creditDueDate, setCreditDueDate] = useState('');
  const [billNotes, setBillNotes] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);

  // Modals
  const [weightProduct, setWeightProduct] = useState<Product | null>(null);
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

  // Input refs & USB HID burst buffer
  const searchRef = useRef<HTMLInputElement | null>(null);
  const barcodeRef = useRef<HTMLInputElement | null>(null);
  const discountRef = useRef<HTMLInputElement | null>(null);
  const hidBufferRef = useRef<{ chars: string; lastTs: number }>({ chars: '', lastTs: 0 });
  const lastScanToastRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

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
      return (
        p.english_name.toLowerCase().includes(q) ||
        (p.tamil_name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q)
      );
    });
  }, [products, search, category, catalogMode]);

  const addProductToCart = useCallback(
    (p: Product, qty = 1, weightLabel = '', forceCustomKey = false, customPriceOverride?: number) => {
      if (p.stock_quantity <= 0) {
        notify(`"${p.english_name}" is out of stock.`, 'error');
        return;
      }
      const discPct = selectedCustomer?.special_discount_pct || 0;
      const key = forceCustomKey ? `p-${p.id}-${weightLabel}-${Date.now()}` : `p-${p.id}`;

      setCart((prev) => {
        const existingIdx = prev.findIndex((i) => i.key === key);
        if (existingIdx >= 0) {
          const cur = prev[existingIdx];
          const nextQty = Number((cur.quantity + qty).toFixed(4));
          if (nextQty > p.stock_quantity + 0.0001) {
            notify(`Only ${p.stock_quantity} ${p.unit} of "${p.english_name}" available.`, 'error');
            return prev;
          }
          const updated = {
            ...cur,
            quantity: nextQty,
            unit_price: computeUnitPrice(cur, nextQty, pricingMode, discPct),
          };
          return prev.map((it, i) => (i === existingIdx ? updated : it));
        }
        if (qty > p.stock_quantity + 0.0001) {
          notify(`Only ${p.stock_quantity} ${p.unit} of "${p.english_name}" available.`, 'error');
          return prev;
        }
        const draft: PosCartItem = {
          key,
          item_type: 'product',
          product_id: p.id,
          category: p.category,
          name: p.english_name,
          tamil_name: p.tamil_name || '',
          unit: p.unit,
          quantity: Number(qty.toFixed(4)),
          retail_price: p.selling_price,
          wholesale_price: p.wholesale_price,
          wholesale_min_qty: p.wholesale_min_qty,
          special_price: p.special_price,
          unit_price: p.selling_price,
          max_stock: p.stock_quantity,
          discount_amount: 0,
          weight_label: weightLabel,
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
    if (p.stock_quantity <= 0) {
      notify(`"${p.english_name}" is out of stock.`, 'error');
      return;
    }
    if (p.is_weight_based || p.unit === 'kg') {
      setWeightProduct(p);
      setCustomGrams('');
      setCustomRupees('');
    } else {
      addProductToCart(p, 1);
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

  // Unified barcode resolution path (Camera + USB HID + manual entry)
  const processScannedBarcode = useCallback(
    async (rawCode: string) => {
      if (!canBarcode) {
        notify('Barcode scanning permission is disabled for your account.', 'error');
        return;
      }
      const code = normalizeScannedBarcode(rawCode);
      if (!code) return;

      const now = Date.now();
      if (lastScanToastRef.current.code === code && now - lastScanToastRef.current.at < 700) {
        return;
      }
      lastScanToastRef.current = { code, at: now };

      const result = await lookupProductByBarcode(code, products);
      if (result.found && result.product) {
        setUnknownBarcode(null);
        setLastScannedProduct(result.product);
        addProductToCart(result.product, 1);
        notify(`Scanned: ${result.product.english_name}`, 'success');
      } else {
        setLastScannedProduct(null);
        setUnknownBarcode({
          code: result.code || code,
          reason: result.reason,
          message: result.message || `Barcode "${code}" not found.`,
        });
        notify(result.message || `Barcode "${code}" not found.`, 'error');
      }
    },
    [canBarcode, products, addProductToCart, notify]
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

  const resetBill = useCallback(() => {
    setCart([]);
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
    setPaidNow('');
    setCreditDueDate('');
    setBillNotes('');
    setVoiceParsed(null);
    setBillKey(crypto.randomUUID());
  }, [settings]);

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
    if (cart.length === 0) {
      notify('Add at least one item to complete the bill.', 'error');
      return;
    }
    if (paymentMethod === 'credit' && !selectedCustomer) {
      notify('Select or add a customer (F4) for credit ledger billing.', 'error');
      setCustomerModal(true);
      return;
    }
    setCheckingOut(true);
    try {
      const res = await apiFetch<{ order: OrderRecord; duplicate: boolean }>('/api/pos/checkout', {
        method: 'POST',
        json: {
          idempotency_key: billKey,
          customer_id: selectedCustomer?.id ?? null,
          customer_name: selectedCustomer?.full_name || 'Walk-in Customer',
          customer_mobile: selectedCustomer?.mobile || '',
          delivery_address: selectedCustomer?.address || '',
          delivery_type: 'counter',
          pricing_mode: pricingMode,
          discount_amount: parsedDiscount,
          coupon_code: appliedCouponCode || undefined,
          payment_method: paymentMethod,
          payment_reference: paymentRef.trim(),
          paid_amount: paymentMethod === 'credit' ? Number(paidNow || 0) : undefined,
          mark_paid_confirmed: paymentMethod === 'cash' ? true : paymentMethod === 'paytm_upi' ? soundboxVerified : false,
          credit_due_date: creditDueDate || null,
          notes: billNotes,
          items: cart.map((i) => ({
            item_type: i.item_type,
            product_id: i.product_id,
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
      setCompletedOrder(res.order);
      setQrModal(false);
      resetBill();
      await loadPosData();
    } catch (err: any) {
      notify(err.message || 'Billing failed. No stock was deducted.', 'error');
    } finally {
      setCheckingOut(false);
    }
  }, [
    cart,
    paymentMethod,
    selectedCustomer,
    billKey,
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
        resetBill();
        notify('Started a new bill.', 'info');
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

  return (
    <div className="space-y-4">
      {/* Compact POS Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight">POS Billing Counter</h1>
          <p className="text-xs text-[#5A635C]">
            Keyboard-first billing · USB barcode scanner ready · Tamil &amp; English voice search
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
          >
            <Keyboard className="w-3.5 h-3.5" />
            Shortcuts (F1–F10)
          </button>
          <button
            type="button"
            onClick={() => setHeldModal(true)}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            Resume ({heldBills.length}) · F7
          </button>
          <button
            type="button"
            onClick={resetBill}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New Bill · F1
          </button>
        </div>
      </div>

      {/* Main 2-Column POS Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* LEFT SECTION: Search, Barcode, Voice, Categories, Product Grid */}
        <div className="xl:col-span-7 2xl:col-span-8 bg-white border border-[#E6E2D3] rounded-xl p-4 flex flex-col gap-3.5 min-h-[620px]">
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
                  <ScanBarcode className="w-4 h-4 text-[#174D35] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={barcodeRef}
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    onKeyDown={handleBarcodeScan}
                    placeholder="USB scan / enter barcode (F3)"
                    className="w-full h-10 pl-9 pr-3 text-sm font-mono rounded-lg border border-[#39865A]/45 bg-[#FAF8F0] focus:bg-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setCameraScanOpen(true)}
                  title="Scan barcode using phone or device camera"
                  className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium shrink-0"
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
              <div className="flex items-center gap-2 shrink-0">
                {canManageProducts && unknownBarcode.reason === 'not_found' && (
                  <>
                    <button
                      type="button"
                      onClick={() => openQuickRegisterModal(unknownBarcode.code)}
                      className="h-7 px-2.5 rounded-md bg-[#174D35] hover:bg-[#113B29] text-white font-medium"
                    >
                      Quick Register Product
                    </button>
                    {onNavigateToProducts && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(unknownBarcode.code).catch(() => {});
                          notify(`Barcode ${unknownBarcode.code} copied — register it in Products.`, 'info');
                          onNavigateToProducts();
                        }}
                        className="h-7 px-2.5 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-medium"
                      >
                        Products Page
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
            <div className="px-3 py-2 rounded-lg bg-[#F5EDD6]/70 border border-[#D5A642]/50 flex flex-wrap items-center justify-between gap-2 text-xs">
              {(() => {
                const target = liveBarcodeMatch || lastScannedProduct!;
                return (
                  <>
                    <div className="flex items-center gap-2 min-w-0">
                      <ScanBarcode className="w-3.5 h-3.5 text-[#174D35] shrink-0" />
                      <span className="font-mono text-[11px] text-[#174D35] font-semibold shrink-0">
                        {target.barcode || target.product_code}
                      </span>
                      <span className="font-semibold text-[#252B27] truncate">
                        {target.english_name}
                        {target.tamil_name ? ` (${target.tamil_name})` : ''}
                      </span>
                      <span className="font-mono text-[#5A635C] shrink-0">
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
                          className="h-7 px-2.5 rounded-md bg-[#174D35] hover:bg-[#113B29] text-white font-medium"
                        >
                          Add to Bill
                        </button>
                      )}
                      {!liveBarcodeMatch && (
                        <button
                          type="button"
                          onClick={() => setLastScannedProduct(null)}
                          className="text-[#5A635C] hover:text-[#252B27]"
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
            <div className="p-3 rounded-lg bg-[#FAF8F0] border border-[#E6E2D3] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-[#5A635C]">Heard:</span>{' '}
                <strong className="text-[#252B27]">&ldquo;{voiceParsed.raw}&rdquo;</strong>
                {voiceParsed.quantity !== null && (
                  <span className="text-[#174D35] font-mono ml-2">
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
                    className="h-7 px-3 rounded-md bg-[#174D35] hover:bg-[#113B29] text-white font-medium"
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
                  className="text-[#5A635C] hover:text-[#252B27]"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Mode Tabs & Category Shortcuts */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6E2D3]">
            <div className="flex items-center gap-1 p-1 bg-[#EFECE0] rounded-lg">
              <button
                type="button"
                onClick={() => setCatalogMode('products')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                  catalogMode === 'products' ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
                }`}
              >
                All ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setCatalogMode('quick')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md ${
                  catalogMode === 'quick' ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
                }`}
              >
                Quick Items
              </button>
              <button
                type="button"
                onClick={() => setCatalogMode('combos')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md ${
                  catalogMode === 'combos' ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C]'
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
                        ? 'bg-[#174D35] text-white'
                        : 'text-[#5A635C] hover:bg-[#EFECE0] hover:text-[#252B27]'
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
                  <div key={i} className="h-32 rounded-lg bg-[#EFECE0] animate-pulse" />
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
                      className="text-left p-3 rounded-lg border border-[#E6E2D3] hover:border-[#174D35] hover:bg-[#FAF8F0] disabled:opacity-50 transition-colors flex flex-col justify-between min-h-[116px]"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#252B27] line-clamp-1">{c.name}</p>
                        {c.tamil_name && <p className="text-[11px] text-[#5A635C] line-clamp-1">{c.tamil_name}</p>}
                        <p className="text-[10px] text-[#5A635C] mt-1">{c.items.length} ingredients</p>
                      </div>
                      <div className="flex items-end justify-between mt-3 pt-2 border-t border-[#E6E2D3]">
                        <span className="text-sm font-mono font-bold text-[#252B27] tabular-nums">
                          {formatINR(c.selling_price)}
                        </span>
                        <span className={`text-[10px] font-mono ${c.available_stock > 0 ? 'text-[#174D35]' : 'text-red-700'}`}>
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
                  const out = p.stock_quantity <= 0;
                  const low = !out && p.stock_quantity <= p.low_stock_threshold;
                  const showPrice = pricingMode === 'wholesale' && p.wholesale_price > 0 ? p.wholesale_price : p.selling_price;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={out}
                      onClick={() => handleProductClick(p)}
                      className="text-left rounded-lg border border-[#E6E2D3] hover:border-[#174D35] hover:bg-[#FAF8F0] disabled:opacity-45 disabled:cursor-not-allowed transition-colors overflow-hidden flex flex-col bg-white"
                    >
                      {p.image_url && (
                        <SafeImage src={p.image_url} alt={p.english_name} className="w-full h-20 object-cover border-b border-[#E6E2D3]" />
                      )}
                      <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#252B27] line-clamp-2 leading-snug">
                            {p.english_name}
                          </p>
                          {(p.brand || p.product_size) && (
                            <p className="text-[10px] font-medium text-[#39865A] line-clamp-1 mt-0.5">
                              {[p.brand, p.product_size].filter(Boolean).join(' · ')}
                            </p>
                          )}
                          {p.tamil_name && (
                            <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{p.tamil_name}</p>
                          )}
                        </div>
                        <div className="flex items-baseline justify-between gap-1 pt-1.5 border-t border-slate-100">
                          <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                            {formatINR(showPrice)}
                            <span className="text-[10px] font-normal text-slate-400">/{p.unit}</span>
                          </span>
                          <span
                            className={`text-[10px] font-mono tabular-nums ${
                              out ? 'text-red-700' : low ? 'text-amber-700' : 'text-slate-500'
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
                    <p className="text-[10px] text-[#174D35] leading-snug">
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
                      className="h-7 px-2.5 rounded bg-[#174D35] hover:bg-[#113B29] disabled:opacity-45 text-white text-[11px] font-medium"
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
              <div className="flex justify-between text-base font-bold text-[#252B27] pt-2 border-t border-[#E6E2D3]">
                <span>Total Payable {pricingLoading && cart.length > 0 ? '…' : ''}</span>
                <span className="font-mono tabular-nums text-[#174D35]">{formatINR(grandTotal)}</span>
              </div>
            </div>

            {/* Payment Method Buttons */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={settings?.payment_cash_enabled === false}
                onClick={() => setPaymentMethod('cash')}
                className={`flex items-center justify-center gap-1 h-9 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  paymentMethod === 'cash'
                    ? 'bg-[#174D35] text-white border-[#174D35]'
                    : 'bg-white text-[#252B27] border-[#E6E2D3] hover:bg-[#FAF8F0]'
                }`}
              >
                <Banknote className="w-3.5 h-3.5" />
                Cash · F8
              </button>
              <button
                type="button"
                disabled={settings?.payment_paytm_enabled === false}
                onClick={() => {
                  setPaymentMethod('paytm_upi');
                  if (grandTotal > 0) setQrModal(true);
                }}
                className={`flex items-center justify-center gap-1 h-9 rounded-lg text-xs font-medium border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                  paymentMethod === 'paytm_upi'
                    ? 'bg-[#174D35] text-white border-[#174D35]'
                    : 'bg-white text-[#252B27] border-[#E6E2D3] hover:bg-[#FAF8F0]'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                Paytm · F9
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('credit')}
                className={`flex items-center justify-center gap-1 h-9 rounded-lg text-xs font-medium border transition-colors ${
                  paymentMethod === 'credit'
                    ? 'bg-[#174D35] text-white border-[#174D35]'
                    : 'bg-white text-[#252B27] border-[#E6E2D3] hover:bg-[#FAF8F0]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                Credit
              </button>
            </div>

            {/* Contextual Payment Inputs */}
            {paymentMethod === 'paytm_upi' && (
              <div className="p-2.5 rounded-lg bg-white border border-[#E6E2D3] space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#252B27]">Paytm / UPI Reference</span>
                  <button type="button" onClick={() => setQrModal(true)} className="text-[#174D35] hover:underline font-medium">
                    Show Store QR
                  </button>
                </div>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="UTR / Paytm transaction ref"
                  className="w-full h-8 px-2.5 font-mono text-xs rounded border border-[#E6E2D3]"
                />
                <label className="flex items-start gap-2 text-[11px] text-[#5A635C] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={soundboxVerified}
                    onChange={(e) => setSoundboxVerified(e.target.checked)}
                    className="mt-0.5 rounded border-[#E6E2D3] accent-[#174D35]"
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
              <div className="p-2.5 rounded-lg bg-white border border-[#E6E2D3] grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className="block text-[11px] text-[#5A635C] mb-0.5">Paid Now (₹)</label>
                  <input
                    type="number"
                    min="0"
                    max={grandTotal}
                    value={paidNow}
                    onChange={(e) => setPaidNow(e.target.value)}
                    placeholder="0"
                    className="w-full h-8 px-2 font-mono rounded border border-[#E6E2D3]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#5A635C] mb-0.5">Due Date</label>
                  <input
                    type="date"
                    value={creditDueDate}
                    onChange={(e) => setCreditDueDate(e.target.value)}
                    className="w-full h-8 px-2 font-mono rounded border border-[#E6E2D3]"
                  />
                </div>
              </div>
            )}

            {/* Hold & Complete Actions */}
            <div className="grid grid-cols-12 gap-2 pt-1">
              <button
                type="button"
                onClick={handleHoldBill}
                disabled={cart.length === 0}
                className="col-span-4 inline-flex items-center justify-center gap-1 h-10 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] disabled:opacity-50 text-xs font-medium text-[#252B27]"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                Hold · F6
              </button>
              <button
                type="button"
                onClick={handleCompleteBill}
                disabled={!canCreateBills || checkingOut || cart.length === 0}
                title={!canCreateBills ? 'Requires Create Bills permission' : undefined}
                className="col-span-8 inline-flex items-center justify-center gap-1.5 h-10 rounded-lg bg-[#174D35] hover:bg-[#113B29] disabled:opacity-50 text-white text-xs font-semibold transition-colors"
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
                      className="py-2 px-1 rounded-lg border border-[#E6E2D3] hover:border-[#174D35] hover:bg-[#F5EDD6]/60 text-center"
                    >
                      <div className="text-xs font-semibold text-[#252B27]">{w.label}</div>
                      <div className="text-[10px] font-mono text-[#5A635C]">₹{(rate * w.qtyKg).toFixed(0)}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-[#252B27] mb-2">Preset Rupee Amounts</p>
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
                      className="py-2 rounded-lg border border-[#E6E2D3] hover:border-[#174D35] hover:bg-[#F5EDD6]/60 text-center"
                    >
                      <div className="text-xs font-mono font-bold text-[#252B27]">₹{rs}</div>
                      <div className="text-[10px] font-mono text-[#5A635C]">≈ {Math.round(kg * 1000)}g</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#E6E2D3]">
              <div>
                <label className="block text-xs font-medium text-[#252B27] mb-1">Custom Grams (g)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="10"
                    value={customGrams}
                    onChange={(e) => setCustomGrams(e.target.value)}
                    placeholder="e.g., 350"
                    className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-[#E6E2D3]"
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
                    className="px-2.5 h-9 rounded-lg bg-[#252B27] hover:bg-[#174D35] text-white text-xs font-medium"
                  >
                    Add
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#252B27] mb-1">Custom Amount (₹)</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="1"
                    value={customRupees}
                    onChange={(e) => setCustomRupees(e.target.value)}
                    placeholder="e.g., 50"
                    className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-[#E6E2D3]"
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
                    className="px-2.5 h-9 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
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
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium">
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
                    className="h-8 px-3 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white font-medium"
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
              <p className="text-2xl font-bold font-mono tabular-nums text-[#174D35]">{formatINR(grandTotal)}</p>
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
                  className="p-1 text-slate-500 hover:text-[#174D35]"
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
                className="mt-0.5 rounded border-slate-300 accent-[#174D35]"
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
            className="w-full h-10 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-semibold"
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

      {/* PRINTABLE A4 / COMPACT INVOICE PREVIEW */}
      <InvoiceModal
        order={completedOrder}
        settings={settings}
        canPrint={canPrint}
        onClose={() => setCompletedOrder(null)}
      />

      {/* MOBILE CAMERA BARCODE SCANNER (CONTINUOUS) */}
      <BarcodeScannerModal
        open={cameraScanOpen}
        onClose={() => setCameraScanOpen(false)}
        onDetected={processScannedBarcode}
        continuous
        title="POS Camera Barcode Scanner"
        subtitle="Scan product barcodes continuously to add directly to bill"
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
              className="rounded accent-[#174D35]"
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
              className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white font-semibold"
            >
              {quickRegSaving ? 'Saving...' : 'Save & Add to Bill'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
