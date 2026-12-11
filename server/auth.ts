import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, nowIso } from './db.ts';
import {
  DEFAULT_STAFF_PERMISSIONS,
  FULL_ADMIN_PERMISSIONS,
  type AuthUser,
  type StaffPermissions,
  type UserRole,
} from '../src/types.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function hashToken(rawToken: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
}

const SESSION_TTL_REMEMBER_MS = 1000 * 60 * 60 * 24 * 14; // 14 days when Remember Me enabled
const SESSION_TTL_STANDARD_MS = 1000 * 60 * 60 * 12; // 12 hours standard session

export function createSession(userId: number, userAgent = '', rememberMe = true): { token: string; expiresAt: string } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const ttl = rememberMe ? SESSION_TTL_REMEMBER_MS : SESSION_TTL_STANDARD_MS;
  const expiresAt = new Date(Date.now() + ttl).toISOString();
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, user_agent, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, userAgent.slice(0, 200), nowIso());
  return { token: rawToken, expiresAt };
}

export function revokeSession(tokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function parsePermissions(role: UserRole, jsonStr: string): StaffPermissions {
  if (role === 'admin') return { ...FULL_ADMIN_PERMISSIONS };
  const none: StaffPermissions = {
    pos: false,
    createBills: false,
    applyDiscounts: false,
    cancelBills: false,
    productSearch: role === 'customer',
    barcodeBilling: false,
    inventoryView: false,
    inventoryEdit: false,
    manageProducts: false,
    generateBarcodes: false,
    printInvoicesLabels: false,
    managePrintJobs: false,
    printServices: role === 'customer',
    xerox: false,
    scanning: false,
    customerRecords: false,
    viewCustomerAddresses: false,
    orderManagement: role === 'delivery',
    manageDeliveryAssignments: false,
    viewPayments: false,
    paymentEntry: false,
    manageCreditLedger: false,
    financialAccess: false,
    reportAccess: false,
    accessSettings: false,
  };
  if (role !== 'staff') return none;

  try {
    const parsed = JSON.parse(jsonStr || '{}');
    const merged: StaffPermissions = { ...DEFAULT_STAFF_PERMISSIONS, ...parsed };
    // Backward compatibility with legacy permission toggles saved before granular upgrade
    if (parsed.inventoryEdit === true && parsed.manageProducts === undefined) {
      merged.manageProducts = true;
    }
    if (parsed.inventoryEdit === true && parsed.generateBarcodes === undefined) {
      merged.generateBarcodes = true;
    }
    if (parsed.paymentEntry === true && parsed.viewPayments === undefined) {
      merged.viewPayments = true;
    }
    if (parsed.customerRecords === true && parsed.manageCreditLedger === undefined) {
      merged.manageCreditLedger = true;
    }
    if (parsed.customerRecords === true && parsed.viewCustomerAddresses === undefined) {
      merged.viewCustomerAddresses = true;
    }
    if (parsed.orderManagement === true && parsed.manageDeliveryAssignments === undefined) {
      merged.manageDeliveryAssignments = true;
    }
    return merged;
  } catch {
    return { ...DEFAULT_STAFF_PERMISSIONS };
  }
}

export function parseDeliveryPermissions(role: UserRole, jsonStr: string) {
  const defaults = {
    can_view_phone: true,
    can_view_address: true,
    can_view_map: true,
    can_collect_cash: true,
    can_upload_proof: true,
    can_report_failed: true,
  };
  if (role !== 'delivery') return defaults;
  try {
    const parsed = JSON.parse(jsonStr || '{}');
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

export function serializeUser(row: any): AuthUser {
  const cust =
    row.role === 'customer'
      ? (db.prepare('SELECT id FROM customers WHERE user_id = ?').get(row.id) as
          | { id: number }
          | undefined)
      : undefined;
  const status = (row.status || (row.is_active ? 'active' : 'inactive')) as AuthUser['status'];
  return {
    id: row.id,
    role: row.role,
    employee_code: row.employee_code || '',
    full_name: row.full_name,
    email: row.email,
    mobile: row.mobile,
    address: row.address,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    permissions: parsePermissions(row.role, row.permissions_json),
    delivery_permissions: parseDeliveryPermissions(row.role, row.delivery_permissions_json || '{}'),
    delivery_area: row.delivery_area || '',
    status,
    pricing_tier: row.pricing_tier || 'retail',
    special_discount_pct: Number(row.special_discount_pct || 0),
    notification_consent: Boolean(row.notification_consent),
    is_active: Boolean(row.is_active) && status === 'active',
    last_login_at: row.last_login_at || null,
    customer_id: cust?.id ?? null,
    created_at: row.created_at,
  };
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const rawToken = extractBearerToken(req);
  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const session = db
    .prepare('SELECT token_hash, user_id, expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as { token_hash: string; user_id: number; expires_at: string } | undefined;

  if (!session) {
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    return;
  }

  if (new Date(session.expires_at).getTime() < Date.now()) {
    revokeSession(tokenHash);
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) as any;
  const userStatus = userRow?.status || (userRow?.is_active ? 'active' : 'inactive');
  if (!userRow || !userRow.is_active || userStatus !== 'active') {
    revokeSession(tokenHash);
    res.status(403).json({
      error:
        userStatus === 'suspended'
          ? 'This account has been suspended by the Store Admin.'
          : 'Account is inactive or unavailable.',
    });
    return;
  }

  req.user = serializeUser(userRow);
  req.sessionTokenHash = tokenHash;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

export function requireStaffPermission(permission: keyof StaffPermissions) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role === 'admin') {
      next();
      return;
    }
    if (req.user.role === 'staff' && req.user.permissions[permission]) {
      next();
      return;
    }
    res.status(403).json({ error: `Permission denied: requires ${permission} access.` });
  };
}

export function requireAnyStaffPermission(...permissions: Array<keyof StaffPermissions>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.user.role === 'admin') {
      next();
      return;
    }
    if (req.user.role === 'staff' && permissions.some((p) => req.user!.permissions[p])) {
      next();
      return;
    }
    res.status(403).json({ error: `Permission denied: requires ${permissions.join(' or ')}.` });
  };
}

export function logAudit(
  req: AuthenticatedRequest,
  action: string,
  entityType: string,
  entityId: string | number = '',
  details: Record<string, unknown> = {}
): void {
  const ip =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
      : req.socket.remoteAddress) || '';
  db.prepare(
    `INSERT INTO audit_logs (user_id, user_name, user_role, action, entity_type, entity_id, details_json, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    req.user?.id ?? null,
    req.user?.full_name ?? 'Anonymous',
    req.user?.role ?? 'guest',
    action,
    entityType,
    String(entityId),
    JSON.stringify(details),
    ip.slice(0, 64),
    nowIso()
  );
}
