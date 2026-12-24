import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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
  ScanLine,
  ShieldCheck,
  Clock,
  ArrowRight,
  BadgePercent,
  Milk,
  Flame,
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
  ProductVariant,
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
  isMissingEndpointError,
  resolveApiUrl,
} from '../lib/api';
import { getCategoryVisualAsset, STORE_ASSETS } from '../lib/assets';
import { captureCurrentLocationWithAddress } from '../lib/geolocation';
import { ConfirmModal, EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import { InvoiceModal } from '../components/InvoiceModal';
import { AddressAutocompleteField, DeliveryPinMap } from '../components/GoogleMapsWidgets';
import { BrandLogo } from '../components/BrandLogo';
import {
  computeTierUnitPrice,
  HorizontalShelf,
  ProductShelfCard,
  resolveProductOfferView,
} from '../components/StorefrontShowcase';

type CustomerTab = 'shop' | 'orders' | 'print' | 'request' | 'account';

interface CartItem {
  key: string;
  item_type: 'product' | 'combo';
  product_id?: number;
  variant_id?: number | null;
  variant_label?: string;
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
  user: AuthUser | null;
  settings: StoreSettings | null;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
  onRequestLogin?: () => void;
}

const GUEST_CART_STORAGE_KEY = 'dhanam_guest_cart';
const GUEST_WISHLIST_STORAGE_KEY = 'dhanam_guest_wishlist';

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
  user: AuthUser | null
): number {
  return computeTierUnitPrice(
    item,
    qty,
    user?.pricing_tier || 'retail',
    user?.special_discount_pct || 0
  );
}

function readStoredCart(): CartItem[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readStoredWishlist(): number[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = localStorage.getItem(GUEST_WISHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'number') : [];
  } catch {
    return [];
  }
}

export function CustomerPortal({
  user,
  settings,
  onUserUpdated,
  onLogout,
  onRequestLogin,
}: CustomerPortalProps) {
  const { notify } = useToast();
  const [activeTab, setActiveTab] = useState<CustomerTab>('shop');

  // Storefront data
  const [products, setProducts] = useState<Product[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [storeOffers, setStoreOffers] = useState<StoreOffer[]>([]);
  const [availableCoupons, setAvailableCoupons] = useState<Coupon[]>([]);
  const [bestSellerIds, setBestSellerIds] = useState<number[]>([]);
  const [frequentIds, setFrequentIds] = useState<number[]>([]);
  const [wishlistIds, setWishlistIds] = useState<number[]>(() => (user ? [] : readStoredWishlist()));
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [catalogMode, setCatalogMode] = useState<'all' | 'wishlist' | 'offers' | 'wholesale'>('all');
  const [visibleCount, setVisibleCount] = useState(48);
  const [cartPopped, setCartPopped] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const categoriesSectionRef = useRef<HTMLDivElement | null>(null);
  const catalogueSectionRef = useRef<HTMLElement | null>(null);
  const deliverySectionRef = useRef<HTMLElement | null>(null);

  // Weight picker modal
  const [weightProduct, setWeightProduct] = useState<Product | null>(null);
  const [customGrams, setCustomGrams] = useState('500');

  // Cart & live backend pricing (persisted locally for seamless guest -> sign-in handoff)
  const [cart, setCart] = useState<CartItem[]>(() => {
    const restored = readStoredCart();
    if (user && restored.length > 0) {
      try {
        localStorage.removeItem(GUEST_CART_STORAGE_KEY);
      } catch {
        // Ignore storage restrictions
      }
    }
    return restored;
  });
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
  const [selectedAddress, setSelectedAddress] = useState(user?.address || '');
  const [deliveryPincode, setDeliveryPincode] = useState('641655');
  const [deliveryLat, setDeliveryLat] = useState<number | null>(user?.latitude ?? null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(user?.longitude ?? null);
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

  const [profName, setProfName] = useState(user?.full_name || '');
  const [profMobile, setProfMobile] = useState(user?.mobile || '');
  const [profAddress, setProfAddress] = useState(user?.address || '');
  const [profConsent, setProfConsent] = useState(user?.notification_consent ?? true);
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

  const triggerCartFeedback = () => {
    setCartPopped(true);
    window.setTimeout(() => setCartPopped(false), 280);
  };

  const scrollToCatalogue = () => {
    window.setTimeout(() => {
      catalogueSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const navigateTab = (tab: CustomerTab) => {
    if (tab !== 'shop' && !user) {
      notify('Please sign in or create an account to access this section.', 'info');
      onRequestLogin?.();
      return;
    }
    setActiveTab(tab);
  };

  useEffect(() => {
    if (user) return;
    try {
      localStorage.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage errors
    }
  }, [cart, user]);

  useEffect(() => {
    if (user) return;
    try {
      localStorage.setItem(GUEST_WISHLIST_STORAGE_KEY, JSON.stringify(wishlistIds));
    } catch {
      // Ignore storage errors
    }
  }, [wishlistIds, user]);

  const loadCatalog = async () => {
    setLoadingCatalog(true);
    try {
      if (!user) {
        try {
          const pubRes = await apiFetch<{
            products: Product[];
            combos: Combo[];
            offers: StoreOffer[];
            coupons: Coupon[];
            best_seller_ids: number[];
          }>('/api/storefront/public');
          setProducts(pubRes.products || []);
          setCombos((pubRes.combos || []).filter((c) => c.is_active));
          setStoreOffers(pubRes.offers || []);
          setAvailableCoupons(pubRes.coupons || []);
          setBestSellerIds(pubRes.best_seller_ids || []);
          setFrequentIds([]);
        } catch (err: any) {
          if (!isMissingEndpointError(err)) throw err;
          setProducts([]);
          setCombos([]);
          setStoreOffers([]);
          setAvailableCoupons([]);
          setBestSellerIds([]);
          setFrequentIds([]);
        }
      } else {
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
      }
    } catch (err: any) {
      notify(err.message || 'Unable to load store catalogue.', 'error');
    } finally {
      setLoadingCatalog(false);
    }
  };

  const loadOrders = async () => {
    if (!user) return;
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
    if (!user) return;
    try {
      const res = await apiFetch<{ requests: PrintRequest[] }>('/api/print-requests');
      setPrintRequests(res.requests || []);
    } catch (err: any) {
      notify(err.message || 'Could not load print requests.', 'error');
    }
  };

  const loadProductRequests = async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ requests: ProductRequestRecord[] }>('/api/product-requests');
      setProductRequests(res.requests || []);
    } catch (err: any) {
      notify(err.message || 'Could not load product requests.', 'error');
    }
  };

  const loadAddresses = async () => {
    if (!user) return;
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
    if (!user?.customer_id) return;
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
    if (!user) return;
    try {
      const res = await apiFetch<{ notifications: StoreNotification[] }>('/api/notifications');
      setNotifications(res.notifications || []);
    } catch (err: any) {
      notify(err.message || 'Could not load notifications.', 'error');
    }
  };

  useEffect(() => {
    loadCatalog();
    if (user) {
      loadAddresses();
      loadNotifications();
    }
  }, [user?.id]);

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
    if (!user) return;
    if (activeTab === 'orders') loadOrders();
    if (activeTab === 'print') loadPrintRequests();
    if (activeTab === 'request') loadProductRequests();
    if (activeTab === 'account') {
      loadAddresses();
      loadLedger();
    }
  }, [activeTab, user]);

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

  const syncPricingWithBackend = useCallback(
    async (codeOverride?: string) => {
      if (!user || cart.length === 0) {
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
              variant_id: item.variant_id ?? undefined,
              variant_label: item.variant_label || undefined,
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
    [user, cart, deliveryType, selectedAddress, deliveryPincode, deliveryLat, deliveryLng, appliedCouponCode]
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
        const res = resolveProductOfferView(p, p.selling_price);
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

  useEffect(() => {
    setVisibleCount(48);
  }, [category, catalogMode, search]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount]
  );

  const wishlistProducts = useMemo(
    () => products.filter((p) => wishlistIds.includes(p.id)),
    [products, wishlistIds]
  );

  const quickReorderProducts = useMemo(
    () => products.filter((p) => frequentIds.includes(p.id) && p.stock_quantity > 0).slice(0, 8),
    [products, frequentIds]
  );

  const bestSellerProducts = useMemo(
    () => products.filter((p) => bestSellerIds.includes(p.id) && p.stock_quantity > 0).slice(0, 10),
    [products, bestSellerIds]
  );

  const freshArrivalsProducts = useMemo(
    () => [...products].filter((p) => p.stock_quantity > 0).sort((a, b) => b.id - a.id).slice(0, 10),
    [products]
  );

  const vegetableOnlyProducts = useMemo(
    () =>
      products
        .filter((p) => /vegetable|greens/i.test(p.category) && p.stock_quantity > 0)
        .slice(0, 10),
    [products]
  );

  const bananaFruitProducts = useMemo(
    () =>
      products
        .filter((p) => /fruit/i.test(p.category) && p.stock_quantity > 0)
        .slice(0, 10),
    [products]
  );

  const chapatiBatterProducts = useMemo(
    () =>
      products
        .filter((p) => /batter|chappati|chapati/i.test(p.category) && p.stock_quantity > 0)
        .slice(0, 10),
    [products]
  );

  const snackProducts = useMemo(
    () =>
      products
        .filter((p) => /snack/i.test(p.category) && p.stock_quantity > 0)
        .slice(0, 12),
    [products]
  );

  const dairyProducts = useMemo(
    () =>
      products
        .filter((p) => /milk|dairy/i.test(p.category) && p.stock_quantity > 0)
        .slice(0, 12),
    [products]
  );

  const masalaSpiceProducts = useMemo(
    () =>
      products
        .filter((p) => /masala|spice/i.test(p.category) && p.stock_quantity > 0)
        .slice(0, 12),
    [products]
  );

  const groceryEssentialProducts = useMemo(
    () =>
      products
        .filter((p) => /grocery|staple|rice|oil|bakery|household/i.test(p.category) && p.stock_quantity > 0)
        .slice(0, 10),
    [products]
  );

  const discountedProducts = useMemo(
    () =>
      products
        .filter((p) => {
          const info = resolveProductOfferView(p, p.selling_price);
          return (info.strikePrice !== null || Boolean(info.badgeText)) && p.stock_quantity > 0;
        })
        .slice(0, 10),
    [products]
  );

  const toggleWishlist = async (productId: number) => {
    if (!user) {
      setWishlistIds((prev) => {
        const exists = prev.includes(productId);
        notify(exists ? 'Removed from wishlist.' : 'Saved to wishlist.', 'info');
        return exists ? prev.filter((id) => id !== productId) : [...prev, productId];
      });
      return;
    }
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

  const addProductToCart = (
    product: Product,
    qty = 1,
    weightLabel = '',
    variant?: ProductVariant | null
  ) => {
    if (product.is_available === 0) {
      notify(`${product.english_name} is temporarily unavailable.`, 'error');
      return;
    }
    const activeVariants = (product.variants || []).filter((v) => v.is_active !== 0);
    const chosenVariant = variant || (activeVariants.length === 1 ? activeVariants[0] : null);
    const rawPrice = chosenVariant
      ? chosenVariant.selling_price
      : Number(product.price_pending) === 1
      ? null
      : product.selling_price;
    if (rawPrice === null || rawPrice === undefined || Number(rawPrice) <= 0) {
      notify(`Price is updating soon for ${product.english_name}.`, 'info');
      return;
    }
    const stockCap = chosenVariant ? Number(chosenVariant.stock_quantity ?? 0) : Number(product.stock_quantity ?? 0);
    const unitLbl = chosenVariant?.unit || product.unit;
    if (stockCap <= 0) {
      notify(`${product.english_name}${chosenVariant ? ` (${chosenVariant.label})` : ''} is currently out of stock.`, 'error');
      return;
    }
    const key = chosenVariant
      ? `p-${product.id}-v-${chosenVariant.id}`
      : weightLabel
      ? `p-${product.id}-${weightLabel}`
      : `p-${product.id}`;
    const displayLabel = chosenVariant ? `${product.english_name} (${chosenVariant.label})` : product.english_name;
    const retailPrice = Number(rawPrice);
    const wholesalePrice = chosenVariant
      ? Number(chosenVariant.wholesale_price ?? retailPrice)
      : Number(product.wholesale_price || retailPrice);

    setCart((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        const nextQty = Math.round((existing.quantity + qty) * 1000) / 1000;
        if (nextQty > stockCap) {
          notify(`Only ${formatNumberIN(stockCap, 3)} ${unitLbl} available.`, 'error');
          return prev;
        }
        return prev.map((i) => (i.key === key ? { ...i, quantity: nextQty } : i));
      }
      if (qty > stockCap) {
        notify(`Only ${formatNumberIN(stockCap, 3)} ${unitLbl} available.`, 'error');
        return prev;
      }
      return [
        ...prev,
        {
          key,
          item_type: 'product',
          product_id: product.id,
          variant_id: chosenVariant ? chosenVariant.id : null,
          variant_label: chosenVariant ? chosenVariant.label : weightLabel,
          category: product.category,
          name: displayLabel,
          tamil_name: product.tamil_name,
          image_url: product.image_url,
          unit: unitLbl,
          quantity: qty,
          retail_price: retailPrice,
          wholesale_price: wholesalePrice,
          wholesale_min_qty: product.wholesale_min_qty,
          special_price: product.special_price,
          max_stock: stockCap,
          weight_label: weightLabel || (chosenVariant ? chosenVariant.label : ''),
          is_weight_based: Boolean(product.is_weight_based),
        },
      ];
    });
    triggerCartFeedback();
    notify(`Added ${displayLabel}${weightLabel && !chosenVariant ? ` (${weightLabel})` : ''} to cart.`, 'success');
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
    triggerCartFeedback();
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
      if (!user) {
        onRequestLogin?.();
        return;
      }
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
            variant_id: item.variant_id ?? undefined,
            variant_label: item.variant_label || undefined,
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
      `Online order - ${user?.full_name || 'Customer'}`
    );
  }, [settings, activeTotals.total, user?.full_name]);

  const NAV_ITEMS: Array<{ key: CustomerTab; label: string; icon: typeof ShoppingBag }> = [
    { key: 'shop', label: 'Shop', icon: ShoppingBag },
    { key: 'orders', label: 'My Orders', icon: ClipboardList },
    { key: 'print', label: 'Print & Xerox', icon: Printer },
    { key: 'request', label: 'Request Item', icon: MessageSquarePlus },
    { key: 'account', label: 'Account', icon: User },
  ];

  // Visual Department Cards (Groceries & Vegetables, Stationery & Books, 20L Water, Xerox & Printing, Document Scanning, Wholesale & Retail, Doorstep Delivery, Money Transfer, Mobile Recharge)
  const VISUAL_DEPARTMENTS: Array<{
    title: string;
    subtitle: string;
    image?: string;
    icon: typeof ShoppingBasket;
    tag: string;
    onClick: () => void;
  }> = [
    {
      title: 'Grocery & Vegetables',
      subtitle: 'Farm produce, staples, rice & cold-pressed oils',
      image: STORE_ASSETS.groceryFlatlay,
      icon: ShoppingBasket,
      tag: 'Daily Fresh',
      onClick: () => {
        setCategory('Grocery');
        setCatalogMode('all');
        setActiveTab('shop');
        scrollToCatalogue();
      },
    },
    {
      title: 'Stationery & Books',
      subtitle: 'Notebooks, pens, school & office supplies',
      image: STORE_ASSETS.categoryStationeryBooks,
      icon: BookOpen,
      tag: 'School & Office',
      onClick: () => {
        setCategory('Stationery');
        setCatalogMode('all');
        setActiveTab('shop');
        scrollToCatalogue();
      },
    },
    {
      title: '20L Drinking Water',
      subtitle: 'Purified RO cans with doorstep refill return',
      image: STORE_ASSETS.waterCan,
      icon: Droplets,
      tag: 'Can Delivery',
      onClick: () => {
        setCategory('Water Supply');
        setCatalogMode('all');
        setActiveTab('shop');
        scrollToCatalogue();
      },
    },
    {
      title: 'Xerox & Printing',
      subtitle: 'A4 / Legal / A3 crisp B&W & colour ink-tank prints',
      image: STORE_ASSETS.printStation,
      icon: Printer,
      tag: 'Canon PIXMA',
      onClick: () => navigateTab('print'),
    },
    {
      title: 'Document Scanning',
      subtitle: 'High-DPI document scans & merged PDF output',
      image: STORE_ASSETS.categoryXeroxScanning,
      icon: ScanLine,
      tag: 'PDF & Photo',
      onClick: () => {
        setPrintService('scanning');
        setPrintOption('pdf');
        navigateTab('print');
      },
    },
    {
      title: 'Wholesale & Delivery',
      subtitle: 'Bulk pack pricing & reliable doorstep dispatch',
      image: STORE_ASSETS.categoryWholesaleDelivery,
      icon: Boxes,
      tag: 'Bulk & Local',
      onClick: () => {
        setCategory('All');
        setCatalogMode('wholesale');
        setActiveTab('shop');
        scrollToCatalogue();
      },
    },
  ];

  const COUNTER_SERVICES: Array<{
    title: string;
    subtitle: string;
    icon: typeof ArrowLeftRight;
    actionLabel: string;
    onClick: () => void;
  }> = [
    {
      title: 'Money Transfer',
      subtitle: 'Instant domestic bank remittance & IMPS counter desk',
      icon: ArrowLeftRight,
      actionLabel: 'Enquire Desk',
      onClick: () => setUtilityModalKind('money_transfer'),
    },
    {
      title: 'Mobile Recharge',
      subtitle: 'Prepaid Jio, Airtel, VI & DTH bill payments at store',
      icon: Smartphone,
      actionLabel: 'Request Recharge',
      onClick: () => setUtilityModalKind('mobile_recharge'),
    },
    {
      title: 'Doorstep Delivery',
      subtitle: 'Scheduled home delivery across Cheyur & nearby areas',
      icon: Truck,
      actionLabel: 'Delivery Info',
      onClick: () => deliverySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    },
    {
      title: 'Special Discounts',
      subtitle: 'Live festival deals, value combos & wholesale slabs',
      icon: BadgePercent,
      actionLabel: 'View Offers',
      onClick: () => {
        setCategory('All');
        setCatalogMode('offers');
        scrollToCatalogue();
      },
    },
  ];

  const featuredOffer = storeOffers.find((o) => o.is_featured) || storeOffers[0] || null;
  const whatsappSupportUrl = buildWhatsAppUrl(
    whatsappNumber,
    user
      ? `Hello ${storeName}, I am ${user.full_name} (${user.mobile}) and need support with my order.`
      : `Hello ${storeName}, I would like to enquire about products and delivery.`
  );

  const addressLine = [
    settings?.address_line1 || 'A.Kurumbapalayam Bus Stop,',
    settings?.address_line2 || 'Cheyur Road,',
    settings?.city_pincode || 'Cheyur - 641655,',
    settings?.state_country || 'Tamil Nadu, India',
  ]
    .filter(Boolean)
    .join(' ');

  const selectDepartment = (
    target:
      | 'all'
      | 'grocery'
      | 'dairy'
      | 'masalas'
      | 'vegetables'
      | 'fruits'
      | 'batter'
      | 'snacks'
      | 'stationery'
      | 'water'
      | 'printing'
      | 'wholesale'
  ) => {
    if (target === 'printing') {
      navigateTab('print');
      return;
    }
    setActiveTab('shop');
    if (target === 'all') {
      setCategory('All');
      setCatalogMode('all');
      scrollToCatalogue();
      return;
    }
    if (target === 'wholesale') {
      setCategory('All');
      setCatalogMode('wholesale');
      scrollToCatalogue();
      return;
    }
    setCatalogMode('all');
    const match = categories.find((cat) => {
      const c = cat.toLowerCase();
      if (target === 'grocery') return c.includes('grocery') || c.includes('rice') || c.includes('essential');
      if (target === 'dairy') return c.includes('milk') || c.includes('dairy');
      if (target === 'masalas') return c.includes('masala') || c.includes('spice');
      if (target === 'vegetables') return c.includes('vegetable');
      if (target === 'fruits') return c.includes('fruit');
      if (target === 'batter') return c.includes('batter') || c.includes('chappati') || c.includes('chapati');
      if (target === 'snacks') return c.includes('snack');
      if (target === 'stationery') return c.includes('stationery') || c.includes('book');
      if (target === 'water') return c.includes('water');
      return false;
    });
    setCategory(
      match ||
        (target === 'dairy'
          ? 'Milk & Dairy'
          : target === 'masalas'
          ? 'Masalas & Spices'
          : target === 'vegetables'
          ? 'Vegetables'
          : target === 'fruits'
          ? 'Fruits'
          : target === 'stationery'
          ? 'Stationery'
          : target === 'water'
          ? 'Water Supply'
          : 'Grocery')
    );
    scrollToCatalogue();
  };

  const renderProductCard = (product: Product, compactWidth = false) => {
    const inCartItem = !product.is_weight_based ? cart.find((c) => c.key === `p-${product.id}`) : null;
    return (
      <ProductShelfCard
        key={product.id}
        product={product}
        pricingTier={user?.pricing_tier || 'retail'}
        specialDiscountPct={user?.special_discount_pct || 0}
        isSaved={wishlistIds.includes(product.id)}
        cartQuantity={inCartItem ? inCartItem.quantity : null}
        onToggleWishlist={toggleWishlist}
        onAddProduct={(p, qty, wLabel, variant) => addProductToCart(p, qty, wLabel, variant)}
        onSelectWeight={(p) => {
          setWeightProduct(p);
          setCustomGrams('500');
        }}
        onUpdateCartQty={(delta) => {
          if (inCartItem) updateCartQty(inCartItem.key, delta);
        }}
        compactWidth={compactWidth}
      />
    );
  };

  const DEPARTMENT_NAV = [
    { id: 'all' as const, label: 'All Departments', icon: LayoutGrid },
    { id: 'grocery' as const, label: 'Groceries', icon: ShoppingBasket },
    { id: 'dairy' as const, label: 'Milk & Curd', icon: Milk },
    { id: 'masalas' as const, label: 'Masalas', icon: Flame },
    { id: 'batter' as const, label: 'Chapati & Batter', icon: Package },
    { id: 'snacks' as const, label: 'Snacks ₹5–₹50', icon: Sparkles },
    { id: 'vegetables' as const, label: 'Vegetables', icon: Tag },
    { id: 'fruits' as const, label: 'Bananas', icon: ShoppingBag },
    { id: 'stationery' as const, label: 'Stationery', icon: BookOpen },
    { id: 'water' as const, label: 'Water Supply', icon: Droplets },
    { id: 'printing' as const, label: 'Printing', icon: Printer },
    { id: 'wholesale' as const, label: 'Wholesale', icon: Boxes },
  ];

  const showMultipleCarousels = products.length > 2 && category === 'All' && !search.trim() && catalogMode === 'all';

  return (
    <div className="min-h-screen bg-[#F7F7F8] text-[#252525] flex flex-col overflow-x-clip">
      {/* Main Retail Header + Horizontal Department Strip */}
      <header className="bg-white border-b border-[#E4E4E7] sticky top-0 z-30 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-5">
          {/* Left: Store Brand + Location */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('shop');
                setCategory('All');
                setCatalogMode('all');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center gap-2.5 text-left"
            >
              <BrandLogo logoUrl={settings?.store_logo_url} storeName={storeName} size="sm" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (user) {
                  setActiveTab('account');
                } else {
                  setActiveTab('shop');
                  deliverySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              }}
              className="hidden xl:inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-[#F7F7F8] border border-[#E4E4E7] text-[11px] text-[#71717A] hover:border-[#B91C1C]/40 max-w-[205px] transition-colors"
              title={selectedAddress || 'Cheyur local delivery zone'}
            >
              <MapPin className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
              <span className="truncate">{selectedAddress || 'Cheyur · 641655'}</span>
            </button>
          </div>

          {/* Center: Prominent Product Search Bar */}
          <div className="hidden md:flex flex-1 max-w-xl">
            <div className="relative w-full">
              <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (activeTab !== 'shop') setActiveTab('shop');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setActiveTab('shop');
                    scrollToCatalogue();
                  }
                }}
                placeholder="Search groceries, vegetables, rice, 20L water, stationery..."
                className="w-full h-10 pl-10 pr-8 text-xs sm:text-sm bg-[#F7F7F8] text-[#252525] placeholder:text-[#71717A] rounded-lg border border-[#E4E4E7] focus:bg-white focus:border-[#B91C1C] transition-colors"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#252525]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right: Wishlist, Cart, Account / Sign In */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('shop');
                setCategory('All');
                setCatalogMode(catalogMode === 'wishlist' ? 'all' : 'wishlist');
                scrollToCatalogue();
              }}
              aria-label="Saved wishlist"
              className={`relative p-2 rounded-lg transition-colors ${
                catalogMode === 'wishlist'
                  ? 'bg-[#B91C1C]/10 text-[#B91C1C]'
                  : 'text-[#71717A] hover:text-[#B91C1C] hover:bg-[#F7F7F8]'
              }`}
              title="Wishlist"
            >
              <Heart className={`w-4 h-4 ${wishlistIds.length > 0 ? 'text-[#B91C1C]' : ''}`} />
              {wishlistIds.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-mono font-bold flex items-center justify-center">
                  {wishlistIds.length}
                </span>
              )}
            </button>

            {user && (
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    if (!notifOpen) loadNotifications();
                  }}
                  className="relative p-2 rounded-lg text-[#71717A] hover:text-[#B91C1C] hover:bg-[#F7F7F8] transition-colors"
                  aria-label="Order notifications"
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotifs > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#D97706] text-[#252525] text-[10px] font-mono font-bold flex items-center justify-center">
                      {unreadNotifs > 9 ? '9+' : unreadNotifs}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="ds-slide-up absolute right-0 mt-2 w-80 bg-white border border-[#E4E4E7] rounded-xl shadow-xl overflow-hidden z-50">
                    <div className="px-4 py-2.5 border-b border-[#E4E4E7] flex items-center justify-between bg-[#F7F7F8]">
                      <span className="text-xs font-semibold text-[#252525]">Order &amp; Store Updates</span>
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
                          className="text-[11px] font-medium text-[#B91C1C] hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#E4E4E7]/60">
                      {notifications.length === 0 ? (
                        <p className="py-6 px-4 text-center text-xs text-[#71717A]">
                          No updates yet. Order and print status updates appear here.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className={`px-4 py-2.5 text-xs ${n.is_read ? '' : 'bg-[#F7F7F8]'}`}>
                            <p className="font-medium text-[#252525]">{n.title}</p>
                            <p className="text-[#71717A] mt-0.5">{n.message}</p>
                            <p className="text-[11px] text-[#71717A]/75 mt-1">{formatDateTimeIST(n.created_at)}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className={`inline-flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                cartPopped ? 'ds-cart-pop' : ''
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#FEF2F2]" />
              <span>Cart</span>
              {cart.length > 0 && (
                <span className="font-mono tabular-nums text-[#FEF2F2]">
                  ({cart.length}) · {formatINR(activeTotals.total)}
                </span>
              )}
            </button>

            {user ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => navigateTab('account')}
                  className={`hidden sm:inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border text-xs font-medium transition-colors ${
                    activeTab === 'account'
                      ? 'border-[#B91C1C] bg-[#B91C1C]/8 text-[#B91C1C]'
                      : 'border-[#E4E4E7] text-[#252525] hover:bg-[#F7F7F8]'
                  }`}
                >
                  <User className="w-3.5 h-3.5 text-[#B91C1C]" />
                  <span className="max-w-[96px] truncate">{user.full_name.split(' ')[0]}</span>
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="p-2 rounded-lg text-[#71717A] hover:text-red-700 hover:bg-red-50 transition-colors"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onRequestLogin?.()}
                className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-lg border border-[#B91C1C]/35 bg-white hover:bg-[#F7F7F8] text-[#B91C1C] text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <User className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean Horizontal Department & Quick-Service Navigation Bar */}
        <div className="hidden md:block bg-[#F7F7F8]/90 border-t border-[#E4E4E7]/80">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-10 flex items-center justify-between gap-4">
            <nav
              className="flex items-center gap-1 overflow-x-auto no-scrollbar"
              aria-label="Store departments"
            >
              {DEPARTMENT_NAV.map((dept) => {
                const Icon = dept.icon;
                const isSelected =
                  (dept.id === 'all' && activeTab === 'shop' && category === 'All' && catalogMode === 'all') ||
                  (dept.id === 'wholesale' && activeTab === 'shop' && catalogMode === 'wholesale') ||
                  (dept.id === 'printing' && activeTab === 'print') ||
                  (activeTab === 'shop' &&
                    dept.id !== 'all' &&
                    dept.id !== 'wholesale' &&
                    dept.id !== 'printing' &&
                    category
                      .toLowerCase()
                      .includes(dept.id === 'grocery' ? 'groc' : dept.id === 'masalas' ? 'masala' : dept.id));
                return (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => selectDepartment(dept.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      isSelected
                        ? 'bg-[#B91C1C] text-white'
                        : 'text-[#71717A] hover:text-[#B91C1C] hover:bg-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{dept.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-4 shrink-0 text-xs font-medium text-[#71717A]">
              {NAV_ITEMS.filter((n) => n.key !== 'shop').map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigateTab(item.key)}
                  className={`whitespace-nowrap transition-colors ${
                    activeTab === item.key ? 'text-[#B91C1C] font-semibold' : 'hover:text-[#B91C1C]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 pb-24 md:pb-14">
        {/* Mobile Search Bar (non-sticky so sticky header remains compact <= 15%) */}
        <div className="md:hidden mb-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (activeTab !== 'shop') setActiveTab('shop');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setActiveTab('shop');
                  scrollToCatalogue();
                }
              }}
              placeholder="Search groceries, vegetables, water, stationery..."
              className="w-full h-10 pl-10 pr-8 text-xs bg-white text-[#252525] placeholder:text-[#71717A] rounded-xl border border-[#E4E4E7]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {settings?.is_holiday && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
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
          <div className="mb-5 rounded-xl border border-[#D97706]/45 bg-[#FEF2F2]/65 px-4 py-2.5 text-xs font-medium text-[#B91C1C] flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
            <span>{settings.appearance.promo_banner_text}</span>
          </div>
        )}

        {razorpayNotice && (
          <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-[#D97706]/50 bg-[#FEF2F2] px-4 py-3 text-xs text-[#252525]">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#9F7318]" />
              <span>{razorpayNotice}</span>
            </div>
            <button type="button" onClick={() => setRazorpayNotice('')} className="text-[#71717A] hover:text-[#252525]">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* SHOP TAB (Real Department Store E-Commerce Homepage) */}
        {activeTab === 'shop' && (
          <div className="space-y-12">
            {/* Editorial Asymmetric Department Store Hero (Full Daylight Photography, Zero Login Form, Zero Dark Overlay Wall) */}
            <section className="rounded-2xl overflow-hidden bg-white border border-[#E4E4E7] grid lg:grid-cols-12 items-stretch shadow-xs">
              <div className="lg:col-span-6 p-6 sm:p-10 lg:p-12 flex flex-col justify-between gap-6 bg-gradient-to-br from-[#F7F7F8] to-white">
                <div className="space-y-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#16803C]">
                    {settings?.address_line1 || 'A.Kurumbapalayam'} · {settings?.city_pincode || 'Cheyur - 641655'}
                  </p>
                  <h1 className="font-editorial text-3xl sm:text-4xl lg:text-[42px] font-semibold tracking-tight leading-[1.08] text-[#B91C1C] text-balance">
                    {settings?.appearance?.hero_headline ||
                      'Fresh Groceries, 20L Water Cans & Daily Essentials Delivered Home'}
                  </h1>
                  <p className="text-sm text-[#71717A] leading-relaxed max-w-lg">
                    {settings?.appearance?.hero_subtitle ||
                      (user
                        ? `Welcome back, ${user.full_name}. Browse daily essentials, refill 20L drinking water, or queue printouts directly from our counter.`
                        : 'Shop farm-fresh produce, pantry staples, stationery, wholesale packs, and document printing from your neighbourhood department store.')}
                  </p>
                  {user && user.pricing_tier !== 'retail' && (
                    <p className="text-xs font-semibold text-[#B91C1C]">
                      {user.pricing_tier.toUpperCase()} tier pricing active on eligible items
                    </p>
                  )}
                </div>

                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogMode('all');
                        setCategory('All');
                        scrollToCatalogue();
                      }}
                      className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-sm font-semibold transition-colors shadow-xs"
                    >
                      <span>Shop Now</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => categoriesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                      className="inline-flex items-center gap-2 h-11 px-5 rounded-xl border border-[#B91C1C]/30 bg-white hover:bg-[#F7F7F8] text-[#B91C1C] text-sm font-semibold transition-colors"
                    >
                      Explore Categories
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-3 border-t border-[#E4E4E7] text-xs text-[#71717A]">
                    <span>
                      {settings && settings.free_delivery_threshold > 0
                        ? `Free local delivery above ${formatINR(settings.free_delivery_threshold)}`
                        : 'Cheyur local home delivery'}
                    </span>
                    <span className="text-[#D4D4D8]">·</span>
                    <span>Paytm QR, UPI &amp; Cash on Delivery</span>
                    {featuredOffer && (
                      <>
                        <span className="text-[#D4D4D8]">·</span>
                        <button
                          type="button"
                          onClick={() => {
                            setCategory('All');
                            setCatalogMode('offers');
                            scrollToCatalogue();
                          }}
                          className="font-semibold text-[#B91C1C] hover:underline"
                        >
                          {featuredOffer.title}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 relative min-h-[260px] sm:min-h-[340px] lg:min-h-[420px] bg-[#F4F4F5]">
                <img
                  src={resolveApiUrl(settings?.appearance?.store_banner_url) || STORE_ASSETS.heroDepartmentStore}
                  alt="Dhanam Stores fresh vegetables, fruits, and supermarket aisles"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                {featuredOffer && (
                  <div className="absolute bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-xs bg-white/95 backdrop-blur-sm border border-[#E4E4E7] rounded-xl px-4 py-3 shadow-md">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#16803C]">
                      {featuredOffer.festival_name || "Today's Store Feature"}
                    </p>
                    <p className="font-display text-sm font-bold text-[#252525] mt-0.5">{featuredOffer.title}</p>
                    {(featuredOffer.banner_text || featuredOffer.description) && (
                      <p className="text-xs text-[#71717A] mt-0.5 line-clamp-2">
                        {featuredOffer.banner_text || featuredOffer.description}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Horizontal Editorial Department Visual Strip (No Heavy Box Wall) */}
            <section ref={categoriesSectionRef} className="space-y-4">
              <div className="flex items-end justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-[#252525] tracking-tight">
                    Shop by Department
                  </h2>
                  <p className="text-xs text-[#71717A] mt-0.5">
                    Fresh produce, daily pantry essentials, 20L water cans, stationery &amp; printing
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => selectDepartment('all')}
                  className="text-xs font-semibold text-[#B91C1C] hover:underline inline-flex items-center gap-1"
                >
                  Browse All <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex gap-3.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2">
                {[
                  {
                    title: 'Milk, Curd & Dairy',
                    sub: 'Fresh milk, curd, ghee & paneer',
                    img: STORE_ASSETS.prodMilkDairy,
                    action: () => selectDepartment('dairy'),
                  },
                  {
                    title: 'Masalas & Spices',
                    sub: 'Aachi, Sakthi, whole spices & podis',
                    img: STORE_ASSETS.prodMasalaPowders,
                    action: () => selectDepartment('masalas'),
                  },
                  {
                    title: 'Groceries & Staples',
                    sub: 'Rice, dal, oils & atta',
                    img: STORE_ASSETS.prodRiceGrains,
                    action: () => selectDepartment('grocery'),
                  },
                  {
                    title: 'Snacks & Savouries',
                    sub: '₹5, ₹10, ₹20, ₹50 chips & mixture',
                    img: STORE_ASSETS.prodChipsCrisps,
                    action: () => selectDepartment('snacks'),
                  },
                  {
                    title: 'Chapati & Batter',
                    sub: 'Fresh idli, dosa & soft chapati',
                    img: STORE_ASSETS.categoryChapatiBatter,
                    action: () => selectDepartment('batter'),
                  },
                  {
                    title: 'Fresh Vegetables',
                    sub: 'Daily harvest greens',
                    img: STORE_ASSETS.categoryFreshVegetables,
                    action: () => selectDepartment('vegetables'),
                  },
                  {
                    title: 'Fresh Bananas',
                    sub: 'Poovan, Robusta & Nendran',
                    img: STORE_ASSETS.categoryFreshBananas,
                    action: () => selectDepartment('fruits'),
                  },
                  {
                    title: '20L Drinking Water',
                    sub: 'Purified RO can refill',
                    img: STORE_ASSETS.waterCan,
                    action: () => selectDepartment('water'),
                  },
                  {
                    title: 'Stationery & Books',
                    sub: 'School & office supplies',
                    img: STORE_ASSETS.prodNotebooksPens,
                    action: () => selectDepartment('stationery'),
                  },
                  {
                    title: 'Xerox & Printing',
                    sub: 'A4 / A3 / PDF scanning',
                    img: STORE_ASSETS.printStation,
                    action: () => selectDepartment('printing'),
                  },
                  {
                    title: 'Wholesale & Bulk',
                    sub: 'Volume slab pricing',
                    img: STORE_ASSETS.categoryWholesaleDelivery,
                    action: () => selectDepartment('wholesale'),
                  },
                ].map((dept) => (
                  <button
                    key={dept.title}
                    type="button"
                    onClick={dept.action}
                    className="group w-[176px] sm:w-[196px] shrink-0 snap-start text-left focus:outline-none"
                  >
                    <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[#F4F4F5] border border-[#E4E4E7] group-hover:border-[#B91C1C] transition-colors">
                      <img
                        src={dept.img}
                        alt={dept.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <p className="font-display text-sm font-semibold text-[#252525] group-hover:text-[#B91C1C] mt-2 truncate">
                      {dept.title}
                    </p>
                    <p className="text-[11px] text-[#71717A] truncate">{dept.sub}</p>
                  </button>
                ))}
              </div>
            </section>

            {/* Today's Offers & Promo Coupons */}
            {(availableCoupons.length > 0 || discountedProducts.length > 0) && (
              <section className="pt-8 border-t border-[#E4E4E7] space-y-5">
                {availableCoupons.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FEF2F2]/55 border border-[#D97706]/45 rounded-xl px-4 py-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#252525]">
                      <Ticket className="w-4 h-4 text-[#D97706]" />
                      <span>Active Store Coupons:</span>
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
                          className="inline-flex items-center gap-2 px-3 py-1 rounded-lg border border-dashed border-[#B91C1C]/50 bg-white hover:bg-[#F7F7F8] text-xs transition-colors"
                        >
                          <span className="font-mono font-bold text-[#B91C1C]">{cpn.code}</span>
                          <span className="text-[#71717A]">{cpn.title}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {discountedProducts.length > 0 && (
                  <HorizontalShelf
                    title="Today's Offers"
                    subtitle="Live markdowns and store promotion savings"
                    actionLabel="View all offers"
                    onAction={() => {
                      setCategory('All');
                      setCatalogMode('offers');
                      scrollToCatalogue();
                    }}
                  >
                    {discountedProducts.map((p) => renderProductCard(p, true))}
                  </HorizontalShelf>
                )}
              </section>
            )}

            {/* Quick Reorder (Signed-in Repeat Shoppers) */}
            {showMultipleCarousels && quickReorderProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Quick Reorder"
                  subtitle="Frequently bought from your past orders"
                >
                  {quickReorderProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Best Sellers & Popular Products */}
            {showMultipleCarousels && bestSellerProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Best Sellers"
                  subtitle="Top daily picks across Cheyur households"
                >
                  {bestSellerProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Fresh Milk, Curd & Dairy */}
            {showMultipleCarousels && dairyProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Fresh Milk, Curd & Dairy"
                  subtitle="Aavin, Hatsun, Arokya, Amul milk, curd, butter, ghee & paneer"
                  actionLabel="View all dairy"
                  onAction={() => selectDepartment('dairy')}
                >
                  {dairyProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Masalas & Spices */}
            {showMultipleCarousels && masalaSpiceProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Masalas & Spices"
                  subtitle="Turmeric, chilli, sambar, biryani, chicken & whole spices"
                  actionLabel="View all masalas"
                  onAction={() => selectDepartment('masalas')}
                >
                  {masalaSpiceProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Readymade Chappati & Fresh Idli/Dosa Batter */}
            {showMultipleCarousels && chapatiBatterProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Readymade Chapati & Fresh Batter"
                  subtitle="Soft chapati, parotta, idli & dosa batter stocked daily"
                  actionLabel="View all batter"
                  onAction={() => selectDepartment('batter')}
                >
                  {chapatiBatterProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Snacks Counter (₹5, ₹10, ₹20, ₹50) */}
            {showMultipleCarousels && snackProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Snacks & Savouries (₹5 · ₹10 · ₹20 · ₹50)"
                  subtitle="Lay's, Kurkure, mixture, thattu vadai, murukku & biscuits"
                  actionLabel="Shop all snacks"
                  onAction={() => selectDepartment('snacks')}
                >
                  {snackProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Fresh Vegetables (NO fruits) */}
            {showMultipleCarousels && vegetableOnlyProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Fresh Vegetables"
                  subtitle="Daily hand-sorted farm vegetables"
                  actionLabel="See all vegetables"
                  onAction={() => selectDepartment('vegetables')}
                >
                  {vegetableOnlyProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Fruits — Only Bananas */}
            {showMultipleCarousels && bananaFruitProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Fresh Bananas"
                  subtitle="Poovan, Robusta, Nendran & Yelakki bananas"
                  actionLabel="View bananas"
                  onAction={() => selectDepartment('fruits')}
                >
                  {bananaFruitProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Daily Grocery Essentials */}
            {showMultipleCarousels && groceryEssentialProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="Daily Grocery Essentials"
                  subtitle="Rice, dal, cooking oils & household staples"
                  actionLabel="Shop groceries"
                  onAction={() => selectDepartment('grocery')}
                >
                  {groceryEssentialProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* New Arrivals */}
            {showMultipleCarousels && freshArrivalsProducts.length > 0 && (
              <div className="pt-8 border-t border-[#E4E4E7]">
                <HorizontalShelf
                  title="New Arrivals"
                  subtitle="Latest additions stocked on our shelves"
                >
                  {freshArrivalsProducts.map((p) => renderProductCard(p, true))}
                </HorizontalShelf>
              </div>
            )}

            {/* Special Value Combo Packs */}
            {combos.length > 0 && category === 'All' && !search.trim() && catalogMode !== 'wishlist' && (
              <section className="pt-8 border-t border-[#E4E4E7] space-y-4">
                <div className="flex items-baseline justify-between">
                  <div>
                    <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-[#252525]">
                      Value Combo Packs
                    </h2>
                    <p className="text-xs text-[#71717A] mt-0.5">Curated multi-item bundles at extra savings</p>
                  </div>
                  <span className="text-xs text-[#71717A] font-mono">{combos.length} bundles</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {combos.map((combo) => {
                    const savings = Math.max(0, combo.regular_total - combo.selling_price);
                    return (
                      <div key={combo.id} className="bg-white border border-[#E4E4E7] rounded-xl p-5 flex flex-col hover:border-[#B91C1C]/45 transition-colors">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-bold text-[#252525]">{combo.name}</h3>
                            {combo.tamil_name && <p className="text-xs text-[#71717A] mt-0.5">{combo.tamil_name}</p>}
                          </div>
                          <StatusText status={combo.available_stock > 0 ? 'Available' : 'Out of Stock'} />
                        </div>
                        {combo.description && (
                          <p className="text-xs text-[#71717A] mt-2 leading-relaxed">{combo.description}</p>
                        )}
                        <ul className="mt-3 space-y-1 text-xs text-[#71717A] border-t border-[#E4E4E7]/70 pt-2.5">
                          {combo.items.map((it, idx) => (
                            <li key={idx} className="flex justify-between gap-2">
                              <span className="truncate text-[#252525]">{it.english_name}</span>
                              <span className="font-mono tabular-nums text-[#71717A] shrink-0">
                                {formatNumberIN(it.quantity, 2)} {it.unit}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-auto pt-4 flex items-end justify-between gap-3">
                          <div>
                            <p className="text-base font-bold font-mono tabular-nums text-[#252525]">
                              {formatINR(combo.selling_price)}
                            </p>
                            {savings > 0 && (
                              <p className="text-[11px] text-[#16803C] font-semibold">
                                <span className="line-through text-[#71717A]/70 mr-1.5 font-mono">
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
                            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] disabled:bg-[#F4F4F5] disabled:text-[#71717A] text-white text-xs font-semibold transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Combo
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Complete Store Catalogue + Filter Controls */}
            <section ref={catalogueSectionRef} className="pt-8 border-t border-[#E4E4E7] space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div>
                  <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-[#252525]">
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
                  <p className="text-xs text-[#71717A] mt-0.5">
                    Real-time shelf availability · <span className="font-mono tabular-nums">{filteredProducts.length}</span>{' '}
                    {filteredProducts.length === 1 ? 'item' : 'items'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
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
                      className={`h-8 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                        catalogMode === m.key
                          ? 'border-[#B91C1C] bg-[#B91C1C] text-white'
                          : 'border-[#E4E4E7] bg-white text-[#71717A] hover:text-[#252525]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {categories.map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`px-3.5 h-8 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                        active
                          ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                          : 'bg-white text-[#71717A] border-[#E4E4E7] hover:border-[#B91C1C]/40 hover:text-[#252525]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              {loadingCatalog ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="bg-white border border-[#E4E4E7] rounded-xl p-3 space-y-3">
                      <div className="aspect-[4/3] bg-[#F4F4F5] rounded-lg animate-pulse" />
                      <div className="h-4 bg-[#F4F4F5] rounded w-3/4 animate-pulse" />
                      <div className="h-3 bg-[#F4F4F5] rounded w-1/2 animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden grid md:grid-cols-12 items-center">
                  <div className="md:col-span-5 aspect-[16/10] md:aspect-auto md:h-full bg-[#F4F4F5]">
                    <img
                      src={getCategoryVisualAsset(category)}
                      alt={category === 'All' ? 'Fresh groceries' : category}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="md:col-span-7 p-8">
                    <h3 className="font-editorial text-lg font-semibold text-[#252525]">
                      {products.length === 0
                        ? 'Store inventory is being updated'
                        : category !== 'All'
                        ? `No active items in ${category} yet`
                        : 'No matching products found'}
                    </h3>
                    <p className="text-xs text-[#71717A] mt-1.5 leading-relaxed max-w-md">
                      Try another category, clear active filters, or request an item directly from {storeName} for quick stock arrival.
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
                          className="h-9 px-3.5 rounded-lg border border-[#D4D4D8] text-xs font-medium text-[#252525] hover:bg-[#F7F7F8]"
                        >
                          Show All Items
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigateTab('request')}
                        className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
                      >
                        Request Item
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {visibleProducts.map((p) => renderProductCard(p, false))}
                  </div>
                  {visibleCount < filteredProducts.length && (
                    <div className="flex flex-col items-center gap-2 pt-2">
                      <p className="text-xs text-[#71717A]">
                        Showing <span className="font-mono tabular-nums font-semibold text-[#252525]">{visibleProducts.length}</span> of{' '}
                        <span className="font-mono tabular-nums font-semibold text-[#252525]">{filteredProducts.length}</span> products
                      </p>
                      <button
                        type="button"
                        onClick={() => setVisibleCount((c) => c + 48)}
                        className="h-10 px-6 rounded-xl bg-white border border-[#B91C1C] text-[#B91C1C] hover:bg-[#B91C1C] hover:text-white text-xs font-semibold transition-colors"
                      >
                        Show {Math.min(48, filteredProducts.length - visibleProducts.length)} More Products ({filteredProducts.length - visibleProducts.length} remaining)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* In-Store Services & Pillars (Hairline Editorial Strip — Not a Box Wall) */}
            <section className="pt-8 border-t border-[#E4E4E7] space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-[#252525]">
                    In-Store Services &amp; Guarantee
                  </h2>
                  <p className="text-xs text-[#71717A] mt-0.5">
                    Everyday utility counters and neighbourhood trust under one roof
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E4E4E7] bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden">
                {COUNTER_SERVICES.map((svc) => {
                  const Icon = svc.icon;
                  return (
                    <button
                      key={svc.title}
                      type="button"
                      onClick={svc.onClick}
                      className="p-5 text-left hover:bg-[#F7F7F8]/70 transition-colors flex flex-col justify-between gap-4 group"
                    >
                      <div>
                        <Icon className="w-5 h-5 text-[#B91C1C] mb-3" />
                        <h3 className="font-display text-sm font-bold text-[#252525]">{svc.title}</h3>
                        <p className="text-xs text-[#71717A] mt-1 leading-relaxed">{svc.subtitle}</p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] group-hover:text-[#16803C]">
                        {svc.actionLabel} <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pt-2">
                {[
                  {
                    icon: ShoppingBasket,
                    title: 'Fresh Daily Stock',
                    desc: 'Hand-sorted vegetables, rice varieties, cold-pressed oils & clean pantry staples.',
                  },
                  {
                    icon: ShieldCheck,
                    title: 'Fair Retail & Wholesale',
                    desc: 'Transparent shelf pricing with automatic bulk slab rates and itemized GST bills.',
                  },
                  {
                    icon: Truck,
                    title: 'Doorstep Dispatch',
                    desc: 'GPS-verified Cheyur delivery with 20L water can pickup & empty-return tracking.',
                  },
                  {
                    icon: Printer,
                    title: 'Print & Utility Counter',
                    desc: 'A4 / A3 Canon printouts, Xerox, scanning, mobile recharge & money transfer.',
                  },
                ].map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <div key={pillar.title} className="space-y-1.5">
                      <div className="flex items-center gap-2 text-[#B91C1C]">
                        <Icon className="w-4 h-4 shrink-0" />
                        <h3 className="font-display text-xs sm:text-sm font-bold text-[#252525]">{pillar.title}</h3>
                      </div>
                      <p className="text-xs text-[#71717A] leading-relaxed">{pillar.desc}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Delivery Information & Store Location Footer Band */}
            <section ref={deliverySectionRef} className="pt-8 border-t border-[#E4E4E7] grid lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-5 bg-[#B91C1C] text-white rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D97706]">
                    Delivery &amp; Store Pickup
                  </p>
                  <h2 className="font-editorial text-2xl font-semibold">
                    Cheyur Home Delivery
                  </h2>
                  <p className="text-xs text-[#FEF2F2] leading-relaxed">
                    Orders packed fresh at A.Kurumbapalayam and delivered along Cheyur local routes, or ready fast for counter pickup.
                  </p>
                  <dl className="space-y-2 text-xs text-[#F7F7F8] pt-3 border-t border-white/15">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#FEF2F2]">Free Delivery Threshold</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {settings && settings.free_delivery_threshold > 0
                          ? formatINR(settings.free_delivery_threshold)
                          : 'Distance-based'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#FEF2F2]">Minimum Delivery Order</dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {settings && settings.min_order_amount > 0 ? formatINR(settings.min_order_amount) : 'No minimum'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#FEF2F2]">Store Pickup</dt>
                      <dd className="font-semibold text-[#D97706]">Free · Ready Fast</dd>
                    </div>
                  </dl>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => navigateTab('orders')}
                    className="h-9 px-4 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-[#252525] text-xs font-bold transition-colors"
                  >
                    Track My Orders
                  </button>
                  <a
                    href={`tel:${storePhone}`}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {storePhone}
                  </a>
                </div>
              </div>

              <div className="lg:col-span-7 bg-white border border-[#E4E4E7] rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#16803C]">
                      Store Location &amp; Contact
                    </p>
                    <h2 className="font-editorial text-xl font-semibold text-[#252525] mt-1">{storeName}</h2>
                    <p className="text-xs text-[#71717A] mt-1 leading-relaxed">{addressLine}</p>
                  </div>
                  {whatsappEnabled && (
                    <a
                      href={whatsappSupportUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#16803C] hover:bg-[#14532D] text-white text-xs font-semibold transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp Store
                    </a>
                  )}
                </div>

                <div className="grid sm:grid-cols-3 gap-3 text-xs border-y border-[#E4E4E7] py-3">
                  <div>
                    <p className="text-[11px] text-[#71717A]">Helpline</p>
                    <p className="font-mono font-semibold text-[#252525] mt-0.5">{storePhone}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#71717A]">Open Hours</p>
                    <p className="font-semibold text-[#252525] mt-0.5 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#D97706]" />
                      {settings?.business_hours_open || '07:00 AM'} – {settings?.business_hours_close || '09:30 PM'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#71717A]">Email</p>
                    <p className="font-medium text-[#252525] mt-0.5 truncate">
                      {settings?.email || 'kmtraders1826@gmail.com'}
                    </p>
                  </div>
                </div>

                <DeliveryPinMap
                  lat={deliveryLat}
                  lng={deliveryLng}
                  storeName={storeName}
                  pinLabel={user ? 'Your Saved Pin' : storeName}
                  heightClass="h-44"
                />
              </div>
            </section>
          </div>
        )}

        {/* MY ORDERS TAB */}
        {activeTab === 'orders' && (
          <div className="space-y-5 ds-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-editorial text-2xl font-semibold text-[#252525]">My Orders &amp; Delivery Tracking</h1>
                <p className="text-xs text-[#71717A] mt-0.5">
                  Track status steps, submit Paytm UTR references, share via WhatsApp, or print your A4 bill.
                </p>
              </div>
              {whatsappEnabled && (
                <a
                  href={whatsappSupportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#16803C] hover:bg-[#14532D] text-white text-xs font-semibold transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp Order Help
                </a>
              )}
            </div>

            {loadingOrders ? (
              <div className="bg-white border border-[#E4E4E7] rounded-2xl p-8 text-center text-xs text-[#71717A]">
                Loading orders...
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white border border-[#E4E4E7] rounded-2xl">
                <EmptyState
                  icon={<ClipboardList className="w-5 h-5" />}
                  title="No orders placed yet"
                  description="Once you place an order from the store catalogue, live tracking and printable bills appear here."
                  action={
                    <button
                      type="button"
                      onClick={() => setActiveTab('shop')}
                      className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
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
                    <div key={order.id} className="bg-white border border-[#E4E4E7] rounded-2xl p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono text-sm font-bold text-[#252525]">
                              {order.invoice_number}
                            </span>
                            <span className="text-[#E4E4E7]">·</span>
                            <StatusText status={order.order_status} />
                            <span className="text-[#E4E4E7]">·</span>
                            <StatusText status={order.payment_status} />
                          </div>
                          <p className="text-xs text-[#71717A] mt-1">
                            Placed on {formatDateTimeIST(order.created_at)} ·{' '}
                            {order.delivery_type === 'pickup' ? 'Store Pickup' : 'Home Delivery'} ·{' '}
                            {order.payment_method.replace('_', ' / ').toUpperCase()}
                            {order.coupon_code ? ` · Coupon ${order.coupon_code}` : ''}
                          </p>
                          {order.delivery_address && (
                            <p className="text-xs text-[#71717A] mt-1">
                              {order.delivery_address}
                              {order.delivery_distance_km ? ` (${order.delivery_distance_km} km from store)` : ''}
                            </p>
                          )}
                          {order.payment_reference && (
                            <p className="text-[11px] font-mono text-[#B91C1C] mt-1">
                              UPI / UTR Ref: <strong>{order.payment_reference}</strong>
                              {order.payment_status === 'Verification Required' && ' (Awaiting store verification)'}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-bold font-mono tabular-nums text-[#252525]">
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
                                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  {order.payment_reference ? 'Update UTR' : 'Pay UPI / Submit UTR'}
                                </button>
                              )}
                            <a
                              href={waShareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-[#16803C]/40 text-xs font-medium text-[#16803C] hover:bg-[#16803C]/10"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp
                            </a>
                            <button
                              type="button"
                              onClick={() => setInvoiceOrder(order)}
                              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-[#D4D4D8] text-xs font-medium text-[#252525] hover:bg-[#F7F7F8]"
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
                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-[#E4E4E7]/70">
                          {ORDER_STEPS.map((step, idx) => {
                            const reached = stepIdx >= idx;
                            return (
                              <div key={step} className="space-y-1">
                                <div className={`h-1.5 rounded-full ${reached ? 'bg-[#B91C1C]' : 'bg-[#E4E4E7]'}`} />
                                <p className={`text-[11px] leading-tight ${reached ? 'font-semibold text-[#252525]' : 'text-[#71717A]/70'}`}>
                                  {step}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="overflow-x-auto border-t border-[#E4E4E7]/70 pt-3">
                        <table className="w-full text-xs">
                          <tbody className="divide-y divide-[#E4E4E7]/50">
                            {(order.items || []).map((it) => (
                              <tr key={it.id}>
                                <td className="py-1.5 text-[#252525] font-medium">
                                  {it.name}
                                  {it.tamil_name && (
                                    <span className="text-[#71717A] font-normal ml-1.5">{it.tamil_name}</span>
                                  )}
                                </td>
                                <td className="py-1.5 text-right font-mono tabular-nums text-[#71717A] whitespace-nowrap px-3">
                                  {it.weight_label || `${formatNumberIN(it.quantity, 3)} ${it.unit}`} ×{' '}
                                  {formatINR(it.unit_price)}
                                </td>
                                <td className="py-1.5 text-right font-mono tabular-nums font-medium text-[#252525] whitespace-nowrap">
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
          <div className="grid lg:grid-cols-12 gap-6 items-start ds-fade-in">
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden">
                <div className="relative h-36 bg-[#B91C1C]">
                  <img
                    src={STORE_ASSETS.printStation}
                    alt="Dhanam Stores print service desk"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0E2F21]/92 via-[#B91C1C]/55 to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4 text-white">
                    <h1 className="font-editorial text-lg font-semibold">Upload Document for Print &amp; Xerox</h1>
                    <p className="text-[11px] text-[#FEF2F2]">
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
                        className={`p-3 rounded-xl border text-left transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                          printService === svc.id
                            ? 'border-[#B91C1C] bg-[#B91C1C]/8 text-[#B91C1C]'
                            : 'border-[#E4E4E7] hover:border-[#B91C1C]/40'
                        }`}
                      >
                        <p className="font-semibold">{svc.label}</p>
                        <p className="font-mono tabular-nums text-[#71717A] mt-0.5">
                          {svc.enabled ? `${formatINR(svc.rate)} / page` : 'Temporarily paused'}
                        </p>
                      </button>
                    ))}
                  </div>

                  {enabledPaperSizes.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-[#252525] mb-1">Paper Size</label>
                      <div className="grid grid-cols-3 gap-2">
                        {enabledPaperSizes.map((ps) => (
                          <button
                            key={ps.size}
                            type="button"
                            onClick={() => setPrintPaperSize(ps.size)}
                            className={`h-8 rounded-lg border text-xs font-semibold ${
                              printPaperSize === ps.size
                                ? 'border-[#B91C1C] bg-[#B91C1C]/8 text-[#B91C1C]'
                                : 'border-[#E4E4E7] text-[#71717A]'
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
                      <label className="block text-xs font-medium text-[#252525] mb-1">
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
                        className="w-full h-9 px-2.5 text-xs border border-[#D4D4D8] rounded-lg bg-white"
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
                      <label className="block text-xs font-medium text-[#252525] mb-1">Colour Quality</label>
                      <select
                        value={printOption}
                        onChange={(e) => setPrintOption(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs border border-[#D4D4D8] rounded-lg bg-white"
                      >
                        <option value="normal">Normal Colour ({formatINR(settings?.print_pricing?.color_normal ?? 10)}/pg)</option>
                        <option value="hq">High Quality ({formatINR(settings?.print_pricing?.color_high_quality ?? 15)}/pg)</option>
                        <option value="full">Full Page Graphic ({formatINR(settings?.print_pricing?.color_full_page ?? 20)}/pg)</option>
                      </select>
                    </div>
                  )}

                  {printService === 'scanning' && (
                    <div>
                      <label className="block text-xs font-medium text-[#252525] mb-1">Scan Format</label>
                      <select
                        value={printOption}
                        onChange={(e) => setPrintOption(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs border border-[#D4D4D8] rounded-lg bg-white"
                      >
                        <option value="standard">Standard Image Scan (JPG/PNG)</option>
                        <option value="pdf">
                          Merged PDF Document (+{formatINR(settings?.print_pricing?.scan_pdf_conversion_fee ?? 0)} PDF fee)
                        </option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#252525] mb-1">
                      Document File (PDF, JPG, PNG, WebP — max 20 MB) *
                    </label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      required
                      onChange={(e) => setPrintFile(e.target.files?.[0] || null)}
                      className="w-full text-xs text-[#71717A] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#F7F7F8] file:text-[#B91C1C] file:font-semibold hover:file:bg-[#FEF2F2] border border-[#D4D4D8] rounded-lg p-1.5"
                    />
                    {printFile && (
                      <p className="text-[11px] text-[#B91C1C] mt-1 truncate">
                        Selected: {printFile.name} ({(printFile.size / 1024).toFixed(0)} KB)
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#252525] mb-1">Pages</label>
                      <input
                        type="number"
                        min={1}
                        max={2000}
                        value={printPages}
                        onChange={(e) => setPrintPages(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full h-9 px-3 text-sm font-mono border border-[#D4D4D8] rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#252525] mb-1">Copies</label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        value={printCopies}
                        onChange={(e) => setPrintCopies(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full h-9 px-3 text-sm font-mono border border-[#D4D4D8] rounded-lg"
                      />
                    </div>
                  </div>

                  {(printService === 'bw_print' || printService === 'xerox' || printService === 'color_print') && (
                    <label className="flex items-center gap-2 text-xs text-[#252525] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={printDuplex}
                        onChange={(e) => {
                          setPrintDuplex(e.target.checked);
                          if (printService === 'bw_print' || printService === 'xerox') {
                            setPrintOption(e.target.checked ? 'double' : 'single');
                          }
                        }}
                        className="rounded border-[#D4D4D8] accent-[#B91C1C]"
                      />
                      Double-sided (front &amp; back)
                    </label>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#252525] mb-1">Instructions (optional)</label>
                    <textarea
                      rows={2}
                      value={printNotes}
                      onChange={(e) => setPrintNotes(e.target.value)}
                      placeholder="e.g., Print pages 1–4 only, spiral binding"
                      className="w-full px-3 py-2 text-xs border border-[#D4D4D8] rounded-lg resize-none"
                    />
                  </div>

                  <div className="pt-2 border-t border-[#E4E4E7] space-y-1 text-xs">
                    <div className="flex items-center justify-between text-[#71717A]">
                      <span>
                        Rate ({printPaperSize}): <span className="font-mono">{formatINR(printQuote.unitRate)}</span>/page
                        {printQuote.bulkApplied ? ' (Bulk discount)' : ''}
                        {printQuote.extraCharge > 0 ? ` + ${formatINR(printQuote.extraCharge)} fee` : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#71717A]">Estimated Total</span>
                      <span className="text-base font-bold font-mono tabular-nums text-[#252525]">
                        {formatINR(printQuote.total)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={uploadingPrint}
                    className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadingPrint ? 'Uploading document...' : 'Submit Print Request'}
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E4E4E7]">
                <h2 className="font-editorial text-base font-semibold text-[#252525]">My Print Requests</h2>
                <p className="text-xs text-[#71717A] mt-0.5">Real-time status from the print desk queue</p>
              </div>
              {printRequests.length === 0 ? (
                <EmptyState
                  icon={<Printer className="w-5 h-5" />}
                  title="No print requests yet"
                  description="Upload a PDF or photo on the left to queue a printout."
                />
              ) : (
                <div className="divide-y divide-[#E4E4E7]/60">
                  {printRequests.map((req) => (
                    <div key={req.id} className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#252525]">{req.request_code}</span>
                          <span className="text-[#E4E4E7]">·</span>
                          <StatusText status={req.status} />
                          <span className="text-[#E4E4E7]">·</span>
                          <StatusText status={req.payment_status} />
                        </div>
                        <p className="text-[#252525] font-medium mt-1 truncate">{req.file_name || 'Document'}</p>
                        <p className="text-[#71717A] mt-0.5">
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
                        {req.notes && <p className="text-[#71717A] mt-1">{req.notes}</p>}
                      </div>
                      <p className="font-mono font-bold text-sm text-[#252525] tabular-nums shrink-0">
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
          <div className="grid lg:grid-cols-12 gap-6 items-start ds-fade-in">
            <div className="lg:col-span-5 bg-white border border-[#E4E4E7] rounded-2xl p-5">
              <h1 className="font-editorial text-lg font-semibold text-[#252525]">Request an Unavailable Product</h1>
              <p className="text-xs text-[#71717A] mt-1">
                Can&apos;t find an item, brand, or pack size? Tell us and we&apos;ll notify you when it arrives.
              </p>
              <form onSubmit={handleSubmitProductRequest} className="mt-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#252525] mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={reqName}
                    onChange={(e) => setReqName(e.target.value)}
                    placeholder="e.g., Ponni Boiled Rice / Aavin Ghee"
                    className="w-full h-9 px-3 text-sm border border-[#D4D4D8] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#252525] mb-1">Brand / Pack Details</label>
                  <textarea
                    rows={2}
                    value={reqDetails}
                    onChange={(e) => setReqDetails(e.target.value)}
                    placeholder="Preferred brand, flavour, or notes"
                    className="w-full px-3 py-2 text-xs border border-[#D4D4D8] rounded-lg resize-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#252525] mb-1">Quantity Needed</label>
                  <input
                    type="text"
                    value={reqQty}
                    onChange={(e) => setReqQty(e.target.value)}
                    placeholder="e.g., 25 kg bag or 2 packs"
                    className="w-full h-9 px-3 text-sm border border-[#D4D4D8] rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submittingReq}
                  className="w-full h-10 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                >
                  {submittingReq ? 'Sending request...' : 'Submit Product Request'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-7 bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E4E4E7]">
                <h2 className="font-editorial text-base font-semibold text-[#252525]">Your Requested Items</h2>
              </div>
              {productRequests.length === 0 ? (
                <EmptyState
                  icon={<MessageSquarePlus className="w-5 h-5" />}
                  title="No requests submitted yet"
                  description="Your submitted item requests and availability updates will appear here."
                />
              ) : (
                <div className="divide-y divide-[#E4E4E7]/60">
                  {productRequests.map((r) => (
                    <div key={r.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-[#252525]">{r.product_name}</p>
                        {(r.brand_or_details || r.quantity_needed) && (
                          <p className="text-[#71717A] mt-0.5">
                            {[r.brand_or_details, r.quantity_needed ? `Qty: ${r.quantity_needed}` : ''].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        {r.admin_notes && <p className="text-[#B91C1C] mt-1">Store note: {r.admin_notes}</p>}
                        <p className="text-[11px] text-[#71717A]/75 mt-1">{formatDateTimeIST(r.created_at)}</p>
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
          <div className="space-y-6 ds-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-editorial text-2xl font-semibold text-[#252525]">Account, Addresses &amp; Credit Statement</h1>
                <p className="text-xs text-[#71717A] mt-0.5">
                  {user?.email} · {user?.mobile} · Tier: <span className="capitalize font-medium text-[#252525]">{user?.pricing_tier || 'retail'}</span>
                </p>
              </div>
              <a
                href={`tel:${storePhone}`}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#D4D4D8] bg-white text-xs font-semibold text-[#252525] hover:bg-[#F7F7F8]"
              >
                <Phone className="w-3.5 h-3.5 text-[#16803C]" />
                Call Store ({storePhone})
              </a>
            </div>

            {ledgerData && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-[#E4E4E7] rounded-2xl p-4">
                  <p className="text-xs text-[#71717A] flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-[#B91C1C]" /> Store Credit Due
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#252525] mt-1">
                    {formatINR(ledgerData.customer.outstanding_balance)}
                  </p>
                  {ledgerData.customer.credit_due_date && (
                    <p className="text-[11px] text-[#9F7318] mt-0.5">Due date: {formatDateIST(ledgerData.customer.credit_due_date)}</p>
                  )}
                </div>
                <div className="bg-white border border-[#E4E4E7] rounded-2xl p-4">
                  <p className="text-xs text-[#71717A] flex items-center gap-1.5">
                    <Droplets className="w-3.5 h-3.5 text-[#16803C]" /> Pending Empty 20L Cans
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#252525] mt-1">
                    {ledgerData.customer.water_pending_cans} cans
                  </p>
                  <p className="text-[11px] text-[#71717A] mt-0.5">
                    Deposit held: {formatINR(ledgerData.customer.water_deposit_held)}
                  </p>
                </div>
                <div className="bg-white border border-[#E4E4E7] rounded-2xl p-4">
                  <p className="text-xs text-[#71717A]">Water Supply Balance</p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#252525] mt-1">
                    {formatINR(ledgerData.customer.water_balance)}
                  </p>
                </div>
              </div>
            )}

            <div className="grid lg:grid-cols-2 gap-6 items-start">
              <div className="space-y-6">
                <form onSubmit={handleSaveProfile} className="bg-white border border-[#E4E4E7] rounded-2xl p-5 space-y-3.5">
                  <h2 className="font-editorial text-base font-semibold text-[#252525]">Profile Details</h2>
                  <div>
                    <label className="block text-xs font-medium text-[#252525] mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                      className="w-full h-9 px-3 text-sm border border-[#D4D4D8] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#252525] mb-1">Mobile Number</label>
                    <input
                      type="tel"
                      required
                      value={profMobile}
                      onChange={(e) => setProfMobile(e.target.value)}
                      className="w-full h-9 px-3 text-sm font-mono border border-[#D4D4D8] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#252525] mb-1">Default Address</label>
                    <textarea
                      rows={2}
                      value={profAddress}
                      onChange={(e) => setProfAddress(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#D4D4D8] rounded-lg resize-none"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[#252525] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={profConsent}
                      onChange={(e) => setProfConsent(e.target.checked)}
                      className="rounded border-[#D4D4D8] accent-[#B91C1C]"
                    />
                    Receive order and print status notifications
                  </label>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                  >
                    {savingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                </form>

                {/* Change Password */}
                <form onSubmit={handleChangePassword} className="bg-white border border-[#E4E4E7] rounded-2xl p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#D97706]" />
                    <h2 className="font-editorial text-base font-semibold text-[#252525]">Change Password</h2>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#252525] mb-1">Current Password</label>
                    <input
                      type="password"
                      required
                      value={currPwd}
                      onChange={(e) => setCurrPwd(e.target.value)}
                      className="w-full h-9 px-3 text-xs border border-[#D4D4D8] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#252525] mb-1">New Password (min 6 characters)</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      className="w-full h-9 px-3 text-xs border border-[#D4D4D8] rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={changingPwd}
                    className="h-9 px-4 rounded-lg bg-[#252525] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
                  >
                    {changingPwd ? 'Updating...' : 'Update Password'}
                  </button>
                </form>
              </div>

              {/* Saved Delivery Addresses */}
              <div className="bg-white border border-[#E4E4E7] rounded-2xl p-5 space-y-4">
                <h2 className="font-editorial text-base font-semibold text-[#252525]">Saved Delivery Addresses</h2>
                {addresses.length > 0 && (
                  <div className="space-y-2">
                    {addresses.map((addr) => (
                      <div key={addr.id} className="p-3 rounded-xl border border-[#E4E4E7] bg-[#F7F7F8]/50 flex items-start justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold text-[#252525]">
                            {addr.label} {addr.is_default ? <span className="text-[#B91C1C] font-normal">· Default</span> : null}
                          </p>
                          <p className="text-[#71717A] mt-0.5">{addr.address_line}</p>
                          {(addr.landmark || addr.pincode) && (
                            <p className="text-[#71717A]/80 mt-0.5">{[addr.landmark, addr.pincode].filter(Boolean).join(' · ')}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteAddress(addr.id)}
                          className="p-1.5 text-[#71717A] hover:text-red-600"
                          aria-label="Delete address"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddAddress} className="space-y-2.5 pt-2 border-t border-[#E4E4E7]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[#252525]">Add new address</p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setShowSavedAddrMap((v) => !v)}
                        className="text-[11px] font-medium text-[#71717A] hover:text-[#B91C1C]"
                      >
                        {showSavedAddrMap ? 'Hide Map' : 'Pin on Map'}
                      </button>
                      <button
                        type="button"
                        onClick={handleCaptureSavedAddressLocation}
                        disabled={locatingAddr}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B91C1C] hover:underline"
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
                    <div className="p-2.5 rounded-lg bg-[#F7F7F8] border border-[#E4E4E7] text-[11px] space-y-1.5">
                      <p className="text-[#B91C1C] leading-snug">
                        <strong>Detected location:</strong> {addrDetectedPreview}
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNewAddrLine(addrDetectedPreview);
                            setAddrDetectedPreview('');
                          }}
                          className="h-6 px-2 rounded bg-[#B91C1C] text-white font-medium"
                        >
                          Use Detected Address
                        </button>
                        <button type="button" onClick={() => setAddrDetectedPreview('')} className="text-[#71717A] hover:underline">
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
                      className="h-9 px-3 text-xs border border-[#D4D4D8] rounded-lg"
                    />
                    <input
                      type="text"
                      value={newAddrPin}
                      onChange={(e) => setNewAddrPin(e.target.value)}
                      placeholder="Pincode"
                      className="h-9 px-3 text-xs font-mono border border-[#D4D4D8] rounded-lg"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    value={newAddrLine}
                    onChange={(e) => setNewAddrLine(e.target.value)}
                    placeholder="Door no., street, area"
                    className="w-full h-9 px-3 text-xs border border-[#D4D4D8] rounded-lg"
                  />
                  <input
                    type="text"
                    value={newAddrLandmark}
                    onChange={(e) => setNewAddrLandmark(e.target.value)}
                    placeholder="Landmark (optional)"
                    className="w-full h-9 px-3 text-xs border border-[#D4D4D8] rounded-lg"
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
                    className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors"
                  >
                    {addingAddr ? 'Adding...' : 'Save Address'}
                  </button>
                </form>
              </div>
            </div>

            {wishlistProducts.length > 0 && (
              <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E4E4E7]">
                  <h2 className="font-editorial text-base font-semibold text-[#252525]">
                    Saved Wishlist ({wishlistProducts.length})
                  </h2>
                </div>
                <div className="divide-y divide-[#E4E4E7]/60">
                  {wishlistProducts.map((p) => (
                    <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-[#252525] truncate">{p.english_name}</p>
                        <p className="text-[#71717A] font-mono tabular-nums">
                          {formatINR(p.selling_price)} / {p.unit}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={p.stock_quantity <= 0}
                          onClick={() => addProductToCart(p, 1)}
                          className="h-8 px-3 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] disabled:bg-[#F4F4F5] text-white font-semibold"
                        >
                          Add to Cart
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleWishlist(p.id)}
                          className="p-1.5 text-[#71717A] hover:text-red-600"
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
            <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between">
                <h2 className="font-editorial text-base font-semibold text-[#252525]">Credit &amp; Payment Ledger</h2>
                {ledgerData && ledgerData.entries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] hover:underline no-print"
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
                      <tr className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A]">
                        <th className="py-2.5 px-4 text-left font-medium">Date &amp; Time (IST)</th>
                        <th className="py-2.5 px-4 text-left font-medium">Type</th>
                        <th className="py-2.5 px-4 text-left font-medium">Method / Ref</th>
                        <th className="py-2.5 px-4 text-right font-medium">Amount</th>
                        <th className="py-2.5 px-4 text-right font-medium">Balance After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]/60">
                      {ledgerData.entries.map((entry) => {
                        const isPayment = entry.entry_type.includes('payment');
                        return (
                          <tr key={entry.id}>
                            <td className="py-2.5 px-4 text-[#71717A] whitespace-nowrap">{formatDateTimeIST(entry.created_at)}</td>
                            <td className="py-2.5 px-4 font-medium text-[#252525] capitalize">
                              {entry.entry_type.replace('_', ' ')}
                              {entry.notes && <span className="block text-[11px] font-normal text-[#71717A]">{entry.notes}</span>}
                            </td>
                            <td className="py-2.5 px-4 text-[#71717A] font-mono">
                              {entry.payment_method} {entry.reference_no ? `· ${entry.reference_no}` : ''}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                isPayment ? 'text-[#16803C]' : 'text-[#9F7318]'
                              }`}
                            >
                              {isPayment ? '-' : '+'}
                              {formatINR(entry.amount)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#252525] whitespace-nowrap">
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
        className="md:hidden fixed bottom-0 inset-x-0 h-[56px] bg-white border-t border-[#E4E4E7] grid grid-cols-5 z-30 no-print"
        aria-label="Mobile storefront navigation"
      >
        <button
          type="button"
          onClick={() => setActiveTab('shop')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            activeTab === 'shop' ? 'text-[#B91C1C]' : 'text-[#71717A]'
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
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[#71717A]"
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
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[#71717A]"
        >
          <Search className="w-4 h-4" />
          <span>Search</span>
        </button>
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[#B91C1C]"
        >
          <ShoppingBag className="w-4 h-4 text-[#D97706]" />
          <span>Cart{cart.length > 0 ? ` (${cart.length})` : ''}</span>
        </button>
        <button
          type="button"
          onClick={() => navigateTab('account')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
            activeTab === 'account' ? 'text-[#B91C1C]' : 'text-[#71717A]'
          }`}
        >
          <User className="w-4 h-4" />
          <span>{user ? 'Account' : 'Sign In'}</span>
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
                  className="p-3 rounded-xl border border-[#E4E4E7] hover:border-[#B91C1C] hover:bg-[#F7F7F8] disabled:opacity-40 text-center transition-colors"
                >
                  <p className="text-sm font-semibold text-[#252525]">{preset.label}</p>
                  <p className="text-xs font-mono tabular-nums text-[#B91C1C] mt-0.5">
                    {formatINR(weightProduct.selling_price * preset.qty)}
                  </p>
                </button>
              ))}
            </div>
            <div className="pt-3 border-t border-[#E4E4E7] space-y-2">
              <label className="block text-xs font-medium text-[#252525]">Custom weight (grams)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={50}
                  step={50}
                  value={customGrams}
                  onChange={(e) => setCustomGrams(e.target.value)}
                  className="flex-1 h-9 px-3 text-sm font-mono border border-[#D4D4D8] rounded-lg"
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
                  className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold"
                >
                  Add {customGrams}g
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Slide-Over Cart & Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end no-print" role="dialog" aria-modal="true" aria-label="Shopping cart">
          <div
            className="ds-fade-in fixed inset-0 bg-[#252525]/50"
            onClick={() => setCartOpen(false)}
          />
          <div className="ds-drawer-slide relative z-10 w-full max-w-md bg-white h-full shadow-2xl border-l border-[#E4E4E7] flex flex-col">
            <div className="h-14 px-5 border-b border-[#991B1B] flex items-center justify-between shrink-0 bg-[#B91C1C] text-white">
              <h2 className="font-editorial text-base font-semibold">
                Your Cart ({cart.length} {cart.length === 1 ? 'item' : 'items'})
              </h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="p-1.5 rounded-lg text-[#FEF2F2] hover:text-white hover:bg-white/10"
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
                    <p className="text-xs text-[#B91C1C] bg-[#FEF2F2]/70 border border-[#D97706]/45 rounded-lg px-3 py-2">
                      Add <span className="font-mono font-semibold">{formatINR(activeTotals.freeRemaining)}</span> more for free home delivery.
                    </p>
                  )}

                  {/* Line Items */}
                  <div className="divide-y divide-[#E4E4E7]/60">
                    {cart.map((item) => {
                      const unitPrice = item.item_type === 'combo' ? item.retail_price : computeUnitPrice(item, item.quantity, user);
                      return (
                        <div key={item.key} className="py-3 flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-[#252525] truncate">{item.name}</p>
                            <p className="text-[#71717A] font-mono tabular-nums mt-0.5">
                              {formatINR(unitPrice)} / {item.unit}
                              {item.weight_label ? ` · ${item.weight_label}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center border border-[#D4D4D8] rounded-lg h-7">
                              <button
                                type="button"
                                onClick={() => updateCartQty(item.key, -1)}
                                className="px-1.5 text-[#71717A] hover:text-[#252525]"
                                aria-label="Decrease"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="px-1.5 font-mono tabular-nums text-[11px]">{formatNumberIN(item.quantity, 2)}</span>
                              <button
                                type="button"
                                onClick={() => updateCartQty(item.key, 1)}
                                className="px-1.5 text-[#71717A] hover:text-[#252525]"
                                aria-label="Increase"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <span className="w-16 text-right font-mono font-semibold tabular-nums text-[#252525]">
                              {formatINR(unitPrice * item.quantity)}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeCartItem(item.key)}
                              className="text-[#71717A] hover:text-red-600"
                              aria-label="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Promo Coupon Box & Authenticated Checkout Sections */}
                  {user && (
                    <>
                  <div className="pt-3 border-t border-[#E4E4E7] space-y-2">
                    <label className="block text-xs font-semibold text-[#252525]">Coupon / Promo Code</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                        placeholder="Enter code (e.g. DHANAM10)"
                        className="flex-1 h-9 px-3 text-xs font-mono uppercase border border-[#D4D4D8] rounded-lg"
                      />
                      {appliedCouponCode ? (
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedCouponCode('');
                            setCouponInput('');
                            setPricingError('');
                          }}
                          className="h-9 px-3 rounded-lg border border-[#D4D4D8] text-xs font-medium text-[#252525] hover:bg-[#F7F7F8]"
                        >
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleApplyCoupon()}
                          className="h-9 px-3.5 rounded-lg bg-[#16803C] hover:bg-[#14532D] text-white text-xs font-semibold"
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
                      <p className="text-[11px] text-[#B91C1C] font-medium">
                        Applied <strong>{activeTotals.couponApplied.code}</strong>: {activeTotals.couponApplied.title}
                      </p>
                    )}
                  </div>

                  {/* Fulfilment & Address */}
                  <div className="space-y-2.5 pt-3 border-t border-[#E4E4E7]">
                    <p className="text-xs font-semibold text-[#252525]">Fulfilment</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={settings?.delivery_enabled === false}
                        onClick={() => setDeliveryType('delivery')}
                        className={`flex items-center justify-center gap-1.5 h-9 rounded-lg border text-xs font-medium disabled:opacity-40 ${
                          deliveryType === 'delivery'
                            ? 'border-[#B91C1C] bg-[#B91C1C]/8 text-[#B91C1C]'
                            : 'border-[#E4E4E7] text-[#71717A]'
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
                            ? 'border-[#B91C1C] bg-[#B91C1C]/8 text-[#B91C1C]'
                            : 'border-[#E4E4E7] text-[#71717A]'
                        }`}
                      >
                        <Package className="w-3.5 h-3.5" />
                        Store Pickup
                      </button>
                    </div>

                    {activeTotals.minOrderGap > 0 && deliveryType === 'delivery' && (
                      <p className="text-[11px] text-[#7A5915] bg-[#FEF2F2] border border-[#D97706]/45 rounded-lg px-3 py-2">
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
                            className="w-full h-9 px-2.5 text-xs border border-[#D4D4D8] rounded-lg bg-white"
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
                            className="w-full h-9 px-2.5 text-xs border border-[#D4D4D8] rounded-lg bg-white"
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
                          <label className="text-xs font-medium text-[#252525]">Delivery Address *</label>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setShowCheckoutMap((v) => !v)}
                              className="text-[11px] font-medium text-[#71717A] hover:text-[#B91C1C]"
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
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B91C1C] hover:underline"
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
                          <div className="p-2.5 rounded-lg bg-[#F7F7F8] border border-[#E4E4E7] text-[11px] space-y-1.5">
                            <p className="text-[#B91C1C] leading-snug">
                              <strong>Detected Address:</strong> {detectedAddressPreview.address}
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedAddress(detectedAddressPreview.address);
                                  setDetectedAddressPreview(null);
                                }}
                                className="h-6 px-2.5 rounded bg-[#B91C1C] text-white font-medium"
                              >
                                Use Detected Address
                              </button>
                              <button
                                type="button"
                                onClick={() => setDetectedAddressPreview(null)}
                                className="text-[#71717A] hover:underline"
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
                            className="col-span-2 px-3 py-2 text-xs border border-[#D4D4D8] rounded-lg resize-none"
                          />
                          <input
                            type="text"
                            value={deliveryPincode}
                            onChange={(e) => setDeliveryPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="Pincode"
                            className="h-full px-3 text-xs font-mono border border-[#D4D4D8] rounded-lg"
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
                  <div className="space-y-2.5 pt-3 border-t border-[#E4E4E7]">
                    <p className="text-xs font-semibold text-[#252525]">Payment Method</p>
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
                                ? 'border-[#B91C1C] bg-[#B91C1C]/8 text-[#B91C1C]'
                                : 'border-[#E4E4E7] text-[#71717A]'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                    </div>

                    {paymentMethod === 'paytm_upi' && (
                      <div className="rounded-xl border border-[#E4E4E7] bg-[#F7F7F8] p-3 space-y-3 text-center">
                        <div className="flex items-center justify-between gap-2 text-left bg-white border border-[#E4E4E7] rounded-lg px-2.5 py-2">
                          <div>
                            <p className="text-[11px] font-bold text-[#252525]">
                              {settings?.paytm_merchant_name || 'KAMALESH P'}
                            </p>
                            <p className="text-[11px] font-mono text-[#71717A]">
                              {settings?.paytm_upi_id || 'paytm.s38mno4@pty'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(settings?.paytm_upi_id || 'paytm.s38mno4@pty').catch(() => {});
                              notify('UPI ID copied.', 'success');
                            }}
                            className="inline-flex items-center gap-1 h-7 px-2 rounded border border-[#E4E4E7] text-[11px] text-[#252525] hover:bg-[#F7F7F8]"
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
                            <summary className="text-[11px] font-medium text-[#B91C1C] cursor-pointer">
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
                          className="w-full h-9 px-3 text-xs font-mono border border-[#D4D4D8] rounded-lg bg-white"
                        />
                      </div>
                    )}

                    <input
                      type="text"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Delivery or packing notes (optional)"
                      className="w-full h-9 px-3 text-xs border border-[#D4D4D8] rounded-lg"
                    />
                  </div>
                    </>
                  )}
                </div>

                {/* Sticky Totals & Place Order CTA */}
                <div className="p-5 border-t border-[#E4E4E7] bg-[#F7F7F8] space-y-3 shrink-0">
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between text-[#71717A]">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">{formatINR(activeTotals.subtotal)}</span>
                    </div>
                    {activeTotals.itemDiscount > 0 && (
                      <div className="flex justify-between text-[#16803C] font-medium">
                        <span>Product &amp; Offer Savings</span>
                        <span className="font-mono tabular-nums">-{formatINR(activeTotals.itemDiscount)}</span>
                      </div>
                    )}
                    {activeTotals.billDiscount > 0 && (
                      <div className="flex justify-between text-[#B91C1C] font-medium">
                        <span>Store Campaign Discount</span>
                        <span className="font-mono tabular-nums">-{formatINR(activeTotals.billDiscount)}</span>
                      </div>
                    )}
                    {activeTotals.couponDiscount > 0 && (
                      <div className="flex justify-between text-[#B91C1C] font-semibold">
                        <span>Coupon ({activeTotals.couponApplied?.code || appliedCouponCode})</span>
                        <span className="font-mono tabular-nums">-{formatINR(activeTotals.couponDiscount)}</span>
                      </div>
                    )}
                    {activeTotals.taxAmount > 0 && (
                      <div className="flex justify-between text-[#71717A]">
                        <span>Tax</span>
                        <span className="font-mono tabular-nums">{formatINR(activeTotals.taxAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-[#71717A]">
                      <span>
                        Delivery
                        {activeTotals.distanceKm !== null ? ` (${activeTotals.distanceKm} km)` : ''}
                      </span>
                      <span className="font-mono tabular-nums">
                        {activeTotals.deliveryCharge > 0 ? formatINR(activeTotals.deliveryCharge) : 'Free'}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm font-bold text-[#252525] pt-1.5 border-t border-[#E4E4E7]">
                      <span>Total Payable {calculatingPrice ? '...' : ''}</span>
                      <span className="font-mono tabular-nums">{formatINR(activeTotals.total)}</span>
                    </div>
                  </div>

                  {user ? (
                    <button
                      type="submit"
                      disabled={
                        placingOrder ||
                        Boolean(settings?.is_holiday) ||
                        Boolean(pricingError) ||
                        (deliveryType === 'delivery' && activeTotals.minOrderGap > 0)
                      }
                      className="w-full h-10 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {settings?.is_holiday
                        ? 'Store Closed Today'
                        : placingOrder
                        ? 'Placing order...'
                        : `Place Order · ${formatINR(activeTotals.total)}`}
                    </button>
                  ) : (
                    <div className="space-y-2.5">
                      <p className="text-[11px] text-[#71717A] text-center">
                        Your cart items are saved. Sign in or register to enter your delivery pin &amp; pay.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setCartOpen(false);
                          onRequestLogin?.();
                        }}
                        className="w-full h-10 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                      >
                        <User className="w-4 h-4" />
                        Sign In / Register to Checkout
                      </button>
                    </div>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Utility Counter Info Modal (Money Transfer / Mobile Recharge) */}
      <Modal
        open={Boolean(utilityModalKind)}
        onClose={() => setUtilityModalKind(null)}
        title={utilityModalKind === 'money_transfer' ? 'Money Transfer Desk' : 'Mobile & DTH Recharge Desk'}
        size="sm"
      >
        <div className="space-y-3 text-xs text-[#71717A] leading-relaxed">
          <p>
            {utilityModalKind === 'money_transfer'
              ? `Instant domestic money transfer services are available at ${storeName} (${settings?.address_line1 || 'A.Kurumbapalayam Bus Stop, Cheyur - 641655'}).`
              : `Prepaid mobile, Jio/Airtel/VI packs, and DTH recharges are processed instantly at our counter or via WhatsApp request.`}
          </p>
          <div className="rounded-lg bg-[#F7F7F8] border border-[#E4E4E7] p-3 font-mono text-[11px] text-[#252525]">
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
            className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#16803C] hover:bg-[#14532D] text-white font-semibold transition-colors"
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
            <div className="flex items-center justify-between rounded-xl bg-[#F7F7F8] border border-[#E4E4E7] px-3.5 py-2.5">
              <div>
                <p className="text-[11px] text-[#71717A]">Order Payable Amount</p>
                <p className="text-xl font-bold font-mono tabular-nums text-[#B91C1C]">
                  {formatINR(utrModalOrder.total_amount)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-bold text-[#252525]">{settings?.paytm_merchant_name || 'KAMALESH P'}</p>
                <div className="flex items-center justify-end gap-1 mt-0.5">
                  <code className="font-mono text-[11px] text-[#71717A]">
                    {settings?.paytm_upi_id || 'paytm.s38mno4@pty'}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(settings?.paytm_upi_id || 'paytm.s38mno4@pty').catch(() => {});
                      notify('UPI ID copied.', 'success');
                    }}
                    className="p-1 text-[#71717A] hover:text-[#B91C1C]"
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
              <label className="block font-medium text-[#252525] mb-1">
                UPI Transaction Reference / UTR Number *
              </label>
              <input
                required
                minLength={6}
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                placeholder="e.g., 432198765432"
                className="w-full h-9 px-3 font-mono border border-[#D4D4D8] rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E4E4E7]">
              <button
                type="button"
                onClick={() => setUtrModalOrder(null)}
                className="h-9 px-3.5 rounded-lg border border-[#E4E4E7] font-medium"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={submittingUtr}
                className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white font-semibold"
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
