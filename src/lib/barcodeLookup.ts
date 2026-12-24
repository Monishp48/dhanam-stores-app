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
 * Queries /api/products/barcode/:code (supported on both the Node server and live Hostinger PHP API),
 * searching variants first then parent product barcode/product_code.
 */
function findInLocalProducts(code: string, localProducts?: Product[]): BarcodeLookupResult | null {
  if (!localProducts || !localProducts.length) return null;
  const target = code.toLowerCase();
  for (const p of localProducts) {
    const vMatch = (p.variants || []).find(
      (v) =>
        v.is_active !== 0 &&
        ((v.barcode && v.barcode.toLowerCase() === target) ||
          v.variant_code.toLowerCase() === target)
    );
    if (vMatch) return { found: true, code, product: p, variant: vMatch };
  }
  const local = localProducts.find(
    (p) =>
      (p.barcode && p.barcode.toLowerCase() === target) ||
      p.product_code.toLowerCase() === target
  );
  if (local) {
    return {
      found: true,
      code,
      product: local,
      variant: local.variants?.[0] || null,
    };
  }
  return null;
}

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
    const res = await apiFetch<{ found?: boolean; product?: Product; variant?: ProductVariant | null }>(
      `/api/products/barcode/${encodeURIComponent(code)}`
    );
    if (res && res.product) {
      return { found: true, code, product: res.product, variant: res.variant || null };
    }
    const localHit = findInLocalProducts(code, localProducts);
    if (localHit) return localHit;
    return {
      found: false,
      code,
      reason: 'not_found',
      message: `No product or pack size matches barcode "${code}".`,
    };
  } catch (err: any) {
    const msg = String(err?.message || '');
    const status = Number(err?.status || 0);
    const isEndpointMissing = status === 404 && /endpoint not found|route not found|cannot get/i.test(msg);
    const isNetworkError = status === 0 || /network|unable to reach|failed to fetch/i.test(msg);

    if (isEndpointMissing || isNetworkError) {
      const localHit = findInLocalProducts(code, localProducts);
      if (localHit) return localHit;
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
      message: isEndpointMissing
        ? `No product or pack size matches barcode "${code}".`
        : msg || `Unknown barcode "${code}".`,
    };
  }
}
