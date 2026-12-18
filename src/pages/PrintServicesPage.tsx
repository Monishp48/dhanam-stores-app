import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Printer,
  Plus,
  FileText,
  Eye,
  CheckCircle2,
  XCircle,
  Send,
  RefreshCw,
  RotateCcw,
  Download,
  KeyRound,
  Copy,
  MonitorCheck,
  AlertCircle,
} from 'lucide-react';
import type { PrintAgentStatus, PrintJob, PrintRequest, StoreSettings } from '../types';
import { apiFetch, apiFetchRaw, fetchAuthenticatedBlobUrl, formatDateTimeIST, formatINR } from '../lib/api';
import { STORE_ASSETS } from '../lib/assets';
import { ConfirmModal, EmptyState, Modal, StatusText, useToast } from '../components/UiPrimitives';
import { PrintDispatchModal, type PrintDispatchRequest } from '../components/PrintDispatchModal';

const SERVICE_LABELS: Record<PrintRequest['service_type'], string> = {
  bw_print: 'B&W Print (A4)',
  color_print: 'Colour Print (A4)',
  xerox: 'Xerox / Photocopy',
  scanning: 'Document Scanning',
  custom: 'Custom Print Service',
};

function computeDetailedPrintEstimate(
  settings: StoreSettings | null,
  serviceType: PrintRequest['service_type'],
  serviceOption: string,
  pageCount: number,
  copies: number,
  duplex: boolean,
  customServiceId?: string
): { unitRate: number; extraCharge: number; totalAmount: number; customName: string } {
  const pp = settings?.print_pricing;
  const pages = Math.max(1, pageCount || 1);
  const cp = Math.max(1, copies || 1);
  const sheets = pages * cp;

  if (!pp) {
    const rate =
      serviceType === 'color_print'
        ? settings?.print_rate_color ?? 10
        : serviceType === 'xerox'
        ? settings?.print_rate_xerox ?? 2
        : serviceType === 'scanning'
        ? settings?.print_rate_scan ?? 10
        : settings?.print_rate_bw ?? 3;
    return { unitRate: rate, extraCharge: 0, totalAmount: Number((sheets * rate).toFixed(2)), customName: '' };
  }

  if (serviceType === 'custom') {
    const found = (pp.custom_services || []).find(
      (s) => s.enabled && (s.id === customServiceId || s.name === customServiceId)
    );
    if (!found) {
      return { unitRate: 0, extraCharge: 0, totalAmount: 0, customName: '' };
    }
    const unitRate = Number(found.rate || 0);
    const extraCharge = Number(found.extra_charge || 0);
    return {
      unitRate,
      extraCharge,
      customName: found.name,
      totalAmount: Number((sheets * unitRate + extraCharge).toFixed(2)),
    };
  }

  if (serviceType === 'bw_print') {
    let rate = duplex || serviceOption === 'double' ? pp.bw_double_side : pp.bw_single_side;
    if (pp.bw_bulk_threshold > 0 && sheets >= pp.bw_bulk_threshold && pp.bw_bulk_discount_pct > 0) {
      rate = rate * (1 - pp.bw_bulk_discount_pct / 100);
    }
    const unitRate = Number(rate.toFixed(2));
    return { unitRate, extraCharge: 0, totalAmount: Number((sheets * unitRate).toFixed(2)), customName: '' };
  }

  if (serviceType === 'color_print') {
    let rate =
      serviceOption === 'full'
        ? pp.color_full_page
        : serviceOption === 'hq'
        ? pp.color_high_quality
        : pp.color_normal;
    if (pp.color_bulk_threshold > 0 && sheets >= pp.color_bulk_threshold && pp.color_bulk_discount_pct > 0) {
      rate = rate * (1 - pp.color_bulk_discount_pct / 100);
    }
    const unitRate = Number(rate.toFixed(2));
    return { unitRate, extraCharge: 0, totalAmount: Number((sheets * unitRate).toFixed(2)), customName: '' };
  }

  if (serviceType === 'xerox') {
    let rate = duplex || serviceOption === 'double' ? pp.xerox_double_side : pp.xerox_single_side;
    if (pp.xerox_bulk_threshold > 0 && sheets >= pp.xerox_bulk_threshold && pp.xerox_bulk_discount_pct > 0) {
      rate = rate * (1 - pp.xerox_bulk_discount_pct / 100);
    }
    const unitRate = Number(rate.toFixed(2));
    return { unitRate, extraCharge: 0, totalAmount: Number((sheets * unitRate).toFixed(2)), customName: '' };
  }

  const unitRate = Number(
    (pp.scan_bulk_threshold > 0 && pages >= pp.scan_bulk_threshold ? pp.scan_bulk_rate : pp.scan_per_page).toFixed(2)
  );
  const extraCharge = serviceOption === 'pdf' ? Number(pp.scan_pdf_conversion_fee || 0) : 0;
  return {
    unitRate,
    extraCharge,
    totalAmount: Number((sheets * unitRate + extraCharge).toFixed(2)),
    customName: '',
  };
}

export function PrintServicesPage({
  settings,
  isAdmin = false,
  canManagePrintJobs = false,
}: {
  settings: StoreSettings | null;
  isAdmin?: boolean;
  canManagePrintJobs?: boolean;
}) {
  const { notify } = useToast();
  const [hubTab, setHubTab] = useState<'desk' | 'central' | 'agent'>('desk');
  const [requests, setRequests] = useState<PrintRequest[]>([]);
  const [printJobs, setPrintJobs] = useState<PrintJob[]>([]);
  const [jobStatusFilter, setJobStatusFilter] = useState<string>('All');
  const [agentStatus, setAgentStatus] = useState<PrintAgentStatus | null>(null);
  const [agentLabel, setAgentLabel] = useState('Windows Canon G3010 Counter PC');
  const [agentPrinterName, setAgentPrinterName] = useState('Canon G3010 series');
  const [generatedToken, setGeneratedToken] = useState<{ token: string; label: string; printer_name: string } | null>(null);
  const [generatingToken, setGeneratingToken] = useState(false);
  const [dispatchReq, setDispatchReq] = useState<PrintDispatchRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [newOpen, setNewOpen] = useState(false);

  const customServices = useMemo(
    () => (settings?.print_pricing?.custom_services || []).filter((s) => s.enabled),
    [settings]
  );

  // Walk-in counter job form
  const [customerName, setCustomerName] = useState('Walk-in Customer');
  const [customerMobile, setCustomerMobile] = useState('');
  const [serviceType, setServiceType] = useState<PrintRequest['service_type']>('bw_print');
  const [serviceOption, setServiceOption] = useState('standard');
  const [customServiceId, setCustomServiceId] = useState('');
  const [pageCount, setPageCount] = useState('1');
  const [copies, setCopies] = useState('1');
  const [duplex, setDuplex] = useState(false);
  const [payMethod, setPayMethod] = useState('cash');
  const [markPaid, setMarkPaid] = useState(true);
  const [notes, setNotes] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);

  // Review / Print modal
  const [activeJob, setActiveJob] = useState<PrintRequest | null>(null);
  const [editPages, setEditPages] = useState('1');
  const [editCopies, setEditCopies] = useState('1');
  const [editService, setEditService] = useState<PrintRequest['service_type']>('bw_print');
  const [editOption, setEditOption] = useState('standard');
  const [editDuplex, setEditDuplex] = useState(false);
  const [editCustomServiceId, setEditCustomServiceId] = useState('');
  const [previewBlob, setPreviewBlob] = useState<{ url: string; mime: string } | null>(null);
  const [confirmRejectJob, setConfirmRejectJob] = useState<PrintRequest | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [reqRes, jobsRes, agRes] = await Promise.all([
        apiFetch<{ requests: PrintRequest[] }>('/api/print-requests'),
        apiFetch<{ jobs: PrintJob[] }>('/api/print-jobs').catch(() => ({ jobs: [] as PrintJob[] })),
        apiFetch<PrintAgentStatus>('/api/print-agent/status').catch(() => null),
      ]);
      setRequests(reqRes.requests || []);
      setPrintJobs(jobsRes.jobs || []);
      setAgentStatus(agRes);
    } catch (err: any) {
      notify(err.message || 'Could not load print queue.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    return () => {
      if (previewBlob?.url) URL.revokeObjectURL(previewBlob.url);
    };
  }, []);

  const handleRetryJob = async (jobId: number) => {
    try {
      await apiFetch(`/api/print-jobs/${jobId}/retry`, { method: 'POST' });
      notify('Print job re-queued as Pending.', 'success');
      load();
    } catch (err: any) {
      notify(err.message || 'Retry failed.', 'error');
    }
  };

  const handleCancelPrintJob = async (jobId: number) => {
    try {
      await apiFetch(`/api/print-jobs/${jobId}`, { method: 'PATCH', json: { status: 'Cancelled' } });
      notify('Print job cancelled.', 'info');
      load();
    } catch (err: any) {
      notify(err.message || 'Could not cancel print job.', 'error');
    }
  };

  const handleReprintCentralJob = (j: PrintJob) => {
    setDispatchReq({
      jobType: j.job_type,
      title: j.title,
      sourceRef: j.source_ref || j.job_code,
      defaultPaperSize: (j.paper_size as any) || 'A4',
      defaultOrientation: j.orientation || 'portrait',
      defaultColorMode: j.color_mode || 'color',
      bodyHtml: j.payload_html || `<p>${(j.payload_text || j.title).replace(/</g, '&lt;')}</p>`,
      plainText: j.payload_text || j.title,
    });
  };

  const handleQuickStaffReport = async () => {
    try {
      const uRes = await apiFetch<{ users: any[] }>('/api/users');
      const team = (uRes.users || []).filter((u) => ['admin', 'staff', 'delivery'].includes(u.role));
      const rowsHtml = team
        .map(
          (u, idx) => `<tr>
            <td>${idx + 1}</td>
            <td><strong>${String(u.full_name).replace(/</g, '&lt;')}</strong></td>
            <td style="text-transform:capitalize;">${u.role}</td>
            <td class="mono">${String(u.mobile || '—').replace(/</g, '&lt;')}</td>
            <td>${String(u.delivery_area || '—').replace(/</g, '&lt;')}</td>
            <td style="text-transform:capitalize;">${u.status || (u.is_active ? 'active' : 'inactive')}</td>
          </tr>`
        )
        .join('');
      setDispatchReq({
        jobType: 'staff_report',
        title: `Staff & Delivery Directory (${team.length} accounts)`,
        bodyHtml: `<div class="header"><div><h2>${(settings?.store_name || 'DHANAM STORES').replace(/</g, '&lt;')} — Staff &amp; Delivery Team Report</h2></div><div class="mono">${team.length} Team Members</div></div>
        <table><thead><tr><th>#</th><th>Full Name</th><th>Role</th><th>Mobile</th><th>Delivery Area</th><th>Status</th></tr></thead><tbody>${rowsHtml}</tbody></table>`,
      });
    } catch (err: any) {
      notify(err.message || 'Only Store Admin can print the staff directory report.', 'error');
    }
  };

  const handleGenerateAgentToken = async (e: FormEvent) => {
    e.preventDefault();
    setGeneratingToken(true);
    try {
      const res = await apiFetch<{ token: string; label: string; printer_name: string }>('/api/print-agent/token', {
        method: 'POST',
        json: { label: agentLabel.trim(), printer_name: agentPrinterName.trim() },
      });
      setGeneratedToken(res);
      notify('New Windows Print Agent token generated. Copy it now!', 'success');
      load();
    } catch (err: any) {
      notify(err.message || 'Could not generate agent token.', 'error');
    } finally {
      setGeneratingToken(false);
    }
  };

  const handleDownloadAgentScript = async () => {
    try {
      const resp = await apiFetchRaw('/api/print-agent/script');
      if (!resp.ok) throw new Error('Only Store Admin can download the Windows agent script.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'dhanam-canon-print-agent.ps1';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Downloaded dhanam-canon-print-agent.ps1', 'success');
    } catch (err: any) {
      notify(err.message || 'Could not download PowerShell script.', 'error');
    }
  };

  const newJobEstimate = useMemo(
    () =>
      computeDetailedPrintEstimate(
        settings,
        serviceType,
        serviceOption,
        Number(pageCount) || 1,
        Number(copies) || 1,
        duplex,
        customServiceId || customServices[0]?.id
      ),
    [settings, serviceType, serviceOption, pageCount, copies, duplex, customServiceId, customServices]
  );

  const editSpecsModified = useMemo(() => {
    if (!activeJob) return false;
    return (
      editService !== activeJob.service_type ||
      editOption !== (activeJob.service_option || 'standard') ||
      Number(editPages) !== activeJob.page_count ||
      Number(editCopies) !== activeJob.copies ||
      editDuplex !== Boolean(activeJob.duplex)
    );
  }, [activeJob, editService, editOption, editPages, editCopies, editDuplex]);

  const reviewJobTotal = useMemo(() => {
    if (!activeJob) return 0;
    if (!editSpecsModified) return activeJob.total_amount;
    return computeDetailedPrintEstimate(
      settings,
      editService,
      editOption,
      Number(editPages) || 1,
      Number(editCopies) || 1,
      editDuplex,
      editCustomServiceId || activeJob.custom_service_name
    ).totalAmount;
  }, [activeJob, editSpecsModified, settings, editService, editOption, editPages, editCopies, editDuplex, editCustomServiceId]);

  const handleCreateJob = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append('customer_name', customerName.trim() || 'Walk-in Customer');
      fd.append('customer_mobile', customerMobile.trim());
      fd.append('service_type', serviceType);
      fd.append('service_option', serviceOption);
      if (serviceType === 'custom') {
        fd.append('custom_service_id', customServiceId || customServices[0]?.id || '');
      }
      fd.append('page_count', pageCount);
      fd.append('copies', copies);
      fd.append('duplex', String(duplex));
      fd.append('payment_method', payMethod);
      fd.append('mark_paid', String(markPaid));
      fd.append('status', markPaid ? 'Completed' : 'Approved');
      fd.append('notes', notes);
      if (docFile) fd.append('document', docFile);

      await apiFetch('/api/print-requests', { method: 'POST', body: fd });
      notify('Print / counter job saved.', 'success');
      setNewOpen(false);
      setCustomerName('Walk-in Customer');
      setCustomerMobile('');
      setPageCount('1');
      setCopies('1');
      setServiceOption('standard');
      setDuplex(false);
      setNotes('');
      setDocFile(null);
      load();
    } catch (err: any) {
      notify(err.message || 'Could not create job.', 'error');
    }
  };

  const openJobReview = async (job: PrintRequest) => {
    if (previewBlob?.url) URL.revokeObjectURL(previewBlob.url);
    setPreviewBlob(null);
    setActiveJob(job);
    setEditPages(String(job.page_count));
    setEditCopies(String(job.copies));
    setEditService(job.service_type);
    setEditOption(job.service_option || 'standard');
    setEditDuplex(Boolean(job.duplex));
    setEditCustomServiceId(job.custom_service_name || '');

    if (job.file_path) {
      try {
        const blob = await fetchAuthenticatedBlobUrl(`/api/print-requests/${job.id}/file`);
        setPreviewBlob(blob);
      } catch {
        notify('Could not load uploaded document preview.', 'error');
      }
    }
  };

  const updateJob = async (jobId: number, patch: Record<string, unknown>, toastMsg: string) => {
    try {
      const res = await apiFetch<{ request: PrintRequest }>(`/api/print-requests/${jobId}`, {
        method: 'PATCH',
        json: patch,
      });
      notify(toastMsg, 'success');
      if (activeJob && activeJob.id === jobId) setActiveJob(res.request);
      load();
    } catch (err: any) {
      notify(err.message || 'Could not update print job.', 'error');
    }
  };

  const pp = settings?.print_pricing;
  const pendingCount = requests.filter((r) => r.status === 'Pending Approval').length;

  const renderServiceOptions = (
    svc: PrintRequest['service_type'],
    opt: string,
    setOpt: (v: string) => void,
    isDuplex: boolean,
    setIsDuplex: (v: boolean) => void
  ) => {
    if (svc === 'color_print') {
      return (
        <select value={opt} onChange={(e) => setOpt(e.target.value)} className="w-full h-9 px-2.5 text-xs rounded-lg border border-[#E6E2D3] bg-white text-[#252B27]">
          <option value="standard">Normal Colour (₹{pp?.color_normal ?? settings?.print_rate_color ?? 10})</option>
          <option value="hq">High Quality Colour (₹{pp?.color_high_quality ?? 15})</option>
          <option value="full">Full Page / Photo Colour (₹{pp?.color_full_page ?? 20})</option>
        </select>
      );
    }
    if (svc === 'scanning') {
      return (
        <select value={opt} onChange={(e) => setOpt(e.target.value)} className="w-full h-9 px-2.5 text-xs rounded-lg border border-[#E6E2D3] bg-white text-[#252B27]">
          <option value="standard">Standard Scan (₹{pp?.scan_per_page ?? settings?.print_rate_scan ?? 10}/p)</option>
          <option value="pdf">Scan + PDF Conversion (+₹{pp?.scan_pdf_conversion_fee ?? 5})</option>
        </select>
      );
    }
    if (svc === 'bw_print' || svc === 'xerox') {
      return (
        <select
          value={isDuplex ? 'double' : 'standard'}
          onChange={(e) => {
            const d = e.target.value === 'double';
            setIsDuplex(d);
            setOpt(d ? 'double' : 'standard');
          }}
          className="w-full h-9 px-2.5 text-xs rounded-lg border border-[#E6E2D3] bg-white text-[#252B27]"
        >
          <option value="standard">
            Single-sided (₹{svc === 'xerox' ? pp?.xerox_single_side ?? settings?.print_rate_xerox ?? 2 : pp?.bw_single_side ?? settings?.print_rate_bw ?? 3})
          </option>
          <option value="double">
            Double-sided (₹{svc === 'xerox' ? pp?.xerox_double_side ?? 3 : pp?.bw_double_side ?? 5})
          </option>
        </select>
      );
    }
    return null;
  };

  const filteredPrintJobs = useMemo(() => {
    if (jobStatusFilter === 'All') return printJobs;
    return printJobs.filter((j) => j.status === jobStatusFilter);
  }, [printJobs, jobStatusFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#252B27] tracking-tight">
            Print Services &amp; Central Print Manager
          </h1>
          <p className="text-xs text-[#5A635C] mt-0.5">
            B&amp;W / Colour Print · Xerox · Scanning · Unified Canon PIXMA G3010 Job Queue · {pendingCount} pending customer approvals
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#EFECE0] rounded-lg">
            <button
              type="button"
              onClick={() => setHubTab('desk')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                hubTab === 'desk' ? 'bg-white text-[#174D35] shadow-sm font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
              }`}
            >
              Print / Xerox Desk
            </button>
            <button
              type="button"
              onClick={() => setHubTab('central')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                hubTab === 'central' ? 'bg-white text-[#174D35] shadow-sm font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
              }`}
            >
              Central Print Queue ({printJobs.length})
            </button>
            <button
              type="button"
              onClick={() => setHubTab('agent')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                hubTab === 'agent' ? 'bg-white text-[#174D35] shadow-sm font-semibold' : 'text-[#5A635C] hover:text-[#252B27]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  agentStatus?.connected ? 'bg-[#39865A]' : 'bg-[#D5A642]'
                }`}
              />
              Canon G3010 Agent
            </button>
          </div>
          {hubTab === 'desk' && (
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              New Counter Job
            </button>
          )}
        </div>
      </div>

      {hubTab === 'desk' && (
        <>
          {/* Canon PIXMA G3010 Printer & Rate Card */}
          <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-xs">
            <div className="lg:col-span-3 bg-[#EFECE0]">
              <img
                src={STORE_ASSETS.printStation}
                alt="Canon PIXMA G3010 A4 Ink Tank Colour Printer station"
                referrerPolicy="no-referrer"
                className="w-full h-40 lg:h-full object-cover"
              />
            </div>
            <div className="lg:col-span-5 p-5 flex flex-col justify-center">
              <p className="text-xs font-semibold text-[#39865A]">Installed Store Printer · A4 Inkjet (Not Thermal)</p>
              <h2 className="font-editorial text-lg font-bold text-[#252B27] mt-0.5">
                {settings?.printer_model || 'Canon PIXMA G3010 Ink Tank Colour Inkjet Printer'}
              </h2>
              <p className="text-xs text-[#5A635C] mt-1.5 leading-relaxed">
                Uses standard browser print preview routed through the installed Windows Canon G3010 printer driver on A4 paper, or silent queuing via the Windows Local Print Agent.
              </p>
            </div>
            <div className="lg:col-span-4 p-5 border-t lg:border-t-0 lg:border-l border-[#E6E2D3] bg-[#FAF8F0] grid grid-cols-2 gap-3 content-center text-xs">
              <div>
                <p className="text-[#5A635C]">B&amp;W Print (1 / 2-side)</p>
                <p className="font-mono font-bold text-[#252B27] text-sm">
                  {formatINR(pp?.bw_single_side ?? settings?.print_rate_bw ?? 3)} / {formatINR(pp?.bw_double_side ?? 5)}
                </p>
              </div>
              <div>
                <p className="text-[#5A635C]">Colour (Std / HQ / Full)</p>
                <p className="font-mono font-bold text-[#252B27] text-sm">
                  {formatINR(pp?.color_normal ?? settings?.print_rate_color ?? 10)} · {formatINR(pp?.color_high_quality ?? 15)} · {formatINR(pp?.color_full_page ?? 20)}
                </p>
              </div>
              <div>
                <p className="text-[#5A635C]">Xerox (1 / 2-side)</p>
                <p className="font-mono font-bold text-[#252B27] text-sm">
                  {formatINR(pp?.xerox_single_side ?? settings?.print_rate_xerox ?? 2)} / {formatINR(pp?.xerox_double_side ?? 3)}
                </p>
              </div>
              <div>
                <p className="text-[#5A635C]">Scan / +PDF Fee</p>
                <p className="font-mono font-bold text-[#252B27] text-sm">
                  {formatINR(pp?.scan_per_page ?? settings?.print_rate_scan ?? 10)} / +{formatINR(pp?.scan_pdf_conversion_fee ?? 5)}
                </p>
              </div>
            </div>
          </div>

          {/* Print Queue Table */}
          <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden shadow-xs">
            {!loading && requests.length === 0 ? (
              <EmptyState
                icon={<Printer className="w-5 h-5" />}
                title="Print queue is empty"
                description="Walk-in Xerox/print/scan entries and customer-uploaded PDF/image print requests will appear here for review and printing."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#FAF8F0] border-b border-[#E6E2D3] text-[#5A635C]">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-semibold">Job Code</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Customer</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Service &amp; Document</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Pages × Copies</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Job Status</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Payment</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE0]">
                    {requests.map((r) => (
                      <tr key={r.id} className="hover:bg-[#FAF8F0]/70">
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <p className="font-mono font-semibold text-[#252B27]">{r.request_code}</p>
                          <p className="text-[10px] text-[#5A635C]">{formatDateTimeIST(r.created_at)}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-[#252B27]">{r.customer_name}</p>
                          <p className="text-[11px] font-mono text-[#5A635C]">{r.customer_mobile || 'Counter'}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <p className="text-slate-800 font-medium">
                            {r.custom_service_name || SERVICE_LABELS[r.service_type]}
                            {r.service_option && r.service_option !== 'standard' ? ` (${r.service_option.toUpperCase()})` : ''}
                          </p>
                          {r.file_name && (
                            <p className="text-[11px] text-slate-500 flex items-center gap-1 truncate max-w-[200px]">
                              <FileText className="w-3 h-3 shrink-0" />
                              {r.file_name}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {r.page_count} × {r.copies} {r.duplex ? '(2-sided)' : ''}
                        </td>
                        <td className="px-4 py-2.5"><StatusText status={r.status} /></td>
                        <td className="px-4 py-2.5"><StatusText status={r.payment_status} /></td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatINR(r.total_amount)}
                          <span className="block text-[10px] font-normal text-slate-400">@{formatINR(r.unit_rate)}</span>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openJobReview(r)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[#E6E2D3] hover:bg-[#FAF8F0] text-[#174D35] font-medium"
                          >
                            <Eye className="w-3 h-3" />
                            Review / Print
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {hubTab === 'central' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E6E2D3] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {['All', 'Pending', 'Printing', 'Completed', 'Failed', 'Cancelled'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setJobStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    jobStatusFilter === st
                      ? 'bg-[#174D35] text-white'
                      : 'bg-[#EFECE0] text-[#5A635C] hover:text-[#252B27]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleQuickStaffReport}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Staff Directory
                </button>
              )}
              <button
                type="button"
                onClick={load}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh Queue
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#E6E2D3] rounded-xl overflow-hidden">
            {filteredPrintJobs.length === 0 ? (
              <EmptyState
                icon={<Printer className="w-5 h-5" />}
                title="No store print jobs in this view"
                description="Invoices, barcode label sheets, inventory reports, delivery receipts, and customer prints dispatched through the Central Print Manager appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#FAF8F0] border-b border-[#E6E2D3] text-[#5A635C]">
                    <tr>
                      <th className="px-4 py-2.5 text-left font-semibold">Job Code</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Type &amp; Document</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Specs</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                      <th className="px-4 py-2.5 text-left font-semibold">Created / Completed By</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE0]">
                    {filteredPrintJobs.map((j) => (
                      <tr key={j.id} className="hover:bg-[#FAF8F0]/70">
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <p className="font-mono font-semibold text-[#252B27]">{j.job_code}</p>
                          <p className="text-[10px] text-[#5A635C]">{formatDateTimeIST(j.created_at)}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-block text-[10px] font-semibold uppercase tracking-wide text-[#39865A]">
                            {j.job_type.replace(/_/g, ' ')}
                          </span>
                          <p className="font-medium text-[#252B27]">{j.title}</p>
                          {j.error_message && (
                            <p className="text-[11px] text-red-700 mt-0.5">{j.error_message}</p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-[#5A635C] whitespace-nowrap">
                          <p>{j.paper_size} · {j.color_mode === 'bw' ? 'B&W' : 'Colour'} · {j.copies}x</p>
                          <p className="text-[10px] text-[#5A635C] truncate max-w-[160px]">{j.printer_name}</p>
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusText status={j.status} />
                        </td>
                        <td className="px-4 py-2.5 text-[#5A635C]">
                          <p>{j.created_by || 'System'}</p>
                          {j.completed_by && (
                            <p className="text-[10px] text-[#39865A]">Done by: {j.completed_by}</p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => handleReprintCentralJob(j)}
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[#E6E2D3] hover:bg-[#FAF8F0] text-[#252B27] font-medium"
                          >
                            <Eye className="w-3 h-3" />
                            Preview / Print
                          </button>
                          {(isAdmin || canManagePrintJobs) && (j.status === 'Failed' || j.status === 'Cancelled' || j.status === 'Completed') && (
                            <button
                              type="button"
                              onClick={() => handleRetryJob(j.id)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[#174D35] text-[#174D35] hover:bg-[#F5EDD6]/60 font-medium"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Retry
                            </button>
                          )}
                          {(isAdmin || canManagePrintJobs) && (j.status === 'Pending' || j.status === 'Printing') && (
                            <button
                              type="button"
                              onClick={() => handleCancelPrintJob(j.id)}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-red-200 text-red-700 hover:bg-red-50 font-medium"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {hubTab === 'agent' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 bg-white border border-[#E6E2D3] rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                    agentStatus?.connected ? 'bg-emerald-100 text-[#174D35]' : 'bg-[#F5EDD6] text-[#8C6518]'
                  }`}
                >
                  {agentStatus?.connected ? <MonitorCheck className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
                </div>
                <div>
                  <h2 className="text-sm font-bold text-[#252B27]">
                    Windows Local Print Agent · {agentStatus?.connected ? 'Online & Polling' : 'Offline'}
                  </h2>
                  <p className="text-xs text-[#5A635C]">
                    {agentStatus?.configured
                      ? `Label: ${agentStatus.token_label} · Printer: ${agentStatus.printer_name}`
                      : 'No Windows counter PC token paired yet.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={load}
                className="h-8 px-2.5 rounded-lg border border-[#E6E2D3] hover:bg-[#FAF8F0] text-xs font-medium text-[#252B27]"
              >
                Check Heartbeat
              </button>
            </div>

            <div className="rounded-lg border border-[#E6E2D3] bg-[#FAF8F0] p-3.5 text-xs space-y-1.5 text-[#252B27]">
              <p className="font-semibold text-[#252B27]">Live Connection Status</p>
              <p>
                Last Heartbeat:{' '}
                <strong className="font-mono">
                  {agentStatus?.last_seen_at ? formatDateTimeIST(agentStatus.last_seen_at) : 'Never connected'}
                </strong>
                {agentStatus?.seconds_since_seen !== null && agentStatus?.seconds_since_seen !== undefined && (
                  <span> ({agentStatus.seconds_since_seen}s ago)</span>
                )}
              </p>
              <p className="text-[11px] text-[#5A635C] leading-relaxed">
                Web browsers cannot bypass Windows print confirmation dialogs directly from the cloud. Pairing the lightweight PowerShell agent on your Windows shop PC bridges Central Print Manager jobs silently to your USB/Wi-Fi Canon PIXMA G3010 driver.
              </p>
            </div>

            {isAdmin && (
              <div className="space-y-3 pt-2 border-t border-[#E6E2D3]">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5A635C]">
                  1. Generate Windows Agent Pairing Token
                </h3>
                <form onSubmit={handleGenerateAgentToken} className="space-y-2.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-medium text-[#252B27] mb-1">Counter PC Label</label>
                      <input
                        required
                        value={agentLabel}
                        onChange={(e) => setAgentLabel(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-[#E6E2D3]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#252B27] mb-1">Windows Printer Name</label>
                      <input
                        required
                        value={agentPrinterName}
                        onChange={(e) => setAgentPrinterName(e.target.value)}
                        placeholder="Canon G3010 series"
                        className="w-full h-9 px-3 font-mono rounded-lg border border-[#E6E2D3]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={generatingToken}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white font-medium"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      {generatingToken ? 'Generating...' : 'Generate New Agent Token'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadAgentScript}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#E6E2D3] bg-white hover:bg-[#FAF8F0] text-[#252B27] font-medium"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download dhanam-canon-print-agent.ps1
                    </button>
                  </div>
                </form>

                {generatedToken && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-900">
                        Copy Your One-Time Token (hashed on server)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(generatedToken.token);
                          notify('Agent token copied to clipboard.', 'success');
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2 rounded bg-white border border-emerald-300 text-emerald-800 font-medium"
                      >
                        <Copy className="w-3 h-3" />
                        Copy Token
                      </button>
                    </div>
                    <p className="font-mono text-[11px] break-all bg-white border border-emerald-200 rounded px-2.5 py-1.5 text-slate-900">
                      {generatedToken.token}
                    </p>
                    <p className="text-[11px] text-emerald-800 font-mono break-all">
                      powershell -ExecutionPolicy Bypass -File .\dhanam-canon-print-agent.ps1 -AgentToken &quot;{generatedToken.token}&quot; -PrinterName &quot;{generatedToken.printer_name}&quot;
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Windows Counter PC Setup Guide (Canon PIXMA G3010)
            </h3>
            <ol className="list-decimal pl-5 space-y-2 text-slate-700 leading-relaxed">
              <li>
                Verify your <strong>Canon PIXMA G3010</strong> printer is installed in Windows{' '}
                <em>Printers &amp; scanners</em> and note its exact printer name (typically{' '}
                <code className="bg-slate-100 px-1 rounded">Canon G3010 series</code>).
              </li>
              <li>
                Click <strong>Generate New Agent Token</strong> and download{' '}
                <code className="bg-slate-100 px-1 rounded">dhanam-canon-print-agent.ps1</code> onto the Windows counter PC.
              </li>
              <li>
                Open PowerShell in your Downloads folder and run the command shown after generating the token. The agent polls the server every 3 seconds and updates its Online status automatically.
              </li>
              <li>
                Keep the PowerShell window open during store hours. Any invoice, barcode label sheet, delivery receipt, or customer print queued from POS or Print Services will automatically print to your Canon G3010.
              </li>
            </ol>
          </div>
        </div>
      )}

      {/* New Counter Job Modal */}
      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Record Counter Print / Xerox / Scan" size="md">
        <form onSubmit={handleCreateJob} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer Name</label>
              <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="w-full h-9 px-3 text-sm rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Mobile (optional)</label>
              <input value={customerMobile} onChange={(e) => setCustomerMobile(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Service Type</label>
              <select
                value={serviceType}
                onChange={(e) => {
                  const next = e.target.value as PrintRequest['service_type'];
                  setServiceType(next);
                  setServiceOption('standard');
                  setDuplex(false);
                  if (next === 'custom' && customServices[0]) setCustomServiceId(customServices[0].id);
                }}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="bw_print">B&amp;W Print</option>
                <option value="color_print">Colour Print</option>
                <option value="xerox">Xerox</option>
                <option value="scanning">Scanning</option>
                {customServices.length > 0 && <option value="custom">Custom Print Service</option>}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pages</label>
              <input type="number" min="1" value={pageCount} onChange={(e) => setPageCount(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Copies</label>
              <input type="number" min="1" value={copies} onChange={(e) => setCopies(e.target.value)} className="w-full h-9 px-3 text-sm font-mono rounded-lg border border-slate-300" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Print Quality / Option</label>
            {serviceType === 'custom' ? (
              <select
                value={customServiceId || customServices[0]?.id || ''}
                onChange={(e) => setCustomServiceId(e.target.value)}
                className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {customServices.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    {cs.name} ({formatINR(cs.rate)}/{cs.unit_label}{cs.extra_charge > 0 ? ` + ${formatINR(cs.extra_charge)}` : ''})
                  </option>
                ))}
              </select>
            ) : (
              renderServiceOptions(serviceType, serviceOption, setServiceOption, duplex, setDuplex)
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Attach Document (PDF / Image, optional)</label>
            <input type="file" accept=".pdf,image/*,.txt" onChange={(e) => setDocFile(e.target.files?.[0] || null)} className="w-full text-xs text-slate-600" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-[#FAF8F0] border border-[#E6E2D3] text-xs">
            <span className="text-[#5A635C]">
              Applied Rate: <strong className="font-mono text-[#252B27]">{formatINR(newJobEstimate.unitRate)}/p</strong>
              {newJobEstimate.extraCharge > 0 ? ` + ${formatINR(newJobEstimate.extraCharge)} extra` : ''}
            </span>
            <div>
              Calculated Total:{' '}
              <strong className="font-mono text-sm text-[#174D35]">{formatINR(newJobEstimate.totalAmount)}</strong>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="h-9 px-3 text-xs rounded-lg border border-[#E6E2D3] bg-white">
              {settings?.payment_cash_enabled !== false && <option value="cash">Cash</option>}
              {settings?.payment_paytm_enabled !== false && <option value="paytm">Paytm / UPI</option>}
            </select>
            <label className="inline-flex items-center gap-2 text-xs text-[#252B27] cursor-pointer">
              <input type="checkbox" checked={markPaid} onChange={(e) => setMarkPaid(e.target.checked)} className="rounded border-[#E6E2D3] accent-[#174D35]" />
              Payment collected &amp; completed
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setNewOpen(false)} className="h-9 px-3.5 rounded-lg border border-[#E6E2D3] text-xs font-medium text-[#252B27]">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#174D35] hover:bg-[#113B29] text-white text-xs font-medium">Save Job</button>
          </div>
        </form>
      </Modal>

      {/* Review, Approve & Print via Windows Driver Modal */}
      <Modal
        open={Boolean(activeJob)}
        onClose={() => {
          if (previewBlob?.url) URL.revokeObjectURL(previewBlob.url);
          setPreviewBlob(null);
          setActiveJob(null);
        }}
        title={activeJob ? `Print Job · ${activeJob.request_code}` : 'Review Job'}
        subtitle={activeJob ? `${activeJob.customer_name} · ${activeJob.file_name || 'Walk-in physical original'}` : ''}
        size="xl"
      >
        {activeJob && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Mode</label>
                <select
                  value={editService}
                  onChange={(e) => {
                    const next = e.target.value as PrintRequest['service_type'];
                    setEditService(next);
                    setEditOption('standard');
                    setEditDuplex(false);
                  }}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="bw_print">B&amp;W Print</option>
                  <option value="color_print">Colour Print</option>
                  <option value="xerox">Xerox</option>
                  <option value="scanning">Scanning</option>
                  {customServices.length > 0 && <option value="custom">Custom</option>}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Option / Side</label>
                {editService === 'custom' ? (
                  <select
                    value={editCustomServiceId}
                    onChange={(e) => setEditCustomServiceId(e.target.value)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {customServices.map((cs) => (
                      <option key={cs.id} value={cs.id}>{cs.name}</option>
                    ))}
                  </select>
                ) : (
                  renderServiceOptions(editService, editOption, setEditOption, editDuplex, setEditDuplex)
                )}
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Pages</label>
                <input type="number" min="1" value={editPages} onChange={(e) => setEditPages(e.target.value)} className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Copies</label>
                <input type="number" min="1" value={editCopies} onChange={(e) => setEditCopies(e.target.value)} className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300" />
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-center">
                <span className="text-[10px] text-slate-500">
                  {editSpecsModified ? 'Recalculated Price' : `Saved Snapshot (@₹${activeJob.unit_rate})`}
                </span>
                <span className="text-base font-mono font-bold text-slate-900">
                  {formatINR(reviewJobTotal)}
                </span>
              </div>
            </div>

            {/* Uploaded Document Preview */}
            {previewBlob && (
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-slate-100">
                {previewBlob.mime.startsWith('image/') ? (
                  <img src={previewBlob.url} alt={activeJob.file_name} className="max-h-80 mx-auto object-contain p-2" />
                ) : previewBlob.mime === 'application/pdf' ? (
                  <iframe src={previewBlob.url} title={activeJob.file_name} className="w-full h-80 bg-white" />
                ) : (
                  <div className="p-6 text-center text-xs text-[#5A635C]">
                    Document ready.{' '}
                    <a href={previewBlob.url} download={activeJob.file_name} className="text-[#174D35] font-medium underline">
                      Download {activeJob.file_name}
                    </a>{' '}
                    to print via Windows Canon G3010 driver.
                  </div>
                )}
              </div>
            )}

            {activeJob.notes && (
              <p className="text-xs text-[#5A635C] bg-[#FAF8F0] border border-[#E6E2D3] rounded-lg px-3 py-2">
                <strong>Customer Notes:</strong> {activeJob.notes}
              </p>
            )}

            {/* Manual Workflow Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E6E2D3]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateJob(
                      activeJob.id,
                      {
                        service_type: editService,
                        service_option: editOption,
                        custom_service_id: editCustomServiceId,
                        duplex: editDuplex,
                        page_count: Number(editPages),
                        copies: Number(editCopies),
                        status: 'Approved',
                      },
                      'Request approved.'
                    )
                  }
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-[#39865A] text-[#174D35] hover:bg-[#F5EDD6]/60 text-xs font-medium"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateJob(
                      activeJob.id,
                      {
                        service_type: editService,
                        service_option: editOption,
                        custom_service_id: editCustomServiceId,
                        duplex: editDuplex,
                        page_count: Number(editPages),
                        copies: Number(editCopies),
                        status: 'Printing',
                      },
                      'Marked as Printing. Select Canon PIXMA G3010 in the Windows print dialog.'
                    );
                    if (previewBlob?.url) {
                      const iframe = document.createElement('iframe');
                      iframe.style.display = 'none';
                      iframe.src = previewBlob.url;
                      document.body.appendChild(iframe);
                      iframe.onload = () => {
                        iframe.contentWindow?.print();
                        setTimeout(() => iframe.remove(), 60000);
                      };
                    } else {
                      window.print();
                    }
                  }}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-lg bg-[#252B27] text-white hover:bg-[#174D35] text-xs font-medium"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print via Canon G3010 Driver
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!agentStatus?.connected) {
                      notify(
                        'Windows Local Print Agent is currently offline. Run dhanam-canon-print-agent.ps1 on your Windows counter PC first, or use Browser Print.',
                        'error'
                      );
                      return;
                    }
                    try {
                      const res = await apiFetch<{ job: PrintJob }>('/api/print-jobs', {
                        method: 'POST',
                        json: {
                          job_type: 'customer_document',
                          title: `${activeJob.request_code} · Open in Windows Printer App`,
                          printer_name: settings?.printer_model || 'Canon PIXMA G3010',
                          paper_size: activeJob.paper_size || 'A4',
                          color_mode: editService === 'color_print' ? 'color' : 'bw',
                          copies: Math.max(1, Number(editCopies) || 1),
                          duplex: editDuplex,
                          action_mode: 'open_app',
                          app_path: settings?.printer_config?.printer_app_path || '',
                          app_protocol: settings?.printer_config?.printer_app_protocol || '',
                          source_ref: activeJob.request_code,
                          file_path: activeJob.file_path || '',
                          payload_html: `<div class="header"><div><h2>Customer Print Job · ${activeJob.request_code}</h2><p class="muted">${activeJob.customer_name.replace(/</g, '&lt;')}</p></div><div>${SERVICE_LABELS[editService]}</div></div><p>Document: ${(activeJob.file_name || 'Physical Counter Original').replace(/</g, '&lt;')}</p><p>Pages: ${editPages} · Copies: ${editCopies}</p>`,
                          payload_text: `${activeJob.request_code} | ${activeJob.customer_name}`,
                          status: 'Pending',
                        },
                      });
                      notify(`Dispatched ${res.job.job_code} to open Windows Printer Application on counter PC.`, 'success');
                      load();
                    } catch (err: any) {
                      notify(err.message || 'Could not queue open-app print job.', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-sky-700 bg-sky-50 text-sky-900 hover:bg-sky-100 text-xs font-medium"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Open Windows Printer App
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiFetch<{ job: PrintJob }>('/api/print-jobs', {
                        method: 'POST',
                        json: {
                          job_type: 'customer_document',
                          title: `${activeJob.request_code} · ${activeJob.customer_name} (${activeJob.file_name || SERVICE_LABELS[activeJob.service_type]})`,
                          printer_name: settings?.printer_model || 'Canon PIXMA G3010',
                          paper_size: activeJob.paper_size || 'A4',
                          color_mode: editService === 'color_print' ? 'color' : 'bw',
                          copies: Math.max(1, Number(editCopies) || 1),
                          duplex: editDuplex,
                          action_mode: 'silent_print',
                          source_ref: activeJob.request_code,
                          file_path: activeJob.file_path || '',
                          payload_html: `<div class="header"><div><h2>Customer Print Job · ${activeJob.request_code}</h2><p class="muted">${activeJob.customer_name.replace(/</g, '&lt;')}</p></div><div>${SERVICE_LABELS[editService]}</div></div><p>Document: ${(activeJob.file_name || 'Physical Counter Original').replace(/</g, '&lt;')}</p><p>Pages: ${editPages} · Copies: ${editCopies} · Double-sided: ${editDuplex ? 'Yes' : 'No'}</p><p>Total: ${formatINR(reviewJobTotal)}</p>${activeJob.notes ? `<p>Notes: ${activeJob.notes.replace(/</g, '&lt;')}</p>` : ''}`,
                          payload_text: `${activeJob.request_code} | ${activeJob.customer_name} | ${editPages}p x ${editCopies}`,
                          status: 'Pending',
                        },
                      });
                      notify(`Queued ${res.job.job_code} to Central Print Queue & Canon Agent.`, 'success');
                      load();
                    } catch (err: any) {
                      notify(err.message || 'Could not queue print job.', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-[#D5A642]/60 bg-[#F5EDD6] text-[#174D35] hover:bg-[#EFECE0] text-xs font-medium"
                >
                  <Send className="w-3.5 h-3.5" />
                  Queue to Agent
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateJob(
                      activeJob.id,
                      {
                        service_type: editService,
                        service_option: editOption,
                        custom_service_id: editCustomServiceId,
                        duplex: editDuplex,
                        page_count: Number(editPages),
                        copies: Number(editCopies),
                        status: 'Completed',
                        payment_status: 'Paid',
                      },
                      'Job completed and payment marked Paid.'
                    )
                  }
                  className="h-9 px-3 rounded-lg bg-[#174D35] text-white hover:bg-[#113B29] text-xs font-medium"
                >
                  Complete &amp; Collect Payment
                </button>
              </div>
              <button
                type="button"
                onClick={() => setConfirmRejectJob(activeJob)}
                className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium"
              >
                <XCircle className="w-3.5 h-3.5" />
                Reject
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(confirmRejectJob)}
        onClose={() => setConfirmRejectJob(null)}
        onConfirm={async () => {
          if (!confirmRejectJob) return;
          await updateJob(confirmRejectJob.id, { status: 'Rejected' }, 'Print request rejected.');
          setConfirmRejectJob(null);
        }}
        title="Reject Print Request"
        message={
          confirmRejectJob
            ? `Reject print request ${confirmRejectJob.request_code} for ${confirmRejectJob.customer_name}?`
            : ''
        }
        confirmLabel="Reject Job"
      />

      <PrintDispatchModal
        open={Boolean(dispatchReq)}
        onClose={() => setDispatchReq(null)}
        request={dispatchReq}
        settings={settings}
        onJobCreated={() => load()}
      />
    </div>
  );
}
