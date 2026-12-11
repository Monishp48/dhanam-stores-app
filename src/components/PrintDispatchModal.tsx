import { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Send, CheckCircle2, AlertCircle, X, RefreshCw } from 'lucide-react';
import type { PrintAgentStatus, PrintJob, PrintJobType, StoreSettings } from '../types';
import { apiFetch } from '../lib/api';
import { useToast } from './UiPrimitives';

export interface PrintDispatchRequest {
  jobType: PrintJobType;
  title: string;
  sourceRef?: string;
  bodyHtml: string;
  plainText?: string;
  defaultPaperSize?: 'A4' | 'A5' | 'Letter';
  defaultOrientation?: 'portrait' | 'landscape';
  defaultColorMode?: 'color' | 'bw';
}

interface PrintDispatchModalProps {
  open: boolean;
  onClose: () => void;
  request: PrintDispatchRequest | null;
  settings: StoreSettings | null;
  onJobCreated?: (job: PrintJob) => void;
}

export function wrapPrintableHtml(params: {
  title: string;
  bodyHtml: string;
  storeName?: string;
  paperSize?: string;
  orientation?: 'portrait' | 'landscape';
  colorMode?: 'color' | 'bw';
}): string {
  const {
    title,
    bodyHtml,
    storeName = 'DHANAM STORES',
    paperSize = 'A4',
    orientation = 'portrait',
    colorMode = 'color',
  } = params;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${title.replace(/</g, '&lt;')}</title>
  <style>
    @page { size: ${paperSize} ${orientation}; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      color: #0f172a;
      background: #ffffff;
      ${colorMode === 'bw' ? 'filter: grayscale(100%);' : ''}
    }
    h1, h2, h3 { margin: 0 0 6px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; font-size: 11px; }
    th { background: #f8fafc; font-weight: 600; }
    .text-right { text-align: right; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; }
    .muted { color: #475569; font-size: 11px; }
    .total-box { margin-top: 12px; display: flex; justify-content: flex-end; }
    .total-inner { min-width: 240px; border: 1px solid #cbd5e1; padding: 8px 12px; border-radius: 6px; }
    .row-between { display: flex; justify-content: space-between; gap: 12px; margin: 3px 0; }
    .footer { margin-top: 18px; padding-top: 8px; border-top: 1px solid #e2e8f0; font-size: 10px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  ${bodyHtml}
  <div class="footer">
    <span>${storeName.replace(/</g, '&lt;')} · Central Direct Print</span>
    <span>Printed: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</span>
  </div>
</body>
</html>`;
}

export function PrintDispatchModal({
  open,
  onClose,
  request,
  settings,
  onJobCreated,
}: PrintDispatchModalProps) {
  const { notify } = useToast();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const [printerName, setPrinterName] = useState(
    settings?.printer_model || 'Canon PIXMA G3010 Ink Tank Colour Inkjet Printer'
  );
  const [paperSize, setPaperSize] = useState<'A4' | 'A5' | 'Letter'>('A4');
  const [colorMode, setColorMode] = useState<'color' | 'bw'>('color');
  const [copies, setCopies] = useState(1);
  const [pageRange, setPageRange] = useState('all');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [duplex, setDuplex] = useState(false);

  const [agentStatus, setAgentStatus] = useState<PrintAgentStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !request) return;
    setPaperSize(request.defaultPaperSize || (settings?.printer_config?.paper_size as any) || 'A4');
    setOrientation(request.defaultOrientation || settings?.printer_config?.orientation || 'portrait');
    setColorMode(request.defaultColorMode || 'color');
    setCopies(Math.max(1, settings?.printer_config?.default_copies || 1));
    setPageRange('all');
    setDuplex(false);
    setPrinterName(settings?.printer_model || 'Canon PIXMA G3010 Ink Tank Colour Inkjet Printer');

    apiFetch<PrintAgentStatus>('/api/print-agent/status')
      .then(setAgentStatus)
      .catch(() => setAgentStatus(null));
  }, [open, request, settings]);

  const compiledHtml = useMemo(() => {
    if (!request) return '';
    return wrapPrintableHtml({
      title: request.title,
      bodyHtml: request.bodyHtml,
      storeName: settings?.store_name || 'DHANAM STORES',
      paperSize,
      orientation,
      colorMode,
    });
  }, [request, settings?.store_name, paperSize, orientation, colorMode]);

  if (!open || !request) return null;

  const createJob = async (
    status: 'Pending' | 'Completed',
    actionMode: 'silent_print' | 'open_app' = 'silent_print'
  ): Promise<PrintJob | null> => {
    setBusy(true);
    try {
      const res = await apiFetch<{ job: PrintJob }>('/api/print-jobs', {
        method: 'POST',
        json: {
          job_type: request.jobType,
          title: request.title,
          printer_name: printerName,
          paper_size: paperSize,
          color_mode: colorMode,
          copies: Math.max(1, Math.min(200, Number(copies) || 1)),
          page_range: pageRange.trim() || 'all',
          orientation,
          duplex,
          action_mode: actionMode,
          app_path: settings?.printer_config?.printer_app_path || '',
          app_protocol: settings?.printer_config?.printer_app_protocol || '',
          source_ref: request.sourceRef || '',
          payload_html: compiledHtml,
          payload_text: request.plainText || request.title,
          status,
        },
      });
      onJobCreated?.(res.job);
      return res.job;
    } catch (err: any) {
      notify(err.message || 'Could not record print job.', 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleBrowserPrint = async () => {
    const job = await createJob('Completed');
    if (!job) return;
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.focus();
      iframeRef.current.contentWindow.print();
    } else {
      window.print();
    }
    notify(`Print job ${job.job_code} logged & sent to browser print dialog.`, 'success');
  };

  const handleOpenPrinterApp = async () => {
    if (!agentStatus?.connected) {
      notify(
        'Windows Local Print Agent is offline. Start dhanam-canon-print-agent.ps1 on your Windows counter PC to launch the Printer Application automatically, or use Browser Print below.',
        'error'
      );
      return;
    }
    const job = await createJob('Pending', 'open_app');
    if (!job) return;
    notify(
      `Launch request ${job.job_code} dispatched to Windows Print Agent (${settings?.printer_config?.printer_app_name || 'Configured Printer App'}).`,
      'success'
    );
    onClose();
  };

  const handleQueueForAgent = async () => {
    const job = await createJob('Pending', 'silent_print');
    if (!job) return;
    notify(
      agentStatus?.connected
        ? `Job ${job.job_code} queued. Windows Canon G3010 Agent will print silently.`
        : `Job ${job.job_code} saved as Pending. Start the Windows Canon G3010 Print Agent to process it automatically.`,
      agentStatus?.connected ? 'success' : 'info'
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs no-print">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#5B21B6] text-white shrink-0">
              <Printer className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-slate-900 truncate">
                Central Direct Print · {request.title}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                Configure paper, color &amp; copies before printing or queuing to Windows Canon G3010 Agent
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close print preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Options Sidebar */}
          <div className="space-y-3.5 overflow-y-auto border-b border-slate-200 bg-slate-50 p-4 lg:col-span-4 lg:border-b-0 lg:border-r text-xs">
            {/* Agent Connection Banner */}
            <div
              className={`rounded-lg border p-2.5 flex items-start gap-2 ${
                agentStatus?.connected
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              {agentStatus?.connected ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="font-semibold">
                  {agentStatus?.connected
                    ? `Canon Local Agent Online (${agentStatus.printer_name})`
                    : agentStatus?.configured
                    ? 'Canon Local Agent Offline'
                    : 'Canon Local Agent Not Paired'}
                </p>
                <p className="text-[11px] opacity-80 mt-0.5">
                  {agentStatus?.connected
                    ? `Last heartbeat ${agentStatus.seconds_since_seen ?? 0}s ago. Silent queuing active.`
                    : 'Use "Browser Print" directly on this PC or pair the Windows agent in Print Services.'}
                </p>
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">Target Printer</label>
              <input
                type="text"
                value={printerName}
                onChange={(e) => setPrinterName(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Paper Size</label>
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as any)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="A4">A4 (210×297mm)</option>
                  <option value="A5">A5 Half-Sheet</option>
                  <option value="Letter">Letter</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Orientation</label>
                <select
                  value={orientation}
                  onChange={(e) => setOrientation(e.target.value as any)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Colour Mode</label>
                <select
                  value={colorMode}
                  onChange={(e) => setColorMode(e.target.value as any)}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                >
                  <option value="color">Colour (Ink Tank)</option>
                  <option value="bw">Black &amp; White</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Copies</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300 bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 items-end">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Page Range</label>
                <input
                  type="text"
                  value={pageRange}
                  onChange={(e) => setPageRange(e.target.value)}
                  placeholder="all or 1-3"
                  className="w-full h-9 px-2.5 font-mono rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <label className="flex items-center gap-2 h-9 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={duplex}
                  onChange={(e) => setDuplex(e.target.checked)}
                  className="rounded accent-[#5B21B6]"
                />
                Double-sided
              </label>
            </div>

            <div className="pt-2 space-y-2 border-t border-slate-200">
              <button
                type="button"
                disabled={busy}
                onClick={handleOpenPrinterApp}
                className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-50 text-white font-semibold"
              >
                {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
                Open Windows Printer App
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleBrowserPrint}
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 font-medium"
              >
                <Printer className="w-3.5 h-3.5" />
                Browser Print Fallback
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleQueueForAgent}
                className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 font-medium"
              >
                <Send className="w-3.5 h-3.5" />
                Queue Silent Print (Agent)
              </button>
            </div>
          </div>

          {/* Live Document Preview */}
          <div className="bg-slate-200/70 p-4 lg:col-span-8 flex flex-col min-h-[380px]">
            <iframe
              ref={iframeRef}
              title={request.title}
              srcDoc={compiledHtml}
              className="w-full flex-1 min-h-[420px] rounded-lg border border-slate-300 bg-white shadow-sm"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
