// Small fetch wrapper. Paths are relative so the app also works under a sub-path later (#69).
import { errorMessage } from './errors.mjs';

export class ApiError extends Error {
  constructor(status, body) {
    super((body && body.message) || errorMessage(body && body.error, status)); // always pt-PT, never a code
    this.status = status;
    this.body = body;
  }
}

export async function api(path, { method = 'GET', body, timeoutMs = 10000 } = {}) {
  const res = await fetch(`api/${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
