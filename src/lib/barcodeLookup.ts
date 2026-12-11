import { apiFetch } from './api';
import type { Product } from '../types';

export interface BarcodeLookupResult {
  found: boolean;
  code: string;
  product?: Product;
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
 * Validates input, checks local cache if provided for instant feedback, and confirms against backend DB.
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
    const res = await apiFetch<{ found: boolean; product?: Product }>(
      `/api/products/barcode-lookup/${encodeURIComponent(code)}`
    );
    if (res.found && res.product) {
      return { found: true, code, product: res.product };
    }
    return {
      found: false,
      code,
      reason: 'not_found',
      message: `No product matches barcode "${code}".`,
    };
  } catch (err: any) {
    // Offline/cache fallback check ONLY if server reported not found vs network error
    const msg = String(err?.message || '');
    if (localProducts && msg.toLowerCase().includes('network')) {
      const local = localProducts.find(
        (p) => (p.barcode && p.barcode === code) || p.product_code === code
      );
      if (local) {
        return { found: true, code, product: local };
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
