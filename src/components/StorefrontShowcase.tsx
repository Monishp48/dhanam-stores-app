import { useRef, type ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Heart, Minus, Plus, Scale } from 'lucide-react';
import type { PricingTier, Product } from '../types';
import { formatINR, formatNumberIN } from '../lib/api';
import { getCategoryVisualAsset } from '../lib/assets';
import { SafeImage } from './UiPrimitives';

export interface ProductOfferView {
  finalPrice: number;
  strikePrice: number | null;
  badgeText: string;
}

export function computeTierUnitPrice(
  item: {
    retail_price: number;
    wholesale_price: number;
    wholesale_min_qty: number;
    special_price: number | null;
  },
  qty: number,
  pricingTier: PricingTier = 'retail',
  specialDiscountPct = 0
): number {
  const retail = Number(item.retail_price || 0);
  const wholesale = Number(item.wholesale_price || retail);
  const minQty = Number(item.wholesale_min_qty || 10);
  if (pricingTier === 'special') {
    if (item.special_price !== null && item.special_price > 0) return item.special_price;
    if (specialDiscountPct > 0) {
      return Math.round(retail * (1 - Math.min(specialDiscountPct, 50) / 100) * 100) / 100;
    }
    return Math.min(retail, wholesale > 0 ? wholesale : retail);
  }
  if (pricingTier === 'wholesale' && wholesale > 0) return wholesale;
  if (wholesale > 0 && minQty > 0 && qty >= minQty) return wholesale;
  return retail;
}

export function resolveProductOfferView(product: Product, baseUnitPrice: number): ProductOfferView {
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
    if (
      product.offer_type === 'bogo' &&
      Number(product.offer_buy_qty || 0) > 0 &&
      Number(product.offer_get_qty || 0) > 0
    ) {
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

interface ProductShelfCardProps {
  product: Product;
  pricingTier: PricingTier;
  specialDiscountPct: number;
  isSaved: boolean;
  cartQuantity: number | null;
  onToggleWishlist: (productId: number) => void;
  onAddProduct: (product: Product, qty?: number) => void;
  onSelectWeight: (product: Product) => void;
  onUpdateCartQty: (delta: number) => void;
  compactWidth?: boolean;
}

export function ProductShelfCard({
  product,
  pricingTier,
  specialDiscountPct,
  isSaved,
  cartQuantity,
  onToggleWishlist,
  onAddProduct,
  onSelectWeight,
  onUpdateCartQty,
  compactWidth = false,
}: ProductShelfCardProps) {
  const unavailableByAdmin = product.is_available === 0;
  const outOfStock = product.stock_quantity <= 0;
  const cannotOrder = outOfStock || unavailableByAdmin;
  const isLow = product.stock_quantity > 0 && product.stock_quantity <= product.low_stock_threshold;

  const tierUnit = computeTierUnitPrice(
    {
      retail_price: product.selling_price,
      wholesale_price: product.wholesale_price,
      wholesale_min_qty: product.wholesale_min_qty,
      special_price: product.special_price,
    },
    1,
    pricingTier,
    specialDiscountPct
  );
  const offerView = resolveProductOfferView(product, tierUnit);
  const displaySrc = product.image_url || getCategoryVisualAsset(product.category);

  return (
    <article
      className={`group bg-white border border-[#E6E2D3] hover:border-[#174D35]/40 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
        compactWidth ? 'w-[240px] sm:w-[258px] shrink-0 snap-start' : 'w-full'
      }`}
    >
      <div className="relative aspect-[4/3] bg-[#F3EFE0] overflow-hidden">
        <SafeImage
          src={displaySrc}
          alt={product.english_name}
          fallbackLabel={product.category}
          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
        />
        {offerView.badgeText && (
          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#174D35] text-[#FAF8F0] text-[10px] font-semibold tracking-wide">
            {offerView.badgeText}
          </span>
        )}
        <button
          type="button"
          onClick={() => onToggleWishlist(product.id)}
          aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
          className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 border border-[#E6E2D3] flex items-center justify-center text-[#5A635C] hover:text-red-600 transition-colors shadow-xs"
        >
          <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-red-600 text-red-600' : ''}`} />
        </button>
      </div>

      <div className="p-3.5 flex-1 flex flex-col">
        <p className="text-[11px] text-[#5A635C] truncate">
          {product.category}
          {unavailableByAdmin
            ? ' · Unavailable'
            : outOfStock
            ? ' · Out of Stock'
            : isLow
            ? ' · Low Stock'
            : ''}
        </p>

        <h3 className="font-display text-sm font-semibold text-[#252B27] mt-0.5 line-clamp-2 leading-snug">
          {product.english_name}
        </h3>

        {product.tamil_name && (
          <p className="text-[11px] text-[#5A635C] truncate mt-0.5">{product.tamil_name}</p>
        )}

        {(product.brand || product.product_size) && (
          <p className="text-[11px] font-medium text-[#39865A] truncate mt-0.5">
            {[product.brand, product.product_size].filter(Boolean).join(' · ')}
          </p>
        )}

        <div className="mt-auto pt-3 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-base font-bold font-mono tabular-nums text-[#252B27]">
                {formatINR(offerView.finalPrice)}
              </span>
              {offerView.strikePrice !== null && offerView.strikePrice > offerView.finalPrice && (
                <span className="text-xs font-mono line-through text-[#5A635C]/70">
                  {formatINR(offerView.strikePrice)}
                </span>
              )}
              <span className="text-[11px] text-[#5A635C]">/ {product.unit}</span>
            </div>
            {!outOfStock && (
              <span className="text-[11px] text-[#39865A] font-medium font-mono tabular-nums">
                {formatNumberIN(product.stock_quantity, 2)} {product.unit}
              </span>
            )}
          </div>

          {product.wholesale_price > 0 &&
            product.wholesale_price < product.selling_price &&
            pricingTier === 'retail' && (
              <p className="text-[11px] text-[#174D35] font-medium">
                Bulk {formatINR(product.wholesale_price)} on {product.wholesale_min_qty}+ {product.unit}
              </p>
            )}

          {cannotOrder ? (
            <button
              type="button"
              disabled
              className="w-full h-9 rounded-lg bg-[#F3EFE0] text-[#5A635C]/75 text-xs font-medium cursor-not-allowed"
            >
              {unavailableByAdmin ? 'Unavailable' : 'Out of Stock'}
            </button>
          ) : product.is_weight_based ? (
            <button
              type="button"
              onClick={() => onSelectWeight(product)}
              className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-semibold transition-colors"
            >
              <Scale className="w-3.5 h-3.5" />
              Select Weight
            </button>
          ) : cartQuantity !== null ? (
            <div className="h-9 rounded-lg border border-[#174D35] bg-[#174D35]/8 flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => onUpdateCartQty(-1)}
                className="w-7 h-7 rounded-md flex items-center justify-center text-[#174D35] hover:bg-[#174D35]/15 transition-colors"
                aria-label="Decrease quantity"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-mono font-semibold text-[#174D35] tabular-nums">
                {formatNumberIN(cartQuantity, 2)} {product.unit}
              </span>
              <button
                type="button"
                onClick={() => onUpdateCartQty(1)}
                className="w-7 h-7 rounded-md flex items-center justify-center text-[#174D35] hover:bg-[#174D35]/15 transition-colors"
                aria-label="Increase quantity"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onAddProduct(product, 1)}
              className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add to Cart
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

interface HorizontalShelfProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  children: ReactNode;
}

export function HorizontalShelf({
  title,
  subtitle,
  actionLabel,
  onAction,
  children,
}: HorizontalShelfProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);

  const slide = (dir: -1 | 1) => {
    trackRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="font-editorial text-xl sm:text-2xl font-semibold text-[#252B27] tracking-tight">
            {title}
          </h2>
          {subtitle && <p className="text-xs text-[#5A635C] mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#174D35] hover:text-[#39865A] mr-1"
            >
              <span>{actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => slide(-1)}
            aria-label={`Scroll ${title} left`}
            className="hidden sm:inline-flex w-8 h-8 rounded-lg border border-[#E6E2D3] bg-white hover:border-[#174D35] text-[#252B27] items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => slide(1)}
            aria-label={`Scroll ${title} right`}
            className="hidden sm:inline-flex w-8 h-8 rounded-lg border border-[#E6E2D3] bg-white hover:border-[#174D35] text-[#252B27] items-center justify-center transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        className="flex gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-1 px-1"
      >
        {children}
      </div>
    </section>
  );
}
