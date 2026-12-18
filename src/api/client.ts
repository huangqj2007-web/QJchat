import { isTauriRuntime } from '../utils/tauri';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
let cachedTauriFetch: FetchLike | null = null;

/**
 * Unified runtime fetch:
 * - In Tauri (Windows desktop / Android), uses `@tauri-apps/plugin-http` native fetch
 *   so requests are issued from Rust without `Origin: http://tauri.localhost`
 *   (avoiding Open WebUI 0.14.2 CSRF `Invalid request origin.` & WebView CORS blocks).
 * - In regular browsers, delegates directly to `window.fetch` with zero overhead.
 */
export async function appFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (isTauriRuntime()) {
    if (!cachedTauriFetch) {
      const mod = await import('@tauri-apps/plugin-http');
      cachedTauriFetch = mod.fetch as unknown as FetchLike;
    }
    const headers = new Headers(init?.headers);
    try {
      const urlStr =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const targetOrigin = new URL(urlStr).origin;
      if (targetOrigin && targetOrigin !== 'null') {
        if (!headers.has('Origin')) {
          headers.set('Origin', targetOrigin);
        }
        if (!headers.has('Referer')) {
          headers.set('Referer', `${targetOrigin}/`);
        }
      }
    } catch {
      // ignore invalid/relative URLs
    }
    return cachedTauriFetch(input, { ...init, headers });
  }
  return window.fetch(input, init);
}

export class ApiError extends Error {
  status: number;
  detail?: string;

  constructor(message: string, status: number, detail?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export function normalizeBaseUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
}

export function buildApiUrl(baseUrl: string, path: string): string {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function buildAuthHeaders(token?: string, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  if (token && token.trim()) {
    headers.set('Authorization', `Bearer ${token.trim()}`);
  }
  return headers;
}

export async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await response.json()) as Record<string, unknown>;
      if (typeof data.detail === 'string' && data.detail.trim()) {
        return data.detail;
      }
      if (Array.isArray(data.detail) && data.detail.length > 0) {
        const first = data.detail[0] as Record<string, unknown>;
        if (typeof first?.msg === 'string') return first.msg;
      }
      if (typeof data.message === 'string' && data.message.trim()) {
        return data.message;
      }
      if (typeof data.error === 'string' && data.error.trim()) {
        return data.error;
      }
      if (
        data.error &&
        typeof data.error === 'object' &&
        typeof (data.error as Record<string, unknown>).message === 'string'
      ) {
        return (data.error as Record<string, unknown>).message as string;
      }
    } else {
      const text = (await response.text()).trim();
      if (text) return text.slice(0, 300);
    }
  } catch {
    // Ignore JSON/text parsing errors on error responses
  }
  return `请求失败 (${response.status} ${response.statusText || ''})`.trim();
}

let inFlightRefresh: Promise<boolean> | null = null;

async function tryRefreshCookieSession(baseUrl: string): Promise<boolean> {
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async () => {
    try {
      const res = await appFetch(buildApiUrl(baseUrl, '/api/v1/auths/sessions/refresh'), {
        method: 'POST',
        credentials: 'include',
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      inFlightRefresh = null;
    }
  })();
  return inFlightRefresh;
}

/**
 * Unified raw fetch entry point used by ALL backend requests (JSON, SSE streams, audio blobs, images).
 * Always passes `credentials: 'include'` and optional Bearer token, and performs one silent
 * session refresh retry on HTTP 401 before returning.
 */
export async function apiRawFetch(
  baseUrl: string,
  path: string,
  options: RequestInit & { token?: string; skipAuthRefresh?: boolean } = {},
): Promise<Response> {
  const { token, headers, skipAuthRefresh, ...rest } = options;
  const finalHeaders = buildAuthHeaders(token, headers);

  if (rest.body && !(rest.body instanceof FormData) && !finalHeaders.has('Content-Type')) {
    finalHeaders.set('Content-Type', 'application/json');
  }

  const doFetch = async () =>
    appFetch(buildApiUrl(baseUrl, path), {
      credentials: 'include',
      ...rest,
      headers: finalHeaders,
    });

  let response: Response;
  try {
    response = await doFetch();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    const msg =
      err instanceof Error
        ? err.message
        : typeof err === 'string' && err.trim()
          ? err.trim()
          : '网络异常';
    throw new ApiError(`无法连接到后端服务，请检查地址或服务状态（${msg}）`, 0);
  }

  const isAuthEndpoint =
    path.includes('/auths/signin') ||
    path.includes('/auths/signup') ||
    path.includes('/auths/sessions/refresh') ||
    path.includes('/auths/signout');

  if (response.status === 401 && !skipAuthRefresh && !isAuthEndpoint && !rest.signal?.aborted) {
    const refreshed = await tryRefreshCookieSession(baseUrl);
    if (refreshed) {
      response = await doFetch();
    }
  }

  return response;
}

export async function apiFetch<T>(
  baseUrl: string,
  path: string,
  options: RequestInit & { token?: string; skipAuthRefresh?: boolean } = {},
): Promise<T> {
  const response = await apiRawFetch(baseUrl, path, options);

  if (!response.ok) {
    const detail = await parseErrorMessage(response);
    if (response.status === 401 && !path.includes('/auths/signin') && !path.includes('/auths/signup')) {
      throw new ApiError('登录状态已过期，请刷新页面或重新登录后重试', 401, detail);
    }
    throw new ApiError(detail, response.status, detail);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }

  return (await response.text()) as unknown as T;
}

export async function pingBackend(
  baseUrl: string,
): Promise<{ ok: boolean; status: number; version?: string; latencyMs: number }> {
  const started = performance.now();
  try {
    const res = await appFetch(buildApiUrl(baseUrl, '/api/version'), {
      method: 'GET',
      credentials: 'include',
    });
    const latencyMs = Math.round(performance.now() - started);
    let version: string | undefined;
    if (res.ok) {
      try {
        const j = (await res.json()) as { version?: string };
        if (j?.version) version = j.version;
      } catch {
        // ignore
      }
    }
    return { ok: res.ok, status: res.status, version, latencyMs };
  } catch {
    return { ok: false, status: 0, latencyMs: Math.round(performance.now() - started) };
  }
}
