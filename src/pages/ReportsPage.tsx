import { useEffect, useState, type FormEvent } from 'react';
import { Download, Printer, Plus, Trash2, BarChart3, Send } from 'lucide-react';
import type { StoreSettings } from '../types';
import { apiFetch, exportToExcel, formatDateTimeIST, formatINR, formatNumberIN, todayIST } from '../lib/api';
import { ConfirmModal, EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';
import { PrintDispatchModal, type PrintDispatchRequest } from '../components/PrintDispatchModal';

type ReportTab =
  | 'pnl'
  | 'sales'
  | 'products'
  | 'categories'
  | 'inventory'
  | 'customers'
  | 'credit'
  | 'suppliers'
  | 'payments'
  | 'water'
  | 'deliveries'
  | 'prints';

const REPORT_TABS: Array<{ key: ReportTab; label: string }> = [
  { key: 'pnl', label: 'Profit & Loss' },
  { key: 'sales', label: 'Sales' },
  { key: 'products', label: 'Product Sales' },
  { key: 'categories', label: 'Category Sales' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'customers', label: 'Customer Ledger' },
  { key: 'credit', label: 'Credit Due' },
  { key: 'suppliers', label: 'Suppliers' },
  { key: 'payments', label: 'Payments' },
  { key: 'water', label: 'Water Supply' },
  { key: 'deliveries', label: 'Delivery' },
  { key: 'prints', label: 'Print Services' },
];

export function ReportsPage({
  canViewFinancials = true,
  canPrint = true,
  settings = null,
}: {
  canViewFinancials?: boolean;
  canPrint?: boolean;
  settings?: StoreSettings | null;
}) {
  const { notify } = useToast();
  const [tab, setTab] = useState<ReportTab>(canViewFinancials ? 'pnl' : 'sales');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayIST());
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [deleteExpTarget, setDeleteExpTarget] = useState<{ id: number; description: string } | null>(null);
  const [deletingExp, setDeletingExp] = useState(false);
  const [printRequest, setPrintRequest] = useState<PrintDispatchRequest | null>(null);

  const [expOpen, setExpOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    category: 'Electricity & Rent',
    description: '',
    amount: '',
    payment_method: 'cash',
    expense_date: todayIST(),
  });

  const load = async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (from) q.set('from', from);
      if (to) q.set('to', to);
      const res = await apiFetch(`/api/reports/full?${q.toString()}`);
      setData(res);
    } catch (err: any) {
      notify(err.message || 'Could not load reports.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [from, to]);

  const handleAddExpense = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/expenses', {
        method: 'POST',
        json: { ...expForm, amount: Number(expForm.amount) },
      });
      notify('Expense recorded & reflected in Profit & Loss.', 'success');
      setExpOpen(false);
      setExpForm({ category: 'Electricity & Rent', description: '', amount: '', payment_method: 'cash', expense_date: todayIST() });
      load();
    } catch (err: any) {
      notify(err.message || 'Could not save expense.', 'error');
    }
  };

  const handleDeleteExpense = async (id: number) => {
    setDeletingExp(true);
    try {
      await apiFetch(`/api/expenses/${id}`, { method: 'DELETE' });
      notify('Expense deleted.', 'info');
      setDeleteExpTarget(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Could not delete expense.', 'error');
    } finally {
      setDeletingExp(false);
    }
  };

  const handleExportExcel = () => {
    if (!data) return;
    const map: Record<ReportTab, { rows: any[]; name: string }> = {
      pnl: { rows: [data.pnl], name: 'profit-and-loss' },
      sales: { rows: data.orders, name: 'sales-orders' },
      products: { rows: data.product_sales, name: 'product-sales' },
      categories: { rows: data.category_sales, name: 'category-sales' },
      inventory: { rows: data.inventory, name: 'inventory-valuation' },
      customers: { rows: data.customers, name: 'customer-ledger' },
      credit: { rows: data.credit_outstanding, name: 'credit-outstanding' },
      suppliers: { rows: data.suppliers, name: 'supplier-ledger' },
      payments: { rows: data.payments, name: 'payment-history' },
      water: { rows: data.water, name: 'water-supply' },
      deliveries: { rows: data.deliveries, name: 'deliveries' },
      prints: { rows: data.prints, name: 'print-services' },
    };
    const chosen = map[tab];
    if (!chosen.rows || chosen.rows.length === 0) {
      notify('No rows to export for this report.', 'info');
      return;
    }
    exportToExcel(chosen.rows, chosen.name, `dhanam-${chosen.name}-${todayIST()}.xlsx`);
  };

  const pnl = data?.pnl;
  const hideFinancials = !canViewFinancials || Boolean(data?.financial_restricted);
  const visibleReportTabs = hideFinancials
    ? REPORT_TABS.filter((t) => t.key !== 'pnl')
    : REPORT_TABS;

  const handleCentralPrintReport = () => {
    if (!data) return;
    const label = REPORT_TABS.find((t) => t.key === tab)?.label || tab;
    const map: Record<ReportTab, any[]> = {
      pnl: data.pnl ? [data.pnl] : [],
      sales: data.orders || [],
      products: data.product_sales || [],
      categories: data.category_sales || [],
      inventory: data.inventory || [],
      customers: data.customers || [],
      credit: data.credit_outstanding || [],
      suppliers: data.suppliers || [],
      payments: data.payments || [],
      water: data.water || [],
      deliveries: data.deliveries || [],
      prints: data.prints || [],
    };
    const rows = map[tab] || [];
    const cols = rows.length > 0 ? Object.keys(rows[0]).slice(0, 8) : [];
    const tableHtml =
      rows.length === 0
        ? '<p>No records in selected date range.</p>'
        : `<table><thead><tr>${cols.map((c) => `<th>${c.replace(/_/g, ' ')}</th>`).join('')}</tr></thead><tbody>${rows
            .slice(0, 200)
            .map((r) => `<tr>${cols.map((c) => `<td>${String(r[c] ?? '—').replace(/</g, '&lt;')}</td>`).join('')}</tr>`)
            .join('')}</tbody></table>`;

    setPrintRequest({
      jobType: tab === 'inventory' ? 'inventory_report' : 'daily_sales_report',
      title: `${label} Report (${from || 'Start'} to ${to})`,
      sourceRef: tab,
      bodyHtml: `<div class="header"><div><h2>${(settings?.store_name || 'DHANAM STORES').replace(/</g, '&lt;')} — ${label} Report</h2><p class="muted">Period: ${from || 'Beginning'} to ${to}</p></div><div class="mono">${rows.length} row(s)</div></div>${tableHtml}`,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight">Reports &amp; Analytics</h1>
          <p className="text-xs text-[#5A635C] mt-0.5">
            {hideFinancials
              ? 'Operational sales, inventory, and service summaries (financial cost & profit restricted)'
              : 'Calculated directly from actual buying prices, selling prices, discounts, and recorded expenses'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 px-2.5 text-xs font-mono rounded-lg border border-[#E6E2D3] bg-white" aria-label="From date" />
          <span className="text-xs text-[#5A635C]">to</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 px-2.5 text-xs font-mono rounded-lg border border-[#E6E2D3] bg-white" aria-label="To date" />
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          {canPrint && (
            <>
              <button
                type="button"
                onClick={handleCentralPrintReport}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#D5A642]/50 bg-[#F5EDD6] hover:bg-[#EFECE0] text-[#174D35] text-xs font-medium"
              >
                <Send className="w-3.5 h-3.5" />
                Central Print / Agent
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
              >
                <Printer className="w-3.5 h-3.5" />
                Print / PDF
              </button>
            </>
          )}
        </div>
      </div>

      {/* Report Selector Bar */}
      <div className="flex items-center gap-1 p-1 bg-[#EFECE0] border border-[#E6E2D3] rounded-lg overflow-x-auto no-print">
        {visibleReportTabs.map((rt) => (
          <button
            key={rt.key}
            type="button"
            onClick={() => setTab(rt.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
              tab === rt.key ? 'bg-white text-[#174D35] font-semibold shadow-sm' : 'text-[#5A635C] hover:text-[#252B27]'
            }`}
          >
            {rt.label}
          </button>
        ))}
      </div>

      {/* Printable Report Header */}
      <div className="hidden print-only pb-3 border-b border-slate-300 mb-4">
        <h2 className="text-lg font-bold">DHANAM STORES — {REPORT_TABS.find((t) => t.key === tab)?.label} Report</h2>
        <p className="text-xs text-slate-600">
          A.Kurumbapalayam – 641655 · Period: {from || 'Beginning'} to {to}
        </p>
      </div>

      {loading && !data ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-xs text-slate-400">
          Calculating report from database...
        </div>
      ) : tab === 'pnl' && pnl && !hideFinancials ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Net Order Sales</p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">{formatINR(pnl.net_order_sales)}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Cost of Goods Sold</p>
              <p className="text-xl font-bold font-mono tabular-nums text-slate-700 mt-1">{formatINR(pnl.cogs)}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Operating Expenses</p>
              <p className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">{formatINR(pnl.total_expenses)}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Net Profit / Loss</p>
              <p className={`text-xl font-bold font-mono tabular-nums mt-1 ${pnl.net_profit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                {formatINR(pnl.net_profit)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h2 className="text-sm font-semibold text-slate-900 mb-3">Profit &amp; Loss Statement</h2>
              <div className="divide-y divide-slate-100 text-xs">
                {[
                  ['Gross Product / Combo Sales', pnl.gross_sales, 'text-slate-900'],
                  ['Less: Bill Discounts Given', -pnl.discounts, 'text-amber-700'],
                  ['Tax Collected', pnl.tax_collected, 'text-slate-600'],
                  ['Net Order Sales', pnl.net_order_sales, 'font-semibold text-slate-900'],
                  ['Less: Cost of Goods Sold (Buying Price)', -pnl.cogs, 'text-slate-700'],
                  ['Add: Dhanam Waters 20L Revenue', pnl.water_revenue, 'text-emerald-700'],
                  ['Add: Print / Xerox / Scan Revenue', pnl.print_revenue, 'text-emerald-700'],
                  ['Add: Money Transfer / Recharge Commission', pnl.utility_fees, 'text-emerald-700'],
                  ['Gross Profit', pnl.gross_profit, 'font-semibold text-slate-900'],
                  ['Less: Recorded Store Expenses', -pnl.total_expenses, 'text-red-700'],
                  ['Net Profit', pnl.net_profit, `font-bold text-sm ${pnl.net_profit >= 0 ? 'text-emerald-700' : 'text-red-700'}`],
                ].map(([label, val, cls]) => (
                  <div key={String(label)} className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-700">{String(label)}</span>
                    <span className={`font-mono tabular-nums ${String(cls)}`}>{formatINR(Number(val))}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Store Expenses ({data.expenses.length})</h2>
                <button
                  type="button"
                  onClick={() => setExpOpen(true)}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-medium no-print"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Expense
                </button>
              </div>
              {data.expenses.length === 0 ? (
                <EmptyState title="No expenses recorded" description="Add rent, electricity, ink refill, delivery fuel, or staff salary expenses for accurate net profit." />
              ) : (
                <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
                  {data.expenses.map((ex: any) => (
                    <div key={ex.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900">{ex.description}</p>
                        <p className="text-[11px] text-slate-500">{ex.category} · {ex.expense_date} · {ex.payment_method}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-semibold text-red-700">{formatINR(ex.amount)}</span>
                        <button
                          type="button"
                          onClick={() => setDeleteExpTarget({ id: ex.id, description: ex.description })}
                          className="p-1 text-slate-400 hover:text-red-700 no-print"
                          aria-label="Delete expense"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Generic Clean Data Tables for Each Report Tab */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {tab === 'sales' && renderTable(data.orders, ['Invoice', 'Date', 'Customer', 'Channel', 'Payment', 'Discount', 'Total'], (o) => [
            <span className="font-mono text-slate-900">{o.invoice_number}</span>,
            formatDateTimeIST(o.created_at),
            o.customer_name,
            <span className="capitalize">{o.channel}</span>,
            <StatusText status={o.payment_status} />,
            <span className="font-mono tabular-nums">{formatINR(o.discount_amount)}</span>,
            <span className="font-mono tabular-nums font-semibold">{formatINR(o.total_amount)}</span>,
          ])}
          {tab === 'products' &&
            renderTable(
              data.product_sales,
              hideFinancials
                ? ['Product', 'Category', 'Qty Sold', 'Revenue']
                : ['Product', 'Category', 'Qty Sold', 'Revenue', 'Cost', 'Profit'],
              (p) =>
                hideFinancials
                  ? [
                      <span className="font-medium text-slate-900">{p.name}</span>,
                      p.category,
                      <span className="font-mono tabular-nums">{formatNumberIN(p.quantity_sold, 2)} {p.unit}</span>,
                      <span className="font-mono tabular-nums">{formatINR(p.revenue)}</span>,
                    ]
                  : [
                      <span className="font-medium text-slate-900">{p.name}</span>,
                      p.category,
                      <span className="font-mono tabular-nums">{formatNumberIN(p.quantity_sold, 2)} {p.unit}</span>,
                      <span className="font-mono tabular-nums">{formatINR(p.revenue)}</span>,
                      <span className="font-mono tabular-nums text-slate-500">{formatINR(p.cost)}</span>,
                      <span className={`font-mono tabular-nums font-semibold ${p.profit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatINR(p.profit)}</span>,
                    ]
            )}
          {tab === 'categories' &&
            renderTable(
              data.category_sales,
              hideFinancials
                ? ['Category', 'Units Sold', 'Revenue']
                : ['Category', 'Units Sold', 'Revenue', 'Cost', 'Profit'],
              (c) =>
                hideFinancials
                  ? [
                      <span className="font-medium text-slate-900">{c.category}</span>,
                      <span className="font-mono tabular-nums">{formatNumberIN(c.items_sold, 2)}</span>,
                      <span className="font-mono tabular-nums">{formatINR(c.revenue)}</span>,
                    ]
                  : [
                      <span className="font-medium text-slate-900">{c.category}</span>,
                      <span className="font-mono tabular-nums">{formatNumberIN(c.items_sold, 2)}</span>,
                      <span className="font-mono tabular-nums">{formatINR(c.revenue)}</span>,
                      <span className="font-mono tabular-nums text-slate-500">{formatINR(c.cost)}</span>,
                      <span className="font-mono tabular-nums font-semibold text-emerald-700">{formatINR(c.profit)}</span>,
                    ]
            )}
          {tab === 'inventory' &&
            renderTable(
              data.inventory,
              hideFinancials
                ? ['Code', 'Product', 'Category', 'Stock', 'Retail Value', 'Expiry']
                : ['Code', 'Product', 'Category', 'Stock', 'Cost Value', 'Retail Value', 'Expiry'],
              (i) =>
                hideFinancials
                  ? [
                      <span className="font-mono text-slate-500">{i.product_code}</span>,
                      <span className="font-medium text-slate-900">{i.english_name}</span>,
                      i.category,
                      <span className="font-mono tabular-nums">{formatNumberIN(i.stock_quantity, 2)} {i.unit}</span>,
                      <span className="font-mono tabular-nums font-medium">{formatINR(i.stock_retail_value)}</span>,
                      <span className="font-mono text-slate-500">{i.expiry_date || '—'}</span>,
                    ]
                  : [
                      <span className="font-mono text-slate-500">{i.product_code}</span>,
                      <span className="font-medium text-slate-900">{i.english_name}</span>,
                      i.category,
                      <span className="font-mono tabular-nums">{formatNumberIN(i.stock_quantity, 2)} {i.unit}</span>,
                      <span className="font-mono tabular-nums">{formatINR(i.stock_cost_value)}</span>,
                      <span className="font-mono tabular-nums font-medium">{formatINR(i.stock_retail_value)}</span>,
                      <span className="font-mono text-slate-500">{i.expiry_date || '—'}</span>,
                    ]
            )}
          {(tab === 'customers' || tab === 'credit') &&
            renderTable(tab === 'customers' ? data.customers : data.credit_outstanding, ['Customer', 'Mobile', 'Tier', 'Grocery Credit Due', 'Water Balance Due', 'Empty Cans', 'Due Date'], (c) => [
              <span className="font-medium text-slate-900">{c.full_name}</span>,
              <span className="font-mono">{c.mobile || '—'}</span>,
              <span className="capitalize">{c.pricing_tier}</span>,
              <span className="font-mono tabular-nums text-amber-700 font-medium">{formatINR(c.outstanding_balance)}</span>,
              <span className="font-mono tabular-nums">{formatINR(c.water_balance)}</span>,
              <span className="font-mono tabular-nums">{c.water_pending_cans}</span>,
              <span className="font-mono text-slate-500">{c.credit_due_date || '—'}</span>,
            ])}
          {tab === 'suppliers' && renderTable(data.suppliers, ['Supplier', 'Mobile', 'GSTIN', 'Products Supplied', 'Outstanding Due'], (s) => [
            <span className="font-medium text-slate-900">{s.name}</span>,
            <span className="font-mono">{s.mobile || '—'}</span>,
            <span className="font-mono text-slate-500">{s.gstin || '—'}</span>,
            s.products_supplied || '—',
            <span className="font-mono tabular-nums font-semibold text-amber-700">{formatINR(s.outstanding_balance)}</span>,
          ])}
          {tab === 'payments' && renderTable(data.payments, ['Date', 'Ref', 'Source', 'Customer', 'Provider', 'Status', 'Amount'], (p) => [
            formatDateTimeIST(p.created_at),
            <span className="font-mono">{p.invoice_number || p.transaction_ref || `#${p.id}`}</span>,
            <span className="capitalize">{p.source_type}</span>,
            p.customer_name || '—',
            <span className="uppercase font-mono">{p.provider}</span>,
            <StatusText status={p.status} />,
            <span className="font-mono tabular-nums font-semibold">{formatINR(p.amount)}</span>,
          ])}
          {tab === 'water' && renderTable(data.water, ['Date', 'Customer', 'Delivered', 'Returned', 'Status', 'Total', 'Paid'], (w) => [
            formatDateTimeIST(w.created_at),
            w.customer_name,
            <span className="font-mono tabular-nums">{w.cans_delivered}</span>,
            <span className="font-mono tabular-nums">{w.empty_cans_returned}</span>,
            <StatusText status={w.status} />,
            <span className="font-mono tabular-nums">{formatINR(w.total_amount)}</span>,
            <span className="font-mono tabular-nums text-emerald-700">{formatINR(w.paid_amount)}</span>,
          ])}
          {tab === 'deliveries' && renderTable(data.deliveries, ['Invoice', 'Date', 'Customer', 'Address', 'Assigned To', 'Status', 'Total'], (d) => [
            <span className="font-mono">{d.invoice_number}</span>,
            formatDateTimeIST(d.created_at),
            d.customer_name,
            <span className="truncate max-w-[180px] block">{d.delivery_address}</span>,
            d.assigned_delivery_name || 'Unassigned',
            <StatusText status={d.order_status} />,
            <span className="font-mono tabular-nums font-medium">{formatINR(d.total_amount)}</span>,
          ])}
          {tab === 'prints' && renderTable(data.prints, ['Code', 'Date', 'Customer', 'Service', 'Pages × Copies', 'Status', 'Amount'], (pr) => [
            <span className="font-mono">{pr.request_code}</span>,
            formatDateTimeIST(pr.created_at),
            pr.customer_name,
            pr.service_type.replace('_', ' '),
            <span className="font-mono tabular-nums">{pr.page_count} × {pr.copies}</span>,
            <StatusText status={pr.status} />,
            <span className="font-mono tabular-nums font-medium">{formatINR(pr.total_amount)}</span>,
          ])}
        </div>
      )}

      {/* Add Expense Modal */}
      <Modal open={expOpen} onClose={() => setExpOpen(false)} title="Record Store Expense" size="sm">
        <form onSubmit={handleAddExpense} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
            <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white">
              <option>Electricity &amp; Rent</option>
              <option>Staff Wages</option>
              <option>Printer Ink &amp; A4 Paper</option>
              <option>Delivery Fuel &amp; Transport</option>
              <option>Packaging &amp; Covers</option>
              <option>Maintenance &amp; General</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
            <input required value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} placeholder="e.g., Canon GI-790 ink bottle set" className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Amount (₹) *</label>
              <input type="number" step="0.01" min="1" required value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input type="date" value={expForm.expense_date} onChange={(e) => setExpForm({ ...expForm, expense_date: e.target.value })} className="w-full h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setExpOpen(false)} className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27]">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium">Save Expense</button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteExpTarget)}
        onClose={() => setDeleteExpTarget(null)}
        onConfirm={() => {
          if (deleteExpTarget) handleDeleteExpense(deleteExpTarget.id);
        }}
        title="Delete Expense Entry"
        message={
          deleteExpTarget
            ? `Remove expense "${deleteExpTarget.description}"? Profit & Loss calculations will recalculate immediately.`
            : ''
        }
        confirmLabel="Delete Expense"
        tone="danger"
        busy={deletingExp}
      />

      <PrintDispatchModal
        open={Boolean(printRequest)}
        onClose={() => setPrintRequest(null)}
        request={printRequest}
        settings={settings}
      />
    </div>
  );
}

function renderTable(rows: any[], headers: string[], mapRow: (row: any) => any[]) {
  if (!rows || rows.length === 0) {
    return (
      <EmptyState
        icon={<BarChart3 className="w-5 h-5" />}
        title="No records for this date range"
        description="Expand your date filter or record transactions to populate this report."
      />
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="bg-[#FAF8F0] border-b border-[#E6E2D3] text-[#5A635C]">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-4 py-2.5 text-left font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#EFECE0]">
          {rows.map((r, idx) => (
            <tr key={r.id ?? idx} className="hover:bg-[#FAF8F0]/70">
              {mapRow(r).map((cell, ci) => (
                <td key={ci} className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
