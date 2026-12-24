import * as XLSX from 'xlsx';

export const LIVE_API_BASE_URL = 'https://dhanamstores.zuvwi.com';

export const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || LIVE_API_BASE_URL)
  .trim()
  .replace(/\/+$/, '');

function getEffectiveApiBaseUrl(): string {
  if (!API_BASE_URL || typeof window === 'undefined') return '';
  const host = window.location.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app')
  ) {
    return '';
  }
  try {
    const targetOrigin = new URL(API_BASE_URL).origin.toLowerCase();
    if (targetOrigin === window.location.origin.toLowerCase()) {
      return '';
    }
  } catch {
    return '';
  }
  return API_BASE_URL;
}

export function resolveApiUrl(url: string | null | undefined): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
  if (raw === '/api' || raw.startsWith('/api/')) {
    const base = getEffectiveApiBaseUrl();
    return base ? `${base}${raw}` : raw;
  }
  return raw;
}


// Keep in-memory Bearer token alongside HttpOnly session cookie (never stored in localStorage/sessionStorage)
let authToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setOnUnauthorized(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(message: string, status: number, data?: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export function isMissingEndpointError(err: unknown): boolean {
  const status = Number((err as any)?.status || 0);
  const msg = String((err as any)?.message || '');
  return status === 404 && /endpoint not found|route not found|cannot (get|post|put|patch|delete)/i.test(msg);
}

export function normalizeFriendlyError(raw: unknown, status?: number): string {
  const msg = typeof raw === 'string' ? raw.trim() : raw instanceof Error ? raw.message : '';
  if (!msg) {
    if (status === 401) return 'Please sign in again to continue.';
    if (status === 403) return 'You do not have permission to perform this action.';
    if (status === 404) return 'The requested item could not be found.';
    return 'Something went wrong. Please try again.';
  }
  if (/SQLITE_|syntax error|no such column|CONSTRAINT failed|<!DOCTYPE|<html/i.test(msg)) {
    return 'We could not complete your request right now. Please try again in a moment.';
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
    return 'Unable to reach Dhanam Stores server. Please check your internet connection and retry.';
  }
  return msg.replace(/^HTTP\s*\d+\s*:\s*/i, '');
}

export async function apiFetchRaw(
  url: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<Response> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'DhanamStores');
  }
  if (authToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  let body = options.body;
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.json);
  }

  return fetch(resolveApiUrl(url), {
    ...options,
    credentials: options.credentials || 'include',
    headers,
    body,
  });
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<T> {
  let res: Response;
  try {
    res = await apiFetchRaw(url, options);
  } catch (err) {
    throw new ApiError(normalizeFriendlyError(err), 0);
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json().catch(() => ({})) : await res.text();

  if (!res.ok) {
    const isAuthBootstrapOrLogin =
      url.includes('/api/auth/login') ||
      url.includes('/api/auth/me') ||
      url.includes('/api/auth/status') ||
      url.includes('/api/auth/register-customer') ||
      url.includes('/api/auth/setup-admin') ||
      url.includes('/api/auth/reset-password');
    if (res.status === 401 && onUnauthorizedCallback && !isAuthBootstrapOrLogin) {
      onUnauthorizedCallback();
    }
    const rawMsg =
      (typeof data === 'object' && data && (data.error || data.message)) ||
      (typeof data === 'string' && data.slice(0, 200)) ||
      '';
    throw new ApiError(normalizeFriendlyError(rawMsg, res.status), res.status, data);
  }
  return data as T;
}

export async function downloadAuthenticatedFile(url: string, filename: string): Promise<void> {
  const res = await apiFetchRaw(url);
  if (!res.ok) throw new Error('Download failed.');
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
}

export async function fetchAuthenticatedBlobUrl(url: string): Promise<{ url: string; mime: string }> {
  const res = await apiFetchRaw(url);
  if (!res.ok) throw new Error('Unable to load document.');
  const blob = await res.blob();
  return { url: URL.createObjectURL(blob), mime: blob.type || 'application/octet-stream' };
}

export function formatINR(amount: number | null | undefined): string {
  const n = Number(amount || 0);
  if (!Number.isFinite(n)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatNumberIN(value: number | null | undefined, maxDecimals = 2): string {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return '0';
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: maxDecimals,
  }).format(n);
}

export function formatDateTimeIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatDateIST(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function todayIST(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function exportToExcel(rows: Record<string, unknown>[], sheetName: string, fileName: string): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function speakAnnouncement(text: string, lang: 'en-IN' | 'ta-IN' = 'en-IN'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = 0.98;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported browsers
  }
}

export interface ParsedVoiceCommand {
  raw: string;
  query: string;
  quantity: number | null;
  weightLabel: string;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  half: 0.5,
  quarter: 0.25,
  oru: 1,
  rendu: 2,
  moonu: 3,
  naalu: 4,
  anju: 5,
  arai: 0.5,
  kaal: 0.25,
  mukkal: 0.75,
  ஒரு: 1,
  இரண்டு: 2,
  மூன்று: 3,
  நான்கு: 4,
  ஐந்து: 5,
  அரை: 0.5,
  கால்: 0.25,
  முக்கால்: 0.75,
};

export function parseVoiceProductQuery(transcript: string): ParsedVoiceCommand {
  const raw = transcript.trim();
  let working = raw.toLowerCase();

  // Replace spoken number words with digits
  for (const [word, val] of Object.entries(WORD_NUMBERS)) {
    const re = new RegExp(`(^|\\s)${word}(?=\\s|$)`, 'gi');
    working = working.replace(re, `$1${val}`);
  }

  let quantity: number | null = null;
  let weightLabel = '';

  // Grams match -> convert to kg fraction (e.g., 500g -> 0.5)
  const gramMatch = working.match(/(\d+(?:\.\d+)?)\s*(?:grams?|gram|g|gms|கிராம்)\b/i);
  if (gramMatch) {
    const g = Number.parseFloat(gramMatch[1]);
    if (Number.isFinite(g) && g > 0) {
      quantity = Math.round((g / 1000) * 1000) / 1000;
      weightLabel = `${g}g`;
      working = working.replace(gramMatch[0], ' ');
    }
  } else {
    const kgMatch = working.match(/(\d+(?:\.\d+)?)\s*(?:kilograms?|kilogram|kilos?|kilo|kg|கிலோ)\b/i);
    if (kgMatch) {
      const k = Number.parseFloat(kgMatch[1]);
      if (Number.isFinite(k) && k > 0) {
        quantity = k;
        weightLabel = k === 1 ? '1kg' : `${k}kg`;
        working = working.replace(kgMatch[0], ' ');
      }
    } else {
      const numMatch = working.match(/(\d+(?:\.\d+)?)\s*(?:pieces?|pcs|pack|packets?|litres?|liter|l|cans?|bottles?)?\b/i);
      if (numMatch) {
        const q = Number.parseFloat(numMatch[1]);
        if (Number.isFinite(q) && q > 0) {
          quantity = q;
          working = working.replace(numMatch[0], ' ');
        }
      }
    }
  }

  const query = working.replace(/\s+/g, ' ').replace(/[.,!?]/g, '').trim() || raw;
  return { raw, query, quantity, weightLabel };
}

export function buildMapsDirectionUrl(address: string, lat?: number | null, lng?: number | null): string {
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address || 'A.Kurumbapalayam, Tamil Nadu 641655')}`;
}

export function buildUpiUri(upiId: string, merchantName: string, amount: number, note: string): string {
  const params = new URLSearchParams();
  params.set('pa', upiId.trim());
  params.set('pn', merchantName.trim() || 'DHANAM STORES');
  if (amount > 0) params.set('am', amount.toFixed(2));
  params.set('cu', 'INR');
  if (note) params.set('tn', note.slice(0, 60));
  return `upi://pay?${params.toString()}`;
}

export function buildWhatsAppUrl(phone: string, text?: string): string {
  const digits = String(phone || '9944491416').replace(/\D/g, '');
  const normalized = digits.length === 10 ? `91${digits}` : digits || '919944491416';
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${normalized}${query}`;
}

