import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderUp,
  ImagePlus,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AiImageSuggestion,
  BulkPhotoMatch,
  BulkValidationRow,
  ExcelTemplateType,
  Product,
  StoreSettings,
} from '../types';
import { apiFetch, getAuthToken } from '../lib/api';
import {
  TEMPLATE_METAS,
  detectExcelTemplateType,
  downloadAllTemplatesZip,
  downloadExcelTemplate,
  exportRejectedRowsXlsx,
} from '../lib/excelTemplates';
import { SafeImage, useToast } from './UiPrimitives';

interface BulkProductManagerProps {
  products: Product[];
  settings: StoreSettings | null;
  isAdmin: boolean;
  onReloadProducts: () => Promise<void> | void;
}

type StudioSection = 'templates' | 'import' | 'ai_finder' | 'bulk_photos';

const READONLY_TEMPLATE_KEYS = new Set(['current_selling_price', 'current_stock']);

export function BulkProductManager({
  products,
  settings,
  isAdmin,
  onReloadProducts,
}: BulkProductManagerProps) {
  const { notify } = useToast();
  const [section, setSection] = useState<StudioSection>('templates');

  // 1) Templates Download State
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  // 2) Excel Import & Validation State
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const [templateType, setTemplateType] = useState<ExcelTemplateType>('complete_import');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [validationRows, setValidationRows] = useState<BulkValidationRow[]>([]);
  const [dirtyEdits, setDirtyEdits] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [validating, setValidating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitSummary, setCommitSummary] = useState<{
    created_count: number;
    updated_count: number;
    rejected_count: number;
    rejected_rows: Array<{ row_num: number; reason: string; data: Record<string, any> }>;
  } | null>(null);

  // 3) AI Product Image Finder State
  const [selectedAiProductId, setSelectedAiProductId] = useState<number>(products[0]?.id || 0);
  const [aiProductName, setAiProductName] = useState(products[0]?.english_name || '');
  const [aiBrand, setAiBrand] = useState(products[0]?.brand || '');
  const [aiSize, setAiSize] = useState(products[0]?.product_size || '');
  const [aiCustomQuery, setAiCustomQuery] = useState('');
  const [searchingAi, setSearchingAi] = useState(false);
  const [aiErrorNotice, setAiErrorNotice] = useState('');
  const [aiSuggestions, setAiSuggestions] = useState<AiImageSuggestion[]>([]);
  const [approvingSuggestionId, setApprovingSuggestionId] = useState<string | null>(null);

  // 4) Bulk Local Photo Upload & Matching State
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number; batch: number; batches: number } | null>(null);
  const [photoMatches, setPhotoMatches] = useState<BulkPhotoMatch[]>([]);
  const [photoFilter, setPhotoFilter] = useState<'all' | 'exact' | 'suggested' | 'unmatched'>('all');
  const [approvingBatch, setApprovingBatch] = useState(false);

  const activeTemplateMeta = useMemo(
    () => TEMPLATE_METAS.find((m) => m.type === templateType) || TEMPLATE_METAS[0],
    [templateType]
  );

  const editableColumns = useMemo(
    () => activeTemplateMeta.columns.filter((c) => !READONLY_TEMPLATE_KEYS.has(c.key)),
    [activeTemplateMeta]
  );

  const templateOpts = useMemo(
    () => ({
      products,
      categories: settings?.categories,
      units: settings?.product_units,
    }),
    [products, settings]
  );

  // =========================================================================
  // HANDLERS: SECTION 1 – TEMPLATE DOWNLOADS
  // =========================================================================
  const handleDownloadTemplate = async (type: ExcelTemplateType) => {
    setDownloadingKey(type);
    try {
      await downloadExcelTemplate(type, templateOpts);
      notify('Excel (.xlsx) template downloaded.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Failed to generate Excel template.', 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadZip = async () => {
    setDownloadingKey('zip');
    try {
      await downloadAllTemplatesZip(templateOpts);
      notify('Downloaded all 5 Dhanam Stores Excel templates (ZIP).', 'success');
    } catch (err: any) {
      notify(err?.message || 'Could not bundle ZIP templates.', 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  // =========================================================================
  // HANDLERS: SECTION 2 – EXCEL VALIDATION & SAFE COMMIT
  // =========================================================================
  const runServerValidation = async (
    targetType: ExcelTemplateType,
    rawRows: Array<Record<string, any>>
  ) => {
    setValidating(true);
    setCommitSummary(null);
    try {
      const res = await apiFetch<{
        template_type: ExcelTemplateType;
        rows: BulkValidationRow[];
      }>('/api/bulk/validate', {
        method: 'POST',
        json: { template_type: targetType, rows: rawRows },
      });
      setValidationRows(res.rows || []);
      setDirtyEdits(false);
      setConfirmOverwrite(false);
    } catch (err: any) {
      notify(err?.message || 'Validation failed.', 'error');
    } finally {
      setValidating(false);
    }
  };

  const handleExcelSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const dataSheetName =
        wb.SheetNames.find((n) => n.toLowerCase() !== 'instructions') || wb.SheetNames[0];
      if (!dataSheetName) {
        notify('Workbook contains no sheets.', 'error');
        return;
      }
      const ws = wb.Sheets[dataSheetName];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });
      const nonEmptyRows = rawJson
        .map((row, idx) => ({ ...row, __rowNum: idx + 2 }))
        .filter((row) =>
          Object.entries(row).some(
            ([k, v]) => k !== '__rowNum' && String(v ?? '').trim() !== ''
          )
        );

      if (nonEmptyRows.length === 0) {
        notify('Uploaded worksheet contains no data rows.', 'error');
        return;
      }

      const headers = Object.keys(nonEmptyRows[0]).filter((k) => k !== '__rowNum');
      const detected = detectExcelTemplateType(headers);
      const nextType = detected || templateType;
      setTemplateType(nextType);
      setSection('import');
      await runServerValidation(nextType, nonEmptyRows);
      notify(
        `Loaded ${nonEmptyRows.length} row(s)${detected ? ` · Auto-detected ${TEMPLATE_METAS.find((m) => m.type === detected)?.title}` : ''}.`,
        'info'
      );
    } catch (err: any) {
      notify(err?.message || 'Could not parse spreadsheet file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleInlineCellEdit = (rowIndex: number, key: string, value: string) => {
    setValidationRows((prev) =>
      prev.map((row, idx) =>
        idx === rowIndex
          ? {
              ...row,
              data: { ...row.data, [key]: value },
            }
          : row
      )
    );
    setDirtyEdits(true);
  };

  const handleRevalidateEdited = async () => {
    if (validationRows.length === 0) return;
    const rowsPayload = validationRows.map((r) => ({ ...r.data, __rowNum: r.row_num }));
    await runServerValidation(templateType, rowsPayload);
    notify('Re-validated edited rows against live store database.', 'info');
  };

  const validationCounts = useMemo(() => {
    let valid = 0;
    let overwrite = 0;
    let error = 0;
    for (const r of validationRows) {
      if (r.status === 'valid') valid += 1;
      else if (r.status === 'overwrite_warning') overwrite += 1;
      else error += 1;
    }
    return { total: validationRows.length, valid, overwrite, error };
  }, [validationRows]);

  const handleCommitImport = async () => {
    if (dirtyEdits) {
      notify('Click "Re-validate Edited Rows" before committing your inline changes.', 'info');
      return;
    }
    if (validationCounts.overwrite > 0 && !confirmOverwrite) {
      notify('Please confirm overwriting existing product records first.', 'error');
      return;
    }
    const committableCount = validationCounts.valid + validationCounts.overwrite;
    if (committableCount === 0) {
      notify('No valid rows ready to commit.', 'error');
      return;
    }

    setCommitting(true);
    try {
      const payloadRows = validationRows.map((r) => ({ ...r.data, __rowNum: r.row_num }));
      const res = await apiFetch<{
        committed_count: number;
        created_count: number;
        updated_count: number;
        rejected_count: number;
        rejected_rows: Array<{ row_num: number; reason: string; data: Record<string, any> }>;
      }>('/api/bulk/commit', {
        method: 'POST',
        json: {
          template_type: templateType,
          rows: payloadRows,
          confirm_overwrite: confirmOverwrite,
        },
      });
      setCommitSummary({
        created_count: res.created_count,
        updated_count: res.updated_count,
        rejected_count: res.rejected_count,
        rejected_rows: res.rejected_rows || [],
      });
      notify(
        `Committed ${res.created_count} created & ${res.updated_count} updated product(s).`,
        'success'
      );
      await onReloadProducts();
    } catch (err: any) {
      notify(err?.message || 'Commit failed.', 'error');
    } finally {
      setCommitting(false);
    }
  };

  const handleDownloadErrors = async () => {
    const preErrors = validationRows
      .filter((r) => r.status === 'error')
      .map((r) => ({
        row_num: r.row_num,
        reason: r.errors.join(' | '),
        data: r.data,
      }));
    const list =
      commitSummary?.rejected_rows && commitSummary.rejected_rows.length > 0
        ? commitSummary.rejected_rows
        : preErrors;
    if (list.length === 0) {
      notify('There are no error or rejected rows to export.', 'info');
      return;
    }
    await exportRejectedRowsXlsx(templateType, list);
    notify(`Exported ${list.length} rejected row(s) as Excel error report.`, 'success');
  };

  // =========================================================================
  // HANDLERS: SECTION 3 – AI PRODUCT IMAGE FINDER
  // =========================================================================
  const handleSelectAiProduct = (productId: number) => {
    setSelectedAiProductId(productId);
    const p = products.find((item) => item.id === productId);
    if (p) {
      setAiProductName(p.english_name);
      setAiBrand(p.brand || '');
      setAiSize(p.product_size || '');
      setAiCustomQuery('');
    }
  };

  const handleFindAiImages = async () => {
    if (!aiProductName.trim() && !aiCustomQuery.trim()) {
      notify('Enter a product name or search query first.', 'error');
      return;
    }
    setSearchingAi(true);
    setAiErrorNotice('');
    setAiSuggestions([]);
    try {
      const res = await apiFetch<{
        configured: boolean;
        query: string;
        suggestions: AiImageSuggestion[];
        summary?: string;
      }>('/api/products/ai-image-finder', {
        method: 'POST',
        json: {
          product_name: aiProductName.trim(),
          brand: aiBrand.trim(),
          product_size: aiSize.trim(),
          query: aiCustomQuery.trim(),
        },
      });
      setAiSuggestions(res.suggestions || []);
      if (!res.suggestions || res.suggestions.length === 0) {
        setAiErrorNotice(
          res.summary
            ? `Search returned sources, but no direct downloadable product image preview was extractable. Try refining Brand / Size or upload photos in Bulk Photo Manager.`
            : 'No verified product image suggestions returned for this query.'
        );
      }
    } catch (err: any) {
      setAiErrorNotice(err?.message || 'AI Product Image Finder could not complete search.');
    } finally {
      setSearchingAi(false);
    }
  };

  const handleApproveAiSuggestion = async (suggestion: AiImageSuggestion) => {
    if (!selectedAiProductId) {
      notify('Select a target product first before approving an image.', 'error');
      return;
    }
    setApprovingSuggestionId(suggestion.id);
    try {
      await apiFetch<{ url: string; product: Product | null }>('/api/products/ai-image-finder/approve', {
        method: 'POST',
        json: {
          product_id: selectedAiProductId,
          image_url: suggestion.image_url,
        },
      });
      const target = products.find((p) => p.id === selectedAiProductId);
      notify(`Saved approved image to "${target?.english_name || 'product'}".`, 'success');
      setAiSuggestions((prev) => prev.filter((s) => s.id !== suggestion.id));
      await onReloadProducts();
    } catch (err: any) {
      notify(err?.message || 'Could not verify and save approved image.', 'error');
    } finally {
      setApprovingSuggestionId(null);
    }
  };

  const handleRejectAiSuggestion = (id: string) => {
    setAiSuggestions((prev) => prev.filter((s) => s.id !== id));
  };

  // =========================================================================
  // HANDLERS: SECTION 4 – BULK PHOTO UPLOAD (50–100+ FILES IN BATCHES)
  // =========================================================================
  const handleBulkPhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    if (fileList.length === 0) return;

    const BATCH_SIZE = 20;
    const totalBatches = Math.ceil(fileList.length / BATCH_SIZE);
    setUploadingPhotos(true);
    setUploadProgress({ done: 0, total: fileList.length, batch: 1, batches: totalBatches });
    const accumulated: BulkPhotoMatch[] = [];

    try {
      const token = getAuthToken();
      for (let b = 0; b < totalBatches; b += 1) {
        const chunk = fileList.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
        setUploadProgress({
          done: b * BATCH_SIZE,
          total: fileList.length,
          batch: b + 1,
          batches: totalBatches,
        });

        const fd = new FormData();
        chunk.forEach((f) => fd.append('images', f));

        const res = await fetch('/api/products/bulk-photos', {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || `Batch ${b + 1} failed.`);
        }
        if (Array.isArray(data.matches)) {
          accumulated.push(...data.matches);
        }
      }

      setPhotoMatches((prev) => [...accumulated, ...prev]);
      const exactCount = accumulated.filter((m) => m.confidence === 'exact').length;
      const suggestedCount = accumulated.filter((m) => m.confidence === 'suggested').length;
      notify(
        `Uploaded ${accumulated.length} photo(s): ${exactCount} exact match, ${suggestedCount} AI/smart suggestion.`,
        'success'
      );
      setSection('bulk_photos');
    } catch (err: any) {
      if (accumulated.length > 0) {
        setPhotoMatches((prev) => [...accumulated, ...prev]);
      }
      notify(err?.message || 'Bulk photo upload interrupted.', 'error');
    } finally {
      setUploadingPhotos(false);
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  const handleAssignMatchProduct = (index: number, productId: number | null) => {
    const prod = productId ? products.find((p) => p.id === productId) : undefined;
    setPhotoMatches((prev) =>
      prev.map((m, i) =>
        i === index
          ? {
              ...m,
              matched_product_id: prod ? prod.id : null,
              matched_product_name: prod?.english_name,
              matched_product_code: prod?.product_code,
              approved: Boolean(prod),
            }
          : m
      )
    );
  };

  const togglePhotoApproval = (index: number) => {
    setPhotoMatches((prev) =>
      prev.map((m, i) =>
        i === index && m.matched_product_id
          ? { ...m, approved: !m.approved }
          : m
      )
    );
  };

  const approvedPhotoCount = useMemo(
    () => photoMatches.filter((m) => m.approved && m.matched_product_id).length,
    [photoMatches]
  );

  const filteredPhotoMatches = useMemo(() => {
    return photoMatches
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (photoFilter === 'exact') return item.confidence === 'exact';
        if (photoFilter === 'suggested') return item.confidence === 'suggested';
        if (photoFilter === 'unmatched') return !item.matched_product_id;
        return true;
      });
  }, [photoMatches, photoFilter]);

  const handleApproveSelectedPhotos = async () => {
    const assignments = photoMatches
      .filter((m) => m.approved && m.matched_product_id)
      .map((m) => ({ product_id: m.matched_product_id!, image_url: m.image_url }));

    if (assignments.length === 0) {
      notify('Select at least one matched photo to save.', 'error');
      return;
    }

    setApprovingBatch(true);
    try {
      const res = await apiFetch<{ updated_count: number }>('/api/products/bulk-photos/approve', {
        method: 'POST',
        json: { assignments },
      });
      notify(`Saved ${res.updated_count} product photo(s) to live catalog.`, 'success');
      const approvedUrls = new Set(assignments.map((a) => a.image_url));
      setPhotoMatches((prev) => prev.filter((m) => !approvedUrls.has(m.image_url)));
      await onReloadProducts();
    } catch (err: any) {
      notify(err?.message || 'Could not save approved photos.', 'error');
    } finally {
      setApprovingBatch(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-600">
        Bulk Excel import and AI product image management require Product Management or Admin access.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Studio Sub-Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Bulk Product Manager &amp; AI Image Studio
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Download structured Excel templates, validate &amp; edit spreadsheets inline, find packaging photos with AI, or match 50–100+ local photos at once.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start lg:self-auto">
          {(
            [
              ['templates', '1. Excel Templates (A–E)', FileSpreadsheet],
              ['import', `2. Upload & Validate${validationRows.length ? ` (${validationRows.length})` : ''}`, Upload],
              ['ai_finder', '3. AI Image Finder', Sparkles],
              ['bulk_photos', `4. Bulk Photos${photoMatches.length ? ` (${photoMatches.length})` : ''}`, ImagePlus],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                section === key ? 'bg-white text-[#4C1D95] shadow-sm font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION 1: DOWNLOAD EXCEL TEMPLATES (A–E + ZIP) */}
      {section === 'templates' && (
        <div className="space-y-4">
          <div className="bg-gradient-to-r from-[#0F172A] to-[#4C1D95] text-white rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-violet-200">
                Real .XLSX Workbooks · Frozen Headers · Dropdowns · Instructions Sheet
              </p>
              <h3 className="font-display text-lg font-bold mt-1">
                Download Ready-to-Use Dhanam Stores Excel Templates
              </h3>
              <p className="text-xs text-slate-200 mt-1 max-w-2xl leading-relaxed">
                Every workbook contains frozen header rows, auto-filters, color-coded mandatory columns, category &amp; unit Excel dropdowns, real catalog reference rows, and a built-in Instructions sheet.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={downloadingKey !== null}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap shrink-0 shadow-sm"
            >
              <Archive className="w-4 h-4" />
              {downloadingKey === 'zip' ? 'Bundling ZIP...' : 'Download All Templates (ZIP)'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {TEMPLATE_METAS.map((meta) => {
              const mandatoryCols = meta.columns.filter((c) => c.required).map((c) => c.header);
              return (
                <div
                  key={meta.type}
                  className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-4 hover:border-violet-300 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-block font-mono text-[11px] font-bold text-[#4C1D95] bg-violet-50 border border-violet-200 rounded px-2 py-0.5">
                          Template {meta.code}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900 mt-1.5">{meta.title}</h4>
                      </div>
                      <FileSpreadsheet className="w-5 h-5 text-[#5B21B6] shrink-0" />
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{meta.subtitle}</p>
                    <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                      <p className="font-medium text-slate-700">
                        {meta.columns.length} columns · Mandatory:
                      </p>
                      <p className="text-[#5B21B6] font-medium leading-relaxed">
                        {mandatoryCols.join(', ')}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={downloadingKey !== null}
                      onClick={() => handleDownloadTemplate(meta.type)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-medium"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {downloadingKey === meta.type ? 'Generating...' : 'Download .XLSX'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTemplateType(meta.type);
                        setSection('import');
                      }}
                      className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      Import
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 2: EXCEL UPLOAD, VALIDATION PREVIEW, INLINE EDIT & SAFE COMMIT */}
      {section === 'import' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Template Format
                </label>
                <select
                  value={templateType}
                  onChange={(e) => {
                    const next = e.target.value as ExcelTemplateType;
                    setTemplateType(next);
                    if (validationRows.length > 0) {
                      runServerValidation(
                        next,
                        validationRows.map((r) => ({ ...r.data, __rowNum: r.row_num }))
                      );
                    }
                  }}
                  className="h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white font-medium text-slate-800"
                >
                  {TEMPLATE_METAS.map((m) => (
                    <option key={m.type} value={m.type}>
                      Template {m.code}: {m.title}
                    </option>
                  ))}
                </select>
              </div>
              {uploadedFileName && (
                <div className="text-xs pt-4 text-slate-600">
                  File: <strong className="font-mono text-slate-900">{uploadedFileName}</strong>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadTemplate(templateType)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                Template {activeTemplateMeta.code}
              </button>
              <button
                type="button"
                onClick={() => excelInputRef.current?.click()}
                disabled={validating}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-semibold"
              >
                <Upload className="w-3.5 h-3.5" />
                {validating ? 'Validating...' : 'Upload Filled Excel (.xlsx)'}
              </button>
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleExcelSelected}
              />
            </div>
          </div>

          {commitSummary && (
            <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  Import committed: <strong>{commitSummary.created_count}</strong> new product(s) created,{' '}
                  <strong>{commitSummary.updated_count}</strong> updated,{' '}
                  <strong>{commitSummary.rejected_count}</strong> rejected.
                </span>
              </div>
              {commitSummary.rejected_count > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadErrors}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-red-700 hover:bg-red-800 text-white font-medium"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Rejected Rows (.xlsx)
                </button>
              )}
            </div>
          )}

          {validationRows.length === 0 ? (
            <div className="border-2 border-dashed border-slate-200 rounded-xl py-12 px-6 text-center space-y-2.5">
              <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                Upload any filled Dhanam Stores Excel workbook to preview &amp; validate
              </p>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Duplicate barcodes, missing required fields, and invalid numbers are flagged before anything touches the store database. You can fix invalid cells directly inside the preview table.
              </p>
              <button
                type="button"
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-medium mt-2"
              >
                <Upload className="w-3.5 h-3.5" />
                Choose .XLSX File
              </button>
            </div>
          ) : (
            <>
              {/* Validation Counts & Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="text-slate-600">
                    Total Rows: <strong className="font-mono text-slate-900">{validationCounts.total}</strong>
                  </span>
                  <span className="text-emerald-700 font-medium">
                    New Ready: <strong className="font-mono">{validationCounts.valid}</strong>
                  </span>
                  <span className="text-amber-700 font-medium">
                    Overwrite Warnings: <strong className="font-mono">{validationCounts.overwrite}</strong>
                  </span>
                  <span className="text-red-700 font-medium">
                    Errors: <strong className="font-mono">{validationCounts.error}</strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {dirtyEdits && (
                    <button
                      type="button"
                      onClick={handleRevalidateEdited}
                      disabled={validating}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Re-validate Edited Rows
                    </button>
                  )}
                  {validationCounts.error > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadErrors}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 font-medium"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Error Rows (.xlsx)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCommitImport}
                    disabled={
                      committing ||
                      validating ||
                      dirtyEdits ||
                      validationCounts.valid + validationCounts.overwrite === 0 ||
                      (validationCounts.overwrite > 0 && !confirmOverwrite)
                    }
                    className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-50 text-white font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {committing
                      ? 'Committing...'
                      : `Commit ${validationCounts.valid + validationCounts.overwrite} Valid Row(s)`}
                  </button>
                </div>
              </div>

              {/* Explicit Overwrite Confirmation Gate */}
              {validationCounts.overwrite > 0 && (
                <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 flex items-start gap-2.5 text-xs text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="font-semibold">
                      {validationCounts.overwrite} row(s) match existing products in Dhanam Stores inventory.
                    </p>
                    <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                      <input
                        type="checkbox"
                        checked={confirmOverwrite}
                        onChange={(e) => setConfirmOverwrite(e.target.checked)}
                        className="rounded accent-amber-700"
                      />
                      I confirm overwriting existing store records (prices / stock / barcodes / photos) for matched rows.
                    </label>
                  </div>
                </div>
              )}

              {/* Editable Validation Preview Table */}
              <div className="max-h-[420px] overflow-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0 z-10">
                    <tr>
                      <th className="px-2.5 py-2 text-left font-medium w-12">Row</th>
                      <th className="px-2.5 py-2 text-left font-medium min-w-[210px]">Status / Validation</th>
                      {editableColumns.map((col) => (
                        <th key={col.key} className="px-2.5 py-2 text-left font-medium whitespace-nowrap">
                          {col.header}
                          {col.required && <span className="text-red-600 ml-0.5">*</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validationRows.map((r, rIdx) => {
                      const rowBg =
                        r.status === 'error'
                          ? 'bg-red-50/70'
                          : r.status === 'overwrite_warning'
                          ? 'bg-amber-50/60'
                          : '';
                      return (
                        <tr key={`${r.row_num}-${rIdx}`} className={rowBg}>
                          <td className="px-2.5 py-2 font-mono text-slate-500">{r.row_num}</td>
                          <td className="px-2.5 py-2">
                            {r.status === 'error' ? (
                              <div className="space-y-0.5 text-red-700 font-medium">
                                <span className="inline-flex items-center gap-1">
                                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                                  Error
                                </span>
                                {r.errors.map((errMsg, eIdx) => (
                                  <p key={eIdx} className="text-[11px] leading-snug">
                                    • {errMsg}
                                  </p>
                                ))}
                              </div>
                            ) : r.status === 'overwrite_warning' ? (
                              <div className="space-y-0.5 text-amber-800">
                                <span className="inline-flex items-center gap-1 font-semibold">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  Overwrite Match
                                </span>
                                <p className="text-[11px] leading-snug">{r.overwrite_note}</p>
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Ready (New)
                              </span>
                            )}
                          </td>
                          {editableColumns.map((col) => {
                            const val = r.data?.[col.key] ?? '';
                            return (
                              <td key={col.key} className="px-1.5 py-1.5">
                                <input
                                  type="text"
                                  value={String(val)}
                                  onChange={(e) => handleInlineCellEdit(rIdx, col.key, e.target.value)}
                                  className={`h-7 px-2 rounded border text-xs w-32 bg-white ${
                                    r.status === 'error' && col.required && !String(val).trim()
                                      ? 'border-red-400 bg-red-50'
                                      : 'border-slate-200 focus:border-[#5B21B6]'
                                  }`}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* SECTION 3: AI PRODUCT IMAGE FINDER */}
      {section === 'ai_finder' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="border-b border-slate-200 pb-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#5B21B6]" />
              AI Product Image Finder (Verified Packaging Preview + Admin Approval)
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Searches live web product listings by name, brand, and size using server-side Gemini Search Grounding. Preview and explicitly approve an image before it saves into Dhanam Stores local storage.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="lg:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Target Store Product</label>
              <select
                value={selectedAiProductId}
                onChange={(e) => handleSelectAiProduct(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white"
              >
                <option value={0}>Select a store product...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.english_name} ({p.product_code}){p.image_url ? ' · Has Photo' : ' · No Photo'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Brand</label>
              <input
                value={aiBrand}
                onChange={(e) => setAiBrand(e.target.value)}
                placeholder="e.g., Aashirvaad, Tata, Hamam"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Product Size</label>
              <input
                value={aiSize}
                onChange={(e) => setAiSize(e.target.value)}
                placeholder="e.g., 1 kg, 500 ml, 200 g"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Product Name</label>
              <input
                value={aiProductName}
                onChange={(e) => setAiProductName(e.target.value)}
                placeholder="e.g., Gold Winner Sunflower Oil"
                className="w-full h-9 px-3 rounded-lg border border-slate-300"
              />
            </div>
            <div className="sm:col-span-2 flex items-end gap-2">
              <div className="flex-1">
                <label className="block font-medium text-slate-700 mb-1">Custom Search Override (Optional)</label>
                <input
                  value={aiCustomQuery}
                  onChange={(e) => setAiCustomQuery(e.target.value)}
                  placeholder="Optional exact packaging search keywords"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300"
                />
              </div>
              <button
                type="button"
                onClick={handleFindAiImages}
                disabled={searchingAi}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white font-semibold whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" />
                {searchingAi ? 'Searching...' : 'Find Images (AI)'}
              </button>
            </div>
          </div>

          {aiErrorNotice && (
            <div className="p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>{aiErrorNotice}</span>
            </div>
          )}

          {aiSuggestions.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {aiSuggestions.map((s) => (
                <div
                  key={s.id}
                  className="border border-slate-200 rounded-xl overflow-hidden bg-white flex flex-col"
                >
                  <div className="h-44 bg-slate-100 flex items-center justify-center overflow-hidden border-b border-slate-200">
                    <SafeImage
                      src={s.image_url}
                      alt={s.title}
                      fallbackLabel={s.source_domain}
                      className="w-full h-full object-contain bg-white"
                    />
                  </div>
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 line-clamp-2">{s.title}</p>
                      <p className="text-[11px] font-mono text-[#5B21B6] mt-1">{s.source_domain}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{s.note}</p>
                    </div>
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={approvingSuggestionId === s.id || !selectedAiProductId}
                        onClick={() => handleApproveAiSuggestion(s)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-50 text-white font-semibold"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {approvingSuggestionId === s.id ? 'Saving...' : 'Approve & Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRejectAiSuggestion(s.id)}
                        className="inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-red-50 hover:text-red-700 text-slate-600 font-medium"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 4: BULK LOCAL PHOTO UPLOAD (50–100+ PHOTOS) */}
      {section === 'bulk_photos' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FolderUp className="w-4 h-4 text-[#5B21B6]" />
                Bulk Photo Upload &amp; Smart Catalog Matching (50–100+ Images)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Select dozens or 100+ local photos at once. Exact matches by Barcode, Product ID, or Product Name are auto-selected; AI-suggested matches always require your approval before saving.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={uploadingPhotos}
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-semibold"
              >
                <ImagePlus className="w-4 h-4" />
                {uploadingPhotos ? 'Uploading Batches...' : 'Select Bulk Photos'}
              </button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleBulkPhotoUpload}
              />
            </div>
          </div>

          {uploadProgress && (
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between font-medium text-slate-700">
                <span>
                  Uploading batch {uploadProgress.batch} of {uploadProgress.batches} ({uploadProgress.total} files total)...
                </span>
                <span className="font-mono">
                  {Math.min(100, Math.round((uploadProgress.done / Math.max(1, uploadProgress.total)) * 100))}%
                </span>
              </div>
              <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#5B21B6] transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((uploadProgress.batch / Math.max(1, uploadProgress.batches)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}

          {photoMatches.length === 0 ? (
            <div className="border-2 border-dashed border-slate-200 rounded-xl py-12 px-6 text-center space-y-2.5">
              <ImagePlus className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                Upload 50–100+ local product photos in one selection
              </p>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Name files with barcode (e.g. <code>8901234560105.jpg</code>), SKU (e.g. <code>DHN-P0001.jpg</code>), or product name (e.g. <code>ponni_boiled_rice.jpg</code>). Unmatched files receive AI/keyword suggestions for your manual review.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
                  {(
                    [
                      ['all', `All (${photoMatches.length})`],
                      ['exact', `Exact (${photoMatches.filter((m) => m.confidence === 'exact').length})`],
                      ['suggested', `Needs Approval (${photoMatches.filter((m) => m.confidence === 'suggested').length})`],
                      ['unmatched', `Unmatched (${photoMatches.filter((m) => !m.matched_product_id).length})`],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPhotoFilter(k)}
                      className={`px-2.5 py-1 rounded-md font-medium ${
                        photoFilter === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPhotoMatches([])}
                    className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Clear Queue
                  </button>
                  <button
                    type="button"
                    disabled={approvingBatch || approvedPhotoCount === 0}
                    onClick={handleApproveSelectedPhotos}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {approvingBatch ? 'Saving Photos...' : `Approve & Save Selected (${approvedPhotoCount})`}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[520px] overflow-y-auto pr-1">
                {filteredPhotoMatches.map(({ item, idx }) => (
                  <div
                    key={`${item.image_url}-${idx}`}
                    className={`border rounded-xl p-3 flex items-center gap-3 text-xs ${
                      item.approved
                        ? 'border-emerald-300 bg-emerald-50/40'
                        : item.confidence === 'suggested'
                        ? 'border-amber-300 bg-amber-50/30'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <SafeImage
                      src={item.image_url}
                      alt={item.filename}
                      className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
                    />
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-mono font-semibold text-slate-900 truncate" title={item.filename}>
                          {item.filename}
                        </p>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            item.confidence === 'exact'
                              ? 'text-emerald-700'
                              : item.confidence === 'suggested'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {item.confidence === 'exact'
                            ? `Exact (${item.match_type})`
                            : item.confidence === 'suggested'
                            ? 'Needs Approval'
                            : 'Unmatched'}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-500 truncate">{item.reason}</p>

                      <div className="flex items-center gap-2">
                        <select
                          value={item.matched_product_id || 0}
                          onChange={(e) => handleAssignMatchProduct(idx, Number(e.target.value) || null)}
                          className="flex-1 h-8 px-2 rounded border border-slate-300 bg-white text-xs min-w-0"
                        >
                          <option value={0}>— Assign target product —</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.english_name} ({p.product_code})
                            </option>
                          ))}
                        </select>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-700 shrink-0">
                          <input
                            type="checkbox"
                            disabled={!item.matched_product_id}
                            checked={Boolean(item.approved && item.matched_product_id)}
                            onChange={() => togglePhotoApproval(idx)}
                            className="rounded accent-[#5B21B6]"
                          />
                          Approve
                        </label>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
