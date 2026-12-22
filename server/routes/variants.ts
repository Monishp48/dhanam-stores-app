import type { Express, Response } from 'express';
import { z } from 'zod';
import { db, nowIso, syncParentFromVariants } from '../db.ts';
import { logAudit, requireAuth, requireStaffPermission, type AuthenticatedRequest } from '../auth.ts';

function sanitizeVariant(row: any, hideFinancials: boolean) {
  if (!row) return row;
  if (hideFinancials) {
    const { purchase_price: _pp, ...pub } = row;
    return pub;
  }
  return row;
}

export function attachVariantsToProducts(rows: any[], hideFinancials: boolean): any[] {
  if (!rows || rows.length === 0) return [];
  const allVariants = db
    .prepare('SELECT * FROM product_variants WHERE is_active = 1 ORDER BY is_default DESC, COALESCE(size_value, 999999) ASC, id ASC')
    .all() as any[];

  const byProduct = new Map<number, any[]>();
  for (const v of allVariants) {
    const list = byProduct.get(Number(v.product_id)) || [];
    list.push(sanitizeVariant(v, hideFinancials));
    byProduct.set(Number(v.product_id), list);
  }

  return rows.map((p) => {
    const base = hideFinancials
      ? (({ buying_price: _bp, supplier_id: _sid, supplier_name: _sn, ...pub }) => pub)(p)
      : p;
    return {
      ...base,
      variants: byProduct.get(Number(p.id)) || [],
    };
  });
}

function findBarcodeConflict(
  barcode: string,
  excludeVariantId?: number | null,
  excludeProductId?: number | null
): { type: 'variant' | 'product'; name: string; code: string } | null {
  const clean = barcode.trim();
  if (!clean) return null;

  const vMatch = db
    .prepare(
      `SELECT pv.id, pv.label, pv.variant_code, p.english_name
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       WHERE LOWER(pv.barcode) = LOWER(?) AND pv.is_active = 1 AND pv.id != ?
       LIMIT 1`
    )
    .get(clean, excludeVariantId ?? -1) as any;
  if (vMatch) {
    return {
      type: 'variant',
      name: `${vMatch.english_name} (${vMatch.label})`,
      code: vMatch.variant_code,
    };
  }

  const pMatch = db
    .prepare(
      `SELECT id, english_name, product_code
       FROM products
       WHERE LOWER(barcode) = LOWER(?) AND is_active = 1 AND id != ?
       LIMIT 1`
    )
    .get(clean, excludeProductId ?? -1) as any;
  if (pMatch) {
    return {
      type: 'product',
      name: pMatch.english_name,
      code: pMatch.product_code,
    };
  }

  return null;
}

const nullablePrice = z.union([z.number().min(0), z.null()]).optional();

const variantCreateSchema = z.object({
  label: z.string().min(1).max(80),
  unit: z.string().min(1).max(24).default('pcs'),
  size_value: z.number().nullable().optional(),
  sku: z.string().max(80).optional().default(''),
  barcode: z.string().max(80).nullable().optional(),
  barcode_format: z.enum(['CODE128', 'EAN13']).optional().default('CODE128'),
  mrp: nullablePrice,
  selling_price: nullablePrice,
  purchase_price: nullablePrice,
  wholesale_price: nullablePrice,
  stock_quantity: z.number().min(0).optional().default(0),
  low_stock_threshold: z.number().min(0).optional().default(5),
  is_default: z.boolean().optional().default(false),
});

export function registerVariantRoutes(app: Express): void {
  // Fetch all variants for a single parent product
  app.get('/api/products/:id/variants', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const productId = Number(req.params.id);
    const product = db.prepare('SELECT id, english_name FROM products WHERE id = ?').get(productId) as any;
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const hideFinancials =
      req.user!.role === 'customer' ||
      req.user!.role === 'delivery' ||
      (req.user!.role === 'staff' && !req.user!.permissions.financialAccess);
    const rows = db
      .prepare('SELECT * FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY is_default DESC, COALESCE(size_value, 999999) ASC, id ASC')
      .all(productId) as any[];
    res.json({ variants: rows.map((r) => sanitizeVariant(r, hideFinancials)) });
  });

  // Lookup product + exact variant by scanned barcode (Brontix X2 / Camera / Manual)
  app.get('/api/barcode/lookup/:code', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const code = String(req.params.code || '').trim();
    if (!code) {
      res.status(400).json({ error: 'Barcode is required.' });
      return;
    }
    const hideFinancials =
      req.user!.role === 'customer' ||
      req.user!.role === 'delivery' ||
      (req.user!.role === 'staff' && !req.user!.permissions.financialAccess);

    // 1. Exact variant barcode or variant_code match
    const variant = db
      .prepare(
        `SELECT * FROM product_variants
         WHERE is_active = 1 AND (LOWER(barcode) = LOWER(?) OR LOWER(variant_code) = LOWER(?))
         LIMIT 1`
      )
      .get(code, code) as any;

    if (variant) {
      const product = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(variant.product_id) as any;
      if (product) {
        const allVariants = db
          .prepare('SELECT * FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY is_default DESC, COALESCE(size_value, 999999) ASC, id ASC')
          .all(product.id) as any[];
        const cleanProd = hideFinancials
          ? (({ buying_price: _bp, supplier_id: _sid, supplier_name: _sn, ...pub }) => pub)(product)
          : product;
        res.json({
          found: true,
          product: { ...cleanProd, variants: allVariants.map((v) => sanitizeVariant(v, hideFinancials)) },
          variant: sanitizeVariant(variant, hideFinancials),
        });
        return;
      }
    }

    // 2. Fallback to parent product barcode or product_code
    const product = db
      .prepare(
        `SELECT * FROM products WHERE is_active = 1 AND (LOWER(barcode) = LOWER(?) OR LOWER(product_code) = LOWER(?)) LIMIT 1`
      )
      .get(code, code) as any;

    if (product) {
      const allVariants = db
        .prepare('SELECT * FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY is_default DESC, COALESCE(size_value, 999999) ASC, id ASC')
        .all(product.id) as any[];
      const cleanProd = hideFinancials
        ? (({ buying_price: _bp, supplier_id: _sid, supplier_name: _sn, ...pub }) => pub)(product)
        : product;
      res.json({
        found: true,
        product: { ...cleanProd, variants: allVariants.map((v) => sanitizeVariant(v, hideFinancials)) },
        variant: allVariants[0] ? sanitizeVariant(allVariants[0], hideFinancials) : null,
      });
      return;
    }

    res.status(404).json({ found: false, error: `No product or variant found for barcode "${code}".` });
  });

  // Add a new pack-size variant under an existing parent product
  app.post(
    '/api/products/:id/variants',
    requireAuth,
    requireStaffPermission('manageProducts'),
    (req: AuthenticatedRequest, res: Response) => {
      const productId = Number(req.params.id);
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as any;
      if (!product) {
        res.status(404).json({ error: 'Parent product not found.' });
        return;
      }
      const parsed = variantCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid variant details.' });
        return;
      }
      const d = parsed.data;
      const barcode = d.barcode && d.barcode.trim() ? d.barcode.trim() : null;
      if (barcode) {
        const conflict = findBarcodeConflict(barcode, null, productId);
        if (conflict) {
          res.status(409).json({
            error: `Barcode "${barcode}" is already assigned to "${conflict.name}" (${conflict.code}).`,
          });
          return;
        }
      }

      const existingCount = (
        db.prepare('SELECT COUNT(*) as c FROM product_variants WHERE product_id = ?').get(productId) as { c: number }
      ).c;
      const variantCode = `${product.product_code}-V${String(existingCount + 1).padStart(2, '0')}-${Date.now().toString().slice(-3)}`;
      const ts = nowIso();

      if (d.is_default || existingCount === 0) {
        db.prepare('UPDATE product_variants SET is_default = 0 WHERE product_id = ?').run(productId);
      }

      const ins = db
        .prepare(
          `INSERT INTO product_variants (
            product_id, variant_code, label, unit, size_value, sku,
            barcode, barcode_format, mrp, selling_price, purchase_price, wholesale_price,
            stock_quantity, low_stock_threshold, is_default, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          productId,
          variantCode,
          d.label.trim(),
          d.unit.trim(),
          d.size_value ?? null,
          (d.sku || variantCode).trim(),
          barcode,
          d.barcode_format || 'CODE128',
          d.mrp ?? null,
          d.selling_price ?? null,
          d.purchase_price ?? null,
          d.wholesale_price ?? null,
          Number(d.stock_quantity || 0),
          Number(d.low_stock_threshold || 5),
          d.is_default || existingCount === 0 ? 1 : 0,
          ts,
          ts
        );

      syncParentFromVariants(productId);
      logAudit(req, 'create_variant', 'product_variant', Number(ins.lastInsertRowid), {
        product_id: productId,
        label: d.label,
      });
      res.status(201).json({
        variant: db.prepare('SELECT * FROM product_variants WHERE id = ?').get(Number(ins.lastInsertRowid)),
        product: db.prepare('SELECT * FROM products WHERE id = ?').get(productId),
      });
    }
  );

  // Update variant pricing, stock, label, or barcode
  app.put(
    '/api/variants/:variantId',
    requireAuth,
    requireStaffPermission('manageProducts'),
    (req: AuthenticatedRequest, res: Response) => {
      const variantId = Number(req.params.variantId);
      const existing = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId) as any;
      if (!existing) {
        res.status(404).json({ error: 'Variant not found.' });
        return;
      }

      const parsed = variantCreateSchema.partial().safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid variant update.' });
        return;
      }
      const d = parsed.data;
      const barcode =
        d.barcode !== undefined
          ? d.barcode && d.barcode.trim()
            ? d.barcode.trim()
            : null
          : existing.barcode;

      if (barcode) {
        const conflict = findBarcodeConflict(barcode, variantId, existing.product_id);
        if (conflict) {
          res.status(409).json({
            error: `Barcode "${barcode}" is already assigned to "${conflict.name}" (${conflict.code}).`,
          });
          return;
        }
      }

      const ts = nowIso();
      if (d.is_default) {
        db.prepare('UPDATE product_variants SET is_default = 0 WHERE product_id = ?').run(existing.product_id);
      }

      const nextStock = d.stock_quantity !== undefined ? Number(d.stock_quantity) : Number(existing.stock_quantity || 0);

      db.prepare(
        `UPDATE product_variants
         SET label = ?, unit = ?, size_value = ?, sku = ?, barcode = ?, barcode_format = ?,
             mrp = ?, selling_price = ?, purchase_price = ?, wholesale_price = ?,
             stock_quantity = ?, low_stock_threshold = ?, is_default = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        d.label?.trim() ?? existing.label,
        d.unit?.trim() ?? existing.unit,
        d.size_value !== undefined ? d.size_value : existing.size_value,
        d.sku !== undefined ? d.sku.trim() : existing.sku,
        barcode,
        d.barcode_format ?? existing.barcode_format ?? 'CODE128',
        d.mrp !== undefined ? d.mrp : existing.mrp,
        d.selling_price !== undefined ? d.selling_price : existing.selling_price,
        d.purchase_price !== undefined ? d.purchase_price : existing.purchase_price,
        d.wholesale_price !== undefined ? d.wholesale_price : existing.wholesale_price,
        nextStock,
        d.low_stock_threshold !== undefined ? Number(d.low_stock_threshold) : existing.low_stock_threshold,
        d.is_default !== undefined ? (d.is_default ? 1 : 0) : existing.is_default,
        ts,
        variantId
      );

      syncParentFromVariants(existing.product_id);
      logAudit(req, 'update_variant', 'product_variant', variantId, {
        product_id: existing.product_id,
        barcode,
      });

      res.json({
        variant: db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId),
        product: db.prepare('SELECT * FROM products WHERE id = ?').get(existing.product_id),
      });
    }
  );

  // Dedicated Assign Barcode workflow for physical Brontix X2 scanner or manual input
  app.post('/api/variants/:variantId/assign-barcode', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const u = req.user!;
    const allowed =
      u.role === 'admin' ||
      (u.role === 'staff' && (u.permissions.manageProducts || u.permissions.generateBarcodes || u.permissions.barcodeBilling));
    if (!allowed) {
      res.status(403).json({ error: 'Permission denied to assign barcodes.' });
      return;
    }

    const variantId = Number(req.params.variantId);
    const barcode = String(req.body?.barcode || '').trim();
    const barcodeFormat = req.body?.barcode_format === 'EAN13' ? 'EAN13' : 'CODE128';

    if (!barcode || barcode.length < 3 || barcode.length > 80) {
      res.status(400).json({ error: 'Scan or enter a valid barcode (3–80 characters).' });
      return;
    }

    const variant = db.prepare('SELECT * FROM product_variants WHERE id = ? AND is_active = 1').get(variantId) as any;
    if (!variant) {
      res.status(404).json({ error: 'Selected variant not found.' });
      return;
    }

    const conflict = findBarcodeConflict(barcode, variantId, variant.product_id);
    if (conflict) {
      res.status(409).json({
        error: `Duplicate barcode! "${barcode}" is already assigned to "${conflict.name}" (${conflict.code}).`,
        conflict,
      });
      return;
    }

    db.prepare('UPDATE product_variants SET barcode = ?, barcode_format = ?, updated_at = ? WHERE id = ?').run(
      barcode,
      barcodeFormat,
      nowIso(),
      variantId
    );
    syncParentFromVariants(variant.product_id);

    const parent = db.prepare('SELECT english_name, product_code FROM products WHERE id = ?').get(variant.product_id) as any;
    logAudit(req, 'assign_barcode', 'product_variant', variantId, {
      product_id: variant.product_id,
      barcode,
      label: variant.label,
    });

    res.json({
      ok: true,
      message: `Barcode ${barcode} assigned to ${parent?.english_name || 'Product'} (${variant.label}).`,
      variant: db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId),
      product: db.prepare('SELECT * FROM products WHERE id = ?').get(variant.product_id),
    });
  });

  // Safe soft-deactivate variant
  app.delete(
    '/api/variants/:variantId',
    requireAuth,
    requireStaffPermission('manageProducts'),
    (req: AuthenticatedRequest, res: Response) => {
      const variantId = Number(req.params.variantId);
      const existing = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(variantId) as any;
      if (!existing) {
        res.status(404).json({ error: 'Variant not found.' });
        return;
      }
      const activeCount = (
        db.prepare('SELECT COUNT(*) as c FROM product_variants WHERE product_id = ? AND is_active = 1').get(existing.product_id) as { c: number }
      ).c;
      if (activeCount <= 1) {
        res.status(400).json({ error: 'A product must keep at least one active pack size variant.' });
        return;
      }
      db.prepare('UPDATE product_variants SET is_active = 0, is_default = 0, updated_at = ? WHERE id = ?').run(
        nowIso(),
        variantId
      );
      syncParentFromVariants(existing.product_id);
      logAudit(req, 'deactivate_variant', 'product_variant', variantId, { product_id: existing.product_id });
      res.json({ ok: true });
    }
  );
}
