import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import type { BarcodeFormat, BarcodeLabelConfig, Product } from '../types';

export function computeEan13CheckDigit(twelveDigits: string): string {
  const clean = twelveDigits.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(clean[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return String(check);
}

export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  const expected = computeEan13CheckDigit(code.slice(0, 12));
  return code[12] === expected;
}

export function generateBarcodeValue(
  format: BarcodeFormat,
  prefix = 'DHN',
  seed?: number
): string {
  if (format === 'EAN13') {
    const baseNum = String(seed ?? Math.floor(100000000 + Math.random() * 899999999)).replace(/\D/g, '').slice(0, 9).padStart(9, '0');
    // GS1 India prefix 890 + 9 digits + Mod-10 check digit
    const twelve = `890${baseNum}`;
    return `${twelve}${computeEan13CheckDigit(twelve)}`;
  }
  const cleanPrefix = (prefix || 'DHN').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'DHN';
  const rand = String(seed ?? Math.floor(100000 + Math.random() * 899999));
  return `${cleanPrefix}-${rand}`;
}

export function detectBarcodeFormat(code: string, preferred?: BarcodeFormat): BarcodeFormat {
  if (preferred === 'EAN13' && isValidEan13(code)) return 'EAN13';
  if (/^\d{13}$/.test(code) && isValidEan13(code)) return 'EAN13';
  return 'CODE128';
}

export function verifyBarcodePattern(
  code: string,
  format: BarcodeFormat
): { valid: boolean; reason?: string; detectedFormat: BarcodeFormat } {
  const clean = (code || '').trim();
  if (!clean) {
    return { valid: false, reason: 'Barcode value is empty.', detectedFormat: format };
  }
  if (format === 'EAN13') {
    if (!/^\d{13}$/.test(clean)) {
      return {
        valid: false,
        reason: 'EAN-13 requires exactly 13 numeric digits.',
        detectedFormat: format,
      };
    }
    if (!isValidEan13(clean)) {
      return {
        valid: false,
        reason: `Invalid EAN-13 check digit (expected "${computeEan13CheckDigit(clean.slice(0, 12))}").`,
        detectedFormat: format,
      };
    }
  }
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, clean, {
      format,
      width: 1.5,
      height: 36,
      displayValue: false,
      margin: 4,
    });
    const rects = svg.querySelectorAll('rect');
    if (rects.length < 4) {
      return { valid: false, reason: 'Rendered barcode has insufficient bars.', detectedFormat: format };
    }
    return { valid: true, detectedFormat: format };
  } catch (err: any) {
    return {
      valid: false,
      reason: err?.message || `Not a valid ${format} barcode.`,
      detectedFormat: format,
    };
  }
}

export interface SheetLabelItem {
  product: Product;
  copies: number;
  format: BarcodeFormat;
}

export function exportBarcodeSheetPdf(params: {
  items: SheetLabelItem[];
  config: BarcodeLabelConfig;
  storeName: string;
  currencySymbol?: string;
}): void {
  const { items, config, storeName, currencySymbol = '₹' } = params;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = Math.max(4, Math.min(20, Number(config.sheet_margin_mm || 8)));
  const gapX = 3;
  const gapY = 3;
  const labelW = Math.max(30, Math.min(95, Number(config.label_width_mm || 48)));
  const labelH = Math.max(18, Math.min(60, Number(config.label_height_mm || 28)));

  const usableW = pageWidth - margin * 2;
  const usableH = pageHeight - margin * 2;
  const cols = Math.max(1, Math.floor((usableW + gapX) / (labelW + gapX)));
  const rows = Math.max(1, Math.floor((usableH + gapY) / (labelH + gapY)));
  const perPage = cols * rows;

  // Flatten labels by copies
  const expanded: Array<{ product: Product; format: BarcodeFormat }> = [];
  for (const item of items) {
    const code = (item.product.barcode || item.product.product_code || '').trim();
    if (!code) continue;
    const count = Math.max(1, Math.min(200, Math.floor(item.copies || 1)));
    for (let i = 0; i < count; i += 1) {
      expanded.push({ product: item.product, format: item.format });
    }
  }

  if (expanded.length === 0) {
    throw new Error('No printable barcodes selected.');
  }

  // Render crisp barcode PNGs once per product
  const barcodePngCache = new Map<string, string>();

  const getBarcodePng = (code: string, format: BarcodeFormat): string => {
    const key = `${format}:${code}`;
    const cached = barcodePngCache.get(key);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    const fmt = format === 'EAN13' && isValidEan13(code) ? 'EAN13' : 'CODE128';
    JsBarcode(canvas, code, {
      format: fmt,
      width: Math.max(1.2, Math.min(3, Number(config.bar_width || 1.6))),
      height: Math.max(24, Math.min(60, Number(config.bar_height_px || 36))),
      displayValue: true,
      fontSize: Math.max(8, Math.min(14, Number(config.font_size_px || 10))),
      font: 'monospace',
      margin: 4,
      background: '#ffffff',
      lineColor: '#000000',
    });
    const url = canvas.toDataURL('image/png');
    barcodePngCache.set(key, url);
    return url;
  };

  expanded.forEach((entry, idx) => {
    if (idx > 0 && idx % perPage === 0) {
      doc.addPage('a4', 'portrait');
    }
    const slot = idx % perPage;
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const x = margin + col * (labelW + gapX);
    const y = margin + row * (labelH + gapY);

    // Subtle cut border
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.rect(x, y, labelW, labelH);

    let cursorY = y + 3.2;
    const centerX = x + labelW / 2;

    if (config.show_store_name) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(6, 78, 59);
      doc.text(storeName.slice(0, 26), centerX, cursorY, { align: 'center' });
      cursorY += 2.8;
    }

    if (config.show_product_name) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      const nameStr = entry.product.english_name.slice(0, 28);
      doc.text(nameStr, centerX, cursorY, { align: 'center' });
      cursorY += 2.8;
    }

    const code = (entry.product.barcode || entry.product.product_code || '').trim();
    const imgUrl = getBarcodePng(code, entry.format);
    const footerReserve = config.show_price || config.show_product_id ? 4.2 : 1.5;
    const barcodeH = Math.max(7, labelH - (cursorY - y) - footerReserve);
    const barcodeW = Math.max(20, labelW - 4);
    doc.addImage(imgUrl, 'PNG', x + 2, cursorY, barcodeW, barcodeH);

    const footY = y + labelH - 1.6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(15, 23, 42);
    if (config.show_price && config.show_product_id) {
      const priceText = `${currencySymbol}${Number(entry.product.selling_price || 0).toFixed(2)}`;
      doc.text(priceText, x + 2.2, footY);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.8);
      doc.setTextColor(100, 116, 139);
      doc.text(entry.product.product_code, x + labelW - 2.2, footY, { align: 'right' });
    } else if (config.show_price) {
      doc.text(
        `${currencySymbol}${Number(entry.product.selling_price || 0).toFixed(2)}`,
        centerX,
        footY,
        { align: 'center' }
      );
    } else if (config.show_product_id) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.text(entry.product.product_code, centerX, footY, { align: 'center' });
    }
  });

  doc.save(`dhanam-barcodes-a4-${new Date().toISOString().slice(0, 10)}.pdf`);
}
