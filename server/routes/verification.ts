import type { Express, Response } from 'express';
import { z } from 'zod';
import { createNotification, db, nowIso } from '../db.ts';
import { logAudit, requireAnyStaffPermission, requireAuth, type AuthenticatedRequest } from '../auth.ts';
import { getOrderWithItems, round2 } from '../helpers.ts';
import type {
  VerificationComparisonResult,
  VerificationExceptionResolution,
  VerificationLineComparison,
  VerificationLineStatus,
  VerificationOriginalItem,
  VerificationScannedItem,
} from '../../src/types.ts';

function buildOriginalSnapshot(order: any): VerificationOriginalItem[] {
  const prodStmt = db.prepare('SELECT barcode, is_weight_based FROM products WHERE id = ?');
  return (order.items || []).map((it: any) => {
    const pRow = it.product_id ? (prodStmt.get(it.product_id) as { barcode?: string; is_weight_based?: number } | undefined) : undefined;
    const key =
      it.item_type === 'combo' && it.combo_id
        ? `combo-${it.combo_id}`
        : it.product_id
        ? `product-${it.product_id}`
        : `line-${it.id}`;
    return {
      key,
      item_type: it.item_type === 'combo' ? 'combo' : 'product',
      product_id: it.product_id ?? null,
      combo_id: it.combo_id ?? null,
      barcode: String(pRow?.barcode || ''),
      name: String(it.name || ''),
      tamil_name: String(it.tamil_name || ''),
      unit: String(it.unit || 'pcs'),
      quantity: round2(Number(it.quantity || 0)),
      unit_price: round2(Number(it.unit_price || 0)),
      line_total: round2(Number(it.line_total || 0)),
      is_weight_based: Boolean(pRow?.is_weight_based),
      weight_label: String(it.weight_label || ''),
    };
  });
}

export function computeOrderVerificationComparison(
  originalItems: VerificationOriginalItem[],
  scannedItems: VerificationScannedItem[],
  exceptions: VerificationExceptionResolution[]
): VerificationComparisonResult {
  const exceptionMap = new Map<string, VerificationExceptionResolution>();
  for (const ex of exceptions) {
    if (ex && ex.key && ex.note && ex.note.trim()) {
      exceptionMap.set(ex.key, ex);
    }
  }

  // Merge scanned items by key in case duplicates were pushed directly
  const scannedByKey = new Map<string, VerificationScannedItem>();
  for (const sc of scannedItems) {
    const key =
      sc.key ||
      (sc.item_type === 'combo' && sc.combo_id
        ? `combo-${sc.combo_id}`
        : sc.product_id
        ? `product-${sc.product_id}`
        : `extra-${sc.barcode || sc.name}`);
    const existing = scannedByKey.get(key);
    if (existing) {
      const nextQty = round2(existing.scanned_qty + Number(sc.scanned_qty || 0));
      scannedByKey.set(key, {
        ...existing,
        scanned_qty: nextQty,
        scanned_unit_price: round2(Number(sc.scanned_unit_price ?? existing.scanned_unit_price)),
        scanned_total: round2(nextQty * Number(sc.scanned_unit_price ?? existing.scanned_unit_price)),
      });
    } else {
      const qty = round2(Number(sc.scanned_qty || 0));
      const unitPrice = round2(Number(sc.scanned_unit_price || 0));
      scannedByKey.set(key, {
        ...sc,
        key,
        scanned_qty: qty,
        scanned_unit_price: unitPrice,
        scanned_total: round2(sc.scanned_total ?? qty * unitPrice),
      });
    }
  }

  const lines: VerificationLineComparison[] = [];
  const consumedKeys = new Set<string>();

  for (const orig of originalItems) {
    // Match by primary key first, fallback by barcode
    let sc = scannedByKey.get(orig.key);
    if (!sc && orig.barcode) {
      for (const candidate of scannedByKey.values()) {
        if (candidate.barcode && candidate.barcode === orig.barcode) {
          sc = candidate;
          break;
        }
      }
    }
    if (sc) consumedKeys.add(sc.key);

    const scannedQty = sc ? round2(sc.scanned_qty) : 0;
    const scannedPrice = sc ? round2(sc.scanned_unit_price) : 0;
    const scannedTotal = sc ? round2(sc.scanned_total) : 0;

    let status: VerificationLineStatus = 'MATCHED';
    let issueDetail = 'Exact quantity and price matched';

    if (!sc || scannedQty <= 0) {
      status = 'MISSING';
      issueDetail = `Missing ${orig.quantity} ${orig.unit}`;
    } else if (Math.abs(scannedPrice - orig.unit_price) > 0.05) {
      status = 'PRICE MISMATCH';
      issueDetail = `Billed ₹${orig.unit_price.toFixed(2)} vs Scanned ₹${scannedPrice.toFixed(2)}`;
    } else if (Math.abs(scannedQty - orig.quantity) > 0.005) {
      status = 'QUANTITY MISMATCH';
      issueDetail = `Ordered ${orig.quantity} ${orig.unit} vs Scanned ${scannedQty} ${orig.unit}`;
    }

    const resEx = exceptionMap.get(orig.key);
    const resolved = status === 'MATCHED' || Boolean(resEx);

    lines.push({
      key: orig.key,
      name: orig.name,
      tamil_name: orig.tamil_name,
      barcode: orig.barcode,
      unit: orig.unit,
      product_id: orig.product_id,
      combo_id: orig.combo_id,
      is_weight_based: orig.is_weight_based,
      ordered_qty: orig.quantity,
      ordered_unit_price: orig.unit_price,
      ordered_total: orig.line_total,
      scanned_qty: scannedQty,
      scanned_unit_price: scannedPrice,
      scanned_total: scannedTotal,
      status,
      resolved,
      resolution: resEx,
      issue_detail: issueDetail,
    });
  }

  for (const sc of scannedByKey.values()) {
    if (consumedKeys.has(sc.key) || sc.scanned_qty <= 0) continue;
    const resEx = exceptionMap.get(sc.key);
    lines.push({
      key: sc.key,
      name: sc.name,
      tamil_name: '',
      barcode: sc.barcode,
      unit: sc.unit,
      product_id: sc.product_id,
      combo_id: sc.combo_id,
      is_weight_based: false,
      ordered_qty: 0,
      ordered_unit_price: 0,
      ordered_total: 0,
      scanned_qty: sc.scanned_qty,
      scanned_unit_price: sc.scanned_unit_price,
      scanned_total: sc.scanned_total,
      status: 'EXTRA ITEM',
      resolved: Boolean(resEx),
      resolution: resEx,
      issue_detail: `Not in original bill (${sc.scanned_qty} ${sc.unit})`,
    });
  }

  const matchedCount = lines.filter((l) => l.status === 'MATCHED').length;
  const missingCount = lines.filter((l) => l.status === 'MISSING').length;
  const extraCount = lines.filter((l) => l.status === 'EXTRA ITEM').length;
  const qtyMismatchCount = lines.filter((l) => l.status === 'QUANTITY MISMATCH').length;
  const priceMismatchCount = lines.filter((l) => l.status === 'PRICE MISMATCH').length;
  const unresolvedCount = lines.filter((l) => !l.resolved).length;
  const resolvedExceptionsCount = lines.filter((l) => l.status !== 'MATCHED' && l.resolved).length;
  const orderedTotal = round2(originalItems.reduce((s, it) => s + Number(it.line_total || 0), 0));
  const scannedTotal = round2(lines.reduce((s, l) => s + Number(l.scanned_total || 0), 0));

  return {
    lines,
    summary: {
      ordered_lines: originalItems.length,
      matched_count: matchedCount,
      missing_count: missingCount,
      extra_count: extraCount,
      qty_mismatch_count: qtyMismatchCount,
      price_mismatch_count: priceMismatchCount,
      unresolved_count: unresolvedCount,
      resolved_exceptions_count: resolvedExceptionsCount,
      ordered_total: orderedTotal,
      scanned_total: scannedTotal,
      difference_amount: round2(scannedTotal - orderedTotal),
      can_finalize: originalItems.length > 0 && unresolvedCount === 0,
    },
  };
}

function parseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const val = JSON.parse(raw);
    return Array.isArray(val) ? val : [];
  } catch {
    return [];
  }
}

const scannedItemSchema = z.object({
  key: z.string().min(1).max(120),
  item_type: z.enum(['product', 'combo']).default('product'),
  product_id: z.number().int().positive().nullable().default(null),
  combo_id: z.number().int().positive().nullable().default(null),
  barcode: z.string().max(80).default(''),
  name: z.string().min(1).max(200),
  unit: z.string().min(1).max(30),
  scanned_qty: z.number().min(0),
  scanned_unit_price: z.number().min(0),
  scanned_total: z.number().min(0).optional(),
  weight_label: z.string().max(120).optional(),
});

const exceptionSchema = z.object({
  key: z.string().min(1).max(120),
  action: z.enum(['partial_fulfillment', 'approved_substitution', 'price_override_approved']),
  note: z.string().min(3).max(400),
});

export function registerVerificationRoutes(app: Express): void {
  app.get(
    '/api/orders/:id/verification',
    requireAuth,
    requireAnyStaffPermission('pos', 'orderManagement', 'createBills'),
    (req: AuthenticatedRequest, res: Response) => {
      const orderId = Number(req.params.id);
      const order = getOrderWithItems(orderId);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const existing = db
        .prepare('SELECT * FROM order_verifications WHERE order_id = ?')
        .get(orderId) as any;

      if (!existing) {
        const originalItems = buildOriginalSnapshot(order);
        const comparison = computeOrderVerificationComparison(originalItems, [], []);
        res.json({
          order,
          verification: {
            order_id: order.id,
            invoice_number: order.invoice_number,
            status: 'Unverified',
            original_items: originalItems,
            scanned_items: [],
            exceptions: [],
            resolution_reason: '',
            verified_by: '',
            verified_at: null,
            finalized_at: null,
          },
          comparison,
        });
        return;
      }

      const originalItems = parseJsonArray<VerificationOriginalItem>(existing.original_items_json);
      const scannedItems = parseJsonArray<VerificationScannedItem>(existing.scanned_items_json);
      const exceptions = parseJsonArray<VerificationExceptionResolution>(existing.exceptions_json);
      const comparison = computeOrderVerificationComparison(originalItems, scannedItems, exceptions);

      res.json({
        order,
        verification: {
          id: existing.id,
          order_id: existing.order_id,
          invoice_number: existing.invoice_number,
          status: existing.status,
          original_items: originalItems,
          scanned_items: scannedItems,
          exceptions,
          resolution_reason: existing.resolution_reason || '',
          verified_by: existing.verified_by || '',
          verified_at: existing.verified_at,
          finalized_at: existing.finalized_at,
          created_at: existing.created_at,
          updated_at: existing.updated_at,
        },
        comparison,
      });
    }
  );

  app.post(
    '/api/orders/:id/verification/save',
    requireAuth,
    requireAnyStaffPermission('pos', 'orderManagement', 'createBills'),
    (req: AuthenticatedRequest, res: Response) => {
      const orderId = Number(req.params.id);
      const order = getOrderWithItems(orderId);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (order.order_status === 'Cancelled') {
        res.status(400).json({ error: 'Cancelled orders cannot be verified.' });
        return;
      }

      const parsed = z.object({ scanned_items: z.array(scannedItemSchema) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid scanned item list.' });
        return;
      }

      const existing = db.prepare('SELECT * FROM order_verifications WHERE order_id = ?').get(orderId) as any;
      if (existing && existing.status === 'Verified & Finalized') {
        res.status(409).json({ error: 'This bill is already verified and finalized.' });
        return;
      }

      const originalItems = existing
        ? parseJsonArray<VerificationOriginalItem>(existing.original_items_json)
        : buildOriginalSnapshot(order);
      const exceptions = existing
        ? parseJsonArray<VerificationExceptionResolution>(existing.exceptions_json)
        : [];
      const scannedItems: VerificationScannedItem[] = parsed.data.scanned_items.map((it) => ({
        ...it,
        scanned_qty: round2(it.scanned_qty),
        scanned_unit_price: round2(it.scanned_unit_price),
        scanned_total: round2(it.scanned_total ?? it.scanned_qty * it.scanned_unit_price),
      }));

      const comparison = computeOrderVerificationComparison(originalItems, scannedItems, exceptions);
      const nextVerStatus =
        scannedItems.length === 0
          ? 'Unverified'
          : comparison.summary.unresolved_count > 0
          ? 'Discrepancy'
          : 'In Progress';
      const orderBadgeStatus =
        nextVerStatus === 'Discrepancy'
          ? 'Discrepancy'
          : nextVerStatus === 'In Progress'
          ? 'In Progress'
          : 'Unverified';
      const ts = nowIso();

      db.transaction(() => {
        if (existing) {
          db.prepare(
            `UPDATE order_verifications
             SET status = ?, scanned_items_json = ?, comparison_json = ?, updated_at = ?
             WHERE order_id = ?`
          ).run(nextVerStatus, JSON.stringify(scannedItems), JSON.stringify(comparison), ts, orderId);
        } else {
          db.prepare(
            `INSERT INTO order_verifications (
               order_id, invoice_number, status, original_items_json, scanned_items_json,
               comparison_json, exceptions_json, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?)`
          ).run(
            orderId,
            order.invoice_number,
            nextVerStatus,
            JSON.stringify(originalItems),
            JSON.stringify(scannedItems),
            JSON.stringify(comparison),
            ts,
            ts
          );
        }
        db.prepare('UPDATE orders SET verification_status = ?, updated_at = ? WHERE id = ?').run(
          orderBadgeStatus,
          ts,
          orderId
        );
      })();

      const saved = db.prepare('SELECT * FROM order_verifications WHERE order_id = ?').get(orderId) as any;
      res.json({
        order: getOrderWithItems(orderId),
        verification: {
          id: saved.id,
          order_id: saved.order_id,
          invoice_number: saved.invoice_number,
          status: saved.status,
          original_items: originalItems,
          scanned_items: scannedItems,
          exceptions,
          resolution_reason: saved.resolution_reason || '',
          verified_by: saved.verified_by || '',
          verified_at: saved.verified_at,
          finalized_at: saved.finalized_at,
        },
        comparison,
      });
    }
  );

  app.post(
    '/api/orders/:id/verification/resolve',
    requireAuth,
    requireAnyStaffPermission('pos', 'orderManagement', 'cancelBills'),
    (req: AuthenticatedRequest, res: Response) => {
      const orderId = Number(req.params.id);
      const order = getOrderWithItems(orderId);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const parsed = z
        .object({
          resolution_reason: z.string().trim().min(5, 'Mandatory resolution reason (minimum 5 characters) is required.'),
          exceptions: z.array(exceptionSchema).min(1, 'Select at least one discrepancy item to approve.'),
        })
        .safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid exception resolution is required.' });
        return;
      }

      const existing = db.prepare('SELECT * FROM order_verifications WHERE order_id = ?').get(orderId) as any;
      if (existing && existing.status === 'Verified & Finalized') {
        res.status(409).json({ error: 'This bill is already finalized.' });
        return;
      }

      const ts = nowIso();
      const originalItems = existing
        ? parseJsonArray<VerificationOriginalItem>(existing.original_items_json)
        : buildOriginalSnapshot(order);
      const scannedItems = existing
        ? parseJsonArray<VerificationScannedItem>(existing.scanned_items_json)
        : [];
      const priorExceptions = existing
        ? parseJsonArray<VerificationExceptionResolution>(existing.exceptions_json)
        : [];

      const mergedMap = new Map<string, VerificationExceptionResolution>();
      for (const ex of priorExceptions) mergedMap.set(ex.key, ex);
      for (const ex of parsed.data.exceptions) {
        mergedMap.set(ex.key, {
          ...ex,
          note: ex.note.trim(),
          approved_by: req.user!.full_name,
          approved_at: ts,
        });
      }
      const nextExceptions = Array.from(mergedMap.values());
      const comparison = computeOrderVerificationComparison(originalItems, scannedItems, nextExceptions);
      const nextStatus = comparison.summary.unresolved_count > 0 ? 'Discrepancy' : 'In Progress';

      db.transaction(() => {
        if (existing) {
          db.prepare(
            `UPDATE order_verifications
             SET status = ?, comparison_json = ?, exceptions_json = ?, resolution_reason = ?, updated_at = ?
             WHERE order_id = ?`
          ).run(
            nextStatus,
            JSON.stringify(comparison),
            JSON.stringify(nextExceptions),
            parsed.data.resolution_reason,
            ts,
            orderId
          );
        } else {
          db.prepare(
            `INSERT INTO order_verifications (
               order_id, invoice_number, status, original_items_json, scanned_items_json,
               comparison_json, exceptions_json, resolution_reason, created_at, updated_at
             ) VALUES (?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)`
          ).run(
            orderId,
            order.invoice_number,
            nextStatus,
            JSON.stringify(originalItems),
            JSON.stringify(comparison),
            JSON.stringify(nextExceptions),
            parsed.data.resolution_reason,
            ts,
            ts
          );
        }
        db.prepare('UPDATE orders SET verification_status = ?, updated_at = ? WHERE id = ?').run(
          nextStatus,
          ts,
          orderId
        );
      })();

      logAudit(req, 'resolve_verification_exception', 'order_verification', orderId, {
        invoice_number: order.invoice_number,
        reason: parsed.data.resolution_reason,
        exceptions: parsed.data.exceptions,
      });

      const saved = db.prepare('SELECT * FROM order_verifications WHERE order_id = ?').get(orderId) as any;
      res.json({
        order: getOrderWithItems(orderId),
        verification: {
          id: saved.id,
          order_id: saved.order_id,
          invoice_number: saved.invoice_number,
          status: saved.status,
          original_items: originalItems,
          scanned_items: scannedItems,
          exceptions: nextExceptions,
          resolution_reason: saved.resolution_reason || '',
          verified_by: saved.verified_by || '',
          verified_at: saved.verified_at,
          finalized_at: saved.finalized_at,
        },
        comparison,
      });
    }
  );

  app.post(
    '/api/orders/:id/verification/finalize',
    requireAuth,
    requireAnyStaffPermission('pos', 'orderManagement', 'createBills'),
    (req: AuthenticatedRequest, res: Response) => {
      const orderId = Number(req.params.id);
      const order = getOrderWithItems(orderId);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (order.order_status === 'Cancelled') {
        res.status(400).json({ error: 'Cancelled orders cannot be finalized.' });
        return;
      }

      const existing = db.prepare('SELECT * FROM order_verifications WHERE order_id = ?').get(orderId) as any;
      if (!existing) {
        res.status(409).json({ error: 'Scan order items before finalizing verification.' });
        return;
      }
      if (existing.status === 'Verified & Finalized') {
        const originalItems = parseJsonArray<VerificationOriginalItem>(existing.original_items_json);
        const scannedItems = parseJsonArray<VerificationScannedItem>(existing.scanned_items_json);
        const exceptions = parseJsonArray<VerificationExceptionResolution>(existing.exceptions_json);
        const comparison = computeOrderVerificationComparison(originalItems, scannedItems, exceptions);
        res.json({
          order,
          verification: {
            id: existing.id,
            order_id: existing.order_id,
            invoice_number: existing.invoice_number,
            status: existing.status,
            original_items: originalItems,
            scanned_items: scannedItems,
            exceptions,
            resolution_reason: existing.resolution_reason || '',
            verified_by: existing.verified_by || '',
            verified_at: existing.verified_at,
            finalized_at: existing.finalized_at,
          },
          comparison,
        });
        return;
      }

      const originalItems = parseJsonArray<VerificationOriginalItem>(existing.original_items_json);
      const scannedItems = parseJsonArray<VerificationScannedItem>(existing.scanned_items_json);
      const exceptions = parseJsonArray<VerificationExceptionResolution>(existing.exceptions_json);
      const comparison = computeOrderVerificationComparison(originalItems, scannedItems, exceptions);

      if (!comparison.summary.can_finalize) {
        res.status(409).json({
          error: `ORDER INCOMPLETE OR MISMATCHED: ${comparison.summary.unresolved_count} unresolved discrepancy item(s) (${comparison.summary.missing_count} missing). Scan missing items or resolve with an authorized reason before finalizing.`,
          comparison,
        });
        return;
      }

      const ts = nowIso();
      db.transaction(() => {
        db.prepare(
          `UPDATE order_verifications
           SET status = 'Verified & Finalized', comparison_json = ?, verified_by = ?, verified_at = ?, finalized_at = ?, updated_at = ?
           WHERE order_id = ?`
        ).run(JSON.stringify(comparison), req.user!.full_name, ts, ts, ts, orderId);

        db.prepare("UPDATE orders SET verification_status = 'Verified', updated_at = ? WHERE id = ?").run(ts, orderId);
      })();

      if (comparison.summary.resolved_exceptions_count > 0) {
        createNotification({
          event_type: 'order_verification_exception',
          title: `Bill ${order.invoice_number} verified with exception`,
          message: `${comparison.summary.resolved_exceptions_count} approved exception(s) by ${req.user!.full_name}. Reason: ${existing.resolution_reason}`,
          target_role: 'admin',
          reference_id: String(orderId),
        });
      }

      logAudit(req, 'finalize_order_verification', 'order_verification', orderId, {
        invoice_number: order.invoice_number,
        ordered_total: comparison.summary.ordered_total,
        scanned_total: comparison.summary.scanned_total,
        resolved_exceptions: comparison.summary.resolved_exceptions_count,
      });

      const saved = db.prepare('SELECT * FROM order_verifications WHERE order_id = ?').get(orderId) as any;
      res.json({
        order: getOrderWithItems(orderId),
        verification: {
          id: saved.id,
          order_id: saved.order_id,
          invoice_number: saved.invoice_number,
          status: saved.status,
          original_items: originalItems,
          scanned_items: scannedItems,
          exceptions,
          resolution_reason: saved.resolution_reason || '',
          verified_by: saved.verified_by || '',
          verified_at: saved.verified_at,
          finalized_at: saved.finalized_at,
        },
        comparison,
      });
    }
  );
}
