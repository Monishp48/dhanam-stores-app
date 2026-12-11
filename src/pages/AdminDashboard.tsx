import { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { RefreshCw, ScanBarcode, PackagePlus, ArrowRight, BarChart3 } from 'lucide-react';
import { apiFetch, formatDateTimeIST, formatINR, formatNumberIN } from '../lib/api';
import { EmptyState, StatusText } from '../components/UiPrimitives';
import type { NavKey } from '../components/LayoutShell';

interface DashboardData {
  kpis: {
    today_sales: number;
    today_profit: number;
    total_revenue: number;
    total_orders: number;
    pending_orders: number;
    completed_orders: number;
    total_customers: number;
    low_stock_products: number;
    out_of_stock_products: number;
    cash_payments: number;
    online_payments: number;
    outstanding_credit: number;
    pending_print_requests: number;
    pending_payment_verifications: number;
  };
  charts: {
    daily: Array<{ date: string; sales: number; profit: number; orders: number }>;
    weekly: Array<{ week: string; sales: number; orders: number }>;
    monthly: Array<{ month: string; sales: number; profit: number; orders: number }>;
    best_selling: Array<{ name: string; quantity: number; revenue: number; profit: number }>;
    category_sales: Array<{ category: string; revenue: number; quantity: number }>;
    payment_analysis: Array<{ method: string; amount: number; count: number }>;
  };
  recent_orders: any[];
  low_stock_list: any[];
}

const CHART_COLORS = ['#5B21B6', '#0f172a', '#EA580C', '#0284c7', '#7c3aed', '#64748b'];

export function AdminDashboard({
  onNavigate,
  isAdmin,
}: {
  onNavigate: (nav: NavKey) => void;
  isAdmin: boolean;
}) {
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'all' | 'custom'>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [salesGranularity, setSalesGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const q = new URLSearchParams({ range });
      if (range === 'custom' && customFrom) {
        q.set('from', customFrom);
        if (customTo) q.set('to', customTo);
      }
      const res = await apiFetch<DashboardData>(`/api/dashboard?${q.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Could not load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (range !== 'custom' || customFrom) load();
  }, [range, customFrom, customTo]);

  const k = data?.kpis;
  const kpiCards = [
    { label: "Today's Sales", value: formatINR(k?.today_sales), note: 'IST today' },
    { label: "Today's Profit", value: formatINR(k?.today_profit), note: 'After cost & expenses', tone: (k?.today_profit ?? 0) < 0 ? 'text-red-700' : 'text-emerald-700' },
    { label: 'Total Revenue', value: formatINR(k?.total_revenue), note: 'Selected period' },
    { label: 'Total Orders', value: formatNumberIN(k?.total_orders, 0), note: 'POS + Online' },
    { label: 'Pending Orders', value: formatNumberIN(k?.pending_orders, 0), note: 'In progress', tone: (k?.pending_orders ?? 0) > 0 ? 'text-amber-700' : undefined },
    { label: 'Completed Orders', value: formatNumberIN(k?.completed_orders, 0), note: 'Delivered / billed' },
    { label: 'Total Customers', value: formatNumberIN(k?.total_customers, 0), note: 'Directory + ledger' },
    { label: 'Low Stock Products', value: formatNumberIN(k?.low_stock_products, 0), note: 'At or below threshold', tone: (k?.low_stock_products ?? 0) > 0 ? 'text-amber-700' : undefined },
    { label: 'Out of Stock', value: formatNumberIN(k?.out_of_stock_products, 0), note: 'Requires restock', tone: (k?.out_of_stock_products ?? 0) > 0 ? 'text-red-700' : undefined },
    { label: 'Cash Payments', value: formatINR(k?.cash_payments), note: 'Verified cash' },
    { label: 'Online Payments', value: formatINR(k?.online_payments), note: 'Paytm / UPI / Razorpay' },
    { label: 'Outstanding Credit', value: formatINR(k?.outstanding_credit), note: 'Grocery + water due', tone: (k?.outstanding_credit ?? 0) > 0 ? 'text-amber-700' : undefined },
  ];

  const activeSalesSeries: Array<{ label: string; sales: number; profit?: number; orders: number }> =
    salesGranularity === 'daily'
      ? (data?.charts.daily || []).map((d) => ({ label: d.date, sales: d.sales, profit: d.profit, orders: d.orders }))
      : salesGranularity === 'weekly'
      ? (data?.charts.weekly || []).map((w) => ({ label: w.week, sales: w.sales, orders: w.orders }))
      : (data?.charts.monthly || []).map((m) => ({ label: m.month, sales: m.sales, profit: m.profit, orders: m.orders }));

  return (
    <div className="space-y-6">
      {/* Page Header & Date Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 tracking-tight">Store Overview</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live database metrics for DHANAM STORES · A.Kurumbapalayam (Asia/Kolkata)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80">
            {(
              [
                ['today', 'Today'],
                ['7d', '7 Days'],
                ['30d', '30 Days'],
                ['all', 'All Time'],
                ['custom', 'Custom'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setRange(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  range === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-8 px-2 text-xs rounded-lg border border-slate-300 bg-white font-mono"
                aria-label="Start date"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-8 px-2 text-xs rounded-lg border border-slate-300 bg-white font-mono"
                aria-label="End date"
              />
            </div>
          )}

          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">{error}</div>
      )}

      {/* Actionable Pending Queue Strip (only shows when there are real pending items) */}
      {k && (k.pending_print_requests > 0 || k.pending_payment_verifications > 0) && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-slate-700">
            {k.pending_payment_verifications > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('payments')}
                className="inline-flex items-center gap-1.5 font-medium text-amber-700 hover:underline"
              >
                {k.pending_payment_verifications} payment{k.pending_payment_verifications > 1 ? 's' : ''} awaiting verification
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {k.pending_print_requests > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('print')}
                className="inline-flex items-center gap-1.5 font-medium text-[#5B21B6] hover:underline"
              >
                {k.pending_print_requests} print request{k.pending_print_requests > 1 ? 's' : ''} pending manual approval
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="text-slate-400">Calculated from live records</span>
        </div>
      )}

      {/* 12 Equal-Height KPI Cards (4x3 grid on desktop) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between min-h-[96px]"
          >
            <p className="text-xs font-medium text-slate-500 truncate">{card.label}</p>
            {loading && !data ? (
              <div className="h-7 w-24 bg-slate-100 rounded animate-pulse my-1" />
            ) : (
              <p className={`text-xl font-bold font-mono tabular-nums tracking-tight mt-1 ${card.tone || 'text-slate-900'}`}>
                {card.value}
              </p>
            )}
            <p className="text-[11px] text-slate-400 mt-1">{card.note}</p>
          </div>
        ))}
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
        {/* Sales Trend (Daily / Weekly / Monthly) */}
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Sales Performance</h2>
              <p className="text-xs text-slate-500">Actual completed &amp; active bills (excluding cancelled)</p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSalesGranularity(g)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    salesGranularity === g ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {activeSalesSeries.length === 0 ? (
            <div className="flex-1 flex items-center justify-center min-h-[240px]">
              <EmptyState
                icon={<BarChart3 className="w-5 h-5" />}
                title="No sales transactions yet"
                description="Complete a bill in POS Billing or receive a customer order to populate real-time daily, weekly, and monthly revenue charts."
                action={
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate('pos')}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-medium"
                    >
                      <ScanBarcode className="w-3.5 h-3.5" />
                      Open POS Billing
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onNavigate('products')}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        Add Products
                      </button>
                    )}
                  </div>
                }
              />
            </div>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activeSalesSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} tickFormatter={(v) => `₹${v}`} />
                  <Tooltip
                    formatter={(val: any) => formatINR(Number(val))}
                    contentStyle={{ borderRadius: '8px', borderColor: '#e2e8f0', fontSize: '12px' }}
                  />
                  <Area type="monotone" dataKey="sales" name="Sales" stroke="#5B21B6" fill="#5B21B6" fillOpacity={0.14} strokeWidth={2} />
                  {salesGranularity !== 'weekly' && (
                    <Area type="monotone" dataKey="profit" name="Gross Profit" stroke="#0f172a" fill="#0f172a" fillOpacity={0.05} strokeWidth={1.5} />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Payment Analysis */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900">Payment Analysis</h2>
          <p className="text-xs text-slate-500 mb-4">Verified collections &amp; credit due</p>
          {(data?.charts.payment_analysis || []).length === 0 ? (
            <div className="flex-1 flex items-center justify-center min-h-[240px]">
              <EmptyState
                title="No payments recorded"
                description="Cash, Paytm/UPI, Razorpay, and credit breakdown will appear after your first transaction."
              />
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between">
              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data?.charts.payment_analysis}
                      dataKey="amount"
                      nameKey="method"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={2}
                    >
                      {(data?.charts.payment_analysis || []).map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 pt-3 border-t border-slate-100 text-xs">
                {(data?.charts.payment_analysis || []).map((row, idx) => (
                  <div key={row.method} className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-slate-600">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
                      {row.method}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900">{formatINR(row.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Secondary Charts Row: Best Selling Products & Category Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900">Best Selling Products</h2>
          <p className="text-xs text-slate-500 mb-4">Top items by actual revenue</p>
          {(data?.charts.best_selling || []).length === 0 ? (
            <EmptyState title="No product sales yet" description="Sales volume per product will be ranked automatically." />
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.charts.best_selling} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => `₹${v}`} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: '#334155' }} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="revenue" name="Revenue" fill="#5B21B6" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900">Category Sales</h2>
          <p className="text-xs text-slate-500 mb-4">Revenue split across store categories</p>
          {(data?.charts.category_sales || []).length === 0 ? (
            <EmptyState title="No category data yet" description="Add products across categories and record bills to view category share." />
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.charts.category_sales} margin={{ left: 0, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => `₹${v}`} tickLine={false} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="revenue" name="Revenue" fill="#0f172a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Tables: Recent Orders & Low Stock Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Recent Bills &amp; Orders</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-[#5B21B6] hover:underline"
            >
              View all
            </button>
          </div>
          {(data?.recent_orders || []).length === 0 ? (
            <EmptyState title="No orders yet" description="POS invoices and online customer orders will be listed here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Invoice</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-left font-medium">Channel</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-left font-medium">Payment</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.recent_orders || []).map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-slate-900 whitespace-nowrap">
                        <div>{o.invoice_number}</div>
                        <div className="text-[10px] text-slate-400 font-sans">{formatDateTimeIST(o.created_at)}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 truncate max-w-[160px]">{o.customer_name}</td>
                      <td className="px-4 py-2.5 text-slate-500 capitalize">{o.channel}</td>
                      <td className="px-4 py-2.5"><StatusText status={o.order_status} /></td>
                      <td className="px-4 py-2.5"><StatusText status={o.payment_status} /></td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatINR(o.total_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Low &amp; Out of Stock</h2>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-[#5B21B6] hover:underline"
            >
              Manage stock
            </button>
          </div>
          {(data?.low_stock_list || []).length === 0 ? (
            <EmptyState title="No stock alerts" description="Products falling at or below their threshold will show here automatically." />
          ) : (
            <div className="divide-y divide-slate-100">
              {(data?.low_stock_list || []).map((p) => (
                <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{p.english_name}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {p.category}{p.rack_number ? ` · Rack ${p.rack_number}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`font-mono tabular-nums font-semibold ${p.stock_quantity <= 0 ? 'text-red-700' : 'text-amber-700'}`}>
                      {formatNumberIN(p.stock_quantity, 2)} {p.unit}
                    </p>
                    <p className="text-[10px] text-slate-400">Min {p.low_stock_threshold}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
