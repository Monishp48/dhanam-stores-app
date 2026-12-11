import { db, createNotification, generateInvoiceNumber, getStoreSettings, nowIso } from './db.ts';
import type {
  Combo,
  CouponCode,
  PaymentMethod,
  PaymentStatus,
  PricingCalculationResult,
  PricingTier,
  StoreOffer,
} from '../src/types.ts';

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return round2(R * c);
}

export function isWithinDateWindow(startAt?: string | null, endAt?: string | null, nowMs = Date.now()): boolean {
  if (startAt && String(startAt).trim()) {
    const startMs = Date.parse(String(startAt));
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (endAt && String(endAt).trim()) {
    const endMs = Date.parse(String(endAt));
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  return true;
}

export function serializeStoreOffer(row: any): StoreOffer {
  let targetIds: number[] = [];
  try {
    targetIds = JSON.parse(row.target_product_ids_json || '[]');
  } catch {
    targetIds = [];
  }
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    offer_kind: row.offer_kind,
    festival_name: row.festival_name || '',
    description: row.description || '',
    banner_text: row.banner_text || '',
    discount_type: row.discount_type,
    discount_value: Number(row.discount_value || 0),
    buy_qty: Number(row.buy_qty || 1),
    get_qty: Number(row.get_qty || 0),
    min_cart_amount: Number(row.min_cart_amount || 0),
    max_discount_amount: Number(row.max_discount_amount || 0),
    target_category: row.target_category || '',
    target_product_ids: Array.isArray(targetIds) ? targetIds.map(Number).filter(Boolean) : [],
    start_at: row.start_at || null,
    end_at: row.end_at || null,
    is_active: Boolean(row.is_active),
    is_featured: Boolean(row.is_featured),
    stackable: Boolean(row.stackable),
    created_by: row.created_by || 'Admin',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function serializeCoupon(row: any): CouponCode {
  let cats: string[] = [];
  try {
    cats = JSON.parse(row.applicable_categories_json || '[]');
  } catch {
    cats = [];
  }
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description || '',
    discount_type: row.discount_type,
    discount_value: Number(row.discount_value || 0),
    min_cart_amount: Number(row.min_cart_amount || 0),
    max_discount_amount: Number(row.max_discount_amount || 0),
    max_uses_total: Number(row.max_uses_total || 0),
    max_uses_per_customer: Number(row.max_uses_per_customer || 1),
    used_count: Number(row.used_count || 0),
    valid_from: row.valid_from || null,
    valid_until: row.valid_until || null,
    is_active: Boolean(row.is_active),
    stackable: Boolean(row.stackable),
    applicable_categories: Array.isArray(cats) ? cats : [],
    created_by: row.created_by || 'Admin',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function resolveProductUnitPrice(
  product: any,
  quantity: number,
  pricingMode: PricingTier,
  specialDiscountPct = 0
): number {
  const retail = Number(product.selling_price || 0);
  const wholesale = Number(product.wholesale_price || retail);
  const minQty = Number(product.wholesale_min_qty || 10);
  const special =
    product.special_price !== null && product.special_price !== undefined
      ? Number(product.special_price)
      : null;

  if (pricingMode === 'special') {
    if (special !== null && special > 0) return round2(special);
    if (specialDiscountPct > 0) return round2(retail * (1 - Math.min(specialDiscountPct, 50) / 100));
    return round2(Math.min(retail, wholesale > 0 ? wholesale : retail));
  }
  if (pricingMode === 'wholesale' && wholesale > 0) {
    return round2(wholesale);
  }
  // Automatic quantity-based wholesale tier
  if (wholesale > 0 && minQty > 0 && quantity >= minQty) {
    return round2(wholesale);
  }
  return round2(retail);
}

export function resolveProductOfferDiscount(
  product: any,
  unitPrice: number,
  quantity: number,
  nowMs = Date.now()
): { discountAmount: number; label: string } {
  if (!Number(product.offer_active || 0)) {
    return { discountAmount: 0, label: '' };
  }
  if (!isWithinDateWindow(product.offer_start_at, product.offer_end_at, nowMs)) {
    return { discountAmount: 0, label: '' };
  }
  const offerType = String(product.offer_type || 'none');
  if (offerType === 'none') {
    return { discountAmount: 0, label: '' };
  }
  const minQty = Math.max(0, Number(product.offer_min_qty || 0));
  const maxQty = Math.max(0, Number(product.offer_max_qty || 0));
  if (minQty > 0 && quantity < minQty) {
    return { discountAmount: 0, label: '' };
  }
  const effectiveQty = maxQty > 0 ? Math.min(quantity, maxQty) : quantity;
  const grossEligible = round2(unitPrice * effectiveQty);
  const val = Math.max(0, Number(product.offer_value || 0));

  if (offerType === 'percentage' && val > 0) {
    const disc = round2(grossEligible * (Math.min(val, 90) / 100));
    return {
      discountAmount: disc,
      label: product.offer_badge || `${product.english_name} (${val}% Off)`,
    };
  }
  if (offerType === 'flat' && val > 0) {
    const disc = Math.min(grossEligible, round2(val * effectiveQty));
    return {
      discountAmount: disc,
      label: product.offer_badge || `${product.english_name} (₹${val} Off)`,
    };
  }
  if (offerType === 'quantity_tier' && val > 0) {
    // Either discounted unit price when val < unitPrice or % discount if val <= 50 and no better fit;
    // Treat offer_value as percentage discount when offer_description contains '%' else flat per-unit savings
    const disc = round2(grossEligible * (Math.min(val, 90) / 100));
    return {
      discountAmount: disc,
      label: product.offer_badge || `${product.english_name} Bulk Offer (${val}% Off)`,
    };
  }
  if (offerType === 'bogo') {
    const buyQty = Math.max(1, Math.floor(Number(product.offer_buy_qty || 1)));
    const getQty = Math.max(1, Math.floor(Number(product.offer_get_qty || 1)));
    const bundleSize = buyQty + getQty;
    const bundles = Math.floor(effectiveQty / bundleSize);
    const freeUnits = bundles * getQty;
    if (freeUnits > 0) {
      const disc = Math.min(grossEligible, round2(freeUnits * unitPrice));
      return {
        discountAmount: disc,
        label: product.offer_badge || `Buy ${buyQty} Get ${getQty} Free (${product.english_name})`,
      };
    }
  }
  return { discountAmount: 0, label: '' };
}

export function enrichCombo(comboRow: any): Combo {
  const items = db
    .prepare(
      `SELECT ci.id, ci.product_id, ci.quantity, p.english_name, p.tamil_name, p.unit, p.stock_quantity, p.selling_price, p.buying_price
       FROM combo_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.combo_id = ?`
    )
    .all(comboRow.id) as any[];

  let availableStock = items.length > 0 ? Number.POSITIVE_INFINITY : 0;
  let regularTotal = 0;
  let costTotal = 0;

  for (const it of items) {
    const reqQty = Number(it.quantity || 0);
    const haveQty = Number(it.stock_quantity || 0);
    if (reqQty > 0) {
      availableStock = Math.min(availableStock, Math.floor(haveQty / reqQty));
    }
    regularTotal += reqQty * Number(it.selling_price || 0);
    costTotal += reqQty * Number(it.buying_price || 0);
  }

  if (!Number.isFinite(availableStock) || availableStock < 0) {
    availableStock = 0;
  }

  return {
    id: comboRow.id,
    name: comboRow.name,
    tamil_name: comboRow.tamil_name || '',
    image_url: comboRow.image_url || '',
    description: comboRow.description || '',
    selling_price: round2(Number(comboRow.selling_price || 0)),
    discount_amount: round2(Number(comboRow.discount_amount || 0)),
    is_active: Number(comboRow.is_active ?? 1),
    available_stock: availableStock,
    regular_total: round2(regularTotal),
    cost_total: round2(costTotal),
    items,
    created_at: comboRow.created_at,
  };
}

export interface CheckoutItemInput {
  item_type: 'product' | 'combo';
  product_id?: number;
  combo_id?: number;
  quantity: number;
  discount_amount?: number;
  weight_label?: string;
  custom_price_override?: number; // Allowed ONLY for admin/staff POS preset weight pricing
}

export interface PricingCalculationInput {
  channel: 'pos' | 'online';
  customer_id?: number | null;
  customer_user_id?: number | null;
  delivery_type: 'counter' | 'delivery' | 'pickup';
  delivery_address?: string;
  delivery_pincode?: string;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  route_distance_km?: number | null;
  pricing_mode?: PricingTier;
  discount_amount?: number;
  coupon_code?: string;
  items: CheckoutItemInput[];
}

export interface ResolvedPricingLine {
  item_type: 'product' | 'combo';
  product_id: number | null;
  combo_id: number | null;
  category: string;
  name: string;
  tamil_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  buying_price: number;
  discount_amount: number;
  line_total: number;
  weight_label: string;
  offer_label: string;
}

export interface InternalPricingOutput extends PricingCalculationResult {
  resolvedLines: ResolvedPricingLine[];
  requiredStockByProduct: Map<number, number>;
  customerRow: any;
  effectivePricing: PricingTier;
  couponRecord: CouponCode | null;
}

export function calculateCartPricing(input: PricingCalculationInput): InternalPricingOutput {
  const settings = getStoreSettings();
  const nowMs = Date.now();

  let customerRow: any = null;
  if (input.customer_id) {
    customerRow = db.prepare('SELECT * FROM customers WHERE id = ?').get(input.customer_id);
  } else if (input.customer_user_id) {
    customerRow = db.prepare('SELECT * FROM customers WHERE user_id = ?').get(input.customer_user_id);
  }

  const effectivePricing: PricingTier =
    input.channel === 'online'
      ? (customerRow?.pricing_tier as PricingTier) || 'retail'
      : input.pricing_mode || 'retail';
  const specialDiscountPct = Number(customerRow?.special_discount_pct || 0);

  const requiredStockByProduct = new Map<number, number>();
  const resolvedLines: ResolvedPricingLine[] = [];
  const appliedRules: string[] = [];

  const maxPct = Number(settings.max_discount_pct || 50);
  const catDiscounts = settings.discounts?.category_discounts || {};

  // Active store offers loaded once per calculation
  const allStoreOffers = (
    db.prepare('SELECT * FROM store_offers WHERE is_active = 1 ORDER BY id DESC').all() as any[]
  )
    .map(serializeStoreOffer)
    .filter((o) => isWithinDateWindow(o.start_at, o.end_at, nowMs));

  const activeCategoryOffers = allStoreOffers.filter((o) => o.offer_kind === 'category' && o.target_category);

  for (const rawItem of input.items || []) {
    const qty = Number(rawItem.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Item quantity must be greater than zero.');
    }

    if (rawItem.item_type === 'product') {
      const prod = db
        .prepare('SELECT * FROM products WHERE id = ? AND is_active = 1')
        .get(rawItem.product_id) as any;
      if (!prod) {
        throw new Error(`Product #${rawItem.product_id} was not found or is inactive.`);
      }
      if (input.channel === 'online') {
        if (Number(prod.is_visible ?? 1) === 0 || Number(prod.is_available ?? 1) === 0) {
          throw new Error(`"${prod.english_name}" is currently unavailable for online orders.`);
        }
      }
      const prevNeed = requiredStockByProduct.get(prod.id) || 0;
      requiredStockByProduct.set(prod.id, round4(prevNeed + qty));

      let unitPrice = resolveProductUnitPrice(prod, qty, effectivePricing, specialDiscountPct);
      if (
        input.channel === 'pos' &&
        rawItem.custom_price_override !== undefined &&
        Number.isFinite(rawItem.custom_price_override) &&
        rawItem.custom_price_override > 0
      ) {
        unitPrice = round4(rawItem.custom_price_override);
      }

      const grossLine = round2(unitPrice * qty);
      const prodOffer = resolveProductOfferDiscount(prod, unitPrice, qty, nowMs);

      const catDiscPct = Math.min(maxPct, Math.max(0, Number(catDiscounts[prod.category] || 0)));
      const settingsCatDisc = catDiscPct > 0 ? round2(grossLine * (catDiscPct / 100)) : 0;

      // Also check active category campaign offer
      let campaignCatDisc = 0;
      let campaignCatLabel = '';
      for (const co of activeCategoryOffers) {
        if (co.target_category.toLowerCase() === String(prod.category || '').toLowerCase()) {
          const dVal =
            co.discount_type === 'percentage'
              ? round2(grossLine * (Math.min(co.discount_value, maxPct) / 100))
              : Math.min(grossLine, round2(co.discount_value));
          const capped = co.max_discount_amount > 0 ? Math.min(dVal, co.max_discount_amount) : dVal;
          if (capped > campaignCatDisc) {
            campaignCatDisc = capped;
            campaignCatLabel = co.title;
          }
        }
      }

      const posExtraDisc = input.channel === 'pos' ? Math.max(0, round2(Number(rawItem.discount_amount || 0))) : 0;
      const autoLineDisc = Math.max(prodOffer.discountAmount, settingsCatDisc, campaignCatDisc);
      const lineDiscount = Math.min(
        round2(autoLineDisc + posExtraDisc),
        round2(grossLine * (Math.min(90, maxPct + 15) / 100)),
        grossLine
      );
      const lineTotal = Math.max(0, round2(grossLine - lineDiscount));

      let offerLabel = '';
      if (autoLineDisc > 0) {
        if (prodOffer.discountAmount >= settingsCatDisc && prodOffer.discountAmount >= campaignCatDisc) {
          offerLabel = prodOffer.label;
        } else if (campaignCatDisc > settingsCatDisc) {
          offerLabel = campaignCatLabel;
        } else {
          offerLabel = `${prod.category} Category (${catDiscPct}% Off)`;
        }
        if (offerLabel && !appliedRules.includes(offerLabel)) {
          appliedRules.push(offerLabel);
        }
      }

      resolvedLines.push({
        item_type: 'product',
        product_id: prod.id,
        combo_id: null,
        category: prod.category || 'Grocery',
        name: prod.english_name,
        tamil_name: prod.tamil_name || '',
        unit: prod.unit || 'pcs',
        quantity: round4(qty),
        unit_price: unitPrice,
        buying_price: round2(Number(prod.buying_price || 0)),
        discount_amount: lineDiscount,
        line_total: lineTotal,
        weight_label: rawItem.weight_label || '',
        offer_label: offerLabel,
      });
    } else {
      const comboRow = db
        .prepare('SELECT * FROM combos WHERE id = ? AND is_active = 1')
        .get(rawItem.combo_id) as any;
      if (!comboRow) {
        throw new Error(`Combo #${rawItem.combo_id} was not found or is inactive.`);
      }
      const combo = enrichCombo(comboRow);
      if (combo.items.length === 0) {
        throw new Error(`Combo "${combo.name}" has no ingredients configured.`);
      }
      for (const ing of combo.items) {
        const prevNeed = requiredStockByProduct.get(ing.product_id) || 0;
        requiredStockByProduct.set(ing.product_id, round2(prevNeed + Number(ing.quantity) * qty));
      }
      const unitPrice = round2(combo.selling_price);
      const lineDiscount =
        input.channel === 'pos'
          ? Math.max(0, Math.min(round2(Number(rawItem.discount_amount || 0)), round2(unitPrice * qty)))
          : 0;
      const lineTotal = Math.max(0, round2(unitPrice * qty - lineDiscount));

      resolvedLines.push({
        item_type: 'combo',
        product_id: null,
        combo_id: combo.id,
        category: 'Combo Offers',
        name: combo.name,
        tamil_name: combo.tamil_name || '',
        unit: 'combo',
        quantity: round2(qty),
        unit_price: unitPrice,
        buying_price: round2(combo.cost_total),
        discount_amount: lineDiscount,
        line_total: lineTotal,
        weight_label: '',
        offer_label: combo.discount_amount > 0 ? `Combo Savings (₹${combo.discount_amount})` : '',
      });
    }
  }

  const subtotal = round2(resolvedLines.reduce((sum, l) => sum + l.line_total, 0));
  const itemDiscountTotal = round2(resolvedLines.reduce((sum, l) => sum + l.discount_amount, 0));
  const maxDisc = round2(subtotal * (maxPct / 100));

  // Auto discounts from Store Settings
  const dCfg = settings.discounts;
  let autoDiscount = 0;

  if (dCfg?.global_discount_enabled && Number(dCfg.global_discount_value || 0) > 0 && subtotal > 0) {
    const gAmt =
      dCfg.global_discount_type === 'percentage'
        ? round2(subtotal * (Number(dCfg.global_discount_value) / 100))
        : round2(Number(dCfg.global_discount_value));
    if (gAmt > 0) {
      autoDiscount = round2(autoDiscount + gAmt);
      appliedRules.push(
        dCfg.global_discount_type === 'percentage'
          ? `Store Discount (${dCfg.global_discount_value}%)`
          : `Store Discount (₹${dCfg.global_discount_value})`
      );
    }
  }

  if (
    dCfg &&
    Number(dCfg.min_order_discount_value || 0) > 0 &&
    subtotal >= Number(dCfg.min_order_discount_threshold || 0) &&
    subtotal > 0
  ) {
    const mAmt =
      dCfg.min_order_discount_type === 'percentage'
        ? round2(subtotal * (Number(dCfg.min_order_discount_value) / 100))
        : round2(Number(dCfg.min_order_discount_value));
    if (mAmt > 0) {
      autoDiscount = round2(autoDiscount + mAmt);
      appliedRules.push(`Min Order ₹${dCfg.min_order_discount_threshold}+ Discount`);
    }
  }

  if (effectivePricing === 'wholesale' && Number(dCfg?.wholesale_extra_discount_pct || 0) > 0 && subtotal > 0) {
    const wAmt = round2(subtotal * (Number(dCfg.wholesale_extra_discount_pct) / 100));
    if (wAmt > 0) {
      autoDiscount = round2(autoDiscount + wAmt);
      appliedRules.push(`Wholesale Extra (${dCfg.wholesale_extra_discount_pct}%)`);
    }
  }

  // First-order eligibility check for 'first_order' offers
  let isFirstOrder = false;
  if (input.customer_user_id || customerRow?.id) {
    const priorOrders = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM orders WHERE order_status != 'Cancelled' AND (customer_user_id = ? OR customer_id = ?)"
        )
        .get(input.customer_user_id ?? -1, customerRow?.id ?? -1) as { c: number }
    ).c;
    isFirstOrder = priorOrders === 0;
  }

  // Active Store Offers (festival, min_cart, first_order, flash_deal, free_delivery)
  let freeDeliveryByOffer = false;
  for (const offer of allStoreOffers) {
    if (offer.offer_kind === 'category') continue; // applied at line level
    if (offer.min_cart_amount > 0 && subtotal < offer.min_cart_amount) continue;
    if (offer.offer_kind === 'first_order' && !isFirstOrder) continue;

    if (offer.offer_kind === 'free_delivery' || offer.discount_type === 'free_delivery') {
      freeDeliveryByOffer = true;
      appliedRules.push(offer.title);
      continue;
    }

    if (subtotal <= 0) continue;
    let oAmt = 0;
    if (offer.discount_type === 'percentage' && offer.discount_value > 0) {
      oAmt = round2(subtotal * (Math.min(offer.discount_value, maxPct) / 100));
    } else if (offer.discount_type === 'flat' && offer.discount_value > 0) {
      oAmt = round2(offer.discount_value);
    }
    if (offer.max_discount_amount > 0) {
      oAmt = Math.min(oAmt, round2(offer.max_discount_amount));
    }
    if (oAmt > 0) {
      autoDiscount = round2(autoDiscount + oAmt);
      appliedRules.push(offer.festival_name ? `${offer.festival_name}: ${offer.title}` : offer.title);
    }
  }

  // Validate and apply Coupon Code if supplied
  let couponDiscount = 0;
  let couponRecord: CouponCode | null = null;
  let couponApplied: PricingCalculationResult['coupon_applied'] = null;
  let couponError = '';
  let freeDeliveryByCoupon = false;

  const rawCode = String(input.coupon_code || '').trim().toUpperCase();
  if (rawCode) {
    const row = db.prepare('SELECT * FROM coupons WHERE UPPER(code) = ?').get(rawCode) as any;
    if (!row) {
      couponError = `Coupon "${rawCode}" was not found. Please check the code.`;
    } else {
      const c = serializeCoupon(row);
      if (!c.is_active) {
        couponError = `Coupon "${c.code}" is currently inactive.`;
      } else if (!isWithinDateWindow(c.valid_from, c.valid_until, nowMs)) {
        couponError = `Coupon "${c.code}" has expired or is not active yet.`;
      } else if (c.min_cart_amount > 0 && subtotal < c.min_cart_amount) {
        couponError = `Minimum order of ₹${c.min_cart_amount.toFixed(0)} required for "${c.code}".`;
      } else if (c.max_uses_total > 0 && c.used_count >= c.max_uses_total) {
        couponError = `Coupon "${c.code}" has reached its maximum redemption limit.`;
      } else if (
        c.max_uses_per_customer > 0 &&
        (input.customer_user_id || customerRow?.id)
      ) {
        const custUsed = (
          db
            .prepare(
              'SELECT COUNT(*) as cnt FROM coupon_redemptions WHERE coupon_id = ? AND (user_id = ? OR customer_id = ?)'
            )
            .get(c.id, input.customer_user_id ?? -1, customerRow?.id ?? -1) as { cnt: number }
        ).cnt;
        if (custUsed >= c.max_uses_per_customer) {
          couponError = `You have already used coupon "${c.code}".`;
        }
      }

      if (!couponError) {
        // Compute eligible base if restricted to categories
        let eligibleBase = subtotal;
        if (c.applicable_categories.length > 0) {
          const allowed = new Set(c.applicable_categories.map((x) => x.toLowerCase()));
          eligibleBase = round2(
            resolvedLines
              .filter((l) => allowed.has(l.category.toLowerCase()))
              .reduce((s, l) => s + l.line_total, 0)
          );
          if (eligibleBase <= 0) {
            couponError = `Coupon "${c.code}" applies only to ${c.applicable_categories.join(', ')} items.`;
          }
        }

        if (!couponError) {
          if (c.discount_type === 'free_delivery') {
            freeDeliveryByCoupon = true;
            couponRecord = c;
            couponApplied = {
              code: c.code,
              title: c.title,
              discount_type: c.discount_type,
              discount_amount: 0,
            };
            appliedRules.push(`Coupon ${c.code} (Free Delivery)`);
          } else {
            let cAmt =
              c.discount_type === 'percentage'
                ? round2(eligibleBase * (Math.min(c.discount_value, 90) / 100))
                : round2(c.discount_value);
            if (c.max_discount_amount > 0) {
              cAmt = Math.min(cAmt, round2(c.max_discount_amount));
            }
            cAmt = Math.min(cAmt, eligibleBase, subtotal);
            if (!c.stackable && autoDiscount > 0) {
              // Non-stackable coupon replaces bill autoDiscount ONLY if it gives equal or better savings
              if (cAmt >= autoDiscount) {
                autoDiscount = 0;
              } else {
                couponError = `Your active store discount (₹${autoDiscount.toFixed(0)}) already saves more than "${c.code}".`;
              }
            }
            if (!couponError) {
              couponDiscount = round2(cAmt);
              couponRecord = c;
              couponApplied = {
                code: c.code,
                title: c.title,
                discount_type: c.discount_type,
                discount_amount: couponDiscount,
              };
              appliedRules.push(`Coupon ${c.code} (-₹${couponDiscount.toFixed(2)})`);
            }
          }
        }
      }
    }
  }

  const manualPosDiscount =
    input.channel === 'pos' ? Math.max(0, round2(Number(input.discount_amount || 0))) : 0;
  const combinedAuto = round2(autoDiscount + couponDiscount);
  const rawBillDiscount = input.channel === 'pos' ? Math.max(combinedAuto, manualPosDiscount) : combinedAuto;
  const billDiscount = Math.max(0, Math.min(rawBillDiscount, maxDisc, subtotal));

  const taxableBase = Math.max(0, round2(subtotal - billDiscount));
  const taxAmount = settings.tax_enabled
    ? round2(taxableBase * (Number(settings.default_tax_pct || 0) / 100))
    : 0;

  // Dynamic Delivery Calculation (Area override -> GPS distance -> Store default)
  let deliveryCharge = 0;
  let freeDeliveryApplied = false;
  let deliveryDistanceKm: number | null = null;
  let deliveryDistanceMethod: PricingCalculationResult['delivery_distance_method'] =
    input.delivery_type === 'delivery' ? 'store_default' : 'pickup';
  let deliveryBlockedReason = '';

  const minOrderAmount = Number(settings.min_order_amount || 0);
  const minOrderGap =
    input.channel === 'online' && input.delivery_type === 'delivery' && minOrderAmount > 0 && subtotal < minOrderAmount
      ? round2(minOrderAmount - subtotal)
      : 0;

  const freeThreshold = Number(settings.free_delivery_threshold || 0);
  const freeDeliveryRemaining =
    input.delivery_type === 'delivery' && freeThreshold > 0 && taxableBase < freeThreshold
      ? round2(freeThreshold - taxableBase)
      : 0;

  if (input.delivery_type === 'delivery') {
    const qualifiesFreeThreshold = freeThreshold > 0 && taxableBase >= freeThreshold;
    const addrLower = String(input.delivery_address || '').trim().toLowerCase();
    const pinTrim = String(input.delivery_pincode || '').trim();

    // Check area / pincode rule first
    const matchedArea = (settings.area_delivery_charges || []).find((a) => {
      if (!a.enabled) return false;
      const areaMatch = a.area && addrLower.includes(a.area.toLowerCase());
      const pinMatch = a.pincode && (pinTrim === a.pincode || addrLower.includes(a.pincode));
      return Boolean(areaMatch || pinMatch);
    });

    // Calculate distance if coordinates are provided
    const storeLat = Number(settings.store_lat || 11.1782);
    const storeLng = Number(settings.store_lng || 77.1489);
    const maxKm = Number(settings.max_delivery_distance_km || settings.delivery_distance_km || 12);

    if (
      input.delivery_lat !== null &&
      input.delivery_lat !== undefined &&
      input.delivery_lng !== null &&
      input.delivery_lng !== undefined &&
      Number.isFinite(Number(input.delivery_lat)) &&
      Number.isFinite(Number(input.delivery_lng))
    ) {
      const hKm = haversineKm(storeLat, storeLng, Number(input.delivery_lat), Number(input.delivery_lng));
      // Use Google Route distance if provided and within reasonable multiplier of straight-line haversine
      if (
        input.route_distance_km !== null &&
        input.route_distance_km !== undefined &&
        Number.isFinite(Number(input.route_distance_km)) &&
        Number(input.route_distance_km) >= hKm * 0.8 &&
        Number(input.route_distance_km) <= Math.max(hKm * 3, 5)
      ) {
        deliveryDistanceKm = round2(Number(input.route_distance_km));
        deliveryDistanceMethod = 'route_gps';
      } else {
        deliveryDistanceKm = hKm;
        deliveryDistanceMethod = 'haversine_gps';
      }
      if (maxKm > 0 && deliveryDistanceKm > maxKm) {
        deliveryBlockedReason = `Delivery address is ${deliveryDistanceKm} km away, beyond our maximum ${maxKm} km delivery radius. Please choose Store Pickup.`;
      }
    }

    if (qualifiesFreeThreshold || freeDeliveryByOffer || freeDeliveryByCoupon) {
      deliveryCharge = 0;
      freeDeliveryApplied = true;
    } else if (deliveryDistanceKm !== null && Number(settings.delivery_charge_per_km || 0) > 0) {
      const perKm = Number(settings.delivery_charge_per_km || 10);
      const minFee = Number(settings.min_delivery_charge ?? settings.delivery_charge ?? 20);
      const extraFee = Number(settings.additional_delivery_charge || 0);
      const kmFee = round2(deliveryDistanceKm * perKm);
      deliveryCharge = round2(Math.max(minFee, kmFee) + extraFee);
    } else if (matchedArea) {
      const extraFee = Number(settings.additional_delivery_charge || 0);
      deliveryCharge = round2(Number(matchedArea.charge || 0) + extraFee);
      deliveryDistanceMethod = 'area_flat';
    } else {
      const extraFee = Number(settings.additional_delivery_charge || 0);
      deliveryCharge = round2(Number(settings.delivery_charge || 0) + extraFee);
      deliveryDistanceMethod = 'store_default';
    }
  }

  const totalAmount = Math.max(0, round2(taxableBase + taxAmount + deliveryCharge));
  const totalSavings = round2(itemDiscountTotal + billDiscount);

  return {
    subtotal,
    item_discount_total: itemDiscountTotal,
    bill_discount: billDiscount,
    coupon_discount: couponDiscount,
    coupon_applied: couponApplied,
    coupon_error: couponError || undefined,
    applied_rules: appliedRules,
    tax_amount: taxAmount,
    delivery_charge: deliveryCharge,
    free_delivery_applied: freeDeliveryApplied,
    delivery_distance_km: deliveryDistanceKm,
    delivery_distance_method: deliveryDistanceMethod,
    delivery_blocked_reason: deliveryBlockedReason || undefined,
    total_amount: totalAmount,
    total_savings: totalSavings,
    free_delivery_remaining: freeDeliveryRemaining,
    min_order_amount: minOrderAmount,
    min_order_gap: minOrderGap,
    resolvedLines,
    requiredStockByProduct,
    customerRow,
    effectivePricing,
    couponRecord,
  };
}

export interface CheckoutPayload {
  idempotency_key?: string;
  channel: 'pos' | 'online';
  customer_id?: number | null;
  customer_user_id?: number | null;
  customer_name?: string;
  customer_mobile?: string;
  delivery_address?: string;
  delivery_pincode?: string;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  route_distance_km?: number | null;
  delivery_type: 'counter' | 'delivery' | 'pickup';
  delivery_time_slot?: string;
  pricing_mode: PricingTier;
  discount_amount?: number;
  coupon_code?: string;
  payment_method: PaymentMethod;
  payment_reference?: string;
  paid_amount?: number;
  mark_paid_confirmed?: boolean;
  credit_due_date?: string | null;
  notes?: string;
  created_by: string;
  items: CheckoutItemInput[];
}

export function getOrderWithItems(orderId: number): any {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
  if (!order) return null;
  order.items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC').all(orderId);
  return order;
}

export function executeCheckoutTransaction(payload: CheckoutPayload): { order: any; duplicate: boolean } {
  // Prevent duplicate submission via idempotency key
  if (payload.idempotency_key) {
    const existing = db
      .prepare('SELECT id FROM orders WHERE idempotency_key = ?')
      .get(payload.idempotency_key) as { id: number } | undefined;
    if (existing) {
      return { order: getOrderWithItems(existing.id), duplicate: true };
    }
  }

  if (!payload.items || payload.items.length === 0) {
    throw new Error('At least one product or combo is required to create a bill.');
  }

  const settings = getStoreSettings();
  const timestamp = nowIso();

  // Enforce Store Holiday & Delivery Configuration for online customer orders
  if (payload.channel === 'online') {
    if (settings.is_holiday) {
      throw new Error(settings.holiday_note || 'Store is temporarily closed for holiday. Orders will resume soon.');
    }
    if (payload.delivery_type === 'delivery' && !settings.delivery_enabled) {
      throw new Error('Home delivery is currently paused. Please choose Store Pickup or try again later.');
    }
  }

  // Enforce enabled payment methods (cash/paytm/razorpay)
  if (payload.payment_method === 'cash' && !settings.payment_cash_enabled) {
    throw new Error('Cash payment is currently disabled by Store Admin.');
  }
  if (payload.payment_method === 'paytm_upi' && !settings.payment_paytm_enabled) {
    throw new Error('Paytm / UPI payment is currently disabled by Store Admin.');
  }
  if (payload.payment_method === 'razorpay' && !settings.payment_razorpay_enabled) {
    throw new Error('Razorpay payment is currently disabled by Store Admin.');
  }

  const runTx = db.transaction(() => {
    const calc = calculateCartPricing({
      channel: payload.channel,
      customer_id: payload.customer_id,
      customer_user_id: payload.customer_user_id,
      delivery_type: payload.delivery_type,
      delivery_address: payload.delivery_address,
      delivery_pincode: payload.delivery_pincode,
      delivery_lat: payload.delivery_lat,
      delivery_lng: payload.delivery_lng,
      route_distance_km: payload.route_distance_km,
      pricing_mode: payload.pricing_mode,
      discount_amount: payload.discount_amount,
      coupon_code: payload.coupon_code,
      items: payload.items,
    });

    if (payload.coupon_code && String(payload.coupon_code).trim() && calc.coupon_error) {
      throw new Error(calc.coupon_error);
    }

    if (payload.channel === 'online' && payload.delivery_type === 'delivery') {
      if (calc.min_order_gap > 0) {
        throw new Error(
          `Minimum order amount for home delivery is ₹${calc.min_order_amount.toFixed(2)}. Add ₹${calc.min_order_gap.toFixed(2)} more or choose Store Pickup.`
        );
      }
      if (calc.delivery_blocked_reason) {
        throw new Error(calc.delivery_blocked_reason);
      }
    }

    // Verify sufficient stock for EVERY product before deducting anything (atomic guard)
    const productRows = new Map<number, any>();
    for (const [productId, neededQty] of calc.requiredStockByProduct.entries()) {
      const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as any;
      if (!prod) throw new Error(`Product #${productId} missing during stock check.`);
      const available = Number(prod.stock_quantity || 0);
      if (available + 0.0001 < neededQty) {
        throw new Error(
          `Insufficient stock for "${prod.english_name}". Available: ${available} ${prod.unit}, Required: ${neededQty} ${prod.unit}.`
        );
      }
      productRows.set(productId, prod);
    }

    const {
      resolvedLines,
      requiredStockByProduct,
      customerRow,
      effectivePricing,
      subtotal,
      bill_discount: billDiscount,
      applied_rules: appliedRules,
      tax_amount: taxAmount,
      delivery_charge: deliveryCharge,
      delivery_distance_km: deliveryDistanceKm,
      total_amount: totalAmount,
      couponRecord,
    } = calc;

    const costTotal = round2(resolvedLines.reduce((sum, l) => sum + l.buying_price * l.quantity, 0));

    // Determine secure payment status (NEVER auto-confirm customer online payments!)
    let paymentStatus: PaymentStatus = 'Pending';
    let paidAmount = 0;
    let creditAmount = 0;

    if (payload.channel === 'pos') {
      if (payload.payment_method === 'cash') {
        paymentStatus = payload.mark_paid_confirmed === false ? 'Pending' : 'Paid';
        paidAmount = paymentStatus === 'Paid' ? totalAmount : 0;
      } else if (payload.payment_method === 'paytm_upi') {
        if (payload.mark_paid_confirmed && (!settings.payment_verification_required_for_upi || payload.payment_reference)) {
          paymentStatus = 'Paid';
          paidAmount = totalAmount;
        } else {
          paymentStatus = 'Verification Required';
          paidAmount = 0;
        }
      } else if (payload.payment_method === 'credit') {
        if (!customerRow) {
          throw new Error('Please select or add a customer before billing on credit.');
        }
        paymentStatus = 'Pending';
        paidAmount = Math.max(0, Math.min(round2(Number(payload.paid_amount || 0)), totalAmount));
        creditAmount = round2(totalAmount - paidAmount);
        if (creditAmount === 0) paymentStatus = 'Paid';
      } else if (payload.payment_method === 'split') {
        if (!customerRow && Number(payload.paid_amount || 0) < totalAmount) {
          throw new Error('Customer must be selected when leaving a credit balance.');
        }
        paidAmount = Math.max(0, Math.min(round2(Number(payload.paid_amount || 0)), totalAmount));
        creditAmount = round2(totalAmount - paidAmount);
        paymentStatus = creditAmount === 0 ? 'Paid' : 'Pending';
      } else {
        paymentStatus = 'Verification Required';
        paidAmount = 0;
      }
    } else {
      if (payload.payment_method === 'paytm_upi') {
        paymentStatus = payload.payment_reference ? 'Verification Required' : 'Pending';
      } else if (payload.payment_method === 'razorpay') {
        paymentStatus = 'Pending';
      } else {
        paymentStatus = 'Pending';
      }
      paidAmount = 0;
      creditAmount = 0;
    }

    const orderStatus =
      payload.channel === 'pos' && payload.delivery_type === 'counter' ? 'Delivered' : 'Order Placed';

    const invoiceNumber = generateInvoiceNumber();

    const insertOrder = db.prepare(`
      INSERT INTO orders (
        invoice_number, idempotency_key, channel, customer_id, customer_user_id,
        customer_name, customer_mobile, delivery_address, delivery_lat, delivery_lng,
        delivery_type, delivery_time_slot, pricing_mode, subtotal, discount_amount, discount_details_json, tax_amount,
        delivery_charge, delivery_distance_km, coupon_code, total_amount, cost_total, paid_amount, credit_amount,
        payment_method, payment_status, payment_reference, order_status,
        notes, created_by, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?
      )
    `);

    const orderRes = insertOrder.run(
      invoiceNumber,
      payload.idempotency_key || null,
      payload.channel,
      customerRow?.id ?? null,
      payload.customer_user_id ?? customerRow?.user_id ?? null,
      (payload.customer_name || customerRow?.full_name || 'Walk-in Customer').trim(),
      (payload.customer_mobile || customerRow?.mobile || '').trim(),
      (payload.delivery_address || customerRow?.address || '').trim(),
      payload.delivery_lat ?? null,
      payload.delivery_lng ?? null,
      payload.delivery_type,
      (payload.delivery_time_slot || '').trim(),
      effectivePricing,
      subtotal,
      billDiscount,
      appliedRules.length > 0 ? JSON.stringify(appliedRules) : '',
      taxAmount,
      deliveryCharge,
      deliveryDistanceKm,
      couponRecord ? couponRecord.code : '',
      totalAmount,
      costTotal,
      paidAmount,
      creditAmount,
      payload.payment_method,
      paymentStatus,
      (payload.payment_reference || '').trim(),
      orderStatus,
      (payload.notes || '').trim(),
      payload.created_by,
      timestamp,
      timestamp
    );

    const orderId = Number(orderRes.lastInsertRowid);

    // Record coupon redemption atomically
    if (couponRecord) {
      db.prepare(
        `INSERT INTO coupon_redemptions (coupon_id, order_id, user_id, customer_id, discount_amount, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        couponRecord.id,
        orderId,
        payload.customer_user_id ?? customerRow?.user_id ?? null,
        customerRow?.id ?? null,
        calc.coupon_discount,
        timestamp
      );
      db.prepare('UPDATE coupons SET used_count = used_count + 1, updated_at = ? WHERE id = ?').run(
        timestamp,
        couponRecord.id
      );
    }

    const insertItem = db.prepare(`
      INSERT INTO order_items (
        order_id, item_type, product_id, combo_id, name, tamil_name,
        unit, quantity, unit_price, buying_price, discount_amount, line_total, weight_label
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const line of resolvedLines) {
      insertItem.run(
        orderId,
        line.item_type,
        line.product_id,
        line.combo_id,
        line.name,
        line.tamil_name,
        line.unit,
        line.quantity,
        line.unit_price,
        line.buying_price,
        line.discount_amount,
        line.line_total,
        line.weight_label
      );
    }

    // Deduct stock atomically and log stock_adjustments + low stock alerts
    const updateStock = db.prepare('UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?');
    const insertAdj = db.prepare(`
      INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const [productId, neededQty] of requiredStockByProduct.entries()) {
      const prod = productRows.get(productId);
      const prevQty = Number(prod.stock_quantity || 0);
      const nextQty = Math.max(0, round4(prevQty - neededQty));
      updateStock.run(nextQty, timestamp, productId);
      insertAdj.run(
        productId,
        prod.english_name,
        -neededQty,
        prevQty,
        nextQty,
        payload.channel === 'pos' ? 'POS Sale' : 'Online Order',
        'order',
        invoiceNumber,
        payload.created_by,
        timestamp
      );

      if (nextQty <= Number(prod.low_stock_threshold || 5)) {
        createNotification({
          event_type: 'low_stock',
          title: nextQty === 0 ? `Out of stock: ${prod.english_name}` : `Low stock: ${prod.english_name}`,
          message: `Remaining quantity is ${nextQty} ${prod.unit} (threshold: ${prod.low_stock_threshold}).`,
          voice_text: `Low stock alert. ${prod.english_name} has ${nextQty} ${prod.unit} remaining.`,
          target_role: 'admin',
          reference_id: String(productId),
        });
      }
    }

    const providerLabel =
      payload.payment_method === 'paytm_upi'
        ? 'paytm'
        : payload.payment_method === 'razorpay'
        ? 'razorpay'
        : payload.payment_method === 'credit'
        ? 'credit'
        : 'cash';

    db.prepare(`
      INSERT INTO payments (
        order_id, invoice_number, customer_id, customer_name, source_type, source_id,
        provider, amount, status, transaction_ref, verified_by, verified_at, notes, created_at
      ) VALUES (?, ?, ?, ?, 'order', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      invoiceNumber,
      customerRow?.id ?? null,
      (payload.customer_name || customerRow?.full_name || 'Walk-in Customer').trim(),
      orderId,
      providerLabel,
      paidAmount > 0 ? paidAmount : totalAmount,
      paymentStatus,
      (payload.payment_reference || '').trim(),
      paymentStatus === 'Paid' ? payload.created_by : '',
      paymentStatus === 'Paid' ? timestamp : null,
      payload.channel === 'pos' ? 'POS Counter Bill' : 'Customer Online Order',
      timestamp
    );

    if (customerRow && creditAmount > 0) {
      const nextBal = round2(Number(customerRow.outstanding_balance || 0) + creditAmount);
      db.prepare(
        'UPDATE customers SET outstanding_balance = ?, credit_due_date = COALESCE(?, credit_due_date), updated_at = ? WHERE id = ?'
      ).run(nextBal, payload.credit_due_date || null, timestamp, customerRow.id);

      db.prepare(`
        INSERT INTO customer_ledger (
          customer_id, entry_type, amount, balance_after, payment_method, reference_no, due_date, notes, recorded_by, created_at
        ) VALUES (?, 'credit_charge', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        customerRow.id,
        creditAmount,
        nextBal,
        payload.payment_method,
        invoiceNumber,
        payload.credit_due_date || null,
        `Invoice ${invoiceNumber} (Total ₹${totalAmount}, Paid ₹${paidAmount})`,
        payload.created_by,
        timestamp
      );
    }

    if (payload.channel === 'online') {
      createNotification({
        event_type: 'new_order',
        title: `New customer order ${invoiceNumber}`,
        message: `${payload.customer_name || 'Customer'} ordered ₹${totalAmount.toFixed(2)} (${payload.delivery_type}).`,
        voice_text: 'New customer order received.',
        target_role: 'admin',
        reference_id: String(orderId),
      });
    }
    if (paymentStatus === 'Verification Required') {
      createNotification({
        event_type: 'payment_verification',
        title: `Payment verification required (${invoiceNumber})`,
        message: `Verify ₹${totalAmount.toFixed(2)} via Paytm/UPI. Ref: ${payload.payment_reference || 'Not provided'}.`,
        voice_text: 'Payment verification required.',
        target_role: 'admin',
        reference_id: String(orderId),
      });
    } else if (paymentStatus === 'Paid' && payload.channel === 'online') {
      createNotification({
        event_type: 'payment_received',
        title: `Payment received (${invoiceNumber})`,
        message: `₹${totalAmount.toFixed(2)} confirmed.`,
        voice_text: 'Payment received.',
        target_role: 'admin',
        reference_id: String(orderId),
      });
    }

    return getOrderWithItems(orderId);
  });

  const order = runTx();
  return { order, duplicate: false };
}
