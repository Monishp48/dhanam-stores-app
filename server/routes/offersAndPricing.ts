import type { Express, Response } from 'express';
import { z } from 'zod';
import { db, getStoreSettings, nowIso } from '../db.ts';
import {
  logAudit,
  requireAnyStaffPermission,
  requireAuth,
  type AuthenticatedRequest,
} from '../auth.ts';
import {
  calculateCartPricing,
  isWithinDateWindow,
  round2,
  serializeCoupon,
  serializeStoreOffer,
} from '../helpers.ts';
import { attachVariantsToProducts } from './variants.ts';

function slugifyOffer(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${base || 'offer'}-${Date.now().toString(36).slice(-4)}`;
}

const offerSchema = z.object({
  title: z.string().min(2).max(140),
  offer_kind: z.enum([
    'festival',
    'category',
    'bogo',
    'min_cart',
    'first_order',
    'free_delivery',
    'flash_deal',
  ]),
  festival_name: z.string().max(80).optional().default(''),
  description: z.string().max(400).optional().default(''),
  banner_text: z.string().max(240).optional().default(''),
  discount_type: z.enum(['percentage', 'flat', 'free_delivery', 'bogo']).default('percentage'),
  discount_value: z.number().min(0).default(0),
  buy_qty: z.number().int().min(1).optional().default(1),
  get_qty: z.number().int().min(0).optional().default(0),
  min_cart_amount: z.number().min(0).optional().default(0),
  max_discount_amount: z.number().min(0).optional().default(0),
  target_category: z.string().max(80).optional().default(''),
  target_product_ids: z.array(z.number().int().positive()).optional().default([]),
  start_at: z.string().nullable().optional(),
  end_at: z.string().nullable().optional(),
  is_active: z.boolean().optional().default(true),
  is_featured: z.boolean().optional().default(false),
  stackable: z.boolean().optional().default(false),
});

const couponSchema = z.object({
  code: z
    .string()
    .min(3)
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'Coupon code may only contain letters, numbers, hyphens, or underscores.'),
  title: z.string().min(2).max(140),
  description: z.string().max(300).optional().default(''),
  discount_type: z.enum(['percentage', 'flat', 'free_delivery']).default('percentage'),
  discount_value: z.number().min(0).default(0),
  min_cart_amount: z.number().min(0).optional().default(0),
  max_discount_amount: z.number().min(0).optional().default(0),
  max_uses_total: z.number().int().min(0).optional().default(0),
  max_uses_per_customer: z.number().int().min(0).optional().default(1),
  valid_from: z.string().nullable().optional(),
  valid_until: z.string().nullable().optional(),
  is_active: z.boolean().optional().default(true),
  stackable: z.boolean().optional().default(false),
  applicable_categories: z.array(z.string().max(80)).optional().default([]),
});

export function registerOffersAndPricingRoutes(app: Express): void {
  // =========================================================================
  // LIVE CART / POS PRICING CALCULATOR (SINGLE BACKEND SOURCE OF TRUTH)
  // =========================================================================
  app.post('/api/pricing/calculate', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const channel = req.user!.role === 'customer' ? 'online' : req.body.channel === 'pos' ? 'pos' : 'online';
      const items = Array.isArray(req.body.items) ? req.body.items : [];
      if (items.length === 0) {
        res.json({
          subtotal: 0,
          item_discount_total: 0,
          bill_discount: 0,
          coupon_discount: 0,
          coupon_applied: null,
          applied_rules: [],
          tax_amount: 0,
          delivery_charge: 0,
          free_delivery_applied: false,
          delivery_distance_km: null,
          delivery_distance_method: 'pickup',
          total_amount: 0,
          total_savings: 0,
          free_delivery_remaining: 0,
          min_order_amount: getStoreSettings().min_order_amount || 0,
          min_order_gap: 0,
        });
        return;
      }

      const calc = calculateCartPricing({
        channel,
        customer_id: req.user!.role === 'customer' ? null : req.body.customer_id ? Number(req.body.customer_id) : null,
        customer_user_id: req.user!.role === 'customer' ? req.user!.id : req.body.customer_user_id ? Number(req.body.customer_user_id) : null,
        delivery_type: ['counter', 'delivery', 'pickup'].includes(req.body.delivery_type)
          ? req.body.delivery_type
          : 'delivery',
        delivery_address: req.body.delivery_address ? String(req.body.delivery_address) : req.user!.address,
        delivery_pincode: req.body.delivery_pincode ? String(req.body.delivery_pincode) : '',
        delivery_lat:
          req.body.delivery_lat !== undefined && req.body.delivery_lat !== null
            ? Number(req.body.delivery_lat)
            : req.user!.latitude,
        delivery_lng:
          req.body.delivery_lng !== undefined && req.body.delivery_lng !== null
            ? Number(req.body.delivery_lng)
            : req.user!.longitude,
        route_distance_km:
          req.body.route_distance_km !== undefined && req.body.route_distance_km !== null
            ? Number(req.body.route_distance_km)
            : null,
        pricing_mode: ['retail', 'wholesale', 'special'].includes(req.body.pricing_mode)
          ? req.body.pricing_mode
          : req.user!.pricing_tier || 'retail',
        discount_amount:
          channel === 'pos' && (req.user!.role === 'admin' || req.user!.permissions.applyDiscounts)
            ? Number(req.body.discount_amount || 0)
            : 0,
        coupon_code: req.body.coupon_code ? String(req.body.coupon_code) : '',
        items,
      });

      const {
        resolvedLines: _rl,
        requiredStockByProduct: _rs,
        requiredStockByVariant: _rv,
        customerRow: _cr,
        effectivePricing: _ep,
        couponRecord: _rec,
        ...publicPricing
      } = calc;
      res.json(publicPricing);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not calculate order pricing.' });
    }
  });

  // =========================================================================
  // PUBLIC STOREFRONT CATALOGUE FOR HOMEPAGE `/` (READ-ONLY, NON-SENSITIVE)
  // =========================================================================
  app.get('/api/storefront/public', (_req, res: Response) => {
    const nowMs = Date.now();
    const rawProducts = db
      .prepare('SELECT * FROM products WHERE is_active = 1 AND is_visible = 1 ORDER BY is_quick_item DESC, english_name ASC')
      .all() as any[];

    const products = attachVariantsToProducts(rawProducts, true);

    const rawCombos = db
      .prepare('SELECT * FROM combos WHERE is_active = 1 ORDER BY id DESC')
      .all() as any[];
    const combos = rawCombos.map((c) => {
      const rows = db
        .prepare(
          `SELECT ci.id, ci.product_id, ci.quantity, p.english_name, p.tamil_name, p.unit, p.stock_quantity, p.selling_price
           FROM combo_items ci
           JOIN products p ON p.id = ci.product_id
           WHERE ci.combo_id = ?`
        )
        .all(c.id) as any[];
      const regularTotal = rows.reduce((s, r) => s + Number(r.selling_price || 0) * Number(r.quantity || 0), 0);
      const minAvail = rows.length
        ? Math.min(...rows.map((r) => Math.floor(Number(r.stock_quantity || 0) / Math.max(0.001, Number(r.quantity || 1)))))
        : 0;
      return {
        id: c.id,
        name: c.name,
        tamil_name: c.tamil_name,
        image_url: c.image_url,
        description: c.description,
        selling_price: Number(c.selling_price),
        discount_amount: Number(c.discount_amount || Math.max(0, regularTotal - Number(c.selling_price))),
        is_active: c.is_active,
        available_stock: Math.max(0, minAvail),
        regular_total: round2(regularTotal),
        cost_total: 0,
        items: rows,
        created_at: c.created_at,
      };
    });

    const offers = (db.prepare('SELECT * FROM store_offers WHERE is_active = 1 ORDER BY is_featured DESC, id DESC').all() as any[])
      .map(serializeStoreOffer)
      .filter((o) => isWithinDateWindow(o.start_at, o.end_at, nowMs));

    const coupons = (db.prepare('SELECT * FROM coupons WHERE is_active = 1 ORDER BY id DESC').all() as any[])
      .map(serializeCoupon)
      .filter((c) => {
        if (!isWithinDateWindow(c.valid_from, c.valid_until, nowMs)) return false;
        if (c.max_uses_total > 0 && c.used_count >= c.max_uses_total) return false;
        return true;
      });

    const bestSellerIds = (
      db
        .prepare(
          `SELECT oi.product_id, SUM(oi.quantity) as sold_qty
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           WHERE o.order_status != 'Cancelled' AND oi.item_type = 'product' AND oi.product_id IS NOT NULL
           GROUP BY oi.product_id
           ORDER BY sold_qty DESC
           LIMIT 12`
        )
        .all() as Array<{ product_id: number; sold_qty: number }>
    ).map((r) => r.product_id);

    res.json({
      products,
      combos,
      offers,
      coupons,
      best_seller_ids: bestSellerIds,
    });
  });

  // =========================================================================
  // CUSTOMER STOREFRONT OFFERS, FESTIVALS, COUPONS & QUICK REORDER
  // =========================================================================
  app.get('/api/storefront/offers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const nowMs = Date.now();
    const offers = (db.prepare('SELECT * FROM store_offers WHERE is_active = 1 ORDER BY is_featured DESC, id DESC').all() as any[])
      .map(serializeStoreOffer)
      .filter((o) => isWithinDateWindow(o.start_at, o.end_at, nowMs));

    const coupons = (db.prepare('SELECT * FROM coupons WHERE is_active = 1 ORDER BY id DESC').all() as any[])
      .map(serializeCoupon)
      .filter((c) => {
        if (!isWithinDateWindow(c.valid_from, c.valid_until, nowMs)) return false;
        if (c.max_uses_total > 0 && c.used_count >= c.max_uses_total) return false;
        return true;
      });

    // Best sellers by recent order item volume
    const bestSellerIds = (
      db
        .prepare(
          `SELECT oi.product_id, SUM(oi.quantity) as sold_qty
           FROM order_items oi
           JOIN orders o ON o.id = oi.order_id
           WHERE o.order_status != 'Cancelled' AND oi.item_type = 'product' AND oi.product_id IS NOT NULL
           GROUP BY oi.product_id
           ORDER BY sold_qty DESC
           LIMIT 12`
        )
        .all() as Array<{ product_id: number; sold_qty: number }>
    ).map((r) => r.product_id);

    let frequentIds: number[] = [];
    if (req.user!.role === 'customer') {
      frequentIds = (
        db
          .prepare(
            `SELECT oi.product_id, SUM(oi.quantity) as qty
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             WHERE o.customer_user_id = ? AND o.order_status != 'Cancelled' AND oi.item_type = 'product' AND oi.product_id IS NOT NULL
             GROUP BY oi.product_id
             ORDER BY qty DESC
             LIMIT 10`
          )
          .all(req.user!.id) as Array<{ product_id: number }>
      ).map((r) => r.product_id);
    }

    res.json({
      offers,
      coupons,
      best_seller_ids: bestSellerIds,
      frequent_product_ids: frequentIds,
    });
  });

  // =========================================================================
  // ADMIN / PERMITTED STAFF OFFERS CRUD
  // =========================================================================
  app.get(
    '/api/offers',
    requireAuth,
    requireAnyStaffPermission('manageProducts', 'accessSettings', 'applyDiscounts'),
    (_req: AuthenticatedRequest, res: Response) => {
      const rows = db.prepare('SELECT * FROM store_offers ORDER BY id DESC').all() as any[];
      res.json({ offers: rows.map(serializeStoreOffer) });
    }
  );

  app.post(
    '/api/offers',
    requireAuth,
    requireAnyStaffPermission('manageProducts', 'accessSettings'),
    (req: AuthenticatedRequest, res: Response) => {
      const parsed = offerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid offer details.' });
        return;
      }
      const d = parsed.data;
      const ts = nowIso();
      const slug = slugifyOffer(d.title);

      const ins = db
        .prepare(
          `INSERT INTO store_offers (
            title, slug, offer_kind, festival_name, description, banner_text,
            discount_type, discount_value, buy_qty, get_qty, min_cart_amount, max_discount_amount,
            target_category, target_product_ids_json, start_at, end_at, is_active, is_featured, stackable,
            created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.title.trim(),
          slug,
          d.offer_kind,
          d.festival_name.trim(),
          d.description.trim(),
          d.banner_text.trim(),
          d.discount_type,
          round2(d.discount_value),
          d.buy_qty,
          d.get_qty,
          round2(d.min_cart_amount),
          round2(d.max_discount_amount),
          d.target_category.trim(),
          JSON.stringify(d.target_product_ids),
          d.start_at || null,
          d.end_at || null,
          d.is_active ? 1 : 0,
          d.is_featured ? 1 : 0,
          d.stackable ? 1 : 0,
          req.user!.full_name,
          ts,
          ts
        );

      const offer = serializeStoreOffer(db.prepare('SELECT * FROM store_offers WHERE id = ?').get(ins.lastInsertRowid));
      logAudit(req, 'create_offer', 'store_offer', offer.id, { title: offer.title, kind: offer.offer_kind });
      res.status(201).json({ offer });
    }
  );

  app.put(
    '/api/offers/:id',
    requireAuth,
    requireAnyStaffPermission('manageProducts', 'accessSettings'),
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM store_offers WHERE id = ?').get(id) as any;
      if (!existing) {
        res.status(404).json({ error: 'Offer not found.' });
        return;
      }
      const parsed = offerSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid offer update.' });
        return;
      }
      const d = parsed.data;
      const ts = nowIso();
      db.prepare(
        `UPDATE store_offers SET
          title = ?, offer_kind = ?, festival_name = ?, description = ?, banner_text = ?,
          discount_type = ?, discount_value = ?, buy_qty = ?, get_qty = ?, min_cart_amount = ?, max_discount_amount = ?,
          target_category = ?, target_product_ids_json = ?, start_at = ?, end_at = ?,
          is_active = ?, is_featured = ?, stackable = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        d.title?.trim() ?? existing.title,
        d.offer_kind ?? existing.offer_kind,
        d.festival_name !== undefined ? d.festival_name.trim() : existing.festival_name,
        d.description !== undefined ? d.description.trim() : existing.description,
        d.banner_text !== undefined ? d.banner_text.trim() : existing.banner_text,
        d.discount_type ?? existing.discount_type,
        d.discount_value !== undefined ? round2(d.discount_value) : existing.discount_value,
        d.buy_qty ?? existing.buy_qty,
        d.get_qty ?? existing.get_qty,
        d.min_cart_amount !== undefined ? round2(d.min_cart_amount) : existing.min_cart_amount,
        d.max_discount_amount !== undefined ? round2(d.max_discount_amount) : existing.max_discount_amount,
        d.target_category !== undefined ? d.target_category.trim() : existing.target_category,
        d.target_product_ids !== undefined ? JSON.stringify(d.target_product_ids) : existing.target_product_ids_json,
        d.start_at !== undefined ? d.start_at : existing.start_at,
        d.end_at !== undefined ? d.end_at : existing.end_at,
        d.is_active !== undefined ? (d.is_active ? 1 : 0) : existing.is_active,
        d.is_featured !== undefined ? (d.is_featured ? 1 : 0) : existing.is_featured,
        d.stackable !== undefined ? (d.stackable ? 1 : 0) : existing.stackable,
        ts,
        id
      );
      const offer = serializeStoreOffer(db.prepare('SELECT * FROM store_offers WHERE id = ?').get(id));
      logAudit(req, 'update_offer', 'store_offer', id, { is_active: offer.is_active });
      res.json({ offer });
    }
  );

  app.delete(
    '/api/offers/:id',
    requireAuth,
    requireAnyStaffPermission('manageProducts', 'accessSettings'),
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      db.prepare('DELETE FROM store_offers WHERE id = ?').run(id);
      logAudit(req, 'delete_offer', 'store_offer', id);
      res.json({ deleted: true });
    }
  );

  // =========================================================================
  // ADMIN / PERMITTED STAFF COUPONS CRUD
  // =========================================================================
  app.get(
    '/api/coupons',
    requireAuth,
    requireAnyStaffPermission('manageProducts', 'accessSettings', 'applyDiscounts'),
    (_req: AuthenticatedRequest, res: Response) => {
      const rows = db.prepare('SELECT * FROM coupons ORDER BY id DESC').all() as any[];
      res.json({ coupons: rows.map(serializeCoupon) });
    }
  );

  app.post(
    '/api/coupons',
    requireAuth,
    requireAnyStaffPermission('manageProducts', 'accessSettings'),
    (req: AuthenticatedRequest, res: Response) => {
      const parsed = couponSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon details.' });
        return;
      }
      const d = parsed.data;
      const code = d.code.trim().toUpperCase();
      const dup = db.prepare('SELECT id FROM coupons WHERE UPPER(code) = ?').get(code);
      if (dup) {
        res.status(409).json({ error: `Coupon code "${code}" already exists.` });
        return;
      }
      const ts = nowIso();
      const ins = db
        .prepare(
          `INSERT INTO coupons (
            code, title, description, discount_type, discount_value, min_cart_amount, max_discount_amount,
            max_uses_total, max_uses_per_customer, used_count, valid_from, valid_until,
            is_active, stackable, applicable_categories_json, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code,
          d.title.trim(),
          d.description.trim(),
          d.discount_type,
          round2(d.discount_value),
          round2(d.min_cart_amount),
          round2(d.max_discount_amount),
          d.max_uses_total,
          d.max_uses_per_customer,
          d.valid_from || null,
          d.valid_until || null,
          d.is_active ? 1 : 0,
          d.stackable ? 1 : 0,
          JSON.stringify(d.applicable_categories),
          req.user!.full_name,
          ts,
          ts
        );
      const coupon = serializeCoupon(db.prepare('SELECT * FROM coupons WHERE id = ?').get(ins.lastInsertRowid));
      logAudit(req, 'create_coupon', 'coupon', coupon.id, { code });
      res.status(201).json({ coupon });
    }
  );

  app.put(
    '/api/coupons/:id',
    requireAuth,
    requireAnyStaffPermission('manageProducts', 'accessSettings'),
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM coupons WHERE id = ?').get(id) as any;
      if (!existing) {
        res.status(404).json({ error: 'Coupon not found.' });
        return;
      }
      const parsed = couponSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon update.' });
        return;
      }
      const d = parsed.data;
      const nextCode = d.code ? d.code.trim().toUpperCase() : existing.code;
      const dup = db.prepare('SELECT id FROM coupons WHERE UPPER(code) = ? AND id != ?').get(nextCode, id);
      if (dup) {
        res.status(409).json({ error: `Coupon code "${nextCode}" is already used by another rule.` });
        return;
      }
      const ts = nowIso();
      db.prepare(
        `UPDATE coupons SET
          code = ?, title = ?, description = ?, discount_type = ?, discount_value = ?,
          min_cart_amount = ?, max_discount_amount = ?, max_uses_total = ?, max_uses_per_customer = ?,
          valid_from = ?, valid_until = ?, is_active = ?, stackable = ?, applicable_categories_json = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        nextCode,
        d.title?.trim() ?? existing.title,
        d.description !== undefined ? d.description.trim() : existing.description,
        d.discount_type ?? existing.discount_type,
        d.discount_value !== undefined ? round2(d.discount_value) : existing.discount_value,
        d.min_cart_amount !== undefined ? round2(d.min_cart_amount) : existing.min_cart_amount,
        d.max_discount_amount !== undefined ? round2(d.max_discount_amount) : existing.max_discount_amount,
        d.max_uses_total ?? existing.max_uses_total,
        d.max_uses_per_customer ?? existing.max_uses_per_customer,
        d.valid_from !== undefined ? d.valid_from : existing.valid_from,
        d.valid_until !== undefined ? d.valid_until : existing.valid_until,
        d.is_active !== undefined ? (d.is_active ? 1 : 0) : existing.is_active,
        d.stackable !== undefined ? (d.stackable ? 1 : 0) : existing.stackable,
        d.applicable_categories !== undefined
          ? JSON.stringify(d.applicable_categories)
          : existing.applicable_categories_json,
        ts,
        id
      );
      const coupon = serializeCoupon(db.prepare('SELECT * FROM coupons WHERE id = ?').get(id));
      logAudit(req, 'update_coupon', 'coupon', id, { code: coupon.code, is_active: coupon.is_active });
      res.json({ coupon });
    }
  );

  app.delete(
    '/api/coupons/:id',
    requireAuth,
    requireAnyStaffPermission('manageProducts', 'accessSettings'),
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
      logAudit(req, 'delete_coupon', 'coupon', id);
      res.json({ deleted: true });
    }
  );

  // =========================================================================
  // REAL WHATSAPP BUSINESS CLOUD API VERIFICATION & ORDER NOTIFICATION
  // (HONEST STATUS WHEN UNCONFIGURED — NEVER SIMULATED)
  // =========================================================================
  app.post(
    '/api/integrations/whatsapp/test',
    requireAuth,
    requireAnyStaffPermission('accessSettings', 'orderManagement'),
    async (req: AuthenticatedRequest, res: Response) => {
      const settings = getStoreSettings();
      const token = process.env.WHATSAPP_ACCESS_TOKEN || '';
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
      const targetRaw = String(req.body?.to_number || settings.whatsapp_number || settings.phone || '').replace(/\D/g, '');
      const toNumber = targetRaw.length === 10 ? `91${targetRaw}` : targetRaw;

      if (!token || !phoneNumberId) {
        res.status(422).json({
          configured: false,
          sent: false,
          wa_me_fallback: `https://wa.me/${toNumber || '919944491416'}`,
          error:
            'Automated WhatsApp Cloud API delivery requires WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in server environment secrets. Customer Click-to-Chat (wa.me) links work immediately with no extra credentials.',
        });
        return;
      }

      if (!toNumber || toNumber.length < 10) {
        res.status(400).json({ error: 'Enter a valid recipient WhatsApp mobile number.' });
        return;
      }

      try {
        const resp = await fetch(`https://graph.facebook.com/v19.0/${encodeURIComponent(phoneNumberId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: toNumber,
            type: 'text',
            text: {
              preview_url: false,
              body:
                String(req.body?.message || '').trim() ||
                `${settings.store_name}: WhatsApp Cloud API verification successful.`,
            },
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          res.status(resp.status).json({
            configured: true,
            sent: false,
            error: data?.error?.message || `Meta WhatsApp API returned HTTP ${resp.status}.`,
          });
          return;
        }
        logAudit(req, 'whatsapp_test_sent', 'integration', toNumber, { message_id: data?.messages?.[0]?.id || '' });
        res.json({ configured: true, sent: true, response: data });
      } catch (err: any) {
        res.status(502).json({
          configured: true,
          sent: false,
          error: err.message || 'Could not reach Meta WhatsApp Cloud API.',
        });
      }
    }
  );
}
