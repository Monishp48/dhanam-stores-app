import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  db,
  DB_PATH,
  IS_EPHEMERAL_STORAGE,
  UPLOADS_DIR,
  createNotification,
  generateProductCode,
  getStoreSettings,
  initDatabase,
  nowIso,
  reserveNextBillNumber,
} from './db.ts';
import {
  clearSessionCookie,
  cookieCsrfMiddleware,
  createSession,
  hashPassword,
  isOriginAllowed,
  logAudit,
  requireAnyStaffPermission,
  requireAuth,
  requireRole,
  requireStaffPermission,
  revokeSession,
  serializeUser,
  setSessionCookie,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  enrichCombo,
  executeCheckoutTransaction,
  getOrderWithItems,
  round2,
} from './helpers.ts';
import { registerSecondaryRoutes } from './routes/secondary.ts';
import { registerUpgradeRoutes } from './routes/upgrade.ts';
import { registerBulkAndAiRoutes } from './routes/bulkAndAi.ts';
import { registerVerificationRoutes } from './routes/verification.ts';
import { registerOffersAndPricingRoutes } from './routes/offersAndPricing.ts';
import { attachVariantsToProducts, registerVariantRoutes } from './routes/variants.ts';
import { ORDER_STATUSES } from '../src/types.ts';

initDatabase();

// Optional initial Admin bootstrap when ADMIN_INITIAL_PASSWORD env secret is provided and 0 admins exist
function seedInitialAdminFromEnv(): void {
  const initPass = process.env.ADMIN_INITIAL_PASSWORD;
  if (!initPass || initPass.length < 6) return;
  const adminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;
  if (adminCount > 0) return;
  const ts = nowIso();
  db.prepare(
    `INSERT INTO users (role, employee_code, full_name, email, mobile, password_hash, address, permissions_json, status, is_active, created_at, updated_at)
     VALUES ('admin', 'ADM-001', 'Dhanam', 'kmtraders1826@gmail.com', '9944491416', ?, 'A.Kurumbapalayam Bus Stop, Cheyur - 641655', '{}', 'active', 1, ?, ?)`
  ).run(hashPassword(initPass), ts, ts);
}
seedInitialAdminFromEnv();

export const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Safe security headers compatible with iframe previews + strict cache-control for authenticated API data
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Origin-validated CORS for cross-origin Vercel <-> hosted API deployments (never wildcard on credentialed endpoints)
app.use('/api', (req, res, next) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
  if (origin && isOriginAllowed(req, origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, X-Print-Agent-Token'
    );
  }
  if (req.method.toUpperCase() === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use('/api', cookieCsrfMiddleware);

app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'dhanam-stores-api',
    database_connected: fs.existsSync(DB_PATH),
    ephemeral_storage: IS_EPHEMERAL_STORAGE,
    timestamp: nowIso(),
  });
});

// Safe disk storage confined inside UPLOADS_DIR with random UUID filenames
const imageMimeAllow = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const printMimeAllow = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
]);

const makeStorage = () =>
  multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '');
      const allowedExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf', '.txt'].includes(ext)
        ? ext
        : '';
      cb(null, `${crypto.randomUUID()}${allowedExt}`);
    },
  });

const imageUpload = multer({
  storage: makeStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (imageMimeAllow.has(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPG, PNG, WebP, or GIF images are allowed (max 5 MB).'));
  },
});

const printUpload = multer({
  storage: makeStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (printMimeAllow.has(file.mimetype)) cb(null, true);
    else cb(new Error('Supported print documents: PDF, JPG, PNG, WebP, TXT (max 20 MB).'));
  },
});

// =========================================================================
// AUTHENTICATION ROUTES (4 INDEPENDENT ROLE PORTALS + FIRST-RUN ADMIN CLAIM)
// =========================================================================
app.get('/api/auth/status', (_req, res) => {
  const adminRow = db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as {
    c: number;
  };
  res.json({
    hasAdmin: adminRow.c > 0,
    envPasscodeConfigured: Boolean(process.env.ADMIN_PASSCODE),
    adminInitialPasswordConfigured: Boolean(process.env.ADMIN_INITIAL_PASSWORD),
    firebaseConfigured: Boolean(process.env.FIREBASE_PROJECT_ID),
    ephemeralStorage: IS_EPHEMERAL_STORAGE,
  });
});

const setupAdminSchema = z.object({
  full_name: z.string().min(2).max(120),
  email: z.string().email().max(150),
  mobile: z.string().min(7).max(20),
  password: z.string().min(6).max(128),
});

app.post('/api/auth/setup-admin', (req: AuthenticatedRequest, res: Response) => {
  const parsed = setupAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin details.' });
    return;
  }
  const d = parsed.data;
  try {
    const result = db.transaction(() => {
      const existing = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
      if (existing) {
        throw new Error('Store Admin account is already claimed. Please sign in.');
      }
      const emailLower = d.email.trim().toLowerCase();
      const dupEmail = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? LIMIT 1').get(emailLower);
      if (dupEmail) {
        throw new Error('An account with this email already exists. Please use a different Admin email.');
      }
      const ts = nowIso();
      const ins = db
        .prepare(
          `INSERT INTO users (role, employee_code, full_name, email, mobile, password_hash, address, permissions_json, status, is_active, created_at, updated_at)
           VALUES ('admin', 'ADM-001', ?, ?, ?, ?, 'A.Kurumbapalayam Bus Stop, Cheyur - 641655', '{}', 'active', 1, ?, ?)`
        )
        .run(d.full_name.trim(), emailLower, d.mobile.trim(), hashPassword(d.password), ts, ts);
      const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(ins.lastInsertRowid);
      const session = createSession(Number(ins.lastInsertRowid), String(req.headers['user-agent'] || ''), true);
      return { user: serializeUser(userRow), token: session.token, expiresAt: session.expiresAt };
    })();

    req.user = result.user;
    setSessionCookie(req, res, result.token, true);
    logAudit(req, 'admin_claimed', 'user', result.user.id, { email: result.user.email });
    res.status(201).json(result);
  } catch (err: any) {
    res.status(409).json({ error: err.message || 'Could not create admin account.' });
  }
});

const registerCustomerSchema = z.object({
  full_name: z.string().min(2).max(120),
  email: z.string().email().max(150),
  mobile: z.string().min(7).max(20),
  password: z.string().min(6).max(128),
  address: z.string().min(5).max(500),
  pincode: z.string().max(12).optional().default('641655'),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  notification_consent: z.boolean().optional().default(false),
});

app.post('/api/auth/register-customer', (req: AuthenticatedRequest, res: Response) => {
  const parsed = registerCustomerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please complete all required fields.' });
    return;
  }
  const d = parsed.data;
  const emailLower = d.email.trim().toLowerCase();
  const mobileTrim = d.mobile.trim();
  const mobileDigits = mobileTrim.replace(/\D/g, '').slice(-10);

  const exists = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(emailLower);
  if (exists) {
    res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    return;
  }
  if (mobileDigits.length >= 10) {
    const mobileExists = db
      .prepare(
        "SELECT id FROM users WHERE mobile != '' AND SUBSTR(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(mobile,' ',''),'+91',''),'-',''),'(',''),')',''),'.',''), -10) = ? LIMIT 1"
      )
      .get(mobileDigits);
    if (mobileExists) {
      res.status(409).json({ error: 'An account with this mobile number already exists. Please sign in.' });
      return;
    }
  }

  const ts = nowIso();
  const result = db.transaction(() => {
    const ins = db
      .prepare(
        `INSERT INTO users (role, full_name, email, mobile, password_hash, address, latitude, longitude, notification_consent, status, is_active, created_at, updated_at)
         VALUES ('customer', ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?)`
      )
      .run(
        d.full_name.trim(),
        emailLower,
        mobileTrim,
        hashPassword(d.password),
        d.address.trim(),
        d.latitude ?? null,
        d.longitude ?? null,
        d.notification_consent ? 1 : 0,
        ts,
        ts
      );
    const userId = Number(ins.lastInsertRowid);

    // Link or create customer ledger profile
    const existingCust = db
      .prepare("SELECT id FROM customers WHERE user_id IS NULL AND mobile != '' AND mobile = ? LIMIT 1")
      .get(mobileTrim) as { id: number } | undefined;

    if (existingCust) {
      db.prepare('UPDATE customers SET user_id = ?, email = ?, address = ?, updated_at = ? WHERE id = ?').run(
        userId,
        emailLower,
        d.address.trim(),
        ts,
        existingCust.id
      );
    } else {
      db.prepare(
        `INSERT INTO customers (user_id, full_name, mobile, email, address, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(userId, d.full_name.trim(), mobileTrim, emailLower, d.address.trim(), ts, ts);
    }

    // Save default delivery address
    db.prepare(
      `INSERT INTO customer_addresses (user_id, label, address_line, pincode, latitude, longitude, is_default, created_at)
       VALUES (?, 'Home', ?, ?, ?, ?, 1, ?)`
    ).run(userId, d.address.trim(), (d.pincode || '641655').slice(0, 12), d.latitude ?? null, d.longitude ?? null, ts);

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const session = createSession(userId, String(req.headers['user-agent'] || ''), true);
    return { user: serializeUser(userRow), token: session.token, expiresAt: session.expiresAt };
  })();

  req.user = result.user;
  setSessionCookie(req, res, result.token, true);
  logAudit(req, 'customer_registered', 'user', result.user.id, { email: emailLower });
  res.status(201).json(result);
});

function findUserByLoginIdentifier(rawIdentifier: string, portalRole?: string): any | null {
  const trim = rawIdentifier.trim();
  if (!trim) return null;
  const lower = trim.toLowerCase();
  const digits = trim.replace(/\D/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;

  const candidates = db
    .prepare(
      `SELECT * FROM users
       WHERE LOWER(email) = ?
          OR (employee_code != '' AND UPPER(employee_code) = UPPER(?))
          OR (mobile != '' AND (mobile = ? OR (? != '' AND LENGTH(?) >= 7 AND SUBSTR(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(mobile,' ',''),'+91',''),'-',''),'(',''),')',''),'.',''), -10) = ?)))
          OR (role = 'admin' AND LOWER(full_name) = ?)`
    )
    .all(lower, trim, trim, last10, last10, last10, lower) as any[];

  if (candidates.length === 0) return null;
  if (portalRole) {
    const exactRole = candidates.find((c) => c.role === portalRole);
    if (exactRole) return exactRole;
  }
  return candidates[0];
}

const loginSchema = z
  .object({
    identifier: z.string().min(1).max(160).optional(),
    email: z.string().min(1).max(160).optional(),
    password: z.string().min(1).max(160),
    portal_role: z.enum(['admin', 'staff', 'delivery', 'customer']).optional(),
    remember_me: z.boolean().optional().default(true),
  })
  .refine((v) => Boolean((v.identifier || v.email || '').trim()), {
    message: 'Please enter your login ID, email, or mobile number.',
  });

app.post('/api/auth/login', (req: AuthenticatedRequest, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please enter valid sign-in credentials.' });
    return;
  }
  const { password, portal_role, remember_me } = parsed.data;
  const identifier = (parsed.data.identifier || parsed.data.email || '').trim();
  const row = findUserByLoginIdentifier(identifier, portal_role);

  if (!row) {
    res.status(401).json({ error: 'Account not found or incorrect password. Please check your details and try again.' });
    return;
  }

  const rowStatus = row.status || (row.is_active ? 'active' : 'inactive');
  if (!row.is_active || rowStatus !== 'active') {
    res.status(403).json({
      error:
        rowStatus === 'suspended'
          ? 'Your account has been temporarily suspended by Store Admin. Please contact 9944491416.'
          : 'Your account is inactive. Please contact Store Admin for assistance.',
    });
    return;
  }

  if (portal_role && row.role !== portal_role) {
    // Reject cross-portal login cleanly without disclosing internal portal URLs to customer portals
    res.status(403).json({
      error:
        portal_role === 'customer'
          ? 'This account is not a Customer Shopping account. Please sign in with a registered customer email or mobile.'
          : `Access denied for this portal. These credentials belong to a ${row.role} account.`,
    });
    return;
  }

  // Optional env ADMIN_PASSCODE override for admin accounts (never client-side)
  let valid = verifyPassword(password, row.password_hash);
  if (!valid && row.role === 'admin' && process.env.ADMIN_PASSCODE) {
    const a = Buffer.from(password);
    const b = Buffer.from(process.env.ADMIN_PASSCODE);
    valid = a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  if (!valid) {
    res.status(401).json({ error: 'Incorrect password. Please check your password or request a reset.' });
    return;
  }

  const loginAt = nowIso();
  db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(loginAt, loginAt, row.id);
  const refreshedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(row.id);

  const session = createSession(row.id, String(req.headers['user-agent'] || ''), Boolean(remember_me));
  const user = serializeUser(refreshedRow);
  req.user = user;
  setSessionCookie(req, res, session.token, Boolean(remember_me));
  logAudit(req, 'login', 'user', user.id, { role: user.role, portal: portal_role || 'unspecified' });
  res.json({ user, token: session.token, expiresAt: session.expiresAt });
});

app.post('/api/auth/forgot-password', (req: AuthenticatedRequest, res: Response) => {
  const identifier = String(req.body?.identifier || '').trim();
  const portalRole = ['customer', 'admin', 'staff', 'delivery'].includes(String(req.body?.portal_role || ''))
    ? String(req.body.portal_role)
    : undefined;
  if (!identifier || identifier.length < 3) {
    res.status(400).json({ error: 'Enter your registered email, mobile number, or staff ID.' });
    return;
  }
  const userRow = findUserByLoginIdentifier(identifier, portalRole);
  if (userRow && (!portalRole || userRow.role === portalRole)) {
    const ts = nowIso();
    db.prepare(
      `INSERT INTO password_reset_requests (user_id, identifier, role, status, created_at)
       VALUES (?, ?, ?, 'Pending', ?)`
    ).run(userRow.id, identifier.slice(0, 120), userRow.role, ts);

    createNotification({
      event_type: 'password_reset',
      title: `Password reset request (${userRow.full_name})`,
      message: `${userRow.role.toUpperCase()} user (${identifier}) requested a password reset code. Open Team / Customers to issue a one-time code.`,
      target_role: 'admin',
      reference_id: String(userRow.id),
    });
  }
  res.json({
    ok: true,
    message:
      'Reset request submitted. Store Admin will verify your account and provide a one-time reset code (or call 9944491416 for urgent help).',
  });
});

app.post('/api/auth/reset-password', (req: AuthenticatedRequest, res: Response) => {
  const identifier = String(req.body?.identifier || '').trim();
  const resetCode = String(req.body?.reset_code || '').trim().toUpperCase();
  const newPassword = String(req.body?.new_password || '');
  const portalRole = ['customer', 'admin', 'staff', 'delivery'].includes(String(req.body?.portal_role || ''))
    ? String(req.body.portal_role)
    : undefined;

  if (!identifier || resetCode.length < 6 || newPassword.length < 6) {
    res.status(400).json({
      error: 'Enter your account ID/email/mobile, 8-character reset code, and a new password (min 6 characters).',
    });
    return;
  }

  const userRow = findUserByLoginIdentifier(identifier, portalRole);
  if (!userRow || (portalRole && userRow.role !== portalRole)) {
    res.status(400).json({ error: 'Invalid reset code or account identifier.' });
    return;
  }

  const codeHash = crypto.createHash('sha256').update(resetCode).digest('hex');
  const reqRow = db
    .prepare(
      `SELECT * FROM password_reset_requests
       WHERE user_id = ? AND status = 'Issued' AND token_hash = ?
       ORDER BY id DESC LIMIT 1`
    )
    .get(userRow.id, codeHash) as any;

  if (!reqRow) {
    res.status(400).json({ error: 'Invalid or unissued reset code. Please obtain a fresh code from Store Admin.' });
    return;
  }
  if (reqRow.expires_at && new Date(reqRow.expires_at).getTime() < Date.now()) {
    db.prepare("UPDATE password_reset_requests SET status = 'Expired' WHERE id = ?").run(reqRow.id);
    res.status(400).json({ error: 'This reset code has expired. Please request a new reset code.' });
    return;
  }

  const ts = nowIso();
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      hashPassword(newPassword),
      ts,
      userRow.id
    );
    db.prepare("UPDATE password_reset_requests SET status = 'Completed', resolved_at = ? WHERE id = ?").run(
      ts,
      reqRow.id
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userRow.id);
  })();

  req.user = serializeUser(userRow);
  logAudit(req, 'reset_password_completed', 'user', userRow.id);
  res.json({ ok: true, message: 'Password updated successfully. You can now sign in with your new password.' });
});

app.get('/api/password-reset-requests', requireAuth, requireRole('admin'), (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT pr.id, pr.user_id, pr.identifier, pr.role, pr.status, pr.expires_at, pr.created_at, pr.resolved_by, pr.resolved_at,
              u.full_name, u.email, u.mobile, u.employee_code
       FROM password_reset_requests pr
       JOIN users u ON u.id = pr.user_id
       ORDER BY pr.id DESC LIMIT 100`
    )
    .all();
  res.json({ requests: rows });
});

app.post('/api/password-reset-requests/:id/issue-code', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM password_reset_requests WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Password reset request not found.' });
    return;
  }
  const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
  const codeHash = crypto.createHash('sha256').update(rawCode).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.prepare(
    `UPDATE password_reset_requests
     SET token_hash = ?, status = 'Issued', expires_at = ?, resolved_by = ?
     WHERE id = ?`
  ).run(codeHash, expiresAt, req.user!.full_name, id);
  logAudit(req, 'issue_password_reset_code', 'user', existing.user_id, { request_id: id });
  res.json({ reset_code: rawCode, expires_at: expiresAt });
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.sessionTokenHash) revokeSession(req.sessionTokenHash);
  clearSessionCookie(req, res);
  logAudit(req, 'logout', 'user', req.user!.id);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as any;
  const ts = nowIso();
  const fullName = req.body.full_name ? String(req.body.full_name).trim().slice(0, 120) : existing.full_name;
  const mobile = req.body.mobile !== undefined ? String(req.body.mobile).trim().slice(0, 20) : existing.mobile;
  const address = req.body.address !== undefined ? String(req.body.address).trim().slice(0, 500) : existing.address;
  const lat = req.body.latitude !== undefined ? req.body.latitude : existing.latitude;
  const lng = req.body.longitude !== undefined ? req.body.longitude : existing.longitude;
  const consent =
    req.body.notification_consent !== undefined
      ? req.body.notification_consent
        ? 1
        : 0
      : existing.notification_consent;

  db.prepare(
    'UPDATE users SET full_name = ?, mobile = ?, address = ?, latitude = ?, longitude = ?, notification_consent = ?, updated_at = ? WHERE id = ?'
  ).run(fullName, mobile, address, lat, lng, consent, ts, req.user!.id);

  if (existing.role === 'customer') {
    db.prepare('UPDATE customers SET full_name = ?, mobile = ?, address = ?, updated_at = ? WHERE user_id = ?').run(
      fullName,
      mobile,
      address,
      ts,
      req.user!.id
    );
  }
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id);
  res.json({ user: serializeUser(updated) });
});

app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const currentPassword = String(req.body.current_password || '');
  const newPassword = String(req.body.new_password || '');
  if (!currentPassword || newPassword.length < 6) {
    res.status(400).json({ error: 'Current password and new password (min 6 characters) are required.' });
    return;
  }
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as any;
  if (!userRow || !verifyPassword(currentPassword, userRow.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
    hashPassword(newPassword),
    nowIso(),
    req.user!.id
  );
  logAudit(req, 'change_password', 'user', req.user!.id);
  res.json({ ok: true });
});

// =========================================================================
// CUSTOMER ADDRESSES & WISHLIST
// =========================================================================
app.get('/api/customer/addresses', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM customer_addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC')
    .all(req.user!.id);
  res.json({ addresses: rows });
});

app.post('/api/customer/addresses', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const addressLine = String(req.body.address_line || '').trim();
  if (addressLine.length < 4) {
    res.status(400).json({ error: 'Please enter a complete delivery address.' });
    return;
  }
  const ts = nowIso();
  const isDefault = req.body.is_default ? 1 : 0;
  if (isDefault) {
    db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
  }
  const ins = db
    .prepare(
      `INSERT INTO customer_addresses (user_id, label, address_line, landmark, pincode, latitude, longitude, is_default, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user!.id,
      String(req.body.label || 'Home').slice(0, 40),
      addressLine.slice(0, 400),
      String(req.body.landmark || '').slice(0, 150),
      String(req.body.pincode || '641655').slice(0, 12),
      req.body.latitude ?? null,
      req.body.longitude ?? null,
      isDefault,
      ts
    );
  res.status(201).json({ address: db.prepare('SELECT * FROM customer_addresses WHERE id = ?').get(ins.lastInsertRowid) });
});

app.delete('/api/customer/addresses/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM customer_addresses WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ deleted: true });
});

app.get('/api/customer/wishlist', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT product_id FROM wishlists WHERE user_id = ?')
    .all(req.user!.id) as Array<{ product_id: number }>;
  res.json({ product_ids: rows.map((r) => r.product_id) });
});

app.post('/api/customer/wishlist/toggle', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const productId = Number(req.body.product_id);
  const exists = db
    .prepare('SELECT id FROM wishlists WHERE user_id = ? AND product_id = ?')
    .get(req.user!.id, productId) as { id: number } | undefined;
  if (exists) {
    db.prepare('DELETE FROM wishlists WHERE id = ?').run(exists.id);
    res.json({ saved: false });
  } else {
    db.prepare('INSERT OR IGNORE INTO wishlists (user_id, product_id, created_at) VALUES (?, ?, ?)').run(
      req.user!.id,
      productId,
      nowIso()
    );
    res.json({ saved: true });
  }
});

// =========================================================================
// SAFE FILE UPLOADS (PRODUCT IMAGES & STORE BRANDING ASSETS)
// =========================================================================
app.post('/api/uploads/product-image', requireAuth, requireAnyStaffPermission('manageProducts', 'inventoryEdit'), imageUpload.single('image'), (req: AuthenticatedRequest, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'No image file provided.' });
    return;
  }
  res.status(201).json({ url: `/api/uploads/images/${req.file.filename}` });
});

app.post('/api/uploads/store-asset', requireAuth, requireRole('admin'), imageUpload.single('image'), (req: AuthenticatedRequest, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'No image file provided.' });
    return;
  }
  res.status(201).json({ url: `/api/uploads/images/${req.file.filename}` });
});

app.get('/api/uploads/images/:filename', (req, res) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif)$/i.test(safeName)) {
    res.status(400).json({ error: 'Invalid filename.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(resolved);
});

// =========================================================================
// PRODUCT MANAGEMENT & BULK EXCEL IMPORT
// =========================================================================
app.get('/api/products', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const search = String(req.query.search || '').trim();
  const category = String(req.query.category || '').trim();
  const brand = String(req.query.brand || '').trim();
  const stockFilter = String(req.query.stock || '').trim();
  const includeInactive =
    req.query.include_inactive === '1' &&
    (req.user!.role === 'admin' || (req.user!.role === 'staff' && (req.user!.permissions.manageProducts || req.user!.permissions.inventoryView)));

  let sql = includeInactive ? 'SELECT * FROM products WHERE 1=1' : 'SELECT * FROM products WHERE is_active = 1';
  const params: any[] = [];

  if (req.user!.role === 'customer') {
    sql += ' AND is_visible = 1';
  }
  if (search) {
    sql += ' AND (english_name LIKE ? OR tamil_name LIKE ? OR barcode LIKE ? OR product_code LIKE ? OR rack_number LIKE ? OR brand LIKE ? OR subcategory LIKE ? OR base_product_group LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like, like, like);
  }
  if (category && category !== 'All') {
    sql += ' AND category = ?';
    params.push(category);
  }
  if (brand && brand !== 'All') {
    sql += ' AND brand = ?';
    params.push(brand);
  }
  if (stockFilter === 'low') {
    sql += ' AND stock_quantity > 0 AND stock_quantity <= low_stock_threshold';
  } else if (stockFilter === 'out') {
    sql += ' AND stock_quantity <= 0';
  } else if (stockFilter === 'inactive' && includeInactive) {
    sql += ' AND is_active = 0';
  } else if (stockFilter === 'active' && includeInactive) {
    sql += ' AND is_active = 1';
  }
  sql += ' ORDER BY is_active DESC, is_quick_item DESC, english_name ASC';

  const rows = db.prepare(sql).all(...params) as any[];

  const hideFinancials =
    req.user!.role === 'customer' ||
    req.user!.role === 'delivery' ||
    (req.user!.role === 'staff' && !req.user!.permissions.financialAccess);

  if (hideFinancials) {
    res.json({ products: attachVariantsToProducts(rows, true) });
    return;
  }
  res.json({ products: attachVariantsToProducts(rows, false) });
});

app.get('/api/products/barcode/:code', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const code = String(req.params.code || '').trim();
  const hideFinancials =
    req.user!.role === 'customer' ||
    req.user!.role === 'delivery' ||
    (req.user!.role === 'staff' && !req.user!.permissions.financialAccess);

  const variantRow = db
    .prepare('SELECT * FROM product_variants WHERE is_active = 1 AND (LOWER(barcode) = LOWER(?) OR LOWER(variant_code) = LOWER(?)) LIMIT 1')
    .get(code, code) as any;

  let row: any = null;
  if (variantRow) {
    row = db
      .prepare(`SELECT * FROM products WHERE id = ? AND is_active = 1 ${req.user!.role === 'customer' ? 'AND is_visible = 1' : ''} LIMIT 1`)
      .get(variantRow.product_id) as any;
  }
  if (!row) {
    row = db
      .prepare(
        `SELECT * FROM products WHERE is_active = 1 ${
          req.user!.role === 'customer' ? 'AND is_visible = 1' : ''
        } AND (LOWER(barcode) = LOWER(?) OR LOWER(product_code) = LOWER(?)) LIMIT 1`
      )
      .get(code, code) as any;
  }
  if (!row) {
    res.status(404).json({ error: `No product found with barcode "${code}".` });
    return;
  }
  const [enriched] = attachVariantsToProducts([row], hideFinancials);
  const matchedVariant = variantRow
    ? enriched.variants?.find((v: any) => Number(v.id) === Number(variantRow.id)) || null
    : enriched.variants?.[0] || null;
  res.json({ product: enriched, variant: matchedVariant });
});

const boolFlag = z.union([z.boolean(), z.number()]).transform((v) => Boolean(v));

const productSchema = z.object({
  english_name: z.string().min(1).max(160),
  tamil_name: z.string().max(160).optional().default(''),
  barcode: z.string().max(80).nullable().optional(),
  barcode_format: z.enum(['CODE128', 'EAN13']).optional(),
  image_url: z.string().max(400).optional().default(''),
  back_image_url: z.string().max(400).optional().default(''),
  category: z.string().min(1).max(60).default('Grocery'),
  subcategory: z.string().max(80).optional().default(''),
  brand: z.string().max(100).optional().default(''),
  product_size: z.string().max(60).optional().default(''),
  description: z.string().max(600).optional().default(''),
  base_product_group: z.string().max(120).optional().default(''),
  buying_price: z.number().min(0).default(0),
  selling_price: z.number().min(0).default(0),
  wholesale_price: z.number().min(0).default(0),
  wholesale_min_qty: z.number().min(1).optional(),
  special_price: z.number().min(0).nullable().optional(),
  stock_quantity: z.number().min(0).default(0),
  low_stock_threshold: z.number().min(0).optional(),
  max_stock: z.number().min(0).optional(),
  unit: z.string().min(1).max(20).default('pcs'),
  is_weight_based: boolFlag.optional().default(false),
  rack_number: z.string().max(40).optional().default(''),
  supplier_id: z.number().int().positive().nullable().optional(),
  supplier_name: z.string().max(140).optional().default(''),
  expiry_date: z.string().nullable().optional(),
  is_quick_item: boolFlag.optional().default(false),
  is_visible: boolFlag.optional(),
  is_available: boolFlag.optional(),
  original_price: z.number().min(0).nullable().optional(),
  offer_active: boolFlag.optional().default(false),
  offer_type: z.enum(['none', 'percentage', 'flat', 'bogo', 'quantity_tier']).optional().default('none'),
  offer_value: z.number().min(0).optional().default(0),
  offer_buy_qty: z.number().int().min(1).optional().default(1),
  offer_get_qty: z.number().int().min(0).optional().default(0),
  offer_min_qty: z.number().min(0).optional().default(1),
  offer_max_qty: z.number().min(0).optional().default(0),
  offer_start_at: z.string().nullable().optional(),
  offer_end_at: z.string().nullable().optional(),
  offer_badge: z.string().max(60).optional().default(''),
  offer_description: z.string().max(240).optional().default(''),
});

app.post('/api/products', requireAuth, requireStaffPermission('manageProducts'), (req: AuthenticatedRequest, res: Response) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product details.' });
    return;
  }
  const settings = getStoreSettings();
  const d = parsed.data;
  const barcode = d.barcode && d.barcode.trim().length > 0 ? d.barcode.trim() : null;
  const barcodeFormat = d.barcode_format || settings.barcode_format || 'CODE128';
  if (barcode && barcodeFormat === 'EAN13' && !/^\d{13}$/.test(barcode)) {
    res.status(400).json({ error: 'EAN-13 barcode must be exactly 13 numeric digits.' });
    return;
  }
  if (barcode) {
    const dup = db.prepare('SELECT id, english_name FROM products WHERE barcode = ? AND is_active = 1').get(barcode) as any;
    if (dup) {
      res.status(409).json({ error: `Barcode "${barcode}" is already assigned to "${dup.english_name}".` });
      return;
    }
  }
  const ts = nowIso();
  const code = generateProductCode();
  const minQty = d.wholesale_min_qty ?? settings.default_wholesale_min_qty ?? 10;
  const lowThresh = d.low_stock_threshold ?? settings.default_min_stock ?? 5;
  const maxStock = d.max_stock ?? settings.default_max_stock ?? 200;
  const isVisible = d.is_visible !== undefined ? (d.is_visible ? 1 : 0) : settings.default_product_visible ? 1 : 0;
  const isAvailable = d.is_available !== undefined ? (d.is_available ? 1 : 0) : settings.default_product_available ? 1 : 0;

  const ins = db
    .prepare(
      `INSERT INTO products (
        product_code, english_name, tamil_name, barcode, barcode_format, image_url, back_image_url, category, subcategory, brand, product_size, description, base_product_group,
        buying_price, selling_price, wholesale_price, wholesale_min_qty, special_price,
        stock_quantity, low_stock_threshold, max_stock, unit, is_weight_based, rack_number,
        supplier_id, supplier_name, expiry_date, is_quick_item, is_visible, is_available,
        original_price, offer_active, offer_type, offer_value, offer_buy_qty, offer_get_qty,
        offer_min_qty, offer_max_qty, offer_start_at, offer_end_at, offer_badge, offer_description,
        is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(
      code,
      d.english_name.trim(),
      d.tamil_name.trim(),
      barcode,
      barcodeFormat,
      d.image_url.trim(),
      (d.back_image_url || '').trim(),
      d.category.trim(),
      d.subcategory.trim(),
      (d.brand || '').trim(),
      (d.product_size || '').trim(),
      (d.description || '').trim(),
      (d.base_product_group || '').trim(),
      round2(d.buying_price),
      round2(d.selling_price),
      round2(d.wholesale_price || d.selling_price),
      minQty,
      d.special_price !== undefined && d.special_price !== null ? round2(d.special_price) : null,
      round2(d.stock_quantity),
      round2(lowThresh),
      round2(maxStock),
      d.unit.trim(),
      d.is_weight_based ? 1 : 0,
      (d.rack_number || settings.default_rack || '').trim(),
      d.supplier_id ?? null,
      d.supplier_name.trim(),
      d.expiry_date || null,
      d.is_quick_item ? 1 : 0,
      isVisible,
      isAvailable,
      d.original_price !== undefined && d.original_price !== null ? round2(d.original_price) : null,
      d.offer_active ? 1 : 0,
      d.offer_type || 'none',
      round2(d.offer_value || 0),
      d.offer_buy_qty ?? 1,
      d.offer_get_qty ?? 0,
      d.offer_min_qty ?? 1,
      d.offer_max_qty ?? 0,
      d.offer_start_at || null,
      d.offer_end_at || null,
      (d.offer_badge || '').trim(),
      (d.offer_description || '').trim(),
      ts,
      ts
    );

  const id = Number(ins.lastInsertRowid);
  if (d.stock_quantity > 0) {
    db.prepare(
      `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
       VALUES (?, ?, ?, 0, ?, 'Initial stock', 'product_create', ?, ?, ?)`
    ).run(id, d.english_name.trim(), round2(d.stock_quantity), round2(d.stock_quantity), code, req.user!.full_name, ts);
  }
  logAudit(req, 'create_product', 'product', id, { code, name: d.english_name });
  res.status(201).json({ product: db.prepare('SELECT * FROM products WHERE id = ?').get(id) });
});

app.put('/api/products/:id', requireAuth, requireStaffPermission('manageProducts'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product update.' });
    return;
  }
  const d = parsed.data;
  const barcode =
    d.barcode !== undefined ? (d.barcode && d.barcode.trim().length > 0 ? d.barcode.trim() : null) : existing.barcode;
  const barcodeFormat = d.barcode_format ?? existing.barcode_format ?? 'CODE128';
  if (barcode && barcodeFormat === 'EAN13' && !/^\d{13}$/.test(barcode)) {
    res.status(400).json({ error: 'EAN-13 barcode must be exactly 13 numeric digits.' });
    return;
  }

  if (barcode) {
    const dup = db
      .prepare('SELECT id, english_name FROM products WHERE barcode = ? AND id != ? AND is_active = 1')
      .get(barcode, id) as any;
    if (dup) {
      res.status(409).json({ error: `Barcode "${barcode}" is already used by "${dup.english_name}".` });
      return;
    }
  }

  const ts = nowIso();
  const nextQty = d.stock_quantity !== undefined ? round2(d.stock_quantity) : Number(existing.stock_quantity);

  db.prepare(
    `UPDATE products SET
      english_name = ?, tamil_name = ?, barcode = ?, barcode_format = ?, image_url = ?, back_image_url = ?, category = ?, subcategory = ?, brand = ?, product_size = ?, description = ?, base_product_group = ?,
      buying_price = ?, selling_price = ?, wholesale_price = ?, wholesale_min_qty = ?, special_price = ?,
      stock_quantity = ?, low_stock_threshold = ?, max_stock = ?, unit = ?, is_weight_based = ?, rack_number = ?,
      supplier_id = ?, supplier_name = ?, expiry_date = ?, is_quick_item = ?, is_visible = ?, is_available = ?,
      original_price = ?, offer_active = ?, offer_type = ?, offer_value = ?, offer_buy_qty = ?, offer_get_qty = ?,
      offer_min_qty = ?, offer_max_qty = ?, offer_start_at = ?, offer_end_at = ?, offer_badge = ?, offer_description = ?,
      updated_at = ?
     WHERE id = ?`
  ).run(
    d.english_name?.trim() ?? existing.english_name,
    d.tamil_name?.trim() ?? existing.tamil_name,
    barcode,
    barcodeFormat,
    d.image_url?.trim() ?? existing.image_url,
    d.back_image_url !== undefined ? d.back_image_url.trim() : (existing.back_image_url || ''),
    d.category?.trim() ?? existing.category,
    d.subcategory?.trim() ?? existing.subcategory,
    d.brand !== undefined ? d.brand.trim() : (existing.brand || ''),
    d.product_size !== undefined ? d.product_size.trim() : (existing.product_size || ''),
    d.description !== undefined ? d.description.trim() : (existing.description || ''),
    d.base_product_group !== undefined ? d.base_product_group.trim() : (existing.base_product_group || ''),
    d.buying_price !== undefined ? round2(d.buying_price) : existing.buying_price,
    d.selling_price !== undefined ? round2(d.selling_price) : existing.selling_price,
    d.wholesale_price !== undefined ? round2(d.wholesale_price) : existing.wholesale_price,
    d.wholesale_min_qty ?? existing.wholesale_min_qty,
    d.special_price !== undefined ? (d.special_price === null ? null : round2(d.special_price)) : existing.special_price,
    nextQty,
    d.low_stock_threshold !== undefined ? round2(d.low_stock_threshold) : existing.low_stock_threshold,
    d.max_stock !== undefined ? round2(d.max_stock) : existing.max_stock ?? 200,
    d.unit?.trim() ?? existing.unit,
    d.is_weight_based !== undefined ? (d.is_weight_based ? 1 : 0) : existing.is_weight_based,
    d.rack_number?.trim() ?? existing.rack_number,
    d.supplier_id !== undefined ? d.supplier_id : existing.supplier_id,
    d.supplier_name !== undefined ? d.supplier_name.trim() : existing.supplier_name,
    d.expiry_date !== undefined ? d.expiry_date : existing.expiry_date,
    d.is_quick_item !== undefined ? (d.is_quick_item ? 1 : 0) : existing.is_quick_item,
    d.is_visible !== undefined ? (d.is_visible ? 1 : 0) : existing.is_visible ?? 1,
    d.is_available !== undefined ? (d.is_available ? 1 : 0) : existing.is_available ?? 1,
    d.original_price !== undefined ? (d.original_price === null ? null : round2(d.original_price)) : existing.original_price ?? null,
    d.offer_active !== undefined ? (d.offer_active ? 1 : 0) : existing.offer_active ?? 0,
    d.offer_type ?? existing.offer_type ?? 'none',
    d.offer_value !== undefined ? round2(d.offer_value) : existing.offer_value ?? 0,
    d.offer_buy_qty ?? existing.offer_buy_qty ?? 1,
    d.offer_get_qty ?? existing.offer_get_qty ?? 0,
    d.offer_min_qty ?? existing.offer_min_qty ?? 1,
    d.offer_max_qty ?? existing.offer_max_qty ?? 0,
    d.offer_start_at !== undefined ? d.offer_start_at : existing.offer_start_at ?? null,
    d.offer_end_at !== undefined ? d.offer_end_at : existing.offer_end_at ?? null,
    d.offer_badge !== undefined ? d.offer_badge.trim() : existing.offer_badge ?? '',
    d.offer_description !== undefined ? d.offer_description.trim() : existing.offer_description ?? '',
    ts,
    id
  );

  if (nextQty !== Number(existing.stock_quantity)) {
    db.prepare(
      `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
       VALUES (?, ?, ?, ?, ?, 'Product edit', 'manual', ?, ?, ?)`
    ).run(id, d.english_name?.trim() ?? existing.english_name, round2(nextQty - existing.stock_quantity), existing.stock_quantity, nextQty, existing.product_code, req.user!.full_name, ts);
  }

  logAudit(req, 'update_product', 'product', id);
  res.json({ product: db.prepare('SELECT * FROM products WHERE id = ?').get(id) });
});

app.patch('/api/products/:id/status', requireAuth, requireStaffPermission('manageProducts'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const active = req.body?.is_active ? 1 : 0;
  const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as any;
  if (!prod) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  db.prepare('UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?').run(active, nowIso(), id);
  logAudit(req, active ? 'reactivate_product' : 'deactivate_product', 'product', id, { code: prod.product_code });
  res.json({ product: db.prepare('SELECT * FROM products WHERE id = ?').get(id) });
});

app.get('/api/products/:id/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role === 'customer' || req.user!.role === 'delivery') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const id = Number(req.params.id);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as any;
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const sales = db
    .prepare(
      `SELECT o.id AS order_id, o.invoice_number, o.channel, o.customer_name,
              oi.quantity, oi.unit_price, oi.line_total,
              o.payment_status, o.order_status, o.created_at
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.product_id = ?
       ORDER BY o.id DESC
       LIMIT 60`
    )
    .all(id) as any[];

  const rawPurchases = db
    .prepare('SELECT id, supplier_name, invoice_ref, items_json, status, created_at FROM supplier_purchases ORDER BY id DESC LIMIT 200')
    .all() as any[];

  const purchases: any[] = [];
  for (const p of rawPurchases) {
    try {
      const items = JSON.parse(p.items_json || '[]');
      for (const it of items) {
        if (Number(it.product_id) === id) {
          purchases.push({
            id: p.id,
            supplier_name: p.supplier_name,
            invoice_ref: p.invoice_ref || '',
            quantity: Number(it.quantity || 0),
            buying_price: Number(it.buying_price || 0),
            line_total: round2(Number(it.quantity || 0) * Number(it.buying_price || 0)),
            status: p.status,
            created_at: p.created_at,
          });
        }
      }
    } catch {
      // skip malformed JSON row
    }
  }

  const adjustments = db
    .prepare(
      `SELECT id, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at
       FROM stock_adjustments
       WHERE product_id = ?
       ORDER BY id DESC
       LIMIT 60`
    )
    .all(id) as any[];

  const groupKey = String(product.base_product_group || '').trim();
  const variants = groupKey
    ? db
        .prepare('SELECT * FROM products WHERE base_product_group = ? AND id != ? AND is_active = 1 ORDER BY selling_price ASC')
        .all(groupKey, id)
    : [];

  res.json({
    product,
    variants,
    sales,
    purchases: purchases.slice(0, 60),
    adjustments,
  });
});

app.delete('/api/products/:id', requireAuth, requireStaffPermission('manageProducts'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?').run(nowIso(), id);
  logAudit(req, 'deactivate_product', 'product', id);
  res.json({ deleted: true });
});

app.post('/api/products/:id/adjust-stock', requireAuth, requireStaffPermission('inventoryEdit'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const delta = round2(Number(req.body.delta));
  const reason = String(req.body.reason || 'Manual adjustment').trim().slice(0, 200);
  if (!Number.isFinite(delta) || delta === 0) {
    res.status(400).json({ error: 'Adjustment quantity must be non-zero.' });
    return;
  }
  const prod = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(id) as any;
  if (!prod) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  const prevQty = Number(prod.stock_quantity);
  const nextQty = round2(prevQty + delta);
  if (nextQty < 0) {
    res.status(400).json({ error: `Stock cannot go negative (current: ${prevQty}).` });
    return;
  }
  const ts = nowIso();
  db.transaction(() => {
    db.prepare('UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?').run(nextQty, ts, id);
    db.prepare(
      `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)`
    ).run(id, prod.english_name, delta, prevQty, nextQty, reason, prod.product_code, req.user!.full_name, ts);
  })();
  logAudit(req, 'adjust_stock', 'product', id, { delta, prevQty, nextQty, reason });
  res.json({ product: db.prepare('SELECT * FROM products WHERE id = ?').get(id) });
});

app.get('/api/stock-adjustments', requireAuth, requireStaffPermission('inventoryView'), (_req: AuthenticatedRequest, res: Response) => {
  res.json({
    adjustments: db.prepare('SELECT * FROM stock_adjustments ORDER BY id DESC LIMIT 150').all(),
  });
});

// Bulk Excel Import with duplicate detection & row-level report
app.post('/api/products/import', requireAuth, requireStaffPermission('manageProducts'), (req: AuthenticatedRequest, res: Response) => {
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'No product rows provided for import.' });
    return;
  }
  const ts = nowIso();
  const imported: any[] = [];
  const errors: Array<{ row: number; reason: string; name: string }> = [];

  db.transaction(() => {
    const existingBarcodes = new Set(
      (db.prepare('SELECT barcode FROM products WHERE barcode IS NOT NULL AND is_active = 1').all() as any[]).map((r) =>
        String(r.barcode).trim().toLowerCase()
      )
    );
    const existingNames = new Set(
      (db.prepare('SELECT english_name FROM products WHERE is_active = 1').all() as any[]).map((r) =>
        String(r.english_name).trim().toLowerCase()
      )
    );

    let maxId = ((db.prepare('SELECT MAX(id) as m FROM products').get() as any)?.m ?? 0) as number;

    rows.forEach((r: any, idx: number) => {
      const rowNum = idx + 2;
      const name = String(r.english_name || r['Product Name'] || '').trim();
      const tamil = String(r.tamil_name || r['Tamil Name'] || '').trim();
      const barcode = String(r.barcode || r['Barcode'] || '').trim();
      const category = String(r.category || r['Category'] || 'Grocery').trim() || 'Grocery';
      const buying = Number(r.buying_price ?? r['Buying Price'] ?? 0);
      const selling = Number(r.selling_price ?? r['Selling Price'] ?? 0);
      const wholesale = Number(r.wholesale_price ?? r['Wholesale Price'] ?? selling);
      const qty = Number(r.stock_quantity ?? r['Quantity'] ?? 0);
      const unit = String(r.unit || r['Unit'] || 'pcs').trim().toLowerCase() || 'pcs';
      const rack = String(r.rack_number || r['Rack Number'] || '').trim();

      if (!name) {
        errors.push({ row: rowNum, name: '(blank)', reason: 'Missing Product Name' });
        return;
      }
      if (!Number.isFinite(buying) || buying < 0 || !Number.isFinite(selling) || selling < 0 || !Number.isFinite(qty) || qty < 0) {
        errors.push({ row: rowNum, name, reason: 'Invalid numeric price or quantity' });
        return;
      }
      if (barcode && existingBarcodes.has(barcode.toLowerCase())) {
        errors.push({ row: rowNum, name, reason: `Duplicate barcode "${barcode}"` });
        return;
      }
      if (existingNames.has(name.toLowerCase())) {
        errors.push({ row: rowNum, name, reason: `Duplicate product name "${name}"` });
        return;
      }

      maxId += 1;
      const code = `DHN-P${String(maxId).padStart(4, '0')}`;
      const isWeight = ['kg', 'g'].includes(unit) ? 1 : 0;

      db.prepare(
        `INSERT INTO products (
          product_code, english_name, tamil_name, barcode, category,
          buying_price, selling_price, wholesale_price, wholesale_min_qty,
          stock_quantity, low_stock_threshold, unit, is_weight_based, rack_number,
          is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 10, ?, 5, ?, ?, ?, 1, ?, ?)`
      ).run(
        code,
        name,
        tamil,
        barcode || null,
        category,
        round2(buying),
        round2(selling),
        round2(Number.isFinite(wholesale) && wholesale > 0 ? wholesale : selling),
        round2(qty),
        unit,
        isWeight,
        rack,
        ts,
        ts
      );

      if (barcode) existingBarcodes.add(barcode.toLowerCase());
      existingNames.add(name.toLowerCase());
      imported.push({ code, name, barcode });
    });
  })();

  logAudit(req, 'bulk_import_products', 'product', 'batch', { imported: imported.length, errors: errors.length });
  res.json({ imported_count: imported.length, error_count: errors.length, errors });
});

// =========================================================================
// COMBO PRODUCT SYSTEM
// =========================================================================
app.get('/api/combos', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM combos WHERE is_active = 1 ORDER BY name ASC').all() as any[];
  res.json({ combos: rows.map(enrichCombo) });
});

const comboSchema = z.object({
  name: z.string().min(1).max(150),
  tamil_name: z.string().max(150).optional().default(''),
  image_url: z.string().max(400).optional().default(''),
  description: z.string().max(400).optional().default(''),
  selling_price: z.number().positive(),
  discount_amount: z.number().min(0).optional().default(0),
  items: z
    .array(
      z.object({
        product_id: z.number().int().positive(),
        quantity: z.number().positive(),
      })
    )
    .min(1),
});

app.post('/api/combos', requireAuth, requireStaffPermission('manageProducts'), (req: AuthenticatedRequest, res: Response) => {
  const parsed = comboSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid combo configuration.' });
    return;
  }
  const d = parsed.data;
  const ts = nowIso();
  const combo = db.transaction(() => {
    const ins = db
      .prepare(
        `INSERT INTO combos (name, tamil_name, image_url, description, selling_price, discount_amount, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .run(d.name.trim(), d.tamil_name.trim(), d.image_url.trim(), d.description.trim(), round2(d.selling_price), round2(d.discount_amount), ts, ts);
    const id = Number(ins.lastInsertRowid);
    const insItem = db.prepare('INSERT INTO combo_items (combo_id, product_id, quantity) VALUES (?, ?, ?)');
    for (const it of d.items) {
      insItem.run(id, it.product_id, round2(it.quantity));
    }
    return enrichCombo(db.prepare('SELECT * FROM combos WHERE id = ?').get(id));
  })();
  logAudit(req, 'create_combo', 'combo', combo.id, { name: combo.name });
  res.status(201).json({ combo });
});

app.delete('/api/combos/:id', requireAuth, requireStaffPermission('manageProducts'), (req: AuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE combos SET is_active = 0, updated_at = ? WHERE id = ?').run(nowIso(), Number(req.params.id));
  res.json({ deleted: true });
});

// =========================================================================
// POS BILLING & HELD BILLS
// =========================================================================
app.post('/api/pos/new-bill', requireAuth, requireStaffPermission('pos'), (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role === 'staff' && !req.user!.permissions.createBills) {
    res.status(403).json({ error: 'Permission denied: requires createBills access.' });
    return;
  }
  try {
    const reserved = reserveNextBillNumber(req.user!.id, req.user!.full_name);
    logAudit(req, 'pos_new_bill', 'pos_bill_reservation', 0, {
      bill_number: reserved.bill_number,
      cashier: req.user!.full_name,
    });
    res.status(201).json({
      bill_number: reserved.bill_number,
      reserved_at: reserved.reserved_at,
      cashier_name: req.user!.full_name,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Could not reserve bill number.' });
  }
});

app.post('/api/pos/checkout', requireAuth, requireStaffPermission('pos'), (req: AuthenticatedRequest, res: Response) => {
  if (req.user!.role === 'staff' && !req.user!.permissions.createBills) {
    res.status(403).json({ error: 'Permission denied: requires createBills access.' });
    return;
  }
  const reqItems = Array.isArray(req.body.items) ? req.body.items : [];
  const manualDiscountAmt = Number(req.body.discount_amount || 0);
  const hasLineDiscount = reqItems.some((it: any) => Number(it?.discount_amount || 0) > 0);
  if (req.user!.role === 'staff' && !req.user!.permissions.applyDiscounts && (manualDiscountAmt > 0 || hasLineDiscount)) {
    res.status(403).json({ error: 'Permission denied: you are not authorized to apply manual discounts.' });
    return;
  }

  try {
    const { order, duplicate } = executeCheckoutTransaction({
      idempotency_key: req.body.idempotency_key ? String(req.body.idempotency_key) : undefined,
      reserved_bill_number: req.body.reserved_bill_number ? String(req.body.reserved_bill_number) : undefined,
      channel: 'pos',
      customer_id: req.body.customer_id ? Number(req.body.customer_id) : null,
      customer_name: req.body.customer_name,
      customer_mobile: req.body.customer_mobile,
      delivery_address: req.body.delivery_address,
      delivery_pincode: req.body.delivery_pincode ? String(req.body.delivery_pincode) : '',
      delivery_type: ['counter', 'delivery', 'pickup'].includes(req.body.delivery_type)
        ? req.body.delivery_type
        : 'counter',
      pricing_mode: ['retail', 'wholesale', 'special'].includes(req.body.pricing_mode)
        ? req.body.pricing_mode
        : 'retail',
      discount_amount: manualDiscountAmt,
      coupon_code: req.body.coupon_code ? String(req.body.coupon_code) : '',
      payment_method: ['cash', 'paytm_upi', 'razorpay', 'credit', 'split'].includes(req.body.payment_method)
        ? req.body.payment_method
        : 'cash',
      payment_reference: req.body.payment_reference,
      payment_splits: Array.isArray(req.body.payment_splits) ? req.body.payment_splits : undefined,
      paid_amount: req.body.paid_amount !== undefined ? Number(req.body.paid_amount) : undefined,
      mark_paid_confirmed: Boolean(req.body.mark_paid_confirmed),
      credit_due_date: req.body.credit_due_date || null,
      notes: req.body.notes,
      created_by: req.user!.full_name,
      items: reqItems,
    });

    if (!duplicate) {
      logAudit(req, 'pos_checkout', 'order', order.id, {
        invoice: order.invoice_number,
        total: order.total_amount,
        paid: order.paid_amount,
        credit: order.credit_amount,
        payment_method: order.payment_method,
        payment_status: order.payment_status,
      });
    }
    res.status(duplicate ? 200 : 201).json({ order, duplicate });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'POS billing failed.' });
  }
});

app.get('/api/pos/held-bills', requireAuth, requireStaffPermission('pos'), (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM held_bills ORDER BY id DESC').all() as any[];
  res.json({
    held_bills: rows.map((r) => ({
      ...r,
      items: JSON.parse(r.items_json || '[]'),
    })),
  });
});

app.post('/api/pos/held-bills', requireAuth, requireStaffPermission('pos'), (req: AuthenticatedRequest, res: Response) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  if (items.length === 0) {
    res.status(400).json({ error: 'Cannot hold an empty bill.' });
    return;
  }
  const ins = db
    .prepare(
      `INSERT INTO held_bills (label, customer_id, customer_name, pricing_mode, discount_amount, items_json, notes, held_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      String(req.body.label || `Held ${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}`).slice(0, 80),
      req.body.customer_id ?? null,
      String(req.body.customer_name || 'Walk-in Customer'),
      String(req.body.pricing_mode || 'retail'),
      round2(Number(req.body.discount_amount || 0)),
      JSON.stringify(items),
      String(req.body.notes || '').slice(0, 300),
      req.user!.full_name,
      nowIso()
    );
  const row = db.prepare('SELECT * FROM held_bills WHERE id = ?').get(ins.lastInsertRowid) as any;
  res.status(201).json({ held_bill: { ...row, items } });
});

app.delete('/api/pos/held-bills/:id', requireAuth, requireStaffPermission('pos'), (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM held_bills WHERE id = ?').run(Number(req.params.id));
  res.json({ deleted: true });
});

// =========================================================================
// ORDERS & DELIVERY MANAGEMENT
// =========================================================================
app.post('/api/orders', requireAuth, requireRole('customer'), (req: AuthenticatedRequest, res: Response) => {
  try {
    const deliveryType = req.body.delivery_type === 'pickup' ? 'pickup' : 'delivery';
    const address = String(req.body.delivery_address || req.user!.address || '').trim();
    if (deliveryType === 'delivery' && address.length < 4) {
      res.status(400).json({ error: 'Please provide a complete delivery address.' });
      return;
    }

    const { order, duplicate } = executeCheckoutTransaction({
      idempotency_key: req.body.idempotency_key ? String(req.body.idempotency_key) : undefined,
      channel: 'online',
      customer_user_id: req.user!.id,
      customer_name: req.user!.full_name,
      customer_mobile: req.user!.mobile,
      delivery_address: address,
      delivery_pincode: req.body.delivery_pincode ? String(req.body.delivery_pincode).slice(0, 12) : '',
      delivery_lat: req.body.delivery_lat ?? req.user!.latitude ?? null,
      delivery_lng: req.body.delivery_lng ?? req.user!.longitude ?? null,
      route_distance_km:
        req.body.route_distance_km !== undefined && req.body.route_distance_km !== null
          ? Number(req.body.route_distance_km)
          : null,
      delivery_type: deliveryType,
      delivery_time_slot: req.body.delivery_time_slot ? String(req.body.delivery_time_slot).slice(0, 100) : '',
      pricing_mode: req.user!.pricing_tier || 'retail',
      coupon_code: req.body.coupon_code ? String(req.body.coupon_code).slice(0, 32) : '',
      payment_method: ['cash', 'paytm_upi', 'razorpay'].includes(req.body.payment_method)
        ? req.body.payment_method
        : 'cash',
      payment_reference: req.body.payment_reference ? String(req.body.payment_reference).slice(0, 80) : '',
      notes: req.body.notes ? String(req.body.notes).slice(0, 300) : '',
      created_by: req.user!.full_name,
      items: Array.isArray(req.body.items) ? req.body.items : [],
    });

    if (!duplicate) {
      logAudit(req, 'customer_order_placed', 'order', order.id, {
        invoice: order.invoice_number,
        total: order.total_amount,
      });
    }
    res.status(duplicate ? 200 : 201).json({ order, duplicate });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Could not place order.' });
  }
});

function sanitizeOrderForUser(order: any, user: AuthenticatedRequest['user']) {
  if (!order || !user) return order;
  const copy = { ...order };
  if (user.role === 'staff' && !user.permissions.viewCustomerAddresses) {
    copy.customer_mobile = copy.customer_mobile ? 'Restricted' : '';
    copy.delivery_address = copy.delivery_address ? 'Address hidden by Admin permissions' : '';
    copy.delivery_lat = null;
    copy.delivery_lng = null;
  } else if (user.role === 'delivery') {
    if (!user.delivery_permissions.can_view_phone) {
      copy.customer_mobile = '';
    }
    if (!user.delivery_permissions.can_view_address) {
      copy.delivery_address = 'Address hidden by Admin';
    }
    if (!user.delivery_permissions.can_view_map) {
      copy.delivery_lat = null;
      copy.delivery_lng = null;
    }
  }
  return copy;
}

app.get('/api/orders', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const status = String(req.query.status || '').trim();
  const channel = String(req.query.channel || '').trim();

  let sql = 'SELECT * FROM orders WHERE 1=1';
  const params: any[] = [];

  if (req.user!.role === 'customer') {
    sql += ' AND customer_user_id = ?';
    params.push(req.user!.id);
  } else if (req.user!.role === 'delivery') {
    sql += ' AND assigned_delivery_id = ?';
    params.push(req.user!.id);
  } else if (
    req.user!.role === 'staff' &&
    !req.user!.permissions.orderManagement &&
    !req.user!.permissions.manageDeliveryAssignments &&
    !req.user!.permissions.pos
  ) {
    res.status(403).json({ error: 'Permission denied for Orders.' });
    return;
  }

  if (status && status !== 'All') {
    sql += ' AND order_status = ?';
    params.push(status);
  }
  if (channel && (channel === 'pos' || channel === 'online')) {
    sql += ' AND channel = ?';
    params.push(channel);
  }
  sql += ' ORDER BY id DESC LIMIT 200';

  const rows = db.prepare(sql).all(...params) as any[];
  const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
  const sanitized = rows.map((r) => {
    r.items = itemStmt.all(r.id);
    return sanitizeOrderForUser(r, req.user);
  });
  res.json({ orders: sanitized });
});

app.get('/api/orders/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const order = getOrderWithItems(Number(req.params.id));
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (req.user!.role === 'customer' && order.customer_user_id !== req.user!.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  if (req.user!.role === 'delivery' && order.assigned_delivery_id !== req.user!.id) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  res.json({ order: sanitizeOrderForUser(order, req.user) });
});

app.patch('/api/orders/:id/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = getOrderWithItems(id);
  if (!existing) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const nextStatus = String(req.body.order_status || '');
  if (!ORDER_STATUSES.includes(nextStatus as any)) {
    res.status(400).json({ error: 'Invalid order status.' });
    return;
  }

  const deliveryAllowedStatuses = ['Assigned', 'Accepted', 'Picked Up', 'Out for Delivery', 'Delivered', 'Failed Delivery'];

  if (req.user!.role === 'customer') {
    if (existing.customer_user_id !== req.user!.id || nextStatus !== 'Cancelled' || existing.order_status !== 'Order Placed') {
      res.status(403).json({ error: 'Customers can only cancel orders still in "Order Placed" status.' });
      return;
    }
  } else if (req.user!.role === 'delivery') {
    if (existing.assigned_delivery_id !== req.user!.id) {
      res.status(403).json({ error: 'This order is not assigned to you.' });
      return;
    }
    if (!deliveryAllowedStatuses.includes(nextStatus)) {
      res.status(403).json({ error: 'Invalid delivery status transition.' });
      return;
    }
    if (nextStatus === 'Failed Delivery' && !req.user!.delivery_permissions.can_report_failed) {
      res.status(403).json({ error: 'Permission denied: reporting failed deliveries is disabled for your account.' });
      return;
    }
  } else if (req.user!.role === 'staff') {
    if (nextStatus === 'Cancelled' && !req.user!.permissions.cancelBills) {
      res.status(403).json({ error: 'Permission denied: requires cancelBills access.' });
      return;
    }
    if (nextStatus !== 'Cancelled' && !req.user!.permissions.orderManagement) {
      res.status(403).json({ error: 'Permission denied: requires orderManagement access.' });
      return;
    }
  }

  const ts = nowIso();
  const requestedCash =
    req.body.cash_collected_by_delivery !== undefined
      ? round2(Math.max(0, Number(req.body.cash_collected_by_delivery)))
      : Number(existing.cash_collected_by_delivery || 0);

  if (req.user!.role === 'delivery' && !req.user!.delivery_permissions.can_collect_cash && req.body.cash_collected_by_delivery !== undefined && Number(req.body.cash_collected_by_delivery) > 0) {
    res.status(403).json({ error: 'Permission denied: cash collection entry is disabled for your account.' });
    return;
  }

  const proofUrl = req.body.proof_image_url !== undefined ? String(req.body.proof_image_url || '').trim() : (existing.proof_image_url || '');
  if (proofUrl && !proofUrl.startsWith('/api/uploads/images/')) {
    res.status(400).json({ error: 'Invalid proof image path.' });
    return;
  }
  if (req.user!.role === 'delivery' && req.body.proof_image_url && !req.user!.delivery_permissions.can_upload_proof) {
    res.status(403).json({ error: 'Permission denied: proof upload is disabled for your account.' });
    return;
  }

  const deliveryNotes =
    req.body.delivery_notes !== undefined
      ? String(req.body.delivery_notes || '').trim().slice(0, 400)
      : existing.delivery_notes || '';
  const failureReason =
    req.body.failure_reason !== undefined
      ? String(req.body.failure_reason || '').trim().slice(0, 300)
      : existing.failure_reason || '';

  if (nextStatus === 'Failed Delivery' && !failureReason) {
    res.status(400).json({ error: 'Please specify a failure reason when reporting Failed Delivery.' });
    return;
  }

  db.transaction(() => {
    // Restore stock atomically if transitioning into Cancelled for the first time
    if (existing.order_status !== 'Cancelled' && nextStatus === 'Cancelled') {
      for (const it of existing.items || []) {
        if (it.item_type === 'product' && it.product_id) {
          const p = db.prepare('SELECT stock_quantity, english_name FROM products WHERE id = ?').get(it.product_id) as any;
          if (p) {
            const nextQty = round2(Number(p.stock_quantity) + Number(it.quantity));
            db.prepare('UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?').run(nextQty, ts, it.product_id);
            db.prepare(
              `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
               VALUES (?, ?, ?, ?, ?, 'Order cancelled restock', 'order_cancel', ?, ?, ?)`
            ).run(it.product_id, p.english_name, Number(it.quantity), p.stock_quantity, nextQty, existing.invoice_number, req.user!.full_name, ts);
          }
        } else if (it.item_type === 'combo' && it.combo_id) {
          const ings = db.prepare('SELECT product_id, quantity FROM combo_items WHERE combo_id = ?').all(it.combo_id) as any[];
          for (const ing of ings) {
            const restore = round2(Number(ing.quantity) * Number(it.quantity));
            const p = db.prepare('SELECT stock_quantity, english_name FROM products WHERE id = ?').get(ing.product_id) as any;
            if (p) {
              const nextQty = round2(Number(p.stock_quantity) + restore);
              db.prepare('UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?').run(nextQty, ts, ing.product_id);
              db.prepare(
                `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
                 VALUES (?, ?, ?, ?, ?, 'Combo order cancelled restock', 'order_cancel', ?, ?, ?)`
              ).run(ing.product_id, p.english_name, restore, p.stock_quantity, nextQty, existing.invoice_number, req.user!.full_name, ts);
            }
          }
        }
      }
      const redeemed = db
        .prepare('SELECT id, coupon_id FROM coupon_redemptions WHERE order_id = ?')
        .all(id) as Array<{ id: number; coupon_id: number }>;
      if (redeemed.length > 0) {
        db.prepare('DELETE FROM coupon_redemptions WHERE order_id = ?').run(id);
        for (const r of redeemed) {
          db.prepare('UPDATE coupons SET used_count = MAX(0, used_count - 1), updated_at = ? WHERE id = ?').run(
            ts,
            r.coupon_id
          );
        }
      }
      createNotification({
        event_type: 'order_cancelled',
        title: `Order cancelled (${existing.invoice_number})`,
        message: `Cancelled by ${req.user!.full_name}. Stock has been restored.`,
        voice_text: 'An order has been cancelled.',
        target_role: 'admin',
        reference_id: String(id),
      });
    }

    let nextPayStatus = existing.payment_status;
    if (req.user!.role === 'delivery' && requestedCash > 0 && existing.payment_status === 'Pending') {
      nextPayStatus = 'Verification Required';
      db.prepare("UPDATE payments SET status = 'Verification Required', notes = ? WHERE order_id = ?").run(
        `Cash ₹${requestedCash} collected by ${req.user!.full_name} — awaiting store handoff verification`,
        id
      );
    }

    db.prepare(
      `UPDATE orders
       SET order_status = ?, cash_collected_by_delivery = ?, payment_status = ?,
           proof_image_url = ?, delivery_notes = ?, failure_reason = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextStatus, requestedCash, nextPayStatus, proofUrl, deliveryNotes, failureReason, ts, id);

    if (nextStatus === 'Delivered' && existing.order_status !== 'Delivered') {
      createNotification({
        event_type: 'delivery_completed',
        title: `Order delivered (${existing.invoice_number})`,
        message: `Delivered to ${existing.customer_name}${requestedCash > 0 ? ` · Cash collected: ₹${requestedCash}` : ''}.`,
        voice_text: 'Delivery completed.',
        target_role: 'admin',
        reference_id: String(id),
      });
    } else if (nextStatus === 'Failed Delivery') {
      createNotification({
        event_type: 'delivery_failed',
        title: `Failed delivery (${existing.invoice_number})`,
        message: `${req.user!.full_name}: ${failureReason}`,
        voice_text: 'Delivery failed notification received.',
        target_role: 'admin',
        reference_id: String(id),
      });
    }

    if (existing.customer_user_id) {
      createNotification({
        event_type: 'order_status',
        title: `Order ${existing.invoice_number}: ${nextStatus}`,
        message:
          nextStatus === 'Failed Delivery'
            ? `Delivery attempt unsuccessful: ${failureReason}`
            : `Your order status has been updated to ${nextStatus}.`,
        target_role: 'customer',
        target_user_id: existing.customer_user_id,
        reference_id: String(id),
      });
    }
  })();

  logAudit(req, 'update_order_status', 'order', id, {
    from: existing.order_status,
    to: nextStatus,
    cashCollected: requestedCash,
    failureReason,
  });
  res.json({ order: sanitizeOrderForUser(getOrderWithItems(id), req.user) });
});

app.patch(
  '/api/orders/:id/assign-delivery',
  requireAuth,
  requireAnyStaffPermission('manageDeliveryAssignments', 'orderManagement'),
  (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, order_status FROM orders WHERE id = ?').get(id) as any;
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const deliveryId = req.body.delivery_person_id ? Number(req.body.delivery_person_id) : null;
    let deliveryName = '';
    if (deliveryId) {
      const dp = db
        .prepare("SELECT full_name, status FROM users WHERE id = ? AND role = 'delivery' AND is_active = 1")
        .get(deliveryId) as any;
      if (!dp || (dp.status && dp.status !== 'active')) {
        res.status(404).json({ error: 'Selected delivery person not found or inactive.' });
        return;
      }
      deliveryName = dp.full_name;
    }

    const nextStatus =
      deliveryId && ['Order Placed', 'Accepted', 'Ready for Dispatch'].includes(existing.order_status)
        ? 'Assigned'
        : existing.order_status;

    db.prepare(
      'UPDATE orders SET assigned_delivery_id = ?, assigned_delivery_name = ?, order_status = ?, updated_at = ? WHERE id = ?'
    ).run(deliveryId, deliveryName, nextStatus, nowIso(), id);

    if (deliveryId) {
      const ord = db.prepare('SELECT invoice_number, customer_name FROM orders WHERE id = ?').get(id) as any;
      createNotification({
        event_type: 'delivery_assigned',
        title: `Assigned delivery ${ord?.invoice_number || id}`,
        message: `Deliver to ${ord?.customer_name || 'Customer'}.`,
        target_role: 'delivery',
        target_user_id: deliveryId,
        reference_id: String(id),
      });
    }
    logAudit(req, 'assign_delivery', 'order', id, { deliveryId, deliveryName });
    res.json({ order: sanitizeOrderForUser(getOrderWithItems(id), req.user) });
  }
);

app.patch('/api/orders/:id/verify-cash', requireAuth, requireStaffPermission('paymentEntry'), (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const ord = db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as any;
  if (!ord) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const ts = nowIso();
  db.transaction(() => {
    db.prepare(
      "UPDATE orders SET cash_handoff_verified = 1, payment_status = 'Paid', paid_amount = total_amount, updated_at = ? WHERE id = ?"
    ).run(ts, id);
    db.prepare(
      "UPDATE payments SET status = 'Paid', verified_by = ?, verified_at = ? WHERE order_id = ?"
    ).run(req.user!.full_name, ts, id);
  })();
  logAudit(req, 'verify_cash_handoff', 'order', id);
  res.json({ order: getOrderWithItems(id) });
});

// Mount secondary domain routes (Customers/Ledger, Water, Print, Payments, Suppliers, Reports, Settings, Offers/Pricing)
registerSecondaryRoutes(app, printUpload);
registerUpgradeRoutes(app, imageUpload);
registerBulkAndAiRoutes(app, imageUpload);
registerVerificationRoutes(app);
registerOffersAndPricingRoutes(app);
registerVariantRoutes(app);

// Express error handler (normalizing internal errors into clean human-friendly messages)
app.use((err: any, _req: express.Request, res: Response, _next: express.NextFunction) => {
  if (err) {
    const rawMsg = String(err.message || '');
    const isInternalSql = /SQLITE_|syntax error|no such column|CONSTRAINT failed|ECONN/i.test(rawMsg);
    const status = Number(err.status) || (err.code === 'LIMIT_FILE_SIZE' ? 400 : 400);
    res.status(status).json({
      error: isInternalSql
        ? 'We could not complete your request due to a server processing issue. Please try again.'
        : rawMsg || 'We could not complete your request. Please check your details and try again.',
    });
    return;
  }
  res.status(500).json({ error: 'Something went wrong on our side. Please try again shortly.' });
});

export default app;
