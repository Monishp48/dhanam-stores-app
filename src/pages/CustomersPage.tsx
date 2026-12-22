import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Search, BookOpen, Printer, Users } from 'lucide-react';
import type { CustomerRecord, LedgerEntry, PricingTier } from '../types';
import { apiFetch, formatDateTimeIST, formatINR } from '../lib/api';
import { EmptyState, Modal, useToast } from '../components/UiPrimitives';

export function CustomersPage() {
  const { notify } = useToast();
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    full_name: '',
    mobile: '',
    email: '',
    address: '',
    pricing_tier: 'retail' as PricingTier,
    special_discount_pct: '0',
    opening_balance: '0',
    credit_due_date: '',
    notes: '',
  });

  // Ledger Drawer / Modal
  const [activeCustomer, setActiveCustomer] = useState<CustomerRecord | null>(null);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [custOrders, setCustOrders] = useState<any[]>([]);
  const [entryType, setEntryType] = useState<'credit_payment' | 'credit_charge' | 'water_payment' | 'adjustment'>('credit_payment');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryMethod, setEntryMethod] = useState('cash');
  const [entryRef, setEntryRef] = useState('');
  const [entryDue, setEntryDue] = useState('');
  const [entryNotes, setEntryNotes] = useState('');

  const loadCustomers = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ customers: CustomerRecord[] }>('/api/customers');
      setCustomers(res.customers || []);
    } catch (err: any) {
      notify(err.message || 'Could not load customers.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, []);

  const openLedger = async (c: CustomerRecord) => {
    setActiveCustomer(c);
    try {
      const res = await apiFetch<{ customer: CustomerRecord; entries: LedgerEntry[]; orders: any[] }>(
        `/api/customers/${c.id}/ledger`
      );
      setActiveCustomer(res.customer);
      setLedgerEntries(res.entries || []);
      setCustOrders(res.orders || []);
    } catch (err: any) {
      notify(err.message || 'Could not load ledger.', 'error');
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/customers', {
        method: 'POST',
        json: {
          ...form,
          special_discount_pct: Number(form.special_discount_pct || 0),
          opening_balance: Number(form.opening_balance || 0),
          credit_due_date: form.credit_due_date || null,
        },
      });
      notify(`Customer "${form.full_name}" added.`, 'success');
      setAddOpen(false);
      setForm({
        full_name: '',
        mobile: '',
        email: '',
        address: '',
        pricing_tier: 'retail',
        special_discount_pct: '0',
        opening_balance: '0',
        credit_due_date: '',
        notes: '',
      });
      loadCustomers();
    } catch (err: any) {
      notify(err.message || 'Could not add customer.', 'error');
    }
  };

  const handleAddLedgerEntry = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeCustomer) return;
    try {
      await apiFetch(`/api/customers/${activeCustomer.id}/ledger`, {
        method: 'POST',
        json: {
          entry_type: entryType,
          amount: Number(entryAmount),
          payment_method: entryMethod,
          reference_no: entryRef,
          due_date: entryDue || null,
          notes: entryNotes,
        },
      });
      notify('Ledger entry recorded with timestamp.', 'success');
      setEntryAmount('');
      setEntryRef('');
      setEntryNotes('');
      await openLedger(activeCustomer);
      await loadCustomers();
    } catch (err: any) {
      notify(err.message || 'Failed to record ledger entry.', 'error');
    }
  };

  const filtered = customers.filter(
    (c) =>
      c.full_name.toLowerCase().includes(search.toLowerCase()) ||
      (c.mobile || '').includes(search) ||
      (c.email || '').toLowerCase().includes(search.toLowerCase())
  );

  const totalCredit = customers.reduce((s, c) => s + Number(c.outstanding_balance || 0), 0);
  const totalWaterDue = customers.reduce((s, c) => s + Number(c.water_balance || 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252525] tracking-tight">Customers &amp; Credit Ledger</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            {customers.length} customers · Grocery credit due {formatINR(totalCredit)} · Water balance due {formatINR(totalWaterDue)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Customer
        </button>
      </div>

      <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#E4E4E7]">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, mobile, or email..."
              className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-[#E4E4E7] bg-[#F7F7F8] focus:bg-white focus:border-[#B91C1C] focus:outline-none"
            />
          </div>
        </div>

        {!loading && filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="w-5 h-5" />}
            title="No customers recorded yet"
            description="Walk-in credit customers, wholesale buyers, and registered online shoppers will appear here with complete ledger statements."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F7F7F8] border-b border-[#E4E4E7] text-[#71717A]">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Customer</th>
                  <th className="px-4 py-2.5 text-left font-medium">Mobile / Address</th>
                  <th className="px-4 py-2.5 text-left font-medium">Pricing Tier</th>
                  <th className="px-4 py-2.5 text-right font-medium">Store Credit Due</th>
                  <th className="px-4 py-2.5 text-right font-medium">Water Cans / Due</th>
                  <th className="px-4 py-2.5 text-left font-medium">Due Date</th>
                  <th className="px-4 py-2.5 text-right font-medium">Ledger</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4F4F5]">
                {filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-slate-900">{c.full_name}</p>
                      {c.email && <p className="text-[11px] text-slate-400">{c.email}</p>}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-mono text-slate-700">{c.mobile || '—'}</p>
                      <p className="text-[11px] text-slate-400 truncate max-w-[200px]">{c.address || '—'}</p>
                    </td>
                    <td className="px-4 py-2.5 capitalize text-slate-600">
                      {c.pricing_tier}
                      {c.pricing_tier === 'special' && c.special_discount_pct > 0 ? ` (${c.special_discount_pct}% off)` : ''}
                    </td>
                    <td className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${c.outstanding_balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {formatINR(c.outstanding_balance)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      <div>{c.water_pending_cans} empty can(s)</div>
                      {c.water_balance > 0 && <div className="text-[11px] text-amber-700">{formatINR(c.water_balance)}</div>}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{c.credit_due_date || '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openLedger(c)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium"
                      >
                        <BookOpen className="w-3 h-3" />
                        Statement
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Customer Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Customer & Credit Account" size="md">
        <form onSubmit={handleCreate} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name *</label>
              <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number</label>
              <input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pricing Tier</label>
              <select value={form.pricing_tier} onChange={(e) => setForm({ ...form, pricing_tier: e.target.value as PricingTier })} className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white">
                <option value="retail">Retail</option>
                <option value="wholesale">Wholesale</option>
                <option value="special">Special Customer</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Special Discount (%)</label>
              <input type="number" min="0" max="50" step="0.5" value={form.special_discount_pct} onChange={(e) => setForm({ ...form, special_discount_pct: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Previous / Opening Balance (₹)</label>
              <input type="number" min="0" step="0.01" value={form.opening_balance} onChange={(e) => setForm({ ...form, opening_balance: e.target.value })} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Credit Due Date</label>
              <input type="date" value={form.credit_due_date} onChange={(e) => setForm({ ...form, credit_due_date: e.target.value })} className="w-full h-9 px-3 text-xs font-mono rounded-lg border border-slate-300" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 resize-none" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="h-9 px-3.5 rounded-lg border border-[#E4E4E7] text-xs font-medium text-[#252525]">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium">Save Customer</button>
          </div>
        </form>
      </Modal>

      {/* Customer Statement & Ledger Entry Modal */}
      <Modal
        open={Boolean(activeCustomer)}
        onClose={() => setActiveCustomer(null)}
        title={activeCustomer ? `Ledger Statement · ${activeCustomer.full_name}` : 'Ledger'}
        subtitle={activeCustomer ? `${activeCustomer.mobile || 'No mobile'} · Tier: ${activeCustomer.pricing_tier}` : ''}
        size="xl"
        footer={
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Statement
          </button>
        }
      >
        {activeCustomer && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                <p className="text-[11px] text-slate-500">Store Credit Due</p>
                <p className="text-lg font-bold font-mono text-amber-700">{formatINR(activeCustomer.outstanding_balance)}</p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                <p className="text-[11px] text-slate-500">Water Balance Due</p>
                <p className="text-lg font-bold font-mono text-slate-900">{formatINR(activeCustomer.water_balance)}</p>
              </div>
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                <p className="text-[11px] text-slate-500">Pending Empty 20L Cans</p>
                <p className="text-lg font-bold font-mono text-slate-900">{activeCustomer.water_pending_cans}</p>
              </div>
            </div>

            {/* Record Credit / Payment Form */}
            <form onSubmit={handleAddLedgerEntry} className="p-4 rounded-lg border border-slate-200 bg-white space-y-3">
              <p className="text-xs font-semibold text-slate-900">Record Timestamped Ledger Transaction</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <select value={entryType} onChange={(e) => setEntryType(e.target.value as any)} className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white">
                  <option value="credit_payment">Receive Credit Payment</option>
                  <option value="credit_charge">Add Credit Charge</option>
                  <option value="water_payment">Receive Water Payment</option>
                  <option value="adjustment">Balance Adjustment (-)</option>
                </select>
                <input type="number" step="0.01" min="0.01" required value={entryAmount} onChange={(e) => setEntryAmount(e.target.value)} placeholder="Amount ₹" className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300" />
                <select value={entryMethod} onChange={(e) => setEntryMethod(e.target.value)} className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white">
                  <option value="cash">Cash</option>
                  <option value="paytm">Paytm / UPI</option>
                  <option value="bank">Bank Transfer</option>
                </select>
                <input value={entryRef} onChange={(e) => setEntryRef(e.target.value)} placeholder="Reference / UTR" className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300" />
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <input value={entryNotes} onChange={(e) => setEntryNotes(e.target.value)} placeholder="Notes (optional)" className="flex-1 min-w-[200px] h-9 px-2.5 text-xs rounded-lg border border-slate-300" />
                <input type="date" value={entryDue} onChange={(e) => setEntryDue(e.target.value)} className="h-9 px-2.5 text-xs font-mono rounded-lg border border-slate-300" title="Update due date" />
                <button type="submit" className="h-9 px-4 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-medium whitespace-nowrap">
                  Post Entry
                </button>
              </div>
            </form>

            {/* Statement Table */}
            <div>
              <h3 className="text-xs font-semibold text-slate-900 mb-2">Transaction History ({ledgerEntries.length})</h3>
              {ledgerEntries.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center border border-slate-200 rounded-lg">No ledger entries posted yet.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-x-auto max-h-64">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left">Timestamp</th>
                        <th className="px-3 py-2 text-left">Type</th>
                        <th className="px-3 py-2 text-left">Ref / Method</th>
                        <th className="px-3 py-2 text-left">Notes</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2 text-right">Balance After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ledgerEntries.map((le) => {
                        const isCreditAdd = le.entry_type === 'credit_charge' || le.entry_type === 'water_charge';
                        return (
                          <tr key={le.id}>
                            <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{formatDateTimeIST(le.created_at)}</td>
                            <td className="px-3 py-2 capitalize text-slate-800 whitespace-nowrap">{le.entry_type.replace('_', ' ')}</td>
                            <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">{le.reference_no} · {le.payment_method}</td>
                            <td className="px-3 py-2 text-slate-600">{le.notes || '—'}</td>
                            <td className={`px-3 py-2 text-right font-mono tabular-nums font-medium ${isCreditAdd ? 'text-amber-700' : 'text-emerald-700'}`}>
                              {isCreditAdd ? '+' : '-'}{formatINR(le.amount)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900">{formatINR(le.balance_after)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {custOrders.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-900 mb-2">Recent Invoices ({custOrders.length})</h3>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-40 overflow-y-auto text-xs">
                  {custOrders.map((co) => (
                    <div key={co.id} className="px-3 py-2 flex items-center justify-between">
                      <span className="font-mono text-slate-800">{co.invoice_number} · <span className="text-slate-400 font-sans">{formatDateTimeIST(co.created_at)}</span></span>
                      <span className="font-mono tabular-nums font-medium">{formatINR(co.total_amount)} ({co.payment_status})</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
