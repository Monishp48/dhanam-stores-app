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
import {
  RefreshCw,
  ScanBarcode,
  PackagePlus,
  ArrowRight,
  BarChart3,
  Scale,
  ClipboardList,
  ClipboardCheck,
  Printer,
  Droplets,
  AlertTriangle,
  CreditCard,
} from 'lucide-react';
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

const CHART_COLORS = ['#174D35', '#39865A', '#D5A642', '#252B27', '#52796F', '#8C7A4B'];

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

  const activeSalesSeries: Array<{ label: string; sales: number; profit?: number; orders: number }> =
    salesGranularity === 'daily'
      ? (data?.charts.daily || []).map((d) => ({ label: d.date, sales: d.sales, profit: d.profit, orders: d.orders }))
      : salesGranularity === 'weekly'
      ? (data?.charts.weekly || []).map((w) => ({ label: w.week, sales: w.sales, orders: w.orders }))
      : (data?.charts.monthly || []).map((m) => ({ label: m.month, sales: m.sales, profit: m.profit, orders: m.orders }));

  const counterShortcuts: Array<{ key: NavKey; label: string; sub: string; icon: typeof ScanBarcode; count?: number }> = [
    { key: 'pos', label: 'POS Billing', sub: 'Barcode & thermal receipt', icon: ScanBarcode },
    { key: 'weight_calc', label: 'Weight Calculator', sub: 'Loose groceries & pricing', icon: Scale },
    { key: 'orders', label: 'Orders', sub: 'Packing & dispatch queue', icon: ClipboardList, count: k?.pending_orders },
    { key: 'verification', label: 'Order Verification', sub: 'UTR & cash handoff', icon: ClipboardCheck, count: k?.pending_payment_verifications },
    { key: 'print', label: 'Print Services', sub: 'Xerox & customer prints', icon: Printer, count: k?.pending_print_requests },
    { key: 'water', label: 'Water Supply', sub: '20L cans & empty returns', icon: Droplets },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header & Period Filter */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#E6E2D3]">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#39865A]">
            {isAdmin ? 'Store Control & Financials' : 'Counter Operations Cockpit'}
          </p>
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[#252B27] tracking-tight mt-0.5">
            {isAdmin ? 'Store Overview' : 'Front Counter & Dispatch'}
          </h1>
          <p className="text-xs text-[#5A635C] mt-0.5">
            DHANAM STORES · A.Kurumbapalayam · Live SQLite records (Asia/Kolkata)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#EFECE0] rounded-lg border border-[#E6E2D3]">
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
                  range === key ? 'bg-white text-[#174D35] shadow-xs font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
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
                className="h-8 px-2 text-xs rounded-lg border border-[#D8D3C2] bg-white font-mono"
                aria-label="Start date"
              />
              <span className="text-xs text-[#5A635C]">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-8 px-2 text-xs rounded-lg border border-[#D8D3C2] bg-white font-mono"
                aria-label="End date"
              />
            </div>
          )}

          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27] whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">{error}</div>
      )}

      {/* Staff Counter Mode Quick-Launch Strip (shows prominently for Counter Staff) */}
      {!isAdmin && (
        <section aria-label="Counter quick actions" className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-[#FAF8F0] border-b border-[#E6E2D3] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#252B27]">Counter Quick Launch</span>
            <span className="text-[11px] text-[#5A635C]">Single-tap station switch</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#E6E2D3]">
            {counterShortcuts.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onNavigate(item.key)}
                  className="p-3.5 text-left hover:bg-[#FAF8F0] transition-colors flex flex-col justify-between gap-2 group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Icon className="w-4 h-4 text-[#174D35]" />
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span className="font-mono text-[11px] font-bold text-amber-700">
                        {item.count}
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#252B27] group-hover:text-[#174D35]">
                      {item.label}
                    </p>
                    <p className="text-[11px] text-[#5A635C] truncate">{item.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Unified Architectural Financial Ticker Bar (Replaces 12-square-box KPI wall) */}
      <section
        aria-label="Key store financials"
        className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#E6E2D3]"
      >
        <div className="p-4 lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5A635C]">Today&apos;s Sales</p>
          {loading && !data ? (
            <div className="h-7 w-24 bg-[#EFECE0] rounded animate-pulse mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#252B27] mt-1">
              {formatINR(k?.today_sales)}
            </p>
          )}
          <p className="text-[11px] text-[#5A635C] mt-1">IST today · Cash {formatINR(k?.cash_payments)}</p>
        </div>

        <div className="p-4 lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5A635C]">Today&apos;s Profit</p>
          {loading && !data ? (
            <div className="h-7 w-24 bg-[#EFECE0] rounded animate-pulse mt-1.5" />
          ) : (
            <p
              className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1 ${
                (k?.today_profit ?? 0) < 0 ? 'text-red-700' : 'text-[#174D35]'
              }`}
            >
              {formatINR(k?.today_profit)}
            </p>
          )}
          <p className="text-[11px] text-[#5A635C] mt-1">Net after COGS &amp; expenses</p>
        </div>

        <div className="p-4 lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5A635C]">Period Revenue</p>
          {loading && !data ? (
            <div className="h-7 w-24 bg-[#EFECE0] rounded animate-pulse mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#252B27] mt-1">
              {formatINR(k?.total_revenue)}
            </p>
          )}
          <p className="text-[11px] text-[#5A635C] mt-1">
            {formatNumberIN(k?.completed_orders, 0)} completed · {formatNumberIN(k?.total_orders, 0)} total bills
          </p>
        </div>

        <div className="p-4 lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5A635C]">Orders &amp; Directory</p>
          {loading && !data ? (
            <div className="h-7 w-20 bg-[#EFECE0] rounded animate-pulse mt-1.5" />
          ) : (
            <p
              className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1 ${
                (k?.pending_orders ?? 0) > 0 ? 'text-amber-700' : 'text-[#252B27]'
              }`}
            >
              {formatNumberIN(k?.pending_orders, 0)} <span className="text-xs font-sans font-normal text-[#5A635C]">pending</span>
            </p>
          )}
          <p className="text-[11px] text-[#5A635C] mt-1">
            {formatNumberIN(k?.total_customers, 0)} registered &amp; ledger customers
          </p>
        </div>

        <div className="p-4 lg:p-5 col-span-2 lg:col-span-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5A635C]">Online &amp; Credit Due</p>
          {loading && !data ? (
            <div className="h-7 w-24 bg-[#EFECE0] rounded animate-pulse mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#252B27] mt-1">
              {formatINR(k?.online_payments)}
            </p>
          )}
          <p className={`text-[11px] mt-1 ${(k?.outstanding_credit ?? 0) > 0 ? 'text-amber-700 font-medium' : 'text-[#5A635C]'}`}>
            Credit ledger due: {formatINR(k?.outstanding_credit)}
          </p>
        </div>
      </section>

      {/* Hero Focal Split: Revenue/Profit Curve + Action Queue & Payment Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-white border border-[#E6E2D3] rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#252B27]">Sales &amp; Gross Profit Trend</h2>
              <p className="text-xs text-[#5A635C]">Completed &amp; active POS + online orders (excluding cancelled)</p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#FAF8F0] border border-[#E6E2D3] rounded-lg">
              {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSalesGranularity(g)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    salesGranularity === g ? 'bg-white text-[#174D35] shadow-xs font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {activeSalesSeries.length === 0 ? (
            <div className="flex-1 flex items-center justify-center min-h-[250px]">
              <EmptyState
                icon={<BarChart3 className="w-5 h-5" />}
                title="No sales transactions yet"
                description="Complete a bill in POS Billing or receive a customer order to populate real-time revenue charts."
                action={
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate('pos')}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium"
                    >
                      <ScanBarcode className="w-3.5 h-3.5" />
                      Open POS Billing
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onNavigate('products')}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-[#252B27] text-xs font-medium"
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
            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={activeSalesSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="dsSalesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#174D35" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#174D35" stopOpacity={0.01} />
                    </linearGradient>
                    <linearGradient id="dsProfitFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#39865A" stopOpacity={0.14} />
                      <stop offset="95%" stopColor="#39865A" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E2D3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5A635C' }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#5A635C' }} tickLine={false} axisLine={false} tickFormatter={(v) => `₹${v}`} />
                  <Tooltip
                    formatter={(val: any) => formatINR(Number(val))}
                    contentStyle={{ borderRadius: '8px', borderColor: '#E6E2D3', fontSize: '12px' }}
                  />
                  <Area type="monotone" dataKey="sales" name="Sales" stroke="#174D35" fill="url(#dsSalesFill)" strokeWidth={2.2} />
                  {salesGranularity !== 'weekly' && (
                    <Area type="monotone" dataKey="profit" name="Gross Profit" stroke="#39865A" fill="url(#dsProfitFill)" strokeWidth={1.6} />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Right Column: Action Queue + Payment Mix */}
        <div className="xl:col-span-4 bg-white border border-[#E6E2D3] rounded-xl flex flex-col divide-y divide-[#E6E2D3]">
          <div className="p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#252B27]">Store Action Queue</h2>
              <span className="text-[11px] text-[#5A635C]">Live status</span>
            </div>
            <div className="divide-y divide-[#EFECE0] text-xs">
              <button
                type="button"
                onClick={() => onNavigate('payments')}
                className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-[#174D35]"
              >
                <span className="inline-flex items-center gap-2 text-[#252B27]">
                  <CreditCard className="w-3.5 h-3.5 text-[#5A635C]" />
                  UTR &amp; Cash Verifications
                </span>
                <span className={`font-mono font-semibold inline-flex items-center gap-1 ${(k?.pending_payment_verifications ?? 0) > 0 ? 'text-amber-700' : 'text-[#5A635C]'}`}>
                  {formatNumberIN(k?.pending_payment_verifications, 0)}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('print')}
                className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-[#174D35]"
              >
                <span className="inline-flex items-center gap-2 text-[#252B27]">
                  <Printer className="w-3.5 h-3.5 text-[#5A635C]" />
                  Pending Print Requests
                </span>
                <span className={`font-mono font-semibold inline-flex items-center gap-1 ${(k?.pending_print_requests ?? 0) > 0 ? 'text-[#174D35]' : 'text-[#5A635C]'}`}>
                  {formatNumberIN(k?.pending_print_requests, 0)}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-[#174D35]"
              >
                <span className="inline-flex items-center gap-2 text-[#252B27]">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#5A635C]" />
                  Low / Out of Stock SKUs
                </span>
                <span className={`font-mono font-semibold inline-flex items-center gap-1 ${((k?.low_stock_products ?? 0) + (k?.out_of_stock_products ?? 0)) > 0 ? 'text-red-700' : 'text-[#5A635C]'}`}>
                  {formatNumberIN(k?.low_stock_products, 0)} low · {formatNumberIN(k?.out_of_stock_products, 0)} out
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
            </div>
          </div>

          <div className="p-5 flex-1 flex flex-col">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5A635C]">Payment Mix</h3>
            {(data?.charts.payment_analysis || []).length === 0 ? (
              <div className="flex-1 flex items-center justify-center min-h-[160px]">
                <EmptyState
                  title="No payments recorded"
                  description="Cash, Paytm/UPI, Razorpay, and credit totals appear after your first transaction."
                />
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between mt-2">
                <div className="h-[155px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data?.charts.payment_analysis}
                        dataKey="amount"
                        nameKey="method"
                        innerRadius={42}
                        outerRadius={66}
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
                <div className="space-y-1.5 pt-3 border-t border-[#EFECE0] text-xs">
                  {(data?.charts.payment_analysis || []).map((row, idx) => (
                    <div key={row.method} className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-[#5A635C]">
                        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
                        {row.method}
                      </span>
                      <span className="font-mono tabular-nums font-medium text-[#252B27]">{formatINR(row.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Secondary Charts Row: Best Selling Products & Category Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-5 flex flex-col">
          <h2 className="font-display text-sm font-bold text-[#252B27]">Best Selling Products</h2>
          <p className="text-xs text-[#5A635C] mb-4">Top items ranked by realized revenue</p>
          {(data?.charts.best_selling || []).length === 0 ? (
            <EmptyState title="No product sales yet" description="Sales volume per product will be ranked automatically." />
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.charts.best_selling} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E2D3" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#5A635C' }} tickFormatter={(v) => `₹${v}`} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: '#252B27' }} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="revenue" name="Revenue" fill="#174D35" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E6E2D3] rounded-xl p-5 flex flex-col">
          <h2 className="font-display text-sm font-bold text-[#252B27]">Category Sales</h2>
          <p className="text-xs text-[#5A635C] mb-4">Revenue split across store departments</p>
          {(data?.charts.category_sales || []).length === 0 ? (
            <EmptyState title="No category data yet" description="Record POS or online sales to view category share." />
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.charts.category_sales} margin={{ left: 0, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E2D3" vertical={false} />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#5A635C' }} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#5A635C' }} tickFormatter={(v) => `₹${v}`} tickLine={false} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="revenue" name="Revenue" fill="#39865A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Tables: Recent Orders & Low Stock Watchlist */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-white border border-[#E6E2D3] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#E6E2D3] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#252B27]">Recent Bills &amp; Orders</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-[#174D35] hover:underline"
            >
              View all orders
            </button>
          </div>
          {(data?.recent_orders || []).length === 0 ? (
            <EmptyState title="No orders yet" description="POS invoices and online customer orders will be listed here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF8F0] border-b border-[#E6E2D3] text-[#5A635C]">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Invoice</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-left font-medium">Channel</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-left font-medium">Payment</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE0]">
                  {(data?.recent_orders || []).map((o) => (
                    <tr key={o.id} className="hover:bg-[#FAF8F0]/70">
                      <td className="px-4 py-2.5 font-mono text-[#252B27] whitespace-nowrap">
                        <div>{o.invoice_number}</div>
                        <div className="text-[10px] text-[#5A635C] font-sans">{formatDateTimeIST(o.created_at)}</div>
                      </td>
                      <td className="px-4 py-2.5 text-[#252B27] truncate max-w-[160px]">{o.customer_name}</td>
                      <td className="px-4 py-2.5 text-[#5A635C] capitalize">{o.channel}</td>
                      <td className="px-4 py-2.5"><StatusText status={o.order_status} /></td>
                      <td className="px-4 py-2.5"><StatusText status={o.payment_status} /></td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-[#252B27]">
                        {formatINR(o.total_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="xl:col-span-4 bg-white border border-[#E6E2D3] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#E6E2D3] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#252B27]">Low &amp; Out of Stock</h2>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-[#174D35] hover:underline"
            >
              Manage stock
            </button>
          </div>
          {(data?.low_stock_list || []).length === 0 ? (
            <EmptyState title="No stock alerts" description="Products falling at or below their threshold will show here automatically." />
          ) : (
            <div className="divide-y divide-[#EFECE0]">
              {(data?.low_stock_list || []).map((p) => (
                <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[#252B27] truncate">{p.english_name}</p>
                    <p className="text-[11px] text-[#5A635C] truncate">
                      {p.category}{p.rack_number ? ` · Rack ${p.rack_number}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`font-mono tabular-nums font-semibold ${p.stock_quantity <= 0 ? 'text-red-700' : 'text-amber-700'}`}>
                      {formatNumberIN(p.stock_quantity, 2)} {p.unit}
                    </p>
                    <p className="text-[10px] text-[#5A635C]">Min {p.low_stock_threshold}</p>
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
