import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  UserPlus,
  ShieldCheck,
  Edit3,
  Trash2,
  History,
  KeyRound,
  Search,
  Truck,
  MapPin,
  RefreshCw,
  CheckSquare,
  Square,
  Copy,
  UserCheck,
} from 'lucide-react';
import {
  DEFAULT_DELIVERY_PERMISSIONS,
  DEFAULT_STAFF_PERMISSIONS,
  DELIVERY_PERMISSION_LABELS,
  FULL_ADMIN_PERMISSIONS,
  STAFF_PERMISSION_LABELS,
  type AccountStatus,
  type AuditLog,
  type AuthUser,
  type DeliveryPermissions,
  type OrderRecord,
  type StaffPermissions,
  type StoreSettings,
} from '../types';
import { apiFetch, formatDateTimeIST, formatINR } from '../lib/api';
import { ConfirmModal, EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';

interface StaffManagementPageProps {
  embedded?: boolean;
  settings?: StoreSettings | null;
}

type RoleFilter = 'all' | 'staff' | 'delivery' | 'admin';

const PERMISSION_GROUPS: Array<{ title: string; keys: Array<keyof StaffPermissions> }> = [
  {
    title: 'POS & Billing',
    keys: ['pos', 'createBills', 'applyDiscounts', 'cancelBills', 'productSearch', 'barcodeBilling'],
  },
  {
    title: 'Products & Inventory',
    keys: ['inventoryView', 'inventoryEdit', 'manageProducts', 'generateBarcodes'],
  },
  {
    title: 'Printing & Counter Services',
    keys: ['printInvoicesLabels', 'managePrintJobs', 'printServices', 'xerox', 'scanning'],
  },
  {
    title: 'Customers, Orders & Delivery',
    keys: ['customerRecords', 'viewCustomerAddresses', 'orderManagement', 'manageDeliveryAssignments'],
  },
  {
    title: 'Payments, Finance & Admin',
    keys: ['viewPayments', 'paymentEntry', 'manageCreditLedger', 'financialAccess', 'reportAccess', 'accessSettings'],
  },
];

function presetPermissions(preset: 'cashier' | 'inventory' | 'print' | 'manager' | 'clear'): StaffPermissions {
  const blank: StaffPermissions = {
    pos: false,
    createBills: false,
    applyDiscounts: false,
    cancelBills: false,
    productSearch: false,
    barcodeBilling: false,
    inventoryView: false,
    inventoryEdit: false,
    manageProducts: false,
    generateBarcodes: false,
    printInvoicesLabels: false,
    managePrintJobs: false,
    printServices: false,
    xerox: false,
    scanning: false,
    customerRecords: false,
    viewCustomerAddresses: false,
    orderManagement: false,
    manageDeliveryAssignments: false,
    viewPayments: false,
    paymentEntry: false,
    manageCreditLedger: false,
    financialAccess: false,
    reportAccess: false,
    accessSettings: false,
  };
  if (preset === 'clear') return blank;
  if (preset === 'manager') return { ...FULL_ADMIN_PERMISSIONS, accessSettings: false };
  if (preset === 'cashier') {
    return {
      ...blank,
      pos: true,
      createBills: true,
      productSearch: true,
      barcodeBilling: true,
      printInvoicesLabels: true,
      customerRecords: true,
    };
  }
  if (preset === 'inventory') {
    return {
      ...blank,
      productSearch: true,
      inventoryView: true,
      inventoryEdit: true,
      manageProducts: true,
      generateBarcodes: true,
      printInvoicesLabels: true,
    };
  }
  return {
    ...blank,
    printInvoicesLabels: true,
    managePrintJobs: true,
    printServices: true,
    xerox: true,
    scanning: true,
    viewPayments: true,
  };
}

export function StaffManagementPage({ embedded = false }: StaffManagementPageProps) {
  const { notify } = useToast();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<'team' | 'assignments' | 'resets' | 'customers'>('team');

  // Password Reset Requests & Customer Accounts
  const [resetRequests, setResetRequests] = useState<
    Array<{
      id: number;
      user_id: number;
      identifier: string;
      role: string;
      status: string;
      expires_at: string | null;
      created_at: string;
      resolved_by: string | null;
      resolved_at: string | null;
      full_name: string;
      email: string;
      mobile: string;
      employee_code?: string;
    }>
  >([]);
  const [issuedCodes, setIssuedCodes] = useState<Record<number, { reset_code: string; expires_at: string }>>({});
  const [issuingId, setIssuingId] = useState<number | null>(null);
  const [customerUsers, setCustomerUsers] = useState<AuthUser[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createForm, setCreateForm] = useState({
    role: 'staff' as 'staff' | 'delivery' | 'admin',
    employee_code: '',
    full_name: '',
    email: '',
    mobile: '',
    password: '',
    address: '',
    delivery_area: '',
    status: 'active' as AccountStatus,
    permissions: { ...DEFAULT_STAFF_PERMISSIONS },
    delivery_permissions: { ...DEFAULT_DELIVERY_PERMISSIONS },
  });

  // Edit / Password Modal
  const [editTarget, setEditTarget] = useState<AuthUser | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    employee_code: '',
    full_name: '',
    mobile: '',
    address: '',
    delivery_area: '',
    status: 'active' as AccountStatus,
    password: '',
  });

  // Activity Log Modal
  const [activityTarget, setActivityTarget] = useState<AuthUser | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityData, setActivityData] = useState<{
    user: { last_login_at: string | null; status: string } | null;
    active_sessions: number;
    logs: AuditLog[];
  }>({ user: null, active_sessions: 0, logs: [] });

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [uRes, oRes, rRes, cRes] = await Promise.all([
        apiFetch<{ users: AuthUser[] }>('/api/users'),
        apiFetch<{ orders: OrderRecord[] }>('/api/orders'),
        apiFetch<{ requests: any[] }>('/api/password-reset-requests').catch(() => ({ requests: [] })),
        apiFetch<{ customer_users: AuthUser[] }>('/api/customers/users').catch(() => ({ customer_users: [] })),
      ]);
      setUsers(uRes.users || []);
      setOrders(oRes.orders || []);
      setResetRequests(rRes.requests || []);
      setCustomerUsers(cRes.customer_users || []);
    } catch (err: any) {
      notify(err.message || 'Could not load team accounts.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const teamUsers = useMemo(
    () =>
      users
        .filter((u) => ['admin', 'staff', 'delivery'].includes(u.role))
        .filter((u) => roleFilter === 'all' || u.role === roleFilter)
        .filter((u) => {
          const q = search.trim().toLowerCase();
          if (!q) return true;
          return (
            u.full_name.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q) ||
            u.mobile.toLowerCase().includes(q) ||
            (u.employee_code || '').toLowerCase().includes(q) ||
            (u.delivery_area || '').toLowerCase().includes(q)
          );
        }),
    [users, roleFilter, search]
  );

  const activeDeliveryPersonnel = useMemo(
    () => users.filter((u) => u.role === 'delivery' && u.status === 'active' && u.is_active),
    [users]
  );

  const pendingDeliveryOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.delivery_type === 'delivery' &&
          !['Delivered', 'Cancelled'].includes(o.order_status)
      ),
    [orders]
  );

  const counts = useMemo(() => {
    const team = users.filter((u) => ['admin', 'staff', 'delivery'].includes(u.role));
    return {
      total: team.length,
      staff: team.filter((u) => u.role === 'staff').length,
      delivery: team.filter((u) => u.role === 'delivery').length,
      admin: team.filter((u) => u.role === 'admin').length,
      active: team.filter((u) => (u.status || 'active') === 'active' && u.is_active).length,
    };
  }, [users]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch('/api/users', { method: 'POST', json: createForm });
      notify(`Created ${createForm.role} account for ${createForm.full_name}.`, 'success');
      setCreateOpen(false);
      setCreateForm({
        role: 'staff',
        employee_code: '',
        full_name: '',
        email: '',
        mobile: '',
        password: '',
        address: '',
        delivery_area: '',
        status: 'active',
        permissions: { ...DEFAULT_STAFF_PERMISSIONS },
        delivery_permissions: { ...DEFAULT_DELIVERY_PERMISSIONS },
      });
      loadData();
    } catch (err: any) {
      notify(err.message || 'Could not create team member.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (u: AuthUser) => {
    setEditTarget(u);
    setEditForm({
      employee_code: u.employee_code || '',
      full_name: u.full_name,
      mobile: u.mobile,
      address: u.address || '',
      delivery_area: u.delivery_area || '',
      status: (u.status || (u.is_active ? 'active' : 'inactive')) as AccountStatus,
      password: '',
    });
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (editForm.password.trim() && editForm.password.trim().length < 6) {
      notify('Reset password must be at least 6 characters.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const payload: Record<string, unknown> = {
        employee_code: editForm.employee_code.trim().toUpperCase(),
        full_name: editForm.full_name.trim(),
        mobile: editForm.mobile.trim(),
        address: editForm.address.trim(),
        delivery_area: editForm.delivery_area.trim(),
        status: editForm.status,
      };
      if (editForm.password.trim()) {
        payload.password = editForm.password.trim();
      }
      const res = await apiFetch<{ user: AuthUser }>(`/api/users/${editTarget.id}`, {
        method: 'PATCH',
        json: payload,
      });
      setUsers((prev) => prev.map((x) => (x.id === editTarget.id ? res.user : x)));
      setEditTarget(null);
      notify(`Updated account for ${res.user.full_name}.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Failed to update account.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleIssueResetCode = async (reqId: number) => {
    setIssuingId(reqId);
    try {
      const res = await apiFetch<{ reset_code: string; expires_at: string }>(
        `/api/password-reset-requests/${reqId}/issue-code`,
        { method: 'POST' }
      );
      setIssuedCodes((prev) => ({ ...prev, [reqId]: res }));
      setResetRequests((prev) =>
        prev.map((r) => (r.id === reqId ? { ...r, status: 'Issued', expires_at: res.expires_at } : r))
      );
      notify(`Generated 8-character reset code: ${res.reset_code}`, 'success');
    } catch (err: any) {
      notify(err.message || 'Could not generate reset code.', 'error');
    } finally {
      setIssuingId(null);
    }
  };

  const handleCustomerAccountStatus = async (userId: number, nextStatus: AccountStatus) => {
    try {
      const res = await apiFetch<{ user: AuthUser }>(`/api/customers/${userId}/account`, {
        method: 'PATCH',
        json: { status: nextStatus },
      });
      setCustomerUsers((prev) => prev.map((c) => (c.id === userId ? res.user : c)));
      notify(`Customer account updated to ${nextStatus}.`, 'info');
    } catch (err: any) {
      notify(err.message || 'Could not update customer account.', 'error');
    }
  };

  const pendingResetCount = useMemo(
    () => resetRequests.filter((r) => r.status === 'Pending' || r.status === 'Issued').length,
    [resetRequests]
  );

  const filteredCustomerUsers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customerUsers;
    return customerUsers.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q)
    );
  }, [customerUsers, customerSearch]);

  const handleStatusChange = async (u: AuthUser, nextStatus: AccountStatus) => {
    try {
      const res = await apiFetch<{ user: AuthUser }>(`/api/users/${u.id}`, {
        method: 'PATCH',
        json: { status: nextStatus },
      });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? res.user : x)));
      notify(`${u.full_name} status changed to ${nextStatus}.`, 'info');
    } catch (err: any) {
      notify(err.message || 'Could not update status.', 'error');
    }
  };

  const handleToggleStaffPerm = async (u: AuthUser, key: keyof StaffPermissions) => {
    const nextPerms: StaffPermissions = { ...u.permissions, [key]: !u.permissions[key] };
    try {
      const res = await apiFetch<{ user: AuthUser }>(`/api/users/${u.id}`, {
        method: 'PATCH',
        json: { permissions: nextPerms },
      });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? res.user : x)));
      notify(`Updated "${STAFF_PERMISSION_LABELS[key]}" for ${u.full_name}.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Could not update permission.', 'error');
    }
  };

  const handleApplyStaffPreset = async (u: AuthUser, preset: 'cashier' | 'inventory' | 'print' | 'manager' | 'clear') => {
    const nextPerms = presetPermissions(preset);
    try {
      const res = await apiFetch<{ user: AuthUser }>(`/api/users/${u.id}`, {
        method: 'PATCH',
        json: { permissions: nextPerms },
      });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? res.user : x)));
      notify(`Applied ${preset} permissions to ${u.full_name}.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Could not apply permission preset.', 'error');
    }
  };

  const handleToggleDeliveryPerm = async (u: AuthUser, key: keyof DeliveryPermissions) => {
    const cur = u.delivery_permissions || DEFAULT_DELIVERY_PERMISSIONS;
    const nextPerms: DeliveryPermissions = { ...cur, [key]: !cur[key] };
    try {
      const res = await apiFetch<{ user: AuthUser }>(`/api/users/${u.id}`, {
        method: 'PATCH',
        json: { delivery_permissions: nextPerms },
      });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? res.user : x)));
      notify(`Updated "${DELIVERY_PERMISSION_LABELS[key]}" for ${u.full_name}.`, 'success');
    } catch (err: any) {
      notify(err.message || 'Could not update delivery permission.', 'error');
    }
  };

  const openActivityModal = async (u: AuthUser) => {
    setActivityTarget(u);
    setActivityLoading(true);
    try {
      const res = await apiFetch<{
        user: { last_login_at: string | null; status: string };
        active_sessions: number;
        logs: AuditLog[];
      }>(`/api/users/${u.id}/activity`);
      setActivityData(res);
    } catch (err: any) {
      notify(err.message || 'Could not load activity logs.', 'error');
    } finally {
      setActivityLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/users/${deleteTarget.id}`, { method: 'DELETE' });
      setUsers((prev) => prev.filter((x) => x.id !== deleteTarget.id));
      notify(`Deleted account ${deleteTarget.full_name}.`, 'info');
      setDeleteTarget(null);
    } catch (err: any) {
      notify(err.message || 'Could not delete account.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleAssignOrder = async (orderId: number, deliveryPersonId: string) => {
    try {
      const res = await apiFetch<{ order: OrderRecord }>(`/api/orders/${orderId}/assign-delivery`, {
        method: 'PATCH',
        json: { delivery_person_id: deliveryPersonId ? Number(deliveryPersonId) : null },
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      notify(
        deliveryPersonId
          ? `Assigned ${res.order.invoice_number} to ${res.order.assigned_delivery_name}.`
          : `Unassigned delivery person for ${res.order.invoice_number}.`,
        'success'
      );
    } catch (err: any) {
      notify(err.message || 'Failed to assign delivery person.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight">
              Staff &amp; Delivery Team Control
            </h1>
            <p className="text-xs text-[#5A635C] mt-0.5">
              Create staff &amp; delivery logins, enforce 25 granular permissions, inspect activity logs, and assign delivery routes.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium shadow-sm"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Staff / Delivery User
            </button>
          </div>
        </div>
      )}

      {embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#5A635C]">
            Manage Staff, Delivery &amp; Admin accounts, employee IDs, password reset codes, customer portal status &amp; permissions.
          </p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium shadow-sm"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Staff / Delivery User
          </button>
        </div>
      )}

      {/* KPI Summary & Sub-section Switcher */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-3">
          <p className="text-[11px] text-[#5A635C]">Total Team</p>
          <p className="text-lg font-bold font-mono text-[#252B27] mt-0.5">{counts.total}</p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-3">
          <p className="text-[11px] text-[#5A635C]">Store Staff</p>
          <p className="text-lg font-bold font-mono text-[#174D35] mt-0.5">{counts.staff}</p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-3">
          <p className="text-[11px] text-[#5A635C]">Delivery Team</p>
          <p className="text-lg font-bold font-mono text-[#39865A] mt-0.5">{counts.delivery}</p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-3">
          <p className="text-[11px] text-[#5A635C]">Customer Accounts</p>
          <p className="text-lg font-bold font-mono text-[#252B27] mt-0.5">{customerUsers.length}</p>
        </div>
        <div className="bg-white border border-[#E6E2D3] rounded-xl p-3 col-span-2 sm:col-span-1">
          <p className="text-[11px] text-[#5A635C]">Active Deliveries</p>
          <p className="text-lg font-bold font-mono text-[#8C6518] mt-0.5">{pendingDeliveryOrders.length}</p>
        </div>
      </div>

      {/* Section Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFECE0] rounded-lg">
          <button
            type="button"
            onClick={() => setSection('team')}
            className={`h-8 px-3.5 rounded-md text-xs font-medium transition-colors ${
              section === 'team' ? 'bg-white text-[#174D35] shadow-sm font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
            }`}
          >
            Team Accounts &amp; Permissions ({teamUsers.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('assignments')}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-colors ${
              section === 'assignments' ? 'bg-white text-[#174D35] shadow-sm font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            Delivery Assignments ({pendingDeliveryOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setSection('resets')}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-colors ${
              section === 'resets' ? 'bg-white text-[#174D35] shadow-sm font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Password Resets ({pendingResetCount})
          </button>
          <button
            type="button"
            onClick={() => setSection('customers')}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium transition-colors ${
              section === 'customers' ? 'bg-white text-[#174D35] shadow-sm font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            Customer Accounts ({customerUsers.length})
          </button>
        </div>

        {section === 'team' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-[#EFECE0] rounded-lg">
              {(['all', 'staff', 'delivery', 'admin'] as const).map((rf) => (
                <button
                  key={rf}
                  type="button"
                  onClick={() => setRoleFilter(rf)}
                  className={`h-7 px-2.5 rounded text-xs font-medium capitalize ${
                    roleFilter === rf ? 'bg-white text-[#174D35] shadow-sm font-semibold' : 'text-[#5A635C]'
                  }`}
                >
                  {rf}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, ID, mobile, area..."
                className="h-8 pl-8 pr-3 w-52 text-xs rounded-lg border border-slate-300 bg-white"
              />
            </div>
          </div>
        )}

        {section === 'customers' && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              placeholder="Search customer name, email, mobile..."
              className="h-8 pl-8 pr-3 w-60 text-xs rounded-lg border border-slate-300 bg-white"
            />
          </div>
        )}
      </div>

      {/* TEAM ACCOUNTS & GRANULAR PERMISSIONS */}
      {section === 'team' && (
        <div className="space-y-4">
          {loading && teamUsers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              Loading staff and delivery accounts...
            </div>
          ) : teamUsers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl">
              <EmptyState
                icon={<ShieldCheck className="w-5 h-5" />}
                title="No matching team accounts"
                description="Create a Store Staff or Delivery Person account to assign logins and permissions."
              />
            </div>
          ) : (
            teamUsers.map((u) => {
              const statusVal: AccountStatus = (u.status || (u.is_active ? 'active' : 'inactive')) as AccountStatus;
              const statusDisplay = statusVal === 'active' ? 'Active' : statusVal === 'suspended' ? 'Suspended' : 'Inactive';
              return (
                <div key={u.id} className="bg-white border border-[#E6E2D3] rounded-xl p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#252B27]">{u.full_name}</h3>
                        {u.employee_code && (
                          <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-[#F5EDD6] text-[#174D35] border border-[#D5A642]/50">
                            {u.employee_code}
                          </span>
                        )}
                        <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded bg-[#EFECE0] text-[#252B27]">
                          {u.role}
                        </span>
                        <StatusText status={statusDisplay} />
                        {u.role === 'delivery' && u.delivery_area && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#39865A] font-medium">
                            <MapPin className="w-3 h-3" />
                            {u.delivery_area}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#5A635C] font-mono">
                        {u.email}
                        {u.mobile ? ` · ${u.mobile}` : ''}
                        {u.last_login_at ? ` · Last login: ${formatDateTimeIST(u.last_login_at)}` : ' · Never logged in'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(u)}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#E6E2D3] hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit / Reset Password
                      </button>
                      <button
                        type="button"
                        onClick={() => openActivityModal(u)}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#E6E2D3] hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
                      >
                        <History className="w-3.5 h-3.5" />
                        Activity
                      </button>
                      <select
                        aria-label={`Account status for ${u.full_name}`}
                        value={statusVal}
                        onChange={(e) => handleStatusChange(u, e.target.value as AccountStatus)}
                        className="h-8 px-2 rounded-lg border border-[#E6E2D3] bg-white text-xs font-medium text-[#252B27]"
                      >
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                        <option value="suspended">Suspended</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(u)}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-xs font-medium text-rose-700"
                        title="Delete user"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Staff 25-Permission Matrix */}
                  {u.role === 'staff' && (
                    <div className="pt-3 border-t border-[#EFECE0] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-[#5A635C] flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#174D35]" />
                          Granular Staff Permissions (25 controls · strictly enforced on server &amp; UI):
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleApplyStaffPreset(u, 'cashier')}
                            className="h-6 px-2 rounded border border-[#E6E2D3] hover:bg-[#FAF8F0] text-[11px] font-medium text-[#252B27]"
                          >
                            Preset: Cashier
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyStaffPreset(u, 'inventory')}
                            className="h-6 px-2 rounded border border-[#E6E2D3] hover:bg-[#FAF8F0] text-[11px] font-medium text-[#252B27]"
                          >
                            Preset: Inventory
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyStaffPreset(u, 'print')}
                            className="h-6 px-2 rounded border border-[#E6E2D3] hover:bg-[#FAF8F0] text-[11px] font-medium text-[#252B27]"
                          >
                            Preset: Print Desk
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyStaffPreset(u, 'manager')}
                            className="h-6 px-2 rounded border border-[#D5A642]/50 bg-[#F5EDD6] hover:bg-[#EFECE0] text-[11px] font-medium text-[#174D35]"
                          >
                            Preset: Manager
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApplyStaffPreset(u, 'clear')}
                            className="h-6 px-2 rounded border border-[#E6E2D3] hover:bg-rose-50 text-[11px] font-medium text-rose-700"
                          >
                            Clear All
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {PERMISSION_GROUPS.map((grp) => (
                          <div key={grp.title} className="rounded-lg border border-[#E6E2D3] bg-[#FAF8F0]/70 p-3 space-y-2">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5A635C]">
                              {grp.title}
                            </p>
                            <div className="space-y-1.5">
                              {grp.keys.map((pk) => (
                                <label key={pk} className="flex items-start gap-2 text-xs text-[#252B27] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(u.permissions?.[pk])}
                                    onChange={() => handleToggleStaffPerm(u, pk)}
                                    className="mt-0.5 rounded border-[#E6E2D3] accent-[#174D35]"
                                  />
                                  <span className="leading-snug">{STAFF_PERMISSION_LABELS[pk]}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Delivery 6-Permission Matrix */}
                  {u.role === 'delivery' && (
                    <div className="pt-3 border-t border-[#EFECE0] space-y-2">
                      <p className="text-[11px] font-semibold text-[#5A635C] flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-[#39865A]" />
                        Delivery Person Access &amp; Field Restrictions:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {(Object.keys(DELIVERY_PERMISSION_LABELS) as Array<keyof DeliveryPermissions>).map((dk) => {
                          const checked =
                            u.delivery_permissions?.[dk] ?? DEFAULT_DELIVERY_PERMISSIONS[dk];
                          return (
                            <label
                              key={dk}
                              className="flex items-center gap-2 rounded-lg border border-[#E6E2D3] bg-[#FAF8F0]/70 px-3 py-2 text-xs text-[#252B27] cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(checked)}
                                onChange={() => handleToggleDeliveryPerm(u, dk)}
                                className="rounded border-[#E6E2D3] accent-[#174D35]"
                              />
                              <span>{DELIVERY_PERMISSION_LABELS[dk]}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* DELIVERY ORDER ASSIGNMENTS & REASSIGNMENT */}
      {section === 'assignments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {pendingDeliveryOrders.length === 0 ? (
            <EmptyState
              icon={<Truck className="w-5 h-5" />}
              title="No pending delivery orders"
              description="Active home-delivery orders appear here for quick driver assignment and route reassignment."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Order / Invoice</th>
                    <th className="px-4 py-2.5 text-left font-medium">Customer &amp; Address</th>
                    <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-left font-medium">Assign / Reassign Delivery</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingDeliveryOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {o.invoice_number}
                      </td>
                      <td className="px-4 py-3 max-w-xs">
                        <p className="font-medium text-slate-900">{o.customer_name}</p>
                        <p className="text-[11px] text-slate-500 truncate">{o.delivery_address}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {formatINR(o.total_amount)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={o.order_status} />
                      </td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`Assign delivery person for ${o.invoice_number}`}
                          value={o.assigned_delivery_id ?? ''}
                          onChange={(e) => handleAssignOrder(o.id, e.target.value)}
                          className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs min-w-[200px]"
                        >
                          <option value="">Unassigned</option>
                          {activeDeliveryPersonnel.map((dp) => (
                            <option key={dp.id} value={dp.id}>
                              {dp.full_name}
                              {dp.delivery_area ? ` · ${dp.delivery_area}` : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PASSWORD RESET REQUESTS TAB */}
      {section === 'resets' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {resetRequests.length === 0 ? (
            <EmptyState
              icon={<KeyRound className="w-5 h-5" />}
              title="No password reset requests"
              description="When any customer, staff, delivery partner, or admin submits Forgot Password, requests appear here for Admin verification and one-time 8-character reset code generation."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Account</th>
                    <th className="px-4 py-2.5 text-left font-medium">Role / ID</th>
                    <th className="px-4 py-2.5 text-left font-medium">Requested Identifier</th>
                    <th className="px-4 py-2.5 text-left font-medium">Status</th>
                    <th className="px-4 py-2.5 text-left font-medium">Requested At</th>
                    <th className="px-4 py-2.5 text-right font-medium">One-Time Reset Code</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {resetRequests.map((r) => {
                    const issued = issuedCodes[r.id];
                    return (
                      <tr key={r.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{r.full_name}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {r.email} {r.mobile ? `· ${r.mobile}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="uppercase text-[11px] font-semibold px-2 py-0.5 rounded bg-[#EFECE0] text-[#252B27]">
                            {r.role}
                          </span>
                          {r.employee_code && (
                            <span className="ml-1.5 font-mono text-[11px] text-[#174D35] font-semibold">
                              {r.employee_code}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-[#252B27]">{r.identifier}</td>
                        <td className="px-4 py-3">
                          <StatusText
                            status={
                              r.status === 'Completed'
                                ? 'Active'
                                : r.status === 'Issued'
                                ? 'Verification Required'
                                : r.status === 'Expired'
                                ? 'Failed'
                                : 'Pending'
                            }
                          />
                        </td>
                        <td className="px-4 py-3 text-[#5A635C] whitespace-nowrap">
                          {formatDateTimeIST(r.created_at)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {issued ? (
                            <div className="inline-flex items-center gap-2 bg-[#F5EDD6] border border-[#D5A642]/50 rounded-lg px-2.5 py-1.5">
                              <span className="font-mono font-bold text-sm text-[#174D35] tracking-wider">
                                {issued.reset_code}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(issued.reset_code).catch(() => {});
                                  notify(`Copied reset code ${issued.reset_code}`, 'info');
                                }}
                                className="p-1 text-[#174D35] hover:bg-[#EFECE0] rounded"
                                title="Copy reset code"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-[10px] text-[#5A635C]">
                                Exp {formatDateTimeIST(issued.expires_at)}
                              </span>
                            </div>
                          ) : r.status === 'Completed' ? (
                            <span className="text-[11px] text-[#5A635C]">
                              Completed {r.resolved_at ? formatDateTimeIST(r.resolved_at) : ''}
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={issuingId === r.id}
                              onClick={() => handleIssueResetCode(r.id)}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#174D35] hover:bg-[#113B29] disabled:opacity-50 text-white text-xs font-medium"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              {issuingId === r.id
                                ? 'Generating...'
                                : r.status === 'Issued'
                                ? 'Re-issue 8-Char Code'
                                : 'Generate 8-Char Code'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CUSTOMER PORTAL ACCOUNTS TAB */}
      {section === 'customers' && (
        <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden">
          {filteredCustomerUsers.length === 0 ? (
            <EmptyState
              icon={<UserCheck className="w-5 h-5" />}
              title="No matching customer portal accounts"
              description="Registered online customers appear here. Suspend or deactivate any account immediately to revoke active login sessions."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF8F0] border-b border-[#E6E2D3] text-[#5A635C]">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">Customer</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Email &amp; Mobile</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Tier / Address</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Last Login</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Portal Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE0]">
                  {filteredCustomerUsers.map((cu) => {
                    const st: AccountStatus = (cu.status || (cu.is_active ? 'active' : 'inactive')) as AccountStatus;
                    const display = st === 'active' ? 'Active' : st === 'suspended' ? 'Suspended' : 'Inactive';
                    return (
                      <tr key={cu.id}>
                        <td className="px-4 py-3 font-semibold text-[#252B27]">{cu.full_name}</td>
                        <td className="px-4 py-3 font-mono text-[#5A635C]">
                          <div>{cu.email}</div>
                          <div className="text-[11px] text-[#5A635C]">{cu.mobile || '—'}</div>
                        </td>
                        <td className="px-4 py-3 text-[#5A635C] max-w-xs">
                          <span className="capitalize font-medium text-[#174D35]">{cu.pricing_tier || 'retail'}</span>
                          {cu.address && <p className="text-[11px] text-slate-500 truncate">{cu.address}</p>}
                        </td>
                        <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                          {cu.last_login_at ? formatDateTimeIST(cu.last_login_at) : 'Never'}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText status={display} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <select
                            aria-label={`Portal status for ${cu.full_name}`}
                            value={st}
                            onChange={(e) => handleCustomerAccountStatus(cu.id, e.target.value as AccountStatus)}
                            className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700"
                          >
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                            <option value="suspended">Suspended (Block Login)</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CREATE USER MODAL */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Staff / Delivery Account" size="xl">
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Role *</label>
              <select
                value={createForm.role}
                onChange={(e) => setCreateForm({ ...createForm, role: e.target.value as any })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="staff">Store Staff</option>
                <option value="delivery">Delivery Person</option>
                <option value="admin">Store Admin</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Full Name *</label>
              <input
                required
                value={createForm.full_name}
                onChange={(e) => setCreateForm({ ...createForm, full_name: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Account Status</label>
              <select
                value={createForm.status}
                onChange={(e) => setCreateForm({ ...createForm, status: e.target.value as AccountStatus })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Email (Login Username) *</label>
              <input
                type="email"
                required
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Mobile *</label>
              <input
                required
                value={createForm.mobile}
                onChange={(e) => setCreateForm({ ...createForm, mobile: e.target.value })}
                className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Password (min 6) *</label>
              <input
                type="password"
                required
                minLength={6}
                value={createForm.password}
                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Employee ID (optional — auto-generated if blank)</label>
              <input
                value={createForm.employee_code}
                onChange={(e) => setCreateForm({ ...createForm, employee_code: e.target.value.toUpperCase() })}
                placeholder="e.g., STF-005 or DLV-003"
                className="w-full h-9 px-3 font-mono uppercase rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Address</label>
              <input
                value={createForm.address}
                onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            {createForm.role === 'delivery' && (
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Assigned Delivery Area / Route</label>
                <input
                  value={createForm.delivery_area}
                  onChange={(e) => setCreateForm({ ...createForm, delivery_area: e.target.value })}
                  placeholder="e.g., A.Kurumbapalayam, Cheyur Road, Puliampatti"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
            )}
          </div>

          {createForm.role === 'staff' && (
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900">Initial Staff Permissions</p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCreateForm({ ...createForm, permissions: presetPermissions('cashier') })}
                    className="h-6 px-2 rounded border border-slate-200 hover:bg-slate-100 text-[11px]"
                  >
                    Cashier
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateForm({ ...createForm, permissions: presetPermissions('inventory') })}
                    className="h-6 px-2 rounded border border-slate-200 hover:bg-slate-100 text-[11px]"
                  >
                    Inventory
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateForm({ ...createForm, permissions: presetPermissions('print') })}
                    className="h-6 px-2 rounded border border-slate-200 hover:bg-slate-100 text-[11px]"
                  >
                    Print Desk
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateForm({ ...createForm, permissions: { ...FULL_ADMIN_PERMISSIONS } })}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded border border-[#D5A642]/50 bg-[#F5EDD6] text-[11px] text-[#174D35]"
                  >
                    <CheckSquare className="w-3 h-3" /> All
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateForm({ ...createForm, permissions: presetPermissions('clear') })}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded border border-[#E6E2D3] text-[11px]"
                  >
                    <Square className="w-3 h-3" /> None
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto p-2 bg-[#FAF8F0] rounded-lg border border-[#E6E2D3]">
                {(Object.keys(STAFF_PERMISSION_LABELS) as Array<keyof StaffPermissions>).map((pk) => (
                  <label key={pk} className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createForm.permissions[pk]}
                      onChange={(e) =>
                        setCreateForm({
                          ...createForm,
                          permissions: { ...createForm.permissions, [pk]: e.target.checked },
                        })
                      }
                      className="mt-0.5 rounded accent-[#174D35]"
                    />
                    <span>{STAFF_PERMISSION_LABELS[pk]}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {createForm.role === 'delivery' && (
            <div className="pt-3 border-t border-[#E6E2D3] space-y-2">
              <p className="font-semibold text-[#252B27]">Delivery Field Permissions</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(Object.keys(DELIVERY_PERMISSION_LABELS) as Array<keyof DeliveryPermissions>).map((dk) => (
                  <label key={dk} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createForm.delivery_permissions[dk]}
                      onChange={(e) =>
                        setCreateForm({
                          ...createForm,
                          delivery_permissions: { ...createForm.delivery_permissions, [dk]: e.target.checked },
                        })
                      }
                      className="rounded accent-[#174D35]"
                    />
                    <span>{DELIVERY_PERMISSION_LABELS[dk]}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] disabled:opacity-50 text-white font-medium"
            >
              {creating ? 'Creating...' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* EDIT / PASSWORD RESET MODAL */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Edit Account · ${editTarget?.full_name || ''}`}
      >
        <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Employee ID</label>
              <input
                value={editForm.employee_code}
                onChange={(e) => setEditForm({ ...editForm, employee_code: e.target.value.toUpperCase() })}
                placeholder="STF-001"
                className="w-full h-9 px-3 font-mono uppercase rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Full Name *</label>
              <input
                required
                value={editForm.full_name}
                onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Mobile *</label>
              <input
                required
                value={editForm.mobile}
                onChange={(e) => setEditForm({ ...editForm, mobile: e.target.value })}
                className="w-full h-9 px-3 font-mono rounded-lg border border-slate-300"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Status</label>
              <select
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value as AccountStatus })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            {editTarget?.role === 'delivery' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Delivery Area</label>
                <input
                  value={editForm.delivery_area}
                  onChange={(e) => setEditForm({ ...editForm, delivery_area: e.target.value })}
                  placeholder="Assigned route / village area"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
            )}
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Address</label>
            <input
              value={editForm.address}
              onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div className="pt-2 border-t border-slate-200">
            <label className="block font-medium text-slate-700 mb-1 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-slate-500" />
              Reset Password (optional — leave blank to keep unchanged)
            </label>
            <input
              type="password"
              minLength={6}
              value={editForm.password}
              onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
              placeholder="New password (min 6 characters)"
              className="w-full h-9 px-3 rounded-lg border border-slate-300"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="h-9 px-3.5 rounded-lg border border-slate-200 font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] disabled:opacity-50 text-white font-medium"
            >
              {savingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ACTIVITY & LOGIN HISTORY MODAL */}
      <Modal
        open={Boolean(activityTarget)}
        onClose={() => setActivityTarget(null)}
        title={`Activity & Login History · ${activityTarget?.full_name || ''}`}
        size="lg"
      >
        <div className="space-y-4 text-xs">
          {activityLoading ? (
            <div className="py-8 text-center text-slate-500">Loading activity logs...</div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Status</p>
                  <p className="font-semibold capitalize text-slate-900 mt-0.5">
                    {activityData.user?.status || 'active'}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Active Sessions</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {activityData.active_sessions}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Last Sign-In</p>
                  <p className="font-medium text-slate-900 mt-0.5">
                    {activityData.user?.last_login_at
                      ? formatDateTimeIST(activityData.user.last_login_at)
                      : 'Never'}
                  </p>
                </div>
              </div>

              {activityData.logs.length === 0 ? (
                <p className="py-6 text-center text-slate-500">No recorded audit actions yet for this user.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden max-h-80 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">When (IST)</th>
                        <th className="px-3 py-2 text-left font-medium">Action</th>
                        <th className="px-3 py-2 text-left font-medium">Target</th>
                        <th className="px-3 py-2 text-left font-medium">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activityData.logs.map((l) => (
                        <tr key={l.id}>
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                            {formatDateTimeIST(l.created_at)}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-900">{l.action}</td>
                          <td className="px-3 py-2 text-slate-600">
                            {l.entity_type} {l.entity_id ? `#${l.entity_id}` : ''}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                            {l.details_json}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </Modal>

      {/* DELETE USER CONFIRM */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        busy={deleting}
        tone="danger"
        title="Delete User Account?"
        message={`Permanently delete "${deleteTarget?.full_name}" (${deleteTarget?.email})? Active sessions will be revoked immediately. Past order and audit records remain preserved.`}
        confirmLabel="Delete Account"
      />
    </div>
  );
}
