import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Tag,
  Ticket,
  Plus,
  Pencil,
  Trash2,
  Sparkles,
  Calendar,
  Search,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import type { Coupon, Product, StoreOffer, StoreOfferKind, StoreSettings } from '../types';
import { apiFetch, formatDateTimeIST, formatINR } from '../lib/api';
import { ConfirmModal, EmptyState, Modal, StatusText, TableSkeleton, useToast } from '../components/UiPrimitives';

interface OffersPageProps {
  settings: StoreSettings | null;
  canEditOffers: boolean;
}

const OFFER_KIND_LABELS: Record<StoreOfferKind, string> = {
  festival: 'Festival Campaign',
  category: 'Category Offer',
  bogo: 'Buy X Get Y (BOGO)',
  min_cart: 'Minimum Cart Discount',
  first_order: 'First Order Welcome',
  free_delivery: 'Free Delivery Promo',
  flash_deal: 'Flash Deal',
};

const EMPTY_OFFER_FORM = {
  title: '',
  offer_kind: 'festival' as StoreOfferKind,
  festival_name: '',
  description: '',
  banner_text: '',
  discount_type: 'percentage' as 'percentage' | 'flat' | 'free_delivery' | 'bogo',
  discount_value: 10,
  buy_qty: 2,
  get_qty: 1,
  min_cart_amount: 0,
  max_discount_amount: 0,
  target_category: '',
  start_at: '',
  end_at: '',
  is_active: true,
  is_featured: true,
  stackable: false,
};

const EMPTY_COUPON_FORM = {
  code: '',
  title: '',
  description: '',
  discount_type: 'percentage' as 'percentage' | 'flat' | 'free_delivery',
  discount_value: 10,
  min_cart_amount: 250,
  max_discount_amount: 100,
  max_uses_total: 0,
  max_uses_per_customer: 1,
  valid_from: '',
  valid_until: '',
  is_active: true,
  stackable: false,
  applicable_categories: [] as string[],
};

export function OffersPage({ settings, canEditOffers }: OffersPageProps) {
  const { notify } = useToast();
  const [tab, setTab] = useState<'offers' | 'coupons'>('offers');
  const [offers, setOffers] = useState<StoreOffer[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Offer Modal
  const [offerModalOpen, setOfferModalOpen] = useState(false);
  const [editingOffer, setEditingOffer] = useState<StoreOffer | null>(null);
  const [offerForm, setOfferForm] = useState(EMPTY_OFFER_FORM);
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [savingOffer, setSavingOffer] = useState(false);

  // Coupon Modal
  const [couponModalOpen, setCouponModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [couponForm, setCouponForm] = useState(EMPTY_COUPON_FORM);
  const [savingCoupon, setSavingCoupon] = useState(false);

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'offer' | 'coupon'; id: number; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [offRes, cpnRes, prodRes] = await Promise.all([
        apiFetch<{ offers: StoreOffer[] }>('/api/offers'),
        apiFetch<{ coupons: Coupon[] }>('/api/coupons'),
        apiFetch<{ products: Product[] }>('/api/products?active=true'),
      ]);
      setOffers(offRes.offers || []);
      setCoupons(cpnRes.coupons || []);
      setProducts(prodRes.products || []);
    } catch (err: any) {
      notify(err.message || 'Unable to load offers and coupons.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const categories = useMemo(() => {
    const base = settings?.categories?.length
      ? settings.categories
      : ['Grocery', 'Vegetables', 'Stationery', 'Water Supply', 'Household', 'Personal Care', 'Other Products'];
    return Array.from(new Set(base));
  }, [settings]);

  const filteredOffers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return offers;
    return offers.filter(
      (o) =>
        o.title.toLowerCase().includes(q) ||
        o.festival_name.toLowerCase().includes(q) ||
        o.target_category.toLowerCase().includes(q) ||
        o.offer_kind.toLowerCase().includes(q)
    );
  }, [offers, search]);

  const filteredCoupons = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return coupons;
    return coupons.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
    );
  }, [coupons, search]);

  const openCreateOffer = () => {
    setEditingOffer(null);
    setOfferForm(EMPTY_OFFER_FORM);
    setSelectedProductIds([]);
    setOfferModalOpen(true);
  };

  const openEditOffer = (o: StoreOffer) => {
    setEditingOffer(o);
    setOfferForm({
      title: o.title,
      offer_kind: o.offer_kind,
      festival_name: o.festival_name || '',
      description: o.description || '',
      banner_text: o.banner_text || '',
      discount_type: o.discount_type,
      discount_value: Number(o.discount_value || 0),
      buy_qty: Number(o.buy_qty || 1),
      get_qty: Number(o.get_qty || 0),
      min_cart_amount: Number(o.min_cart_amount || 0),
      max_discount_amount: Number(o.max_discount_amount || 0),
      target_category: o.target_category || '',
      start_at: o.start_at ? o.start_at.slice(0, 16) : '',
      end_at: o.end_at ? o.end_at.slice(0, 16) : '',
      is_active: Boolean(o.is_active),
      is_featured: Boolean(o.is_featured),
      stackable: Boolean(o.stackable),
    });
    setSelectedProductIds(Array.isArray(o.target_product_ids) ? o.target_product_ids : []);
    setOfferModalOpen(true);
  };

  const handleSaveOffer = async (e: FormEvent) => {
    e.preventDefault();
    setSavingOffer(true);
    try {
      const payload = {
        ...offerForm,
        discount_value: Number(offerForm.discount_value || 0),
        buy_qty: Number(offerForm.buy_qty || 1),
        get_qty: Number(offerForm.get_qty || 0),
        min_cart_amount: Number(offerForm.min_cart_amount || 0),
        max_discount_amount: Number(offerForm.max_discount_amount || 0),
        target_product_ids: selectedProductIds,
        start_at: offerForm.start_at ? new Date(offerForm.start_at).toISOString() : null,
        end_at: offerForm.end_at ? new Date(offerForm.end_at).toISOString() : null,
      };
      if (editingOffer) {
        await apiFetch(`/api/offers/${editingOffer.id}`, { method: 'PUT', json: payload });
        notify('Offer campaign updated.', 'success');
      } else {
        await apiFetch('/api/offers', { method: 'POST', json: payload });
        notify('New offer campaign published.', 'success');
      }
      setOfferModalOpen(false);
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not save offer.', 'error');
    } finally {
      setSavingOffer(false);
    }
  };

  const handleToggleOffer = async (o: StoreOffer) => {
    try {
      await apiFetch(`/api/offers/${o.id}`, {
        method: 'PUT',
        json: { is_active: !o.is_active },
      });
      setOffers((prev) => prev.map((x) => (x.id === o.id ? { ...x, is_active: !o.is_active } : x)));
      notify(`Offer "${o.title}" ${!o.is_active ? 'activated' : 'paused'}.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Failed to update offer status.', 'error');
    }
  };

  const openCreateCoupon = () => {
    setEditingCoupon(null);
    setCouponForm(EMPTY_COUPON_FORM);
    setCouponModalOpen(true);
  };

  const openEditCoupon = (c: Coupon) => {
    setEditingCoupon(c);
    setCouponForm({
      code: c.code,
      title: c.title,
      description: c.description || '',
      discount_type: c.discount_type,
      discount_value: Number(c.discount_value || 0),
      min_cart_amount: Number(c.min_cart_amount || 0),
      max_discount_amount: Number(c.max_discount_amount || 0),
      max_uses_total: Number(c.max_uses_total || 0),
      max_uses_per_customer: Number(c.max_uses_per_customer || 1),
      valid_from: c.valid_from ? c.valid_from.slice(0, 16) : '',
      valid_until: c.valid_until ? c.valid_until.slice(0, 16) : '',
      is_active: Boolean(c.is_active),
      stackable: Boolean(c.stackable),
      applicable_categories: Array.isArray(c.applicable_categories) ? c.applicable_categories : [],
    });
    setCouponModalOpen(true);
  };

  const handleSaveCoupon = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCoupon(true);
    try {
      const payload = {
        ...couponForm,
        code: couponForm.code.trim().toUpperCase(),
        discount_value: Number(couponForm.discount_value || 0),
        min_cart_amount: Number(couponForm.min_cart_amount || 0),
        max_discount_amount: Number(couponForm.max_discount_amount || 0),
        max_uses_total: Number(couponForm.max_uses_total || 0),
        max_uses_per_customer: Number(couponForm.max_uses_per_customer || 0),
        valid_from: couponForm.valid_from ? new Date(couponForm.valid_from).toISOString() : null,
        valid_until: couponForm.valid_until ? new Date(couponForm.valid_until).toISOString() : null,
      };
      if (editingCoupon) {
        await apiFetch(`/api/coupons/${editingCoupon.id}`, { method: 'PUT', json: payload });
        notify(`Coupon ${payload.code} updated.`, 'success');
      } else {
        await apiFetch('/api/coupons', { method: 'POST', json: payload });
        notify(`Coupon ${payload.code} created.`, 'success');
      }
      setCouponModalOpen(false);
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not save coupon.', 'error');
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleCoupon = async (c: Coupon) => {
    try {
      await apiFetch(`/api/coupons/${c.id}`, {
        method: 'PUT',
        json: { is_active: !c.is_active },
      });
      setCoupons((prev) => prev.map((x) => (x.id === c.id ? { ...x, is_active: !c.is_active } : x)));
      notify(`Coupon ${c.code} ${!c.is_active ? 'enabled' : 'disabled'}.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Failed to update coupon.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'offer') {
        await apiFetch(`/api/offers/${deleteTarget.id}`, { method: 'DELETE' });
        notify('Offer removed.', 'success');
      } else {
        await apiFetch(`/api/coupons/${deleteTarget.id}`, { method: 'DELETE' });
        notify('Coupon removed.', 'success');
      }
      setDeleteTarget(null);
      loadAll();
    } catch (err: any) {
      notify(err.message || 'Could not delete item.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Banner Header */}
      <div className="bg-[#174D35] text-white rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#F5EDD6] mb-1">
            <Sparkles className="w-3.5 h-3.5 text-[#D5A642]" />
            <span>Dynamic Pricing &amp; Promotions Engine</span>
          </div>
          <h1 className="font-editorial text-2xl font-bold tracking-tight">Offers, Festival Deals &amp; Coupon Codes</h1>
          <p className="text-xs text-[#FAF8F0]/80 mt-1">
            Rules published here apply automatically across Customer Storefront checkout and POS counter billing.
          </p>
        </div>
        {canEditOffers && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openCreateOffer}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white hover:bg-[#FAF8F0] text-[#174D35] text-xs font-semibold shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              New Store Offer
            </button>
            <button
              type="button"
              onClick={openCreateCoupon}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#D5A642] hover:bg-[#C49635] text-[#252B27] text-xs font-semibold shadow-xs"
            >
              <Ticket className="w-3.5 h-3.5" />
              New Coupon Code
            </button>
          </div>
        )}
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-[11px] font-medium text-[#5A635C]">Active Offers</p>
          <p className="font-mono text-2xl font-bold text-[#252B27] mt-1">
            {offers.filter((o) => o.is_active).length}
          </p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-[11px] font-medium text-[#5A635C]">Featured Banners</p>
          <p className="font-mono text-2xl font-bold text-[#174D35] mt-1">
            {offers.filter((o) => o.is_active && o.is_featured).length}
          </p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-[11px] font-medium text-[#5A635C]">Active Coupons</p>
          <p className="font-mono text-2xl font-bold text-[#252B27] mt-1">
            {coupons.filter((c) => c.is_active).length}
          </p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-4">
          <p className="text-[11px] font-medium text-[#5A635C]">Total Coupon Redemptions</p>
          <p className="font-mono text-2xl font-bold text-[#8C6518] mt-1">
            {coupons.reduce((sum, c) => sum + Number(c.used_count || 0), 0)}
          </p>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E6E2D3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-[#EFECE0] p-1 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setTab('offers')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                tab === 'offers' ? 'bg-white text-[#174D35] shadow-sm' : 'text-[#5A635C] hover:text-[#252B27]'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              Store Offers ({offers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('coupons')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                tab === 'coupons' ? 'bg-white text-[#174D35] shadow-sm' : 'text-[#5A635C] hover:text-[#252B27]'
              }`}
            >
              <Ticket className="w-3.5 h-3.5" />
              Coupons ({coupons.length})
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#5A635C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === 'offers' ? 'Search offers or festivals...' : 'Search coupon code or title...'}
              className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-[#E6E2D3] bg-[#FAF8F0] focus:bg-white focus:border-[#174D35]"
            />
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : tab === 'offers' ? (
          filteredOffers.length === 0 ? (
            <EmptyState
              icon={<Tag className="w-5 h-5" />}
              title="No store offers configured"
              description="Create festival campaigns, category discounts, Buy-One-Get-One deals, or minimum cart promotions."
              action={
                canEditOffers && (
                  <button
                    type="button"
                    onClick={openCreateOffer}
                    className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-semibold"
                  >
                    Create First Offer
                  </button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#FAF8F0] border-b border-[#E6E2D3] text-[#5A635C]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Campaign</th>
                    <th className="py-3 px-4 font-semibold">Rule Type</th>
                    <th className="py-3 px-4 font-semibold">Discount / Deal</th>
                    <th className="py-3 px-4 font-semibold">Conditions</th>
                    <th className="py-3 px-4 font-semibold">Schedule</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    {canEditOffers && <th className="py-3 px-4 font-semibold text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE0]">
                  {filteredOffers.map((o) => (
                    <tr key={o.id} className="hover:bg-[#FAF8F0]/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#252B27]">{o.title}</p>
                        {o.festival_name && (
                          <p className="text-[11px] text-[#39865A] font-medium">{o.festival_name}</p>
                        )}
                        {o.description && <p className="text-[11px] text-[#5A635C] line-clamp-1">{o.description}</p>}
                      </td>
                      <td className="py-3 px-4 text-[#252B27] whitespace-nowrap">
                        {OFFER_KIND_LABELS[o.offer_kind] || o.offer_kind}
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold text-[#174D35] whitespace-nowrap">
                        {o.discount_type === 'free_delivery'
                          ? 'Free Delivery'
                          : o.discount_type === 'bogo'
                          ? `Buy ${o.buy_qty} Get ${o.get_qty} Free`
                          : o.discount_type === 'percentage'
                          ? `${o.discount_value}% OFF`
                          : `${formatINR(o.discount_value)} OFF`}
                      </td>
                      <td className="py-3 px-4 text-[#5A635C] space-y-0.5">
                        {o.min_cart_amount > 0 && <div>Min cart: {formatINR(o.min_cart_amount)}</div>}
                        {o.target_category && <div>Category: {o.target_category}</div>}
                        {o.max_discount_amount > 0 && <div>Cap: {formatINR(o.max_discount_amount)}</div>}
                        {o.stackable && <div className="text-[#174D35] font-medium">Stackable</div>}
                      </td>
                      <td className="py-3 px-4 text-[11px] text-[#5A635C] whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          <span>{o.start_at ? formatDateTimeIST(o.start_at) : 'Immediate'}</span>
                        </div>
                        <div className="pl-4">to {o.end_at ? formatDateTimeIST(o.end_at) : 'No expiry'}</div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusText status={o.is_active ? 'Active' : 'Inactive'} />
                      </td>
                      {canEditOffers && (
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => handleToggleOffer(o)}
                            className="p-1.5 text-[#5A635C] hover:text-[#174D35] rounded-md hover:bg-[#FAF8F0]"
                            title={o.is_active ? 'Pause offer' : 'Activate offer'}
                          >
                            {o.is_active ? <ToggleRight className="w-4 h-4 text-[#174D35]" /> : <ToggleLeft className="w-4 h-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditOffer(o)}
                            className="p-1.5 text-[#5A635C] hover:text-[#252B27] rounded-md hover:bg-[#EFECE0]"
                            title="Edit offer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget({ type: 'offer', id: o.id, name: o.title })}
                            className="p-1.5 text-[#5A635C] hover:text-red-700 rounded-md hover:bg-red-50"
                            title="Delete offer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredCoupons.length === 0 ? (
          <EmptyState
            icon={<Ticket className="w-5 h-5" />}
            title="No coupon codes created"
            description="Create promo codes such as DHANAM10 or FREEDEL for customers to apply at checkout or POS."
            action={
              canEditOffers && (
                <button
                  type="button"
                  onClick={openCreateCoupon}
                  className="h-9 px-4 rounded-lg bg-[#D5A642] hover:bg-[#C49635] text-[#252B27] text-xs font-semibold"
                >
                  Create First Coupon
                </button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#FAF8F0] border-b border-[#E6E2D3] text-[#5A635C]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Coupon Code</th>
                  <th className="py-3 px-4 font-semibold">Benefit</th>
                  <th className="py-3 px-4 font-semibold">Rules</th>
                  <th className="py-3 px-4 font-semibold">Usage</th>
                  <th className="py-3 px-4 font-semibold">Validity</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  {canEditOffers && <th className="py-3 px-4 font-semibold text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE0]">
                {filteredCoupons.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FAF8F0]/70">
                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-sm text-[#174D35] bg-[#F5EDD6] border border-[#D5A642]/50 px-2 py-0.5 rounded">
                        {c.code}
                      </span>
                      <p className="font-medium text-[#252B27] mt-1">{c.title}</p>
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#8C6518] whitespace-nowrap">
                      {c.discount_type === 'free_delivery'
                        ? 'Free Delivery'
                        : c.discount_type === 'percentage'
                        ? `${c.discount_value}% OFF`
                        : `${formatINR(c.discount_value)} OFF`}
                    </td>
                    <td className="py-3 px-4 text-[#5A635C] space-y-0.5">
                      <div>Min cart: {formatINR(c.min_cart_amount)}</div>
                      {c.max_discount_amount > 0 && <div>Max discount: {formatINR(c.max_discount_amount)}</div>}
                      {c.applicable_categories?.length > 0 && (
                        <div>Categories: {c.applicable_categories.join(', ')}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#252B27] whitespace-nowrap">
                      {c.used_count} / {c.max_uses_total > 0 ? c.max_uses_total : '∞'}
                      <div className="text-[11px] text-[#5A635C] font-sans">
                        Per customer: {c.max_uses_per_customer > 0 ? c.max_uses_per_customer : '∞'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-[11px] text-[#5A635C] whitespace-nowrap">
                      <div>From: {c.valid_from ? formatDateTimeIST(c.valid_from) : 'Anytime'}</div>
                      <div>Until: {c.valid_until ? formatDateTimeIST(c.valid_until) : 'No expiry'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <StatusText status={c.is_active ? 'Active' : 'Inactive'} />
                    </td>
                    {canEditOffers && (
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => handleToggleCoupon(c)}
                          className="p-1.5 text-[#5A635C] hover:text-[#174D35] rounded-md hover:bg-[#FAF8F0]"
                          title={c.is_active ? 'Disable coupon' : 'Enable coupon'}
                        >
                          {c.is_active ? <ToggleRight className="w-4 h-4 text-[#174D35]" /> : <ToggleLeft className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditCoupon(c)}
                          className="p-1.5 text-[#5A635C] hover:text-[#252B27] rounded-md hover:bg-[#EFECE0]"
                          title="Edit coupon"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ type: 'coupon', id: c.id, name: c.code })}
                          className="p-1.5 text-[#5A635C] hover:text-red-700 rounded-md hover:bg-red-50"
                          title="Delete coupon"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* Create/Edit Store Offer Modal */}
      <Modal
        open={offerModalOpen}
        onClose={() => setOfferModalOpen(false)}
        title={editingOffer ? `Edit Offer: ${editingOffer.title}` : 'Create Store Offer Campaign'}
        size="lg"
      >
        <form onSubmit={handleSaveOffer} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Offer Title *</label>
              <input
                type="text"
                required
                value={offerForm.title}
                onChange={(e) => setOfferForm({ ...offerForm, title: e.target.value })}
                placeholder="Pongal Harvest Savings"
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Offer Type *</label>
              <select
                value={offerForm.offer_kind}
                onChange={(e) => {
                  const kind = e.target.value as StoreOfferKind;
                  setOfferForm({
                    ...offerForm,
                    offer_kind: kind,
                    discount_type:
                      kind === 'free_delivery'
                        ? 'free_delivery'
                        : kind === 'bogo'
                        ? 'bogo'
                        : offerForm.discount_type === 'free_delivery'
                        ? 'percentage'
                        : offerForm.discount_type,
                  });
                }}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {Object.entries(OFFER_KIND_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Festival / Campaign Label</label>
              <input
                type="text"
                value={offerForm.festival_name}
                onChange={(e) => setOfferForm({ ...offerForm, festival_name: e.target.value })}
                placeholder="Diwali / Pongal / Weekend"
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Storefront Banner Copy</label>
              <input
                type="text"
                value={offerForm.banner_text}
                onChange={(e) => setOfferForm({ ...offerForm, banner_text: e.target.value })}
                placeholder="Save 10% on orders above ₹500"
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Discount Calculation *</label>
              <select
                value={offerForm.discount_type}
                onChange={(e) =>
                  setOfferForm({
                    ...offerForm,
                    discount_type: e.target.value as typeof offerForm.discount_type,
                  })
                }
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="flat">Flat Amount (₹)</option>
                <option value="bogo">Buy X Get Y Free</option>
                <option value="free_delivery">Free Delivery</option>
              </select>
            </div>

            {offerForm.discount_type === 'bogo' ? (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Buy Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={offerForm.buy_qty}
                    onChange={(e) => setOfferForm({ ...offerForm, buy_qty: Number(e.target.value) })}
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Get Free Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={offerForm.get_qty}
                    onChange={(e) => setOfferForm({ ...offerForm, get_qty: Number(e.target.value) })}
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {offerForm.discount_type === 'percentage' ? 'Discount %' : 'Discount Amount (₹)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={offerForm.discount_type === 'free_delivery'}
                    value={offerForm.discount_value}
                    onChange={(e) => setOfferForm({ ...offerForm, discount_value: Number(e.target.value) })}
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Max Discount Cap (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={offerForm.max_discount_amount}
                    onChange={(e) => setOfferForm({ ...offerForm, max_discount_amount: Number(e.target.value) })}
                    className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Min Cart Subtotal (₹)</label>
              <input
                type="number"
                min={0}
                step="1"
                value={offerForm.min_cart_amount}
                onChange={(e) => setOfferForm({ ...offerForm, min_cart_amount: Number(e.target.value) })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Category (optional)</label>
              <select
                value={offerForm.target_category}
                onChange={(e) => setOfferForm({ ...offerForm, target_category: e.target.value })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valid From (optional)</label>
              <input
                type="datetime-local"
                value={offerForm.start_at}
                onChange={(e) => setOfferForm({ ...offerForm, start_at: e.target.value })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expires At (optional)</label>
              <input
                type="datetime-local"
                value={offerForm.end_at}
                onChange={(e) => setOfferForm({ ...offerForm, end_at: e.target.value })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
            </div>
          </div>

          {products.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Restrict to Specific Products (optional, {selectedProductIds.length} selected)
              </label>
              <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-lg p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-slate-50">
                {products.slice(0, 60).map((p) => {
                  const checked = selectedProductIds.includes(p.id);
                  return (
                    <label key={p.id} className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedProductIds((prev) =>
                            checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                          )
                        }
                        className="rounded border-[#E6E2D3] accent-[#174D35]"
                      />
                      <span className="truncate">{p.english_name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#252B27] mb-1">Description</label>
            <textarea
              rows={2}
              value={offerForm.description}
              onChange={(e) => setOfferForm({ ...offerForm, description: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E6E2D3] resize-none"
            />
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 text-xs text-[#252B27] cursor-pointer">
              <input
                type="checkbox"
                checked={offerForm.is_active}
                onChange={(e) => setOfferForm({ ...offerForm, is_active: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              <span>Offer Active</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#252B27] cursor-pointer">
              <input
                type="checkbox"
                checked={offerForm.is_featured}
                onChange={(e) => setOfferForm({ ...offerForm, is_featured: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              <span>Show as Storefront Banner</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#252B27] cursor-pointer">
              <input
                type="checkbox"
                checked={offerForm.stackable}
                onChange={(e) => setOfferForm({ ...offerForm, stackable: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              <span>Stackable with coupons</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E6E2D3]">
            <button
              type="button"
              onClick={() => setOfferModalOpen(false)}
              className="h-9 px-4 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingOffer}
              className="h-9 px-5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-semibold disabled:opacity-60"
            >
              {savingOffer ? 'Saving...' : editingOffer ? 'Update Offer' : 'Publish Offer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Create/Edit Coupon Modal */}
      <Modal
        open={couponModalOpen}
        onClose={() => setCouponModalOpen(false)}
        title={editingCoupon ? `Edit Coupon: ${editingCoupon.code}` : 'Create Promo Coupon Code'}
        size="lg"
      >
        <form onSubmit={handleSaveCoupon} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Coupon Code *</label>
              <input
                type="text"
                required
                value={couponForm.code}
                onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })}
                placeholder="DHANAM10"
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Coupon Title *</label>
              <input
                type="text"
                required
                value={couponForm.title}
                onChange={(e) => setCouponForm({ ...couponForm, title: e.target.value })}
                placeholder="10% Off Grocery Basket"
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Discount Type</label>
              <select
                value={couponForm.discount_type}
                onChange={(e) =>
                  setCouponForm({
                    ...couponForm,
                    discount_type: e.target.value as typeof couponForm.discount_type,
                  })
                }
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="percentage">Percentage (%)</option>
                <option value="flat">Flat Amount (₹)</option>
                <option value="free_delivery">Free Delivery</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {couponForm.discount_type === 'percentage' ? 'Discount %' : 'Amount (₹)'}
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                disabled={couponForm.discount_type === 'free_delivery'}
                value={couponForm.discount_value}
                onChange={(e) => setCouponForm({ ...couponForm, discount_value: Number(e.target.value) })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Max Discount Cap (₹)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={couponForm.max_discount_amount}
                onChange={(e) => setCouponForm({ ...couponForm, max_discount_amount: Number(e.target.value) })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Min Cart Amount (₹)</label>
              <input
                type="number"
                min={0}
                value={couponForm.min_cart_amount}
                onChange={(e) => setCouponForm({ ...couponForm, min_cart_amount: Number(e.target.value) })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Total Usage Limit (0 = ∞)</label>
              <input
                type="number"
                min={0}
                value={couponForm.max_uses_total}
                onChange={(e) => setCouponForm({ ...couponForm, max_uses_total: Number(e.target.value) })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Uses Per Customer (0 = ∞)</label>
              <input
                type="number"
                min={0}
                value={couponForm.max_uses_per_customer}
                onChange={(e) => setCouponForm({ ...couponForm, max_uses_per_customer: Number(e.target.value) })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valid From (optional)</label>
              <input
                type="datetime-local"
                value={couponForm.valid_from}
                onChange={(e) => setCouponForm({ ...couponForm, valid_from: e.target.value })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valid Until (optional)</label>
              <input
                type="datetime-local"
                value={couponForm.valid_until}
                onChange={(e) => setCouponForm({ ...couponForm, valid_until: e.target.value })}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Applicable Categories (empty = all)</label>
            <div className="flex flex-wrap gap-3 p-2.5 border border-[#E6E2D3] rounded-lg bg-[#FAF8F0]">
              {categories.map((cat) => {
                const checked = couponForm.applicable_categories.includes(cat);
                return (
                  <label key={cat} className="inline-flex items-center gap-1.5 text-xs text-[#252B27] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setCouponForm({
                          ...couponForm,
                          applicable_categories: checked
                            ? couponForm.applicable_categories.filter((c) => c !== cat)
                            : [...couponForm.applicable_categories, cat],
                        })
                      }
                      className="rounded border-[#E6E2D3] accent-[#174D35]"
                    />
                    <span>{cat}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-xs text-[#252B27] cursor-pointer">
              <input
                type="checkbox"
                checked={couponForm.is_active}
                onChange={(e) => setCouponForm({ ...couponForm, is_active: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              <span>Coupon Active</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#252B27] cursor-pointer">
              <input
                type="checkbox"
                checked={couponForm.stackable}
                onChange={(e) => setCouponForm({ ...couponForm, stackable: e.target.checked })}
                className="rounded border-[#E6E2D3] accent-[#174D35]"
              />
              <span>Stackable with active store offers</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#E6E2D3]">
            <button
              type="button"
              onClick={() => setCouponModalOpen(false)}
              className="h-9 px-4 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingCoupon}
              className="h-9 px-5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-semibold disabled:opacity-60"
            >
              {savingCoupon ? 'Saving...' : editingCoupon ? 'Update Coupon' : 'Create Coupon'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={`Delete ${deleteTarget?.type === 'coupon' ? 'Coupon' : 'Offer'}`}
        message={`Remove "${deleteTarget?.name}" permanently? Customers will no longer be able to claim this promotion.`}
        confirmLabel="Delete"
        busy={deleting}
      />
    </div>
  );
}
