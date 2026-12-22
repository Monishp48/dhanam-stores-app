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

const CHART_COLORS = ['#B91C1C', '#16803C', '#D97706', '#252525', '#52796F', '#8C7A4B'];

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
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#E4E4E7]">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#16803C]">
            {isAdmin ? 'Store Control & Financials' : 'Counter Operations Cockpit'}
          </p>
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[#252525] tracking-tight mt-0.5">
            {isAdmin ? 'Store Overview' : 'Front Counter & Dispatch'}
          </h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            DHANAM STORES · A.Kurumbapalayam · Live SQLite records (Asia/Kolkata)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F4F4F5] rounded-lg border border-[#E4E4E7]">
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
                  range === key ? 'bg-white text-[#B91C1C] shadow-xs font-semibold' : 'text-[#71717A] hover:text-[#252525]'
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
                className="h-8 px-2 text-xs rounded-lg border border-[#D4D4D8] bg-white font-mono"
                aria-label="Start date"
              />
              <span className="text-xs text-[#71717A]">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-8 px-2 text-xs rounded-lg border border-[#D4D4D8] bg-white font-mono"
                aria-label="End date"
              />
            </div>
          )}

          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-xs font-medium text-[#252525] whitespace-nowrap"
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
        <section aria-label="Counter quick actions" className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-[#F7F7F8] border-b border-[#E4E4E7] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#252525]">Counter Quick Launch</span>
            <span className="text-[11px] text-[#71717A]">Single-tap station switch</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#E4E4E7]">
            {counterShortcuts.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onNavigate(item.key)}
                  className="p-3.5 text-left hover:bg-[#F7F7F8] transition-colors flex flex-col justify-between gap-2 group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Icon className="w-4 h-4 text-[#B91C1C]" />
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span className="font-mono text-[11px] font-bold text-amber-700">
                        {item.count}
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#252525] group-hover:text-[#B91C1C]">
                      {item.label}
                    </p>
                    <p className="text-[11px] text-[#71717A] truncate">{item.sub}</p>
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
        className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#E4E4E7]"
      >
        <div className="p-4 lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">Today&apos;s Sales</p>
          {loading && !data ? (
            <div className="h-7 w-24 bg-[#F4F4F5] rounded animate-pulse mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#252525] mt-1">
              {formatINR(k?.today_sales)}
            </p>
          )}
          <p className="text-[11px] text-[#71717A] mt-1">IST today · Cash {formatINR(k?.cash_payments)}</p>
        </div>

        <div className="p-4 lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">Today&apos;s Profit</p>
          {loading && !data ? (
            <div className="h-7 w-24 bg-[#F4F4F5] rounded animate-pulse mt-1.5" />
          ) : (
            <p
              className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1 ${
                (k?.today_profit ?? 0) < 0 ? 'text-red-700' : 'text-[#B91C1C]'
              }`}
            >
              {formatINR(k?.today_profit)}
            </p>
          )}
          <p className="text-[11px] text-[#71717A] mt-1">Net after COGS &amp; expenses</p>
        </div>

        <div className="p-4 lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">Period Revenue</p>
          {loading && !data ? (
            <div className="h-7 w-24 bg-[#F4F4F5] rounded animate-pulse mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#252525] mt-1">
              {formatINR(k?.total_revenue)}
            </p>
          )}
          <p className="text-[11px] text-[#71717A] mt-1">
            {formatNumberIN(k?.completed_orders, 0)} completed · {formatNumberIN(k?.total_orders, 0)} total bills
          </p>
        </div>

        <div className="p-4 lg:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">Orders &amp; Directory</p>
          {loading && !data ? (
            <div className="h-7 w-20 bg-[#F4F4F5] rounded animate-pulse mt-1.5" />
          ) : (
            <p
              className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-1 ${
                (k?.pending_orders ?? 0) > 0 ? 'text-amber-700' : 'text-[#252525]'
              }`}
            >
              {formatNumberIN(k?.pending_orders, 0)} <span className="text-xs font-sans font-normal text-[#71717A]">pending</span>
            </p>
          )}
          <p className="text-[11px] text-[#71717A] mt-1">
            {formatNumberIN(k?.total_customers, 0)} registered &amp; ledger customers
          </p>
        </div>

        <div className="p-4 lg:p-5 col-span-2 lg:col-span-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">Online &amp; Credit Due</p>
          {loading && !data ? (
            <div className="h-7 w-24 bg-[#F4F4F5] rounded animate-pulse mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#252525] mt-1">
              {formatINR(k?.online_payments)}
            </p>
          )}
          <p className={`text-[11px] mt-1 ${(k?.outstanding_credit ?? 0) > 0 ? 'text-amber-700 font-medium' : 'text-[#71717A]'}`}>
            Credit ledger due: {formatINR(k?.outstanding_credit)}
          </p>
        </div>
      </section>

      {/* Hero Focal Split: Revenue/Profit Curve + Action Queue & Payment Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-white border border-[#E4E4E7] rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#252525]">Sales &amp; Gross Profit Trend</h2>
              <p className="text-xs text-[#71717A]">Completed &amp; active POS + online orders (excluding cancelled)</p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#F7F7F8] border border-[#E4E4E7] rounded-lg">
              {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSalesGranularity(g)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    salesGranularity === g ? 'bg-white text-[#B91C1C] shadow-xs font-semibold' : 'text-[#71717A] hover:text-[#252525]'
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
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium"
                    >
                      <ScanBarcode className="w-3.5 h-3.5" />
                      Open POS Billing
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onNavigate('products')}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#F7F7F8] text-[#252525] text-xs font-medium"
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
                      <stop offset="5%" stopColor="#B91C1C" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#B91C1C" stopOpacity={0.01} />
                    </linearGradient>
                    <linearGradient id="dsProfitFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#16803C" stopOpacity={0.14} />
                      <stop offset="95%" stopColor="#16803C" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#71717A' }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#71717A' }} tickLine={false} axisLine={false} tickFormatter={(v) => `₹${v}`} />
                  <Tooltip
                    formatter={(val: any) => formatINR(Number(val))}
                    contentStyle={{ borderRadius: '8px', borderColor: '#E4E4E7', fontSize: '12px' }}
                  />
                  <Area type="monotone" dataKey="sales" name="Sales" stroke="#B91C1C" fill="url(#dsSalesFill)" strokeWidth={2.2} />
                  {salesGranularity !== 'weekly' && (
                    <Area type="monotone" dataKey="profit" name="Gross Profit" stroke="#16803C" fill="url(#dsProfitFill)" strokeWidth={1.6} />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Right Column: Action Queue + Payment Mix */}
        <div className="xl:col-span-4 bg-white border border-[#E4E4E7] rounded-xl flex flex-col divide-y divide-[#E4E4E7]">
          <div className="p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#252525]">Store Action Queue</h2>
              <span className="text-[11px] text-[#71717A]">Live status</span>
            </div>
            <div className="divide-y divide-[#F4F4F5] text-xs">
              <button
                type="button"
                onClick={() => onNavigate('payments')}
                className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-[#B91C1C]"
              >
                <span className="inline-flex items-center gap-2 text-[#252525]">
                  <CreditCard className="w-3.5 h-3.5 text-[#71717A]" />
                  UTR &amp; Cash Verifications
                </span>
                <span className={`font-mono font-semibold inline-flex items-center gap-1 ${(k?.pending_payment_verifications ?? 0) > 0 ? 'text-amber-700' : 'text-[#71717A]'}`}>
                  {formatNumberIN(k?.pending_payment_verifications, 0)}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('print')}
                className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-[#B91C1C]"
              >
                <span className="inline-flex items-center gap-2 text-[#252525]">
                  <Printer className="w-3.5 h-3.5 text-[#71717A]" />
                  Pending Print Requests
                </span>
                <span className={`font-mono font-semibold inline-flex items-center gap-1 ${(k?.pending_print_requests ?? 0) > 0 ? 'text-[#B91C1C]' : 'text-[#71717A]'}`}>
                  {formatNumberIN(k?.pending_print_requests, 0)}
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-[#B91C1C]"
              >
                <span className="inline-flex items-center gap-2 text-[#252525]">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#71717A]" />
                  Low / Out of Stock SKUs
                </span>
                <span className={`font-mono font-semibold inline-flex items-center gap-1 ${((k?.low_stock_products ?? 0) + (k?.out_of_stock_products ?? 0)) > 0 ? 'text-red-700' : 'text-[#71717A]'}`}>
                  {formatNumberIN(k?.low_stock_products, 0)} low · {formatNumberIN(k?.out_of_stock_products, 0)} out
                  <ArrowRight className="w-3 h-3" />
                </span>
              </button>
            </div>
          </div>

          <div className="p-5 flex-1 flex flex-col">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#71717A]">Payment Mix</h3>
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
                <div className="space-y-1.5 pt-3 border-t border-[#F4F4F5] text-xs">
                  {(data?.charts.payment_analysis || []).map((row, idx) => (
                    <div key={row.method} className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-[#71717A]">
                        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }} />
                        {row.method}
                      </span>
                      <span className="font-mono tabular-nums font-medium text-[#252525]">{formatINR(row.amount)}</span>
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
        <div className="bg-white border border-[#E4E4E7] rounded-xl p-5 flex flex-col">
          <h2 className="font-display text-sm font-bold text-[#252525]">Best Selling Products</h2>
          <p className="text-xs text-[#71717A] mb-4">Top items ranked by realized revenue</p>
          {(data?.charts.best_selling || []).length === 0 ? (
            <EmptyState title="No product sales yet" description="Sales volume per product will be ranked automatically." />
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.charts.best_selling} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#71717A' }} tickFormatter={(v) => `₹${v}`} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: '#252525' }} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="revenue" name="Revenue" fill="#B91C1C" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-5 flex flex-col">
          <h2 className="font-display text-sm font-bold text-[#252525]">Category Sales</h2>
          <p className="text-xs text-[#71717A] mb-4">Revenue split across store departments</p>
          {(data?.charts.category_sales || []).length === 0 ? (
            <EmptyState title="No category data yet" description="Record POS or online sales to view category share." />
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.charts.category_sales} margin={{ left: 0, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E4E7" vertical={false} />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#71717A' }} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#71717A' }} tickFormatter={(v) => `₹${v}`} tickLine={false} />
                  <Tooltip formatter={(val: any) => formatINR(Number(val))} />
                  <Bar dataKey="revenue" name="Revenue" fill="#16803C" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Tables: Recent Orders & Low Stock Watchlist */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-white border border-[#E4E4E7] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#252525]">Recent Bills &amp; Orders</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-[#B91C1C] hover:underline"
            >
              View all orders
            </button>
          </div>
          {(data?.recent_orders || []).length === 0 ? (
            <EmptyState title="No orders yet" description="POS invoices and online customer orders will be listed here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A]">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Invoice</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                    <th className="px-4 py-2.5 text-left font-medium">Channel</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-left font-medium">Payment</th>
                    <th className="px-4 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F4F5]">
                  {(data?.recent_orders || []).map((o) => (
                    <tr key={o.id} className="hover:bg-[#F7F7F8]/70">
                      <td className="px-4 py-2.5 font-mono text-[#252525] whitespace-nowrap">
                        <div>{o.invoice_number}</div>
                        <div className="text-[10px] text-[#71717A] font-sans">{formatDateTimeIST(o.created_at)}</div>
                      </td>
                      <td className="px-4 py-2.5 text-[#252525] truncate max-w-[160px]">{o.customer_name}</td>
                      <td className="px-4 py-2.5 text-[#71717A] capitalize">{o.channel}</td>
                      <td className="px-4 py-2.5"><StatusText status={o.order_status} /></td>
                      <td className="px-4 py-2.5"><StatusText status={o.payment_status} /></td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-[#252525]">
                        {formatINR(o.total_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="xl:col-span-4 bg-white border border-[#E4E4E7] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#252525]">Low &amp; Out of Stock</h2>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-[#B91C1C] hover:underline"
            >
              Manage stock
            </button>
          </div>
          {(data?.low_stock_list || []).length === 0 ? (
            <EmptyState title="No stock alerts" description="Products falling at or below their threshold will show here automatically." />
          ) : (
            <div className="divide-y divide-[#F4F4F5]">
              {(data?.low_stock_list || []).map((p) => (
                <div key={p.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-[#252525] truncate">{p.english_name}</p>
                    <p className="text-[11px] text-[#71717A] truncate">
                      {p.category}{p.rack_number ? ` · Rack ${p.rack_number}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className={`font-mono tabular-nums font-semibold ${p.stock_quantity <= 0 ? 'text-red-700' : 'text-amber-700'}`}>
                      {formatNumberIN(p.stock_quantity, 2)} {p.unit}
                    </p>
                    <p className="text-[10px] text-[#71717A]">Min {p.low_stock_threshold}</p>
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
