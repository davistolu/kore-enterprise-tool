export type Params = Record<string, string | number | boolean | null | undefined>;

/** A failed request. `message` is written for people and safe to show as it is. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

const BASE = '/api/v1';
let onSignedOut: () => void = () => {};
/** Called when the server says the session is over, so the app can return to the sign-in page. */
export const setSignedOutHandler = (fn: () => void) => void (onSignedOut = fn);

export function query(params?: Params): string {
  const entries = Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
}

async function toError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string; fields?: Record<string, string> } } | null;
  if (body?.error) return new ApiError(res.status, body.error.code, body.error.message, body.error.fields);
  return new ApiError(res.status, 'unavailable', 'Korè Enterprise is not responding right now. Please try again in a moment.');
}

async function send(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      signal,
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'kore-enterprise', ...(body !== undefined && !form && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    if (signal?.aborted) throw new ApiError(0, 'stopped', 'Stopped.');
    throw new ApiError(0, 'offline', 'You seem to be offline. Check your connection and try again.');
  }
  if (res.ok) return res;
  const error = await toError(res);
  if (error.code === 'signed_out' && !path.startsWith('/auth/')) onSignedOut();
  throw error;
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await send(method, path, body, signal);
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string, params?: Params) => request<T>('GET', path + query(params)),
  post: <T = void>(path: string, body?: unknown, signal?: AbortSignal) => request<T>('POST', path, body, signal),
  put: <T = void>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T = void>(path: string, body: unknown) => request<T>('PATCH', path, body),
  /** Sends a file. The browser sets the content type itself. */
  upload: <T = void>(path: string, form: FormData) => request<T>('PUT', path, form),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
};

/** Fetches a file with the session cookie and saves it under the name the server gives. */
export async function download(path: string, params?: Params) {
  const res = await send('GET', path + query(params));
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'download';
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
