import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import type multer from 'multer';
import { z } from 'zod';
import {
  db,
  generatePrintJobCode,
  getStoreSettings,
  nowIso,
} from '../db.ts';
import {
  logAudit,
  requireAnyStaffPermission,
  requireAuth,
  requireRole,
  requireStaffPermission,
  type AuthenticatedRequest,
} from '../auth.ts';

function computeEan13CheckDigit(twelveDigits: string): string {
  const clean = twelveDigits.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(clean[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return code[12] === computeEan13CheckDigit(code.slice(0, 12));
}

function hashAgentToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function authenticatePrintAgent(req: Request, res: Response): { id: number; label: string; printer_name: string } | null {
  const raw = String(req.headers['x-print-agent-token'] || '').trim();
  if (!raw) {
    res.status(401).json({ error: 'Missing X-Print-Agent-Token header.' });
    return null;
  }
  const tokenHash = hashAgentToken(raw);
  const row = db
    .prepare('SELECT id, label, printer_name FROM print_agent_tokens WHERE token_hash = ? AND is_active = 1 LIMIT 1')
    .get(tokenHash) as { id: number; label: string; printer_name: string } | undefined;
  if (!row) {
    res.status(401).json({ error: 'Invalid or revoked print agent token.' });
    return null;
  }
  return row;
}

export function registerUpgradeRoutes(app: Express, imageUpload: multer.Multer): void {
  // =========================================================================
  // SHARED BARCODE LOOKUP & BULK BARCODE GENERATION
  // =========================================================================
  app.get('/api/products/barcode-lookup/:code', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const code = String(req.params.code || '').trim();
    if (!code || code.length < 2 || code.length > 80) {
      res.status(400).json({ found: false, reason: 'invalid', message: 'Barcode format is invalid or too short.' });
      return;
    }

    const row = db
      .prepare('SELECT * FROM products WHERE (barcode = ? OR product_code = ?) ORDER BY is_active DESC, id ASC LIMIT 1')
      .get(code, code) as any;

    if (!row) {
      res.status(404).json({
        found: false,
        reason: 'not_found',
        code,
        message: `Unknown barcode "${code}". No matching product in store database.`,
      });
      return;
    }

    if (!row.is_active) {
      res.status(404).json({
        found: false,
        reason: 'inactive',
        code,
        message: `Product "${row.english_name}" is inactive/archived.`,
      });
      return;
    }

    if (req.user!.role === 'customer' && !row.is_visible) {
      res.status(404).json({
        found: false,
        reason: 'not_found',
        code,
        message: `No visible product found for barcode "${code}".`,
      });
      return;
    }

    const hideFinancials =
      req.user!.role === 'customer' ||
      req.user!.role === 'delivery' ||
      (req.user!.role === 'staff' && !req.user!.permissions.financialAccess);

    if (hideFinancials) {
      const { buying_price: _bp, supplier_id: _sid, supplier_name: _sn, ...pub } = row;
      res.json({ found: true, product: pub });
      return;
    }

    res.json({ found: true, product: row });
  });

  app.post(
    '/api/products/bulk-generate-barcodes',
    requireAuth,
    requireStaffPermission('generateBarcodes'),
    (req: AuthenticatedRequest, res: Response) => {
      const settings = getStoreSettings();
      const format = req.body?.format === 'EAN13' || req.body?.format === 'CODE128'
        ? req.body.format
        : settings.barcode_format || 'CODE128';
      const prefix = String(settings.barcode_prefix || 'DHN')
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase()
        .slice(0, 6) || 'DHN';

      const ts = nowIso();
      const updatedIds: number[] = [];

      db.transaction(() => {
        const missing = db
          .prepare("SELECT id, product_code FROM products WHERE is_active = 1 AND (barcode IS NULL OR TRIM(barcode) = '')")
          .all() as Array<{ id: number; product_code: string }>;

        const used = new Set(
          (db.prepare('SELECT barcode FROM products WHERE barcode IS NOT NULL').all() as Array<{ barcode: string }>).map(
            (r) => String(r.barcode).trim()
          )
        );

        const updateStmt = db.prepare('UPDATE products SET barcode = ?, barcode_format = ?, updated_at = ? WHERE id = ?');

        for (const p of missing) {
          let candidate = '';
          for (let attempt = 0; attempt < 30; attempt += 1) {
            if (format === 'EAN13') {
              const seed = String(890000000000 + p.id * 100 + attempt).slice(0, 12).padStart(12, '8');
              candidate = `${seed}${computeEan13CheckDigit(seed)}`;
            } else {
              const suffix = String(p.id).padStart(5, '0');
              candidate = attempt === 0 ? `${prefix}-${suffix}` : `${prefix}-${suffix}-${attempt}`;
            }
            if (!used.has(candidate)) {
              used.add(candidate);
              break;
            }
          }
          if (candidate) {
            updateStmt.run(candidate, format, ts, p.id);
            updatedIds.push(p.id);
          }
        }
      })();

      const products = updatedIds.length > 0
        ? db.prepare(`SELECT * FROM products WHERE id IN (${updatedIds.map(() => '?').join(',')})`).all(...updatedIds)
        : [];

      logAudit(req, 'bulk_generate_barcodes', 'product', 'batch', { format, count: updatedIds.length });
      res.json({ updated_count: updatedIds.length, format, products });
    }
  );

  app.patch(
    '/api/products/:id/barcode',
    requireAuth,
    requireStaffPermission('generateBarcodes'),
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(id) as any;
      if (!existing) {
        res.status(404).json({ error: 'Product not found.' });
        return;
      }
      const barcode = String(req.body.barcode || '').trim();
      const format = req.body.barcode_format === 'EAN13' ? 'EAN13' : 'CODE128';
      if (!barcode) {
        res.status(400).json({ error: 'Barcode value is required.' });
        return;
      }
      if (format === 'EAN13' && !isValidEan13(barcode)) {
        res.status(400).json({ error: 'EAN-13 barcode must be 13 numeric digits with a valid check digit.' });
        return;
      }
      const dup = db
        .prepare('SELECT id, english_name FROM products WHERE barcode = ? AND id != ? AND is_active = 1')
        .get(barcode, id) as any;
      if (dup) {
        res.status(409).json({ error: `Barcode "${barcode}" is already assigned to "${dup.english_name}".` });
        return;
      }
      db.prepare('UPDATE products SET barcode = ?, barcode_format = ?, updated_at = ? WHERE id = ?').run(
        barcode,
        format,
        nowIso(),
        id
      );
      logAudit(req, 'update_product_barcode', 'product', id, { barcode, format });
      res.json({ product: db.prepare('SELECT * FROM products WHERE id = ?').get(id) });
    }
  );

  // =========================================================================
  // DELIVERY PROOF PHOTO UPLOAD
  // =========================================================================
  app.post(
    '/api/uploads/delivery-proof',
    requireAuth,
    requireRole('admin', 'delivery'),
    imageUpload.single('image'),
    (req: AuthenticatedRequest, res: Response) => {
      if (req.user!.role === 'delivery' && !req.user!.delivery_permissions.can_upload_proof) {
        res.status(403).json({ error: 'Permission denied: delivery proof upload is disabled for your account.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No proof photo uploaded.' });
        return;
      }
      res.status(201).json({ url: `/api/uploads/images/${req.file.filename}` });
    }
  );

  // =========================================================================
  // ADMIN STAFF / DELIVERY ACTIVITY LOGS & SAFE ACCOUNT REMOVAL
  // =========================================================================
  app.get('/api/users/:id/activity', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const user = db.prepare('SELECT id, full_name, role, email, last_login_at, status FROM users WHERE id = ?').get(id) as any;
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const logs = db
      .prepare('SELECT * FROM audit_logs WHERE user_id = ? ORDER BY id DESC LIMIT 100')
      .all(id);
    const activeSessions = (
      db.prepare('SELECT COUNT(*) as c FROM sessions WHERE user_id = ?').get(id) as { c: number }
    ).c;
    res.json({ user, active_sessions: activeSessions, logs });
  });

  app.delete('/api/users/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (id === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own active Store Admin account.' });
      return;
    }
    const target = db.prepare('SELECT id, role, full_name, email FROM users WHERE id = ?').get(id) as any;
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    if (target.role === 'admin') {
      const adminCount = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").get() as { c: number }).c;
      if (adminCount <= 1) {
        res.status(400).json({ error: 'Cannot remove the last Store Admin account.' });
        return;
      }
    }

    db.transaction(() => {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM users WHERE id = ?').run(id);
    })();

    logAudit(req, 'delete_user', 'user', id, { name: target.full_name, email: target.email, role: target.role });
    res.json({ deleted: true });
  });

  // =========================================================================
  // CENTRAL PRINT MANAGER & WINDOWS CANON G3010 LOCAL PRINT AGENT
  // =========================================================================
  const createPrintJobSchema = z.object({
    job_type: z.enum([
      'invoice',
      'barcode_labels',
      'product_list',
      'inventory_report',
      'customer_receipt',
      'delivery_receipt',
      'daily_sales_report',
      'staff_report',
      'customer_document',
    ]),
    title: z.string().min(1).max(200),
    printer_name: z.string().max(150).optional(),
    paper_size: z.string().max(40).optional().default('A4'),
    color_mode: z.enum(['bw', 'color']).optional().default('color'),
    copies: z.number().int().min(1).max(200).optional().default(1),
    page_range: z.string().max(60).optional().default('all'),
    orientation: z.enum(['portrait', 'landscape']).optional().default('portrait'),
    duplex: z.boolean().optional().default(false),
    source_ref: z.string().max(120).optional().default(''),
    payload_html: z.string().max(250000).optional().default(''),
    payload_text: z.string().max(100000).optional().default(''),
    file_path: z.string().max(240).optional().default(''),
    action_mode: z.enum(['silent_print', 'open_app']).optional().default('silent_print'),
    app_path: z.string().max(300).optional().default(''),
    app_protocol: z.string().max(120).optional().default(''),
    status: z.enum(['Pending', 'Printing', 'Completed']).optional().default('Pending'),
  });

  app.get(
    '/api/print-jobs',
    requireAuth,
    requireAnyStaffPermission('printInvoicesLabels', 'managePrintJobs', 'printServices'),
    (req: AuthenticatedRequest, res: Response) => {
      const status = String(req.query.status || '').trim();
      const rows = status && status !== 'All'
        ? db.prepare('SELECT * FROM print_jobs WHERE status = ? ORDER BY id DESC LIMIT 150').all(status)
        : db.prepare('SELECT * FROM print_jobs ORDER BY id DESC LIMIT 150').all();
      res.json({ jobs: rows });
    }
  );

  app.post(
    '/api/print-jobs',
    requireAuth,
    requireAnyStaffPermission('printInvoicesLabels', 'managePrintJobs', 'printServices'),
    (req: AuthenticatedRequest, res: Response) => {
      const parsed = createPrintJobSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid print job details.' });
        return;
      }
      const d = parsed.data;
      const settings = getStoreSettings();
      const ts = nowIso();
      const code = generatePrintJobCode();
      const printerName = (d.printer_name || settings.printer_model || 'Canon PIXMA G3010 Ink Tank Colour Inkjet Printer').trim();
      const rawAppPath = (d.app_path || settings.printer_config?.printer_app_path || '').trim();
      const rawAppProtocol = (d.app_protocol || settings.printer_config?.printer_app_protocol || '').trim();

      if (rawAppPath && /[;&|`$<>]/.test(rawAppPath)) {
        res.status(400).json({ error: 'Printer application path contains disallowed shell characters.' });
        return;
      }
      if (rawAppProtocol && !/^(canonprint:|ms-print-dialog:|epsonprint:|hp-smart:)[A-Za-z0-9_./?=&-]*$/i.test(rawAppProtocol)) {
        res.status(400).json({ error: 'Invalid printer URI protocol. Use an allowlisted printer scheme (e.g. canonprint:).' });
        return;
      }

      const ins = db
        .prepare(
          `INSERT INTO print_jobs (
            job_code, job_type, title, printer_name, paper_size, color_mode, copies,
            page_range, orientation, duplex, action_mode, app_path, app_protocol,
            source_ref, payload_html, payload_text, file_path,
            status, attempts, created_by, completed_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          code,
          d.job_type,
          d.title.trim(),
          printerName,
          d.paper_size,
          d.color_mode,
          d.copies,
          d.page_range,
          d.orientation,
          d.duplex ? 1 : 0,
          d.action_mode,
          rawAppPath,
          rawAppProtocol,
          d.source_ref,
          d.payload_html,
          d.payload_text,
          d.file_path,
          d.status,
          d.status === 'Completed' ? 1 : 0,
          req.user!.full_name,
          d.status === 'Completed' ? req.user!.full_name : '',
          ts,
          ts
        );

      const job = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(ins.lastInsertRowid);
      logAudit(req, 'create_print_job', 'print_job', Number(ins.lastInsertRowid), {
        job_code: code,
        job_type: d.job_type,
        action_mode: d.action_mode,
        status: d.status,
      });
      res.status(201).json({ job });
    }
  );

  app.patch(
    '/api/print-jobs/:id',
    requireAuth,
    requireAnyStaffPermission('printInvoicesLabels', 'managePrintJobs', 'printServices'),
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) as any;
      if (!existing) {
        res.status(404).json({ error: 'Print job not found.' });
        return;
      }
      const nextStatus = String(req.body.status || existing.status);
      if (!['Pending', 'Printing', 'Completed', 'Failed', 'Cancelled'].includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid print job status.' });
        return;
      }
      const ts = nowIso();
      const errMsg = req.body.error_message !== undefined ? String(req.body.error_message).slice(0, 300) : existing.error_message;
      db.prepare(
        `UPDATE print_jobs SET status = ?, error_message = ?, completed_by = ?, updated_at = ? WHERE id = ?`
      ).run(
        nextStatus,
        errMsg,
        nextStatus === 'Completed' ? req.user!.full_name : existing.completed_by,
        ts,
        id
      );
      logAudit(req, 'update_print_job', 'print_job', id, { status: nextStatus });
      res.json({ job: db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) });
    }
  );

  app.post(
    '/api/print-jobs/:id/retry',
    requireAuth,
    requireAnyStaffPermission('printInvoicesLabels', 'managePrintJobs', 'printServices'),
    (req: AuthenticatedRequest, res: Response) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) as any;
      if (!existing) {
        res.status(404).json({ error: 'Print job not found.' });
        return;
      }
      db.prepare(
        "UPDATE print_jobs SET status = 'Pending', error_message = '', attempts = attempts + 1, updated_at = ? WHERE id = ?"
      ).run(nowIso(), id);
      logAudit(req, 'retry_print_job', 'print_job', id);
      res.json({ job: db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) });
    }
  );

  // Windows Local Print Agent Status & Token Management
  app.get(
    '/api/print-agent/status',
    requireAuth,
    requireAnyStaffPermission('printInvoicesLabels', 'managePrintJobs', 'printServices'),
    (_req: AuthenticatedRequest, res: Response) => {
      const tokenRow = db
        .prepare('SELECT label, printer_name, last_seen_at FROM print_agent_tokens WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
        .get() as { label: string; printer_name: string; last_seen_at: string | null } | undefined;

      if (!tokenRow) {
        res.json({
          configured: false,
          connected: false,
          token_label: '',
          printer_name: 'Canon PIXMA G3010',
          last_seen_at: null,
          seconds_since_seen: null,
        });
        return;
      }
      const sec = tokenRow.last_seen_at
        ? Math.max(0, Math.floor((Date.now() - new Date(tokenRow.last_seen_at).getTime()) / 1000))
        : null;
      res.json({
        configured: true,
        connected: sec !== null && sec <= 45,
        token_label: tokenRow.label,
        printer_name: tokenRow.printer_name,
        last_seen_at: tokenRow.last_seen_at,
        seconds_since_seen: sec,
      });
    }
  );

  app.post('/api/print-agent/token', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const label = String(req.body.label || 'Windows Canon G3010 Counter PC').trim().slice(0, 100);
    const printerName = String(req.body.printer_name || 'Canon G3010 series').trim().slice(0, 120);
    const rawToken = `dhn_agent_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = hashAgentToken(rawToken);
    const ts = nowIso();

    db.transaction(() => {
      db.prepare('UPDATE print_agent_tokens SET is_active = 0 WHERE is_active = 1').run();
      db.prepare(
        'INSERT INTO print_agent_tokens (token_hash, label, printer_name, is_active, created_at) VALUES (?, ?, ?, 1, ?)'
      ).run(tokenHash, label, printerName, ts);
    })();

    logAudit(req, 'generate_print_agent_token', 'print_agent', label);
    res.status(201).json({
      token: rawToken,
      label,
      printer_name: printerName,
      note: 'Copy this token now. For security, only the SHA-256 hash is stored on the server.',
    });
  });

  app.get('/api/print-agent/script', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const hostProto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers.host || 'localhost:3000';
    const baseUrl = process.env.APP_URL && !process.env.APP_URL.includes('MY_APP_URL')
      ? process.env.APP_URL.replace(/\/$/, '')
      : `${hostProto}://${host}`;

    const psScript = `# DHANAM STORES - Windows Canon PIXMA G3010 Local Print Agent
# Run on the Windows Counter PC connected to Canon PIXMA G3010 via USB/Wi-Fi.
# Usage:
#   powershell -ExecutionPolicy Bypass -File .\\dhanam-canon-print-agent.ps1 -ServerUrl "${baseUrl}" -AgentToken "<PASTE_TOKEN>" -PrinterName "Canon G3010 series"

param(
  [string]$ServerUrl = "${baseUrl}",
  [string]$AgentToken = $env:DHANAM_PRINT_AGENT_TOKEN,
  [string]$PrinterName = "Canon G3010 series"
)

if ([string]::IsNullOrWhiteSpace($AgentToken)) {
  $AgentToken = Read-Host "Enter Dhanam Print Agent Token"
}

$Headers = @{ "X-Print-Agent-Token" = $AgentToken; "Content-Type" = "application/json" }
Write-Host "Dhanam Stores Local Print Agent started -> $ServerUrl (Printer: $PrinterName)"

while ($true) {
  try {
    Invoke-RestMethod -Method Post -Uri "$ServerUrl/api/print-agent/heartbeat" -Headers $Headers -Body (@{ printer_name = $PrinterName } | ConvertTo-Json) | Out-Null
    $next = Invoke-RestMethod -Method Get -Uri "$ServerUrl/api/print-agent/jobs/next" -Headers $Headers
    if ($next.job) {
      $job = $next.job
      Write-Host "Printing job $($job.job_code): $($job.title)"
      $tmpDir = Join-Path $env:TEMP "dhanam-print-jobs"
      New-Item -ItemType Directory -Force -Path $tmpDir | Out-Null
      try {
        $mode = if ($job.action_mode) { $job.action_mode } else { "silent_print" }
        $docFile = $null
        if ($job.payload_html) {
          $docFile = Join-Path $tmpDir "$($job.job_code).html"
          Set-Content -Path $docFile -Value $job.payload_html -Encoding UTF8
        } elseif ($job.payload_text) {
          $docFile = Join-Path $tmpDir "$($job.job_code).txt"
          Set-Content -Path $docFile -Value $job.payload_text -Encoding UTF8
        }

        if ($mode -eq "open_app") {
          $launched = $false
          if ($job.app_path -and (Test-Path -LiteralPath $job.app_path)) {
            if ($docFile) {
              Start-Process -FilePath $job.app_path -ArgumentList @($docFile)
            } else {
              Start-Process -FilePath $job.app_path
            }
            $launched = $true
          } elseif ($job.app_protocol -and ($job.app_protocol -match '^(canonprint:|ms-print-dialog:|epsonprint:|hp-smart:)')) {
            Start-Process -FilePath $job.app_protocol
            $launched = $true
          } elseif ($docFile) {
            Start-Process -FilePath $docFile
            $launched = $true
          }
          if (-not $launched) {
            throw "Configured Windows Printer Application path not found and no document attached."
          }
        } else {
          if ($job.payload_html) {
            Start-Process -FilePath $docFile -Verb PrintTo -ArgumentList $PrinterName -WindowStyle Hidden
          } elseif ($job.payload_text) {
            $job.payload_text | Out-Printer -Name $PrinterName
          } else {
            throw "No printable payload attached to job."
          }
        }
        Invoke-RestMethod -Method Post -Uri "$ServerUrl/api/print-agent/jobs/$($job.id)/status" -Headers $Headers -Body (@{ status = "Completed" } | ConvertTo-Json) | Out-Null
        Write-Host "Completed job $($job.job_code)"
      } catch {
        $errMsg = $_.Exception.Message
        Invoke-RestMethod -Method Post -Uri "$ServerUrl/api/print-agent/jobs/$($job.id)/status" -Headers $Headers -Body (@{ status = "Failed"; error_message = $errMsg } | ConvertTo-Json) | Out-Null
        Write-Warning "Failed job $($job.job_code): $errMsg"
      }
    }
  } catch {
    Write-Warning "Agent poll error: $($_.Exception.Message)"
  }
  Start-Sleep -Seconds 3
}
`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="dhanam-canon-print-agent.ps1"');
    res.send(psScript);
  });

  // Agent Machine Endpoints (X-Print-Agent-Token auth)
  app.post('/api/print-agent/heartbeat', (req: Request, res: Response) => {
    const agent = authenticatePrintAgent(req, res);
    if (!agent) return;
    const printerName = req.body?.printer_name ? String(req.body.printer_name).slice(0, 120) : agent.printer_name;
    db.prepare('UPDATE print_agent_tokens SET last_seen_at = ?, printer_name = ? WHERE id = ?').run(
      nowIso(),
      printerName,
      agent.id
    );
    res.json({ ok: true, label: agent.label, printer_name: printerName });
  });

  app.get('/api/print-agent/jobs/next', (req: Request, res: Response) => {
    const agent = authenticatePrintAgent(req, res);
    if (!agent) return;
    const ts = nowIso();
    db.prepare('UPDATE print_agent_tokens SET last_seen_at = ? WHERE id = ?').run(ts, agent.id);

    const job = db.transaction(() => {
      const pending = db
        .prepare("SELECT * FROM print_jobs WHERE status = 'Pending' ORDER BY id ASC LIMIT 1")
        .get() as any;
      if (!pending) return null;
      db.prepare("UPDATE print_jobs SET status = 'Printing', attempts = attempts + 1, updated_at = ? WHERE id = ?").run(
        ts,
        pending.id
      );
      return db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(pending.id);
    })();

    res.json({ job });
  });

  app.post('/api/print-agent/jobs/:id/status', (req: Request, res: Response) => {
    const agent = authenticatePrintAgent(req, res);
    if (!agent) return;
    const id = Number(req.params.id);
    const status = String(req.body?.status || '');
    if (!['Completed', 'Failed'].includes(status)) {
      res.status(400).json({ error: 'Agent status must be Completed or Failed.' });
      return;
    }
    const existing = db.prepare('SELECT id FROM print_jobs WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Print job not found.' });
      return;
    }
    const errMsg = req.body?.error_message ? String(req.body.error_message).slice(0, 300) : '';
    const ts = nowIso();
    db.prepare('UPDATE print_agent_tokens SET last_seen_at = ? WHERE id = ?').run(ts, agent.id);
    db.prepare(
      'UPDATE print_jobs SET status = ?, error_message = ?, completed_by = ?, updated_at = ? WHERE id = ?'
    ).run(status, errMsg, status === 'Completed' ? agent.label : '', ts, id);
    res.json({ job: db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) });
  });
}
