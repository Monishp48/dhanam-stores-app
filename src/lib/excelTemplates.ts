import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  PRODUCT_CATEGORIES,
  PRODUCT_UNITS,
  type ExcelTemplateType,
  type Product,
} from '../types';

export interface TemplateColumnSpec {
  header: string;
  key: string;
  width: number;
  required: boolean;
  description: string;
  validationList?: string[];
  numFmt?: string;
}

export interface TemplateMeta {
  type: ExcelTemplateType;
  code: string;
  title: string;
  filename: string;
  sheetName: string;
  subtitle: string;
  columns: TemplateColumnSpec[];
}

export const TEMPLATE_METAS: TemplateMeta[] = [
  {
    type: 'complete_import',
    code: 'A',
    title: 'Complete Product Import Template',
    filename: 'dhanam-A-complete-product-import.xlsx',
    sheetName: 'Products_Import',
    subtitle: 'Create new products or update complete catalog entries with prices, stock, brand, size & categories.',
    columns: [
      { header: 'Product ID', key: 'product_code', width: 14, required: false, description: 'Leave blank for new items (auto-generated), or enter existing SKU e.g. DHN-P0001 to update.' },
      { header: 'Product Name English', key: 'english_name', width: 28, required: true, description: 'Mandatory product name in English.' },
      { header: 'Product Name Tamil', key: 'tamil_name', width: 24, required: false, description: 'Optional Tamil name shown on bills and storefront.' },
      { header: 'Barcode', key: 'barcode', width: 18, required: false, description: 'Optional EAN-13 (13 digits) or CODE128 barcode; must be unique.' },
      { header: 'Category', key: 'category', width: 18, required: true, description: 'Select store category from dropdown.', validationList: [...PRODUCT_CATEGORIES] },
      { header: 'Brand', key: 'brand', width: 16, required: false, description: 'Manufacturer or brand name (used by AI Image Finder).' },
      { header: 'Product Size', key: 'product_size', width: 15, required: false, description: 'Pack weight/volume label e.g. 1 kg, 500 ml, 250 g.' },
      { header: 'Unit', key: 'unit', width: 12, required: true, description: 'Billing unit from dropdown (kg, g, l, ml, pcs, pack, box, can, dozen, bundle).', validationList: [...PRODUCT_UNITS] },
      { header: 'Buying Price', key: 'buying_price', width: 15, required: false, description: 'Purchase cost in ₹ (non-negative number).', numFmt: '0.00' },
      { header: 'Retail Selling Price', key: 'selling_price', width: 20, required: true, description: 'Mandatory retail selling price in ₹.', numFmt: '0.00' },
      { header: 'Wholesale Price', key: 'wholesale_price', width: 17, required: false, description: 'Wholesale price in ₹ (defaults to retail price if blank).', numFmt: '0.00' },
      { header: 'Opening Stock', key: 'stock_quantity', width: 16, required: false, description: 'Initial available stock quantity.', numFmt: '0.00' },
      { header: 'Minimum Stock', key: 'low_stock_threshold', width: 16, required: false, description: 'Low stock alert threshold.', numFmt: '0.00' },
      { header: 'Rack Number', key: 'rack_number', width: 14, required: false, description: 'Store shelf / aisle location e.g. A-1.' },
      { header: 'Supplier Name', key: 'supplier_name', width: 20, required: false, description: 'Primary supplier name.' },
      { header: 'Expiry Date', key: 'expiry_date', width: 15, required: false, description: 'Optional YYYY-MM-DD expiry date.' },
      { header: 'Image Filename', key: 'image_filename', width: 22, required: false, description: 'Optional local photo filename or uploaded URL.' },
    ],
  },
  {
    type: 'barcode_import',
    code: 'B',
    title: 'Barcode Import Template',
    filename: 'dhanam-B-barcode-import.xlsx',
    sheetName: 'Barcode_Import',
    subtitle: 'Assign or update verified EAN-13 or CODE128 barcodes for existing store products.',
    columns: [
      { header: 'Product ID', key: 'product_code', width: 16, required: true, description: 'Existing SKU code e.g. DHN-P0001.' },
      { header: 'Product Name', key: 'english_name', width: 30, required: true, description: 'Product English name for verification.' },
      { header: 'Existing Barcode', key: 'barcode', width: 22, required: true, description: 'Barcode value to assign (unique across catalog).' },
      { header: 'Barcode Format', key: 'barcode_format', width: 18, required: true, description: 'Select CODE128 or EAN13 from dropdown.', validationList: ['CODE128', 'EAN13'] },
    ],
  },
  {
    type: 'price_update',
    code: 'C',
    title: 'Bulk Price Update Template',
    filename: 'dhanam-C-bulk-price-update.xlsx',
    sheetName: 'Price_Update',
    subtitle: 'Safely revise retail and wholesale prices across multiple SKUs with explicit confirmation.',
    columns: [
      { header: 'Product ID', key: 'product_code', width: 16, required: true, description: 'Existing SKU code e.g. DHN-P0001.' },
      { header: 'Product Name', key: 'english_name', width: 30, required: true, description: 'Product English name.' },
      { header: 'Current Selling Price', key: 'current_selling_price', width: 22, required: false, description: 'Reference only — shows current DB price.', numFmt: '0.00' },
      { header: 'New Selling Price', key: 'selling_price', width: 20, required: true, description: 'Mandatory updated retail price in ₹.', numFmt: '0.00' },
      { header: 'New Wholesale Price', key: 'wholesale_price', width: 22, required: false, description: 'Updated wholesale price in ₹.', numFmt: '0.00' },
    ],
  },
  {
    type: 'stock_update',
    code: 'D',
    title: 'Bulk Stock Update Template',
    filename: 'dhanam-D-bulk-stock-update.xlsx',
    sheetName: 'Stock_Update',
    subtitle: 'Update stock quantities and rack locations after physical stock count.',
    columns: [
      { header: 'Product ID', key: 'product_code', width: 16, required: true, description: 'Existing SKU code e.g. DHN-P0001.' },
      { header: 'Product Name', key: 'english_name', width: 30, required: true, description: 'Product English name.' },
      { header: 'Current Stock', key: 'current_stock', width: 16, required: false, description: 'Reference only — current DB stock.', numFmt: '0.00' },
      { header: 'New Stock', key: 'stock_quantity', width: 16, required: true, description: 'Mandatory verified new stock quantity.', numFmt: '0.00' },
      { header: 'Unit', key: 'unit', width: 12, required: false, description: 'Measurement unit from dropdown.', validationList: [...PRODUCT_UNITS] },
      { header: 'Rack Number', key: 'rack_number', width: 16, required: false, description: 'Shelf or rack location e.g. A-2.' },
    ],
  },
  {
    type: 'image_mapping',
    code: 'E',
    title: 'Product Image Mapping Template',
    filename: 'dhanam-E-product-image-mapping.xlsx',
    sheetName: 'Image_Mapping',
    subtitle: 'Map local uploaded photo URLs or web image URLs to existing store products.',
    columns: [
      { header: 'Product ID', key: 'product_code', width: 16, required: true, description: 'Existing SKU code e.g. DHN-P0001.' },
      { header: 'Product Name', key: 'english_name', width: 30, required: true, description: 'Product English name.' },
      { header: 'Barcode', key: 'barcode', width: 18, required: false, description: 'Optional barcode reference.' },
      { header: 'Image Filename', key: 'image_filename', width: 24, required: false, description: 'Original photo filename e.g. ponni_rice.jpg.' },
      { header: 'Image URL', key: 'image_url', width: 42, required: true, description: 'Local /api/uploads/images/... path or https:// image URL.' },
    ],
  },
];

function colIndexToLetter(colNum: number): string {
  let num = colNum;
  let letters = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters;
}

function buildSampleRows(
  type: ExcelTemplateType,
  products: Product[]
): Array<Record<string, any>> {
  const sampleCatalog = products.slice(0, 5);

  if (type === 'complete_import') {
    return [
      {
        product_code: '',
        english_name: 'Ponni Boiled Rice 5kg',
        tamil_name: 'பொன்னி புழுங்கல் அரிசி 5kg',
        barcode: '8901234560105',
        category: 'Grocery',
        brand: 'Dhanam Select',
        product_size: '5 kg',
        unit: 'pack',
        buying_price: 270,
        selling_price: 310,
        wholesale_price: 290,
        stock_quantity: 25,
        low_stock_threshold: 5,
        rack_number: 'A-1',
        supplier_name: 'Erode Rice Mill',
        expiry_date: '2027-06-30',
        image_filename: 'ponni_rice_5kg.jpg',
      },
      {
        product_code: '',
        english_name: 'Fresh Farm Tomato',
        tamil_name: 'நாட்டு தக்காளி',
        barcode: '',
        category: 'Vegetables',
        brand: 'Farm Fresh',
        product_size: '1 kg',
        unit: 'kg',
        buying_price: 42,
        selling_price: 60,
        wholesale_price: 52,
        stock_quantity: 40,
        low_stock_threshold: 8,
        rack_number: 'V-1',
        supplier_name: 'Annur Mandi',
        expiry_date: '',
        image_filename: 'tomato.jpg',
      },
    ];
  }

  if (sampleCatalog.length > 0) {
    return sampleCatalog.map((p) => {
      if (type === 'barcode_import') {
        return {
          product_code: p.product_code,
          english_name: p.english_name,
          barcode: p.barcode || '',
          barcode_format: p.barcode_format || 'CODE128',
        };
      }
      if (type === 'price_update') {
        return {
          product_code: p.product_code,
          english_name: p.english_name,
          current_selling_price: p.selling_price,
          selling_price: p.selling_price,
          wholesale_price: p.wholesale_price,
        };
      }
      if (type === 'stock_update') {
        return {
          product_code: p.product_code,
          english_name: p.english_name,
          current_stock: p.stock_quantity,
          stock_quantity: p.stock_quantity,
          unit: p.unit,
          rack_number: p.rack_number || '',
        };
      }
      return {
        product_code: p.product_code,
        english_name: p.english_name,
        barcode: p.barcode || '',
        image_filename: '',
        image_url: p.image_url || '',
      };
    });
  }

  // Clean fallback samples if catalog has zero items yet
  if (type === 'barcode_import') {
    return [
      { product_code: 'DHN-P0001', english_name: 'Dhanam Waters 20L Can', barcode: '8906001200017', barcode_format: 'EAN13' },
    ];
  }
  if (type === 'price_update') {
    return [
      { product_code: 'DHN-P0001', english_name: 'Dhanam Waters 20L Can', current_selling_price: 40, selling_price: 42, wholesale_price: 38 },
    ];
  }
  if (type === 'stock_update') {
    return [
      { product_code: 'DHN-P0001', english_name: 'Dhanam Waters 20L Can', current_stock: 100, stock_quantity: 120, unit: 'can', rack_number: 'WTR-1' },
    ];
  }
  return [
    { product_code: 'DHN-P0001', english_name: 'Dhanam Waters 20L Can', barcode: '8906001200017', image_filename: 'water_can_20l.jpg', image_url: '' },
  ];
}

export async function buildTemplateWorkbookBuffer(
  type: ExcelTemplateType,
  opts?: { products?: Product[]; categories?: string[]; units?: string[] }
): Promise<ArrayBuffer> {
  const meta = TEMPLATE_METAS.find((m) => m.type === type);
  if (!meta) throw new Error(`Unknown template type: ${type}`);

  const categories = opts?.categories?.length ? opts.categories : [...PRODUCT_CATEGORIES];
  const units = opts?.units?.length ? opts.units : [...PRODUCT_UNITS];

  const wb = new ExcelJS.Workbook();
  wb.creator = 'DHANAM STORES';
  wb.created = new Date();

  // 1) Main Data Worksheet
  const ws = wb.addWorksheet(meta.sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  ws.columns = meta.columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  meta.columns.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: col.required ? 'FF174D35' : 'FF252B27' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F172A' } },
      bottom: { style: 'medium', color: { argb: 'FFD97706' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
    if (col.required) {
      cell.note = `MANDATORY FIELD: ${col.description}`;
    }
  });

  // Auto-filter on header row
  ws.autoFilter = `A1:${colIndexToLetter(meta.columns.length)}1`;

  // Populate sample / live catalog rows
  const sampleRows = buildSampleRows(type, opts?.products || []);
  sampleRows.forEach((rowObj) => {
    const r = ws.addRow(rowObj);
    r.height = 22;
    meta.columns.forEach((col, cIdx) => {
      const cell = r.getCell(cIdx + 1);
      cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF0F172A' } };
      if (col.numFmt) cell.numFmt = col.numFmt;
      if (col.required) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFAF8F0' },
        };
      }
    });
  });

  // Add Excel Data Validation Dropdowns on rows 2..500 for Category / Unit / Barcode Format
  meta.columns.forEach((col, idx) => {
    const list =
      col.key === 'category'
        ? categories
        : col.key === 'unit'
        ? units
        : col.validationList;
    if (!list || list.length === 0) return;

    const formula = `"${list.map((v) => v.replace(/"/g, '')).join(',')}"`;
    if (formula.length > 250) return;
    const colLetter = colIndexToLetter(idx + 1);
    for (let rNum = 2; rNum <= 500; rNum += 1) {
      ws.getCell(`${colLetter}${rNum}`).dataValidation = {
        type: 'list',
        allowBlank: !col.required,
        formulae: [formula],
        showErrorMessage: true,
        errorStyle: 'warning',
        errorTitle: `Invalid ${col.header}`,
        error: `Choose one of: ${list.join(', ')}`,
      };
    }
  });

  // 2) Instructions Worksheet
  const inst = wb.addWorksheet('Instructions', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  inst.columns = [
    { width: 26 },
    { width: 16 },
    { width: 56 },
  ];

  inst.mergeCells('A1:C1');
  const titleCell = inst.getCell('A1');
  titleCell.value = `DHANAM STORES — ${meta.title}`;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
  inst.getRow(1).height = 28;

  inst.mergeCells('A2:C2');
  const subCell = inst.getCell('A2');
  subCell.value = `${meta.subtitle} Mandatory columns have forest green headers in "${meta.sheetName}". Do not rename column headers.`;
  subCell.font = { name: 'Calibri', size: 10.5, italic: true, color: { argb: 'FF334155' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
  inst.getRow(2).height = 24;

  const instHeader = inst.getRow(3);
  instHeader.values = ['Column Name', 'Required', 'Format & Usage Guide'];
  instHeader.height = 22;
  instHeader.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  });

  meta.columns.forEach((col) => {
    const row = inst.addRow([
      col.header,
      col.required ? 'MANDATORY' : 'Optional',
      col.description,
    ]);
    row.getCell(2).font = {
      name: 'Calibri',
      size: 10.5,
      bold: col.required,
      color: { argb: col.required ? 'FF174D35' : 'FF64748B' },
    };
  });

  inst.addRow([]);
  inst.addRow(['Template Safety Note', 'INFO', 'Existing products, prices, and stock are never overwritten unless you explicitly confirm overwrite warnings during upload preview.']);

  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadExcelTemplate(
  type: ExcelTemplateType,
  opts?: { products?: Product[]; categories?: string[]; units?: string[] }
): Promise<void> {
  const meta = TEMPLATE_METAS.find((m) => m.type === type);
  if (!meta) throw new Error('Unknown template.');
  const buf = await buildTemplateWorkbookBuffer(type, opts);
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, meta.filename);
}

export async function downloadAllTemplatesZip(
  opts?: { products?: Product[]; categories?: string[]; units?: string[] }
): Promise<void> {
  const zip = new JSZip();
  for (const meta of TEMPLATE_METAS) {
    const buf = await buildTemplateWorkbookBuffer(meta.type, opts);
    zip.file(meta.filename, buf);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, 'dhanam-stores-excel-templates.zip');
}

export async function exportRejectedRowsXlsx(
  templateType: ExcelTemplateType,
  rejected: Array<{ row_num: number; reason: string; data: Record<string, any> }>
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Error_Report', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const sampleDataKeys = Object.keys(rejected[0]?.data || {});
  ws.columns = [
    { header: 'Excel Row #', key: 'row_num', width: 14 },
    { header: 'Validation Error / Reason', key: 'reason', width: 46 },
    ...sampleDataKeys.map((k) => ({ header: k, key: k, width: 20 })),
  ];

  const hdr = ws.getRow(1);
  hdr.height = 24;
  hdr.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB91C1C' } };
  });

  for (const item of rejected) {
    const r = ws.addRow({
      row_num: item.row_num,
      reason: item.reason,
      ...item.data,
    });
    r.getCell(2).font = { color: { argb: 'FF991B1B' }, bold: true };
  }

  ws.autoFilter = `A1:${colIndexToLetter(2 + sampleDataKeys.length)}1`;
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `dhanam-import-errors-${templateType}.xlsx`);
}

export function detectExcelTemplateType(headers: string[]): ExcelTemplateType | null {
  const norm = new Set(headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, '')));
  if (norm.has('retailsellingprice') || norm.has('openingstock') || norm.has('productnameenglish')) {
    return 'complete_import';
  }
  if (norm.has('existingbarcode') && norm.has('barcodeformat')) {
    return 'barcode_import';
  }
  if (norm.has('newsellingprice') || norm.has('currentsellingprice')) {
    return 'price_update';
  }
  if (norm.has('newstock') || norm.has('currentstock')) {
    return 'stock_update';
  }
  if (norm.has('imageurl') || (norm.has('imagefilename') && norm.has('barcode'))) {
    return 'image_mapping';
  }
  if (norm.has('sellingprice') || norm.has('category')) {
    return 'complete_import';
  }
  return null;
}
