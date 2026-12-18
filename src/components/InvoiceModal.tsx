import { useState } from 'react';
import { Printer, X, FileText, Send, MessageCircle } from 'lucide-react';
import type { OrderRecord, StoreSettings } from '../types';
import { apiFetch, buildWhatsAppUrl, formatDateTimeIST, formatINR, formatNumberIN, resolveApiUrl } from '../lib/api';
import { PrintDispatchModal, type PrintDispatchRequest } from './PrintDispatchModal';

interface InvoiceModalProps {
  order: OrderRecord | null;
  settings: StoreSettings | null;
  canPrint?: boolean;
  onClose: () => void;
}

export function InvoiceModal({ order, settings, canPrint = true, onClose }: InvoiceModalProps) {
  const [layout, setLayout] = useState<'a4' | 'compact'>(settings?.default_invoice_layout || 'a4');
  const [dispatchReq, setDispatchReq] = useState<PrintDispatchRequest | null>(null);

  if (!order) return null;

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
          <div>Payment: ${order.payment_method.toUpperCase()} (${order.payment_status})</div>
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
          <div class="row-between" style="border-top:1px solid #cbd5e1;padding-top:4px;font-weight:700;"><span>Grand Total</span><span class="mono">${formatINR(order.total_amount)}</span></div>
          <div class="row-between"><span>Paid</span><span class="mono">${formatINR(order.paid_amount)}</span></div>
        </div>
      </div>
    `;
  };

  const handlePrint = () => {
    apiFetch('/api/print-jobs', {
      method: 'POST',
      json: {
        job_type: 'invoice',
        title: `Invoice ${order.invoice_number} · ${order.customer_name}`,
        printer_name: settings?.printer_model || 'Canon PIXMA G3010 Ink Tank Colour Inkjet Printer',
        paper_size: layout === 'compact' ? 'A5' : 'A4',
        color_mode: 'color',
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
      defaultPaperSize: layout === 'compact' ? 'A5' : 'A4',
      bodyHtml: buildInvoiceHtml(),
      plainText: `Invoice ${order.invoice_number} · ${order.customer_name} · ${formatINR(order.total_amount)}`,
    });
  };

  const whatsappReceiptUrl = buildWhatsAppUrl(
    order.customer_mobile || settings?.whatsapp_number || settings?.phone || '9944491416',
    `Hello ${order.customer_name || 'Customer'}, thank you for shopping at ${storeName}!\nInvoice: ${order.invoice_number}\nItems: ${(order.items || []).length}\nTotal: ${formatINR(order.total_amount)}\nPayment: ${order.payment_status}`
  );

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 flex flex-col items-center justify-start overflow-y-auto p-4 sm:p-6 print:p-0 print:bg-white print:static">
      {/* Toolbar (hidden when printing on Canon PIXMA G3010) */}
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl px-4 py-3 mb-4 flex flex-wrap items-center justify-between gap-3 shadow-lg no-print">
        <div className="flex items-center gap-3">
          <FileText className="w-4 h-4 text-[#174D35]" />
          <div>
            <p className="text-sm font-semibold text-slate-900">Invoice {order.invoice_number}</p>
            <p className="text-xs text-slate-500">
              {settings?.printer_model || 'Canon PIXMA G3010'} · Windows print dialog (A4 paper)
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setLayout('a4')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                layout === 'a4' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              A4 Invoice
            </button>
            <button
              type="button"
              onClick={() => setLayout('compact')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                layout === 'compact' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Compact A4 Half
            </button>
          </div>
          <a
            href={whatsappReceiptUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp Receipt
          </a>
          {canPrint && (
            <>
              <button
                type="button"
                onClick={handleOpenCentralPrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#174D35] bg-[#F5EDD6]/60 border border-[#174D35]/40 hover:bg-[#F5EDD6] rounded-lg transition-colors whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Print Manager / Agent
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#174D35] hover:bg-[#113B29] rounded-lg transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / Save PDF
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
            aria-label="Close invoice preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Printable Invoice Sheet */}
      <div
        className={`print-sheet bg-white border border-slate-200 rounded-xl shadow-lg text-slate-900 w-full ${
          layout === 'compact' ? 'max-w-md p-6 print-compact' : 'max-w-3xl p-8 sm:p-10'
        }`}
      >
        {/* Header */}
        <div className={`flex ${layout === 'compact' ? 'flex-col text-center gap-2' : 'items-start justify-between gap-6'} pb-5 border-b border-slate-300`}>
          <div className="flex items-start gap-3">
            {settings?.store_logo_url && (
              <img
                src={resolveApiUrl(settings.store_logo_url)}
                alt={storeName}
                className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
              />
            )}
            <div>
              <h1 className={`${layout === 'compact' ? 'text-lg' : 'text-2xl'} font-bold tracking-tight text-slate-900`}>
                {storeName}
              </h1>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {addressLines.join(' ')}
              </p>
              {(settings?.phone || settings?.email || settings?.gstin) && (
                <p className="text-xs text-slate-600 mt-1 font-mono">
                  {[
                    settings?.phone ? `Ph: ${settings.phone}` : '',
                    settings?.email ? settings.email : '',
                    settings?.gstin ? `GSTIN: ${settings.gstin}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          </div>
          <div className={layout === 'compact' ? 'text-center border-t border-slate-200 pt-2' : 'text-right shrink-0'}>
            <p className="text-xs font-semibold text-slate-500">
              {settings?.tax_enabled ? 'TAX INVOICE' : 'RETAIL BILL / INVOICE'}
            </p>
            <p className="text-sm font-mono font-semibold text-slate-900 mt-0.5">{order.invoice_number}</p>
            <p className="text-xs text-slate-600 mt-0.5">{formatDateTimeIST(order.created_at)}</p>
          </div>
        </div>

        {/* Customer & Payment Meta */}
        <div className={`grid ${layout === 'compact' ? 'grid-cols-1 gap-2' : 'grid-cols-2 gap-6'} py-4 border-b border-slate-200 text-xs`}>
          <div>
            <p className="text-slate-500 font-medium">Billed To</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">{order.customer_name}</p>
            {order.customer_mobile && <p className="text-slate-600 font-mono">{order.customer_mobile}</p>}
            {order.delivery_address && <p className="text-slate-600 mt-0.5">{order.delivery_address}</p>}
            {order.delivery_time_slot && (
              <p className="text-[#174D35] font-medium mt-0.5">Slot: {order.delivery_time_slot}</p>
            )}
          </div>
          <div className={layout === 'compact' ? '' : 'text-right'}>
            <p className="text-slate-500 font-medium">Order & Payment Details</p>
            <p className="text-slate-800 mt-0.5">
              Channel: {order.channel === 'pos' ? 'In-Store POS' : 'Online Store'} · {order.pricing_mode.toUpperCase()}
            </p>
            <p className="text-slate-800 mt-0.5">
              Payment: <span className="font-medium uppercase">{order.payment_method.replace('_', ' / ')}</span> ·{' '}
              <span className="font-semibold">{order.payment_status}</span>
            </p>
            {order.payment_reference && (
              <p className="text-slate-600 font-mono mt-0.5">Ref: {order.payment_reference}</p>
            )}
          </div>
        </div>

        {/* Items Table */}
        <div className="py-4 overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-300 text-slate-600">
                <th className="py-2 text-left font-semibold w-8">#</th>
                <th className="py-2 text-left font-semibold">Item</th>
                <th className="py-2 text-right font-semibold">Qty</th>
                <th className="py-2 text-right font-semibold">Rate</th>
                {layout === 'a4' && <th className="py-2 text-right font-semibold">Disc.</th>}
                <th className="py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(order.items || []).map((item, idx) => (
                <tr key={item.id || idx}>
                  <td className="py-2 text-slate-500 font-mono tabular-nums">{idx + 1}</td>
                  <td className="py-2 pr-2">
                    <div className="font-medium text-slate-900">{item.name}</div>
                    {item.tamil_name && <div className="text-[11px] text-slate-500">{item.tamil_name}</div>}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {item.weight_label || `${formatNumberIN(item.quantity, 3)} ${item.unit}`}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatINR(item.unit_price)}
                  </td>
                  {layout === 'a4' && (
                    <td className="py-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {item.discount_amount > 0 ? formatINR(item.discount_amount) : '—'}
                    </td>
                  )}
                  <td className="py-2 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                    {formatINR(item.line_total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals */}
        <div className="border-t border-slate-300 pt-4 flex justify-end">
          <div className={`${layout === 'compact' ? 'w-full' : 'w-72'} space-y-1.5 text-xs`}>
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatINR(order.subtotal)}</span>
            </div>
            {order.discount_amount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Bill Discount</span>
                <span className="font-mono tabular-nums">-{formatINR(order.discount_amount)}</span>
              </div>
            )}
            {order.tax_amount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Tax ({settings?.default_tax_pct || 0}%)</span>
                <span className="font-mono tabular-nums">{formatINR(order.tax_amount)}</span>
              </div>
            )}
            {order.delivery_charge > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Delivery Charge</span>
                <span className="font-mono tabular-nums">{formatINR(order.delivery_charge)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-300 pt-2 mt-2">
              <span>Grand Total</span>
              <span className="font-mono tabular-nums">{formatINR(order.total_amount)}</span>
            </div>
            <div className="flex justify-between text-slate-600 pt-1">
              <span>Paid Amount</span>
              <span className="font-mono tabular-nums">{formatINR(order.paid_amount)}</span>
            </div>
            {order.credit_amount > 0 && (
              <div className="flex justify-between text-amber-700 font-medium">
                <span>Credit / Balance Due</span>
                <span className="font-mono tabular-nums">{formatINR(order.credit_amount)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-8 pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4 text-[11px] text-slate-500">
          <p className="max-w-md leading-relaxed">
            {settings?.invoice_footer || 'Thank you for shopping at DHANAM STORES, A.Kurumbapalayam.'}
          </p>
          <div className="text-right shrink-0">
            <p className="font-medium text-slate-700">For {storeName}</p>
            <p className="mt-4 text-[10px] text-slate-400">Cashier: {order.created_by || 'Counter'}</p>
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
