import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import {
  db,
  DB_PATH,
  IS_EPHEMERAL_STORAGE,
  UPLOADS_DIR,
  createNotification,
  generatePrintCode,
  getStoreSettings,
  istDateString,
  nowIso,
  resetStoreSettings,
  saveStoreSettings,
} from '../db.ts';
import {
  hashPassword,
  logAudit,
  requireAnyStaffPermission,
  requireAuth,
  requireRole,
  requireStaffPermission,
  serializeUser,
  type AuthenticatedRequest,
} from '../auth.ts';
import { round2 } from '../helpers.ts';
import type multer from 'multer';
import fs from 'fs';
import path from 'path';

export function registerSecondaryRoutes(app: Express, printUpload: multer.Multer): void {
  // =========================================================================
  // CUSTOMERS & CREDIT LEDGER
  // =========================================================================
  app.get('/api/customers', requireAuth, requireStaffPermission('customerRecords'), (req: AuthenticatedRequest, res: Response) => {
    const search = String(req.query.search || '').trim();
    const rows = (search
      ? db
          .prepare(
            `SELECT * FROM customers
             WHERE full_name LIKE ? OR mobile LIKE ? OR email LIKE ?
             ORDER BY outstanding_balance DESC, full_name ASC`
          )
          .all(`%${search}%`, `%${search}%`, `%${search}%`)
      : db.prepare('SELECT * FROM customers ORDER BY updated_at DESC, full_name ASC').all()) as any[];

    const hideAddr = req.user!.role === 'staff' && !req.user!.permissions.viewCustomerAddresses;
    res.json({
      customers: hideAddr
        ? rows.map((c) => ({
            ...c,
            mobile: c.mobile ? 'Restricted' : '',
            address: c.address ? 'Address hidden by Admin permissions' : '',
          }))
        : rows,
    });
  });

  // Allow POS operators to search/select customers quickly even without full ledger edit access
  app.get('/api/customers/pos-lookup', requireAuth, requireStaffPermission('pos'), (req: AuthenticatedRequest, res: Response) => {
    const search = String(req.query.search || '').trim();
    const rows = (search
      ? db
          .prepare(
            `SELECT id, full_name, mobile, address, pricing_tier, special_discount_pct, outstanding_balance, water_pending_cans
             FROM customers
             WHERE full_name LIKE ? OR mobile LIKE ?
             ORDER BY full_name ASC LIMIT 30`
          )
          .all(`%${search}%`, `%${search}%`)
      : db
          .prepare(
            `SELECT id, full_name, mobile, address, pricing_tier, special_discount_pct, outstanding_balance, water_pending_cans
             FROM customers ORDER BY updated_at DESC LIMIT 30`
          )
          .all()) as any[];
    const hideAddr = req.user!.role === 'staff' && !req.user!.permissions.viewCustomerAddresses;
    res.json({
      customers: hideAddr
        ? rows.map((c) => ({
            ...c,
            mobile: c.mobile ? 'Restricted' : '',
            address: c.address ? 'Hidden' : '',
          }))
        : rows,
    });
  });

  const customerSchema = z.object({
    full_name: z.string().min(1).max(120),
    mobile: z.string().max(20).optional().default(''),
    email: z.string().max(120).optional().default(''),
    address: z.string().max(500).optional().default(''),
    pricing_tier: z.enum(['retail', 'wholesale', 'special']).optional().default('retail'),
    special_discount_pct: z.number().min(0).max(50).optional().default(0),
    credit_due_date: z.string().nullable().optional(),
    opening_balance: z.number().min(0).optional().default(0),
    notes: z.string().max(500).optional().default(''),
  });

  app.post('/api/customers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (
      req.user!.role !== 'admin' &&
      !(req.user!.role === 'staff' && (req.user!.permissions.customerRecords || req.user!.permissions.pos))
    ) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const parsed = customerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid customer input.' });
      return;
    }
    const d = parsed.data;
    const ts = nowIso();
    const opening = round2(d.opening_balance || 0);

    const customer = db.transaction(() => {
      const result = db
        .prepare(
          `INSERT INTO customers (full_name, mobile, email, address, pricing_tier, special_discount_pct, outstanding_balance, credit_due_date, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.full_name.trim(),
          d.mobile.trim(),
          d.email.trim(),
          d.address.trim(),
          d.pricing_tier,
          d.special_discount_pct,
          opening,
          d.credit_due_date || null,
          d.notes.trim(),
          ts,
          ts
        );
      const id = Number(result.lastInsertRowid);
      if (opening > 0) {
        db.prepare(
          `INSERT INTO customer_ledger (customer_id, entry_type, amount, balance_after, payment_method, reference_no, due_date, notes, recorded_by, created_at)
           VALUES (?, 'credit_charge', ?, ?, 'opening', 'OPENING-BAL', ?, 'Previous balance carried forward', ?, ?)`
        ).run(id, opening, opening, d.credit_due_date || null, req.user!.full_name, ts);
      }
      return db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    })();

    logAudit(req, 'create_customer', 'customer', (customer as any).id, { name: d.full_name });
    res.status(201).json({ customer });
  });

  app.put('/api/customers/:id', requireAuth, requireStaffPermission('customerRecords'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const parsed = customerSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input.' });
      return;
    }
    const d = parsed.data;
    const ts = nowIso();
    db.prepare(
      `UPDATE customers
       SET full_name = ?, mobile = ?, email = ?, address = ?, pricing_tier = ?, special_discount_pct = ?, credit_due_date = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      d.full_name?.trim() ?? existing.full_name,
      d.mobile?.trim() ?? existing.mobile,
      d.email?.trim() ?? existing.email,
      d.address?.trim() ?? existing.address,
      d.pricing_tier ?? existing.pricing_tier,
      d.special_discount_pct ?? existing.special_discount_pct,
      d.credit_due_date !== undefined ? d.credit_due_date : existing.credit_due_date,
      d.notes?.trim() ?? existing.notes,
      ts,
      id
    );
    if (existing.user_id && (d.pricing_tier || d.special_discount_pct !== undefined)) {
      db.prepare('UPDATE users SET pricing_tier = ?, special_discount_pct = ?, updated_at = ? WHERE id = ?').run(
        d.pricing_tier ?? existing.pricing_tier,
        d.special_discount_pct ?? existing.special_discount_pct,
        ts,
        existing.user_id
      );
    }
    const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    logAudit(req, 'update_customer', 'customer', id);
    res.json({ customer: updated });
  });

  app.get('/api/customers/:id/ledger', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as any;
    if (!cust) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    // Customer can view their own ledger; admin/authorized staff can view any
    if (req.user!.role === 'customer' && cust.user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    if (req.user!.role === 'staff' && !req.user!.permissions.customerRecords && !req.user!.permissions.manageCreditLedger) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    if (req.user!.role === 'delivery') {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const entries = db
      .prepare('SELECT * FROM customer_ledger WHERE customer_id = ? ORDER BY id DESC LIMIT 200')
      .all(id);
    const orders = db
      .prepare(
        'SELECT id, invoice_number, total_amount, paid_amount, credit_amount, payment_method, payment_status, order_status, created_at FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 100'
      )
      .all(id);
    const hideAddr = req.user!.role === 'staff' && !req.user!.permissions.viewCustomerAddresses;
    res.json({
      customer: hideAddr
        ? { ...cust, mobile: cust.mobile ? 'Restricted' : '', address: cust.address ? 'Hidden' : '' }
        : cust,
      entries,
      orders,
    });
  });

  const ledgerEntrySchema = z.object({
    entry_type: z.enum(['credit_charge', 'credit_payment', 'water_payment', 'adjustment']),
    amount: z.number().positive(),
    payment_method: z.string().min(1).max(30).default('cash'),
    reference_no: z.string().max(100).optional().default(''),
    due_date: z.string().nullable().optional(),
    notes: z.string().max(400).optional().default(''),
  });

  app.post('/api/customers/:id/ledger', requireAuth, requireStaffPermission('manageCreditLedger'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const parsed = ledgerEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid ledger entry.' });
      return;
    }
    const d = parsed.data;
    const amt = round2(d.amount);
    const ts = nowIso();
    const ref = d.reference_no.trim() || `LED-${Date.now().toString().slice(-6)}`;

    const result = db.transaction(() => {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as any;
      if (!cust) throw new Error('Customer not found.');

      let nextBal = Number(cust.outstanding_balance || 0);
      let nextWaterBal = Number(cust.water_balance || 0);

      if (d.entry_type === 'credit_charge') {
        nextBal = round2(nextBal + amt);
      } else if (d.entry_type === 'credit_payment') {
        nextBal = round2(Math.max(0, nextBal - amt));
      } else if (d.entry_type === 'water_payment') {
        nextWaterBal = round2(Math.max(0, nextWaterBal - amt));
      } else if (d.entry_type === 'adjustment') {
        nextBal = round2(Math.max(0, nextBal - amt));
      }

      db.prepare(
        `UPDATE customers
         SET outstanding_balance = ?, water_balance = ?, credit_due_date = COALESCE(?, credit_due_date), updated_at = ?
         WHERE id = ?`
      ).run(nextBal, nextWaterBal, d.due_date || null, ts, id);

      const ins = db
        .prepare(
          `INSERT INTO customer_ledger (customer_id, entry_type, amount, balance_after, payment_method, reference_no, due_date, notes, recorded_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          d.entry_type,
          amt,
          d.entry_type === 'water_payment' ? nextWaterBal : nextBal,
          d.payment_method,
          ref,
          d.due_date || null,
          d.notes.trim(),
          req.user!.full_name,
          ts
        );

      if (d.entry_type === 'credit_payment' || d.entry_type === 'water_payment') {
        db.prepare(
          `INSERT INTO payments (customer_id, customer_name, source_type, source_id, provider, amount, status, transaction_ref, verified_by, verified_at, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'Paid', ?, ?, ?, ?, ?)`
        ).run(
          id,
          cust.full_name,
          d.entry_type === 'water_payment' ? 'water' : 'ledger',
          Number(ins.lastInsertRowid),
          d.payment_method,
          amt,
          ref,
          req.user!.full_name,
          ts,
          d.notes.trim() || `${d.entry_type === 'water_payment' ? 'Water' : 'Credit'} balance payment`,
          ts
        );
      }

      return {
        customer: db.prepare('SELECT * FROM customers WHERE id = ?').get(id),
        entry: db.prepare('SELECT * FROM customer_ledger WHERE id = ?').get(ins.lastInsertRowid),
      };
    })();

    logAudit(req, 'ledger_entry', 'customer', id, { type: d.entry_type, amount: amt, ref });
    res.status(201).json(result);
  });

  // =========================================================================
  // DHANAM WATERS (20L DRINKING WATER CAN MODULE)
  // =========================================================================
  app.get('/api/water/overview', requireAuth, requireRole('admin', 'staff', 'delivery'), (req: AuthenticatedRequest, res: Response) => {
    const settings = getStoreSettings();
    const isDelivery = req.user!.role === 'delivery';
    const rawDeliveries = (isDelivery
      ? db
          .prepare('SELECT * FROM water_deliveries WHERE assigned_delivery_id = ? ORDER BY id DESC LIMIT 150')
          .all(req.user!.id)
      : db.prepare('SELECT * FROM water_deliveries ORDER BY id DESC LIMIT 200').all()) as any[];

    const deliveries = isDelivery
      ? rawDeliveries.map((w) => ({
          ...w,
          customer_mobile: req.user!.delivery_permissions.can_view_phone ? w.customer_mobile : '',
          delivery_address: req.user!.delivery_permissions.can_view_address
            ? w.delivery_address
            : 'Address hidden by Admin',
        }))
      : rawDeliveries;

    const customers =
      req.user!.role === 'admin' || req.user!.role === 'staff'
        ? db
            .prepare(
              `SELECT id, full_name, mobile, address, water_pending_cans, water_deposit_held, water_balance
               FROM customers ORDER BY water_pending_cans DESC, water_balance DESC, full_name ASC`
            )
            .all()
        : [];

    const totals = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN cans_delivered ELSE 0 END), 0) as total_delivered,
          COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN empty_cans_returned ELSE 0 END), 0) as total_returned,
          COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_amount ELSE 0 END), 0) as total_billed,
          COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN paid_amount ELSE 0 END), 0) as total_collected
         FROM water_deliveries`
      )
      .get() as any;

    const pendingAgg = db
      .prepare(
        `SELECT
          COALESCE(SUM(water_pending_cans), 0) as pending_empty_cans,
          COALESCE(SUM(water_deposit_held), 0) as total_deposits_held,
          COALESCE(SUM(water_balance), 0) as pending_water_balance
         FROM customers`
      )
      .get() as any;

    const waterPayments =
      req.user!.role === 'admin' || req.user!.role === 'staff'
        ? db
            .prepare("SELECT * FROM payments WHERE source_type = 'water' ORDER BY id DESC LIMIT 100")
            .all()
        : [];

    // Monthly breakdown
    const monthly = db
      .prepare(
        `SELECT
          substr(created_at, 1, 7) as month,
          SUM(cans_delivered) as cans_delivered,
          SUM(empty_cans_returned) as empty_cans_returned,
          SUM(total_amount) as revenue,
          SUM(paid_amount) as collected
         FROM water_deliveries
         WHERE status != 'Cancelled'
         GROUP BY substr(created_at, 1, 7)
         ORDER BY month DESC LIMIT 12`
      )
      .all();

    res.json({
      config: {
        barcode: settings.water_can_barcode,
        unit_price: settings.water_can_price,
        deposit_amount: settings.water_can_deposit,
        deposit_enabled: settings.water_can_deposit_enabled,
      },
      summary: isDelivery ? null : { ...totals, ...pendingAgg },
      deliveries,
      customers,
      payments: waterPayments,
      monthly: isDelivery ? [] : monthly,
    });
  });

  const waterDeliverySchema = z.object({
    customer_id: z.number().int().positive(),
    cans_delivered: z.number().int().min(0),
    empty_cans_returned: z.number().int().min(0),
    unit_price: z.number().min(0).optional(),
    deposit_charged: z.number().min(0).optional().default(0),
    deposit_refunded: z.number().min(0).optional().default(0),
    paid_amount: z.number().min(0).optional().default(0),
    payment_method: z.string().default('cash'),
    assigned_delivery_id: z.number().int().positive().nullable().optional(),
    status: z.enum(['Scheduled', 'Out for Delivery', 'Delivered']).default('Delivered'),
    notes: z.string().max(400).optional().default(''),
  });

  app.post('/api/water/deliveries', requireAuth, requireRole('admin', 'staff'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = waterDeliverySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid water delivery data.' });
      return;
    }
    const d = parsed.data;
    if (d.cans_delivered === 0 && d.empty_cans_returned === 0 && d.deposit_charged === 0 && d.deposit_refunded === 0) {
      res.status(400).json({ error: 'Enter at least one delivered or returned can or deposit amount.' });
      return;
    }
    const settings = getStoreSettings();
    const unitPrice = round2(d.unit_price ?? settings.water_can_price);
    const totalAmount = round2(d.cans_delivered * unitPrice + d.deposit_charged - d.deposit_refunded);
    const paidAmount = round2(Math.min(Math.max(0, d.paid_amount), Math.max(0, totalAmount)));
    const paymentStatus = totalAmount <= 0 || paidAmount >= totalAmount ? 'Paid' : 'Pending';
    const ts = nowIso();

    const record = db.transaction(() => {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(d.customer_id) as any;
      if (!cust) throw new Error('Customer not found.');

      let deliveryName = '';
      if (d.assigned_delivery_id) {
        const dp = db.prepare("SELECT full_name FROM users WHERE id = ? AND role = 'delivery'").get(d.assigned_delivery_id) as any;
        deliveryName = dp?.full_name || '';
      }

      const ins = db
        .prepare(
          `INSERT INTO water_deliveries (
            customer_id, customer_name, customer_mobile, delivery_address,
            cans_delivered, empty_cans_returned, unit_price, deposit_charged, deposit_refunded,
            total_amount, paid_amount, payment_method, payment_status,
            assigned_delivery_id, assigned_delivery_name, status, notes, recorded_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          cust.id,
          cust.full_name,
          cust.mobile,
          cust.address,
          d.cans_delivered,
          d.empty_cans_returned,
          unitPrice,
          round2(d.deposit_charged),
          round2(d.deposit_refunded),
          totalAmount,
          paidAmount,
          d.payment_method,
          paymentStatus,
          d.assigned_delivery_id ?? null,
          deliveryName,
          d.status,
          d.notes.trim(),
          req.user!.full_name,
          ts,
          ts
        );

      const id = Number(ins.lastInsertRowid);

      // Apply pending can & water balance changes when delivered
      if (d.status === 'Delivered') {
        const nextCans = Math.max(0, Number(cust.water_pending_cans || 0) + d.cans_delivered - d.empty_cans_returned);
        const nextDeposit = Math.max(0, round2(Number(cust.water_deposit_held || 0) + d.deposit_charged - d.deposit_refunded));
        const balanceDelta = round2(totalAmount - paidAmount);
        const nextWaterBal = Math.max(0, round2(Number(cust.water_balance || 0) + balanceDelta));

        db.prepare(
          'UPDATE customers SET water_pending_cans = ?, water_deposit_held = ?, water_balance = ?, updated_at = ? WHERE id = ?'
        ).run(nextCans, nextDeposit, nextWaterBal, ts, cust.id);

        if (balanceDelta > 0) {
          db.prepare(
            `INSERT INTO customer_ledger (customer_id, entry_type, amount, balance_after, payment_method, reference_no, notes, recorded_by, created_at)
             VALUES (?, 'water_charge', ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            cust.id,
            balanceDelta,
            nextWaterBal,
            d.payment_method,
            `WTR-${id}`,
            `20L Water: ${d.cans_delivered} delivered, ${d.empty_cans_returned} returned`,
            req.user!.full_name,
            ts
          );
        }
      }

      if (paidAmount > 0) {
        db.prepare(
          `INSERT INTO payments (customer_id, customer_name, source_type, source_id, provider, amount, status, transaction_ref, verified_by, verified_at, notes, created_at)
           VALUES (?, ?, 'water', ?, ?, ?, 'Paid', ?, ?, ?, ?, ?)`
        ).run(
          cust.id,
          cust.full_name,
          id,
          d.payment_method,
          paidAmount,
          `WTR-${id}`,
          req.user!.full_name,
          ts,
          `Dhanam Waters 20L (${d.cans_delivered} cans)`,
          ts
        );
      }

      return db.prepare('SELECT * FROM water_deliveries WHERE id = ?').get(id);
    })();

    logAudit(req, 'water_delivery_created', 'water_delivery', (record as any).id, {
      cans: d.cans_delivered,
      returned: d.empty_cans_returned,
    });
    res.status(201).json({ delivery: record });
  });

  app.patch('/api/water/deliveries/:id', requireAuth, requireRole('admin', 'staff', 'delivery'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM water_deliveries WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Water delivery record not found.' });
      return;
    }
    if (req.user!.role === 'delivery' && existing.assigned_delivery_id !== req.user!.id) {
      res.status(403).json({ error: 'This delivery is not assigned to you.' });
      return;
    }

    const nextStatus = String(req.body.status || existing.status);
    if (!['Scheduled', 'Out for Delivery', 'Delivered', 'Cancelled'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid water delivery status.' });
      return;
    }
    if (req.user!.role === 'delivery' && !['Out for Delivery', 'Delivered'].includes(nextStatus)) {
      res.status(403).json({ error: 'Delivery personnel can only set status to Out for Delivery or Delivered.' });
      return;
    }
    const returned =
      req.body.empty_cans_returned !== undefined
        ? Math.max(0, Math.floor(Number(req.body.empty_cans_returned) || 0))
        : existing.empty_cans_returned;
    const cashCollected =
      req.body.paid_amount !== undefined
        ? round2(Math.max(0, Number(req.body.paid_amount) || 0))
        : existing.paid_amount;
    if (
      req.user!.role === 'delivery' &&
      !req.user!.delivery_permissions.can_collect_cash &&
      req.body.paid_amount !== undefined &&
      Number(req.body.paid_amount) > Number(existing.paid_amount || 0)
    ) {
      res.status(403).json({ error: 'Permission denied: cash collection entry is disabled for your account.' });
      return;
    }
    const ts = nowIso();

    const updated = db.transaction(() => {
      const cust = db.prepare('SELECT * FROM customers WHERE id = ?').get(existing.customer_id) as any;
      const payStatus = cashCollected >= existing.total_amount ? 'Paid' : 'Pending';

      db.prepare(
        `UPDATE water_deliveries SET status = ?, empty_cans_returned = ?, paid_amount = ?, payment_status = ?, updated_at = ? WHERE id = ?`
      ).run(nextStatus, returned, cashCollected, payStatus, ts, id);

      // Transition into Delivered for the first time updates pending cans & balance
      if (existing.status !== 'Delivered' && nextStatus === 'Delivered' && cust) {
        const nextCans = Math.max(0, Number(cust.water_pending_cans || 0) + existing.cans_delivered - returned);
        const nextDeposit = Math.max(0, round2(Number(cust.water_deposit_held || 0) + existing.deposit_charged - existing.deposit_refunded));
        const delta = round2(existing.total_amount - cashCollected);
        const nextWaterBal = Math.max(0, round2(Number(cust.water_balance || 0) + delta));
        db.prepare(
          'UPDATE customers SET water_pending_cans = ?, water_deposit_held = ?, water_balance = ?, updated_at = ? WHERE id = ?'
        ).run(nextCans, nextDeposit, nextWaterBal, ts, cust.id);

        if (cashCollected > existing.paid_amount) {
          const addedPay = round2(cashCollected - existing.paid_amount);
          db.prepare(
            `INSERT INTO payments (customer_id, customer_name, source_type, source_id, provider, amount, status, transaction_ref, verified_by, verified_at, notes, created_at)
             VALUES (?, ?, 'water', ?, 'cash', ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            cust.id,
            cust.full_name,
            id,
            addedPay,
            req.user!.role === 'delivery' ? 'Verification Required' : 'Paid',
            `WTR-${id}`,
            req.user!.role === 'delivery' ? '' : req.user!.full_name,
            req.user!.role === 'delivery' ? null : ts,
            `Water delivery collection by ${req.user!.full_name}`,
            ts
          );
        }
        createNotification({
          event_type: 'delivery_completed',
          title: `Water delivery completed (${existing.customer_name})`,
          message: `${existing.cans_delivered} cans delivered, ${returned} empty cans returned.`,
          voice_text: 'Water delivery completed.',
          target_role: 'admin',
          reference_id: String(id),
        });
      }
      return db.prepare('SELECT * FROM water_deliveries WHERE id = ?').get(id);
    })();

    logAudit(req, 'water_delivery_updated', 'water_delivery', id, { status: nextStatus, returned, cashCollected });
    res.json({ delivery: updated });
  });

  // =========================================================================
  // PRINT SERVICES (CANON PIXMA G3010 WORKFLOW)
  // =========================================================================
  app.get('/api/print-requests', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.role === 'customer') {
      const rows = db
        .prepare('SELECT * FROM print_requests WHERE customer_user_id = ? ORDER BY id DESC LIMIT 100')
        .all(req.user!.id);
      res.json({ requests: rows });
      return;
    }
    if (
      req.user!.role === 'staff' &&
      !(req.user!.permissions.printServices || req.user!.permissions.xerox || req.user!.permissions.scanning)
    ) {
      res.status(403).json({ error: 'Permission denied for Print Services.' });
      return;
    }
    if (req.user!.role === 'delivery') {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const rows = db.prepare('SELECT * FROM print_requests ORDER BY id DESC LIMIT 200').all();
    res.json({ requests: rows });
  });

  function resolvePrintPricing(
    settings: ReturnType<typeof getStoreSettings>,
    serviceType: string,
    serviceOption: string,
    pageCount: number,
    copies: number,
    duplex: number,
    customServiceId?: string,
    paperSize = 'A4'
  ): { unitRate: number; extraCharge: number; customName: string; paperSize: string; totalAmount: number } {
    const pp = settings.print_pricing;
    if (serviceType === 'bw_print' && pp.print_bw_enabled === false) {
      throw new Error('Black & White printing is currently paused by Store Admin.');
    }
    if (serviceType === 'color_print' && pp.print_color_enabled === false) {
      throw new Error('Color printing is currently paused by Store Admin.');
    }
    if (serviceType === 'xerox' && pp.print_xerox_enabled === false) {
      throw new Error('Xerox photocopy service is currently paused by Store Admin.');
    }
    if (serviceType === 'scanning' && pp.print_scan_enabled === false) {
      throw new Error('Document scanning service is currently paused by Store Admin.');
    }

    const sizeConfig = (pp.paper_sizes || []).find(
      (ps) => ps.size.toLowerCase() === String(paperSize || 'A4').toLowerCase()
    );
    if (sizeConfig && sizeConfig.enabled === false) {
      throw new Error(`Paper size ${sizeConfig.size} is currently unavailable.`);
    }
    const resolvedPaperSize = sizeConfig ? sizeConfig.size : 'A4';
    const sizeMult = sizeConfig ? Math.max(0.5, Number(sizeConfig.multiplier || 1)) : 1;
    const sizeSurcharge = sizeConfig ? Math.max(0, Number(sizeConfig.surcharge || 0)) : 0;

    const totalSheets = pageCount * copies;

    if (serviceType === 'custom') {
      const found = (pp.custom_services || []).find(
        (s) => s.enabled && (s.id === customServiceId || s.name === customServiceId)
      );
      if (!found) {
        throw new Error('Selected custom print service is unavailable or disabled.');
      }
      const unitRate = round2(Number(found.rate || 0) * sizeMult + sizeSurcharge);
      const extraCharge = round2(Number(found.extra_charge || 0));
      return {
        unitRate,
        extraCharge,
        customName: found.name,
        paperSize: resolvedPaperSize,
        totalAmount: round2(totalSheets * unitRate + extraCharge),
      };
    }

    if (serviceType === 'bw_print') {
      let rate = duplex || serviceOption === 'double' ? Number(pp.bw_double_side) : Number(pp.bw_single_side);
      if (pp.bw_bulk_threshold > 0 && totalSheets >= pp.bw_bulk_threshold && pp.bw_bulk_discount_pct > 0) {
        rate = rate * (1 - pp.bw_bulk_discount_pct / 100);
      }
      const unitRate = round2(rate * sizeMult + sizeSurcharge);
      return { unitRate, extraCharge: 0, customName: '', paperSize: resolvedPaperSize, totalAmount: round2(totalSheets * unitRate) };
    }

    if (serviceType === 'color_print') {
      let rate =
        serviceOption === 'full'
          ? Number(pp.color_full_page)
          : serviceOption === 'hq'
          ? Number(pp.color_high_quality)
          : Number(pp.color_normal);
      if (pp.color_bulk_threshold > 0 && totalSheets >= pp.color_bulk_threshold && pp.color_bulk_discount_pct > 0) {
        rate = rate * (1 - pp.color_bulk_discount_pct / 100);
      }
      const unitRate = round2(rate * sizeMult + sizeSurcharge);
      return { unitRate, extraCharge: 0, customName: '', paperSize: resolvedPaperSize, totalAmount: round2(totalSheets * unitRate) };
    }

    if (serviceType === 'xerox') {
      const minQty = Number(pp.xerox_min_qty || 1);
      if (totalSheets < minQty) {
        throw new Error(`Minimum Xerox quantity is ${minQty} sheet(s).`);
      }
      let rate = duplex || serviceOption === 'double' ? Number(pp.xerox_double_side) : Number(pp.xerox_single_side);
      if (pp.xerox_bulk_threshold > 0 && totalSheets >= pp.xerox_bulk_threshold && pp.xerox_bulk_discount_pct > 0) {
        rate = rate * (1 - pp.xerox_bulk_discount_pct / 100);
      }
      const unitRate = round2(rate * sizeMult + sizeSurcharge);
      return { unitRate, extraCharge: 0, customName: '', paperSize: resolvedPaperSize, totalAmount: round2(totalSheets * unitRate) };
    }

    // scanning
    const unitRate = round2(
      pp.scan_bulk_threshold > 0 && pageCount >= pp.scan_bulk_threshold
        ? Number(pp.scan_bulk_rate)
        : Number(pp.scan_per_page)
    );
    const extraCharge = serviceOption === 'pdf' ? round2(Number(pp.scan_pdf_conversion_fee || 0)) : 0;
    return {
      unitRate,
      extraCharge,
      customName: '',
      paperSize: resolvedPaperSize,
      totalAmount: round2(totalSheets * unitRate + extraCharge),
    };
  }

  app.post('/api/print-requests', requireAuth, printUpload.single('document'), (req: AuthenticatedRequest, res: Response) => {
    const settings = getStoreSettings();
    const serviceType = String(req.body.service_type || 'bw_print');
    if (!['bw_print', 'color_print', 'xerox', 'scanning', 'custom'].includes(serviceType)) {
      res.status(400).json({ error: 'Invalid print service type.' });
      return;
    }

    if (req.user!.role === 'staff') {
      if (serviceType === 'xerox' && !req.user!.permissions.xerox && !req.user!.permissions.printServices) {
        res.status(403).json({ error: 'No permission for Xerox jobs.' });
        return;
      }
      if (serviceType === 'scanning' && !req.user!.permissions.scanning && !req.user!.permissions.printServices) {
        res.status(403).json({ error: 'No permission for Scanning jobs.' });
        return;
      }
    }

    const pageCount = Math.max(1, Math.min(2000, Number.parseInt(String(req.body.page_count || '1'), 10) || 1));
    const copies = Math.max(1, Math.min(500, Number.parseInt(String(req.body.copies || '1'), 10) || 1));
    const duplex = req.body.duplex === 'true' || req.body.duplex === true || req.body.duplex === '1' ? 1 : 0;
    const serviceOption = String(req.body.service_option || (duplex ? 'double' : 'standard')).slice(0, 40);
    const customServiceId = req.body.custom_service_id ? String(req.body.custom_service_id) : '';
    const requestedPaperSize = String(req.body.paper_size || 'A4').slice(0, 20);

    let calc: { unitRate: number; extraCharge: number; customName: string; paperSize: string; totalAmount: number };
    try {
      calc = resolvePrintPricing(settings, serviceType, serviceOption, pageCount, copies, duplex, customServiceId, requestedPaperSize);
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Invalid print configuration.' });
      return;
    }

    const isCustomer = req.user!.role === 'customer';
    const customerName = isCustomer ? req.user!.full_name : String(req.body.customer_name || 'Walk-in Customer').trim();
    const customerMobile = isCustomer ? req.user!.mobile : String(req.body.customer_mobile || '').trim();
    const initialStatus = isCustomer ? 'Pending Approval' : String(req.body.status || 'Approved');
    const payStatus = !isCustomer && req.body.mark_paid === 'true' ? 'Paid' : 'Pending';
    const ts = nowIso();
    const code = generatePrintCode();

    const file = req.file;
    const ins = db
      .prepare(
        `INSERT INTO print_requests (
          request_code, customer_user_id, customer_name, customer_mobile, service_type, service_option, custom_service_name,
          file_name, file_path, file_mime, file_size, page_count, copies, paper_size, duplex,
          unit_rate, extra_charge, total_amount, payment_method, payment_status, status, notes, handled_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        isCustomer ? req.user!.id : null,
        customerName,
        customerMobile,
        serviceType,
        serviceOption,
        calc.customName,
        file?.originalname || '',
        file?.filename || '',
        file?.mimetype || '',
        file?.size || 0,
        pageCount,
        copies,
        calc.paperSize,
        duplex,
        calc.unitRate,
        calc.extraCharge,
        calc.totalAmount,
        String(req.body.payment_method || 'cash'),
        payStatus,
        ['Pending Approval', 'Approved', 'Printing', 'Completed', 'Rejected'].includes(initialStatus)
          ? initialStatus
          : 'Pending Approval',
        String(req.body.notes || '').slice(0, 500),
        isCustomer ? '' : req.user!.full_name,
        ts,
        ts
      );

    const id = Number(ins.lastInsertRowid);
    if (payStatus === 'Paid') {
      db.prepare(
        `INSERT INTO payments (customer_name, source_type, source_id, provider, amount, status, transaction_ref, verified_by, verified_at, notes, created_at)
         VALUES (?, 'print', ?, ?, ?, 'Paid', ?, ?, ?, ?, ?)`
      ).run(
        customerName,
        id,
        String(req.body.payment_method || 'cash'),
        calc.totalAmount,
        code,
        req.user!.full_name,
        ts,
        `Print service (${calc.customName || serviceType}, ${pageCount}p × ${copies})`,
        ts
      );
    }

    if (isCustomer) {
      createNotification({
        event_type: 'print_request',
        title: `New print request ${code}`,
        message: `${customerName} uploaded ${file?.originalname || 'a document'} (${pageCount} pages × ${copies} copies). Manual approval required.`,
        voice_text: 'New print request received.',
        target_role: 'admin',
        reference_id: String(id),
      });
    }

    logAudit(req, 'create_print_request', 'print_request', id, { code, serviceType, totalAmount: calc.totalAmount });
    res.status(201).json({ request: db.prepare('SELECT * FROM print_requests WHERE id = ?').get(id) });
  });

  app.patch('/api/print-requests/:id', requireAuth, requireRole('admin', 'staff'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM print_requests WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Print request not found.' });
      return;
    }
    const settings = getStoreSettings();
    const serviceType = ['bw_print', 'color_print', 'xerox', 'scanning', 'custom'].includes(req.body.service_type)
      ? req.body.service_type
      : existing.service_type;
    const serviceOption = req.body.service_option !== undefined ? String(req.body.service_option) : existing.service_option || 'standard';
    const pageCount = Math.max(1, Number(req.body.page_count ?? existing.page_count) || 1);
    const copies = Math.max(1, Number(req.body.copies ?? existing.copies) || 1);
    const duplex = req.body.duplex !== undefined ? (req.body.duplex ? 1 : 0) : existing.duplex;

    const specsChanged =
      (req.body.service_type !== undefined && req.body.service_type !== existing.service_type) ||
      (req.body.service_option !== undefined && String(req.body.service_option) !== (existing.service_option || 'standard')) ||
      (req.body.page_count !== undefined && Number(req.body.page_count) !== Number(existing.page_count)) ||
      (req.body.copies !== undefined && Number(req.body.copies) !== Number(existing.copies)) ||
      (req.body.duplex !== undefined && (req.body.duplex ? 1 : 0) !== Number(existing.duplex));

    let unitRate = Number(existing.unit_rate);
    let extraCharge = Number(existing.extra_charge || 0);
    let customName = existing.custom_service_name || '';
    let totalAmount = Number(existing.total_amount);

    if (req.body.unit_rate !== undefined) {
      unitRate = round2(Number(req.body.unit_rate));
      extraCharge = req.body.extra_charge !== undefined ? round2(Number(req.body.extra_charge)) : extraCharge;
      totalAmount = round2(pageCount * copies * unitRate + extraCharge);
    } else if (specsChanged) {
      try {
        const calc = resolvePrintPricing(
          settings,
          serviceType,
          serviceOption,
          pageCount,
          copies,
          duplex,
          req.body.custom_service_id || customName
        );
        unitRate = calc.unitRate;
        extraCharge = calc.extraCharge;
        customName = calc.customName || customName;
        totalAmount = calc.totalAmount;
      } catch (err: any) {
        res.status(400).json({ error: err.message || 'Invalid print pricing configuration.' });
        return;
      }
    }

    const status = ['Pending Approval', 'Approved', 'Printing', 'Completed', 'Rejected'].includes(req.body.status)
      ? req.body.status
      : existing.status;
    const paymentStatus = ['Pending', 'Paid', 'Failed', 'Verification Required', 'Refunded'].includes(req.body.payment_status)
      ? req.body.payment_status
      : existing.payment_status;
    const paymentMethod = String(req.body.payment_method || existing.payment_method || 'cash');
    const ts = nowIso();

    db.prepare(
      `UPDATE print_requests
       SET service_type = ?, service_option = ?, custom_service_name = ?, page_count = ?, copies = ?, duplex = ?, unit_rate = ?, extra_charge = ?, total_amount = ?,
           status = ?, payment_status = ?, payment_method = ?, notes = ?, handled_by = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      serviceType,
      serviceOption,
      customName,
      pageCount,
      copies,
      duplex,
      unitRate,
      extraCharge,
      totalAmount,
      status,
      paymentStatus,
      paymentMethod,
      req.body.notes !== undefined ? String(req.body.notes).slice(0, 500) : existing.notes,
      req.user!.full_name,
      ts,
      id
    );

    if (existing.payment_status !== 'Paid' && paymentStatus === 'Paid') {
      db.prepare(
        `INSERT INTO payments (customer_name, source_type, source_id, provider, amount, status, transaction_ref, verified_by, verified_at, notes, created_at)
         VALUES (?, 'print', ?, ?, ?, 'Paid', ?, ?, ?, ?, ?)`
      ).run(
        existing.customer_name,
        id,
        paymentMethod,
        totalAmount,
        existing.request_code,
        req.user!.full_name,
        ts,
        `Print job ${existing.request_code}`,
        ts
      );
    }

    logAudit(req, 'update_print_request', 'print_request', id, { status, paymentStatus, totalAmount });
    res.json({ request: db.prepare('SELECT * FROM print_requests WHERE id = ?').get(id) });
  });

  app.get('/api/print-requests/:id/file', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM print_requests WHERE id = ?').get(id) as any;
    if (!row || !row.file_path) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (req.user!.role === 'customer' && row.customer_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    if (req.user!.role === 'delivery') {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const safeName = path.basename(row.file_path);
    const resolved = path.resolve(UPLOADS_DIR, safeName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Uploaded file is missing on server.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', row.file_mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.sendFile(resolved);
  });

  // =========================================================================
  // PAYMENTS (PAYTM QR, RAZORPAY REAL INTEGRATION, CASH, REFUNDS, WEBHOOKS)
  // =========================================================================
  app.get('/api/payments', requireAuth, requireAnyStaffPermission('viewPayments', 'paymentEntry'), (_req: AuthenticatedRequest, res: Response) => {
    const payments = db.prepare('SELECT * FROM payments ORDER BY id DESC LIMIT 300').all();
    res.json({ payments });
  });

  app.patch('/api/payments/:id/verify', requireAuth, requireStaffPermission('paymentEntry'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    const nextStatus = req.body.status;
    if (!['Paid', 'Failed', 'Verification Required', 'Pending'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid payment status.' });
      return;
    }
    const txRef = req.body.transaction_ref !== undefined ? String(req.body.transaction_ref).trim() : existing.transaction_ref;
    const notes = req.body.notes !== undefined ? String(req.body.notes).trim() : existing.notes;
    const ts = nowIso();

    if (nextStatus === 'Paid' && txRef && existing.source_type === 'order') {
      const dupPaid = db
        .prepare("SELECT id, invoice_number FROM payments WHERE status = 'Paid' AND transaction_ref = ? AND id != ? AND source_type = 'order' LIMIT 1")
        .get(txRef, id) as any;
      if (dupPaid) {
        res.status(409).json({
          error: `UTR / Reference "${txRef}" is already verified as Paid for invoice ${dupPaid.invoice_number || `#${dupPaid.id}`}.`,
        });
        return;
      }
    }

    db.transaction(() => {
      db.prepare(
        `UPDATE payments SET status = ?, transaction_ref = ?, notes = ?, verified_by = ?, verified_at = ? WHERE id = ?`
      ).run(nextStatus, txRef, notes, req.user!.full_name, nextStatus === 'Paid' ? ts : null, id);

      if (existing.order_id) {
        const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(existing.order_id) as any;
        if (order) {
          const paidAmt = nextStatus === 'Paid' ? order.total_amount : 0;
          db.prepare(
            'UPDATE orders SET payment_status = ?, paid_amount = ?, payment_reference = ?, updated_at = ? WHERE id = ?'
          ).run(nextStatus, paidAmt, txRef || order.payment_reference, ts, order.id);
        }
      } else if (existing.source_type === 'print' && existing.source_id) {
        db.prepare(
          'UPDATE print_requests SET payment_status = ?, handled_by = ?, updated_at = ? WHERE id = ?'
        ).run(nextStatus, req.user!.full_name, ts, existing.source_id);
      } else if (existing.source_type === 'water' && existing.source_id) {
        const waterRow = db.prepare('SELECT total_amount FROM water_deliveries WHERE id = ?').get(existing.source_id) as any;
        if (waterRow) {
          db.prepare(
            'UPDATE water_deliveries SET payment_status = ?, paid_amount = ?, updated_at = ? WHERE id = ?'
          ).run(nextStatus, nextStatus === 'Paid' ? waterRow.total_amount : 0, ts, existing.source_id);
        }
      }

      if (nextStatus === 'Paid') {
        createNotification({
          event_type: 'payment_received',
          title: `Payment verified (${existing.invoice_number || `#${id}`})`,
          message: `₹${Number(existing.amount).toFixed(2)} verified by ${req.user!.full_name}${txRef ? ` (Ref: ${txRef})` : ''}.`,
          voice_text: 'Payment received.',
          target_role: 'admin',
          reference_id: String(id),
        });
      }
    })();

    logAudit(req, 'verify_payment', 'payment', id, { status: nextStatus, txRef });
    res.json({ payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(id) });
  });

  // Customer / Operator UPI UTR / Reference Submission for Manual Verification
  app.post('/api/orders/:id/submit-utr', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const orderId = Number(req.params.id);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (req.user!.role === 'customer' && order.customer_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    if (req.user!.role === 'delivery') {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    if (order.order_status === 'Cancelled') {
      res.status(400).json({ error: 'Cancelled orders cannot accept UPI payments.' });
      return;
    }
    if (order.payment_status === 'Paid') {
      res.status(400).json({ error: 'This order is already marked as Paid.' });
      return;
    }

    const utrParsed = z
      .object({
        utr_number: z
          .string()
          .trim()
          .min(6, 'Enter a valid UPI Reference / UTR number (at least 6 characters).')
          .max(64, 'UTR / Reference number must be 64 characters or fewer.')
          .regex(/^[A-Za-z0-9._-]+$/, 'UTR number can only contain letters, numbers, hyphens, dots, or underscores.'),
        notes: z.string().max(250).optional().default(''),
      })
      .safeParse(req.body);

    if (!utrParsed.success) {
      res.status(400).json({ error: utrParsed.error.issues[0]?.message || 'Invalid UTR reference.' });
      return;
    }

    const utr = utrParsed.data.utr_number;
    const dupOrder = db
      .prepare("SELECT invoice_number FROM orders WHERE payment_status = 'Paid' AND payment_reference = ? AND id != ? LIMIT 1")
      .get(utr, orderId) as any;
    if (dupOrder) {
      res.status(409).json({
        error: `UTR "${utr}" was already used and verified on invoice ${dupOrder.invoice_number}. Please double-check your UPI receipt.`,
      });
      return;
    }

    const ts = nowIso();
    const noteText = utrParsed.data.notes
      ? `Customer UTR: ${utr} · ${utrParsed.data.notes}`
      : `Customer submitted UPI UTR ${utr} — awaiting manual store verification`;

    db.transaction(() => {
      db.prepare(
        `UPDATE orders
         SET payment_method = 'paytm_upi', payment_status = 'Verification Required', payment_reference = ?, updated_at = ?
         WHERE id = ?`
      ).run(utr, ts, orderId);

      const payRow = db.prepare('SELECT id FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1').get(orderId) as any;
      if (payRow) {
        db.prepare(
          `UPDATE payments
           SET provider = 'paytm_upi', status = 'Verification Required', transaction_ref = ?, notes = ?
           WHERE id = ?`
        ).run(utr, noteText, payRow.id);
      } else {
        db.prepare(
          `INSERT INTO payments (order_id, invoice_number, customer_id, customer_name, source_type, source_id, provider, amount, status, transaction_ref, notes, created_at)
           VALUES (?, ?, ?, ?, 'order', ?, 'paytm_upi', ?, 'Verification Required', ?, ?, ?)`
        ).run(
          order.id,
          order.invoice_number,
          order.customer_id ?? null,
          order.customer_name,
          order.id,
          order.total_amount,
          utr,
          noteText,
          ts
        );
      }

      createNotification({
        event_type: 'payment_verification',
        title: `UPI UTR submitted (${order.invoice_number})`,
        message: `${order.customer_name} submitted UTR ${utr} for ₹${Number(order.total_amount).toFixed(2)}. Manual verification required.`,
        voice_text: 'UPI reference received for payment verification.',
        target_role: 'admin',
        reference_id: String(order.id),
      });
    })();

    logAudit(req, 'submit_upi_utr', 'order', orderId, { invoice: order.invoice_number, utr });
    const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    updatedOrder.items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC').all(orderId);
    res.json({ order: updatedOrder });
  });

  // Real Server-Side Reverse Geocoding (Google Maps API if configured, else OpenStreetMap Nominatim; never invents fake addresses)
  app.get('/api/geocode/reverse', async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid numeric latitude and longitude coordinates are required.' });
      return;
    }

    const googleKey = (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
    let mapsQuotaHit = false;
    try {
      if (googleKey) {
        const gRes = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${lat},${lng}`)}&key=${encodeURIComponent(googleKey)}`,
          { signal: AbortSignal.timeout(5500) }
        );
        if (gRes.status === 429) {
          mapsQuotaHit = true;
        } else if (gRes.ok) {
          const gJson = (await gRes.json()) as any;
          if (gJson?.status === 'OVER_QUERY_LIMIT' || gJson?.status === 'RESOURCE_EXHAUSTED') {
            mapsQuotaHit = true;
          }
          const topResult = gJson?.results?.[0];
          const formatted = topResult?.formatted_address;
          if (formatted) {
            let postal = '';
            if (Array.isArray(topResult?.address_components)) {
              const comp = topResult.address_components.find((c: any) => Array.isArray(c?.types) && c.types.includes('postal_code'));
              if (comp?.long_name) postal = String(comp.long_name);
            }
            res.json({
              latitude: lat,
              longitude: lng,
              formatted_address: String(formatted),
              pincode: postal,
              provider: 'google_maps',
            });
            return;
          }
        }
      }

      const nomRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&addressdetails=1`,
        {
          headers: {
            'User-Agent': 'DhanamStoresSmartRetail/1.0 (A.Kurumbapalayam, Tamil Nadu)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(5500),
        }
      );
      if (!nomRes.ok) {
        res.status(502).json({ error: 'Address lookup service unavailable. GPS coordinates were captured — please type landmark details manually.' });
        return;
      }
      const nomJson = (await nomRes.json()) as any;
      if (!nomJson?.display_name) {
        res.status(422).json({ error: 'No street address returned for these GPS coordinates. Please enter address text manually.' });
        return;
      }
      res.json({
        latitude: lat,
        longitude: lng,
        formatted_address: String(nomJson.display_name),
        pincode: String(nomJson.address?.postcode || ''),
        provider: 'openstreetmap_nominatim',
        quota_exceeded: mapsQuotaHit || undefined,
      });
    } catch {
      if (mapsQuotaHit) {
        res.status(429).json({
          error: 'Google Maps Platform Geocoding quota reached.',
          quota_exceeded: true,
        });
        return;
      }
      res.status(502).json({
        error: 'Timed out while resolving address from coordinates. Your GPS coordinates are saved — enter address text manually.',
      });
    }
  });

  app.post('/api/payments/:id/refund', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const settings = getStoreSettings();
    if (!settings.refunds_enabled) {
      res.status(400).json({ error: 'Refunds are currently disabled in Payment Settings.' });
      return;
    }
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Payment not found.' });
      return;
    }
    const refundAmt = round2(Math.min(Number(req.body.amount || existing.amount), Number(existing.amount)));
    const reason = String(req.body.reason || 'Refund recorded by Store Admin').slice(0, 300);
    const ts = nowIso();

    db.transaction(() => {
      db.prepare(
        `UPDATE payments SET status = 'Refunded', refund_status = 'Refunded', refund_amount = ?, notes = ?, verified_by = ?, verified_at = ? WHERE id = ?`
      ).run(refundAmt, reason, req.user!.full_name, ts, id);

      if (existing.order_id) {
        db.prepare("UPDATE orders SET payment_status = 'Refunded', updated_at = ? WHERE id = ?").run(ts, existing.order_id);
      }
    })();

    logAudit(req, 'refund_payment', 'payment', id, { refundAmt, reason });
    res.json({ payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(id) });
  });

  // Real Razorpay Server-Side Order Creation (requires env credentials; NEVER fakes success)
  app.post('/api/payments/razorpay/create-order', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      res.status(503).json({
        configured: false,
        error: 'Razorpay credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured on the server. Add them in environment secrets to enable live online card/UPI checkout.',
      });
      return;
    }

    const orderId = Number(req.body.order_id);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as any;
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (req.user!.role === 'customer' && order.customer_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    try {
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(Number(order.total_amount) * 100), // paise
          currency: 'INR',
          receipt: order.invoice_number,
          notes: { store: 'DHANAM STORES', order_id: String(order.id) },
        }),
      });
      const rzpData = (await rzpRes.json()) as any;
      if (!rzpRes.ok) {
        res.status(502).json({ error: rzpData?.error?.description || 'Razorpay order creation failed.' });
        return;
      }
      db.prepare('UPDATE payments SET gateway_order_id = ? WHERE order_id = ?').run(rzpData.id, order.id);
      res.json({
        configured: true,
        key_id: keyId,
        razorpay_order_id: rzpData.id,
        amount: rzpData.amount,
        currency: 'INR',
        invoice_number: order.invoice_number,
      });
    } catch {
      res.status(502).json({ error: 'Could not reach Razorpay API.' });
    }
  });

  // Real Razorpay HMAC-SHA256 Payment Signature Verification
  app.post('/api/payments/razorpay/verify', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      res.status(503).json({ error: 'Razorpay secret is not configured.' });
      return;
    }
    const { order_id, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!order_id || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      res.status(400).json({ error: 'Missing Razorpay verification fields.' });
      return;
    }
    const targetOrder = db.prepare('SELECT id, customer_user_id FROM orders WHERE id = ?').get(Number(order_id)) as any;
    if (!targetOrder) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    if (req.user!.role === 'delivery' || (req.user!.role === 'customer' && targetOrder.customer_user_id !== req.user!.id)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedSig, 'hex');
    const actualBuf = Buffer.from(String(razorpay_signature), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      db.prepare("UPDATE orders SET payment_status = 'Failed', updated_at = ? WHERE id = ?").run(nowIso(), Number(order_id));
      db.prepare("UPDATE payments SET status = 'Failed' WHERE order_id = ?").run(Number(order_id));
      res.status(400).json({ error: 'Invalid payment signature. Order marked as Failed.' });
      return;
    }

    const ts = nowIso();
    db.transaction(() => {
      const ord = db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(order_id)) as any;
      if (!ord) throw new Error('Order not found');
      db.prepare(
        "UPDATE orders SET payment_status = 'Paid', paid_amount = total_amount, payment_reference = ?, updated_at = ? WHERE id = ?"
      ).run(String(razorpay_payment_id), ts, ord.id);
      db.prepare(
        "UPDATE payments SET status = 'Paid', gateway_order_id = ?, gateway_payment_id = ?, transaction_ref = ?, verified_by = 'Razorpay HMAC', verified_at = ? WHERE order_id = ?"
      ).run(String(razorpay_order_id), String(razorpay_payment_id), String(razorpay_payment_id), ts, ord.id);
    })();

    logAudit(req, 'razorpay_verified', 'order', String(order_id), { razorpay_payment_id });
    res.json({ verified: true, status: 'Paid' });
  });

  // Real Razorpay Webhook endpoint (verifies X-Razorpay-Signature)
  app.post('/api/payments/razorpay/webhook', (req, res) => {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET not configured.' });
      return;
    }
    const sig = String(req.headers['x-razorpay-signature'] || '');
    const rawBody = JSON.stringify(req.body || {});
    const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }
    const event = req.body?.event;
    const entity = req.body?.payload?.payment?.entity;
    if (event === 'payment.captured' && entity?.order_id) {
      const ts = nowIso();
      const pay = db.prepare('SELECT * FROM payments WHERE gateway_order_id = ?').get(String(entity.order_id)) as any;
      if (pay && pay.status !== 'Paid') {
        db.prepare(
          "UPDATE payments SET status = 'Paid', gateway_payment_id = ?, transaction_ref = ?, verified_by = 'Razorpay Webhook', verified_at = ? WHERE id = ?"
        ).run(String(entity.id || ''), String(entity.id || ''), ts, pay.id);
        if (pay.order_id) {
          db.prepare("UPDATE orders SET payment_status = 'Paid', paid_amount = total_amount, updated_at = ? WHERE id = ?").run(ts, pay.order_id);
        }
      }
    }
    res.json({ received: true });
  });

  // Official Paytm Merchant Notification Webhook (integration-ready, HMAC verified)
  app.post('/api/payments/paytm/webhook', (req, res) => {
    const secret = process.env.PAYTM_WEBHOOK_SECRET;
    if (!secret) {
      res.status(503).json({ error: 'PAYTM_WEBHOOK_SECRET not configured. Use manual Soundbox verification in the Payments tab.' });
      return;
    }
    const sig = String(req.headers['x-paytm-signature'] || '');
    const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body || {})).digest('hex');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid Paytm webhook signature.' });
      return;
    }
    const invoice = String(req.body?.ORDERID || '');
    const txnId = String(req.body?.TXNID || '');
    const status = String(req.body?.STATUS || '');
    if (invoice && status === 'TXN_SUCCESS') {
      const ts = nowIso();
      const ord = db.prepare('SELECT * FROM orders WHERE invoice_number = ?').get(invoice) as any;
      if (ord) {
        db.prepare(
          "UPDATE orders SET payment_status = 'Paid', paid_amount = total_amount, payment_reference = ?, updated_at = ? WHERE id = ?"
        ).run(txnId, ts, ord.id);
        db.prepare(
          "UPDATE payments SET status = 'Paid', transaction_ref = ?, verified_by = 'Paytm Webhook', verified_at = ? WHERE order_id = ?"
        ).run(txnId, ts, ord.id);
      }
    }
    res.json({ received: true });
  });

  // =========================================================================
  // COUNTER UTILITY SERVICES (MONEY TRANSFER & MOBILE RECHARGE)
  // =========================================================================
  app.get('/api/utilities', requireAuth, requireStaffPermission('paymentEntry'), (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM utility_transactions ORDER BY id DESC LIMIT 200').all();
    res.json({ transactions: rows });
  });

  const utilitySchema = z.object({
    service_type: z.enum(['money_transfer', 'mobile_recharge']),
    customer_name: z.string().min(1).max(120),
    customer_mobile: z.string().max(20).optional().default(''),
    recipient_or_operator: z.string().min(1).max(160),
    amount: z.number().positive(),
    service_fee: z.number().min(0).optional().default(0),
    payment_method: z.string().default('cash'),
    reference_no: z.string().max(100).optional().default(''),
    status: z.enum(['Pending', 'Completed', 'Failed']).default('Completed'),
    notes: z.string().max(400).optional().default(''),
  });

  app.post('/api/utilities', requireAuth, requireStaffPermission('paymentEntry'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = utilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid service record.' });
      return;
    }
    const d = parsed.data;
    const ts = nowIso();
    const ins = db
      .prepare(
        `INSERT INTO utility_transactions (service_type, customer_name, customer_mobile, recipient_or_operator, amount, service_fee, payment_method, reference_no, status, notes, recorded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.service_type,
        d.customer_name.trim(),
        d.customer_mobile.trim(),
        d.recipient_or_operator.trim(),
        round2(d.amount),
        round2(d.service_fee),
        d.payment_method,
        d.reference_no.trim() || `UTL-${Date.now().toString().slice(-6)}`,
        d.status,
        d.notes.trim(),
        req.user!.full_name,
        ts
      );
    const id = Number(ins.lastInsertRowid);
    if (d.status === 'Completed') {
      db.prepare(
        `INSERT INTO payments (customer_name, source_type, source_id, provider, amount, status, transaction_ref, verified_by, verified_at, notes, created_at)
         VALUES (?, 'utility', ?, ?, ?, 'Paid', ?, ?, ?, ?, ?)`
      ).run(
        d.customer_name.trim(),
        id,
        d.payment_method,
        round2(d.amount + d.service_fee),
        d.reference_no.trim() || `UTL-${id}`,
        req.user!.full_name,
        ts,
        `${d.service_type === 'money_transfer' ? 'Money Transfer' : 'Mobile Recharge'} (${d.recipient_or_operator})`,
        ts
      );
    }
    logAudit(req, 'utility_transaction', 'utility', id, { type: d.service_type, amount: d.amount, fee: d.service_fee });
    res.status(201).json({ transaction: db.prepare('SELECT * FROM utility_transactions WHERE id = ?').get(id) });
  });

  // =========================================================================
  // CUSTOMER PRODUCT REQUESTS (UNAVAILABLE ITEMS)
  // =========================================================================
  app.get('/api/product-requests', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.role === 'customer') {
      const rows = db
        .prepare('SELECT * FROM product_requests WHERE customer_user_id = ? ORDER BY id DESC LIMIT 100')
        .all(req.user!.id);
      res.json({ requests: rows });
      return;
    }
    if (req.user!.role === 'delivery') {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const rows = db.prepare('SELECT * FROM product_requests ORDER BY id DESC LIMIT 200').all();
    res.json({ requests: rows });
  });

  app.post('/api/product-requests', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const productName = String(req.body.product_name || '').trim();
    if (!productName) {
      res.status(400).json({ error: 'Product name is required.' });
      return;
    }
    const ts = nowIso();
    const isCust = req.user!.role === 'customer';
    const customerName = isCust ? req.user!.full_name : String(req.body.customer_name || 'Walk-in Customer').trim();
    const customerMobile = isCust ? req.user!.mobile : String(req.body.customer_mobile || '').trim();
    const ins = db
      .prepare(
        `INSERT INTO product_requests (customer_user_id, customer_name, customer_mobile, product_name, brand_or_details, quantity_needed, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`
      )
      .run(
        isCust ? req.user!.id : null,
        customerName,
        customerMobile,
        productName.slice(0, 150),
        String(req.body.brand_or_details || '').slice(0, 300),
        String(req.body.quantity_needed || '').slice(0, 60),
        ts,
        ts
      );
    createNotification({
      event_type: 'product_request',
      title: `Product request: ${productName}`,
      message: `Requested by ${customerName}.`,
      voice_text: 'New product request received.',
      target_role: 'admin',
      reference_id: String(ins.lastInsertRowid),
    });
    res.status(201).json({ request: db.prepare('SELECT * FROM product_requests WHERE id = ?').get(ins.lastInsertRowid) });
  });

  app.patch('/api/product-requests/:id', requireAuth, requireRole('admin', 'staff'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const status = String(req.body.status || '');
    if (!['Pending', 'Approved', 'Available', 'Rejected'].includes(status)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    db.prepare('UPDATE product_requests SET status = ?, admin_notes = ?, updated_at = ? WHERE id = ?').run(
      status,
      String(req.body.admin_notes || '').slice(0, 400),
      nowIso(),
      id
    );
    logAudit(req, 'update_product_request', 'product_request', id, { status });
    res.json({ request: db.prepare('SELECT * FROM product_requests WHERE id = ?').get(id) });
  });

  // =========================================================================
  // SUPPLIERS & CONFIRMED STOCK PURCHASES
  // =========================================================================
  app.get('/api/suppliers', requireAuth, requireStaffPermission('inventoryView'), (_req: AuthenticatedRequest, res: Response) => {
    const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY name ASC').all();
    const purchases = db.prepare('SELECT * FROM supplier_purchases ORDER BY id DESC LIMIT 150').all();
    res.json({ suppliers, purchases });
  });

  const supplierSchema = z.object({
    name: z.string().min(1).max(140),
    mobile: z.string().max(20).optional().default(''),
    email: z.string().max(120).optional().default(''),
    address: z.string().max(400).optional().default(''),
    gstin: z.string().max(30).optional().default(''),
    products_supplied: z.string().max(400).optional().default(''),
    notes: z.string().max(400).optional().default(''),
  });

  app.post('/api/suppliers', requireAuth, requireStaffPermission('inventoryEdit'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = supplierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid supplier data.' });
      return;
    }
    const d = parsed.data;
    const ts = nowIso();
    const ins = db
      .prepare(
        `INSERT INTO suppliers (name, mobile, email, address, gstin, products_supplied, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(d.name.trim(), d.mobile.trim(), d.email.trim(), d.address.trim(), d.gstin.trim(), d.products_supplied.trim(), d.notes.trim(), ts, ts);
    logAudit(req, 'create_supplier', 'supplier', Number(ins.lastInsertRowid), { name: d.name });
    res.status(201).json({ supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(ins.lastInsertRowid) });
  });

  app.post('/api/suppliers/:id/purchases', requireAuth, requireStaffPermission('inventoryEdit'), (req: AuthenticatedRequest, res: Response) => {
    const supplierId = Number(req.params.id);
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    const status = req.body.status === 'draft' ? 'draft' : 'confirmed';
    if (items.length === 0) {
      res.status(400).json({ error: 'Add at least one product item to record a purchase.' });
      return;
    }
    const ts = nowIso();

    try {
      const purchase = db.transaction(() => {
        const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId) as any;
        if (!supplier) throw new Error('Supplier not found.');

        let total = 0;
        const normalized: any[] = [];
        for (const it of items) {
          const prodId = Number(it.product_id);
          const qty = round2(Number(it.quantity));
          const unitCost = round2(Number(it.buying_price));
          if (!prodId || qty <= 0 || unitCost < 0) throw new Error('Invalid purchase item row.');
          const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(prodId) as any;
          if (!prod) throw new Error(`Product #${prodId} not found.`);
          const lineTotal = round2(qty * unitCost);
          total = round2(total + lineTotal);
          normalized.push({
            product_id: prod.id,
            english_name: prod.english_name,
            unit: prod.unit,
            quantity: qty,
            buying_price: unitCost,
            line_total: lineTotal,
          });
        }

        const paid = round2(Math.max(0, Math.min(Number(req.body.paid_amount || 0), total)));
        const balanceDue = round2(total - paid);
        const invoiceRef = String(req.body.invoice_ref || `PUR-${Date.now().toString().slice(-6)}`).trim();

        const ins = db
          .prepare(
            `INSERT INTO supplier_purchases (supplier_id, supplier_name, invoice_ref, items_json, total_amount, paid_amount, balance_due, payment_method, status, notes, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            supplierId,
            supplier.name,
            invoiceRef,
            JSON.stringify(normalized),
            total,
            paid,
            balanceDue,
            String(req.body.payment_method || 'cash'),
            status,
            String(req.body.notes || '').slice(0, 400),
            req.user!.full_name,
            ts
          );

        // Update inventory ONLY after CONFIRMED purchase entries!
        if (status === 'confirmed') {
          for (const row of normalized) {
            const prod = db.prepare('SELECT stock_quantity FROM products WHERE id = ?').get(row.product_id) as any;
            const prevQty = Number(prod.stock_quantity || 0);
            const nextQty = round2(prevQty + row.quantity);
            db.prepare('UPDATE products SET stock_quantity = ?, buying_price = ?, supplier_id = ?, supplier_name = ?, updated_at = ? WHERE id = ?').run(
              nextQty,
              row.buying_price,
              supplierId,
              supplier.name,
              ts,
              row.product_id
            );
            db.prepare(
              `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'purchase', ?, ?, ?)`
            ).run(
              row.product_id,
              row.english_name,
              row.quantity,
              prevQty,
              nextQty,
              `Supplier purchase (${supplier.name})`,
              invoiceRef,
              req.user!.full_name,
              ts
            );
          }

          if (balanceDue > 0) {
            db.prepare('UPDATE suppliers SET outstanding_balance = ROUND(outstanding_balance + ?, 2), updated_at = ? WHERE id = ?').run(
              balanceDue,
              ts,
              supplierId
            );
          }
        }
        return db.prepare('SELECT * FROM supplier_purchases WHERE id = ?').get(ins.lastInsertRowid);
      })();

      logAudit(req, 'supplier_purchase', 'supplier', supplierId, { status });
      res.status(201).json({ purchase });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Could not record purchase.' });
    }
  });

  app.post('/api/suppliers/:id/payments', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const supplierId = Number(req.params.id);
    const amount = round2(Number(req.body.amount || 0));
    if (amount <= 0) {
      res.status(400).json({ error: 'Payment amount must be positive.' });
      return;
    }
    const ts = nowIso();
    const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId) as any;
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found.' });
      return;
    }
    db.transaction(() => {
      db.prepare(
        `INSERT INTO supplier_payments (supplier_id, amount, payment_method, reference_no, notes, recorded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        supplierId,
        amount,
        String(req.body.payment_method || 'cash'),
        String(req.body.reference_no || '').trim(),
        String(req.body.notes || '').slice(0, 300),
        req.user!.full_name,
        ts
      );
      db.prepare('UPDATE suppliers SET outstanding_balance = MAX(0, ROUND(outstanding_balance - ?, 2)), updated_at = ? WHERE id = ?').run(
        amount,
        ts,
        supplierId
      );
    })();
    logAudit(req, 'supplier_payment', 'supplier', supplierId, { amount });
    res.status(201).json({ supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId) });
  });

  // =========================================================================
  // EXPENSES (FOR TRUE PROFIT & LOSS)
  // =========================================================================
  app.get('/api/expenses', requireAuth, requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
    res.json({ expenses: db.prepare('SELECT * FROM expenses ORDER BY expense_date DESC, id DESC LIMIT 200').all() });
  });

  app.post('/api/expenses', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const amount = round2(Number(req.body.amount || 0));
    const category = String(req.body.category || 'General').trim();
    const description = String(req.body.description || '').trim();
    if (amount <= 0 || !description) {
      res.status(400).json({ error: 'Expense description and positive amount are required.' });
      return;
    }
    const expenseDate = String(req.body.expense_date || istDateString());
    const ins = db
      .prepare(
        `INSERT INTO expenses (category, description, amount, payment_method, expense_date, recorded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(category, description.slice(0, 300), amount, String(req.body.payment_method || 'cash'), expenseDate, req.user!.full_name, nowIso());
    logAudit(req, 'create_expense', 'expense', Number(ins.lastInsertRowid), { category, amount });
    res.status(201).json({ expense: db.prepare('SELECT * FROM expenses WHERE id = ?').get(ins.lastInsertRowid) });
  });

  app.delete('/api/expenses/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    db.prepare('DELETE FROM expenses WHERE id = ?').run(Number(req.params.id));
    res.json({ deleted: true });
  });

  // =========================================================================
  // DASHBOARD ANALYTICS & REPORTS (100% REAL DATABASE CALCULATIONS)
  // =========================================================================
  app.get('/api/dashboard', requireAuth, requireRole('admin', 'staff'), (req: AuthenticatedRequest, res: Response) => {
    const range = String(req.query.range || '30d');
    const customFrom = String(req.query.from || '');
    const customTo = String(req.query.to || '');
    const todayIst = istDateString();

    const allOrders = db.prepare("SELECT * FROM orders WHERE order_status != 'Cancelled' ORDER BY created_at ASC").all() as any[];

    const toIstDate = (iso: string) => istDateString(new Date(iso));

    let fromDate = '';
    let toDate = todayIst;
    const now = new Date();
    if (range === 'today') {
      fromDate = todayIst;
    } else if (range === '7d') {
      fromDate = istDateString(new Date(now.getTime() - 6 * 86400000));
    } else if (range === '30d') {
      fromDate = istDateString(new Date(now.getTime() - 29 * 86400000));
    } else if (range === 'custom' && customFrom) {
      fromDate = customFrom;
      toDate = customTo || todayIst;
    } else {
      fromDate = '';
    }

    const inRange = (iso: string) => {
      const d = toIstDate(iso);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    };

    const filteredOrders = allOrders.filter((o) => inRange(o.created_at));
    const todayOrders = allOrders.filter((o) => toIstDate(o.created_at) === todayIst);

    const todaySales = round2(todayOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0));
    const todayCost = round2(todayOrders.reduce((s, o) => s + Number(o.cost_total || 0), 0));
    const todayExpensesRow = db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE expense_date = ?')
      .get(todayIst) as any;
    const todayProfit = round2(todaySales - todayCost - Number(todayExpensesRow?.total || 0));

    const totalRevenue = round2(filteredOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0));
    const totalOrders = filteredOrders.length;
    const pendingOrders = filteredOrders.filter((o) => o.order_status !== 'Delivered').length;
    const completedOrders = filteredOrders.filter((o) => o.order_status === 'Delivered').length;

    const custCount = (db.prepare('SELECT COUNT(*) as c FROM customers').get() as any)?.c ?? 0;
    const lowStockCount = (
      db
        .prepare('SELECT COUNT(*) as c FROM products WHERE is_active = 1 AND stock_quantity > 0 AND stock_quantity <= low_stock_threshold')
        .get() as any
    )?.c ?? 0;
    const outOfStockCount = (
      db.prepare('SELECT COUNT(*) as c FROM products WHERE is_active = 1 AND stock_quantity <= 0').get() as any
    )?.c ?? 0;

    const allPayments = db.prepare("SELECT * FROM payments WHERE status = 'Paid'").all() as any[];
    const rangePayments = allPayments.filter((p) => inRange(p.created_at));
    const cashPayments = round2(
      rangePayments.filter((p) => p.provider === 'cash').reduce((s, p) => s + Number(p.amount || 0), 0)
    );
    const onlinePayments = round2(
      rangePayments
        .filter((p) => ['paytm', 'razorpay', 'upi', 'paytm_upi'].includes(p.provider))
        .reduce((s, p) => s + Number(p.amount || 0), 0)
    );
    const outstandingCredit = round2(
      (db.prepare('SELECT COALESCE(SUM(outstanding_balance + water_balance), 0) as t FROM customers').get() as any)?.t ?? 0
    );

    // Daily Sales Series
    const dailyMap = new Map<string, { date: string; sales: number; profit: number; orders: number }>();
    for (const o of filteredOrders) {
      const d = toIstDate(o.created_at);
      const cur = dailyMap.get(d) || { date: d, sales: 0, profit: 0, orders: 0 };
      cur.sales = round2(cur.sales + Number(o.total_amount || 0));
      cur.profit = round2(cur.profit + (Number(o.total_amount || 0) - Number(o.cost_total || 0)));
      cur.orders += 1;
      dailyMap.set(d, cur);
    }

    // Weekly Sales Series
    const weeklyMap = new Map<string, { week: string; sales: number; orders: number }>();
    for (const o of filteredOrders) {
      const dt = new Date(o.created_at);
      const startOfWeek = new Date(dt);
      startOfWeek.setDate(dt.getDate() - dt.getDay());
      const wk = istDateString(startOfWeek);
      const cur = weeklyMap.get(wk) || { week: wk, sales: 0, orders: 0 };
      cur.sales = round2(cur.sales + Number(o.total_amount || 0));
      cur.orders += 1;
      weeklyMap.set(wk, cur);
    }

    // Monthly Sales Series
    const monthlyMap = new Map<string, { month: string; sales: number; profit: number; orders: number }>();
    for (const o of allOrders) {
      const m = toIstDate(o.created_at).slice(0, 7);
      const cur = monthlyMap.get(m) || { month: m, sales: 0, profit: 0, orders: 0 };
      cur.sales = round2(cur.sales + Number(o.total_amount || 0));
      cur.profit = round2(cur.profit + (Number(o.total_amount || 0) - Number(o.cost_total || 0)));
      cur.orders += 1;
      monthlyMap.set(m, cur);
    }

    // Best Selling Products & Category Sales
    const orderIds = new Set(filteredOrders.map((o) => o.id));
    const allItems = db
      .prepare(
        `SELECT oi.*, p.category
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id`
      )
      .all() as any[];

    const prodAgg = new Map<string, { name: string; quantity: number; revenue: number; profit: number }>();
    const catAgg = new Map<string, { category: string; revenue: number; quantity: number }>();

    for (const it of allItems) {
      if (!orderIds.has(it.order_id)) continue;
      const pCur = prodAgg.get(it.name) || { name: it.name, quantity: 0, revenue: 0, profit: 0 };
      pCur.quantity = round2(pCur.quantity + Number(it.quantity || 0));
      pCur.revenue = round2(pCur.revenue + Number(it.line_total || 0));
      pCur.profit = round2(pCur.profit + (Number(it.line_total || 0) - Number(it.buying_price || 0) * Number(it.quantity || 0)));
      prodAgg.set(it.name, pCur);

      const cat = it.item_type === 'combo' ? 'Combo Offers' : it.category || 'Other Products';
      const cCur = catAgg.get(cat) || { category: cat, revenue: 0, quantity: 0 };
      cCur.revenue = round2(cCur.revenue + Number(it.line_total || 0));
      cCur.quantity = round2(cCur.quantity + Number(it.quantity || 0));
      catAgg.set(cat, cCur);
    }

    const paymentBreakdownMap = new Map<string, { method: string; amount: number; count: number }>();
    for (const p of rangePayments) {
      const label =
        p.provider === 'cash'
          ? 'Cash'
          : p.provider === 'paytm' || p.provider === 'paytm_upi'
          ? 'Paytm / UPI'
          : p.provider === 'razorpay'
          ? 'Razorpay'
          : 'Other';
      const cur = paymentBreakdownMap.get(label) || { method: label, amount: 0, count: 0 };
      cur.amount = round2(cur.amount + Number(p.amount || 0));
      cur.count += 1;
      paymentBreakdownMap.set(label, cur);
    }
    if (outstandingCredit > 0) {
      paymentBreakdownMap.set('Credit Due', { method: 'Credit Due', amount: outstandingCredit, count: 0 });
    }

    const recentOrders = db
      .prepare('SELECT id, invoice_number, channel, customer_name, total_amount, payment_method, payment_status, order_status, created_at FROM orders ORDER BY id DESC LIMIT 8')
      .all();

    const lowStockProducts = db
      .prepare('SELECT id, english_name, tamil_name, category, stock_quantity, low_stock_threshold, unit, rack_number FROM products WHERE is_active = 1 AND stock_quantity <= low_stock_threshold ORDER BY stock_quantity ASC LIMIT 10')
      .all();

    const pendingPrintCount = (db.prepare("SELECT COUNT(*) as c FROM print_requests WHERE status = 'Pending Approval'").get() as any)?.c ?? 0;
    const pendingVerifyCount = (db.prepare("SELECT COUNT(*) as c FROM payments WHERE status = 'Verification Required'").get() as any)?.c ?? 0;

    const hideFin = req.user!.role === 'staff' && !req.user!.permissions.financialAccess;
    res.json({
      kpis: {
        today_sales: todaySales,
        today_profit: hideFin ? 0 : todayProfit,
        total_revenue: totalRevenue,
        total_orders: totalOrders,
        pending_orders: pendingOrders,
        completed_orders: completedOrders,
        total_customers: custCount,
        low_stock_products: lowStockCount,
        out_of_stock_products: outOfStockCount,
        cash_payments: hideFin ? 0 : cashPayments,
        online_payments: hideFin ? 0 : onlinePayments,
        outstanding_credit: hideFin ? 0 : outstandingCredit,
        pending_print_requests: pendingPrintCount,
        pending_payment_verifications: pendingVerifyCount,
      },
      charts: {
        daily: Array.from(dailyMap.values()).map((d) => (hideFin ? { ...d, profit: 0 } : d)),
        weekly: Array.from(weeklyMap.values()),
        monthly: Array.from(monthlyMap.values()).map((m) => (hideFin ? { ...m, profit: 0 } : m)),
        best_selling: Array.from(prodAgg.values())
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 8)
          .map((p) => (hideFin ? { ...p, profit: 0 } : p)),
        category_sales: Array.from(catAgg.values()).sort((a, b) => b.revenue - a.revenue),
        payment_analysis: hideFin ? [] : Array.from(paymentBreakdownMap.values()),
      },
      recent_orders: recentOrders,
      low_stock_list: lowStockProducts,
    });
  });

  app.get('/api/reports/full', requireAuth, requireStaffPermission('reportAccess'), (req: AuthenticatedRequest, res: Response) => {
    const from = String(req.query.from || '');
    const to = String(req.query.to || '');
    const toIst = (iso: string) => istDateString(new Date(iso));
    const inRange = (iso: string) => {
      const d = toIst(iso);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    };

    const orders = (db.prepare("SELECT * FROM orders WHERE order_status != 'Cancelled' ORDER BY id DESC").all() as any[]).filter((o) =>
      inRange(o.created_at)
    );
    const orderIds = new Set(orders.map((o) => o.id));
    const orderItems = (
      db
        .prepare('SELECT oi.*, p.category, p.product_code FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id')
        .all() as any[]
    ).filter((it) => orderIds.has(it.order_id));

    const expenses = (db.prepare('SELECT * FROM expenses ORDER BY expense_date DESC').all() as any[]).filter((e) => {
      if (from && e.expense_date < from) return false;
      if (to && e.expense_date > to) return false;
      return true;
    });

    const products = db.prepare('SELECT * FROM products WHERE is_active = 1 ORDER BY category, english_name').all() as any[];
    const customers = db.prepare('SELECT * FROM customers ORDER BY outstanding_balance DESC, full_name ASC').all() as any[];
    const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY outstanding_balance DESC, name ASC').all() as any[];
    const payments = (db.prepare('SELECT * FROM payments ORDER BY id DESC').all() as any[]).filter((p) => inRange(p.created_at));
    const water = (db.prepare('SELECT * FROM water_deliveries ORDER BY id DESC').all() as any[]).filter((w) => inRange(w.created_at));
    const prints = (db.prepare('SELECT * FROM print_requests ORDER BY id DESC').all() as any[]).filter((pr) => inRange(pr.created_at));
    const utilities = (db.prepare('SELECT * FROM utility_transactions ORDER BY id DESC').all() as any[]).filter((u) => inRange(u.created_at));

    const grossSales = round2(orders.reduce((s, o) => s + Number(o.subtotal || 0), 0));
    const discounts = round2(orders.reduce((s, o) => s + Number(o.discount_amount || 0), 0));
    const taxCollected = round2(orders.reduce((s, o) => s + Number(o.tax_amount || 0), 0));
    const netOrderSales = round2(orders.reduce((s, o) => s + Number(o.total_amount || 0), 0));
    const cogs = round2(orders.reduce((s, o) => s + Number(o.cost_total || 0), 0));
    const waterRevenue = round2(water.filter((w) => w.status !== 'Cancelled').reduce((s, w) => s + Number(w.total_amount || 0), 0));
    const printRevenue = round2(prints.filter((p) => p.status !== 'Rejected').reduce((s, p) => s + Number(p.total_amount || 0), 0));
    const utilityFees = round2(utilities.filter((u) => u.status === 'Completed').reduce((s, u) => s + Number(u.service_fee || 0), 0));
    const totalExpenses = round2(expenses.reduce((s, e) => s + Number(e.amount || 0), 0));
    const grossProfit = round2(netOrderSales - cogs + waterRevenue + printRevenue + utilityFees);
    const netProfit = round2(grossProfit - totalExpenses);

    // Product-level summary
    const prodMap = new Map<string, any>();
    for (const it of orderItems) {
      const key = `${it.item_type}-${it.product_id || it.combo_id || it.name}`;
      const cur = prodMap.get(key) || {
        name: it.name,
        category: it.item_type === 'combo' ? 'Combo Offers' : it.category || 'Other',
        unit: it.unit,
        quantity_sold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      };
      cur.quantity_sold = round2(cur.quantity_sold + Number(it.quantity));
      cur.revenue = round2(cur.revenue + Number(it.line_total));
      cur.cost = round2(cur.cost + Number(it.buying_price) * Number(it.quantity));
      cur.profit = round2(cur.revenue - cur.cost);
      prodMap.set(key, cur);
    }

    // Category-level summary
    const catMap = new Map<string, any>();
    for (const p of prodMap.values()) {
      const cur = catMap.get(p.category) || { category: p.category, items_sold: 0, revenue: 0, cost: 0, profit: 0 };
      cur.items_sold = round2(cur.items_sold + p.quantity_sold);
      cur.revenue = round2(cur.revenue + p.revenue);
      cur.cost = round2(cur.cost + p.cost);
      cur.profit = round2(cur.profit + p.profit);
      catMap.set(p.category, cur);
    }

    const hideFin = req.user!.role === 'staff' && !req.user!.permissions.financialAccess;

    res.json({
      financial_restricted: hideFin,
      pnl: {
        gross_sales: grossSales,
        discounts,
        tax_collected: taxCollected,
        net_order_sales: netOrderSales,
        cogs: hideFin ? 0 : cogs,
        water_revenue: waterRevenue,
        print_revenue: printRevenue,
        utility_fees: utilityFees,
        total_expenses: hideFin ? 0 : totalExpenses,
        gross_profit: hideFin ? 0 : grossProfit,
        net_profit: hideFin ? 0 : netProfit,
      },
      orders: hideFin ? orders.map((o) => ({ ...o, cost_total: 0 })) : orders,
      product_sales: Array.from(prodMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .map((p) => (hideFin ? { ...p, cost: 0, profit: 0 } : p)),
      category_sales: Array.from(catMap.values())
        .sort((a, b) => b.revenue - a.revenue)
        .map((c) => (hideFin ? { ...c, cost: 0, profit: 0 } : c)),
      inventory: products.map((p) => ({
        product_code: p.product_code,
        english_name: p.english_name,
        tamil_name: p.tamil_name,
        category: p.category,
        stock_quantity: p.stock_quantity,
        unit: p.unit,
        buying_price: hideFin ? 0 : p.buying_price,
        selling_price: p.selling_price,
        stock_cost_value: hideFin ? 0 : round2(Number(p.stock_quantity) * Number(p.buying_price)),
        stock_retail_value: round2(Number(p.stock_quantity) * Number(p.selling_price)),
        rack_number: p.rack_number,
        expiry_date: p.expiry_date || '',
      })),
      customers,
      credit_outstanding: customers.filter((c) => Number(c.outstanding_balance) > 0 || Number(c.water_balance) > 0),
      suppliers: hideFin ? [] : suppliers,
      payments: hideFin ? [] : payments,
      water,
      deliveries: orders.filter((o) => o.delivery_type === 'delivery'),
      prints,
      expenses: hideFin ? [] : expenses,
    });
  });

  // =========================================================================
  // NOTIFICATIONS
  // =========================================================================
  app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const rows =
      req.user!.role === 'admin' || req.user!.role === 'staff'
        ? db.prepare("SELECT * FROM notifications WHERE target_role IN ('admin','staff','all') ORDER BY id DESC LIMIT 50").all()
        : db
            .prepare('SELECT * FROM notifications WHERE target_user_id = ? ORDER BY id DESC LIMIT 30')
            .all(req.user!.id);
    res.json({ notifications: rows });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.role === 'admin' || req.user!.role === 'staff') {
      db.prepare("UPDATE notifications SET is_read = 1 WHERE target_role IN ('admin','staff','all')").run();
    } else {
      db.prepare('UPDATE notifications SET is_read = 1 WHERE target_user_id = ?').run(req.user!.id);
    }
    res.json({ ok: true });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // =========================================================================
  // SETTINGS, TEAM / STAFF PERMISSIONS, INTEGRATIONS, BACKUP, AUDIT LOGS
  // =========================================================================
  app.get('/api/settings', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ settings: getStoreSettings() });
  });

  app.get('/api/settings/public', (_req, res) => {
    const s = getStoreSettings();
    res.json({
      store_name: s.store_name,
      owner_name: s.owner_name,
      tagline: s.tagline,
      store_logo_url: s.store_logo_url,
      address_line1: s.address_line1,
      address_line2: s.address_line2,
      city_pincode: s.city_pincode,
      state_country: s.state_country,
      phone: s.phone,
      email: s.email,
      whatsapp_enabled: s.whatsapp_enabled,
      whatsapp_number: s.whatsapp_number,
      whatsapp_notify_order: s.whatsapp_notify_order,
      whatsapp_notify_status: s.whatsapp_notify_status,
      whatsapp_templates: s.whatsapp_templates,
      business_hours_confirmed: Boolean(s.business_hours_confirmed),
      business_hours_open: s.business_hours_confirmed ? s.business_hours_open : '',
      business_hours_close: s.business_hours_confirmed ? s.business_hours_close : '',
      is_holiday: s.is_holiday,
      holiday_note: s.holiday_note,
      currency: s.currency,
      currency_symbol: s.currency_symbol,
      timezone: s.timezone,
      categories: s.categories,
      delivery_enabled: s.delivery_enabled,
      min_order_amount: s.min_order_amount,
      delivery_charge: s.delivery_charge,
      delivery_charge_per_km: s.delivery_charge_per_km,
      min_delivery_charge: s.min_delivery_charge,
      max_delivery_distance_km: s.max_delivery_distance_km,
      additional_delivery_charge: s.additional_delivery_charge,
      free_delivery_threshold: s.free_delivery_threshold,
      delivery_distance_km: s.delivery_distance_km,
      store_lat: s.store_lat,
      store_lng: s.store_lng,
      area_delivery_charges: s.area_delivery_charges,
      delivery_time_slots: s.delivery_time_slots,
      payment_cash_enabled: s.payment_cash_enabled,
      payment_paytm_enabled: s.payment_paytm_enabled,
      payment_razorpay_enabled: s.payment_razorpay_enabled,
      paytm_upi_id: s.paytm_upi_id,
      paytm_merchant_name: s.paytm_merchant_name,
      paytm_qr_image_url: s.paytm_qr_image_url || '/assets/aistudio/WhatsApp_Image_2026-12-07_at_7.36.31_AM_d1699e72.jpeg',
      print_rate_bw: s.print_rate_bw,
      print_rate_color: s.print_rate_color,
      print_rate_xerox: s.print_rate_xerox,
      print_rate_scan: s.print_rate_scan,
      print_pricing: s.print_pricing,
      utility_pricing: s.utility_pricing,
      discounts: s.discounts,
      max_discount_pct: s.max_discount_pct,
      appearance: s.appearance,
    });
  });

  app.put('/api/settings', requireAuth, requireStaffPermission('accessSettings'), (req: AuthenticatedRequest, res: Response) => {
    try {
      const updated = saveStoreSettings(req.body || {}, req.user!.full_name);
      logAudit(req, 'update_settings', 'settings', 'main', {
        updated_keys: Object.keys(req.body || {}).slice(0, 20),
      });
      res.json({ settings: updated });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Invalid store configuration.' });
    }
  });

  app.post('/api/settings/reset', requireAuth, requireStaffPermission('accessSettings'), (req: AuthenticatedRequest, res: Response) => {
    const updated = resetStoreSettings(req.user!.full_name);
    logAudit(req, 'reset_settings', 'settings', 'main');
    res.json({ settings: updated });
  });

  app.get('/api/integrations/status', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const s = getStoreSettings();
    const agentRow = db
      .prepare('SELECT label, printer_name, last_seen_at FROM print_agent_tokens WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
      .get() as { label: string; printer_name: string; last_seen_at: string | null } | undefined;
    const sec = agentRow?.last_seen_at
      ? Math.max(0, Math.floor((Date.now() - new Date(agentRow.last_seen_at).getTime()) / 1000))
      : null;
    const agentConnected = sec !== null && sec <= 45;

    res.json({
      database: {
        engine: IS_EPHEMERAL_STORAGE ? 'SQLite (better-sqlite3, serverless /tmp mode)' : 'SQLite (better-sqlite3, WAL mode)',
        connected: fs.existsSync(DB_PATH),
        path: DB_PATH,
        ephemeral_storage: IS_EPHEMERAL_STORAGE,
        firebase_configured: Boolean(process.env.FIREBASE_PROJECT_ID),
        note: IS_EPHEMERAL_STORAGE
          ? 'Serverless temporary /tmp SQLite storage is active (data resets on cold start). Connect VITE_API_BASE_URL to a persistent Node server with your data/dhanam_stores.db for durable multi-session storage.'
          : 'All store records persist in the real local server SQLite database with ACID transactions. Export regular JSON backups or sync to Google Drive from Settings.',
      },
      razorpay: {
        configured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
        key_id_present: Boolean(process.env.RAZORPAY_KEY_ID),
        webhook_secret_present: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
      },
      paytm: {
        upi_qr_configured: Boolean(s.paytm_upi_id),
        merchant_api_configured: Boolean(process.env.PAYTM_MID && process.env.PAYTM_MERCHANT_KEY),
        webhook_configured: Boolean(process.env.PAYTM_WEBHOOK_SECRET),
        upi_id: s.paytm_upi_id,
      },
      whatsapp: {
        enabled: Boolean(s.whatsapp_enabled),
        number: s.whatsapp_number || s.phone,
        cloud_api_configured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
        phone_number_id_present: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID),
      },
      printer: {
        model: s.printer_model,
        mode: agentConnected
          ? `Windows Local Print Agent connected (${agentRow?.printer_name || 'Canon PIXMA G3010'}) + Browser Print Dialog`
          : 'Browser print dialog via Windows Canon G3010 driver (Local Print Agent offline / not started)',
        paper: 'A4 / Legal / A3',
      },
      google_maps: {
        configured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY),
        features: ['Maps JavaScript API', 'Places API (New)', 'Routes API', 'Geocoding API'],
      },
      google_drive: {
        configured: fs.existsSync(path.join(process.cwd(), 'firebase-applet-config.json')),
        auth_mode: 'Client-side Firebase Google OAuth',
      },
    });
  });

  // Delivery persons list (for Admin/Staff order & water assignment)
  app.get('/api/users/delivery-team', requireAuth, requireRole('admin', 'staff'), (_req: AuthenticatedRequest, res: Response) => {
    const rows = db
      .prepare(
        "SELECT id, employee_code, full_name, mobile, email, delivery_area, status, is_active FROM users WHERE role = 'delivery' AND is_active = 1 AND (status IS NULL OR status = 'active') ORDER BY full_name ASC"
      )
      .all();
    res.json({ delivery_persons: rows });
  });

  app.get('/api/users', requireAuth, requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
    const rows = db.prepare('SELECT * FROM users ORDER BY role ASC, full_name ASC').all() as any[];
    res.json({ users: rows.map(serializeUser) });
  });

  const createUserSchema = z.object({
    role: z.enum(['admin', 'staff', 'delivery']),
    employee_code: z.string().max(24).optional().default(''),
    full_name: z.string().min(2).max(120),
    email: z.string().email().max(150),
    mobile: z.string().min(7).max(20),
    password: z.string().min(6).max(128),
    address: z.string().max(400).optional().default(''),
    delivery_area: z.string().max(200).optional().default(''),
    status: z.enum(['active', 'inactive', 'suspended']).optional().default('active'),
    permissions: z.record(z.string(), z.boolean()).optional(),
    delivery_permissions: z.record(z.string(), z.boolean()).optional(),
  });

  app.post('/api/users', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user data.' });
      return;
    }
    const d = parsed.data;
    const emailLower = d.email.trim().toLowerCase();
    const exists = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(emailLower);
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const prefix = d.role === 'admin' ? 'ADM' : d.role === 'staff' ? 'STF' : 'DLV';
    const nextSeq = ((db.prepare('SELECT MAX(id) as m FROM users').get() as any)?.m ?? 0) + 1;
    const empCode = d.employee_code.trim()
      ? d.employee_code.trim().toUpperCase()
      : `${prefix}-${String(nextSeq).padStart(3, '0')}`;
    const dupCode = db.prepare("SELECT id FROM users WHERE UPPER(employee_code) = ? AND employee_code != ''").get(empCode);
    if (dupCode) {
      res.status(409).json({ error: `Employee ID "${empCode}" is already assigned.` });
      return;
    }

    const ts = nowIso();
    const activeInt = d.status === 'active' ? 1 : 0;
    const ins = db
      .prepare(
        `INSERT INTO users (role, employee_code, full_name, email, mobile, password_hash, address, delivery_area, status, permissions_json, delivery_permissions_json, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        d.role,
        empCode,
        d.full_name.trim(),
        emailLower,
        d.mobile.trim(),
        hashPassword(d.password),
        d.address.trim(),
        d.delivery_area.trim(),
        d.status,
        JSON.stringify(d.permissions || {}),
        JSON.stringify(d.delivery_permissions || {}),
        activeInt,
        ts,
        ts
      );
    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(ins.lastInsertRowid);
    logAudit(req, 'create_user', 'user', Number(ins.lastInsertRowid), { role: d.role, employee_code: empCode, email: emailLower });
    res.status(201).json({ user: serializeUser(created) });
  });

  app.patch('/api/users/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const ts = nowIso();
    let nextStatus = existing.status || (existing.is_active ? 'active' : 'inactive');
    if (req.body.status && ['active', 'inactive', 'suspended'].includes(String(req.body.status))) {
      nextStatus = String(req.body.status);
    } else if (req.body.is_active !== undefined) {
      nextStatus = req.body.is_active ? 'active' : 'inactive';
    }
    const isActive = nextStatus === 'active' ? 1 : 0;

    if (id === req.user!.id && !isActive) {
      res.status(400).json({ error: 'You cannot deactivate or suspend your own admin account.' });
      return;
    }
    const empCode =
      req.body.employee_code !== undefined
        ? String(req.body.employee_code).trim().toUpperCase().slice(0, 24)
        : existing.employee_code || '';
    if (empCode && empCode !== existing.employee_code) {
      const dupCode = db
        .prepare("SELECT id FROM users WHERE UPPER(employee_code) = ? AND id != ? AND employee_code != ''")
        .get(empCode, id);
      if (dupCode) {
        res.status(409).json({ error: `Employee ID "${empCode}" is already assigned.` });
        return;
      }
    }
    const permsJson = req.body.permissions ? JSON.stringify(req.body.permissions) : existing.permissions_json;
    const deliveryPermsJson = req.body.delivery_permissions
      ? JSON.stringify(req.body.delivery_permissions)
      : existing.delivery_permissions_json || '{}';
    const deliveryArea =
      req.body.delivery_area !== undefined ? String(req.body.delivery_area).trim().slice(0, 200) : existing.delivery_area || '';
    const newPasswordHash =
      req.body.password && String(req.body.password).length >= 6
        ? hashPassword(String(req.body.password))
        : existing.password_hash;

    db.prepare(
      `UPDATE users
       SET employee_code = ?, full_name = ?, mobile = ?, address = ?, delivery_area = ?, status = ?,
           permissions_json = ?, delivery_permissions_json = ?, is_active = ?, password_hash = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      empCode,
      req.body.full_name ? String(req.body.full_name).trim() : existing.full_name,
      req.body.mobile !== undefined ? String(req.body.mobile).trim() : existing.mobile,
      req.body.address !== undefined ? String(req.body.address).trim() : existing.address,
      deliveryArea,
      nextStatus,
      permsJson,
      deliveryPermsJson,
      isActive,
      newPasswordHash,
      ts,
      id
    );
    if (!isActive) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    logAudit(req, 'update_user', 'user', id, { status: nextStatus, is_active: Boolean(isActive) });
    res.json({ user: serializeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
  });

  app.get('/api/customers/users', requireAuth, requireRole('admin', 'staff'), (req: AuthenticatedRequest, res: Response) => {
    if (req.user!.role === 'staff' && !req.user!.permissions.customerRecords) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const rows = db
      .prepare("SELECT * FROM users WHERE role = 'customer' ORDER BY id DESC LIMIT 300")
      .all() as any[];
    res.json({ customer_users: rows.map(serializeUser) });
  });

  app.patch('/api/customers/:userId/account', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const userId = Number(req.params.userId);
    const existing = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'customer'").get(userId) as any;
    if (!existing) {
      res.status(404).json({ error: 'Customer account not found.' });
      return;
    }
    const nextStatus = ['active', 'inactive', 'suspended'].includes(String(req.body.status || ''))
      ? String(req.body.status)
      : existing.status || 'active';
    const isActive = nextStatus === 'active' ? 1 : 0;
    const ts = nowIso();
    db.prepare('UPDATE users SET status = ?, is_active = ?, updated_at = ? WHERE id = ?').run(
      nextStatus,
      isActive,
      ts,
      userId
    );
    if (!isActive) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }
    logAudit(req, 'update_customer_account', 'user', userId, { status: nextStatus });
    res.json({ user: serializeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId)) });
  });

  app.get('/api/audit-logs', requireAuth, requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200').all();
    res.json({ logs });
  });

  app.get('/api/backup/export', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const snapshot = {
      exported_at: nowIso(),
      store: 'DHANAM STORES',
      settings: getStoreSettings(),
      suppliers: db.prepare('SELECT * FROM suppliers').all(),
      products: db.prepare('SELECT * FROM products').all(),
      combos: db.prepare('SELECT * FROM combos').all(),
      combo_items: db.prepare('SELECT * FROM combo_items').all(),
      customers: db.prepare('SELECT * FROM customers').all(),
      customer_ledger: db.prepare('SELECT * FROM customer_ledger').all(),
      orders: db.prepare('SELECT * FROM orders').all(),
      order_items: db.prepare('SELECT * FROM order_items').all(),
      payments: db.prepare('SELECT * FROM payments').all(),
      water_deliveries: db.prepare('SELECT * FROM water_deliveries').all(),
      print_requests: db.prepare('SELECT * FROM print_requests').all(),
      product_requests: db.prepare('SELECT * FROM product_requests').all(),
      utility_transactions: db.prepare('SELECT * FROM utility_transactions').all(),
      expenses: db.prepare('SELECT * FROM expenses').all(),
      supplier_purchases: db.prepare('SELECT * FROM supplier_purchases').all(),
      supplier_payments: db.prepare('SELECT * FROM supplier_payments').all(),
      stock_adjustments: db.prepare('SELECT * FROM stock_adjustments').all(),
    };
    logAudit(req, 'export_backup', 'database', 'full');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="dhanam-stores-backup-${istDateString()}.json"`);
    res.send(JSON.stringify(snapshot, null, 2));
  });
}
