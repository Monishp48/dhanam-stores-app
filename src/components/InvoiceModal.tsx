import { useState } from 'react';
import { Printer, X, FileText, Send, MessageCircle } from 'lucide-react';
import type { OrderRecord, PaymentSplit, StoreSettings } from '../types';
import { apiFetch, buildWhatsAppUrl, formatDateTimeIST, formatINR, formatNumberIN, resolveApiUrl } from '../lib/api';
import { PrintDispatchModal, type PrintDispatchRequest } from './PrintDispatchModal';

type ReceiptLayout = 'a4' | 'a5' | 'thermal_80mm' | 'thermal_58mm';

interface InvoiceModalProps {
  order: OrderRecord | null;
  settings: StoreSettings | null;
  canPrint?: boolean;
  onClose: () => void;
}

function normalizeDefaultLayout(raw?: string): ReceiptLayout {
  if (raw === 'thermal_80mm') return 'thermal_80mm';
  if (raw === 'thermal_58mm') return 'thermal_58mm';
  if (raw === 'a5' || raw === 'compact') return 'a5';
  return 'a4';
}

function parseSplits(order: OrderRecord): PaymentSplit[] {
  if (Array.isArray(order.payment_splits) && order.payment_splits.length > 0) {
    return order.payment_splits;
  }
  if (order.payment_splits_json) {
    try {
      const parsed = JSON.parse(order.payment_splits_json);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // ignore
    }
  }
  return [];
}

function splitLabel(method: string): string {
  if (method === 'paytm_upi' || method === 'paytm') return 'UPI / Paytm';
  if (method === 'razorpay') return 'Razorpay';
  if (method === 'credit') return 'Credit Ledger';
  return 'Cash';
}

export function InvoiceModal({ order, settings, canPrint = true, onClose }: InvoiceModalProps) {
  const [layout, setLayout] = useState<ReceiptLayout>(() =>
    normalizeDefaultLayout(settings?.default_invoice_layout)
  );
  const [dispatchReq, setDispatchReq] = useState<PrintDispatchRequest | null>(null);

  if (!order) return null;

  const isThermal = layout === 'thermal_80mm' || layout === 'thermal_58mm';
  const isCompact = layout === 'a5' || isThermal;
  const splits = parseSplits(order);
  const isPartial = order.paid_amount > 0 && order.credit_amount > 0;
  const paymentBadgeLabel = isPartial ? 'Partial Payment' : order.payment_status;
  const changeReturned = Number(order.change_returned || 0);

  const storeName = settings?.store_name || 'DHANAM STORES';
  const addressLines = [
    settings?.address_line1 || 'A.Kurumbapalayam Bus Stop,',
    settings?.address_line2 || 'Cheyur Road,',
    settings?.city_pincode || 'A.Kurumbapalayam – 641655,',
    settings?.state_country || 'Tamil Nadu, India.',
  ].filter(Boolean);

  const buildInvoiceHtml = () => {
    const rowsHtml = (order.items || [])
      .map(
        (item, idx) => `<tr>
          <td>${idx + 1}</td>
          <td><strong>${item.name.replace(/</g, '&lt;')}</strong>${item.tamil_name ? `<br/><span class="muted">${item.tamil_name.replace(/</g, '&lt;')}</span>` : ''}</td>
          <td class="text-right mono">${(item.weight_label || `${formatNumberIN(item.quantity, 3)} ${item.unit}`).replace(/</g, '&lt;')}</td>
          <td class="text-right mono">${formatINR(item.unit_price)}</td>
          <td class="text-right mono">${formatINR(item.line_total)}</td>
        </tr>`
      )
      .join('');

    const splitHtml = splits.length
      ? splits
          .map(
            (s) =>
              `<div class="row-between"><span>${splitLabel(s.method)}${s.reference ? ` (${s.reference.replace(/</g, '&lt;')})` : ''}</span><span class="mono">${formatINR(s.net_amount ?? s.amount)}</span></div>`
          )
          .join('')
      : `<div class="row-between"><span>${order.payment_method.toUpperCase()}</span><span class="mono">${formatINR(order.paid_amount)}</span></div>`;

    return `
      <div class="header">
        <div>
          <h2>${storeName.replace(/</g, '&lt;')}</h2>
          <p class="muted">${addressLines.join(' ').replace(/</g, '&lt;')}</p>
          <p class="muted mono">${[settings?.phone ? `Ph: ${settings.phone}` : '', settings?.gstin ? `GSTIN: ${settings.gstin}` : ''].filter(Boolean).join(' · ')}</p>
        </div>
        <div style="text-align:right">
          <div><strong>${settings?.tax_enabled ? 'TAX INVOICE' : 'RETAIL INVOICE'}</strong></div>
          <div class="mono">${order.invoice_number}</div>
          <div class="muted">${formatDateTimeIST(order.created_at)}</div>
        </div>
      </div>
      <div class="row-between">
        <div>
          <strong>Billed To:</strong> ${order.customer_name.replace(/</g, '&lt;')}<br/>
          <span class="muted mono">${order.customer_mobile || 'Walk-in'}</span>
          ${order.delivery_address ? `<br/><span class="muted">${order.delivery_address.replace(/</g, '&lt;')}</span>` : ''}
        </div>
        <div style="text-align:right">
          <div>Channel: ${order.channel.toUpperCase()} · ${order.pricing_mode.toUpperCase()}</div>
          <div>Payment: ${order.payment_method.toUpperCase()} (${paymentBadgeLabel})</div>
        </div>
      </div>
      <table>
        <thead>
          <tr><th>#</th><th>Item</th><th class="text-right">Qty</th><th class="text-right">Rate</th><th class="text-right">Amount</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="total-box">
        <div class="total-inner">
          <div class="row-between"><span>Subtotal</span><span class="mono">${formatINR(order.subtotal)}</span></div>
          ${order.discount_amount > 0 ? `<div class="row-between"><span>Discount</span><span class="mono">-${formatINR(order.discount_amount)}</span></div>` : ''}
          ${order.tax_amount > 0 ? `<div class="row-between"><span>Tax</span><span class="mono">${formatINR(order.tax_amount)}</span></div>` : ''}
          ${order.delivery_charge > 0 ? `<div class="row-between"><span>Delivery</span><span class="mono">${formatINR(order.delivery_charge)}</span></div>` : ''}
          <div class="row-between" style="border-top:1px solid #d4d4d8;padding-top:4px;font-weight:700;"><span>Grand Total</span><span class="mono">${formatINR(order.total_amount)}</span></div>
          ${splitHtml}
          ${changeReturned > 0 ? `<div class="row-between"><span>Change Returned</span><span class="mono">${formatINR(changeReturned)}</span></div>` : ''}
          ${order.credit_amount > 0 ? `<div class="row-between"><span><strong>Credit Due</strong></span><span class="mono"><strong>${formatINR(order.credit_amount)}</strong></span></div>` : ''}
        </div>
      </div>
    `;
  };

  const paperLabel =
    layout === 'thermal_58mm'
      ? '58mm'
      : layout === 'thermal_80mm'
      ? '80mm'
      : layout === 'a5'
      ? 'A5'
      : 'A4';

  const handlePrint = () => {
    apiFetch('/api/print-jobs', {
      method: 'POST',
      json: {
        job_type: 'invoice',
        title: `Invoice ${order.invoice_number} · ${order.customer_name}`,
        printer_name: settings?.printer_model || 'Canon PIXMA G3010 Ink Tank Colour Inkjet Printer',
        paper_size: paperLabel,
        color_mode: isThermal ? 'bw' : 'color',
        copies: 1,
        source_ref: order.invoice_number,
        payload_html: buildInvoiceHtml(),
        payload_text: `Invoice ${order.invoice_number} Total ${formatINR(order.total_amount)}`,
        status: 'Completed',
      },
    }).catch(() => {});
    window.print();
  };

  const handleOpenCentralPrint = () => {
    setDispatchReq({
      jobType: 'invoice',
      title: `Invoice ${order.invoice_number} · ${order.customer_name}`,
      sourceRef: order.invoice_number,
      defaultPaperSize: layout === 'a5' ? 'A5' : 'A4',
      bodyHtml: buildInvoiceHtml(),
      plainText: `Invoice ${order.invoice_number} · ${order.customer_name} · ${formatINR(order.total_amount)}`,
    });
  };

  const splitSummaryText = splits.length
    ? `\nPayment: ${splits.map((s) => `${splitLabel(s.method)} ${formatINR(s.net_amount ?? s.amount)}`).join(' + ')}`
    : `\nPayment: ${paymentBadgeLabel}`;

  const whatsappReceiptUrl = buildWhatsAppUrl(
    order.customer_mobile || settings?.whatsapp_number || settings?.phone || '9944491416',
    `Hello ${order.customer_name || 'Customer'}, thank you for shopping at ${storeName}!\nInvoice: ${order.invoice_number}\nItems: ${(order.items || []).length}\nTotal: ${formatINR(order.total_amount)}${splitSummaryText}${order.credit_amount > 0 ? `\nBalance Due: ${formatINR(order.credit_amount)}` : ''}`
  );

  const sheetWidthClass =
    layout === 'thermal_58mm'
      ? 'max-w-[260px] p-3 print-58mm text-[10px]'
      : layout === 'thermal_80mm'
      ? 'max-w-[330px] p-4 print-80mm text-[11px]'
      : layout === 'a5'
      ? 'max-w-lg p-6 print-a5'
      : 'max-w-3xl p-8 sm:p-10';

  return (
    <div className="fixed inset-0 z-[70] bg-zinc-900/55 flex flex-col items-center justify-start overflow-y-auto p-4 sm:p-6 print:p-0 print:bg-white print:static">
      {/* Toolbar (hidden when printing) */}
      <div className="w-full max-w-4xl bg-white border border-[#E4E4E7] rounded-2xl px-4 py-3 mb-4 flex flex-wrap items-center justify-between gap-3 shadow-lg no-print">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-red-50 text-[#B91C1C] flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-bold text-[#252525]">Invoice {order.invoice_number}</p>
            <p className="text-[11px] text-[#71717A]">
              {settings?.printer_model || 'Canon PIXMA G3010'} · Choose receipt size below
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F4F4F5] rounded-full">
            {(
              [
                { key: 'a4', label: 'A4' },
                { key: 'a5', label: 'A5' },
                { key: 'thermal_80mm', label: '80mm' },
                { key: 'thermal_58mm', label: '58mm' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setLayout(opt.key)}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                  layout === opt.key
                    ? 'bg-[#B91C1C] text-white shadow-sm'
                    : 'text-[#71717A] hover:text-[#252525]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <a
            href={whatsappReceiptUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#16803C] bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-full transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp
          </a>
          {canPrint && (
            <>
              <button
                type="button"
                onClick={handleOpenCentralPrint}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#252525] bg-[#F7F7F8] border border-[#E4E4E7] hover:bg-zinc-200/70 rounded-full transition-colors whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Print Agent
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-full transition-colors whitespace-nowrap shadow-sm"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / PDF
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#71717A] hover:text-[#252525] hover:bg-[#F4F4F5] rounded-full transition-colors"
            aria-label="Close invoice preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Printable Invoice Sheet */}
      <div className={`print-sheet bg-white border border-[#E4E4E7] rounded-2xl shadow-lg text-[#252525] w-full ${sheetWidthClass}`}>
        {/* Header */}
        <div className={`flex ${isCompact ? 'flex-col text-center gap-2 items-center' : 'items-start justify-between gap-6'} pb-4 border-b border-dashed border-zinc-300`}>
          <div className={`flex ${isCompact ? 'flex-col items-center' : 'items-start'} gap-2.5`}>
            {settings?.store_logo_url && !settings.store_logo_url.includes('dhanam_logo_mark') && (
              <img
                src={resolveApiUrl(settings.store_logo_url)}
                alt={storeName}
                className="w-11 h-11 rounded-xl object-cover border border-zinc-200 shrink-0"
              />
            )}
            <div>
              <h1 className={`${isThermal ? 'text-base' : layout === 'a5' ? 'text-lg' : 'text-2xl'} font-extrabold tracking-tight text-[#252525]`}>
                {storeName}
              </h1>
              <p className={`${isThermal ? 'text-[10px]' : 'text-xs'} text-[#71717A] mt-0.5 leading-snug`}>
                {addressLines.join(' ')}
              </p>
              {(settings?.phone || settings?.email || settings?.gstin) && (
                <p className={`${isThermal ? 'text-[10px]' : 'text-xs'} text-[#71717A] mt-0.5 font-mono`}>
                  {[
                    settings?.phone ? `Ph: ${settings.phone}` : '',
                    !isThermal && settings?.email ? settings.email : '',
                    settings?.gstin ? `GSTIN: ${settings.gstin}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          </div>
          <div className={isCompact ? 'text-center border-t border-dashed border-zinc-200 pt-2 w-full' : 'text-right shrink-0'}>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#B91C1C]">
              {settings?.tax_enabled ? 'TAX INVOICE' : 'RETAIL BILL'}
            </p>
            <p className="text-sm font-mono font-bold text-[#252525] mt-0.5">{order.invoice_number}</p>
            <p className="text-[11px] text-[#71717A] mt-0.5">{formatDateTimeIST(order.created_at)}</p>
          </div>
        </div>

        {/* Customer & Payment Meta */}
        <div className={`grid ${isCompact ? 'grid-cols-1 gap-2 text-center' : 'grid-cols-2 gap-6'} py-3 border-b border-zinc-200 ${isThermal ? 'text-[10px]' : 'text-xs'}`}>
          <div>
            <p className="text-[#71717A] font-medium">Billed To</p>
            <p className="font-bold text-[#252525] mt-0.5">{order.customer_name}</p>
            {order.customer_mobile && <p className="text-[#71717A] font-mono">{order.customer_mobile}</p>}
            {order.delivery_address && <p className="text-[#71717A] mt-0.5">{order.delivery_address}</p>}
            {order.delivery_time_slot && (
              <p className="text-[#B91C1C] font-semibold mt-0.5">Slot: {order.delivery_time_slot}</p>
            )}
          </div>
          <div className={isCompact ? '' : 'text-right'}>
            <p className="text-[#71717A] font-medium">Order &amp; Payment</p>
            <p className="text-[#252525] mt-0.5">
              {order.channel === 'pos' ? 'POS' : 'Online'} · {order.pricing_mode.toUpperCase()}
            </p>
            <p className="text-[#252525] mt-0.5">
              Mode: <span className="font-semibold uppercase">{order.payment_method.replace('_', ' / ')}</span> ·{' '}
              <span
                className={`font-bold ${
                  order.payment_status === 'Paid'
                    ? 'text-[#16803C]'
                    : order.credit_amount > 0
                    ? 'text-[#D97706]'
                    : 'text-[#B91C1C]'
                }`}
              >
                {paymentBadgeLabel}
              </span>
            </p>
            {order.payment_reference && (
              <p className="text-[#71717A] font-mono mt-0.5">Ref: {order.payment_reference}</p>
            )}
          </div>
        </div>

        {/* Items Table */}
        <div className="py-3 overflow-x-auto">
          <table className={`w-full ${isThermal ? 'text-[10px]' : 'text-xs'} border-collapse`}>
            <thead>
              <tr className="border-b border-zinc-300 text-[#71717A]">
                {!isThermal && <th className="py-1.5 text-left font-semibold w-7">#</th>}
                <th className="py-1.5 text-left font-semibold">Item</th>
                <th className="py-1.5 text-right font-semibold">Qty</th>
                <th className="py-1.5 text-right font-semibold">Rate</th>
                {layout === 'a4' && <th className="py-1.5 text-right font-semibold">Disc.</th>}
                <th className="py-1.5 text-right font-semibold">Amt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {(order.items || []).map((item, idx) => (
                <tr key={item.id || idx}>
                  {!isThermal && (
                    <td className="py-1.5 text-[#71717A] font-mono tabular-nums">{idx + 1}</td>
                  )}
                  <td className="py-1.5 pr-1.5">
                    <div className="font-semibold text-[#252525] leading-tight">{item.name}</div>
                    {item.tamil_name && !isThermal && (
                      <div className="text-[11px] text-[#71717A]">{item.tamil_name}</div>
                    )}
                  </td>
                  <td className="py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {item.weight_label || `${formatNumberIN(item.quantity, 3)} ${item.unit}`}
                  </td>
                  <td className="py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatINR(item.unit_price)}
                  </td>
                  {layout === 'a4' && (
                    <td className="py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {item.discount_amount > 0 ? formatINR(item.discount_amount) : '—'}
                    </td>
                  )}
                  <td className="py-1.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                    {formatINR(item.line_total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals & Payment Split Breakdown */}
        <div className="border-t border-dashed border-zinc-300 pt-3 flex justify-end">
          <div className={`${isCompact ? 'w-full' : 'w-80'} space-y-1 ${isThermal ? 'text-[10px]' : 'text-xs'}`}>
            <div className="flex justify-between text-[#71717A]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatINR(order.subtotal)}</span>
            </div>
            {order.discount_amount > 0 && (
              <div className="flex justify-between text-[#16803C] font-medium">
                <span>Bill Discount</span>
                <span className="font-mono tabular-nums">-{formatINR(order.discount_amount)}</span>
              </div>
            )}
            {order.tax_amount > 0 && (
              <div className="flex justify-between text-[#71717A]">
                <span>Tax ({settings?.default_tax_pct || 0}%)</span>
                <span className="font-mono tabular-nums">{formatINR(order.tax_amount)}</span>
              </div>
            )}
            {order.delivery_charge > 0 && (
              <div className="flex justify-between text-[#71717A]">
                <span>Delivery Charge</span>
                <span className="font-mono tabular-nums">{formatINR(order.delivery_charge)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-extrabold text-[#252525] border-t border-zinc-300 pt-2 mt-1.5">
              <span>Grand Total</span>
              <span className="font-mono tabular-nums text-[#B91C1C]">{formatINR(order.total_amount)}</span>
            </div>

            {/* Individual payment method breakdown */}
            {splits.length > 0 && (
              <div className="border-t border-dashed border-zinc-200 pt-2 mt-2 space-y-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#71717A]">
                  Payment Breakdown
                </p>
                {splits.map((s, idx) => (
                  <div key={`${s.method}-${idx}`} className="flex justify-between text-[#252525]">
                    <span>
                      {splitLabel(s.method)}
                      {s.reference ? ` (${s.reference})` : ''}
                    </span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatINR(s.net_amount ?? s.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-between text-[#16803C] font-semibold pt-1">
              <span>Paid Now</span>
              <span className="font-mono tabular-nums">{formatINR(order.paid_amount)}</span>
            </div>
            {changeReturned > 0 && (
              <div className="flex justify-between text-[#252525] font-medium">
                <span>Change Returned</span>
                <span className="font-mono tabular-nums">{formatINR(changeReturned)}</span>
              </div>
            )}
            {order.credit_amount > 0 && (
              <div className="flex justify-between text-[#D97706] font-bold">
                <span>Credit / Balance Due</span>
                <span className="font-mono tabular-nums">{formatINR(order.credit_amount)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className={`mt-6 pt-3 border-t border-dashed border-zinc-200 flex ${isCompact ? 'flex-col items-center text-center' : 'flex-row items-end justify-between'} gap-3 text-[10px] text-[#71717A]`}>
          <p className="max-w-md leading-relaxed">
            {settings?.invoice_footer || 'Thank you for shopping at DHANAM STORES, A.Kurumbapalayam.'}
          </p>
          <div className={`${isCompact ? 'text-center' : 'text-right'} shrink-0`}>
            <p className="font-semibold text-[#252525]">For {storeName}</p>
            <p className="mt-1 text-[10px] text-[#71717A]">Cashier: {order.created_by || 'Counter'}</p>
          </div>
        </div>
      </div>

      <PrintDispatchModal
        open={Boolean(dispatchReq)}
        onClose={() => setDispatchReq(null)}
        request={dispatchReq}
        settings={settings}
      />
    </div>
  );
}
