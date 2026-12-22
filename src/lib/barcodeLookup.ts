import { apiFetch } from './api';
import type { Product, ProductVariant } from '../types';

export interface BarcodeLookupResult {
  found: boolean;
  code: string;
  product?: Product;
  variant?: ProductVariant | null;
  reason?: 'not_found' | 'inactive' | 'invalid';
  message?: string;
}

export function normalizeScannedBarcode(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n\t\u0000-\u001F]/g, '')
    .trim();
}

/**
 * Shared barcode lookup used across POS Billing, Products, Inventory, and Water Supply.
 * Queries /api/barcode/lookup/:code (searches product_variants.barcode first, then products.barcode/product_code).
 */
export async function lookupProductByBarcode(
  rawCode: string,
  localProducts?: Product[]
): Promise<BarcodeLookupResult> {
  const code = normalizeScannedBarcode(rawCode);
  if (!code || code.length < 2) {
    return {
      found: false,
      code,
      reason: 'invalid',
      message: 'Scanned barcode is invalid or too short.',
    };
  }

  try {
    const res = await apiFetch<{ found: boolean; product?: Product; variant?: ProductVariant | null }>(
      `/api/barcode/lookup/${encodeURIComponent(code)}`
    );
    if (res.found && res.product) {
      return { found: true, code, product: res.product, variant: res.variant || null };
    }
    return {
      found: false,
      code,
      reason: 'not_found',
      message: `No product or pack size matches barcode "${code}".`,
    };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (localProducts && msg.toLowerCase().includes('network')) {
      for (const p of localProducts) {
        const vMatch = (p.variants || []).find(
          (v) => v.is_active !== 0 && ((v.barcode && v.barcode.toLowerCase() === code.toLowerCase()) || v.variant_code.toLowerCase() === code.toLowerCase())
        );
        if (vMatch) return { found: true, code, product: p, variant: vMatch };
      }
      const local = localProducts.find(
        (p) => (p.barcode && p.barcode.toLowerCase() === code.toLowerCase()) || p.product_code.toLowerCase() === code.toLowerCase()
      );
      if (local) {
        return { found: true, code, product: local, variant: null };
      }
    }
    const reason = msg.toLowerCase().includes('inactive')
      ? 'inactive'
      : msg.toLowerCase().includes('invalid')
      ? 'invalid'
      : 'not_found';
    return {
      found: false,
      code,
      reason,
      message: msg || `Unknown barcode "${code}".`,
    };
  }
}
