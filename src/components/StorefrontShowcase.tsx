import { useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Heart, Minus, Package, Plus, RotateCw, Scale } from 'lucide-react';
import type { PricingTier, Product, ProductVariant } from '../types';
import { formatINR, formatNumberIN } from '../lib/api';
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

export function resolveProductOfferView(
  product: Product,
  baseUnitPrice: number,
  overrideMrp?: number | null
): ProductOfferView {
  const now = Date.now();
  const startOk = !product.offer_start_at || new Date(product.offer_start_at).getTime() <= now;
  const endOk = !product.offer_end_at || new Date(product.offer_end_at).getTime() >= now;
  const mrpCandidate = overrideMrp !== undefined ? overrideMrp : product.original_price;
  if (product.offer_active && startOk && endOk && baseUnitPrice > 0) {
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
        strikePrice: mrpCandidate && mrpCandidate > baseUnitPrice ? mrpCandidate : null,
        badgeText: product.offer_badge || `Buy ${product.offer_buy_qty} Get ${product.offer_get_qty} Free`,
      };
    }
  }
  if (mrpCandidate && Number(mrpCandidate) > baseUnitPrice && baseUnitPrice > 0) {
    return {
      finalPrice: baseUnitPrice,
      strikePrice: Number(mrpCandidate),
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
  onAddProduct: (product: Product, qty?: number, weightLabel?: string, variant?: ProductVariant | null) => void;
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
  const activeVariants = (product.variants || []).filter((v) => v.is_active !== 0);
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(
    activeVariants[0]?.id ?? null
  );
  const selectedVariant =
    activeVariants.find((v) => v.id === selectedVariantId) || activeVariants[0] || null;

  const unavailableByAdmin = product.is_available === 0;
  const effectiveStock = selectedVariant
    ? Number(selectedVariant.stock_quantity ?? 0)
    : Number(product.stock_quantity ?? 0);
  const effectiveUnit = selectedVariant?.unit || product.unit;
  const rawRetail = selectedVariant
    ? selectedVariant.selling_price
    : Number(product.price_pending) === 1
    ? null
    : product.selling_price;
  const isPricePending = rawRetail === null || rawRetail === undefined || Number(rawRetail) <= 0;
  const outOfStock = effectiveStock <= 0;
  const cannotOrder = isPricePending || outOfStock || unavailableByAdmin;
  const isLow =
    !outOfStock &&
    effectiveStock <= (selectedVariant?.low_stock_threshold ?? product.low_stock_threshold ?? 5);

  const retailPrice = isPricePending ? 0 : Number(rawRetail);
  const wholesalePrice = selectedVariant
    ? Number(selectedVariant.wholesale_price ?? retailPrice)
    : Number(product.wholesale_price || retailPrice);

  const tierUnit = isPricePending
    ? 0
    : computeTierUnitPrice(
        {
          retail_price: retailPrice,
          wholesale_price: wholesalePrice,
          wholesale_min_qty: product.wholesale_min_qty,
          special_price: product.special_price,
        },
        1,
        pricingTier,
        specialDiscountPct
      );

  const [showBack, setShowBack] = useState(false);
  const offerView = resolveProductOfferView(
    product,
    tierUnit,
    selectedVariant ? selectedVariant.mrp : product.original_price
  );
  const hasRealFrontPhoto = Boolean(product.image_url && product.image_url.trim());
  const hasRealBackPhoto = Boolean(product.back_image_url && product.back_image_url.trim());
  const displaySrc = showBack && hasRealBackPhoto ? product.back_image_url : product.image_url;

  return (
    <article
      className={`group bg-white border border-[#E4E4E7] hover:border-[#B91C1C]/40 rounded-2xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
        compactWidth ? 'w-[244px] sm:w-[264px] shrink-0 snap-start' : 'w-full'
      }`}
    >
      <div className="relative aspect-[4/3] bg-[#F7F7F8] overflow-hidden border-b border-[#F4F4F5]">
        {displaySrc ? (
          <SafeImage
            src={displaySrc}
            alt={showBack ? `${product.english_name} back label view` : product.english_name}
            fallbackLabel={product.category}
            className="w-full h-full object-contain p-2 bg-white transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-[#71717A] px-4 text-center">
            <div className="w-11 h-11 rounded-2xl bg-white border border-[#E4E4E7] flex items-center justify-center mb-2">
              <Package className="w-5 h-5 text-[#B91C1C]/60" />
            </div>
            <p className="text-[11px] font-semibold text-[#252525] line-clamp-1">{product.brand || product.category}</p>
            <p className="text-[10px] text-[#71717A] mt-0.5">Packet photo updating soon</p>
          </div>
        )}

        {!showBack && offerView.badgeText && (
          <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-[#B91C1C] text-white text-[10px] font-semibold tracking-wide">
            {offerView.badgeText}
          </span>
        )}
        {hasRealBackPhoto && hasRealFrontPhoto && (
          <button
            type="button"
            onClick={() => setShowBack((b) => !b)}
            title={showBack ? 'View front photo' : 'View back side label'}
            className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2.5 h-6 rounded-full bg-white/95 border border-[#E4E4E7] text-[10px] font-semibold text-[#252525] hover:bg-[#FEF2F2] hover:text-[#B91C1C] shadow-xs transition-colors"
          >
            <RotateCw className="w-2.5 h-2.5" />
            {showBack ? 'Front' : 'Back'}
          </button>
        )}
        <button
          type="button"
          onClick={() => onToggleWishlist(product.id)}
          aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
          className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 border border-[#E4E4E7] flex items-center justify-center text-[#71717A] hover:text-[#B91C1C] transition-colors shadow-xs"
        >
          <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-[#B91C1C] text-[#B91C1C]' : ''}`} />
        </button>
      </div>

      <div className="p-3.5 flex-1 flex flex-col">
        <p className="text-[11px] text-[#71717A] truncate">
          {product.category}
          {unavailableByAdmin
            ? ' · Unavailable'
            : isPricePending
            ? ''
            : outOfStock
            ? ' · Out of Stock'
            : isLow
            ? ' · Low Stock'
            : ''}
        </p>

        <h3 className="font-display text-sm font-semibold text-[#252525] mt-0.5 line-clamp-2 leading-snug">
          {product.english_name}
        </h3>

        {product.tamil_name && (
          <p className="text-[11px] text-[#71717A] truncate mt-0.5">{product.tamil_name}</p>
        )}

        {product.brand && (
          <p className="text-[11px] font-medium text-[#B91C1C] truncate mt-0.5">{product.brand}</p>
        )}

        {/* Pack Size Variant Selector Chips */}
        {activeVariants.length > 1 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {activeVariants.slice(0, 6).map((v) => {
              const active = selectedVariant?.id === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedVariantId(v.id)}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                    active
                      ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
                      : 'bg-[#F7F7F8] border-[#E4E4E7] text-[#252525] hover:border-[#B91C1C]/40'
                  }`}
                >
                  {v.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-auto pt-3 space-y-2.5">
          {isPricePending ? (
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FFFBEB] border border-[#FDE68A] text-[11px] font-semibold text-[#D97706]">
                Price Updating Soon
              </span>
              {selectedVariant && activeVariants.length === 1 && (
                <span className="text-[10px] text-[#71717A] font-medium">{selectedVariant.label}</span>
              )}
            </div>
          ) : (
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-base font-bold font-mono tabular-nums text-[#252525]">
                  {formatINR(offerView.finalPrice)}
                </span>
                {offerView.strikePrice !== null && offerView.strikePrice > offerView.finalPrice && (
                  <span className="text-xs font-mono line-through text-[#71717A]/70">
                    {formatINR(offerView.strikePrice)}
                  </span>
                )}
                <span className="text-[11px] text-[#71717A]">
                  / {selectedVariant?.label || effectiveUnit}
                </span>
              </div>
              {!outOfStock && (
                <span className="text-[11px] text-[#16803C] font-medium font-mono tabular-nums">
                  {formatNumberIN(effectiveStock, 1)} left
                </span>
              )}
            </div>
          )}

          {!isPricePending &&
            wholesalePrice > 0 &&
            wholesalePrice < retailPrice &&
            pricingTier === 'retail' && (
              <p className="text-[11px] text-[#991B1B] font-medium">
                Bulk {formatINR(wholesalePrice)} on {product.wholesale_min_qty}+ {effectiveUnit}
              </p>
            )}

          {cannotOrder ? (
            <button
              type="button"
              disabled
              className="w-full h-9 rounded-full bg-[#F4F4F5] text-[#71717A] text-xs font-medium cursor-not-allowed"
            >
              {unavailableByAdmin ? 'Unavailable' : isPricePending ? 'Rate Updating' : 'Out of Stock'}
            </button>
          ) : product.is_weight_based && activeVariants.length <= 1 ? (
            <button
              type="button"
              onClick={() => onSelectWeight(product)}
              className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors"
            >
              <Scale className="w-3.5 h-3.5" />
              Select Weight
            </button>
          ) : cartQuantity !== null && activeVariants.length <= 1 ? (
            <div className="h-9 rounded-full border border-[#B91C1C] bg-[#FEF2F2] flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => onUpdateCartQty(-1)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#B91C1C] hover:bg-[#FEE2E2] transition-colors"
                aria-label="Decrease quantity"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-mono font-semibold text-[#B91C1C] tabular-nums">
                {formatNumberIN(cartQuantity, 2)} {effectiveUnit}
              </span>
              <button
                type="button"
                onClick={() => onUpdateCartQty(1)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#B91C1C] hover:bg-[#FEE2E2] transition-colors"
                aria-label="Increase quantity"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() =>
                onAddProduct(
                  product,
                  1,
                  selectedVariant ? selectedVariant.label : '',
                  selectedVariant
                )
              }
              className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add{selectedVariant && activeVariants.length > 1 ? ` ${selectedVariant.label}` : ' to Cart'}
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
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#252525] tracking-tight">
            {title}
          </h2>
          {subtitle && <p className="text-xs text-[#71717A] mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] hover:text-[#991B1B] mr-1"
            >
              <span>{actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => slide(-1)}
            aria-label={`Scroll ${title} left`}
            className="hidden sm:inline-flex w-8 h-8 rounded-full border border-[#E4E4E7] bg-white hover:border-[#B91C1C] text-[#252525] items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => slide(1)}
            aria-label={`Scroll ${title} right`}
            className="hidden sm:inline-flex w-8 h-8 rounded-full border border-[#E4E4E7] bg-white hover:border-[#B91C1C] text-[#252525] items-center justify-center transition-colors"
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
