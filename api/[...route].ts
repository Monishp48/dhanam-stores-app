import type { IncomingMessage, ServerResponse } from 'http';
import { app } from '../server/app.ts';

function normalizeApiUrl(req: IncomingMessage & { query?: Record<string, string | string[]>; url?: string }): void {
  const currentUrl = req.url || '/';
  if (currentUrl.startsWith('/api')) return;

  const qIndex = currentUrl.indexOf('?');
  const rawPath = qIndex >= 0 ? currentUrl.slice(0, qIndex) : currentUrl;
  const search = qIndex >= 0 ? currentUrl.slice(qIndex) : '';

  const routeParam = req.query?.route;
  if (Array.isArray(routeParam) && routeParam.length > 0) {
    req.url = `/api/${routeParam.join('/')}${search}`;
    return;
  }
  if (typeof routeParam === 'string' && routeParam.length > 0) {
    req.url = `/api/${routeParam.replace(/^\/+/, '')}${search}`;
    return;
  }

  req.url = rawPath === '/' ? '/api/health' : `/api${rawPath.startsWith('/') ? '' : '/'}${rawPath}${search}`;
}

export default function handler(
  req: IncomingMessage & { query?: Record<string, string | string[]>; url?: string },
  res: ServerResponse
) {
  normalizeApiUrl(req);
  return (app as unknown as (rq: IncomingMessage, rs: ServerResponse) => unknown)(req, res);
}
