import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { StoreSettings } from '../src/types.ts';
import { CLEAN_CATALOG_PRODUCTS, EXACT_16_CATEGORIES } from './cleanCatalogData.ts';
import { AROKYA_ONLY_DAIRY_PRODUCTS, EXPANDED_CATALOG_PRODUCTS } from './catalogExpansionData.ts';

function isDirectoryWritable(dirPath: string): boolean {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    fs.accessSync(dirPath, fs.constants.W_OK);
    const probe = path.join(dirPath, `.write_probe_${process.pid}_${Date.now()}`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveStoragePaths(): {
  dataDir: string;
  uploadsDir: string;
  dbPath: string;
  isEphemeral: boolean;
} {
  const configuredDbPath = String(process.env.DATABASE_PATH || '').trim();
  const configuredDataDir = String(process.env.DATA_DIR || '').trim();
  const projectDataDir = path.resolve(process.cwd(), 'data');
  const preferredDataDir =
    configuredDataDir ||
    (configuredDbPath ? path.dirname(path.resolve(configuredDbPath)) : projectDataDir);

  const runningOnVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

  if (!runningOnVercel && isDirectoryWritable(preferredDataDir)) {
    const dbPath = configuredDbPath ? path.resolve(configuredDbPath) : path.join(preferredDataDir, 'dhanam_stores.db');
    const uploadsDir = path.join(preferredDataDir, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    return { dataDir: preferredDataDir, uploadsDir, dbPath, isEphemeral: false };
  }

  // Fallback for read-only serverless runtimes (e.g. Vercel /var/task) unless explicit writable DATA_DIR was mounted
  if (configuredDataDir && isDirectoryWritable(configuredDataDir)) {
    const dbPath = configuredDbPath ? path.resolve(configuredDbPath) : path.join(configuredDataDir, 'dhanam_stores.db');
    const uploadsDir = path.join(configuredDataDir, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    return { dataDir: configuredDataDir, uploadsDir, dbPath, isEphemeral: false };
  }

  const tmpDataDir = path.join(os.tmpdir(), 'dhanam-stores-data');
  const tmpUploadsDir = path.join(tmpDataDir, 'uploads');
  const tmpDbPath = path.join(tmpDataDir, 'dhanam_stores.db');
  fs.mkdirSync(tmpUploadsDir, { recursive: true });

  // Preserve bundled read-only SQLite seed database once on cold start if available
  const readOnlySeedDb = path.join(projectDataDir, 'dhanam_stores.db');
  if (!fs.existsSync(tmpDbPath) && fs.existsSync(readOnlySeedDb)) {
    try {
      fs.copyFileSync(readOnlySeedDb, tmpDbPath);
    } catch {
      // Non-fatal: SQLite will initialize tables below
    }
  }

  return { dataDir: tmpDataDir, uploadsDir: tmpUploadsDir, dbPath: tmpDbPath, isEphemeral: true };
}

const storagePaths = resolveStoragePaths();
const DATA_DIR = storagePaths.dataDir;
export const UPLOADS_DIR = storagePaths.uploadsDir;
export const DB_PATH = storagePaths.dbPath;
export const IS_EPHEMERAL_STORAGE = storagePaths.isEphemeral;

export const db = new Database(DB_PATH);
if (!IS_EPHEMERAL_STORAGE) {
  db.pragma('journal_mode = WAL');
}
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  // Section A: Business Settings (Official Store Defaults)
  store_name: 'Dhanam Stores',
  owner_name: 'Dhanam',
  tagline: 'Groceries · Vegetables · Stationery · Water Supply · Print & Services',
  store_logo_url: '',
  address_line1: 'A.Kurumbapalayam Bus Stop,',
  address_line2: 'Cheyur Road,',
  city_pincode: 'Cheyur - 641655',
  state_country: 'Tamil Nadu, India.',
  phone: '9944491416',
  email: 'kmtraders1826@gmail.com',
  whatsapp_enabled: true,
  whatsapp_number: '9944491416',
  whatsapp_notify_order: true,
  whatsapp_notify_status: true,
  whatsapp_templates: {
    order_placed:
      'Hello {{customer_name}}, thank you for ordering at Dhanam Stores! Order {{invoice_number}} (Total: ₹{{total}}) has been received.',
    order_ready:
      'Hello {{customer_name}}, your Dhanam Stores order {{invoice_number}} is packed and ready for dispatch/pickup.',
    out_for_delivery:
      'Hello {{customer_name}}, your order {{invoice_number}} from Dhanam Stores is out for delivery.',
    delivered:
      'Thank you for shopping at Dhanam Stores! Order {{invoice_number}} has been delivered.',
    enquiry:
      'Hello Dhanam Stores, I would like to enquire about an order / product.',
  },
  business_hours_open: '06:30',
  business_hours_close: '21:30',
  business_hours_confirmed: true,
  is_holiday: false,
  holiday_note: 'Store is temporarily closed for holiday. Orders will resume soon.',
  currency: 'INR',
  currency_symbol: '₹',
  timezone: 'Asia/Kolkata',
  gstin: '',
  tax_enabled: false,
  default_tax_pct: 0,
  invoice_footer:
    'Thank you for shopping at Dhanam Stores, A.Kurumbapalayam Bus Stop, Cheyur - 641655 · Call/WhatsApp: 9944491416.',

  // Section B: Product Settings
  categories: [...EXACT_16_CATEGORIES],
  product_units: ['kg', 'g', 'l', 'ml', 'pcs', 'pack', 'box', 'can', 'dozen', 'bundle'],
  default_min_stock: 5,
  default_max_stock: 200,
  default_wholesale_min_qty: 10,
  default_rack: '',
  default_product_visible: true,
  default_product_available: true,
  barcode_prefix: 'DHN',
  barcode_format: 'CODE128',

  // Section C: Pricing Settings
  water_can_barcode: '8906001200017',
  water_can_price: 40,
  water_can_deposit: 150,
  water_can_deposit_enabled: true,
  print_rate_bw: 3,
  print_rate_color: 10,
  print_rate_xerox: 2,
  print_rate_scan: 10,
  print_pricing: {
    bw_single_side: 3,
    bw_double_side: 5,
    bw_bulk_threshold: 20,
    bw_bulk_discount_pct: 10,
    color_normal: 10,
    color_high_quality: 15,
    color_full_page: 25,
    color_bulk_threshold: 10,
    color_bulk_discount_pct: 10,
    xerox_single_side: 2,
    xerox_double_side: 3,
    xerox_bulk_threshold: 25,
    xerox_bulk_discount_pct: 10,
    xerox_min_qty: 1,
    scan_per_page: 10,
    scan_bulk_rate: 7,
    scan_bulk_threshold: 10,
    scan_pdf_conversion_fee: 10,
    paper_sizes: [
      { size: 'A4', multiplier: 1, surcharge: 0, enabled: true },
      { size: 'Legal', multiplier: 1.25, surcharge: 0, enabled: true },
      { size: 'A3', multiplier: 2, surcharge: 0, enabled: true },
    ],
    print_bw_enabled: true,
    print_color_enabled: true,
    print_xerox_enabled: true,
    print_scan_enabled: true,
    custom_services: [
      {
        id: 'lamination_a4',
        name: 'A4 Document Lamination',
        unit_label: 'sheet',
        rate: 30,
        extra_charge: 0,
        enabled: true,
      },
      {
        id: 'spiral_binding',
        name: 'Spiral Binding',
        unit_label: 'book',
        rate: 40,
        extra_charge: 0,
        enabled: true,
      },
    ],
  },
  utility_pricing: {
    money_transfer_fee_pct: 1,
    money_transfer_min_fee: 10,
    mobile_recharge_fee_flat: 0,
    water_supply_enabled: true,
    money_transfer_enabled: true,
    mobile_recharge_enabled: true,
    stationery_enabled: true,
    wholesale_enabled: true,
  },

  // Section D: Discount Settings
  max_discount_pct: 50,
  discounts: {
    global_discount_enabled: false,
    global_discount_type: 'percentage',
    global_discount_value: 0,
    min_order_discount_threshold: 1000,
    min_order_discount_type: 'percentage',
    min_order_discount_value: 0,
    wholesale_extra_discount_pct: 0,
    combo_discounts_enabled: true,
    category_discounts: {},
  },

  // Section E: Delivery Settings
  delivery_enabled: true,
  min_order_amount: 100,
  delivery_charge: 20,
  delivery_charge_per_km: 10,
  min_delivery_charge: 20,
  max_delivery_distance_km: 12,
  additional_delivery_charge: 0,
  free_delivery_threshold: 500,
  delivery_distance_km: 10,
  store_lat: 11.1782,
  store_lng: 77.1489,
  area_delivery_charges: [
    { area: 'A.Kurumbapalayam', pincode: '641655', charge: 15, max_km: 3, enabled: true },
    { area: 'Cheyur', pincode: '641655', charge: 25, max_km: 6, enabled: true },
  ],
  delivery_time_slots: [
    'Morning (7:00 AM - 10:00 AM)',
    'Midday (10:00 AM - 2:00 PM)',
    'Evening (4:00 PM - 8:30 PM)',
  ],
  default_delivery_person_id: null,

  // Section F: Payment Settings
  payment_cash_enabled: true,
  payment_paytm_enabled: true,
  payment_razorpay_enabled: true,
  payment_verification_required_for_upi: true,
  refunds_enabled: true,
  paytm_upi_id: process.env.PAYTM_UPI_ID || 'paytm.s38mno4@pty',
  paytm_merchant_name: 'KAMALESH P',
  paytm_qr_image_url: '/assets/aistudio/WhatsApp_Image_2026-12-07_at_7.36.31_AM_d1699e72.jpeg',
  paytm_soundbox_enabled: true,

  // Section H: Notification Settings
  voice_notifications_enabled: true,
  voice_language: 'en-IN',
  notification_prefs: {
    master_enabled: true,
    new_order: true,
    payment: true,
    low_stock: true,
    delivery: true,
    print_request: true,
  },

  // Section I: Appearance Settings (Premium Ruby Red + White + Graphite)
  appearance: {
    theme_mode: 'light',
    primary_color: '#B91C1C',
    secondary_color: '#991B1B',
    sidebar_mode: 'expanded',
    dashboard_layout: 'comfortable',
    store_banner_url: '',
    hero_headline: 'Fresh groceries, farm vegetables, stationery, 20L water cans & everyday essentials.',
    hero_subtitle: 'Dhanam Stores · A.Kurumbapalayam Bus Stop, Cheyur - 641655 · Fast local doorstep delivery.',
    promo_banner_enabled: false,
    promo_banner_text: '',
    intro_enabled: true,
    intro_reduced_motion: false,
  },

  // Section J: Printer Settings
  printer_model: 'Canon PIXMA G3010 Ink Tank Colour Inkjet Printer',
  default_invoice_layout: 'a4',
  printer_config: {
    paper_size: 'A4',
    margin_mm: 10,
    orientation: 'portrait',
    default_copies: 1,
    printer_launch_mode: 'open_app',
    printer_app_name: 'Canon IJ Printer Utility / Windows Default App',
    printer_app_path: '',
    printer_app_protocol: '',
    barcode_label: {
      default_format: 'CODE128',
      label_width_mm: 48,
      label_height_mm: 28,
      bar_width: 1.6,
      bar_height_px: 38,
      font_size_px: 10,
      sheet_margin_mm: 8,
      show_store_name: true,
      show_product_name: true,
      show_tamil_name: false,
      show_price: true,
      show_product_id: true,
    },
  },

  settings_updated_at: '',
  settings_updated_by: 'System Default',
};

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function migratePrintRequestsConstraintIfNeeded(): void {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'print_requests'")
    .get() as { sql: string } | undefined;
  if (!row || row.sql.includes("'custom'")) return;

  db.transaction(() => {
    db.exec(`
      CREATE TABLE print_requests_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_code TEXT NOT NULL UNIQUE,
        customer_user_id INTEGER,
        customer_name TEXT NOT NULL,
        customer_mobile TEXT NOT NULL DEFAULT '',
        service_type TEXT NOT NULL CHECK(service_type IN ('bw_print','color_print','xerox','scanning','custom')),
        service_option TEXT NOT NULL DEFAULT 'standard',
        custom_service_name TEXT NOT NULL DEFAULT '',
        file_name TEXT NOT NULL DEFAULT '',
        file_path TEXT NOT NULL DEFAULT '',
        file_mime TEXT NOT NULL DEFAULT '',
        file_size INTEGER NOT NULL DEFAULT 0,
        page_count INTEGER NOT NULL DEFAULT 1,
        copies INTEGER NOT NULL DEFAULT 1,
        paper_size TEXT NOT NULL DEFAULT 'A4',
        duplex INTEGER NOT NULL DEFAULT 0,
        unit_rate REAL NOT NULL DEFAULT 3,
        extra_charge REAL NOT NULL DEFAULT 0,
        total_amount REAL NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'cash',
        payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_status IN ('Pending','Paid','Failed','Verification Required','Refunded')),
        status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK(status IN ('Pending Approval','Approved','Printing','Completed','Rejected')),
        notes TEXT NOT NULL DEFAULT '',
        handled_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (customer_user_id) REFERENCES users(id) ON DELETE SET NULL
      );

      INSERT INTO print_requests_new (
        id, request_code, customer_user_id, customer_name, customer_mobile, service_type,
        service_option, custom_service_name, file_name, file_path, file_mime, file_size,
        page_count, copies, paper_size, duplex, unit_rate, extra_charge, total_amount,
        payment_method, payment_status, status, notes, handled_by, created_at, updated_at
      )
      SELECT
        id, request_code, customer_user_id, customer_name, customer_mobile, service_type,
        CASE WHEN duplex = 1 THEN 'double' ELSE 'standard' END, '',
        file_name, file_path, file_mime, file_size,
        page_count, copies, paper_size, duplex, unit_rate, 0, total_amount,
        payment_method, payment_status, status, notes, handled_by, created_at, updated_at
      FROM print_requests;

      DROP TABLE print_requests;
      ALTER TABLE print_requests_new RENAME TO print_requests;
    `);
  })();
}

function migrateOrdersConstraintIfNeeded(): void {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'orders'")
    .get() as { sql: string } | undefined;
  if (!row || row.sql.includes("'Failed Delivery'")) return;

  db.transaction(() => {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE orders_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        invoice_number TEXT NOT NULL UNIQUE,
        idempotency_key TEXT UNIQUE,
        channel TEXT NOT NULL CHECK(channel IN ('pos','online')),
        customer_id INTEGER,
        customer_user_id INTEGER,
        customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
        customer_mobile TEXT NOT NULL DEFAULT '',
        delivery_address TEXT NOT NULL DEFAULT '',
        delivery_lat REAL,
        delivery_lng REAL,
        delivery_type TEXT NOT NULL DEFAULT 'counter' CHECK(delivery_type IN ('counter','delivery','pickup')),
        delivery_time_slot TEXT NOT NULL DEFAULT '',
        pricing_mode TEXT NOT NULL DEFAULT 'retail' CHECK(pricing_mode IN ('retail','wholesale','special')),
        subtotal REAL NOT NULL DEFAULT 0,
        discount_amount REAL NOT NULL DEFAULT 0,
        discount_details_json TEXT NOT NULL DEFAULT '',
        tax_amount REAL NOT NULL DEFAULT 0,
        delivery_charge REAL NOT NULL DEFAULT 0,
        total_amount REAL NOT NULL DEFAULT 0,
        cost_total REAL NOT NULL DEFAULT 0,
        paid_amount REAL NOT NULL DEFAULT 0,
        credit_amount REAL NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'cash',
        payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_status IN ('Pending','Paid','Failed','Verification Required','Refunded')),
        payment_reference TEXT NOT NULL DEFAULT '',
        order_status TEXT NOT NULL DEFAULT 'Order Placed' CHECK(order_status IN ('Order Placed','Accepted','Assigned','Preparing','Ready for Dispatch','Picked Up','Out for Delivery','Delivered','Failed Delivery','Cancelled')),
        assigned_delivery_id INTEGER,
        assigned_delivery_name TEXT NOT NULL DEFAULT '',
        cash_collected_by_delivery REAL NOT NULL DEFAULT 0,
        cash_handoff_verified INTEGER NOT NULL DEFAULT 0,
        proof_image_url TEXT NOT NULL DEFAULT '',
        delivery_notes TEXT NOT NULL DEFAULT '',
        failure_reason TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
        FOREIGN KEY (customer_user_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (assigned_delivery_id) REFERENCES users(id) ON DELETE SET NULL
      );

      INSERT INTO orders_new (
        id, invoice_number, idempotency_key, channel, customer_id, customer_user_id,
        customer_name, customer_mobile, delivery_address, delivery_lat, delivery_lng,
        delivery_type, delivery_time_slot, pricing_mode, subtotal, discount_amount, discount_details_json,
        tax_amount, delivery_charge, total_amount, cost_total, paid_amount, credit_amount,
        payment_method, payment_status, payment_reference, order_status,
        assigned_delivery_id, assigned_delivery_name, cash_collected_by_delivery, cash_handoff_verified,
        proof_image_url, delivery_notes, failure_reason,
        notes, created_by, created_at, updated_at
      )
      SELECT
        id, invoice_number, idempotency_key, channel, customer_id, customer_user_id,
        customer_name, customer_mobile, delivery_address, delivery_lat, delivery_lng,
        delivery_type, COALESCE(delivery_time_slot, ''), pricing_mode, subtotal, discount_amount, COALESCE(discount_details_json, ''),
        tax_amount, delivery_charge, total_amount, cost_total, paid_amount, credit_amount,
        payment_method, payment_status, payment_reference, order_status,
        assigned_delivery_id, assigned_delivery_name, cash_collected_by_delivery, cash_handoff_verified,
        '', '', '',
        notes, created_by, created_at, updated_at
      FROM orders;

      DROP TABLE orders;
      ALTER TABLE orders_new RENAME TO orders;
      CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
      CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
      CREATE INDEX IF NOT EXISTS idx_orders_customer_user ON orders(customer_user_id);
      CREATE INDEX IF NOT EXISTS idx_orders_delivery ON orders(assigned_delivery_id);
      PRAGMA foreign_keys = ON;
    `);
  })();
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role TEXT NOT NULL CHECK(role IN ('admin','staff','delivery','customer')),
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      mobile TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      latitude REAL,
      longitude REAL,
      permissions_json TEXT NOT NULL DEFAULT '{}',
      pricing_tier TEXT NOT NULL DEFAULT 'retail' CHECK(pricing_tier IN ('retail','wholesale','special')),
      special_discount_pct REAL NOT NULL DEFAULT 0,
      notification_consent INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customer_addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT 'Home',
      address_line TEXT NOT NULL,
      landmark TEXT NOT NULL DEFAULT '',
      pincode TEXT NOT NULL DEFAULT '641655',
      latitude REAL,
      longitude REAL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mobile TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '',
      products_supplied TEXT NOT NULL DEFAULT '',
      outstanding_balance REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_code TEXT NOT NULL UNIQUE,
      english_name TEXT NOT NULL,
      tamil_name TEXT NOT NULL DEFAULT '',
      barcode TEXT UNIQUE,
      barcode_format TEXT NOT NULL DEFAULT 'CODE128',
      image_url TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Grocery',
      subcategory TEXT NOT NULL DEFAULT '',
      brand TEXT NOT NULL DEFAULT '',
      product_size TEXT NOT NULL DEFAULT '',
      buying_price REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0,
      wholesale_price REAL NOT NULL DEFAULT 0,
      wholesale_min_qty REAL NOT NULL DEFAULT 10,
      special_price REAL,
      stock_quantity REAL NOT NULL DEFAULT 0,
      low_stock_threshold REAL NOT NULL DEFAULT 5,
      max_stock REAL NOT NULL DEFAULT 200,
      unit TEXT NOT NULL DEFAULT 'pcs',
      is_weight_based INTEGER NOT NULL DEFAULT 0,
      rack_number TEXT NOT NULL DEFAULT '',
      supplier_id INTEGER,
      supplier_name TEXT NOT NULL DEFAULT '',
      expiry_date TEXT,
      is_quick_item INTEGER NOT NULL DEFAULT 0,
      is_visible INTEGER NOT NULL DEFAULT 1,
      is_available INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      delta REAL NOT NULL,
      previous_qty REAL NOT NULL,
      new_qty REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      reference_type TEXT NOT NULL DEFAULT 'manual',
      reference_id TEXT NOT NULL DEFAULT '',
      performed_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS supplier_purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL,
      supplier_name TEXT NOT NULL,
      invoice_ref TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_due REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('draft','confirmed')),
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      reference_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS combos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      tamil_name TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      selling_price REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS combo_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      combo_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity REAL NOT NULL,
      FOREIGN KEY (combo_id) REFERENCES combos(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      full_name TEXT NOT NULL,
      mobile TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      pricing_tier TEXT NOT NULL DEFAULT 'retail' CHECK(pricing_tier IN ('retail','wholesale','special')),
      special_discount_pct REAL NOT NULL DEFAULT 0,
      outstanding_balance REAL NOT NULL DEFAULT 0,
      credit_due_date TEXT,
      water_pending_cans INTEGER NOT NULL DEFAULT 0,
      water_deposit_held REAL NOT NULL DEFAULT 0,
      water_balance REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS customer_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      entry_type TEXT NOT NULL,
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      reference_no TEXT NOT NULL DEFAULT '',
      due_date TEXT,
      notes TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      channel TEXT NOT NULL CHECK(channel IN ('pos','online')),
      customer_id INTEGER,
      customer_user_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
      customer_mobile TEXT NOT NULL DEFAULT '',
      delivery_address TEXT NOT NULL DEFAULT '',
      delivery_lat REAL,
      delivery_lng REAL,
      delivery_type TEXT NOT NULL DEFAULT 'counter' CHECK(delivery_type IN ('counter','delivery','pickup')),
      delivery_time_slot TEXT NOT NULL DEFAULT '',
      pricing_mode TEXT NOT NULL DEFAULT 'retail' CHECK(pricing_mode IN ('retail','wholesale','special')),
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      discount_details_json TEXT NOT NULL DEFAULT '',
      tax_amount REAL NOT NULL DEFAULT 0,
      delivery_charge REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      cost_total REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      credit_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_status IN ('Pending','Paid','Failed','Verification Required','Refunded')),
      payment_reference TEXT NOT NULL DEFAULT '',
      order_status TEXT NOT NULL DEFAULT 'Order Placed' CHECK(order_status IN ('Order Placed','Accepted','Preparing','Ready for Dispatch','Out for Delivery','Delivered','Cancelled')),
      assigned_delivery_id INTEGER,
      assigned_delivery_name TEXT NOT NULL DEFAULT '',
      cash_collected_by_delivery REAL NOT NULL DEFAULT 0,
      cash_handoff_verified INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
      FOREIGN KEY (customer_user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (assigned_delivery_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      item_type TEXT NOT NULL DEFAULT 'product' CHECK(item_type IN ('product','combo')),
      product_id INTEGER,
      combo_id INTEGER,
      name TEXT NOT NULL,
      tamil_name TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL DEFAULT 'pcs',
      quantity REAL NOT NULL,
      unit_price REAL NOT NULL,
      buying_price REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL,
      weight_label TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS held_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL DEFAULT 'Held Bill',
      customer_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
      pricing_mode TEXT NOT NULL DEFAULT 'retail',
      discount_amount REAL NOT NULL DEFAULT 0,
      items_json TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      held_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER,
      invoice_number TEXT NOT NULL DEFAULT '',
      customer_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'order' CHECK(source_type IN ('order','ledger','water','print','utility')),
      source_id INTEGER,
      provider TEXT NOT NULL DEFAULT 'cash',
      amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Paid','Failed','Verification Required','Refunded')),
      transaction_ref TEXT NOT NULL DEFAULT '',
      gateway_order_id TEXT NOT NULL DEFAULT '',
      gateway_payment_id TEXT NOT NULL DEFAULT '',
      refund_status TEXT NOT NULL DEFAULT '',
      refund_amount REAL NOT NULL DEFAULT 0,
      verified_by TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS water_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL DEFAULT '',
      delivery_address TEXT NOT NULL DEFAULT '',
      cans_delivered INTEGER NOT NULL DEFAULT 0,
      empty_cans_returned INTEGER NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL DEFAULT 40,
      deposit_charged REAL NOT NULL DEFAULT 0,
      deposit_refunded REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_status IN ('Pending','Paid','Failed','Verification Required','Refunded')),
      assigned_delivery_id INTEGER,
      assigned_delivery_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Delivered' CHECK(status IN ('Scheduled','Out for Delivery','Delivered','Cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_delivery_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS print_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_code TEXT NOT NULL UNIQUE,
      customer_user_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL DEFAULT '',
      service_type TEXT NOT NULL CHECK(service_type IN ('bw_print','color_print','xerox','scanning','custom')),
      service_option TEXT NOT NULL DEFAULT 'standard',
      custom_service_name TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      file_path TEXT NOT NULL DEFAULT '',
      file_mime TEXT NOT NULL DEFAULT '',
      file_size INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 1,
      copies INTEGER NOT NULL DEFAULT 1,
      paper_size TEXT NOT NULL DEFAULT 'A4',
      duplex INTEGER NOT NULL DEFAULT 0,
      unit_rate REAL NOT NULL DEFAULT 3,
      extra_charge REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      payment_status TEXT NOT NULL DEFAULT 'Pending' CHECK(payment_status IN ('Pending','Paid','Failed','Verification Required','Refunded')),
      status TEXT NOT NULL DEFAULT 'Pending Approval' CHECK(status IN ('Pending Approval','Approved','Printing','Completed','Rejected')),
      notes TEXT NOT NULL DEFAULT '',
      handled_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS product_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_user_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL,
      brand_or_details TEXT NOT NULL DEFAULT '',
      quantity_needed TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Available','Rejected')),
      admin_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (customer_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS wishlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, product_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS utility_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_type TEXT NOT NULL CHECK(service_type IN ('money_transfer','mobile_recharge')),
      customer_name TEXT NOT NULL,
      customer_mobile TEXT NOT NULL DEFAULT '',
      recipient_or_operator TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      service_fee REAL NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      reference_no TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Completed' CHECK(status IN ('Pending','Completed','Failed')),
      notes TEXT NOT NULL DEFAULT '',
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      expense_date TEXT NOT NULL,
      recorded_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      voice_text TEXT NOT NULL DEFAULT '',
      target_role TEXT NOT NULL DEFAULT 'admin',
      target_user_id INTEGER,
      reference_id TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT 'System',
      user_role TEXT NOT NULL DEFAULT 'system',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS print_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_code TEXT NOT NULL UNIQUE,
      job_type TEXT NOT NULL,
      title TEXT NOT NULL,
      printer_name TEXT NOT NULL DEFAULT 'Canon PIXMA G3010 Ink Tank Colour Inkjet Printer',
      paper_size TEXT NOT NULL DEFAULT 'A4',
      color_mode TEXT NOT NULL DEFAULT 'color' CHECK(color_mode IN ('bw','color')),
      copies INTEGER NOT NULL DEFAULT 1,
      page_range TEXT NOT NULL DEFAULT 'all',
      orientation TEXT NOT NULL DEFAULT 'portrait' CHECK(orientation IN ('portrait','landscape')),
      duplex INTEGER NOT NULL DEFAULT 0,
      source_ref TEXT NOT NULL DEFAULT '',
      payload_html TEXT NOT NULL DEFAULT '',
      payload_text TEXT NOT NULL DEFAULT '',
      file_path TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Printing','Completed','Failed','Cancelled')),
      error_message TEXT NOT NULL DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT '',
      completed_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS print_agent_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL DEFAULT 'Windows Canon G3010 Counter PC',
      printer_name TEXT NOT NULL DEFAULT 'Canon PIXMA G3010',
      last_seen_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE,
      invoice_number TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Unverified' CHECK(status IN ('Unverified','In Progress','Discrepancy','Verified & Finalized')),
      original_items_json TEXT NOT NULL,
      scanned_items_json TEXT NOT NULL DEFAULT '[]',
      comparison_json TEXT NOT NULL DEFAULT '{}',
      exceptions_json TEXT NOT NULL DEFAULT '[]',
      resolution_reason TEXT NOT NULL DEFAULT '',
      verified_by TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      finalized_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS store_offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      offer_kind TEXT NOT NULL CHECK(offer_kind IN ('festival','category','bogo','min_cart','first_order','free_delivery','flash_deal')),
      festival_name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      banner_text TEXT NOT NULL DEFAULT '',
      discount_type TEXT NOT NULL DEFAULT 'percentage' CHECK(discount_type IN ('percentage','flat','free_delivery','bogo')),
      discount_value REAL NOT NULL DEFAULT 0,
      buy_qty INTEGER NOT NULL DEFAULT 1,
      get_qty INTEGER NOT NULL DEFAULT 0,
      min_cart_amount REAL NOT NULL DEFAULT 0,
      max_discount_amount REAL NOT NULL DEFAULT 0,
      target_category TEXT NOT NULL DEFAULT '',
      target_product_ids_json TEXT NOT NULL DEFAULT '[]',
      start_at TEXT,
      end_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_featured INTEGER NOT NULL DEFAULT 0,
      stackable INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT 'Admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE COLLATE NOCASE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      discount_type TEXT NOT NULL DEFAULT 'percentage' CHECK(discount_type IN ('percentage','flat','free_delivery')),
      discount_value REAL NOT NULL DEFAULT 0,
      min_cart_amount REAL NOT NULL DEFAULT 0,
      max_discount_amount REAL NOT NULL DEFAULT 0,
      max_uses_total INTEGER NOT NULL DEFAULT 0,
      max_uses_per_customer INTEGER NOT NULL DEFAULT 1,
      used_count INTEGER NOT NULL DEFAULT 0,
      valid_from TEXT,
      valid_until TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      stackable INTEGER NOT NULL DEFAULT 0,
      applicable_categories_json TEXT NOT NULL DEFAULT '[]',
      created_by TEXT NOT NULL DEFAULT 'Admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS coupon_redemptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      coupon_id INTEGER NOT NULL,
      order_id INTEGER NOT NULL,
      user_id INTEGER,
      customer_id INTEGER,
      discount_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_reset_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      identifier TEXT NOT NULL,
      role TEXT NOT NULL,
      token_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Issued','Completed','Expired')),
      expires_at TEXT,
      created_at TEXT NOT NULL,
      resolved_by TEXT NOT NULL DEFAULT '',
      resolved_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS product_variants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      variant_code TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'pcs',
      size_value REAL,
      sku TEXT NOT NULL DEFAULT '',
      barcode TEXT UNIQUE,
      barcode_format TEXT NOT NULL DEFAULT 'CODE128',
      mrp REAL,
      selling_price REAL,
      purchase_price REAL,
      wholesale_price REAL,
      stock_quantity REAL NOT NULL DEFAULT 0,
      low_stock_threshold REAL NOT NULL DEFAULT 5,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
    CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
    CREATE INDEX IF NOT EXISTS idx_variants_barcode ON product_variants(barcode);
    CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
    CREATE INDEX IF NOT EXISTS idx_orders_customer_user ON orders(customer_user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_delivery ON orders(assigned_delivery_id);
    CREATE INDEX IF NOT EXISTS idx_ledger_customer ON customer_ledger(customer_id);
    CREATE INDEX IF NOT EXISTS idx_water_customer ON water_deliveries(customer_id);
    CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_role ON notifications(target_role, is_read);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs(status);
    CREATE INDEX IF NOT EXISTS idx_order_verifications_order ON order_verifications(order_id);
    CREATE INDEX IF NOT EXISTS idx_store_offers_active ON store_offers(is_active, start_at, end_at);
    CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);
  `);

  // Safe idempotent column migrations for pre-existing databases
  ensureColumn('users', 'status', "TEXT NOT NULL DEFAULT 'active'");
  ensureColumn('users', 'delivery_area', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('users', 'delivery_permissions_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('users', 'last_login_at', 'TEXT');
  ensureColumn('users', 'employee_code', "TEXT NOT NULL DEFAULT ''");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_employee_code ON users(employee_code) WHERE employee_code != ''");

  ensureColumn('products', 'barcode_format', "TEXT NOT NULL DEFAULT 'CODE128'");
  ensureColumn('products', 'back_image_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'max_stock', 'REAL NOT NULL DEFAULT 200');
  ensureColumn('products', 'brand', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'product_size', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'description', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'base_product_group', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'is_visible', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('products', 'is_available', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('products', 'original_price', 'REAL');
  ensureColumn('products', 'offer_active', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'offer_type', "TEXT NOT NULL DEFAULT 'none'");
  ensureColumn('products', 'offer_value', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('products', 'offer_buy_qty', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('products', 'offer_get_qty', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'offer_min_qty', 'REAL NOT NULL DEFAULT 1');
  ensureColumn('products', 'offer_max_qty', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('products', 'offer_start_at', 'TEXT');
  ensureColumn('products', 'offer_end_at', 'TEXT');
  ensureColumn('products', 'offer_badge', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'offer_description', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('products', 'price_pending', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'image_verified', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'image_status', "TEXT NOT NULL DEFAULT 'pending_upload'");

  ensureColumn('order_items', 'variant_id', 'INTEGER');
  ensureColumn('order_items', 'variant_label', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('order_items', 'barcode_scanned', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('orders', 'delivery_time_slot', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('orders', 'discount_details_json', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('orders', 'proof_image_url', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('orders', 'delivery_notes', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('orders', 'failure_reason', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('orders', 'verification_status', "TEXT NOT NULL DEFAULT 'Unverified'");
  ensureColumn('orders', 'coupon_code', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('orders', 'delivery_distance_km', 'REAL');
  ensureColumn('orders', 'payment_splits_json', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('orders', 'change_returned', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('print_jobs', 'action_mode', "TEXT NOT NULL DEFAULT 'silent_print'");
  ensureColumn('print_jobs', 'app_path', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('print_jobs', 'app_protocol', "TEXT NOT NULL DEFAULT ''");
  migratePrintRequestsConstraintIfNeeded();
  migrateOrdersConstraintIfNeeded();

  // Backfill employee codes cleanly for existing staff / delivery / admin accounts without altering passwords
  const teamMissingCodes = db
    .prepare("SELECT id, role FROM users WHERE role IN ('admin','staff','delivery') AND (employee_code IS NULL OR TRIM(employee_code) = '')")
    .all() as Array<{ id: number; role: string }>;
  for (const row of teamMissingCodes) {
    const prefix = row.role === 'admin' ? 'ADM' : row.role === 'staff' ? 'STF' : 'DLV';
    db.prepare('UPDATE users SET employee_code = ? WHERE id = ?').run(`${prefix}-${String(row.id).padStart(3, '0')}`, row.id);
  }

  // Sync user status with legacy is_active if inactive
  db.prepare("UPDATE users SET status = 'inactive' WHERE is_active = 0 AND status = 'active'").run();

  // Ensure default store settings row exists (configuration only)
  const existing = db.prepare('SELECT key, value_json FROM store_settings WHERE key = ?').get('main') as
    | { key: string; value_json: string }
    | undefined;
  if (!existing) {
    db.prepare('INSERT INTO store_settings (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'main',
      JSON.stringify(DEFAULT_STORE_SETTINGS),
      new Date().toISOString()
    );
  } else {
    // Upgrade untouched defaults (official contact, Paytm QR, Navy-Purple-Coral brand migration from legacy #047857)
    try {
      const parsed = JSON.parse(existing.value_json);
      let changed = false;
      if (parsed.water_can_barcode === '8906001200014') {
        parsed.water_can_barcode = '8906001200017';
        changed = true;
      }
      if (!parsed.paytm_upi_id || !String(parsed.paytm_upi_id).trim()) {
        parsed.paytm_upi_id = 'paytm.s38mno4@pty';
        if (!parsed.paytm_merchant_name || parsed.paytm_merchant_name === 'DHANAM STORES') {
          parsed.paytm_merchant_name = 'KAMALESH P';
        }
        changed = true;
      }
      if (!parsed.paytm_qr_image_url) {
        parsed.paytm_qr_image_url = '/assets/aistudio/WhatsApp_Image_2026-12-07_at_7.36.31_AM_d1699e72.jpeg';
        changed = true;
      }
      if (!parsed.phone || !String(parsed.phone).trim()) {
        parsed.phone = '9944491416';
        changed = true;
      }
      if (!parsed.whatsapp_number || !String(parsed.whatsapp_number).trim()) {
        parsed.whatsapp_number = '9944491416';
        changed = true;
      }
      if (!parsed.email || !String(parsed.email).trim()) {
        parsed.email = 'kmtraders1826@gmail.com';
        changed = true;
      }
      if (!parsed.owner_name || !String(parsed.owner_name).trim()) {
        parsed.owner_name = 'Dhanam';
        changed = true;
      }
      if (
        parsed.appearance?.primary_color === '#047857' ||
        parsed.appearance?.primary_color === '#5B21B6' ||
        parsed.appearance?.primary_color === '#174D35' ||
        parsed.appearance?.primary_color === '#12233E'
      ) {
        parsed.appearance.primary_color = '#B91C1C';
        changed = true;
      }
      if (
        parsed.appearance?.secondary_color === '#b45309' ||
        parsed.appearance?.secondary_color === '#EA580C' ||
        parsed.appearance?.secondary_color === '#39865A' ||
        parsed.appearance?.secondary_color === '#0D7A6B'
      ) {
        parsed.appearance.secondary_color = '#991B1B';
        changed = true;
      }
      if (changed) {
        db.prepare('UPDATE store_settings SET value_json = ? WHERE key = ?').run(JSON.stringify(parsed), 'main');
      }
    } catch {
      // ignore malformed JSON fallback
    }
  }

  // One-time safe cleanup of old demo DHN-* seeded products & rebuild into exact 16-category parent-variant catalogue.
  // Never overwrites user edits after completion marker is written.
  const rebuildMarker = db
    .prepare('SELECT value_json FROM store_settings WHERE key = ?')
    .get('catalog_rebuild_v2_done') as { value_json: string } | undefined;

  if (!rebuildMarker) {
    const ts = new Date().toISOString();
    const rebuildTx = db.transaction(() => {
      // 1. Identify any products referenced by real historical records (preserve them safely via archive)
      const referencedRows = db
        .prepare(
          `SELECT DISTINCT product_id AS id FROM order_items WHERE product_id IS NOT NULL
           UNION
           SELECT DISTINCT product_id AS id FROM stock_adjustments WHERE product_id IS NOT NULL
           UNION
           SELECT DISTINCT product_id AS id FROM combo_items WHERE product_id IS NOT NULL
           UNION
           SELECT DISTINCT product_id AS id FROM wishlists WHERE product_id IS NOT NULL`
        )
        .all() as Array<{ id: number }>;
      const referencedIds = new Set(referencedRows.map((r) => Number(r.id)));

      const oldSeeded = db
        .prepare("SELECT id, product_code FROM products WHERE product_code LIKE 'DHN-%'")
        .all() as Array<{ id: number; product_code: string }>;

      const archiveStmt = db.prepare(
        'UPDATE products SET is_active = 0, is_visible = 0, is_available = 0, updated_at = ? WHERE id = ?'
      );
      const deleteUnrefStmt = db.prepare('DELETE FROM products WHERE id = ?');

      let archivedCount = 0;
      let removedCount = 0;
      for (const row of oldSeeded) {
        if (referencedIds.has(Number(row.id))) {
          archiveStmt.run(ts, row.id);
          archivedCount += 1;
        } else {
          deleteUnrefStmt.run(row.id);
          removedCount += 1;
        }
      }

      // 2. Insert clean single-parent products + their pack-size variants (NO fake barcodes, NO guessed prices)
      const checkParent = db.prepare('SELECT id FROM products WHERE product_code = ? LIMIT 1');
      const insertParent = db.prepare(
        `INSERT INTO products (
          product_code, english_name, tamil_name, barcode, barcode_format,
          image_url, back_image_url, category, subcategory, brand, product_size,
          description, base_product_group,
          buying_price, original_price, selling_price, wholesale_price, wholesale_min_qty,
          stock_quantity, low_stock_threshold, max_stock, unit, is_weight_based, rack_number,
          is_quick_item, is_visible, is_available, is_active,
          price_pending, image_verified, image_status,
          created_at, updated_at
        ) VALUES (
          ?, ?, ?, NULL, 'CODE128',
          ?, '', ?, ?, ?, ?,
          ?, ?,
          0, NULL, 0, 0, 10,
          0, 5, 500, ?, ?, '',
          ?, 1, 1, 1,
          1, ?, ?,
          ?, ?
        )`
      );
      const insertVariant = db.prepare(
        `INSERT INTO product_variants (
          product_id, variant_code, label, unit, size_value, sku,
          barcode, barcode_format, mrp, selling_price, purchase_price, wholesale_price,
          stock_quantity, low_stock_threshold, is_default, is_active,
          created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          NULL, 'CODE128', NULL, NULL, NULL, NULL,
          0, 5, ?, 1,
          ?, ?
        )`
      );

      let parentCount = 0;
      let variantCount = 0;

      for (const item of CLEAN_CATALOG_PRODUCTS) {
        if (checkParent.get(item.product_code)) continue;
        const imgUrl = (item.image_url || '').trim();
        const imgVerified = imgUrl && item.image_verified ? 1 : 0;
        const imgStatus = imgVerified ? 'verified' : imgUrl ? 'needs_review' : 'pending_upload';
        const defaultSizeLabel = item.variants[0]?.label || '';

        const res = insertParent.run(
          item.product_code,
          item.english_name,
          item.tamil_name,
          imgUrl,
          item.category,
          item.subcategory,
          item.brand,
          defaultSizeLabel,
          item.description || '',
          item.product_code,
          item.unit,
          item.is_weight_based ? 1 : 0,
          item.is_quick_item ? 1 : 0,
          imgVerified,
          imgStatus,
          ts,
          ts
        );
        const productId = Number(res.lastInsertRowid);
        parentCount += 1;

        item.variants.forEach((v, idx) => {
          const variantCode = `${item.product_code}-V${String(idx + 1).padStart(2, '0')}`;
          insertVariant.run(
            productId,
            variantCode,
            v.label,
            v.unit,
            v.size_value ?? null,
            variantCode,
            idx === 0 ? 1 : 0,
            ts,
            ts
          );
          variantCount += 1;
        });
      }

      // 3. Update store_settings categories to exact 16 requested names (preserving all other settings)
      const mainRow = db.prepare('SELECT value_json FROM store_settings WHERE key = ?').get('main') as
        | { value_json: string }
        | undefined;
      if (mainRow) {
        try {
          const parsed = JSON.parse(mainRow.value_json);
          parsed.categories = [...EXACT_16_CATEGORIES];
          db.prepare('UPDATE store_settings SET value_json = ?, updated_at = ? WHERE key = ?').run(
            JSON.stringify(parsed),
            ts,
            'main'
          );
        } catch {
          // ignore malformed settings JSON
        }
      }

      db.prepare(
        'INSERT INTO store_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
      ).run(
        'catalog_rebuild_v2_done',
        JSON.stringify({
          completed_at: ts,
          removed_demo_products: removedCount,
          archived_demo_products: archivedCount,
          parent_products: parentCount,
          variants: variantCount,
        }),
        ts
      );
    });
    rebuildTx();
  }

  // Safe atomic POS NEW BILL reservation table
  db.exec(`
    CREATE TABLE IF NOT EXISTS pos_bill_reservations (
      bill_number TEXT PRIMARY KEY,
      date_key TEXT NOT NULL,
      seq INTEGER NOT NULL,
      cashier_user_id INTEGER,
      cashier_name TEXT DEFAULT '',
      status TEXT DEFAULT 'active',
      order_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_bill_res_date_seq ON pos_bill_reservations(date_key, seq DESC);
  `);

  // One-time v3 migration: Arokya-only Dairy, expand catalogue to ~850+ distinct parent products, set ALL stock = 50
  const expandDone = db
    .prepare('SELECT value_json FROM store_settings WHERE key = ?')
    .get('catalog_expand_v3_done') as { value_json: string } | undefined;

  if (!expandDone) {
    const expandTx = db.transaction(() => {
      const ts = new Date().toISOString();

      // 1. Strict Dairy restriction: remove/archive all non-Arokya dairy products
      const dairyRows = db
        .prepare("SELECT id, english_name, product_code FROM products WHERE category = 'Dairy Products'")
        .all() as Array<{ id: number; english_name: string; product_code: string }>;

      let dairyRemoved = 0;
      let dairyArchived = 0;
      for (const dr of dairyRows) {
        const lower = dr.english_name.trim().toLowerCase();
        if (lower === 'arokya milk' || lower === 'arokya curd') continue;
        const refs =
          ((db.prepare('SELECT COUNT(*) as c FROM order_items WHERE product_id = ?').get(dr.id) as { c: number })?.c || 0) +
          ((db.prepare('SELECT COUNT(*) as c FROM stock_adjustments WHERE product_id = ?').get(dr.id) as { c: number })?.c || 0) +
          ((db.prepare('SELECT COUNT(*) as c FROM supplier_purchases WHERE items_json LIKE ?').get(`%"product_id":${dr.id}%`) as { c: number })?.c || 0);
        if (refs > 0) {
          db.prepare('UPDATE products SET is_active = 0, is_visible = 0, is_available = 0, updated_at = ? WHERE id = ?').run(ts, dr.id);
          db.prepare('UPDATE product_variants SET is_active = 0, updated_at = ? WHERE product_id = ?').run(ts, dr.id);
          dairyArchived += 1;
        } else {
          db.prepare('DELETE FROM product_variants WHERE product_id = ?').run(dr.id);
          db.prepare('DELETE FROM products WHERE id = ?').run(dr.id);
          dairyRemoved += 1;
        }
      }

      // 2. Build duplicate-prevention set of existing active products
      const existingNames = new Set<string>(
        (db.prepare('SELECT english_name FROM products WHERE is_active = 1').all() as Array<{ english_name: string }>).map(
          (r) => r.english_name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ')
        )
      );
      const existingCodes = new Set<string>(
        (db.prepare('SELECT product_code FROM products').all() as Array<{ product_code: string }>).map((r) =>
          String(r.product_code || '').trim().toUpperCase()
        )
      );

      const insertParent = db.prepare(`
        INSERT INTO products (
          english_name, tamil_name, image_url, back_image_url, category, subcategory, brand, product_size,
          base_product_group, description, product_code, barcode, barcode_format,
          buying_price, original_price, selling_price, wholesale_price, wholesale_min_qty,
          special_price, stock_quantity, low_stock_threshold, max_stock, unit,
          is_weight_based, is_quick_item, is_visible, is_available, is_active,
          price_pending, image_verified, image_status, created_at, updated_at
        ) VALUES (
          ?, ?, ?, '', ?, ?, ?, ?,
          '', ?, ?, NULL, 'CODE128',
          0, NULL, 0, 0, 10,
          NULL, 50, 5, 200, ?,
          ?, ?, 1, 1, 1,
          1, ?, ?, ?, ?
        )
      `);

      const insertVariant = db.prepare(`
        INSERT INTO product_variants (
          product_id, variant_code, label, unit, size_value, sku,
          barcode, barcode_format, mrp, selling_price, purchase_price, wholesale_price,
          stock_quantity, low_stock_threshold, is_default, is_active, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          NULL, 'CODE128', NULL, NULL, NULL, NULL,
          50, 5, ?, 1, ?, ?
        )
      `);

      let addedParents = 0;
      let addedVariants = 0;
      let duplicatesPrevented = 0;

      const toInsert = [...AROKYA_ONLY_DAIRY_PRODUCTS, ...EXPANDED_CATALOG_PRODUCTS];
      for (const item of toInsert) {
        const normName = item.english_name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
        if (existingNames.has(normName)) {
          duplicatesPrevented += 1;
          continue;
        }
        let code = item.product_code.toUpperCase();
        if (existingCodes.has(code)) {
          let bump = 1;
          while (existingCodes.has(`${code}-${bump}`)) bump += 1;
          code = `${code}-${bump}`;
        }

        const defaultSizeLabel = item.variants[0]?.label || item.unit;
        const imgUrl = item.image_url || '';
        const imgVerified = item.image_verified ? 1 : 0;
        const imgStatus = imgUrl ? (imgVerified ? 'verified' : 'needs_verification') : 'pending_upload';

        const pRes = insertParent.run(
          item.english_name,
          item.tamil_name,
          imgUrl,
          item.category,
          item.subcategory,
          item.brand,
          defaultSizeLabel,
          item.description || '',
          code,
          item.unit,
          item.is_weight_based ? 1 : 0,
          item.is_quick_item ? 1 : 0,
          imgVerified,
          imgStatus,
          ts,
          ts
        );
        const productId = Number(pRes.lastInsertRowid);
        existingNames.add(normName);
        existingCodes.add(code);
        addedParents += 1;

        item.variants.forEach((v, idx) => {
          const variantCode = `${code}-V${String(idx + 1).padStart(2, '0')}`;
          insertVariant.run(
            productId,
            variantCode,
            v.label,
            v.unit,
            v.size_value ?? null,
            variantCode,
            idx === 0 ? 1 : 0,
            ts,
            ts
          );
          addedVariants += 1;
        });
      }

      // 3. Explicit user instruction: set ALL active variant stock = 50 and sync parent totals
      db.prepare('UPDATE product_variants SET stock_quantity = 50, updated_at = ? WHERE is_active = 1').run(ts);
      const allActiveIds = db
        .prepare('SELECT id FROM products WHERE is_active = 1')
        .all() as Array<{ id: number }>;
      for (const row of allActiveIds) {
        const vCount = (
          db.prepare('SELECT COUNT(*) as c FROM product_variants WHERE product_id = ? AND is_active = 1').get(row.id) as {
            c: number;
          }
        ).c;
        if (vCount > 0) {
          syncParentFromVariants(row.id);
        } else {
          db.prepare('UPDATE products SET stock_quantity = 50, updated_at = ? WHERE id = ?').run(ts, row.id);
        }
      }

      db.prepare(
        'INSERT INTO store_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
      ).run(
        'catalog_expand_v3_done',
        JSON.stringify({
          completed_at: ts,
          dairy_removed: dairyRemoved,
          dairy_archived: dairyArchived,
          added_parents: addedParents,
          added_variants: addedVariants,
          duplicates_prevented: duplicatesPrevented,
          stock_set_to: 50,
        }),
        ts
      );
    });
    expandTx();
  }
}

export function syncParentFromVariants(productId: number): void {
  const variants = db
    .prepare('SELECT * FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC')
    .all(productId) as any[];
  if (variants.length === 0) return;

  const def = variants[0];
  const totalStock = variants.reduce((sum, v) => sum + Number(v.stock_quantity || 0), 0);
  const priced = variants.filter((v) => v.selling_price !== null && v.selling_price !== undefined && Number(v.selling_price) > 0);
  const pricePending = priced.length === 0 ? 1 : 0;
  const sell = def.selling_price !== null && def.selling_price !== undefined ? Number(def.selling_price) : 0;
  const mrp = def.mrp !== null && def.mrp !== undefined ? Number(def.mrp) : null;
  const buy = def.purchase_price !== null && def.purchase_price !== undefined ? Number(def.purchase_price) : 0;
  const wholesale =
    def.wholesale_price !== null && def.wholesale_price !== undefined
      ? Number(def.wholesale_price)
      : sell;

  // Keep products.barcode null if another product already owns it
  let barcodeVal: string | null = def.barcode ? String(def.barcode).trim() : null;
  if (barcodeVal) {
    const clash = db
      .prepare('SELECT id FROM products WHERE barcode = ? AND id != ? LIMIT 1')
      .get(barcodeVal, productId) as { id: number } | undefined;
    if (clash) barcodeVal = null;
  }

  db.prepare(
    `UPDATE products
     SET buying_price = ?, original_price = ?, selling_price = ?, wholesale_price = ?,
         stock_quantity = ?, product_size = ?, barcode = ?, barcode_format = ?,
         price_pending = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    buy,
    mrp,
    sell,
    wholesale,
    Math.round(totalStock * 100) / 100,
    def.label || '',
    barcodeVal,
    def.barcode_format || 'CODE128',
    pricePending,
    new Date().toISOString(),
    productId
  );
}

function mergeSettings(base: StoreSettings, partial: Partial<StoreSettings>): StoreSettings {
  const mergedPrintPricing = {
    ...base.print_pricing,
    ...(partial.print_pricing || {}),
    paper_sizes: Array.isArray(partial.print_pricing?.paper_sizes)
      ? partial.print_pricing!.paper_sizes
      : base.print_pricing.paper_sizes,
    custom_services: Array.isArray(partial.print_pricing?.custom_services)
      ? partial.print_pricing!.custom_services
      : base.print_pricing.custom_services,
  };

  // Sync flat print_rate_* fields with detailed print_pricing so all readers remain consistent
  const printRateBw =
    partial.print_pricing?.bw_single_side !== undefined
      ? Number(partial.print_pricing.bw_single_side)
      : partial.print_rate_bw !== undefined
      ? Number(partial.print_rate_bw)
      : base.print_rate_bw;
  const printRateColor =
    partial.print_pricing?.color_normal !== undefined
      ? Number(partial.print_pricing.color_normal)
      : partial.print_rate_color !== undefined
      ? Number(partial.print_rate_color)
      : base.print_rate_color;
  const printRateXerox =
    partial.print_pricing?.xerox_single_side !== undefined
      ? Number(partial.print_pricing.xerox_single_side)
      : partial.print_rate_xerox !== undefined
      ? Number(partial.print_rate_xerox)
      : base.print_rate_xerox;
  const printRateScan =
    partial.print_pricing?.scan_per_page !== undefined
      ? Number(partial.print_pricing.scan_per_page)
      : partial.print_rate_scan !== undefined
      ? Number(partial.print_rate_scan)
      : base.print_rate_scan;

  mergedPrintPricing.bw_single_side = printRateBw;
  mergedPrintPricing.color_normal = printRateColor;
  mergedPrintPricing.xerox_single_side = printRateXerox;
  mergedPrintPricing.scan_per_page = printRateScan;

  return {
    ...base,
    ...partial,
    print_rate_bw: printRateBw,
    print_rate_color: printRateColor,
    print_rate_xerox: printRateXerox,
    print_rate_scan: printRateScan,
    print_pricing: mergedPrintPricing,
    whatsapp_templates: {
      ...base.whatsapp_templates,
      ...(partial.whatsapp_templates || {}),
    },
    utility_pricing: {
      ...base.utility_pricing,
      ...(partial.utility_pricing || {}),
    },
    discounts: {
      ...base.discounts,
      ...(partial.discounts || {}),
      category_discounts: {
        ...base.discounts.category_discounts,
        ...(partial.discounts?.category_discounts || {}),
      },
    },
    notification_prefs: {
      ...base.notification_prefs,
      ...(partial.notification_prefs || {}),
    },
    appearance: {
      ...base.appearance,
      ...(partial.appearance || {}),
    },
    printer_config: {
      ...base.printer_config,
      ...(partial.printer_config || {}),
      barcode_label: {
        ...base.printer_config.barcode_label,
        ...(partial.printer_config?.barcode_label || {}),
      },
    },
    area_delivery_charges: Array.isArray(partial.area_delivery_charges)
      ? partial.area_delivery_charges
      : base.area_delivery_charges,
    categories:
      Array.isArray(partial.categories) && partial.categories.length > 0
        ? partial.categories
        : base.categories,
    product_units:
      Array.isArray(partial.product_units) && partial.product_units.length > 0
        ? partial.product_units
        : base.product_units,
    delivery_time_slots: Array.isArray(partial.delivery_time_slots)
      ? partial.delivery_time_slots
      : base.delivery_time_slots,
    paytm_upi_id:
      partial.paytm_upi_id !== undefined
        ? partial.paytm_upi_id
        : base.paytm_upi_id || process.env.PAYTM_UPI_ID || 'paytm.s38mno4@pty',
    paytm_qr_image_url:
      partial.paytm_qr_image_url !== undefined
        ? partial.paytm_qr_image_url
        : base.paytm_qr_image_url || '/assets/aistudio/WhatsApp_Image_2026-12-07_at_7.36.31_AM_d1699e72.jpeg',
  };
}

export function getStoreSettings(): StoreSettings {
  const row = db.prepare('SELECT value_json FROM store_settings WHERE key = ?').get('main') as
    | { value_json: string }
    | undefined;
  if (!row) return mergeSettings(DEFAULT_STORE_SETTINGS, {});
  try {
    const parsed = JSON.parse(row.value_json);
    return mergeSettings(DEFAULT_STORE_SETTINGS, parsed);
  } catch {
    return mergeSettings(DEFAULT_STORE_SETTINGS, {});
  }
}

export function saveStoreSettings(next: Partial<StoreSettings>, updatedBy = 'Store Admin'): StoreSettings {
  const current = getStoreSettings();
  const merged = mergeSettings(current, next);

  // Strict guard: never allow disabling ALL customer payment methods
  if (!merged.payment_cash_enabled && !merged.payment_paytm_enabled && !merged.payment_razorpay_enabled) {
    throw new Error('At least one payment method (Cash, Paytm/UPI, or Razorpay) must remain enabled.');
  }

  const ts = nowIso();
  merged.settings_updated_at = ts;
  merged.settings_updated_by = updatedBy;

  db.prepare(
    'INSERT INTO store_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
  ).run('main', JSON.stringify(merged), ts);
  return merged;
}

export function resetStoreSettings(updatedBy = 'Store Admin'): StoreSettings {
  const ts = nowIso();
  const fresh: StoreSettings = {
    ...mergeSettings(DEFAULT_STORE_SETTINGS, {}),
    settings_updated_at: ts,
    settings_updated_by: updatedBy,
  };
  db.prepare(
    'INSERT INTO store_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
  ).run('main', JSON.stringify(fresh), ts);
  return fresh;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function istDateString(date: Date = new Date()): string {
  // Format YYYY-MM-DD in Asia/Kolkata timezone
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function getNextDailySequence(dateKey: string): number {
  const prefix = `DHN-${dateKey}-`;
  const oRow = db
    .prepare('SELECT invoice_number FROM orders WHERE invoice_number LIKE ? ORDER BY invoice_number DESC LIMIT 1')
    .get(`${prefix}%`) as { invoice_number: string } | undefined;
  let maxSeq = 0;
  if (oRow) {
    const tail = oRow.invoice_number.split('-').pop();
    const n = Number.parseInt(tail || '0', 10);
    if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
  }
  const rRow = db
    .prepare('SELECT MAX(seq) as maxSeq FROM pos_bill_reservations WHERE date_key = ?')
    .get(dateKey) as { maxSeq: number | null } | undefined;
  if (rRow?.maxSeq && Number.isFinite(rRow.maxSeq) && rRow.maxSeq > maxSeq) {
    maxSeq = rRow.maxSeq;
  }
  return maxSeq + 1;
}

export function generateInvoiceNumber(): string {
  const dateKey = istDateString().replace(/-/g, '');
  const seq = getNextDailySequence(dateKey);
  return `DHN-${dateKey}-${String(seq).padStart(4, '0')}`;
}

export function reserveNextBillNumber(
  cashierUserId?: number | null,
  cashierName = ''
): { bill_number: string; reserved_at: string } {
  const dateKey = istDateString().replace(/-/g, '');
  const ts = nowIso();
  const tx = db.transaction(() => {
    const seq = getNextDailySequence(dateKey);
    const billNumber = `DHN-${dateKey}-${String(seq).padStart(4, '0')}`;
    db.prepare(
      `INSERT INTO pos_bill_reservations (bill_number, date_key, seq, cashier_user_id, cashier_name, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run(billNumber, dateKey, seq, cashierUserId ?? null, cashierName, ts, ts);
    return { bill_number: billNumber, reserved_at: ts };
  });
  return tx();
}

export function generateProductCode(): string {
  const row = db.prepare('SELECT MAX(id) as maxId FROM products').get() as { maxId: number | null };
  const next = (row?.maxId ?? 0) + 1;
  return `DHN-P${String(next).padStart(4, '0')}`;
}

export function generatePrintCode(): string {
  const today = istDateString().replace(/-/g, '');
  const row = db.prepare('SELECT MAX(id) as maxId FROM print_requests').get() as {
    maxId: number | null;
  };
  const next = (row?.maxId ?? 0) + 1;
  return `PRT-${today}-${String(next).padStart(3, '0')}`;
}

export function generatePrintJobCode(): string {
  const today = istDateString().replace(/-/g, '');
  const row = db.prepare('SELECT MAX(id) as maxId FROM print_jobs').get() as {
    maxId: number | null;
  };
  const next = (row?.maxId ?? 0) + 1;
  return `JOB-${today}-${String(next).padStart(4, '0')}`;
}

export function createNotification(input: {
  event_type: string;
  title: string;
  message: string;
  voice_text?: string;
  target_role?: string;
  target_user_id?: number | null;
  reference_id?: string;
}): void {
  const settings = getStoreSettings();
  const prefs = settings.notification_prefs;
  if (!prefs.master_enabled) return;
  if (input.event_type === 'new_order' && !prefs.new_order) return;
  if ((input.event_type === 'payment_received' || input.event_type === 'payment_verification') && !prefs.payment) return;
  if (input.event_type === 'low_stock' && !prefs.low_stock) return;
  if ((input.event_type === 'delivery_completed' || input.event_type === 'delivery_assigned') && !prefs.delivery) return;
  if (input.event_type === 'print_request' && !prefs.print_request) return;

  db.prepare(
    `INSERT INTO notifications (event_type, title, message, voice_text, target_role, target_user_id, reference_id, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    input.event_type,
    input.title,
    input.message,
    input.voice_text || input.title,
    input.target_role || 'admin',
    input.target_user_id ?? null,
    input.reference_id || '',
    nowIso()
  );
}
