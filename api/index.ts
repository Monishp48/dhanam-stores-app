import type { IncomingMessage, ServerResponse } from 'http';
import { app } from '../server/app.ts';

export default function handler(
  req: IncomingMessage & { url?: string },
  res: ServerResponse
) {
  const current = req.url || '/';
  const qIndex = current.indexOf('?');
  const rawPath = qIndex >= 0 ? current.slice(0, qIndex) : current;
  const search = qIndex >= 0 ? current.slice(qIndex) : '';

  if (rawPath === '/' || rawPath === '/api' || rawPath === '/api/') {
    req.url = `/api/health${search}`;
  } else if (!rawPath.startsWith('/api/')) {
    req.url = `/api${rawPath.startsWith('/') ? '' : '/'}${rawPath}${search}`;
  }
  return (app as unknown as (rq: IncomingMessage, rs: ServerResponse) => unknown)(req, res);
}
