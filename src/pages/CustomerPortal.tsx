import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ShoppingBag,
  Search,
  Heart,
  Plus,
  Minus,
  Trash2,
  X,
  ClipboardList,
  Printer,
  MessageSquarePlus,
  User,
  LogOut,
  MapPin,
  Upload,
  FileText,
  CheckCircle2,
  AlertCircle,
  Scale,
  Package,
  Truck,
  Bell,
  Layers,
  CreditCard,
  Droplets,
  Copy,
  QrCode,
  Tag,
  Ticket,
  Sparkles,
  MessageCircle,
  Phone,
  Home,
  LayoutGrid,
  BookOpen,
  ShoppingBasket,
  ArrowLeftRight,
  Smartphone,
  Boxes,
  Lock,
  RotateCcw,
} from 'lucide-react';
import type {
  AuthUser,
  Combo,
  Coupon,
  CustomerAddress,
  CustomerRecord,
  LedgerEntry,
  OrderRecord,
  PricingCalculationResponse,
  PrintRequest,
  Product,
  ProductRequestRecord,
  StoreNotification,
  StoreOffer,
  StoreSettings,
} from '../types';
import { PRODUCT_CATEGORIES } from '../types';
import {
  apiFetch,
  buildUpiUri,
  buildWhatsAppUrl,
  formatDateIST,
  formatDateTimeIST,
  formatINR,
  formatNumberIN,
  resolveApiUrl,
} from '../lib/api';
import { STORE_ASSETS } from '../lib/assets';
import { captureCurrentLocationWithAddress } from '../lib/geolocation';
import { ConfirmModal, EmptyState, Modal, SafeImage, StatusText, useToast } from '../components/UiPrimitives';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import { InvoiceModal } from '../components/InvoiceModal';
import { AddressAutocompleteField, DeliveryPinMap } from '../components/GoogleMapsWidgets';
import { BrandLogo } from '../components/BrandLogo';

type CustomerTab = 'shop' | 'orders' | 'print' | 'request' | 'account';

interface CartItem {
  key: string;
  item_type: 'product' | 'combo';
  product_id?: number;
  combo_id?: number;
  category?: string;
  name: string;
  tamil_name: string;
  image_url: string;
  unit: string;
  quantity: number;
  retail_price: number;
  wholesale_price: number;
  wholesale_min_qty: number;
  special_price: number | null;
  max_stock: number;
  weight_label: string;
  is_weight_based: boolean;
}

interface CustomerPortalProps {
  user: AuthUser;
  settings: StoreSettings | null;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
}

const ORDER_STEPS = [
  'Order Placed',
  'Accepted',
  'Preparing',
  'Ready for Dispatch',
  'Out for Delivery',
  'Delivered',
] as const;

const WEIGHT_PRESETS = [
  { label: '100g', qty: 0.1 },
  { label: '250g', qty: 0.25 },
  { label: '500g', qty: 0.5 },
  { label: '750g', qty: 0.75 },
  { label: '1kg', qty: 1 },
  { label: '2kg', qty: 2 },
];

function computeUnitPrice(
  item: {
    retail_price: number;
    wholesale_price: number;
    wholesale_min_qty: number;
    special_price: number | null;
  },
  qty: number,
  user: AuthUser
): number {
  const retail = Number(item.retail_price || 0);
  const wholesale = Number(item.wholesale_price || retail);
  const minQty = Number(item.wholesale_min_qty || 10);
  if (user.pricing_tier === 'special') {
    if (item.special_price !== null && item.special_price > 0) return item.special_price;
    if (user.special_discount_pct > 0) {
      return Math.round(retail * (1 - Math.min(user.special_discount_pct, 50) / 100) * 100) / 100;
    }
    return Math.min(retail, wholesale > 0 ? wholesale : retail);
  }
  if (user.pricing_tier === 'wholesale' && wholesale > 0) return wholesale;
  if (wholesale > 0 && minQty > 0 && qty >= minQty) return wholesale;
  return retail;
}

function resolveProductBannerPrice(product: Product, baseUnitPrice: number): {
  finalPrice: number;
  strikePrice: number | null;
  badgeText: string;
} {
  const now = Date.now();
  const startOk = !product.offer_start_at || new Date(product.offer_start_at).getTime() <= now;
  const endOk = !product.offer_end_at || new Date(product.offer_end_at).getTime() >= now;
  if (product.offer_active && startOk && endOk) {
    if (product.offer_type === 'percentage' && Number(product.offer_value || 0) > 0) {
      const pct = Math.min(80, Number(product.offer_value));
      const discounted = Math.round(baseUnitPrice * (1 - pct / 100) * 100) / 100;
      return {
        finalPrice: discounted,
        strikePrice: baseUnitPrice,
        badgeText: product.offer_badge || `${pct}% OFF`,
      };
    }
    if (product.offer_type === 'flat' && Number(product.offer_value || 0) > 0) {
      const disc = Math.max(0, baseUnitPrice - Number(product.offer_value));
      return {
        finalPrice: disc,
        strikePrice: baseUnitPrice,
        badgeText: product.offer_badge || `Save ₹${Number(product.offer_value)}`,
      };
    }
    if (product.offer_type === 'bogo' && Number(product.offer_buy_qty || 0) > 0 && Number(product.offer_get_qty || 0) > 0) {
      return {
        finalPrice: baseUnitPrice,
        strikePrice: product.original_price && product.original_price > baseUnitPrice ? product.original_price : null,
        badgeText: product.offer_badge || `Buy ${product.offer_buy_qty} Get ${product.offer_get_qty} Free`,
      };
    }
  }
  if (product.original_price && Number(product.original_price) > baseUnitPrice) {
    return {
      finalPrice: baseUnitPrice,
      strikePrice: Number(product.original_price),
      badgeText: product.offer_badge || '',
    };
  }
  return { finalPrice: baseUnitPrice, strikePrice: null, badgeText: '' };
}

export function CustomerPortal({ user, settings, onUserUpdated, onLogout }: CustomerPortalProps) {
  const { notify } = useToast();
  const [activeTab, setActiveTab] = useState<CustomerTab>('shop');

  // Storefront data
  const [products, setProducts] = useState<Product[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [storeOffers, setStoreOffers] = useState<StoreOffer[]>([]);
  const [availableCoupons, setAvailableCoupons] = useState<Coupon[]>([]);
  const [bestSellerIds, setBestSellerIds] = useState<number[]>([]);
  const [frequentIds, setFrequentIds] = useState<number[]>([]);
  const [wishlistIds, setWishlistIds] = useState<number[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [catalogMode, setCatalogMode] = useState<'all' | 'wishlist' | 'offers' | 'wholesale'>('all');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const categoriesSectionRef = useRef<HTMLDivElement | null>(null);

  // Weight picker modal
  const [weightProduct, setWeightProduct] = useState<Product | null>(null);
  const [customGrams, setCustomGrams] = useState('500');

  // Cart & live backend pricing
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [pricingResult, setPricingResult] = useState<PricingCalculationResponse | null>(null);
  const [calculatingPrice, setCalculatingPrice] = useState(false);
  const [pricingError, setPricingError] = useState('');
  const [deliveryType, setDeliveryType] = useState<'delivery' | 'pickup'>(
    settings?.delivery_enabled === false ? 'pickup' : 'delivery'
  );
  const [deliveryTimeSlot, setDeliveryTimeSlot] = useState<string>(
    settings?.delivery_time_slots?.[0] || ''
  );
  const [selectedAddress, setSelectedAddress] = useState(user.address || '');
  const [deliveryPincode, setDeliveryPincode] = useState('641655');
  const [deliveryLat, setDeliveryLat] = useState<number | null>(user.latitude);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(user.longitude);
  const [locating, setLocating] = useState(false);
  const [showCheckoutMap, setShowCheckoutMap] = useState(false);
  const [detectedAddressPreview, setDetectedAddressPreview] = useState<{
    address: string;
    lat: number;
    lng: number;
    source: string;
  } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'paytm_upi' | 'razorpay'>('cash');
  const [paymentRef, setPaymentRef] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [razorpayNotice, setRazorpayNotice] = useState('');
  const idempotencyKeyRef = useRef<string>('');

  // Orders, UTR submission & invoice
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);
  const [utrModalOrder, setUtrModalOrder] = useState<OrderRecord | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<OrderRecord | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  // Counter service info modal (for Money Transfer / Mobile Recharge enquiry)
  const [utilityModalKind, setUtilityModalKind] = useState<'money_transfer' | 'mobile_recharge' | null>(null);

  // Print upload
  const [printRequests, setPrintRequests] = useState<PrintRequest[]>([]);
  const [printFile, setPrintFile] = useState<File | null>(null);
  const [printService, setPrintService] = useState<'bw_print' | 'color_print' | 'xerox' | 'scanning' | 'custom'>('bw_print');
  const [printOption, setPrintOption] = useState<string>('single');
  const [printPaperSize, setPrintPaperSize] = useState<string>('A4');
  const [customServiceId, setCustomServiceId] = useState<string>('');
  const [printPages, setPrintPages] = useState(1);
  const [printCopies, setPrintCopies] = useState(1);
  const [printDuplex, setPrintDuplex] = useState(false);
  const [printNotes, setPrintNotes] = useState('');
  const [uploadingPrint, setUploadingPrint] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Product requests
  const [productRequests, setProductRequests] = useState<ProductRequestRecord[]>([]);
  const [reqName, setReqName] = useState('');
  const [reqDetails, setReqDetails] = useState('');
  const [reqQty, setReqQty] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);

  // Account: profile, password change, addresses, ledger, notifications
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [newAddrLabel, setNewAddrLabel] = useState('Home');
  const [newAddrLine, setNewAddrLine] = useState('');
  const [newAddrLandmark, setNewAddrLandmark] = useState('');
  const [newAddrPin, setNewAddrPin] = useState('641655');
  const [newAddrLat, setNewAddrLat] = useState<number | null>(null);
  const [newAddrLng, setNewAddrLng] = useState<number | null>(null);
  const [locatingAddr, setLocatingAddr] = useState(false);
  const [showSavedAddrMap, setShowSavedAddrMap] = useState(false);
  const [addrDetectedPreview, setAddrDetectedPreview] = useState<string>('');
  const [addingAddr, setAddingAddr] = useState(false);

  const [profName, setProfName] = useState(user.full_name);
  const [profMobile, setProfMobile] = useState(user.mobile);
  const [profAddress, setProfAddress] = useState(user.address);
  const [profConsent, setProfConsent] = useState(user.notification_consent);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  const [ledgerData, setLedgerData] = useState<{
    customer: CustomerRecord;
    entries: LedgerEntry[];
  } | null>(null);

  const [notifications, setNotifications] = useState<StoreNotification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const storeName = settings?.store_name || 'Dhanam Stores';
  const storePhone = settings?.phone || '9944491416';
  const whatsappNumber = settings?.whatsapp_number || storePhone;
  const whatsappEnabled = settings?.whatsapp_enabled !== false;

  const loadCatalog = async () => {
    setLoadingCatalog(true);
    try {
      const [pRes, cRes, wRes, offRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/api/products?active=true'),
        apiFetch<{ combos: Combo[] }>('/api/combos'),
        apiFetch<{ product_ids: number[] }>('/api/customer/wishlist'),
        apiFetch<{
          offers: StoreOffer[];
          coupons: Coupon[];
          best_seller_ids: number[];
          frequent_product_ids: number[];
        }>('/api/storefront/offers'),
      ]);
      setProducts(pRes.products || []);
      setCombos((cRes.combos || []).filter((c) => c.is_active));
      setWishlistIds(wRes.product_ids || []);
      setStoreOffers(offRes.offers || []);
      setAvailableCoupons(offRes.coupons || []);
      setBestSellerIds(offRes.best_seller_ids || []);
      setFrequentIds(offRes.frequent_product_ids || []);
    } catch (err: any) {
      notify(err.message || 'Unable to load store catalogue.', 'error');
    } finally {
      setLoadingCatalog(false);
    }
  };

  const loadOrders = async () => {
    setLoadingOrders(true);
    try {
      const res = await apiFetch<{ orders: OrderRecord[] }>('/api/orders');
      setOrders(res.orders || []);
    } catch (err: any) {
      notify(err.message || 'Could not load orders.', 'error');
    } finally {
      setLoadingOrders(false);
    }
  };

  const loadPrintRequests = async () => {
    try {
      const res = await apiFetch<{ requests: PrintRequest[] }>('/api/print-requests');
      setPrintRequests(res.requests || []);
    } catch (err: any) {
      notify(err.message || 'Could not load print requests.', 'error');
    }
  };

  const loadProductRequests = async () => {
    try {
      const res = await apiFetch<{ requests: ProductRequestRecord[] }>('/api/product-requests');
      setProductRequests(res.requests || []);
    } catch (err: any) {
      notify(err.message || 'Could not load product requests.', 'error');
    }
  };

  const loadAddresses = async () => {
    try {
      const res = await apiFetch<{ addresses: CustomerAddress[] }>('/api/customer/addresses');
      setAddresses(res.addresses || []);
      if (res.addresses?.length) {
        const def = res.addresses.find((a) => a.is_default) || res.addresses[0];
        if (!selectedAddress) setSelectedAddress(def.address_line);
        if (def.pincode) setDeliveryPincode(def.pincode);
        if (deliveryLat === null && def.latitude !== null) setDeliveryLat(def.latitude);
        if (deliveryLng === null && def.longitude !== null) setDeliveryLng(def.longitude);
      }
    } catch (err: any) {
      notify(err.message || 'Could not load saved addresses.', 'error');
    }
  };

  const loadLedger = async () => {
    if (!user.customer_id) return;
    try {
      const res = await apiFetch<{ customer: CustomerRecord; entries: LedgerEntry[] }>(
        `/api/customers/${user.customer_id}/ledger`
      );
      setLedgerData({ customer: res.customer, entries: res.entries || [] });
    } catch (err: any) {
      notify(err.message || 'Could not load credit statement.', 'error');
    }
  };

  const loadNotifications = async () => {
    try {
      const res = await apiFetch<{ notifications: StoreNotification[] }>('/api/notifications');
      setNotifications(res.notifications || []);
    } catch (err: any) {
      notify(err.message || 'Could not load notifications.', 'error');
    }
  };

  useEffect(() => {
    loadCatalog();
    loadAddresses();
    loadNotifications();
  }, []);

  useEffect(() => {
    if (!settings) return;
    if (settings.delivery_enabled === false && deliveryType === 'delivery') {
      setDeliveryType('pickup');
    }
    if (!deliveryTimeSlot && settings.delivery_time_slots?.length) {
      setDeliveryTimeSlot(settings.delivery_time_slots[0]);
    }
    const enabledMethods = [
      settings.payment_cash_enabled !== false ? ('cash' as const) : null,
      settings.payment_paytm_enabled !== false ? ('paytm_upi' as const) : null,
      settings.payment_razorpay_enabled !== false ? ('razorpay' as const) : null,
    ].filter((m): m is 'cash' | 'paytm_upi' | 'razorpay' => m !== null);
    if (enabledMethods.length > 0 && !enabledMethods.includes(paymentMethod)) {
      setPaymentMethod(enabledMethods[0]);
    }
  }, [settings, deliveryType, deliveryTimeSlot, paymentMethod]);

  useEffect(() => {
    if (activeTab === 'orders') loadOrders();
    if (activeTab === 'print') loadPrintRequests();
    if (activeTab === 'request') loadProductRequests();
    if (activeTab === 'account') {
      loadAddresses();
      loadLedger();
    }
  }, [activeTab]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    idempotencyKeyRef.current = '';
  }, [cart, paymentMethod, deliveryType, appliedCouponCode]);

  // Synchronize live cart subtotal, offer discounts, coupons, and distance delivery with backend pricing engine
  const syncPricingWithBackend = useCallback(
    async (codeOverride?: string) => {
      if (cart.length === 0) {
        setPricingResult(null);
        setPricingError('');
        return;
      }
      setCalculatingPrice(true);
      setPricingError('');
      try {
        const res = await apiFetch<PricingCalculationResponse>('/api/pricing/calculate', {
          method: 'POST',
          json: {
            channel: 'online',
            delivery_type: deliveryType,
            delivery_address: selectedAddress,
            delivery_pincode: deliveryPincode,
            delivery_lat: deliveryLat,
            delivery_lng: deliveryLng,
            coupon_code: codeOverride !== undefined ? codeOverride : appliedCouponCode,
            items: cart.map((item) => ({
              item_type: item.item_type,
              product_id: item.product_id,
              combo_id: item.combo_id,
              quantity: item.quantity,
              weight_label: item.weight_label,
            })),
          },
        });
        setPricingResult(res);
      } catch (err: any) {
        setPricingError(err.message || 'Could not compute pricing for current selections.');
        if (codeOverride) {
          setAppliedCouponCode('');
        }
      } finally {
        setCalculatingPrice(false);
      }
    },
    [cart, deliveryType, selectedAddress, deliveryPincode, deliveryLat, deliveryLng, appliedCouponCode]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void syncPricingWithBackend();
    }, 180);
    return () => clearTimeout(timer);
  }, [syncPricingWithBackend]);

  const categories = useMemo(() => {
    const list = settings?.categories?.length ? settings.categories : [...PRODUCT_CATEGORIES];
    return ['All', ...list];
  }, [settings]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== 'All' && p.category !== category) return false;
      if (catalogMode === 'wishlist' && !wishlistIds.includes(p.id)) return false;
      if (catalogMode === 'offers') {
        const res = resolveProductBannerPrice(p, p.selling_price);
        if (!res.strikePrice && !res.badgeText) return false;
      }
      if (catalogMode === 'wholesale') {
        if (!(p.wholesale_price > 0 && p.wholesale_price < p.selling_price)) return false;
      }
      if (q) {
        const hay = `${p.english_name} ${p.tamil_name} ${p.category} ${p.subcategory} ${p.barcode || ''} ${p.brand || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, category, catalogMode, wishlistIds, search]);

  const wishlistProducts = useMemo(
    () => products.filter((p) => wishlistIds.includes(p.id)),
    [products, wishlistIds]
  );

  const quickReorderProducts = useMemo(
    () => products.filter((p) => frequentIds.includes(p.id) && p.stock_quantity > 0).slice(0, 6),
    [products, frequentIds]
  );

  const bestSellerProducts = useMemo(
    () => products.filter((p) => bestSellerIds.includes(p.id) && p.stock_quantity > 0).slice(0, 8),
    [products, bestSellerIds]
  );

  const toggleWishlist = async (productId: number) => {
    try {
      const res = await apiFetch<{ saved: boolean }>('/api/customer/wishlist/toggle', {
        method: 'POST',
        json: { product_id: productId },
      });
      setWishlistIds((prev) =>
        res.saved ? Array.from(new Set([...prev, productId])) : prev.filter((id) => id !== productId)
      );
      notify(res.saved ? 'Saved to wishlist.' : 'Removed from wishlist.', 'info');
    } catch (err: any) {
      notify(err.message || 'Could not update wishlist.', 'error');
    }
  };

  const addProductToCart = (product: Product, qty = 1, weightLabel = '') => {
    if (product.is_available === 0) {
      notify(`${product.english_name} is temporarily unavailable.`, 'error');
      return;
    }
    if (product.stock_quantity <= 0) {
      notify(`${product.english_name} is currently out of stock.`, 'error');
      return;
    }
    const key = weightLabel ? `p-${product.id}-${weightLabel}` : `p-${product.id}`;
    setCart((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        const nextQty = Math.round((existing.quantity + qty) * 1000) / 1000;
        if (nextQty > product.stock_quantity) {
          notify(`Only ${formatNumberIN(product.stock_quantity, 3)} ${product.unit} available.`, 'error');
          return prev;
        }
        return prev.map((i) => (i.key === key ? { ...i, quantity: nextQty } : i));
      }
      if (qty > product.stock_quantity) {
        notify(`Only ${formatNumberIN(product.stock_quantity, 3)} ${product.unit} available.`, 'error');
        return prev;
      }
      return [
        ...prev,
        {
          key,
          item_type: 'product',
          product_id: product.id,
          category: product.category,
          name: product.english_name,
          tamil_name: product.tamil_name,
          image_url: product.image_url,
          unit: product.unit,
          quantity: qty,
          retail_price: product.selling_price,
          wholesale_price: product.wholesale_price,
          wholesale_min_qty: product.wholesale_min_qty,
          special_price: product.special_price,
          max_stock: product.stock_quantity,
          weight_label: weightLabel,
          is_weight_based: Boolean(product.is_weight_based),
        },
      ];
    });
    notify(`Added ${product.english_name}${weightLabel ? ` (${weightLabel})` : ''} to cart.`, 'success');
  };

  const addComboToCart = (combo: Combo) => {
    if (combo.available_stock <= 0) {
      notify(`${combo.name} is currently unavailable.`, 'error');
      return;
    }
    const key = `c-${combo.id}`;
    setCart((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        if (existing.quantity + 1 > combo.available_stock) {
          notify(`Only ${combo.available_stock} combo packs available.`, 'error');
          return prev;
        }
        return prev.map((i) => (i.key === key ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [
        ...prev,
        {
          key,
          item_type: 'combo',
          combo_id: combo.id,
          name: combo.name,
          tamil_name: combo.tamil_name,
          image_url: combo.image_url,
          unit: 'combo',
          quantity: 1,
          retail_price: combo.selling_price,
          wholesale_price: combo.selling_price,
          wholesale_min_qty: 999999,
          special_price: null,
          max_stock: combo.available_stock,
          weight_label: '',
          is_weight_based: false,
        },
      ];
    });
    notify(`Added ${combo.name} to cart.`, 'success');
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.key !== key) return item;
          const step = item.is_weight_based && !item.weight_label ? 0.25 : 1;
          const next = Math.round((item.quantity + delta * step) * 1000) / 1000;
          if (next <= 0) return null;
          if (next > item.max_stock) {
            notify(`Max available stock is ${formatNumberIN(item.max_stock, 3)} ${item.unit}.`, 'error');
            return item;
          }
          return { ...item, quantity: next };
        })
        .filter((x): x is CartItem => x !== null)
    );
  };

  const removeCartItem = (key: string) => {
    setCart((prev) => prev.filter((i) => i.key !== key));
  };

  // Fallback local subtotal while backend pricing request resolves
  const localSubtotal = useMemo(() => {
    let total = 0;
    for (const item of cart) {
      const unitPrice = item.item_type === 'combo' ? item.retail_price : computeUnitPrice(item, item.quantity, user);
      total += unitPrice * item.quantity;
    }
    return Math.round((total + Number.EPSILON) * 100) / 100;
  }, [cart, user]);

  const activeTotals = useMemo(() => {
    if (pricingResult && cart.length > 0) {
      return {
        subtotal: pricingResult.subtotal,
        itemDiscount: pricingResult.item_discount_total,
        billDiscount: pricingResult.bill_discount,
        couponDiscount: pricingResult.coupon_discount,
        taxAmount: pricingResult.tax_amount,
        deliveryCharge: pricingResult.delivery_charge,
        total: pricingResult.total_amount,
        totalSavings: pricingResult.total_savings,
        freeRemaining: pricingResult.free_delivery_remaining,
        minOrderAmount: pricingResult.min_order_amount,
        minOrderGap: pricingResult.min_order_gap,
        distanceKm: pricingResult.delivery_distance_km,
        appliedRules: pricingResult.applied_rules || [],
        couponApplied: pricingResult.coupon_applied,
      };
    }
    return {
      subtotal: localSubtotal,
      itemDiscount: 0,
      billDiscount: 0,
      couponDiscount: 0,
      taxAmount: 0,
      deliveryCharge: 0,
      total: localSubtotal,
      totalSavings: 0,
      freeRemaining: 0,
      minOrderAmount: Number(settings?.min_order_amount || 0),
      minOrderGap: 0,
      distanceKm: null,
      appliedRules: [],
      couponApplied: null,
    };
  }, [pricingResult, cart.length, localSubtotal, settings]);

  const handleApplyCoupon = async (codeText?: string) => {
    const clean = (codeText ?? couponInput).trim().toUpperCase();
    if (!clean) return;
    setCouponInput(clean);
    setAppliedCouponCode(clean);
    await syncPricingWithBackend(clean);
  };

  const handleCaptureLocation = async () => {
    setLocating(true);
    setDetectedAddressPreview(null);
    try {
      const res = await captureCurrentLocationWithAddress();
      setDeliveryLat(res.latitude);
      setDeliveryLng(res.longitude);
      if (res.pincode) setDeliveryPincode(res.pincode);
      if (res.address) {
        setDetectedAddressPreview({
          address: res.address,
          lat: res.latitude,
          lng: res.longitude,
          source: res.provider || 'geocoder',
        });
        notify(`GPS detected (${res.latitude.toFixed(4)}, ${res.longitude.toFixed(4)}).`, 'success');
      } else {
        notify(`GPS attached (${res.latitude.toFixed(4)}, ${res.longitude.toFixed(4)}).`, 'info');
      }
    } catch (err: any) {
      notify(err?.message || 'Could not detect GPS location. Enter delivery address manually.', 'error');
    } finally {
      setLocating(false);
    }
  };

  const handleCaptureSavedAddressLocation = async () => {
    setLocatingAddr(true);
    setAddrDetectedPreview('');
    try {
      const res = await captureCurrentLocationWithAddress();
      setNewAddrLat(res.latitude);
      setNewAddrLng(res.longitude);
      setShowSavedAddrMap(true);
      if (res.address) {
        setAddrDetectedPreview(res.address);
        if (res.pincode) setNewAddrPin(res.pincode);
        notify('GPS pinned with suggested address.', 'success');
      }
    } catch (err: any) {
      notify(err?.message || 'Could not detect GPS location.', 'error');
    } finally {
      setLocatingAddr(false);
    }
  };

  const handleMapPinCoordinates = async (lat: number, lng: number, target: 'checkout' | 'saved_addr') => {
    if (target === 'checkout') {
      setDeliveryLat(lat);
      setDeliveryLng(lng);
    } else {
      setNewAddrLat(lat);
      setNewAddrLng(lng);
    }
    try {
      const geo = await apiFetch<{
        formatted_address: string;
        pincode?: string;
        provider: string;
        quota_exceeded?: boolean;
      }>(`/api/geocode/reverse?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`);
      if (geo.quota_exceeded && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      if (geo.formatted_address) {
        if (target === 'checkout') {
          setDetectedAddressPreview({
            address: geo.formatted_address,
            lat,
            lng,
            source: geo.provider || 'map_pin',
          });
          if (geo.pincode) setDeliveryPincode(geo.pincode);
        } else {
          setAddrDetectedPreview(geo.formatted_address);
          if (geo.pincode) setNewAddrPin(geo.pincode);
        }
      }
    } catch {
      // Pin coordinates remain saved
    }
  };

  const handleSubmitOrderUtr = async (e: FormEvent) => {
    e.preventDefault();
    if (!utrModalOrder) return;
    const cleaned = utrInput.trim();
    if (cleaned.length < 6) {
      notify('Enter a valid UPI Transaction / UTR Reference number (at least 6 characters).', 'error');
      return;
    }
    setSubmittingUtr(true);
    try {
      const res = await apiFetch<{ order: OrderRecord; message?: string }>(
        `/api/orders/${utrModalOrder.id}/submit-utr`,
        {
          method: 'POST',
          json: { utr_number: cleaned },
        }
      );
      notify(res.message || `UTR submitted for ${utrModalOrder.invoice_number}.`, 'success');
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? { ...o, ...res.order } : o)));
      setUtrModalOrder(null);
      setUtrInput('');
      loadOrders();
    } catch (err: any) {
      notify(err.message || 'Could not submit UTR reference.', 'error');
    } finally {
      setSubmittingUtr(false);
    }
  };

  const handlePlaceOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    if (settings?.is_holiday) {
      notify(settings.holiday_note || 'Store is closed for holiday today.', 'error');
      return;
    }
    if (deliveryType === 'delivery' && settings?.delivery_enabled === false) {
      notify('Home delivery is currently paused. Please choose Store Pickup.', 'error');
      return;
    }
    if (pricingError) {
      notify(pricingError, 'error');
      return;
    }
    if (deliveryType === 'delivery' && activeTotals.minOrderGap > 0) {
      notify(
        `Minimum order for home delivery is ${formatINR(activeTotals.minOrderAmount)}. Add ${formatINR(activeTotals.minOrderGap)} more or choose Store Pickup.`,
        'error'
      );
      return;
    }
    if (deliveryType === 'delivery' && selectedAddress.trim().length < 4) {
      notify('Please enter a complete delivery address.', 'error');
      return;
    }
    setRazorpayNotice('');
    setPlacingOrder(true);
    try {
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = `cust-${user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }
      const res = await apiFetch<{ order: OrderRecord; duplicate: boolean }>('/api/orders', {
        method: 'POST',
        json: {
          idempotency_key: idempotencyKeyRef.current,
          delivery_type: deliveryType,
          delivery_time_slot: deliveryType === 'delivery' ? deliveryTimeSlot : '',
          delivery_address: deliveryType === 'delivery' ? selectedAddress.trim() : 'Store Pickup — Cheyur Store',
          delivery_pincode: deliveryType === 'delivery' ? deliveryPincode : '',
          delivery_lat: deliveryType === 'delivery' ? deliveryLat : null,
          delivery_lng: deliveryType === 'delivery' ? deliveryLng : null,
          coupon_code: appliedCouponCode || undefined,
          payment_method: paymentMethod,
          payment_reference: paymentMethod === 'paytm_upi' ? paymentRef.trim() : '',
          notes: orderNotes.trim(),
          items: cart.map((item) => ({
            item_type: item.item_type,
            product_id: item.product_id,
            combo_id: item.combo_id,
            quantity: item.quantity,
            weight_label: item.weight_label,
          })),
        },
      });

      const placedOrder = res.order;

      if (paymentMethod === 'razorpay') {
        try {
          const rzp = await apiFetch<{ razorpay_order_id: string }>('/api/payments/razorpay/create-order', {
            method: 'POST',
            json: { order_id: placedOrder.id },
          });
          notify(
            `Order ${placedOrder.invoice_number} placed (Razorpay ref ${rzp.razorpay_order_id}).`,
            'info'
          );
        } catch (rzpErr: any) {
          setRazorpayNotice(
            rzpErr.message ||
              'Razorpay is not configured on the server. Order saved as Payment Pending so you can pay via UPI or on delivery.'
          );
          notify(`Order ${placedOrder.invoice_number} saved as Payment Pending.`, 'info');
        }
      } else {
        notify(`Order ${placedOrder.invoice_number} placed successfully!`, 'success');
      }

      setCart([]);
      setCouponInput('');
      setAppliedCouponCode('');
      setPricingResult(null);
      setPaymentRef('');
      setOrderNotes('');
      idempotencyKeyRef.current = '';
      setCartOpen(false);
      setInvoiceOrder(placedOrder);
      setActiveTab('orders');
      loadOrders();
      loadCatalog();
    } catch (err: any) {
      notify(err.message || 'Could not place order.', 'error');
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleCancelOrder = async (order: OrderRecord) => {
    setCancellingOrder(true);
    try {
      await apiFetch(`/api/orders/${order.id}/status`, {
        method: 'PATCH',
        json: { order_status: 'Cancelled' },
      });
      notify(`Order ${order.invoice_number} cancelled and stock restored.`, 'info');
      setCancelOrderTarget(null);
      loadOrders();
      loadCatalog();
    } catch (err: any) {
      notify(err.message || 'Could not cancel order.', 'error');
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleUploadPrint = async (e: FormEvent) => {
    e.preventDefault();
    if (!printFile) {
      notify('Please choose a PDF or image file to upload.', 'error');
      return;
    }
    setUploadingPrint(true);
    try {
      const fd = new FormData();
      fd.append('document', printFile);
      fd.append('service_type', printService);
      fd.append('service_option', printOption);
      fd.append('paper_size', printPaperSize);
      if (printService === 'custom' && customServiceId) {
        fd.append('custom_service_id', customServiceId);
      }
      fd.append('page_count', String(Math.max(1, printPages)));
      fd.append('copies', String(Math.max(1, printCopies)));
      fd.append('duplex', printDuplex || printOption === 'double' ? 'true' : 'false');
      fd.append('notes', printNotes.trim());

      const res = await apiFetch<{ request: PrintRequest }>('/api/print-requests', {
        method: 'POST',
        body: fd,
      });
      notify(`Print request ${res.request.request_code} submitted for store approval.`, 'success');
      setPrintFile(null);
      setPrintPages(1);
      setPrintCopies(1);
      setPrintDuplex(false);
      setPrintNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      loadPrintRequests();
    } catch (err: any) {
      notify(err.message || 'Upload failed.', 'error');
    } finally {
      setUploadingPrint(false);
    }
  };

  const handleSubmitProductRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!reqName.trim()) return;
    setSubmittingReq(true);
    try {
      await apiFetch('/api/product-requests', {
        method: 'POST',
        json: {
          product_name: reqName.trim(),
          brand_or_details: reqDetails.trim(),
          quantity_needed: reqQty.trim(),
        },
      });
      notify('Product request sent to Dhanam Stores.', 'success');
      setReqName('');
      setReqDetails('');
      setReqQty('');
      loadProductRequests();
    } catch (err: any) {
      notify(err.message || 'Could not submit request.', 'error');
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/profile', {
        method: 'PATCH',
        json: {
          full_name: profName.trim(),
          mobile: profMobile.trim(),
          address: profAddress.trim(),
          notification_consent: profConsent,
        },
      });
      onUserUpdated(res.user);
      notify('Profile updated.', 'success');
    } catch (err: any) {
      notify(err.message || 'Could not save profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setChangingPwd(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        json: { current_password: currPwd, new_password: newPwd },
      });
      setCurrPwd('');
      setNewPwd('');
      notify('Password updated successfully.', 'success');
    } catch (err: any) {
      notify(err.message || 'Could not change password.', 'error');
    } finally {
      setChangingPwd(false);
    }
  };

  const handleAddAddress = async (e: FormEvent) => {
    e.preventDefault();
    if (newAddrLine.trim().length < 4) {
      notify('Please enter a full address line.', 'error');
      return;
    }
    setAddingAddr(true);
    try {
      await apiFetch('/api/customer/addresses', {
        method: 'POST',
        json: {
          label: newAddrLabel.trim() || 'Home',
          address_line: newAddrLine.trim(),
          landmark: newAddrLandmark.trim(),
          pincode: newAddrPin.trim() || '641655',
          latitude: newAddrLat ?? deliveryLat,
          longitude: newAddrLng ?? deliveryLng,
          is_default: addresses.length === 0,
        },
      });
      setNewAddrLine('');
      setNewAddrLandmark('');
      setNewAddrLat(null);
      setNewAddrLng(null);
      setAddrDetectedPreview('');
      notify('Address saved.', 'success');
      loadAddresses();
    } catch (err: any) {
      notify(err.message || 'Could not save address.', 'error');
    } finally {
      setAddingAddr(false);
    }
  };

  const handleDeleteAddress = async (id: number) => {
    try {
      await apiFetch(`/api/customer/addresses/${id}`, { method: 'DELETE' });
      setAddresses((prev) => prev.filter((a) => a.id !== id));
      notify('Address removed.', 'info');
    } catch (err: any) {
      notify(err.message || 'Failed to delete address.', 'error');
    }
  };

  const unreadNotifs = notifications.filter((n) => !n.is_read).length;
  const enabledPaperSizes = useMemo(() => {
    const list = settings?.print_pricing?.paper_sizes || [
      { size: 'A4', enabled: true, multiplier: 1, surcharge: 0 },
      { size: 'Legal', enabled: true, multiplier: 1.25, surcharge: 0 },
      { size: 'A3', enabled: true, multiplier: 2, surcharge: 0 },
    ];
    return list.filter((p) => p.enabled !== false);
  }, [settings]);

  const printQuote = useMemo(() => {
    const pp = settings?.print_pricing;
    const pages = Math.max(1, printPages);
    const copies = Math.max(1, printCopies);
    const sheets = pages * copies;
    const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const ps = enabledPaperSizes.find((x) => x.size === printPaperSize);
    const sizeMult = ps ? Math.max(0.5, Number(ps.multiplier || 1)) : 1;
    const sizeSurcharge = ps ? Math.max(0, Number(ps.surcharge || 0)) : 0;

    if (printService === 'custom') {
      const custom = (pp?.custom_services || []).find((s) => s.enabled && s.id === customServiceId);
      const unitRate = r2(Number(custom?.rate ?? 0) * sizeMult + sizeSurcharge);
      const extraCharge = Number(custom?.extra_charge ?? 0);
      return { unitRate, extraCharge, bulkApplied: false, total: r2(sheets * unitRate + extraCharge) };
    }
    if (printService === 'bw_print') {
      let rate =
        printDuplex || printOption === 'double'
          ? Number(pp?.bw_double_side ?? settings?.print_rate_bw ?? 5)
          : Number(pp?.bw_single_side ?? settings?.print_rate_bw ?? 3);
      const bulkApplied = Boolean(pp && pp.bw_bulk_threshold > 0 && sheets >= pp.bw_bulk_threshold && pp.bw_bulk_discount_pct > 0);
      if (bulkApplied && pp) rate = rate * (1 - pp.bw_bulk_discount_pct / 100);
      const unitRate = r2(rate * sizeMult + sizeSurcharge);
      return { unitRate, extraCharge: 0, bulkApplied, total: r2(sheets * unitRate) };
    }
    if (printService === 'color_print') {
      let rate =
        printOption === 'full'
          ? Number(pp?.color_full_page ?? settings?.print_rate_color ?? 20)
          : printOption === 'hq'
          ? Number(pp?.color_high_quality ?? settings?.print_rate_color ?? 15)
          : Number(pp?.color_normal ?? settings?.print_rate_color ?? 10);
      const bulkApplied = Boolean(pp && pp.color_bulk_threshold > 0 && sheets >= pp.color_bulk_threshold && pp.color_bulk_discount_pct > 0);
      if (bulkApplied && pp) rate = rate * (1 - pp.color_bulk_discount_pct / 100);
      const unitRate = r2(rate * sizeMult + sizeSurcharge);
      return { unitRate, extraCharge: 0, bulkApplied, total: r2(sheets * unitRate) };
    }
    if (printService === 'xerox') {
      let rate =
        printDuplex || printOption === 'double'
          ? Number(pp?.xerox_double_side ?? settings?.print_rate_xerox ?? 3)
          : Number(pp?.xerox_single_side ?? settings?.print_rate_xerox ?? 2);
      const bulkApplied = Boolean(pp && pp.xerox_bulk_threshold > 0 && sheets >= pp.xerox_bulk_threshold && pp.xerox_bulk_discount_pct > 0);
      if (bulkApplied && pp) rate = rate * (1 - pp.xerox_bulk_discount_pct / 100);
      const unitRate = r2(rate * sizeMult + sizeSurcharge);
      return { unitRate, extraCharge: 0, bulkApplied, total: r2(sheets * unitRate) };
    }
    const bulkApplied = Boolean(pp && pp.scan_bulk_threshold > 0 && pages >= pp.scan_bulk_threshold);
    const unitRate = r2(
      bulkApplied
        ? Number(pp?.scan_bulk_rate ?? settings?.print_rate_scan ?? 5)
        : Number(pp?.scan_per_page ?? settings?.print_rate_scan ?? 5)
    );
    const extraCharge = printOption === 'pdf' ? r2(Number(pp?.scan_pdf_conversion_fee ?? 0)) : 0;
    return { unitRate, extraCharge, bulkApplied, total: r2(sheets * unitRate + extraCharge) };
  }, [settings, enabledPaperSizes, printPaperSize, printService, printOption, customServiceId, printPages, printCopies, printDuplex]);

  const upiUri = useMemo(() => {
    if (!settings?.paytm_upi_id) return '';
    return buildUpiUri(
      settings.paytm_upi_id,
      settings.paytm_merchant_name || 'DHANAM STORES',
      activeTotals.total,
      `Online order - ${user.full_name}`
    );
  }, [settings, activeTotals.total, user.full_name]);

  const NAV_ITEMS: Array<{ key: CustomerTab; label: string; icon: typeof ShoppingBag }> = [
    { key: 'shop', label: 'Shop', icon: ShoppingBag },
    { key: 'orders', label: 'My Orders', icon: ClipboardList },
    { key: 'print', label: 'Print & Xerox', icon: Printer },
    { key: 'request', label: 'Request Item', icon: MessageSquarePlus },
    { key: 'account', label: 'Account', icon: User },
  ];

  // 10 Quick Store Category Cards (Groceries, Vegetables, Stationery, Water Supply, Print & Xerox, Money Transfer, Mobile Recharge, Special Offers, Wholesale, Retail)
  const CATEGORY_CARDS: Array<{
    title: string;
    subtitle: string;
    icon: typeof ShoppingBasket;
    accent: string;
    onClick: () => void;
  }> = [
    {
      title: 'Groceries',
      subtitle: 'Rice, dal, oils & spices',
      icon: ShoppingBasket,
      accent: 'bg-violet-50 text-[#5B21B6]',
      onClick: () => {
        setCategory('Grocery');
        setCatalogMode('all');
        setActiveTab('shop');
      },
    },
    {
      title: 'Vegetables',
      subtitle: 'Fresh farm produce',
      icon: Scale,
      accent: 'bg-orange-50 text-[#EA580C]',
      onClick: () => {
        setCategory('Vegetables');
        setCatalogMode('all');
        setActiveTab('shop');
      },
    },
    {
      title: 'Stationery',
      subtitle: 'Notebooks, pens & files',
      icon: BookOpen,
      accent: 'bg-slate-100 text-[#0F172A]',
      onClick: () => {
        setCategory('Stationery');
        setCatalogMode('all');
        setActiveTab('shop');
      },
    },
    {
      title: 'Water Supply',
      subtitle: '20L purified cans',
      icon: Droplets,
      accent: 'bg-indigo-50 text-indigo-700',
      onClick: () => {
        setCategory('Water Supply');
        setCatalogMode('all');
        setActiveTab('shop');
      },
    },
    {
      title: 'Print & Xerox',
      subtitle: 'A4 / Legal / A3 prints',
      icon: Printer,
      accent: 'bg-violet-50 text-[#5B21B6]',
      onClick: () => setActiveTab('print'),
    },
    {
      title: 'Money Transfer',
      subtitle: 'Domestic remittance desk',
      icon: ArrowLeftRight,
      accent: 'bg-orange-50 text-[#EA580C]',
      onClick: () => setUtilityModalKind('money_transfer'),
    },
    {
      title: 'Mobile Recharge',
      subtitle: 'Prepaid & DTH plans',
      icon: Smartphone,
      accent: 'bg-slate-100 text-[#0F172A]',
      onClick: () => setUtilityModalKind('mobile_recharge'),
    },
    {
      title: 'Special Offers',
      subtitle: 'Festival deals & BOGO',
      icon: Tag,
      accent: 'bg-orange-50 text-[#EA580C]',
      onClick: () => {
        setCategory('All');
        setCatalogMode('offers');
        setActiveTab('shop');
      },
    },
    {
      title: 'Wholesale',
      subtitle: 'Bulk pack rates',
      icon: Boxes,
      accent: 'bg-violet-50 text-[#5B21B6]',
      onClick: () => {
        setCategory('All');
        setCatalogMode('wholesale');
        setActiveTab('shop');
      },
    },
    {
      title: 'Retail Store',
      subtitle: 'Browse full catalogue',
      icon: LayoutGrid,
      accent: 'bg-slate-100 text-[#0F172A]',
      onClick: () => {
        setCategory('All');
        setCatalogMode('all');
        setActiveTab('shop');
      },
    },
  ];

  const featuredOffer = storeOffers.find((o) => o.is_featured) || storeOffers[0] || null;
  const whatsappSupportUrl = buildWhatsAppUrl(
    whatsappNumber,
    `Hello ${storeName}, I am ${user.full_name} (${user.mobile}) and need support with my order.`
  );

  const renderProductCard = (product: Product) => {
    const isSaved = wishlistIds.includes(product.id);
    const unavailableByAdmin = product.is_available === 0;
    const outOfStock = product.stock_quantity <= 0;
    const cannotOrder = outOfStock || unavailableByAdmin;
    const isLow = product.stock_quantity > 0 && product.stock_quantity <= product.low_stock_threshold;
    const tierUnit = computeUnitPrice(
      {
        retail_price: product.selling_price,
        wholesale_price: product.wholesale_price,
        wholesale_min_qty: product.wholesale_min_qty,
        special_price: product.special_price,
      },
      1,
      user
    );
    const offerView = resolveProductBannerPrice(product, tierUnit);
    const inCartItem = !product.is_weight_based ? cart.find((c) => c.key === `p-${product.id}`) : null;

    return (
      <div
        key={product.id}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col hover:border-violet-300 transition-colors shadow-xs"
      >
        <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
          <SafeImage
            src={product.image_url}
            alt={product.english_name}
            fallbackLabel={product.category}
            className="w-full h-full object-cover"
          />
          {offerView.badgeText && (
            <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-[#EA580C] text-white text-[10px] font-bold tracking-wide shadow-sm">
              {offerView.badgeText}
            </span>
          )}
          <button
            type="button"
            onClick={() => toggleWishlist(product.id)}
            aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
            className="absolute top-2.5 right-2.5 w-8 h-8 rounded-lg bg-white/95 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600 transition-colors"
          >
            <Heart className={`w-4 h-4 ${isSaved ? 'fill-red-600 text-red-600' : ''}`} />
          </button>
        </div>

        <div className="p-4 flex-1 flex flex-col">
          <p className="text-[11px] text-slate-500 truncate">
            {product.category}
            {unavailableByAdmin
              ? ' · Temporarily Unavailable'
              : outOfStock
              ? ' · Out of Stock'
              : isLow
              ? ' · Low Stock'
              : ''}
          </p>
          <h3 className="text-sm font-semibold text-[#0F172A] mt-0.5 line-clamp-2 leading-snug">
            {product.english_name}
          </h3>
          {(product.brand || product.product_size) && (
            <p className="text-[11px] font-medium text-[#5B21B6] truncate mt-0.5">
              {[product.brand, product.product_size].filter(Boolean).join(' · ')}
            </p>
          )}
          {product.tamil_name && <p className="text-xs text-slate-500 truncate mt-0.5">{product.tamil_name}</p>}

          <div className="mt-auto pt-3 space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-base font-bold font-mono tabular-nums text-[#0F172A]">
                  {formatINR(offerView.finalPrice)}
                </span>
                {offerView.strikePrice !== null && offerView.strikePrice > offerView.finalPrice && (
                  <span className="text-xs font-mono line-through text-slate-400">
                    {formatINR(offerView.strikePrice)}
                  </span>
                )}
                <span className="text-xs text-slate-500">/ {product.unit}</span>
              </div>
              {!outOfStock && (
                <span className="text-[11px] text-emerald-700 font-medium font-mono tabular-nums">
                  {formatNumberIN(product.stock_quantity, 2)} {product.unit}
                </span>
              )}
            </div>

            {product.wholesale_price > 0 && product.wholesale_price < product.selling_price && user.pricing_tier === 'retail' && (
              <p className="text-[11px] text-[#5B21B6] font-medium">
                Bulk rate {formatINR(product.wholesale_price)} on {product.wholesale_min_qty}+ {product.unit}
              </p>
            )}

            {cannotOrder ? (
              <button
                type="button"
                disabled
                className="w-full h-9 rounded-lg bg-slate-100 text-slate-400 text-xs font-medium cursor-not-allowed"
              >
                {unavailableByAdmin ? 'Unavailable' : 'Out of Stock'}
              </button>
            ) : product.is_weight_based ? (
              <button
                type="button"
                onClick={() => {
                  setWeightProduct(product);
                  setCustomGrams('500');
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold transition-colors"
              >
                <Scale className="w-3.5 h-3.5" />
                Select Weight
              </button>
            ) : inCartItem ? (
              <div className="h-9 rounded-lg border border-[#5B21B6] bg-violet-50 flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() => updateCartQty(inCartItem.key, -1)}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[#5B21B6] hover:bg-violet-100"
                  aria-label="Decrease quantity"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-mono font-semibold text-[#4C1D95] tabular-nums">
                  {formatNumberIN(inCartItem.quantity, 2)} {product.unit}
                </span>
                <button
                  type="button"
                  onClick={() => updateCartQty(inCartItem.key, 1)}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[#5B21B6] hover:bg-violet-100"
                  aria-label="Increase quantity"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => addProductToCart(product, 1)}
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add to Cart
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#0F172A] flex flex-col overflow-x-clip">
      {/* Crisp Storefront Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 no-print shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('shop')}
              className="flex items-center gap-2.5 shrink-0 text-left"
            >
              <BrandLogo logoUrl={settings?.store_logo_url} storeName={storeName} size="sm" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('account')}
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 hover:border-violet-300 max-w-[230px]"
              title={selectedAddress || 'Manage delivery address'}
            >
              <MapPin className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
              <span className="truncate">{selectedAddress || 'Set delivery address'}</span>
            </button>
          </div>

          <nav className="hidden md:flex items-center gap-1" aria-label="Customer storefront navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`px-3 h-9 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'bg-violet-50 text-[#5B21B6] font-semibold' : 'text-slate-600 hover:text-[#0F172A] hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) loadNotifications();
                }}
                className="relative p-2 rounded-lg text-slate-500 hover:text-[#0F172A] hover:bg-slate-100"
                aria-label="Order notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded bg-[#EA580C] text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                    {unreadNotifs > 9 ? '9+' : unreadNotifs}
                  </span>
                )}
              </button>
              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden z-50"
                  >
                    <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#0F172A]">Order &amp; Store Updates</span>
                      {unreadNotifs > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiFetch('/api/notifications/read-all', { method: 'POST' });
                              setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
                            } catch (err: any) {
                              notify(err.message || 'Could not update notifications.', 'error');
                            }
                          }}
                          className="text-[11px] font-medium text-[#5B21B6] hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <p className="py-6 px-4 text-center text-xs text-slate-500">
                          No updates yet. Order and print status updates appear here.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className={`px-4 py-2.5 text-xs ${n.is_read ? '' : 'bg-violet-50/40'}`}>
                            <p className="font-medium text-[#0F172A]">{n.title}</p>
                            <p className="text-slate-600 mt-0.5">{n.message}</p>
                            <p className="text-[11px] text-slate-400 mt-1">{formatDateTimeIST(n.created_at)}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Cart</span>
              {cart.length > 0 && (
                <span className="font-mono tabular-nums text-amber-200">
                  ({cart.length}) · {formatINR(activeTotals.total)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
        {settings?.is_holiday && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
            <div>
              <p className="font-semibold">Store Closed / Holiday Notice</p>
              <p className="mt-0.5">
                {settings.holiday_note || 'Dhanam Stores is temporarily closed today. Online orders resume once reopened.'}
              </p>
            </div>
          </div>
        )}

        {settings?.appearance?.promo_banner_enabled && settings?.appearance?.promo_banner_text && (
          <div className="mb-4 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-xs font-medium text-[#4C1D95] flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
            <span>{settings.appearance.promo_banner_text}</span>
          </div>
        )}

        {razorpayNotice && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
              <span>{razorpayNotice}</span>
            </div>
            <button type="button" onClick={() => setRazorpayNotice('')} className="text-amber-700 hover:text-amber-900">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* SHOP TAB (Default Customer E-Commerce Storefront) */}
        {activeTab === 'shop' && (
          <div className="space-y-8">
            {/* Storefront Hero Banner + WhatsApp Support */}
            <section className="relative rounded-2xl overflow-hidden bg-[#0F172A] min-h-[250px] sm:min-h-[290px] flex items-end shadow-sm">
              <img
                src={resolveApiUrl(settings?.appearance?.store_banner_url) || STORE_ASSETS.storeShowcase}
                alt="Dhanam Stores shelves and essentials"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0F172A]/95 via-[#172554]/80 to-[#4C1D95]/55" />
              <div className="relative z-10 w-full p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-5 text-white">
                <div className="max-w-2xl">
                  <p className="text-xs font-medium text-amber-300">
                    {settings?.address_line1 || 'A.Kurumbapalayam Bus Stop'} ·{' '}
                    {settings?.city_pincode || 'Cheyur - 641655'} ·{' '}
                    <span className="font-mono">{storePhone}</span>
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-1.5 text-balance">
                    {settings?.appearance?.hero_headline ||
                      'Everything You Need, Fresh Groceries & Daily Essentials Delivered Home'}
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-200 mt-2 leading-relaxed">
                    {settings?.appearance?.hero_subtitle || `Welcome back, ${user.full_name}.`}
                    {user.pricing_tier !== 'retail' && (
                      <span className="text-amber-300 font-semibold">
                        {' '}
                        {user.pricing_tier.toUpperCase()} pricing tier active.
                      </span>
                    )}
                    {settings && settings.free_delivery_threshold > 0
                      ? ` Free local delivery on orders above ${formatINR(settings.free_delivery_threshold)}.`
                      : ''}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    {whatsappEnabled && (
                      <a
                        href={whatsappSupportUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp Support
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('All');
                        setCatalogMode('offers');
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white text-[#0F172A] hover:bg-slate-100 text-xs font-semibold transition-colors"
                    >
                      <Tag className="w-3.5 h-3.5 text-[#5B21B6]" />
                      Shop Offers
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('request')}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-white/30 bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      Request Item
                    </button>
                  </div>
                </div>

                {/* Featured Live Campaign Card */}
                {featuredOffer && (
                  <div className="bg-white/10 backdrop-blur-md border border-white/20 rounded-xl p-4 max-w-xs shrink-0 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{featuredOffer.festival_name || 'Featured Deal'}</span>
                    </div>
                    <p className="font-display text-sm font-bold text-white">{featuredOffer.title}</p>
                    <p className="text-xs text-slate-200 leading-snug">
                      {featuredOffer.banner_text || featuredOffer.description}
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* Available Store Coupons Strip */}
            {availableCoupons.length > 0 && (
              <div className="bg-white border border-violet-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                  <Ticket className="w-4 h-4 text-[#EA580C]" />
                  <span>Available Promo Coupons (Tap to Apply):</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {availableCoupons.map((cpn) => (
                    <button
                      key={cpn.id}
                      type="button"
                      onClick={() => {
                        setCouponInput(cpn.code);
                        setAppliedCouponCode(cpn.code);
                        setCartOpen(true);
                        notify(`Coupon ${cpn.code} selected for checkout.`, 'success');
                      }}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-dashed border-[#5B21B6] bg-violet-50 hover:bg-violet-100 text-xs transition-colors"
                    >
                      <span className="font-mono font-bold text-[#5B21B6]">{cpn.code}</span>
                      <span className="text-slate-600">{cpn.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 10 Shop Categories & Services Grid */}
            <section ref={categoriesSectionRef} className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold text-[#0F172A]">Shop by Category &amp; Services</h2>
                <span className="text-xs text-slate-500">10 store departments</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {CATEGORY_CARDS.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      onClick={card.onClick}
                      className="bg-white border border-slate-200 hover:border-[#5B21B6] rounded-xl p-3.5 text-left transition-all hover:shadow-sm group"
                    >
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center mb-2.5 ${card.accent}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <p className="text-xs font-bold text-[#0F172A] group-hover:text-[#5B21B6]">{card.title}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-tight">{card.subtitle}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Quick Access Shortcuts */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {[
                { label: 'My Orders', icon: ClipboardList, action: () => setActiveTab('orders') },
                { label: 'Track Delivery', icon: Truck, action: () => setActiveTab('orders') },
                { label: 'My Cart', icon: ShoppingBag, action: () => setCartOpen(true) },
                { label: 'My Payments', icon: CreditCard, action: () => setActiveTab('account') },
                { label: 'My Invoices', icon: FileText, action: () => setActiveTab('orders') },
                { label: 'My Requests', icon: MessageSquarePlus, action: () => setActiveTab('request') },
                { label: 'My Addresses', icon: MapPin, action: () => setActiveTab('account') },
                {
                  label: 'WhatsApp',
                  icon: MessageCircle,
                  action: () => window.open(whatsappSupportUrl, '_blank', 'noopener,noreferrer'),
                },
              ].map((qa) => {
                const Icon = qa.icon;
                return (
                  <button
                    key={qa.label}
                    type="button"
                    onClick={qa.action}
                    className="flex items-center justify-center gap-1.5 h-9 px-2 rounded-lg bg-white border border-slate-200 hover:border-[#5B21B6] text-[11px] font-semibold text-[#0F172A] hover:text-[#5B21B6] transition-colors"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                    <span className="truncate">{qa.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Search & Filter Controls */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <div className="relative flex-1 max-w-xl">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search products in English, Tamil (தமிழ்), brand or barcode..."
                    className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-xl focus:border-[#5B21B6]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { key: 'all' as const, label: 'All Items' },
                    { key: 'offers' as const, label: 'Offers' },
                    { key: 'wholesale' as const, label: 'Wholesale' },
                    { key: 'wishlist' as const, label: `Wishlist (${wishlistIds.length})` },
                  ].map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setCatalogMode(m.key)}
                      className={`h-10 px-3.5 rounded-xl border text-xs font-semibold transition-colors ${
                        catalogMode === m.key
                          ? 'border-[#5B21B6] bg-violet-50 text-[#5B21B6]'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {categories.map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`px-3.5 h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                        active
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-[#0F172A]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Reorder Strip */}
            {quickReorderProducts.length > 0 && category === 'All' && !search.trim() && catalogMode === 'all' && (
              <section className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-lg font-bold text-[#0F172A] flex items-center gap-2">
                    <RotateCcw className="w-4 h-4 text-[#EA580C]" />
                    Quick Reorder
                  </h2>
                  <span className="text-xs text-slate-500">Frequently purchased by you</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {quickReorderProducts.map(renderProductCard)}
                </div>
              </section>
            )}

            {/* Combo Offers */}
            {combos.length > 0 && category === 'All' && !search.trim() && catalogMode !== 'wishlist' && (
              <section className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-lg font-bold text-[#0F172A] flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#5B21B6]" />
                    Value Combo Packs
                  </h2>
                  <span className="text-xs text-slate-500">{combos.length} bundles</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {combos.map((combo) => {
                    const savings = Math.max(0, combo.regular_total - combo.selling_price);
                    return (
                      <div key={combo.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                        <div className="p-4 flex-1 flex flex-col">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <h3 className="text-sm font-semibold text-[#0F172A]">{combo.name}</h3>
                              {combo.tamil_name && <p className="text-xs text-slate-500 mt-0.5">{combo.tamil_name}</p>}
                            </div>
                            <StatusText status={combo.available_stock > 0 ? 'Available' : 'Out of Stock'} />
                          </div>
                          {combo.description && (
                            <p className="text-xs text-slate-600 mt-2 leading-relaxed">{combo.description}</p>
                          )}
                          <ul className="mt-3 space-y-1 text-xs text-slate-600 border-t border-slate-100 pt-2.5">
                            {combo.items.map((it, idx) => (
                              <li key={idx} className="flex justify-between gap-2">
                                <span className="truncate">{it.english_name}</span>
                                <span className="font-mono tabular-nums text-slate-500 shrink-0">
                                  {formatNumberIN(it.quantity, 2)} {it.unit}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <div className="mt-auto pt-4 flex items-end justify-between gap-3">
                            <div>
                              <p className="text-base font-bold font-mono tabular-nums text-[#0F172A]">
                                {formatINR(combo.selling_price)}
                              </p>
                              {savings > 0 && (
                                <p className="text-[11px] text-[#EA580C] font-semibold">
                                  <span className="line-through text-slate-400 mr-1.5 font-mono">
                                    {formatINR(combo.regular_total)}
                                  </span>
                                  Save {formatINR(savings)}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={combo.available_stock <= 0}
                              onClick={() => addComboToCart(combo)}
                              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add Combo
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Best Sellers Strip */}
            {bestSellerProducts.length > 0 && category === 'All' && !search.trim() && catalogMode === 'all' && (
              <section className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-display text-lg font-bold text-[#0F172A] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#EA580C]" />
                    Best Sellers in Cheyur
                  </h2>
                  <span className="text-xs text-slate-500">Customer favourites</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {bestSellerProducts.map(renderProductCard)}
                </div>
              </section>
            )}

            {/* Store Catalogue Grid */}
            <section className="space-y-3">
              <div className="flex items-baseline justify-between">
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  {catalogMode === 'wishlist'
                    ? 'Saved Wishlist'
                    : catalogMode === 'offers'
                    ? 'Active Product Offers'
                    : catalogMode === 'wholesale'
                    ? 'Wholesale & Bulk Deals'
                    : category === 'All'
                    ? 'Store Catalogue'
                    : category}
                </h2>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  {filteredProducts.length} {filteredProducts.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              {loadingCatalog ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="bg-white border border-slate-200 rounded-xl p-3 space-y-3">
                      <div className="aspect-[4/3] bg-slate-100 rounded-lg animate-pulse" />
                      <div className="h-4 bg-slate-100 rounded w-3/4 animate-pulse" />
                      <div className="h-3 bg-slate-100 rounded w-1/2 animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="grid md:grid-cols-12 items-center">
                    <div className="md:col-span-5 aspect-[16/10] md:aspect-auto md:h-full bg-slate-100">
                      <img
                        src={STORE_ASSETS.groceryFlatlay}
                        alt="Fresh grocery produce"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="md:col-span-7 p-8">
                      <h3 className="font-display text-base font-semibold text-[#0F172A]">
                        {products.length === 0
                          ? 'Store catalogue is being updated'
                          : 'No matching products found'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-md">
                        Try another English or Tamil name, clear filters, or request an item directly from {storeName}.
                      </p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        {(search || category !== 'All' || catalogMode !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearch('');
                              setCategory('All');
                              setCatalogMode('all');
                            }}
                            className="h-9 px-3.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Reset filters
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setActiveTab('request')}
                          className="h-9 px-3.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold"
                        >
                          Request a product
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {filteredProducts.map(renderProductCard)}
                </div>
              )}
            </section>
          </div>
        )}

        {/* MY ORDERS TAB */}
        {activeTab === 'orders' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-bold text-[#0F172A]">My Orders &amp; Delivery Tracking</h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Track status steps, submit Paytm UTR references, share via WhatsApp, or print your A4 bill.
                </p>
              </div>
              {whatsappEnabled && (
                <a
                  href={whatsappSupportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp Order Help
                </a>
              )}
            </div>

            {loadingOrders ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                Loading orders...
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl">
                <EmptyState
                  icon={<ClipboardList className="w-5 h-5" />}
                  title="No orders placed yet"
                  description="Once you place an order from the store catalogue, live tracking and printable bills appear here."
                  action={
                    <button
                      type="button"
                      onClick={() => setActiveTab('shop')}
                      className="h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold"
                    >
                      Browse Store
                    </button>
                  }
                />
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => {
                  const stepIdx = ORDER_STEPS.indexOf(order.order_status as any);
                  const isCancelled = order.order_status === 'Cancelled';
                  const waShareUrl = buildWhatsAppUrl(
                    whatsappNumber,
                    `Hello ${storeName}, regarding Order ${order.invoice_number} (Total: ${formatINR(order.total_amount)}). Status: ${order.order_status}.`
                  );
                  return (
                    <div key={order.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono text-sm font-bold text-[#0F172A]">
                              {order.invoice_number}
                            </span>
                            <span className="text-slate-300">·</span>
                            <StatusText status={order.order_status} />
                            <span className="text-slate-300">·</span>
                            <StatusText status={order.payment_status} />
                          </div>
                          <p className="text-xs text-slate-500 mt-1">
                            Placed on {formatDateTimeIST(order.created_at)} ·{' '}
                            {order.delivery_type === 'pickup' ? 'Store Pickup' : 'Home Delivery'} ·{' '}
                            {order.payment_method.replace('_', ' / ').toUpperCase()}
                            {order.coupon_code ? ` · Coupon ${order.coupon_code}` : ''}
                          </p>
                          {order.delivery_address && (
                            <p className="text-xs text-slate-600 mt-1">
                              {order.delivery_address}
                              {order.delivery_distance_km ? ` (${order.delivery_distance_km} km from store)` : ''}
                            </p>
                          )}
                          {order.payment_reference && (
                            <p className="text-[11px] font-mono text-[#5B21B6] mt-1">
                              UPI / UTR Ref: <strong>{order.payment_reference}</strong>
                              {order.payment_status === 'Verification Required' && ' (Awaiting store verification)'}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-bold font-mono tabular-nums text-[#0F172A]">
                            {formatINR(order.total_amount)}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                            {order.order_status !== 'Cancelled' &&
                              order.payment_status !== 'Paid' &&
                              settings?.payment_paytm_enabled !== false && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUtrModalOrder(order);
                                    setUtrInput(order.payment_reference || '');
                                  }}
                                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  {order.payment_reference ? 'Update UTR' : 'Pay UPI / Submit UTR'}
                                </button>
                              )}
                            <a
                              href={waShareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-orange-200 text-xs font-medium text-[#EA580C] hover:bg-orange-50"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp
                            </a>
                            <button
                              type="button"
                              onClick={() => setInvoiceOrder(order)}
                              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              View / Print Bill
                            </button>
                            {order.order_status === 'Order Placed' && (
                              <button
                                type="button"
                                onClick={() => setCancelOrderTarget(order)}
                                className="h-8 px-3 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {!isCancelled && (
                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-100">
                          {ORDER_STEPS.map((step, idx) => {
                            const reached = stepIdx >= idx;
                            return (
                              <div key={step} className="space-y-1">
                                <div className={`h-1.5 rounded-full ${reached ? 'bg-[#5B21B6]' : 'bg-slate-200'}`} />
                                <p className={`text-[11px] leading-tight ${reached ? 'font-semibold text-[#0F172A]' : 'text-slate-400'}`}>
                                  {step}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="overflow-x-auto border-t border-slate-100 pt-3">
                        <table className="w-full text-xs">
                          <tbody className="divide-y divide-slate-100">
                            {(order.items || []).map((it) => (
                              <tr key={it.id}>
                                <td className="py-1.5 text-slate-800 font-medium">
                                  {it.name}
                                  {it.tamil_name && (
                                    <span className="text-slate-400 font-normal ml-1.5">{it.tamil_name}</span>
                                  )}
                                </td>
                                <td className="py-1.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap px-3">
                                  {it.weight_label || `${formatNumberIN(it.quantity, 3)} ${it.unit}`} ×{' '}
                                  {formatINR(it.unit_price)}
                                </td>
                                <td className="py-1.5 text-right font-mono tabular-nums font-medium text-[#0F172A] whitespace-nowrap">
                                  {formatINR(it.line_total)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PRINT & XEROX TAB */}
        {activeTab === 'print' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="relative h-36 bg-[#0F172A]">
                  <img
                    src={STORE_ASSETS.printStation}
                    alt="Dhanam Stores print service desk"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/90 via-[#172554]/50 to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4 text-white">
                    <h1 className="font-display text-base font-bold">Upload Document for Print &amp; Xerox</h1>
                    <p className="text-[11px] text-amber-200">
                      {settings?.printer_model || 'Canon PIXMA G3010'} · A4, Legal &amp; A3 Ink Tank
                    </p>
                  </div>
                </div>

                <form onSubmit={handleUploadPrint} className="p-5 space-y-4">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      {
                        id: 'bw_print' as const,
                        label: 'B&W Print',
                        rate: settings?.print_pricing?.bw_single_side ?? settings?.print_rate_bw ?? 3,
                        enabled: settings?.print_pricing?.print_bw_enabled !== false,
                        option: printDuplex ? 'double' : 'single',
                      },
                      {
                        id: 'color_print' as const,
                        label: 'Colour Print',
                        rate: settings?.print_pricing?.color_normal ?? settings?.print_rate_color ?? 10,
                        enabled: settings?.print_pricing?.print_color_enabled !== false,
                        option: 'normal',
                      },
                      {
                        id: 'xerox' as const,
                        label: 'Xerox / Copy',
                        rate: settings?.print_pricing?.xerox_single_side ?? settings?.print_rate_xerox ?? 2,
                        enabled: settings?.print_pricing?.print_xerox_enabled !== false,
                        option: printDuplex ? 'double' : 'single',
                      },
                      {
                        id: 'scanning' as const,
                        label: 'Scanning',
                        rate: settings?.print_pricing?.scan_per_page ?? settings?.print_rate_scan ?? 5,
                        enabled: settings?.print_pricing?.print_scan_enabled !== false,
                        option: 'standard',
                      },
                    ].map((svc) => (
                      <button
                        key={svc.id}
                        type="button"
                        disabled={!svc.enabled}
                        onClick={() => {
                          setPrintService(svc.id);
                          setPrintOption(svc.option);
                        }}
                        className={`p-3 rounded-lg border text-left transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                          printService === svc.id
                            ? 'border-[#5B21B6] bg-violet-50 text-[#4C1D95]'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <p className="font-semibold">{svc.label}</p>
                        <p className="font-mono tabular-nums text-slate-600 mt-0.5">
                          {svc.enabled ? `${formatINR(svc.rate)} / page` : 'Temporarily paused'}
                        </p>
                      </button>
                    ))}
                  </div>

                  {enabledPaperSizes.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Paper Size</label>
                      <div className="grid grid-cols-3 gap-2">
                        {enabledPaperSizes.map((ps) => (
                          <button
                            key={ps.size}
                            type="button"
                            onClick={() => setPrintPaperSize(ps.size)}
                            className={`h-8 rounded-lg border text-xs font-semibold ${
                              printPaperSize === ps.size
                                ? 'border-[#5B21B6] bg-violet-50 text-[#5B21B6]'
                                : 'border-slate-200 text-slate-600'
                            }`}
                          >
                            {ps.size}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {(settings?.print_pricing?.custom_services || []).some((cs) => cs.enabled) && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Or Special / Custom Print Service
                      </label>
                      <select
                        value={printService === 'custom' ? customServiceId : ''}
                        onChange={(e) => {
                          const id = e.target.value;
                          if (!id) {
                            setPrintService('bw_print');
                            setPrintOption('single');
                            setCustomServiceId('');
                          } else {
                            setPrintService('custom');
                            setCustomServiceId(id);
                            setPrintOption('custom');
                          }
                        }}
                        className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Use standard service above</option>
                        {(settings?.print_pricing?.custom_services || [])
                          .filter((cs) => cs.enabled)
                          .map((cs) => (
                            <option key={cs.id} value={cs.id}>
                              {cs.name} — {formatINR(cs.rate)}/{cs.unit_label}
                              {cs.extra_charge > 0 ? ` + ${formatINR(cs.extra_charge)}` : ''}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}

                  {printService === 'color_print' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Colour Quality</label>
                      <select
                        value={printOption}
                        onChange={(e) => setPrintOption(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="normal">Normal Colour ({formatINR(settings?.print_pricing?.color_normal ?? 10)}/pg)</option>
                        <option value="hq">High Quality ({formatINR(settings?.print_pricing?.color_high_quality ?? 15)}/pg)</option>
                        <option value="full">Full Page Graphic ({formatINR(settings?.print_pricing?.color_full_page ?? 20)}/pg)</option>
                      </select>
                    </div>
                  )}

                  {printService === 'scanning' && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Scan Format</label>
                      <select
                        value={printOption}
                        onChange={(e) => setPrintOption(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="standard">Standard Image Scan (JPG/PNG)</option>
                        <option value="pdf">
                          Merged PDF Document (+{formatINR(settings?.print_pricing?.scan_pdf_conversion_fee ?? 0)} PDF fee)
                        </option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Document File (PDF, JPG, PNG, WebP — max 20 MB) *
                    </label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      required
                      onChange={(e) => setPrintFile(e.target.files?.[0] || null)}
                      className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-violet-50 file:text-[#5B21B6] file:font-semibold hover:file:bg-violet-100 border border-slate-300 rounded-lg p-1.5"
                    />
                    {printFile && (
                      <p className="text-[11px] text-[#5B21B6] mt-1 truncate">
                        Selected: {printFile.name} ({(printFile.size / 1024).toFixed(0)} KB)
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Pages</label>
                      <input
                        type="number"
                        min={1}
                        max={2000}
                        value={printPages}
                        onChange={(e) => setPrintPages(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full h-9 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Copies</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={printCopies}
                        onChange={(e) => setPrintCopies(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full h-9 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  {(printService === 'bw_print' || printService === 'xerox' || printService === 'color_print') && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={printDuplex}
                        onChange={(e) => {
                          setPrintDuplex(e.target.checked);
                          if (printService === 'bw_print' || printService === 'xerox') {
                            setPrintOption(e.target.checked ? 'double' : 'single');
                          }
                        }}
                        className="rounded border-slate-300 text-[#5B21B6]"
                      />
                      Double-sided (front &amp; back)
                    </label>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Instructions (optional)</label>
                    <textarea
                      rows={2}
                      value={printNotes}
                      onChange={(e) => setPrintNotes(e.target.value)}
                      placeholder="e.g., Print pages 1–4 only, spiral binding"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg resize-none"
                    />
                  </div>

                  <div className="pt-2 border-t border-slate-200 space-y-1 text-xs">
                    <div className="flex items-center justify-between text-slate-500">
                      <span>
                        Rate ({printPaperSize}): <span className="font-mono">{formatINR(printQuote.unitRate)}</span>/page
                        {printQuote.bulkApplied ? ' (Bulk discount)' : ''}
                        {printQuote.extraCharge > 0 ? ` + ${formatINR(printQuote.extraCharge)} fee` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Estimated Total</span>
                      <span className="text-base font-bold font-mono tabular-nums text-[#0F172A]">
                        {formatINR(printQuote.total)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={uploadingPrint}
                    className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingPrint ? 'Uploading document...' : 'Submit Print Request'}
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">My Print Requests</h2>
                <p className="text-xs text-slate-500 mt-0.5">Real-time status from the print desk queue</p>
              </div>
              {printRequests.length === 0 ? (
                <EmptyState
                  icon={<Printer className="w-5 h-5" />}
                  title="No print requests yet"
                  description="Upload a PDF or photo on the left to queue a printout."
                />
              ) : (
                <div className="divide-y divide-slate-100">
                  {printRequests.map((req) => (
                    <div key={req.id} className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#0F172A]">{req.request_code}</span>
                          <span className="text-slate-300">·</span>
                          <StatusText status={req.status} />
                          <span className="text-slate-300">·</span>
                          <StatusText status={req.payment_status} />
                        </div>
                        <p className="text-slate-800 font-medium mt-1 truncate">{req.file_name || 'Document'}</p>
                        <p className="text-slate-500 mt-0.5">
                          {req.custom_service_name ||
                            (req.service_type === 'color_print'
                              ? 'Colour'
                              : req.service_type === 'xerox'
                              ? 'Xerox'
                              : req.service_type === 'scanning'
                              ? 'Scanning'
                              : 'B&W')}{' '}
                          {req.paper_size || 'A4'} · {req.page_count}p × {req.copies} copies {req.duplex ? '· Duplex' : ''} ·{' '}
                          {formatDateTimeIST(req.created_at)}
                        </p>
                        {req.notes && <p className="text-slate-600 mt-1">{req.notes}</p>}
                      </div>
                      <p className="font-mono font-bold text-sm text-[#0F172A] tabular-nums shrink-0">
                        {formatINR(req.total_amount)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* REQUEST UNAVAILABLE PRODUCT TAB */}
        {activeTab === 'request' && (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
              <h1 className="font-display text-base font-bold text-[#0F172A]">Request an Unavailable Product</h1>
              <p className="text-xs text-slate-500 mt-1">
                Can&apos;t find an item, brand, or pack size? Tell us and we&apos;ll notify you when it arrives.
              </p>
              <form onSubmit={handleSubmitProductRequest} className="mt-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={reqName}
                    onChange={(e) => setReqName(e.target.value)}
                    placeholder="e.g., Ponni Boiled Rice / Aavin Ghee"
                    className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Brand / Pack Details</label>
                  <textarea
                    rows={2}
                    value={reqDetails}
                    onChange={(e) => setReqDetails(e.target.value)}
                    placeholder="Preferred brand, flavour, or notes"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg resize-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantity Needed</label>
                  <input
                    type="text"
                    value={reqQty}
                    onChange={(e) => setReqQty(e.target.value)}
                    placeholder="e.g., 25 kg bag or 2 packs"
                    className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingReq}
                  className="w-full h-10 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-semibold"
                >
                  {submittingReq ? 'Sending request...' : 'Submit Product Request'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">Your Requested Items</h2>
              </div>
              {productRequests.length === 0 ? (
                <EmptyState
                  icon={<MessageSquarePlus className="w-5 h-5" />}
                  title="No requests submitted yet"
                  description="Your submitted item requests and availability updates will appear here."
                />
              ) : (
                <div className="divide-y divide-slate-100">
                  {productRequests.map((r) => (
                    <div key={r.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-[#0F172A]">{r.product_name}</p>
                        {(r.brand_or_details || r.quantity_needed) && (
                          <p className="text-slate-600 mt-0.5">
                            {[r.brand_or_details, r.quantity_needed ? `Qty: ${r.quantity_needed}` : ''].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        {r.admin_notes && <p className="text-[#5B21B6] mt-1">Store note: {r.admin_notes}</p>}
                        <p className="text-[11px] text-slate-400 mt-1">{formatDateTimeIST(r.created_at)}</p>
                      </div>
                      <StatusText status={r.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ACCOUNT TAB */}
        {activeTab === 'account' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-bold text-[#0F172A]">Account, Addresses &amp; Credit Statement</h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  {user.email} · {user.mobile} · Tier: <span className="capitalize font-medium text-slate-700">{user.pricing_tier}</span>
                </p>
              </div>
              <a
                href={`tel:${storePhone}`}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#0F172A] hover:bg-slate-50"
              >
                <Phone className="w-3.5 h-3.5 text-[#EA580C]" />
                Call Store ({storePhone})
              </a>
            </div>

            {ledgerData && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-[#5B21B6]" /> Store Credit Due
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
                    {formatINR(ledgerData.customer.outstanding_balance)}
                  </p>
                  {ledgerData.customer.credit_due_date && (
                    <p className="text-[11px] text-amber-700 mt-0.5">Due date: {formatDateIST(ledgerData.customer.credit_due_date)}</p>
                  )}
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <Droplets className="w-3.5 h-3.5 text-[#5B21B6]" /> Pending Empty 20L Cans
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
                    {ledgerData.customer.water_pending_cans} cans
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Deposit held: {formatINR(ledgerData.customer.water_deposit_held)}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Water Supply Balance</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#0F172A] mt-1">
                    {formatINR(ledgerData.customer.water_balance)}
                  </p>
                </div>
              </div>
            )}

            <div className="grid lg:grid-cols-2 gap-6 items-start">
              <div className="space-y-6">
                <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
                  <h2 className="font-display text-sm font-semibold text-[#0F172A]">Profile Details</h2>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                      className="w-full h-9 px-3 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number</label>
                    <input
                      type="tel"
                      required
                      value={profMobile}
                      onChange={(e) => setProfMobile(e.target.value)}
                      className="w-full h-9 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Default Address</label>
                    <textarea
                      rows={2}
                      value={profAddress}
                      onChange={(e) => setProfAddress(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg resize-none"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={profConsent}
                      onChange={(e) => setProfConsent(e.target.checked)}
                      className="rounded border-slate-300 text-[#5B21B6]"
                    />
                    Receive order and print status notifications
                  </label>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    {savingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                </form>

                {/* Change Password */}
                <form onSubmit={handleChangePassword} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#EA580C]" />
                    <h2 className="font-display text-sm font-semibold text-[#0F172A]">Change Password</h2>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Current Password</label>
                    <input
                      type="password"
                      required
                      value={currPwd}
                      onChange={(e) => setCurrPwd(e.target.value)}
                      className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">New Password (min 6 characters)</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={changingPwd}
                    className="h-9 px-4 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    {changingPwd ? 'Updating...' : 'Update Password'}
                  </button>
                </form>
              </div>

              {/* Saved Delivery Addresses */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">Saved Delivery Addresses</h2>
                {addresses.length > 0 && (
                  <div className="space-y-2">
                    {addresses.map((addr) => (
                      <div key={addr.id} className="p-3 rounded-lg border border-slate-200 flex items-start justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold text-[#0F172A]">
                            {addr.label} {addr.is_default ? <span className="text-[#5B21B6] font-normal">· Default</span> : null}
                          </p>
                          <p className="text-slate-600 mt-0.5">{addr.address_line}</p>
                          {(addr.landmark || addr.pincode) && (
                            <p className="text-slate-500 mt-0.5">{[addr.landmark, addr.pincode].filter(Boolean).join(' · ')}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteAddress(addr.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600"
                          aria-label="Delete address"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddAddress} className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-700">Add new address</p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setShowSavedAddrMap((v) => !v)}
                        className="text-[11px] font-medium text-slate-600 hover:text-[#5B21B6]"
                      >
                        {showSavedAddrMap ? 'Hide Map' : 'Pin on Map'}
                      </button>
                      <button
                        type="button"
                        onClick={handleCaptureSavedAddressLocation}
                        disabled={locatingAddr}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B21B6] hover:underline"
                      >
                        <MapPin className="w-3 h-3" />
                        {locatingAddr ? 'Detecting GPS...' : newAddrLat ? `GPS (${newAddrLat}, ${newAddrLng})` : 'Pin Current GPS'}
                      </button>
                    </div>
                  </div>

                  <AddressAutocompleteField
                    placeholder="Search street or landmark via Google Maps..."
                    onPlaceSelected={(place) => {
                      if (place.address) setNewAddrLine(place.address);
                      if (place.pincode) setNewAddrPin(place.pincode);
                      if (place.lat !== null && place.lng !== null) {
                        setNewAddrLat(place.lat);
                        setNewAddrLng(place.lng);
                        setShowSavedAddrMap(true);
                      }
                    }}
                  />

                  {addrDetectedPreview && (
                    <div className="p-2.5 rounded-lg bg-violet-50 border border-violet-200 text-[11px] space-y-1.5">
                      <p className="text-[#4C1D95] leading-snug">
                        <strong>Detected location:</strong> {addrDetectedPreview}
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNewAddrLine(addrDetectedPreview);
                            setAddrDetectedPreview('');
                          }}
                          className="h-6 px-2 rounded bg-[#5B21B6] text-white font-medium"
                        >
                          Use Detected Address
                        </button>
                        <button type="button" onClick={() => setAddrDetectedPreview('')} className="text-slate-600 hover:underline">
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newAddrLabel}
                      onChange={(e) => setNewAddrLabel(e.target.value)}
                      placeholder="Label (Home / Shop)"
                      className="h-9 px-3 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={newAddrPin}
                      onChange={(e) => setNewAddrPin(e.target.value)}
                      placeholder="Pincode"
                      className="h-9 px-3 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    value={newAddrLine}
                    onChange={(e) => setNewAddrLine(e.target.value)}
                    placeholder="Door no., street, area"
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    value={newAddrLandmark}
                    onChange={(e) => setNewAddrLandmark(e.target.value)}
                    placeholder="Landmark (optional)"
                    className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg"
                  />
                  {showSavedAddrMap && (
                    <DeliveryPinMap
                      lat={newAddrLat}
                      lng={newAddrLng}
                      storeName={storeName}
                      pinLabel={newAddrLabel || 'Saved Address Pin'}
                      heightClass="h-44"
                      onSelectCoordinates={(lat, lng) => void handleMapPinCoordinates(lat, lng, 'saved_addr')}
                    />
                  )}
                  <button
                    type="submit"
                    disabled={addingAddr}
                    className="h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold"
                  >
                    {addingAddr ? 'Adding...' : 'Save Address'}
                  </button>
                </form>
              </div>
            </div>

            {wishlistProducts.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                    Saved Wishlist ({wishlistProducts.length})
                  </h2>
                </div>
                <div className="divide-y divide-slate-100">
                  {wishlistProducts.map((p) => (
                    <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-[#0F172A] truncate">{p.english_name}</p>
                        <p className="text-slate-500 font-mono tabular-nums">
                          {formatINR(p.selling_price)} / {p.unit}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={p.stock_quantity <= 0}
                          onClick={() => addProductToCart(p, 1)}
                          className="h-8 px-3 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:bg-slate-200 text-white font-semibold"
                        >
                          Add to Cart
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleWishlist(p.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600"
                          aria-label="Remove from wishlist"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Credit Ledger Statement */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-[#0F172A]">Credit &amp; Payment Ledger</h2>
                {ledgerData && ledgerData.entries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#5B21B6] hover:underline no-print"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Statement
                  </button>
                )}
              </div>
              {!ledgerData || ledgerData.entries.length === 0 ? (
                <EmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title="No ledger entries yet"
                  description="Credit bills and repayments recorded by Dhanam Stores appear here with timestamps."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-4 text-left font-medium">Date &amp; Time (IST)</th>
                        <th className="py-2.5 px-4 text-left font-medium">Type</th>
                        <th className="py-2.5 px-4 text-left font-medium">Method / Ref</th>
                        <th className="py-2.5 px-4 text-right font-medium">Amount</th>
                        <th className="py-2.5 px-4 text-right font-medium">Balance After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ledgerData.entries.map((entry) => {
                        const isPayment = entry.entry_type.includes('payment');
                        return (
                          <tr key={entry.id}>
                            <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">{formatDateTimeIST(entry.created_at)}</td>
                            <td className="py-2.5 px-4 font-medium text-[#0F172A] capitalize">
                              {entry.entry_type.replace('_', ' ')}
                              {entry.notes && <span className="block text-[11px] font-normal text-slate-500">{entry.notes}</span>}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 font-mono">
                              {entry.payment_method} {entry.reference_no ? `· ${entry.reference_no}` : ''}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                isPayment ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {isPayment ? '-' : '+'}
                              {formatINR(entry.amount)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#0F172A] whitespace-nowrap">
                              {formatINR(entry.balance_after)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (Home, Categories, Search, Cart, Account) */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 h-[56px] bg-white border-t border-slate-200 grid grid-cols-5 z-30 no-print"
        aria-label="Mobile storefront navigation"
      >
        <button
          type="button"
          onClick={() => setActiveTab('shop')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            activeTab === 'shop' ? 'text-[#5B21B6]' : 'text-slate-500'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Home</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('shop');
            setTimeout(() => categoriesSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-500"
        >
          <LayoutGrid className="w-4 h-4" />
          <span>Categories</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('shop');
            setTimeout(() => searchInputRef.current?.focus(), 60);
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-500"
        >
          <Search className="w-4 h-4" />
          <span>Search</span>
        </button>
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-600"
        >
          <ShoppingBag className="w-4 h-4 text-[#EA580C]" />
          <span>Cart{cart.length > 0 ? ` (${cart.length})` : ''}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('account')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            activeTab === 'account' ? 'text-[#5B21B6]' : 'text-slate-500'
          }`}
        >
          <User className="w-4 h-4" />
          <span>Account</span>
        </button>
      </nav>

      {/* Weight Selector Modal */}
      <Modal
        open={Boolean(weightProduct)}
        onClose={() => setWeightProduct(null)}
        title={weightProduct?.english_name || 'Select Weight'}
        subtitle={
          weightProduct
            ? `${formatINR(weightProduct.selling_price)} per ${weightProduct.unit} · ${formatNumberIN(weightProduct.stock_quantity, 3)} ${weightProduct.unit} in stock`
            : undefined
        }
        size="sm"
      >
        {weightProduct && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {WEIGHT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={preset.qty > weightProduct.stock_quantity}
                  onClick={() => {
                    addProductToCart(weightProduct, preset.qty, preset.label);
                    setWeightProduct(null);
                  }}
                  className="p-3 rounded-lg border border-slate-200 hover:border-[#5B21B6] hover:bg-violet-50 disabled:opacity-40 text-center transition-colors"
                >
                  <p className="text-sm font-semibold text-[#0F172A]">{preset.label}</p>
                  <p className="text-xs font-mono tabular-nums text-[#5B21B6] mt-0.5">
                    {formatINR(weightProduct.selling_price * preset.qty)}
                  </p>
                </button>
              ))}
            </div>
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <label className="block text-xs font-medium text-slate-700">Custom weight (grams)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={50}
                  step={50}
                  value={customGrams}
                  onChange={(e) => setCustomGrams(e.target.value)}
                  className="flex-1 h-9 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    const g = Number(customGrams);
                    if (!Number.isFinite(g) || g <= 0) return;
                    const qty = Math.round((g / 1000) * 1000) / 1000;
                    addProductToCart(weightProduct, qty, g >= 1000 ? `${qty}kg` : `${g}g`);
                    setWeightProduct(null);
                  }}
                  className="h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-semibold"
                >
                  Add {customGrams}g
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Slide-Over Cart & Checkout Drawer */}
      <AnimatePresence>
        {cartOpen && (
          <div className="fixed inset-0 z-50 flex justify-end no-print" role="dialog" aria-modal="true" aria-label="Shopping cart">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-[#0F172A]/50"
              onClick={() => setCartOpen(false)}
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
            >
              <div className="h-14 px-5 border-b border-slate-200 flex items-center justify-between shrink-0 bg-[#0F172A] text-white">
                <h2 className="font-display text-sm font-bold">
                  Your Cart ({cart.length} {cart.length === 1 ? 'item' : 'items'})
                </h2>
                <button
                  type="button"
                  onClick={() => setCartOpen(false)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
                  aria-label="Close cart"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {cart.length === 0 ? (
                <div className="flex-1 flex items-center justify-center p-6">
                  <EmptyState
                    icon={<ShoppingBag className="w-5 h-5" />}
                    title="Your cart is empty"
                    description="Add groceries, vegetables, stationery, or combo offers to check out."
                  />
                </div>
              ) : (
                <form onSubmit={handlePlaceOrder} className="flex-1 flex flex-col min-h-0">
                  <div className="flex-1 overflow-y-auto p-5 space-y-5">
                    {activeTotals.freeRemaining > 0 && deliveryType === 'delivery' && (
                      <p className="text-xs text-[#4C1D95] bg-violet-50 border border-violet-200 rounded-lg px-3 py-2">
                        Add <span className="font-mono font-semibold">{formatINR(activeTotals.freeRemaining)}</span> more for free home delivery.
                      </p>
                    )}

                    {/* Line Items */}
                    <div className="divide-y divide-slate-100">
                      {cart.map((item) => {
                        const unitPrice = item.item_type === 'combo' ? item.retail_price : computeUnitPrice(item, item.quantity, user);
                        return (
                          <div key={item.key} className="py-3 flex items-start justify-between gap-3 text-xs">
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-[#0F172A] truncate">{item.name}</p>
                              <p className="text-slate-500 font-mono tabular-nums mt-0.5">
                                {formatINR(unitPrice)} / {item.unit}
                                {item.weight_label ? ` · ${item.weight_label}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="flex items-center border border-slate-200 rounded-lg h-7">
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(item.key, -1)}
                                  className="px-1.5 text-slate-600 hover:text-slate-900"
                                  aria-label="Decrease"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="px-1.5 font-mono tabular-nums text-[11px]">{formatNumberIN(item.quantity, 2)}</span>
                                <button
                                  type="button"
                                  onClick={() => updateCartQty(item.key, 1)}
                                  className="px-1.5 text-slate-600 hover:text-slate-900"
                                  aria-label="Increase"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                              <span className="w-16 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                                {formatINR(unitPrice * item.quantity)}
                              </span>
                              <button
                                type="button"
                                onClick={() => removeCartItem(item.key)}
                                className="text-slate-400 hover:text-red-600"
                                aria-label="Remove item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Promo Coupon Box */}
                    <div className="pt-3 border-t border-slate-200 space-y-2">
                      <label className="block text-xs font-semibold text-[#0F172A]">Coupon / Promo Code</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={couponInput}
                          onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                          placeholder="Enter code (e.g. DHANAM10)"
                          className="flex-1 h-9 px-3 text-xs font-mono uppercase border border-slate-300 rounded-lg"
                        />
                        {appliedCouponCode ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAppliedCouponCode('');
                              setCouponInput('');
                              setPricingError('');
                            }}
                            className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Remove
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleApplyCoupon()}
                            className="h-9 px-3.5 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold"
                          >
                            Apply
                          </button>
                        )}
                      </div>
                      {pricingError && (
                        <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                          {pricingError}
                        </p>
                      )}
                      {activeTotals.couponApplied && (
                        <p className="text-[11px] text-[#5B21B6] font-medium">
                          Applied <strong>{activeTotals.couponApplied.code}</strong>: {activeTotals.couponApplied.title}
                        </p>
                      )}
                    </div>

                    {/* Fulfilment & Address */}
                    <div className="space-y-2.5 pt-3 border-t border-slate-200">
                      <p className="text-xs font-semibold text-[#0F172A]">Fulfilment</p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={settings?.delivery_enabled === false}
                          onClick={() => setDeliveryType('delivery')}
                          className={`flex items-center justify-center gap-1.5 h-9 rounded-lg border text-xs font-medium disabled:opacity-40 ${
                            deliveryType === 'delivery'
                              ? 'border-[#5B21B6] bg-violet-50 text-[#5B21B6]'
                              : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          <Truck className="w-3.5 h-3.5" />
                          {settings?.delivery_enabled === false ? 'Delivery Paused' : 'Home Delivery'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeliveryType('pickup')}
                          className={`flex items-center justify-center gap-1.5 h-9 rounded-lg border text-xs font-medium ${
                            deliveryType === 'pickup'
                              ? 'border-[#5B21B6] bg-violet-50 text-[#5B21B6]'
                              : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          <Package className="w-3.5 h-3.5" />
                          Store Pickup
                        </button>
                      </div>

                      {activeTotals.minOrderGap > 0 && deliveryType === 'delivery' && (
                        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                          Minimum order for delivery is{' '}
                          <span className="font-mono font-semibold">{formatINR(activeTotals.minOrderAmount)}</span>. Add{' '}
                          <span className="font-mono font-semibold">{formatINR(activeTotals.minOrderGap)}</span> more or select Store Pickup.
                        </p>
                      )}

                      {deliveryType === 'delivery' && (
                        <div className="space-y-2">
                          {settings?.delivery_time_slots && settings.delivery_time_slots.length > 0 && (
                            <select
                              value={deliveryTimeSlot}
                              onChange={(e) => setDeliveryTimeSlot(e.target.value)}
                              className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-lg bg-white"
                            >
                              {settings.delivery_time_slots.map((slot) => (
                                <option key={slot} value={slot}>
                                  Slot: {slot}
                                </option>
                              ))}
                            </select>
                          )}

                          {addresses.length > 0 && (
                            <select
                              value={addresses.some((a) => a.address_line === selectedAddress) ? selectedAddress : ''}
                              onChange={(e) => {
                                const found = addresses.find((a) => a.address_line === e.target.value);
                                if (found) {
                                  setSelectedAddress(found.address_line);
                                  setDeliveryPincode(found.pincode || '641655');
                                  setDeliveryLat(found.latitude);
                                  setDeliveryLng(found.longitude);
                                }
                              }}
                              className="w-full h-9 px-2.5 text-xs border border-slate-300 rounded-lg bg-white"
                            >
                              <option value="">Choose saved address...</option>
                              {addresses.map((a) => (
                                <option key={a.id} value={a.address_line}>
                                  {a.label}: {a.address_line.slice(0, 48)}
                                </option>
                              ))}
                            </select>
                          )}

                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-medium text-slate-700">Delivery Address *</label>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => setShowCheckoutMap((v) => !v)}
                                className="text-[11px] font-medium text-slate-600 hover:text-[#5B21B6]"
                              >
                                {showCheckoutMap ? 'Hide Map' : 'Pin on Map'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowCheckoutMap(true);
                                  void handleCaptureLocation();
                                }}
                                disabled={locating}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5B21B6] hover:underline"
                              >
                                <MapPin className="w-3 h-3" />
                                {locating ? 'Detecting GPS...' : deliveryLat ? 'GPS Active' : 'Detect GPS'}
                              </button>
                            </div>
                          </div>

                          <AddressAutocompleteField
                            placeholder="Search street or landmark via Google Maps..."
                            onPlaceSelected={(place) => {
                              if (place.address) setSelectedAddress(place.address);
                              if (place.pincode) setDeliveryPincode(place.pincode);
                              if (place.lat !== null && place.lng !== null) {
                                setDeliveryLat(place.lat);
                                setDeliveryLng(place.lng);
                                setShowCheckoutMap(true);
                              }
                              setDetectedAddressPreview(null);
                            }}
                          />

                          {detectedAddressPreview && (
                            <div className="p-2.5 rounded-lg bg-violet-50 border border-violet-200 text-[11px] space-y-1.5">
                              <p className="text-[#4C1D95] leading-snug">
                                <strong>Detected Address:</strong> {detectedAddressPreview.address}
                              </p>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedAddress(detectedAddressPreview.address);
                                    setDetectedAddressPreview(null);
                                  }}
                                  className="h-6 px-2.5 rounded bg-[#5B21B6] text-white font-medium"
                                >
                                  Use Detected Address
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDetectedAddressPreview(null)}
                                  className="text-slate-600 hover:underline"
                                >
                                  Keep Typed Text
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-3 gap-2">
                            <textarea
                              required
                              rows={2}
                              value={selectedAddress}
                              onChange={(e) => setSelectedAddress(e.target.value)}
                              placeholder="Door no., street, landmark..."
                              className="col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-lg resize-none"
                            />
                            <input
                              type="text"
                              value={deliveryPincode}
                              onChange={(e) => setDeliveryPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="Pincode"
                              className="h-full px-3 text-xs font-mono border border-slate-300 rounded-lg"
                            />
                          </div>

                          {showCheckoutMap && (
                            <DeliveryPinMap
                              lat={deliveryLat}
                              lng={deliveryLng}
                              storeName={storeName}
                              pinLabel="Delivery Drop Point"
                              heightClass="h-44"
                              onSelectCoordinates={(lat, lng) => void handleMapPinCoordinates(lat, lng, 'checkout')}
                            />
                          )}
                        </div>
                      )}
                    </div>

                    {/* Payment Method */}
                    <div className="space-y-2.5 pt-3 border-t border-slate-200">
                      <p className="text-xs font-semibold text-[#0F172A]">Payment Method</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          {
                            id: 'cash' as const,
                            enabled: settings?.payment_cash_enabled !== false,
                            label: deliveryType === 'pickup' ? 'Pay at Shop' : 'Cash on Delivery',
                          },
                          {
                            id: 'paytm_upi' as const,
                            enabled: settings?.payment_paytm_enabled !== false,
                            label: 'Paytm / UPI QR',
                          },
                          {
                            id: 'razorpay' as const,
                            enabled: settings?.payment_razorpay_enabled !== false,
                            label: 'Razorpay',
                          },
                        ]
                          .filter((m) => m.enabled)
                          .map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setPaymentMethod(m.id)}
                              className={`h-9 px-2 rounded-lg border text-[11px] font-medium transition-colors ${
                                paymentMethod === m.id
                                  ? 'border-[#5B21B6] bg-violet-50 text-[#5B21B6]'
                                  : 'border-slate-200 text-slate-600'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                      </div>

                      {paymentMethod === 'paytm_upi' && (
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3 text-center">
                          <div className="flex items-center justify-between gap-2 text-left bg-white border border-slate-200 rounded-lg px-2.5 py-2">
                            <div>
                              <p className="text-[11px] font-bold text-[#0F172A]">
                                {settings?.paytm_merchant_name || 'KAMALESH P'}
                              </p>
                              <p className="text-[11px] font-mono text-slate-600">
                                {settings?.paytm_upi_id || 'paytm.s38mno4@pty'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(settings?.paytm_upi_id || 'paytm.s38mno4@pty').catch(() => {});
                                notify('UPI ID copied.', 'success');
                              }}
                              className="inline-flex items-center gap-1 h-7 px-2 rounded border border-slate-200 text-[11px] text-slate-700 hover:bg-slate-50"
                            >
                              <Copy className="w-3 h-3" />
                              Copy
                            </button>
                          </div>

                          <QrCodeDisplay
                            src={settings?.paytm_qr_image_url || STORE_ASSETS.paytmQr}
                            merchantName={settings?.paytm_merchant_name || 'KAMALESH P'}
                            label={settings?.paytm_upi_id || 'paytm.s38mno4@pty'}
                            size={170}
                          />

                          {upiUri && (
                            <details className="text-left">
                              <summary className="text-[11px] font-medium text-[#5B21B6] cursor-pointer">
                                Or scan exact-amount QR ({formatINR(activeTotals.total)})
                              </summary>
                              <div className="pt-2 flex justify-center">
                                <QrCodeDisplay value={upiUri} size={136} label={`Pay exact ${formatINR(activeTotals.total)}`} />
                              </div>
                            </details>
                          )}

                          <input
                            type="text"
                            value={paymentRef}
                            onChange={(e) => setPaymentRef(e.target.value)}
                            placeholder="Enter 12-digit UPI UTR / Reference Number"
                            className="w-full h-9 px-3 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      )}

                      <input
                        type="text"
                        value={orderNotes}
                        onChange={(e) => setOrderNotes(e.target.value)}
                        placeholder="Delivery or packing notes (optional)"
                        className="w-full h-9 px-3 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  {/* Sticky Totals & Place Order CTA */}
                  <div className="p-5 border-t border-slate-200 bg-slate-50 space-y-3 shrink-0">
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span className="font-mono tabular-nums">{formatINR(activeTotals.subtotal)}</span>
                      </div>
                      {activeTotals.itemDiscount > 0 && (
                        <div className="flex justify-between text-[#EA580C] font-medium">
                          <span>Product &amp; Offer Savings</span>
                          <span className="font-mono tabular-nums">-{formatINR(activeTotals.itemDiscount)}</span>
                        </div>
                      )}
                      {activeTotals.billDiscount > 0 && (
                        <div className="flex justify-between text-[#5B21B6] font-medium">
                          <span>Store Campaign Discount</span>
                          <span className="font-mono tabular-nums">-{formatINR(activeTotals.billDiscount)}</span>
                        </div>
                      )}
                      {activeTotals.couponDiscount > 0 && (
                        <div className="flex justify-between text-[#5B21B6] font-semibold">
                          <span>Coupon ({activeTotals.couponApplied?.code || appliedCouponCode})</span>
                          <span className="font-mono tabular-nums">-{formatINR(activeTotals.couponDiscount)}</span>
                        </div>
                      )}
                      {activeTotals.taxAmount > 0 && (
                        <div className="flex justify-between text-slate-600">
                          <span>Tax</span>
                          <span className="font-mono tabular-nums">{formatINR(activeTotals.taxAmount)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-slate-600">
                        <span>
                          Delivery
                          {activeTotals.distanceKm !== null ? ` (${activeTotals.distanceKm} km)` : ''}
                        </span>
                        <span className="font-mono tabular-nums">
                          {activeTotals.deliveryCharge > 0 ? formatINR(activeTotals.deliveryCharge) : 'Free'}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-[#0F172A] pt-1.5 border-t border-slate-200">
                        <span>Total Payable {calculatingPrice ? '...' : ''}</span>
                        <span className="font-mono tabular-nums">{formatINR(activeTotals.total)}</span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={
                        placingOrder ||
                        Boolean(settings?.is_holiday) ||
                        Boolean(pricingError) ||
                        (deliveryType === 'delivery' && activeTotals.minOrderGap > 0)
                      }
                      className="w-full h-10 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {settings?.is_holiday
                        ? 'Store Closed Today'
                        : placingOrder
                        ? 'Placing order...'
                        : `Place Order · ${formatINR(activeTotals.total)}`}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Utility Counter Info Modal (Money Transfer / Mobile Recharge) */}
      <Modal
        open={Boolean(utilityModalKind)}
        onClose={() => setUtilityModalKind(null)}
        title={utilityModalKind === 'money_transfer' ? 'Money Transfer Desk' : 'Mobile & DTH Recharge Desk'}
        size="sm"
      >
        <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
          <p>
            {utilityModalKind === 'money_transfer'
              ? `Instant domestic money transfer services are available at ${storeName} (${settings?.address_line1 || 'A.Kurumbapalayam Bus Stop, Cheyur - 641655'}).`
              : `Prepaid mobile, Jio/Airtel/VI packs, and DTH recharges are processed instantly at our counter or via WhatsApp request.`}
          </p>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 font-mono text-[11px] text-[#0F172A]">
            Store Helpline / WhatsApp: {whatsappNumber}
          </div>
          <a
            href={buildWhatsAppUrl(
              whatsappNumber,
              `Hello ${storeName}, I need assistance with ${
                utilityModalKind === 'money_transfer' ? 'Money Transfer' : 'Mobile Recharge'
              }.`
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white font-semibold"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Enquire via WhatsApp
          </a>
        </div>
      </Modal>

      <InvoiceModal order={invoiceOrder} settings={settings} onClose={() => setInvoiceOrder(null)} />

      {/* Pay via Paytm QR & Submit UTR Modal */}
      <Modal
        open={Boolean(utrModalOrder)}
        onClose={() => setUtrModalOrder(null)}
        title={utrModalOrder ? `Pay UPI & Submit UTR · ${utrModalOrder.invoice_number}` : 'Pay via Paytm / UPI'}
        size="sm"
      >
        {utrModalOrder && (
          <form onSubmit={handleSubmitOrderUtr} className="space-y-4 text-xs">
            <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5">
              <div>
                <p className="text-[11px] text-slate-500">Order Payable Amount</p>
                <p className="text-xl font-bold font-mono tabular-nums text-[#5B21B6]">
                  {formatINR(utrModalOrder.total_amount)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-bold text-[#0F172A]">{settings?.paytm_merchant_name || 'KAMALESH P'}</p>
                <div className="flex items-center justify-end gap-1 mt-0.5">
                  <code className="font-mono text-[11px] text-slate-700">
                    {settings?.paytm_upi_id || 'paytm.s38mno4@pty'}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(settings?.paytm_upi_id || 'paytm.s38mno4@pty').catch(() => {});
                      notify('UPI ID copied.', 'success');
                    }}
                    className="p-1 text-slate-500 hover:text-[#5B21B6]"
                    title="Copy UPI ID"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-center">
              <QrCodeDisplay
                src={settings?.paytm_qr_image_url || STORE_ASSETS.paytmQr}
                merchantName={settings?.paytm_merchant_name || 'KAMALESH P'}
                label={settings?.paytm_upi_id || 'paytm.s38mno4@pty'}
                size={210}
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                UPI Transaction Reference / UTR Number *
              </label>
              <input
                required
                minLength={6}
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                placeholder="e.g., 432198765432"
                className="w-full h-9 px-3 font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setUtrModalOrder(null)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 font-medium"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={submittingUtr}
                className="h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white font-semibold"
              >
                {submittingUtr ? 'Submitting...' : 'Submit UTR for Verification'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(cancelOrderTarget)}
        onClose={() => setCancelOrderTarget(null)}
        onConfirm={() => {
          if (cancelOrderTarget) handleCancelOrder(cancelOrderTarget);
        }}
        title="Cancel Order"
        message={
          cancelOrderTarget
            ? `Are you sure you want to cancel order ${cancelOrderTarget.invoice_number} (${formatINR(cancelOrderTarget.total_amount)})?`
            : ''
        }
        confirmLabel="Cancel Order"
        tone="danger"
        busy={cancellingOrder}
      />
    </div>
  );
}
