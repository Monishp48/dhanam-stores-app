import { useMemo, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { CheckCircle2, Download, Printer, QrCode, Search, X, AlertCircle, Send, Wand2 } from 'lucide-react';
import type { BarcodeFormat, BarcodeLabelConfig, Product, StoreSettings } from '../types';
import { apiFetch } from '../lib/api';
import { BarcodeDisplay } from './BarcodeDisplay';
import {
  detectBarcodeFormat,
  exportBarcodeSheetPdf,
  generateBarcodeValue,
  isValidEan13,
  verifyBarcodePattern,
  type SheetLabelItem,
} from '../lib/barcode';

const STICKER_PRESETS: Array<{ id: string; label: string; width: number; height: number; margin: number; barHeight: number; fontSize: number }> = [
  { id: 'small', label: 'Small (38×25mm)', width: 38, height: 25, margin: 6, barHeight: 30, fontSize: 9 },
  { id: 'medium', label: 'Medium (48×28mm)', width: 48, height: 28, margin: 8, barHeight: 38, fontSize: 10 },
  { id: 'wide', label: 'Wide (64×34mm)', width: 64, height: 34, margin: 8, barHeight: 42, fontSize: 11 },
  { id: 'large', label: 'Large (90×50mm)', width: 90, height: 50, margin: 10, barHeight: 54, fontSize: 12 },
];

interface BarcodeSheetModalProps {
  open: boolean;
  onClose: () => void;
  products: Product[];
  initialProductIds?: number[];
  settings: StoreSettings;
  onProductsUpdated?: () => Promise<void> | void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

export function BarcodeSheetModal({
  open,
  onClose,
  products,
  initialProductIds = [],
  settings,
  onProductsUpdated,
  onNotify,
}: BarcodeSheetModalProps) {
  const defaultCfg = settings.printer_config?.barcode_label || {
    default_format: settings.barcode_format || 'CODE128',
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
  };

  const [config, setConfig] = useState<BarcodeLabelConfig>(defaultCfg);
  const [search, setSearch] = useState('');
  const [copiesMap, setCopiesMap] = useState<Record<number, number>>(() => {
    const map: Record<number, number> = {};
    if (initialProductIds.length > 0) {
      initialProductIds.forEach((id) => {
        map[id] = 6;
      });
    } else {
      products.slice(0, 6).forEach((p) => {
        if (p.barcode || p.product_code) map[p.id] = 4;
      });
    }
    return map;
  });
  const [formatMap, setFormatMap] = useState<Record<number, BarcodeFormat>>({});
  const [queuing, setQueuing] = useState(false);
  const [generatingId, setGeneratingId] = useState<number | 'all' | null>(null);

  const missingBarcodeProducts = useMemo(
    () => products.filter((p) => !(p.barcode || '').trim()),
    [products]
  );

  const printableProducts = useMemo(
    () => products.filter((p) => (p.barcode || p.product_code || '').trim().length > 0),
    [products]
  );

  const handleGenerateOneBarcode = async (p: Product) => {
    setGeneratingId(p.id);
    try {
      const fmt: BarcodeFormat = config.default_format || 'CODE128';
      const val = generateBarcodeValue(fmt, settings.barcode_prefix || 'DHN');
      await apiFetch(`/api/products/${p.id}`, {
        method: 'PUT',
        json: { barcode: val, barcode_format: fmt },
      });
      setCopiesMap((prev) => ({ ...prev, [p.id]: prev[p.id] || 6 }));
      onNotify(`Generated ${val} for ${p.english_name} (6 labels selected).`, 'success');
      await onProductsUpdated?.();
    } catch (err: any) {
      onNotify(err.message || 'Could not generate barcode.', 'error');
    } finally {
      setGeneratingId(null);
    }
  };

  const handleGenerateAllMissing = async () => {
    setGeneratingId('all');
    try {
      const res = await apiFetch<{ updated_count: number }>('/api/products/bulk-generate-barcodes', {
        method: 'POST',
        json: { format: config.default_format || 'CODE128' },
      });
      onNotify(`Generated barcodes for ${res.updated_count} product(s).`, 'success');
      await onProductsUpdated?.();
    } catch (err: any) {
      onNotify(err.message || 'Could not bulk-generate barcodes.', 'error');
    } finally {
      setGeneratingId(null);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return printableProducts;
    return printableProducts.filter(
      (p) =>
        p.english_name.toLowerCase().includes(q) ||
        p.tamil_name.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q)
    );
  }, [printableProducts, search]);

  const selectedItems: SheetLabelItem[] = useMemo(() => {
    const list: SheetLabelItem[] = [];
    for (const p of printableProducts) {
      const copies = copiesMap[p.id] || 0;
      if (copies > 0) {
        const code = (p.barcode || p.product_code || '').trim();
        const fmt = formatMap[p.id] || p.barcode_format || detectBarcodeFormat(code, config.default_format);
        list.push({ product: p, copies, format: fmt });
      }
    }
    return list;
  }, [printableProducts, copiesMap, formatMap, config.default_format]);

  const verificationReport = useMemo(() => {
    const issues: string[] = [];
    for (const it of selectedItems) {
      const code = (it.product.barcode || it.product.product_code || '').trim();
      const check = verifyBarcodePattern(code, it.format);
      if (!check.valid) {
        issues.push(`${it.product.english_name} (${code}): ${check.reason}`);
      }
    }
    return { valid: issues.length === 0, issues };
  }, [selectedItems]);

  const flattenedLabels = useMemo(() => {
    const rows: Array<{ product: Product; format: BarcodeFormat; code: string; key: string }> = [];
    for (const it of selectedItems) {
      const code = (it.product.barcode || it.product.product_code || '').trim();
      for (let i = 0; i < it.copies; i += 1) {
        rows.push({
          product: it.product,
          format: it.format,
          code,
          key: `${it.product.id}-${i}`,
        });
      }
    }
    return rows;
  }, [selectedItems]);

  if (!open) return null;

  const setCopies = (id: number, count: number) => {
    setCopiesMap((prev) => ({
      ...prev,
      [id]: Math.max(0, Math.min(200, Math.floor(count || 0))),
    }));
  };

  const handlePrintA4 = () => {
    if (flattenedLabels.length === 0) {
      onNotify('Select at least 1 product barcode to print.', 'error');
      return;
    }
    if (!verificationReport.valid) {
      onNotify('Fix invalid barcode formats highlighted before printing.', 'error');
      return;
    }
    window.print();
  };

  const handleExportPdf = () => {
    if (flattenedLabels.length === 0) {
      onNotify('Select at least 1 product barcode to export.', 'error');
      return;
    }
    if (!verificationReport.valid) {
      onNotify('Fix invalid barcode formats highlighted before exporting PDF.', 'error');
      return;
    }
    try {
      exportBarcodeSheetPdf({
        items: selectedItems,
        config,
        storeName: settings.store_name,
        currencySymbol: settings.currency_symbol || '₹',
      });
      onNotify(`A4 Barcode PDF downloaded (${flattenedLabels.length} labels).`, 'success');
    } catch (err: any) {
      onNotify(err.message || 'Could not generate barcode PDF.', 'error');
    }
  };

  const handleQueuePrintJob = async () => {
    if (flattenedLabels.length === 0) {
      onNotify('Select at least 1 product barcode to queue.', 'error');
      return;
    }
    if (!verificationReport.valid) {
      onNotify('Fix invalid barcode formats highlighted before queuing.', 'error');
      return;
    }
    setQueuing(true);
    try {
      const svgCache = new Map<string, string>();
      const getSvg = (code: string, format: BarcodeFormat) => {
        const key = `${format}:${code}`;
        const existing = svgCache.get(key);
        if (existing) return existing;
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const fmt = format === 'EAN13' && isValidEan13(code) ? 'EAN13' : 'CODE128';
        JsBarcode(svg, code, {
          format: fmt,
          width: Math.max(1.2, Math.min(3, Number(config.bar_width || 1.6))),
          height: Math.max(24, Math.min(60, Number(config.bar_height_px || 36))),
          displayValue: true,
          fontSize: Math.max(8, Math.min(14, Number(config.font_size_px || 10))),
          margin: 2,
          background: '#ffffff',
          lineColor: '#000000',
        });
        svg.style.maxWidth = '100%';
        svg.style.height = 'auto';
        const html = svg.outerHTML;
        svgCache.set(key, html);
        return html;
      };

      const labelCellsHtml = flattenedLabels
        .map((lbl) => {
          const price = `${settings.currency_symbol || '₹'}${Number(lbl.product.selling_price || 0).toFixed(2)}`;
          return `<div style="width:${config.label_width_mm}mm;height:${config.label_height_mm}mm;border:1px dashed #cbd5e1;padding:1.5mm;display:flex;flex-direction:column;justify-content:space-between;align-items:center;text-align:center;box-sizing:border-box;overflow:hidden;page-break-inside:avoid;">
            <div style="width:100%;line-height:1.15;">
              ${config.show_store_name ? `<div style="font-size:7px;font-weight:700;text-transform:uppercase;color:#B91C1C;">${settings.store_name.replace(/</g, '&lt;')}</div>` : ''}
              ${config.show_product_name ? `<div style="font-size:8.5px;font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${lbl.product.english_name.replace(/</g, '&lt;')}</div>` : ''}
              ${config.show_tamil_name && lbl.product.tamil_name ? `<div style="font-size:7.5px;color:#475569;">${lbl.product.tamil_name.replace(/</g, '&lt;')}</div>` : ''}
            </div>
            <div style="width:100%;display:flex;justify-content:center;align-items:center;overflow:hidden;">${getSvg(lbl.code, lbl.format)}</div>
            ${(config.show_price || config.show_product_id) ? `<div style="width:100%;display:flex;justify-content:space-between;font-size:8px;font-weight:700;">
              <span>${config.show_price ? price : ''}</span>
              <span style="font-family:monospace;font-weight:400;color:#64748b;">${config.show_product_id ? lbl.product.product_code : ''}</span>
            </div>` : ''}
          </div>`;
        })
        .join('');

      const payloadHtml = `<!doctype html><html><head><meta charset="utf-8"><title>A4 Barcode Labels</title><style>@page{size:A4 portrait;margin:${config.sheet_margin_mm}mm;}body{margin:0;padding:0;font-family:sans-serif;background:#fff;}</style></head><body><div style="display:flex;flex-wrap:wrap;gap:3mm;align-content:flex-start;">${labelCellsHtml}</div></body></html>`;

      const res = await apiFetch<{ job: { job_code: string } }>('/api/print-jobs', {
        method: 'POST',
        json: {
          job_type: 'barcode_labels',
          title: `Barcode Labels Sheet (${flattenedLabels.length} labels)`,
          printer_name: settings.printer_model || 'Canon PIXMA G3010',
          paper_size: 'A4',
          color_mode: 'bw',
          copies: 1,
          orientation: 'portrait',
          source_ref: `${selectedItems.length} SKUs`,
          payload_html: payloadHtml,
          payload_text: `Barcode Labels (${flattenedLabels.length} labels)`,
          status: 'Pending',
        },
      });
      onNotify(`Queued ${res.job.job_code} (${flattenedLabels.length} labels) to Print Manager & Canon Agent.`, 'success');
    } catch (err: any) {
      onNotify(err.message || 'Could not queue barcode sheet.', 'error');
    } finally {
      setQueuing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-xs">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header (Hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#B91C1C] text-[#D97706]">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                A4 Barcode Label Sheet Designer · {settings.printer_model || 'Canon PIXMA G3010'}
              </h2>
              <p className="text-xs text-slate-500">
                A4 (210mm × 297mm) printable stickers & instant PDF download · {flattenedLabels.length} total labels ready
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={queuing}
              onClick={handleQueuePrintJob}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 text-xs font-semibold text-[#B91C1C] hover:bg-[#F5E8C6] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {queuing ? 'Queuing...' : 'Queue to Agent'}
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              Download A4 PDF
            </button>
            <button
              type="button"
              onClick={handlePrintA4}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#B91C1C] px-3.5 text-xs font-semibold text-white hover:bg-[#991B1B]"
            >
              <Printer className="h-4 w-4" />
              Print A4 Sheet
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="Close barcode sheet modal"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Left Controls */}
          <div className="no-print space-y-4 overflow-y-auto border-b border-slate-200 bg-slate-50 p-4 lg:col-span-5 lg:border-b-0 lg:border-r">
            {/* Verification Status */}
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                verificationReport.valid
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {verificationReport.valid ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-rose-600" />
                )}
                {verificationReport.valid
                  ? 'All selected barcodes verified & scanner-ready'
                  : `${verificationReport.issues.length} barcode format issue(s) found`}
              </div>
              {!verificationReport.valid && (
                <ul className="mt-1 list-disc pl-5 text-[11px]">
                  {verificationReport.issues.slice(0, 4).map((iss) => (
                    <li key={iss}>{iss}</li>
                  ))}
                </ul>
              )}
            </div>

            {/* Label Layout Dimensions */}
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Sticker Size & Sheet Margins
                </h3>
                <span className="text-[11px] font-mono text-slate-400">A4 210×297mm</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {STICKER_PRESETS.map((preset) => {
                  const active =
                    config.label_width_mm === preset.width && config.label_height_mm === preset.height;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setConfig({
                          ...config,
                          label_width_mm: preset.width,
                          label_height_mm: preset.height,
                          sheet_margin_mm: preset.margin,
                          bar_height_px: preset.barHeight,
                          font_size_px: preset.fontSize,
                        })
                      }
                      className={`h-7 rounded border px-2 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-[#B91C1C] bg-[#FEF2F2]/70 text-[#B91C1C]'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-medium text-slate-600">Width (mm)</label>
                  <input
                    type="number"
                    min={30}
                    max={95}
                    value={config.label_width_mm}
                    onChange={(e) => setConfig({ ...config, label_width_mm: Number(e.target.value) || 48 })}
                    className="mt-0.5 h-8 w-full rounded border border-slate-300 px-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-600">Height (mm)</label>
                  <input
                    type="number"
                    min={18}
                    max={60}
                    value={config.label_height_mm}
                    onChange={(e) => setConfig({ ...config, label_height_mm: Number(e.target.value) || 28 })}
                    className="mt-0.5 h-8 w-full rounded border border-slate-300 px-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-600">Margin (mm)</label>
                  <input
                    type="number"
                    min={4}
                    max={20}
                    value={config.sheet_margin_mm}
                    onChange={(e) => setConfig({ ...config, sheet_margin_mm: Number(e.target.value) || 8 })}
                    className="mt-0.5 h-8 w-full rounded border border-slate-300 px-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-600">Bar Width</label>
                  <input
                    type="number"
                    step={0.1}
                    min={1}
                    max={2.6}
                    value={config.bar_width}
                    onChange={(e) => setConfig({ ...config, bar_width: Number(e.target.value) || 1.6 })}
                    className="mt-0.5 h-8 w-full rounded border border-slate-300 px-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-600">Bar Height (px)</label>
                  <input
                    type="number"
                    min={22}
                    max={60}
                    value={config.bar_height_px}
                    onChange={(e) => setConfig({ ...config, bar_height_px: Number(e.target.value) || 38 })}
                    className="mt-0.5 h-8 w-full rounded border border-slate-300 px-2 text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-medium text-slate-600">Font Size</label>
                  <input
                    type="number"
                    min={8}
                    max={14}
                    value={config.font_size_px}
                    onChange={(e) => setConfig({ ...config, font_size_px: Number(e.target.value) || 10 })}
                    className="mt-0.5 h-8 w-full rounded border border-slate-300 px-2 text-xs tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-xs text-slate-700">
                    <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.show_store_name}
                    onChange={(e) => setConfig({ ...config, show_store_name: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Store Name
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.show_product_name}
                    onChange={(e) => setConfig({ ...config, show_product_name: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Product Name
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.show_tamil_name}
                    onChange={(e) => setConfig({ ...config, show_tamil_name: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Tamil Name
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.show_price}
                    onChange={(e) => setConfig({ ...config, show_price: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Price (₹)
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={config.show_product_id}
                    onChange={(e) => setConfig({ ...config, show_product_id: e.target.checked })}
                    className="rounded accent-[#B91C1C]"
                  />
                  Product ID
                </label>
              </div>
            </div>

            {/* Product & Copies Selector */}
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Products & Label Copies
                </h3>
                <button
                  type="button"
                  onClick={() => setCopiesMap({})}
                  className="text-xs font-semibold text-rose-600 hover:underline"
                >
                  Clear All
                </button>
              </div>

              {missingBarcodeProducts.length > 0 && (
                <div className="rounded-lg border border-[#D97706]/40 bg-[#FEF2F2] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-[#252525]">
                      {missingBarcodeProducts.length} product(s) without barcode
                    </span>
                    <button
                      type="button"
                      disabled={generatingId !== null}
                      onClick={handleGenerateAllMissing}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded bg-[#B91C1C] text-white font-semibold disabled:opacity-50"
                    >
                      <Wand2 className="w-3 h-3" />
                      {generatingId === 'all' ? 'Generating...' : 'Generate All'}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                    {missingBarcodeProducts.slice(0, 10).map((mp) => (
                      <button
                        key={mp.id}
                        type="button"
                        disabled={generatingId !== null}
                        onClick={() => handleGenerateOneBarcode(mp)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#D97706]/40 text-[10px] font-medium text-[#252525] hover:bg-[#F4F4F5]"
                      >
                        <Wand2 className="w-2.5 h-2.5 text-[#16803C]" />
                        {mp.english_name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search product or barcode..."
                  className="h-8 w-full rounded-lg border border-slate-300 pl-8 pr-3 text-xs"
                />
              </div>

              <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded border border-slate-200">
                {filteredProducts.map((p) => {
                  const copies = copiesMap[p.id] || 0;
                  const code = (p.barcode || p.product_code || '').trim();
                  const fmt = formatMap[p.id] || p.barcode_format || detectBarcodeFormat(code, config.default_format);
                  return (
                    <div key={p.id} className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-slate-900">{p.english_name}</p>
                        <p className="truncate font-mono text-[11px] text-slate-500">
                          {code} · ₹{Number(p.selling_price).toFixed(2)}
                        </p>
                      </div>
                      <select
                        value={fmt}
                        onChange={(e) =>
                          setFormatMap((prev) => ({ ...prev, [p.id]: e.target.value as BarcodeFormat }))
                        }
                        className="h-7 rounded border border-slate-300 bg-white px-1.5 text-[11px]"
                        aria-label={`Barcode format for ${p.english_name}`}
                      >
                        <option value="CODE128">CODE128</option>
                        <option value="EAN13">EAN-13</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={200}
                        value={copies}
                        onChange={(e) => setCopies(p.id, Number(e.target.value))}
                        className="h-7 w-14 rounded border border-slate-300 px-1.5 text-center text-xs tabular-nums"
                        aria-label={`Copies for ${p.english_name}`}
                      />
                    </div>
                  );
                })}
                {filteredProducts.length === 0 && (
                  <p className="p-4 text-center text-xs text-slate-400">No products with barcodes found.</p>
                )}
              </div>
            </div>
          </div>

          {/* Right Live A4 Sheet Preview */}
          <div className="overflow-y-auto bg-slate-200/70 p-4 lg:col-span-7">
            <div
              id="barcode-a4-sheet"
              className="mx-auto bg-white shadow-sm"
              style={{
                width: '210mm',
                minHeight: '297mm',
                padding: `${config.sheet_margin_mm}mm`,
              }}
            >
              {flattenedLabels.length === 0 ? (
                <div className="no-print flex h-64 flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-center text-sm text-slate-500">
                  <QrCode className="mb-2 h-8 w-8 text-slate-400" />
                  <p className="font-semibold text-slate-700">Set label copies on the left to preview A4 sheet</p>
                  <p className="mt-1 text-xs">Formatted strictly for Canon PIXMA G3010 A4 sticker paper.</p>
                </div>
              ) : (
                <div
                  className="flex flex-wrap content-start"
                  style={{ gap: '3mm' }}
                >
                  {flattenedLabels.map((lbl) => (
                    <div
                      key={lbl.key}
                      className="barcode-label-cell flex flex-col items-center justify-between overflow-hidden rounded border border-dashed border-slate-300 bg-white px-1.5 py-1 text-center"
                      style={{
                        width: `${config.label_width_mm}mm`,
                        height: `${config.label_height_mm}mm`,
                      }}
                    >
                      <div className="w-full leading-tight">
                        {config.show_store_name && (
                          <p className="truncate text-[8px] font-bold uppercase tracking-wider text-[#B91C1C]">
                            {settings.store_name}
                          </p>
                        )}
                        {config.show_product_name && (
                          <p className="truncate text-[9px] font-bold text-slate-900">
                            {lbl.product.english_name}
                          </p>
                        )}
                        {config.show_tamil_name && lbl.product.tamil_name && (
                          <p className="truncate text-[8px] text-slate-600">{lbl.product.tamil_name}</p>
                        )}
                      </div>

                      <div className="flex w-full items-center justify-center overflow-hidden">
                        <BarcodeDisplay
                          value={lbl.code}
                          format={lbl.format}
                          width={config.bar_width}
                          height={config.bar_height_px}
                          fontSize={config.font_size_px}
                          displayValue
                        />
                      </div>

                      {(config.show_price || config.show_product_id) && (
                        <div className="flex w-full items-center justify-between px-0.5 text-[8.5px] leading-none">
                          {config.show_price ? (
                            <span className="font-bold text-slate-900 tabular-nums">
                              {settings.currency_symbol || '₹'}
                              {Number(lbl.product.selling_price || 0).toFixed(2)}
                            </span>
                          ) : (
                            <span />
                          )}
                          {config.show_product_id && (
                            <span className="font-mono text-[7.5px] text-slate-500">
                              {lbl.product.product_code}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
