# Security Summary

This document summarizes the security controls, server-side validation rules, and live verification performed across the **DHANAM STORES** full-stack retail management application.

## 1. Authentication, Sessions & Access Control (RBAC)
- **Password Hashing & Timing Safety**: Passwords are hashed using Node's `crypto.scryptSync` with per-user random 16-byte salts (`salt:derived` hex) and compared via `crypto.timingSafeEqual` in `/server/auth.ts`.
- **In-Memory Client Token + Server-Side Session Storage**: Auth tokens are kept strictly in browser JavaScript memory (`/src/lib/api.ts`) rather than `localStorage`, while the backend persists HMAC-SHA256 hashed session tokens (`sessions` table) with explicit expiration and revocation.
- **Role & Permission Enforcement**: All protected endpoints enforce `requireAuth` plus role/permission guards (`requireRole`, `requireStaffPermission`, `requireAnyStaffPermission`).
  - Customers (`role === 'customer'`) are restricted to their own orders (`orders.customer_user_id === req.user.id`) when submitting UPI UTR numbers (`POST /api/orders/:id/submit-utr`) and receive `403 Forbidden` on Order Verification, POS Checkout, Inventory, Print Agent, and Admin Payment verification endpoints.
  - Staff data masking (`sanitizeOrderForUser`) omits customer mobile numbers, delivery addresses, or coordinates according to configured staff/delivery permission flags.

## 2. Input Validation, SQL Injection & Command Safety
- **Parameterized SQL Queries**: Every SQLite query across `/server.ts`, `/server/db.ts`, `/server/helpers.ts`, `/server/routes/secondary.ts`, `/server/routes/upgrade.ts`, `/server/routes/verification.ts`, and `/server/routes/bulkAndAi.ts` uses prepared statements (`db.prepare(...).run/get/all(...)`) — zero string concatenation with untrusted inputs.
- **Zod Schema Validation**: Incoming payloads (`submit-utr`, `order_verifications`, `print-jobs`, `products`, `pos/checkout`, `geocode/reverse`) are validated with Zod before reaching persistence logic.
- **UPI UTR Verification Integrity**:
  - `POST /api/orders/:id/submit-utr` requires alphanumeric/safe punctuation (`^[A-Za-z0-9._-]+$`, 6–64 chars), transitions payment status to `'Verification Required'` (never auto-marking `Paid`), and rejects any UTR already verified as `Paid` on another invoice (`409 Conflict`).
  - `PATCH /api/payments/:id/verify` enforces the same duplicate-Paid UTR guard and atomically synchronizes `payments`, `orders`, `print_requests`, and `water_deliveries`.
- **Order & Bill Verification Immutability & Audit Logging**:
  - `original_items_json` is snapshotted once from the persisted order lines and remains immutable throughout scanning, exception resolution, and finalization.
  - Server-side `POST /api/orders/:id/verification/finalize` independently re-computes discrepancies and returns `409 Conflict` whenever unresolved `MISSING`, `EXTRA ITEM`, `QUANTITY MISMATCH`, or `PRICE MISMATCH` lines exist.
  - Resolving exceptions via `POST /api/orders/:id/verification/resolve` enforces a mandatory resolution reason (`>= 5` chars) and line note (`>= 3` chars) and records full attribution in `audit_logs`.
- **Windows Print Agent Path & Protocol Hardening**:
  - `POST /api/print-jobs` (`action_mode: 'open_app'`) and PowerShell agent generation validate `app_path` (rejecting shell metacharacters `& | ; $ > < \` \r \n " '`) and `app_protocol` (rejecting `javascript:`, `vbscript:`, `data:`, `file:` schemes, allowing only safe URI schemes such as `ms-print:` or vendor app protocols).

---

## PoC Verification

All compilation, static type checks, and live HTTP API / database verification checks were executed against the running Express + SQLite server (`http://127.0.0.1:3000`). Temporary test records created during verification were cleanly rolled back by restoring the pre-test SQLite snapshot (`data/dhanam_stores.db`) afterwards.

### 1. Build & TypeScript Verification
- `compile_applet` (`vite build`): **Succeeded** (zero bundler errors).
- `lint_applet` (`tsc --noEmit`): **Succeeded** (`exit 0`, zero TypeScript errors across client & server).

### 2. End-to-End Live API Assertions Executed (`ALL_E2E_ASSERTIONS_PASSED`)
1. **Official Paytm QR & Public Settings**
   - `GET /api/settings/public` returned `200 OK` with `paytm_upi_id: "paytm.s38mno4@pty"`, `paytm_merchant_name: "KAMALESH P"`, and `paytm_qr_image_url: "/assets/aistudio/WhatsApp_Image_2026-12-07_at_7.36.31_AM_d1699e72.jpeg"`.
   - `GET /assets/aistudio/WhatsApp_Image_2026-12-07_at_7.36.31_AM_d1699e72.jpeg` returned `200 OK` (`106,533` bytes JPEG).
2. **Customer UPI Order, UTR Submission & Manual Admin Verification**
   - `POST /api/orders/:id/submit-utr` rejected malformed UTR `"123"` with `400 Bad Request` and accepted a valid UTR, transitioning the order and payment row to `"Verification Required"`.
   - `PATCH /api/payments/:id/verify` (`status: "Paid"`) transitioned payment to `"Paid"` and synced `orders.payment_status` to `"Paid"`.
   - Re-submitting the same verified UTR on a second order was rejected with `409 Conflict`.
3. **Order & Bill Verification (`ORDER INCOMPLETE` Guard & Audit Resolve)**
   - Customer token calling `GET /api/orders/:id/verification` returned `403 Forbidden`.
   - Partial scan saving omitted item #2 (`Audit Tomato`) -> returned `verification.status: "Discrepancy"`, `summary.missing_count: 1`, `summary.can_finalize: false`.
   - `POST /api/orders/:id/verification/finalize` returned `409 Conflict` while unverified discrepancy remained.
   - `POST /api/orders/:id/verification/resolve` rejected short reasons (`400 Bad Request`), succeeded (`200 OK`) with valid reason & line note while keeping `original_items` intact, and allowed `POST /api/orders/:id/verification/finalize` to complete (`order.verification_status: "Verified"`).
4. **Live Reverse Geocoding (`/api/geocode/reverse`)**
   - `GET /api/geocode/reverse?lat=999&lng=77` returned `400 Bad Request`.
   - `GET /api/geocode/reverse?lat=11.1783&lng=77.1297` returned `200 OK` with real OpenStreetMap Nominatim address `"Kaduvettipalayam, Sulur, Coimbatore, Tamil Nadu, 641659, India"`.
5. **Windows Printer App Launch Validation (`/api/print-jobs`)**
   - `app_path` containing shell injection (`C:\Canon.exe && calc.exe`) returned `400 Bad Request`.
   - `app_protocol` containing `javascript:alert(1)` returned `400 Bad Request`.
   - Valid `open_app` job (`C:\Program Files\Canon\Quick Menu\CNQMMAIN.EXE`) returned `201 Created`.
6. **Smart Weight Calculator -> POS Price Override Precision (`POST /api/pos/checkout`)**
   - Submitting `0.1429 kg` of Tomato (`selling_price: ₹70/kg`) with `custom_price_override: 69.98` produced an exact bill total of `₹10.00` (`201 Created`) without modifying the underlying catalog price (`₹70.00`).
