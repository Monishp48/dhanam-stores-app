import crypto from 'crypto';
import dns from 'dns/promises';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type { Express, Response } from 'express';
import type multer from 'multer';
import { GoogleGenAI, Type } from '@google/genai';
import {
  db,
  UPLOADS_DIR,
  generateProductCode,
  getStoreSettings,
  nowIso,
} from '../db.ts';
import {
  logAudit,
  requireAuth,
  requireStaffPermission,
  type AuthenticatedRequest,
} from '../auth.ts';
import { round2 } from '../helpers.ts';
import type { BulkPhotoMatch, BulkValidationRow, ExcelTemplateType } from '../../src/types.ts';

const VALID_TEMPLATE_TYPES = new Set<ExcelTemplateType>([
  'complete_import',
  'barcode_import',
  'price_update',
  'stock_update',
  'image_mapping',
]);

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(value: unknown): string[] {
  return normalizeText(value)
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function computeEan13CheckDigit(twelveDigits: string): string {
  const clean = twelveDigits.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(clean[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return code[12] === computeEan13CheckDigit(code.slice(0, 12));
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
    if (lower.startsWith('::ffff:')) {
      return isPrivateOrBlockedIp(lower.replace('::ffff:', ''));
    }
    return false;
  }
  return true;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are permitted.');
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('Private or local network hostnames are blocked.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) throw new Error('Private IP addresses are blocked.');
    return parsed;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Hostname could not be resolved.');
  }
  for (const r of records) {
    if (isPrivateOrBlockedIp(r.address)) {
      throw new Error('Resolved target IP belongs to a private or restricted network.');
    }
  }
  return parsed;
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseField(row: Record<string, any>, aliases: string[]): string {
  for (const key of aliases) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
      return String(row[key]).trim();
    }
  }
  // Case-insensitive & normalized header fallback
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = alias.toLowerCase().replace(/[^a-z0-9]/g, '');
    const hit = entries.find(([k]) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === target);
    if (hit && hit[1] !== undefined && hit[1] !== null && String(hit[1]).trim() !== '') {
      return String(hit[1]).trim();
    }
  }
  return '';
}

function parseOptionalNumber(raw: string): { valid: boolean; value: number | null } {
  if (!raw) return { valid: true, value: null };
  const cleaned = raw.replace(/[₹,\s]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return { valid: false, value: null };
  return { valid: true, value: round2(n) };
}

function resolveUploadedImagePath(rawUrlOrFilename: string): string | null {
  const val = rawUrlOrFilename.trim();
  if (!val) return null;
  if (val.startsWith('/api/uploads/images/')) {
    const base = path.basename(val);
    const full = path.resolve(UPLOADS_DIR, base);
    if (full.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(full)) {
      return val;
    }
    return null;
  }
  if (/^https?:\/\//i.test(val)) return val;
  return null;
}

function evaluateBulkRows(templateType: ExcelTemplateType, rawRows: any[]): BulkValidationRow[] {
  const settings = getStoreSettings();
  const activeProducts = db
    .prepare('SELECT * FROM products WHERE is_active = 1')
    .all() as any[];

  const byCode = new Map<string, any>();
  const byBarcode = new Map<string, any>();
  const byName = new Map<string, any>();
  for (const p of activeProducts) {
    byCode.set(String(p.product_code || '').trim().toLowerCase(), p);
    if (p.barcode) byBarcode.set(String(p.barcode).trim().toLowerCase(), p);
    byName.set(String(p.english_name || '').trim().toLowerCase(), p);
  }

  const sheetBarcodeSeen = new Map<string, number>();
  const results: BulkValidationRow[] = [];

  rawRows.forEach((rawRow, idx) => {
    const r = (rawRow && typeof rawRow === 'object' ? rawRow : {}) as Record<string, any>;
    const rowNum = Number(r.__rowNum || idx + 2);
    const errors: string[] = [];

    const productCode = parseField(r, ['Product ID', 'product_code', 'Product Code', 'SKU']);
    const englishName = parseField(r, ['Product Name English', 'Product Name', 'english_name', 'English Name']);
    const tamilName = parseField(r, ['Product Name Tamil', 'Tamil Name', 'tamil_name']);
    const barcode = parseField(r, ['Barcode', 'Existing Barcode', 'barcode']);
    const barcodeFormatRaw = parseField(r, ['Barcode Format', 'barcode_format']).toUpperCase();
    const barcodeFormat =
      barcodeFormatRaw === 'EAN13' || barcodeFormatRaw === 'EAN-13'
        ? 'EAN13'
        : barcodeFormatRaw === 'CODE128'
        ? 'CODE128'
        : barcode && /^\d{13}$/.test(barcode)
        ? 'EAN13'
        : settings.barcode_format || 'CODE128';
    const category = parseField(r, ['Category', 'category']) || 'Grocery';
    const brand = parseField(r, ['Brand', 'brand']);
    const productSize = parseField(r, ['Product Size', 'Size', 'product_size']);
    const unit = (parseField(r, ['Unit', 'unit']) || 'pcs').toLowerCase();
    const buyingRaw = parseField(r, ['Buying Price', 'buying_price']);
    const sellingRaw = parseField(r, [
      'Retail Selling Price',
      'New Selling Price',
      'Selling Price',
      'selling_price',
    ]);
    const currentSellingRaw = parseField(r, ['Current Selling Price', 'current_selling_price']);
    const wholesaleRaw = parseField(r, ['New Wholesale Price', 'Wholesale Price', 'wholesale_price']);
    const stockRaw = parseField(r, ['Opening Stock', 'New Stock', 'Stock Quantity', 'Quantity', 'stock_quantity']);
    const currentStockRaw = parseField(r, ['Current Stock', 'current_stock']);
    const minStockRaw = parseField(r, ['Minimum Stock', 'Min Stock', 'low_stock_threshold']);
    const rackNumber = parseField(r, ['Rack Number', 'rack_number']);
    const supplierName = parseField(r, ['Supplier Name', 'Supplier', 'supplier_name']);
    const expiryDate = parseField(r, ['Expiry Date', 'expiry_date']);
    const imageFilename = parseField(r, ['Image Filename', 'image_filename']);
    const imageUrlRaw = parseField(r, ['Image URL', 'image_url']);

    // Resolve matched existing product
    let matched: any = null;
    if (productCode) matched = byCode.get(productCode.toLowerCase()) || null;
    if (!matched && barcode && templateType !== 'barcode_import') {
      matched = byBarcode.get(barcode.toLowerCase()) || null;
    }
    if (!matched && englishName) {
      matched = byName.get(englishName.toLowerCase()) || null;
    }

    // Duplicate barcode checks inside sheet and against DB
    if (barcode) {
      const bKey = barcode.toLowerCase();
      const firstRow = sheetBarcodeSeen.get(bKey);
      if (firstRow !== undefined) {
        errors.push(`Duplicate barcode "${barcode}" also appears on row ${firstRow}.`);
      } else {
        sheetBarcodeSeen.set(bKey, rowNum);
      }

      if (templateType === 'complete_import' || templateType === 'barcode_import') {
        const dbOwner = byBarcode.get(bKey);
        if (dbOwner && (!matched || dbOwner.id !== matched.id)) {
          errors.push(`Barcode "${barcode}" is already assigned to "${dbOwner.english_name}" (${dbOwner.product_code}).`);
        }
      }

      if (barcodeFormat === 'EAN13' && (!/^\d{13}$/.test(barcode) || !isValidEan13(barcode))) {
        errors.push('EAN-13 barcode must be 13 digits with a valid check digit.');
      }
    }

    let overwriteNote = '';
    let normalizedData: Record<string, any> = {};

    if (templateType === 'complete_import') {
      if (!englishName) errors.push('Missing Product Name English.');
      const buyP = parseOptionalNumber(buyingRaw);
      const sellP = parseOptionalNumber(sellingRaw);
      const wholeP = parseOptionalNumber(wholesaleRaw);
      const openS = parseOptionalNumber(stockRaw);
      const minS = parseOptionalNumber(minStockRaw);

      if (!sellP.valid || sellP.value === null || sellP.value < 0) errors.push('Retail Selling Price must be a valid non-negative number.');
      if (!buyP.valid || (buyP.value !== null && buyP.value < 0)) errors.push('Buying Price must be a valid non-negative number.');
      if (!wholeP.valid || (wholeP.value !== null && wholeP.value < 0)) errors.push('Wholesale Price must be a valid non-negative number.');
      if (!openS.valid || (openS.value !== null && openS.value < 0)) errors.push('Opening Stock must be a valid non-negative number.');
      if (!minS.valid || (minS.value !== null && minS.value < 0)) errors.push('Minimum Stock must be a valid non-negative number.');
      if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
        errors.push('Expiry Date must follow YYYY-MM-DD format.');
      }

      if (matched) {
        overwriteNote = `Matches existing product ${matched.product_code} (${matched.english_name}); confirming will update its price, stock, and details.`;
      }

      normalizedData = {
        product_code: productCode || matched?.product_code || '',
        english_name: englishName,
        tamil_name: tamilName,
        barcode: barcode || null,
        barcode_format: barcodeFormat,
        category,
        brand,
        product_size: productSize,
        unit,
        buying_price: buyP.value ?? 0,
        selling_price: sellP.value ?? 0,
        wholesale_price: wholeP.value ?? sellP.value ?? 0,
        stock_quantity: openS.value ?? 0,
        low_stock_threshold: minS.value ?? settings.default_min_stock ?? 5,
        rack_number: rackNumber,
        supplier_name: supplierName,
        expiry_date: expiryDate || null,
        image_filename: imageFilename,
        image_url: resolveUploadedImagePath(imageUrlRaw || imageFilename) || '',
      };
    } else if (templateType === 'barcode_import') {
      if (!matched) errors.push('Target product not found by Product ID or Product Name.');
      if (!barcode) errors.push('Existing Barcode is required.');
      if (matched && matched.barcode && matched.barcode !== barcode) {
        overwriteNote = `Replaces existing barcode ${matched.barcode} on ${matched.english_name} with ${barcode}.`;
      } else if (matched) {
        overwriteNote = `Assigns barcode ${barcode} to existing product ${matched.english_name}.`;
      }
      normalizedData = {
        product_code: productCode || matched?.product_code || '',
        english_name: englishName || matched?.english_name || '',
        barcode,
        barcode_format: barcodeFormat,
      };
    } else if (templateType === 'price_update') {
      if (!matched) errors.push('Target product not found by Product ID or Product Name.');
      const sellP = parseOptionalNumber(sellingRaw);
      const wholeP = parseOptionalNumber(wholesaleRaw);
      if (!sellP.valid || sellP.value === null || sellP.value < 0) {
        errors.push('New Selling Price must be a valid non-negative number.');
      }
      if (!wholeP.valid || (wholeP.value !== null && wholeP.value < 0)) {
        errors.push('New Wholesale Price must be a valid non-negative number.');
      }
      if (matched) {
        const nextWholesale = wholeP.value ?? matched.wholesale_price;
        overwriteNote = `Updates ${matched.english_name} (${matched.product_code}) selling ₹${matched.selling_price} → ₹${sellP.value ?? matched.selling_price}, wholesale ₹${matched.wholesale_price} → ₹${nextWholesale}.`;
      }
      normalizedData = {
        product_code: productCode || matched?.product_code || '',
        english_name: englishName || matched?.english_name || '',
        current_selling_price: matched?.selling_price ?? Number(currentSellingRaw || 0),
        selling_price: sellP.value ?? 0,
        wholesale_price: wholeP.value ?? matched?.wholesale_price ?? sellP.value ?? 0,
      };
    } else if (templateType === 'stock_update') {
      if (!matched) errors.push('Target product not found by Product ID or Product Name.');
      const stockVal = parseOptionalNumber(stockRaw);
      if (!stockVal.valid || stockVal.value === null || stockVal.value < 0) {
        errors.push('New Stock must be a valid non-negative number.');
      }
      if (matched) {
        overwriteNote = `Sets stock for ${matched.english_name} (${matched.product_code}) from ${matched.stock_quantity} → ${stockVal.value ?? matched.stock_quantity} ${unit || matched.unit}.`;
      }
      normalizedData = {
        product_code: productCode || matched?.product_code || '',
        english_name: englishName || matched?.english_name || '',
        current_stock: matched?.stock_quantity ?? Number(currentStockRaw || 0),
        stock_quantity: stockVal.value ?? 0,
        unit: unit || matched?.unit || 'pcs',
        rack_number: rackNumber || matched?.rack_number || '',
      };
    } else if (templateType === 'image_mapping') {
      if (!matched) errors.push('Target product not found by Product ID, Barcode, or Product Name.');
      const resolvedUrl = resolveUploadedImagePath(imageUrlRaw || imageFilename);
      if (!imageUrlRaw && !imageFilename) {
        errors.push('Either Image URL or Image Filename is required.');
      } else if (imageUrlRaw && !/^https?:\/\//i.test(imageUrlRaw) && !imageUrlRaw.startsWith('/api/uploads/images/')) {
        errors.push('Image URL must be http(s):// or a valid uploaded /api/uploads/images/ path.');
      }
      if (matched) {
        overwriteNote = matched.image_url
          ? `Replaces existing image on ${matched.english_name}.`
          : `Attaches product photo to ${matched.english_name}.`;
      }
      normalizedData = {
        product_code: productCode || matched?.product_code || '',
        english_name: englishName || matched?.english_name || '',
        barcode: barcode || matched?.barcode || '',
        image_filename: imageFilename,
        image_url: resolvedUrl || imageUrlRaw || imageFilename,
      };
    }

    const status: BulkValidationRow['status'] =
      errors.length > 0 ? 'error' : overwriteNote ? 'overwrite_warning' : 'valid';

    results.push({
      row_num: rowNum,
      status,
      errors,
      overwrite_note: overwriteNote || undefined,
      existing_product_id: matched?.id ?? null,
      data: normalizedData,
    });
  });

  return results;
}

export function registerBulkAndAiRoutes(app: Express, imageUpload: multer.Multer): void {
  // =========================================================================
  // 1. EXCEL BULK VALIDATION & COMMIT
  // =========================================================================
  app.post(
    '/api/bulk/validate',
    requireAuth,
    requireStaffPermission('manageProducts'),
    (req: AuthenticatedRequest, res: Response) => {
      const templateType = String(req.body?.template_type || '') as ExcelTemplateType;
      const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
      if (!VALID_TEMPLATE_TYPES.has(templateType)) {
        res.status(400).json({ error: 'Invalid Excel template type.' });
        return;
      }
      if (rows.length === 0) {
        res.status(400).json({ error: 'Uploaded sheet contains no data rows.' });
        return;
      }
      if (rows.length > 5000) {
        res.status(400).json({ error: 'Maximum 5,000 rows per import batch.' });
        return;
      }

      const evaluated = evaluateBulkRows(templateType, rows);
      const validCount = evaluated.filter((r) => r.status === 'valid').length;
      const overwriteCount = evaluated.filter((r) => r.status === 'overwrite_warning').length;
      const errorCount = evaluated.filter((r) => r.status === 'error').length;

      res.json({
        template_type: templateType,
        summary: {
          total: evaluated.length,
          valid: validCount,
          overwrite_warnings: overwriteCount,
          errors: errorCount,
        },
        rows: evaluated,
      });
    }
  );

  app.post(
    '/api/bulk/commit',
    requireAuth,
    requireStaffPermission('manageProducts'),
    (req: AuthenticatedRequest, res: Response) => {
      const templateType = String(req.body?.template_type || '') as ExcelTemplateType;
      const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
      const confirmOverwrite = req.body?.confirm_overwrite === true;

      if (!VALID_TEMPLATE_TYPES.has(templateType)) {
        res.status(400).json({ error: 'Invalid Excel template type.' });
        return;
      }
      if (rows.length === 0) {
        res.status(400).json({ error: 'No rows submitted to commit.' });
        return;
      }

      const evaluated = evaluateBulkRows(templateType, rows);
      const overwriteRows = evaluated.filter((r) => r.status === 'overwrite_warning');
      if (overwriteRows.length > 0 && !confirmOverwrite) {
        res.status(409).json({
          error: `Explicit confirmation is required before overwriting ${overwriteRows.length} existing product record(s).`,
          overwrite_count: overwriteRows.length,
        });
        return;
      }

      const settings = getStoreSettings();
      const ts = nowIso();
      let createdCount = 0;
      let updatedCount = 0;
      const rejectedRows: Array<{ row_num: number; reason: string; data: Record<string, any> }> = [];

      db.transaction(() => {
        let maxId = ((db.prepare('SELECT MAX(id) as m FROM products').get() as any)?.m ?? 0) as number;

        for (const item of evaluated) {
          if (item.status === 'error') {
            rejectedRows.push({
              row_num: item.row_num,
              reason: item.errors.join(' | '),
              data: item.data,
            });
            continue;
          }

          const d = item.data;
          try {
            if (templateType === 'complete_import') {
              if (item.existing_product_id) {
                const prev = db.prepare('SELECT * FROM products WHERE id = ?').get(item.existing_product_id) as any;
                const nextQty = round2(Number(d.stock_quantity ?? prev.stock_quantity));
                db.prepare(
                  `UPDATE products SET
                    english_name = ?, tamil_name = ?, barcode = ?, barcode_format = ?, category = ?,
                    brand = ?, product_size = ?, unit = ?, buying_price = ?, selling_price = ?, wholesale_price = ?,
                    stock_quantity = ?, low_stock_threshold = ?, rack_number = ?, supplier_name = ?,
                    expiry_date = ?, image_url = COALESCE(NULLIF(?, ''), image_url), updated_at = ?
                   WHERE id = ?`
                ).run(
                  d.english_name,
                  d.tamil_name || '',
                  d.barcode || prev.barcode,
                  d.barcode_format || prev.barcode_format || 'CODE128',
                  d.category || prev.category,
                  d.brand || '',
                  d.product_size || '',
                  d.unit || prev.unit,
                  round2(d.buying_price ?? prev.buying_price),
                  round2(d.selling_price ?? prev.selling_price),
                  round2(d.wholesale_price ?? prev.wholesale_price),
                  nextQty,
                  round2(d.low_stock_threshold ?? prev.low_stock_threshold),
                  d.rack_number || '',
                  d.supplier_name || '',
                  d.expiry_date || null,
                  d.image_url || '',
                  ts,
                  prev.id
                );
                if (nextQty !== Number(prev.stock_quantity)) {
                  db.prepare(
                    `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
                     VALUES (?, ?, ?, ?, ?, 'Excel bulk update', 'excel_import', ?, ?, ?)`
                  ).run(prev.id, d.english_name, round2(nextQty - prev.stock_quantity), prev.stock_quantity, nextQty, prev.product_code, req.user!.full_name, ts);
                }
                updatedCount += 1;
              } else {
                maxId += 1;
                const code = d.product_code || `DHN-P${String(maxId).padStart(4, '0')}`;
                const initStock = round2(Number(d.stock_quantity || 0));
                const ins = db
                  .prepare(
                    `INSERT INTO products (
                      product_code, english_name, tamil_name, barcode, barcode_format, image_url, category, subcategory,
                      brand, product_size, buying_price, selling_price, wholesale_price, wholesale_min_qty,
                      stock_quantity, low_stock_threshold, max_stock, unit, is_weight_based, rack_number,
                      supplier_name, expiry_date, is_visible, is_available, is_active, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
                  )
                  .run(
                    code,
                    d.english_name,
                    d.tamil_name || '',
                    d.barcode || null,
                    d.barcode_format || settings.barcode_format || 'CODE128',
                    d.image_url || '',
                    d.category || 'Grocery',
                    d.brand || '',
                    d.product_size || '',
                    round2(d.buying_price || 0),
                    round2(d.selling_price || 0),
                    round2(d.wholesale_price || d.selling_price || 0),
                    settings.default_wholesale_min_qty || 10,
                    initStock,
                    round2(d.low_stock_threshold ?? settings.default_min_stock ?? 5),
                    settings.default_max_stock || 200,
                    d.unit || 'pcs',
                    d.unit === 'kg' || d.unit === 'g' ? 1 : 0,
                    d.rack_number || settings.default_rack || '',
                    d.supplier_name || '',
                    d.expiry_date || null,
                    settings.default_product_visible ? 1 : 0,
                    settings.default_product_available ? 1 : 0,
                    ts,
                    ts
                  );
                const newId = Number(ins.lastInsertRowid);
                if (initStock > 0) {
                  db.prepare(
                    `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
                     VALUES (?, ?, ?, 0, ?, 'Excel opening stock', 'excel_import', ?, ?, ?)`
                  ).run(newId, d.english_name, initStock, initStock, code, req.user!.full_name, ts);
                }
                createdCount += 1;
              }
            } else if (templateType === 'barcode_import' && item.existing_product_id) {
              db.prepare(
                'UPDATE products SET barcode = ?, barcode_format = ?, updated_at = ? WHERE id = ?'
              ).run(d.barcode, d.barcode_format || 'CODE128', ts, item.existing_product_id);
              updatedCount += 1;
            } else if (templateType === 'price_update' && item.existing_product_id) {
              db.prepare(
                'UPDATE products SET selling_price = ?, wholesale_price = ?, updated_at = ? WHERE id = ?'
              ).run(round2(d.selling_price), round2(d.wholesale_price), ts, item.existing_product_id);
              updatedCount += 1;
            } else if (templateType === 'stock_update' && item.existing_product_id) {
              const prev = db.prepare('SELECT * FROM products WHERE id = ?').get(item.existing_product_id) as any;
              const nextQty = round2(Number(d.stock_quantity));
              db.prepare(
                'UPDATE products SET stock_quantity = ?, unit = ?, rack_number = ?, updated_at = ? WHERE id = ?'
              ).run(nextQty, d.unit || prev.unit, d.rack_number || prev.rack_number, ts, prev.id);
              if (nextQty !== Number(prev.stock_quantity)) {
                db.prepare(
                  `INSERT INTO stock_adjustments (product_id, product_name, delta, previous_qty, new_qty, reason, reference_type, reference_id, performed_by, created_at)
                   VALUES (?, ?, ?, ?, ?, 'Bulk Stock Update Excel', 'excel_stock', ?, ?, ?)`
                ).run(prev.id, prev.english_name, round2(nextQty - prev.stock_quantity), prev.stock_quantity, nextQty, prev.product_code, req.user!.full_name, ts);
              }
              updatedCount += 1;
            } else if (templateType === 'image_mapping' && item.existing_product_id) {
              db.prepare('UPDATE products SET image_url = ?, updated_at = ? WHERE id = ?').run(
                String(d.image_url || '').slice(0, 400),
                ts,
                item.existing_product_id
              );
              updatedCount += 1;
            }
          } catch (err: any) {
            rejectedRows.push({
              row_num: item.row_num,
              reason: err?.message || 'Database constraint error.',
              data: d,
            });
          }
        }
      })();

      logAudit(req, 'bulk_excel_commit', 'product', templateType, {
        created: createdCount,
        updated: updatedCount,
        rejected: rejectedRows.length,
      });

      res.json({
        template_type: templateType,
        committed_count: createdCount + updatedCount,
        created_count: createdCount,
        updated_count: updatedCount,
        rejected_count: rejectedRows.length,
        rejected_rows: rejectedRows,
      });
    }
  );

  // =========================================================================
  // 2. BULK LOCAL PHOTO UPLOAD + DETERMINISTIC & GEMINI AI MATCHING
  // =========================================================================
  app.post(
    '/api/products/bulk-photos',
    requireAuth,
    requireStaffPermission('manageProducts'),
    imageUpload.array('images', 35),
    async (req: AuthenticatedRequest, res: Response) => {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Please select at least one product image file to upload.' });
        return;
      }

      const products = db
        .prepare(
          'SELECT id, product_code, english_name, brand, product_size, barcode, category FROM products WHERE is_active = 1 ORDER BY english_name ASC'
        )
        .all() as Array<{
          id: number;
          product_code: string;
          english_name: string;
          brand: string;
          product_size: string;
          barcode: string | null;
          category: string;
        }>;

      const results: BulkPhotoMatch[] = [];
      const uncertainIndices: number[] = [];

      for (const file of files) {
        const imageUrl = `/api/uploads/images/${file.filename}`;
        const rawName = file.originalname;
        const normFile = normalizeText(rawName);
        const fileCompact = normFile.replace(/\s+/g, '');

        // 1) Barcode match inside filename
        const barcodeHit = products.find(
          (p) => p.barcode && p.barcode.trim().length >= 4 && rawName.toLowerCase().includes(p.barcode.trim().toLowerCase())
        );
        if (barcodeHit) {
          results.push({
            filename: rawName,
            image_url: imageUrl,
            matched_product_id: barcodeHit.id,
            matched_product_name: barcodeHit.english_name,
            matched_product_code: barcodeHit.product_code,
            match_type: 'barcode',
            confidence: 'exact',
            requires_approval: false,
            reason: `Matched barcode ${barcodeHit.barcode} in filename.`,
            approved: true,
          });
          continue;
        }

        // 2) Product ID match inside filename (e.g. DHN-P0004)
        const idHit = products.find(
          (p) =>
            p.product_code &&
            (rawName.toLowerCase().includes(p.product_code.toLowerCase()) ||
              fileCompact.includes(p.product_code.toLowerCase().replace(/[^a-z0-9]/g, '')))
        );
        if (idHit) {
          results.push({
            filename: rawName,
            image_url: imageUrl,
            matched_product_id: idHit.id,
            matched_product_name: idHit.english_name,
            matched_product_code: idHit.product_code,
            match_type: 'product_id',
            confidence: 'exact',
            requires_approval: false,
            reason: `Matched product ID ${idHit.product_code} in filename.`,
            approved: true,
          });
          continue;
        }

        // 3) Exact normalized product name match
        const exactNameHit = products.find((p) => normalizeText(p.english_name) === normFile && normFile.length > 0);
        if (exactNameHit) {
          results.push({
            filename: rawName,
            image_url: imageUrl,
            matched_product_id: exactNameHit.id,
            matched_product_name: exactNameHit.english_name,
            matched_product_code: exactNameHit.product_code,
            match_type: 'name',
            confidence: 'exact',
            requires_approval: false,
            reason: `Exact filename match with "${exactNameHit.english_name}".`,
            approved: true,
          });
          continue;
        }

        // 4) Candidate queue for Gemini AI / token scoring (must be reviewed by Admin)
        uncertainIndices.push(results.length);
        results.push({
          filename: rawName,
          image_url: imageUrl,
          matched_product_id: null,
          match_type: 'unmatched',
          confidence: 'none',
          requires_approval: true,
          reason: 'No exact barcode, product ID, or filename match.',
          approved: false,
        });
      }

      let aiUsed = false;
      if (uncertainIndices.length > 0 && products.length > 0) {
        const ai = createGeminiClient();
        const unmatchedFiles = uncertainIndices.map((idx) => ({
          idx,
          filename: results[idx].filename,
        }));

        if (ai) {
          try {
            const catalogSummary = products.slice(0, 400).map((p) => ({
              id: p.id,
              code: p.product_code,
              name: p.english_name,
              brand: p.brand,
              size: p.product_size,
              category: p.category,
            }));
            const response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Match each uploaded local image filename to the closest retail store product ID if a confident match exists, or null if unrelated.
Catalog:
${JSON.stringify(catalogSummary)}

Filenames to match:
${JSON.stringify(unmatchedFiles)}`,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    matches: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          idx: { type: Type.INTEGER },
                          product_id: { type: Type.INTEGER, nullable: true },
                          reason: { type: Type.STRING },
                        },
                        required: ['idx', 'reason'],
                      },
                    },
                  },
                  required: ['matches'],
                },
              },
            });
            const parsed = JSON.parse(response.text || '{}');
            const prodMap = new Map(products.map((p) => [p.id, p]));
            if (Array.isArray(parsed?.matches)) {
              aiUsed = true;
              for (const m of parsed.matches) {
                const target = results[Number(m.idx)];
                const prod = m.product_id ? prodMap.get(Number(m.product_id)) : undefined;
                if (target && prod) {
                  target.matched_product_id = prod.id;
                  target.matched_product_name = prod.english_name;
                  target.matched_product_code = prod.product_code;
                  target.match_type = 'ai_suggested';
                  target.confidence = 'suggested';
                  target.requires_approval = true;
                  target.approved = false;
                  target.reason = `AI suggestion: ${String(m.reason || 'Filename resembles product.')}`;
                }
              }
            }
          } catch {
            // Fall through to deterministic fuzzy matching if AI request fails
          }
        }

        // Deterministic fuzzy fallback for any still-unmatched items
        for (const idx of uncertainIndices) {
          const item = results[idx];
          if (item.matched_product_id) continue;
          const fileTokens = new Set(tokenize(item.filename));
          if (fileTokens.size === 0) continue;

          let bestScore = 0;
          let bestProd: (typeof products)[number] | null = null;
          for (const p of products) {
            const pTokens = tokenize(`${p.english_name} ${p.brand} ${p.product_size}`);
            if (pTokens.length === 0) continue;
            let overlap = 0;
            for (const tk of pTokens) {
              if (fileTokens.has(tk)) overlap += 1;
            }
            const score = overlap / Math.max(fileTokens.size, pTokens.length);
            if (score > bestScore) {
              bestScore = score;
              bestProd = p;
            }
          }
          if (bestProd && bestScore >= 0.34) {
            item.matched_product_id = bestProd.id;
            item.matched_product_name = bestProd.english_name;
            item.matched_product_code = bestProd.product_code;
            item.match_type = 'ai_suggested';
            item.confidence = 'suggested';
            item.requires_approval = true;
            item.approved = false;
            item.reason = `Suggested keyword match (${Math.round(bestScore * 100)}%) — please confirm.`;
          }
        }
      }

      res.status(201).json({
        uploaded_count: files.length,
        ai_matching_used: aiUsed,
        matches: results,
      });
    }
  );

  app.post(
    '/api/products/bulk-photos/approve',
    requireAuth,
    requireStaffPermission('manageProducts'),
    (req: AuthenticatedRequest, res: Response) => {
      const rawAssignments = Array.isArray(req.body?.assignments) ? req.body.assignments : [];
      if (rawAssignments.length === 0) {
        res.status(400).json({ error: 'No approved photo assignments provided.' });
        return;
      }

      let updatedCount = 0;
      const ts = nowIso();

      db.transaction(() => {
        const stmt = db.prepare('UPDATE products SET image_url = ?, updated_at = ? WHERE id = ? AND is_active = 1');
        for (const item of rawAssignments) {
          const pid = Number(item?.product_id);
          const url = resolveUploadedImagePath(String(item?.image_url || ''));
          if (!Number.isInteger(pid) || pid <= 0 || !url) continue;
          const info = stmt.run(url, ts, pid);
          if (info.changes > 0) updatedCount += 1;
        }
      })();

      logAudit(req, 'bulk_photos_approved', 'product', 'batch', { updated_count: updatedCount });
      res.json({ updated_count: updatedCount });
    }
  );

  // =========================================================================
  // 3. AI PRODUCT IMAGE FINDER (GEMINI GROUNDED SEARCH + SAFE DOWNLOAD)
  // =========================================================================
  app.post(
    '/api/products/ai-image-finder',
    requireAuth,
    requireStaffPermission('manageProducts'),
    async (req: AuthenticatedRequest, res: Response) => {
      const productName = String(req.body?.product_name || '').trim();
      const brand = String(req.body?.brand || '').trim();
      const productSize = String(req.body?.product_size || '').trim();
      const customQuery = String(req.body?.query || '').trim();
      const searchText = customQuery || [brand, productName, productSize].filter(Boolean).join(' ').trim();

      if (!searchText || searchText.length < 2) {
        res.status(400).json({ error: 'Provide a product name, brand, or search query.' });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          configured: false,
          error:
            'Product image search is currently unavailable on the server. Upload product images directly via Bulk Photo Manager.',
        });
        return;
      }

      try {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Find official Indian retail or brand product pages and direct packaging image URLs for this grocery/retail item: "${searchText}". Return direct product page links or image URLs found in Google Search results.`,
          config: {
            tools: [{ googleSearch: {} }],
          },
        });

        const chunks = (response.candidates?.[0]?.groundingMetadata?.groundingChunks || []) as Array<{
          web?: { uri?: string; title?: string };
        }>;

        const suggestions: Array<{
          id: string;
          image_url: string;
          title: string;
          source_url: string;
          source_domain: string;
          note: string;
        }> = [];
        const seenImages = new Set<string>();

        // 1) Inspect direct image URLs mentioned in grounded response text
        const textUrls = (response.text || '').match(/https?:\/\/[^\s"'<>)]+/g) || [];
        const directImageCandidates = textUrls.filter((u) => /\.(jpg|jpeg|png|webp)(\?|$)/i.test(u));
        for (const imgUrl of directImageCandidates.slice(0, 4)) {
          try {
            const parsed = await assertSafeExternalUrl(imgUrl);
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 3500);
            const head = await fetch(parsed.toString(), { method: 'GET', signal: ctrl.signal });
            clearTimeout(timer);
            const ct = (head.headers.get('content-type') || '').toLowerCase();
            if (head.ok && ct.startsWith('image/') && !seenImages.has(imgUrl)) {
              seenImages.add(imgUrl);
              suggestions.push({
                id: crypto.randomUUID(),
                image_url: imgUrl,
                title: searchText,
                source_url: imgUrl,
                source_domain: parsed.hostname,
                note: 'Verified direct image from Google Search results',
              });
            }
          } catch {
            // Skip unreachable or blocked URLs cleanly
          }
        }

        // 2) Inspect og:image / twitter:image from grounded web pages
        for (const chunk of chunks.slice(0, 6)) {
          if (suggestions.length >= 6) break;
          const pageUri = chunk.web?.uri;
          if (!pageUri) continue;
          try {
            const parsedPage = await assertSafeExternalUrl(pageUri);
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 4000);
            const pageRes = await fetch(parsedPage.toString(), {
              method: 'GET',
              signal: ctrl.signal,
              headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DhanamStoresCatalogBot/1.0)' },
            });
            clearTimeout(timer);
            if (!pageRes.ok) continue;

            const ct = (pageRes.headers.get('content-type') || '').toLowerCase();
            if (ct.startsWith('image/')) {
              const abs = parsedPage.toString();
              if (!seenImages.has(abs)) {
                seenImages.add(abs);
                suggestions.push({
                  id: crypto.randomUUID(),
                  image_url: abs,
                  title: chunk.web?.title || searchText,
                  source_url: abs,
                  source_domain: parsedPage.hostname,
                  note: 'Direct image result',
                });
              }
              continue;
            }

            if (!ct.includes('text/html')) continue;
            const html = (await pageRes.text()).slice(0, 180000);
            const metaMatches = [
              ...html.matchAll(/<meta[^>]+(?:property=["']og:image["']|name=["']twitter:image["'])[^>]+content=["']([^"']+)["']/gi),
              ...html.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property=["']og:image["']|name=["']twitter:image["'])/gi),
            ];
            for (const m of metaMatches) {
              const candidateRaw = m[1]?.trim();
              if (!candidateRaw) continue;
              const absImg = new URL(candidateRaw, parsedPage).toString();
              if (seenImages.has(absImg)) continue;
              await assertSafeExternalUrl(absImg);
              seenImages.add(absImg);
              suggestions.push({
                id: crypto.randomUUID(),
                image_url: absImg,
                title: chunk.web?.title || searchText,
                source_url: pageUri,
                source_domain: parsedPage.hostname,
                note: `Found via ${parsedPage.hostname}`,
              });
              break;
            }
          } catch {
            // Skip inaccessible or blocked source page
          }
        }

        res.json({
          configured: true,
          query: searchText,
          suggestions,
          summary: (response.text || '').slice(0, 360),
        });
      } catch (err: any) {
        res.status(502).json({
          configured: true,
          error: err?.message || 'AI Product Image Finder could not complete search.',
        });
      }
    }
  );

  app.post(
    '/api/products/ai-image-finder/approve',
    requireAuth,
    requireStaffPermission('manageProducts'),
    async (req: AuthenticatedRequest, res: Response) => {
      const productId = Number(req.body?.product_id || 0);
      const imageUrl = String(req.body?.image_url || '').trim();
      if (!imageUrl) {
        res.status(400).json({ error: 'image_url is required.' });
        return;
      }

      let storedUrl = '';
      if (imageUrl.startsWith('/api/uploads/images/')) {
        const verified = resolveUploadedImagePath(imageUrl);
        if (!verified) {
          res.status(404).json({ error: 'Local uploaded image not found.' });
          return;
        }
        storedUrl = verified;
      } else {
        try {
          const parsed = await assertSafeExternalUrl(imageUrl);
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 7000);
          const imgRes = await fetch(parsed.toString(), { signal: ctrl.signal });
          clearTimeout(timer);
          if (!imgRes.ok) {
            res.status(400).json({ error: 'Could not download approved image from source.' });
            return;
          }
          const ct = (imgRes.headers.get('content-type') || '').toLowerCase();
          const extMap: Record<string, string> = {
            'image/jpeg': '.jpg',
            'image/jpg': '.jpg',
            'image/png': '.png',
            'image/webp': '.webp',
            'image/gif': '.gif',
          };
          const matchedCt = Object.keys(extMap).find((k) => ct.startsWith(k));
          if (!matchedCt) {
            res.status(400).json({ error: 'Source URL did not return a valid JPG, PNG, WebP, or GIF image.' });
            return;
          }
          const buf = Buffer.from(await imgRes.arrayBuffer());
          if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
            res.status(400).json({ error: 'Image size must be between 1 byte and 5 MB.' });
            return;
          }
          const filename = `${crypto.randomUUID()}${extMap[matchedCt]}`;
          const dest = path.resolve(UPLOADS_DIR, filename);
          if (!dest.startsWith(UPLOADS_DIR + path.sep)) {
            res.status(400).json({ error: 'Invalid upload destination path.' });
            return;
          }
          fs.writeFileSync(dest, buf);
          storedUrl = `/api/uploads/images/${filename}`;
        } catch (err: any) {
          res.status(400).json({ error: err?.message || 'Failed to verify and store approved image.' });
          return;
        }
      }

      let updatedProduct: any = null;
      if (productId > 0) {
        const exists = db.prepare('SELECT id FROM products WHERE id = ? AND is_active = 1').get(productId);
        if (!exists) {
          res.status(404).json({ error: 'Target product not found.' });
          return;
        }
        db.prepare('UPDATE products SET image_url = ?, updated_at = ? WHERE id = ?').run(storedUrl, nowIso(), productId);
        updatedProduct = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      }

      logAudit(req, 'ai_image_approved', 'product', productId || 'unassigned', { storedUrl });
      res.status(201).json({ url: storedUrl, product: updatedProduct });
    }
  );

  // Touch unused helper import cleanly
  void generateProductCode;
}
