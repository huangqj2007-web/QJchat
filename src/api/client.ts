import { isTauriRuntime } from '../utils/tauri';

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
let cachedTauriFetch: FetchLike | null = null;

export type BackendGatewayMode = 'openwebui' | 'cloud-fallback';

export interface BackendGatewayState {
  mode: BackendGatewayMode;
  pendingSyncCount: number;
}

type GatewayListener = (state: BackendGatewayState) => void;
const gatewayListeners = new Set<GatewayListener>();
let currentGatewayState: BackendGatewayState = { mode: 'openwebui', pendingSyncCount: 0 };

export function getBackendGatewayState(): BackendGatewayState {
  return currentGatewayState;
}

export function subscribeBackendGatewayState(listener: GatewayListener): () => void {
  gatewayListeners.add(listener);
  listener(currentGatewayState);
  return () => {
    gatewayListeners.delete(listener);
  };
}

function notifyGatewayHeaders(headers: Headers): void {
  const modeHeader = (headers.get('x-qjchat-mode') || '').trim().toLowerCase();
  const pendingHeader = Number(headers.get('x-qjchat-pending-sync') || '0');
  if (!modeHeader) return;
  const nextMode: BackendGatewayMode =
    modeHeader === 'cloud-fallback' ? 'cloud-fallback' : 'openwebui';
  const nextPending = Number.isFinite(pendingHeader) && pendingHeader > 0 ? pendingHeader : 0;
  if (
    nextMode !== currentGatewayState.mode ||
    nextPending !== currentGatewayState.pendingSyncCount
  ) {
    currentGatewayState = { mode: nextMode, pendingSyncCount: nextPending };
    for (const fn of gatewayListeners) {
      try {
        fn(currentGatewayState);
      } catch {
        // ignore listener errors
      }
    }
  }
}

const TAURI_COOKIE_JAR_KEY = 'qjchat_tauri_cookies_v1';

type TauriCookieJar = Record<string, Record<string, string>>;

function loadTauriCookieJar(): TauriCookieJar {
  try {
    const raw = localStorage.getItem(TAURI_COOKIE_JAR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as TauriCookieJar) : {};
  } catch {
    return {};
  }
}

function saveTauriCookieJar(jar: TauriCookieJar): void {
  try {
    localStorage.setItem(TAURI_COOKIE_JAR_KEY, JSON.stringify(jar));
  } catch {
    // ignore storage quota errors
  }
}

function splitCombinedSetCookie(headerValue: string): string[] {
  return headerValue
    .split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function extractSetCookieHeaders(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetSetCookie.getSetCookie === 'function') {
    const list = withGetSetCookie.getSetCookie().filter(Boolean);
    if (list.length > 0) return list;
  }
  const combined = headers.get('set-cookie');
  return combined ? splitCombinedSetCookie(combined) : [];
}

function persistResponseCookies(origin: string, responseHeaders: Headers): void {
  const setCookies = extractSetCookieHeaders(responseHeaders);
  if (setCookies.length === 0) return;

  const jar = loadTauriCookieJar();
  const originJar: Record<string, string> = { ...(jar[origin] || {}) };
  let changed = false;

  for (const rawCookie of setCookies) {
    const segments = rawCookie.split(';').map((s) => s.trim());
    const pair = segments[0];
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();
    if (!name) continue;

    const attrsLower = segments.slice(1).map((s) => s.toLowerCase());
    const isExpired =
      !value ||
      attrsLower.some((a) => {
        if (a.startsWith('max-age=')) {
          const secs = Number(a.slice('max-age='.length));
          return Number.isFinite(secs) && secs <= 0;
        }
        if (a.startsWith('expires=')) {
          const ts = Date.parse(a.slice('expires='.length));
          return Number.isFinite(ts) && ts <= Date.now();
        }
        return false;
      });

    if (isExpired) {
      if (name in originJar) {
        delete originJar[name];
        changed = true;
      }
    } else if (originJar[name] !== value) {
      originJar[name] = value;
      changed = true;
    }
  }

  if (changed) {
    if (Object.keys(originJar).length === 0) {
      delete jar[origin];
    } else {
      jar[origin] = originJar;
    }
    saveTauriCookieJar(jar);
  }
}

export function clearTauriCookiesForBaseUrl(baseUrl: string): void {
  if (!isTauriRuntime()) return;
  try {
    const origin = new URL(normalizeBaseUrl(baseUrl)).origin;
    if (!origin || origin === 'null') return;
    const jar = loadTauriCookieJar();
    if (origin in jar) {
      delete jar[origin];
      saveTauriCookieJar(jar);
    }
  } catch {
    // ignore invalid URLs
  }
}

/**
 * Unified runtime fetch:
 * - In Tauri (Windows desktop / Android), uses `@tauri-apps/plugin-http` native fetch
 *   so requests are issued from Rust without `Origin: http://tauri.localhost`
 *   (avoiding Open WebUI 0.14.2 CSRF `Invalid request origin.` & WebView CORS blocks),
 *   and persists session cookies per origin across app restarts.
 * - In regular browsers, delegates directly to `window.fetch` with zero overhead.
 */
export async function appFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (isTauriRuntime()) {
    const headers = new Headers(init?.headers);
    let targetOrigin = '';
    let urlStr = '';
    let isTokenAuthRequest = false;
    try {
      urlStr =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const parsedUrl = new URL(urlStr);
      targetOrigin = parsedUrl.origin;
      isTokenAuthRequest =
        (parsedUrl.pathname === '/api/v1/auths/signin' ||
          parsedUrl.pathname === '/api/v1/auths/signup') &&
        (init?.method || 'GET').toUpperCase() === 'POST';
    } catch {
      // ignore invalid/relative URLs
    }

    // Use native Rust reqwest command for signin/signup so zero `Origin` header is sent
    // (bypassing `@tauri-apps/plugin-http` auto-injecting `Origin: http://tauri.localhost`).
    if (isTokenAuthRequest && urlStr) {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const bodyStr = typeof init?.body === 'string' ? init.body : '';
        const nativeRes = await invoke<{ status: number; body: string }>('native_auth_post', {
          url: urlStr,
          body: bodyStr,
        });
        return new Response(nativeRes.body, {
          status: nativeRes.status,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      } catch {
        // Fall through to plugin-http if running an older binary without native_auth_post
      }
    }

    if (!cachedTauriFetch) {
      const mod = await import('@tauri-apps/plugin-http');
      cachedTauriFetch = mod.fetch as unknown as FetchLike;
    }
    if (isTokenAuthRequest) {
      headers.delete('Origin');
      headers.delete('Referer');
      headers.delete('Cookie');
      headers.set('User-Agent', 'QJchat-Client/1.0');
    } else if (targetOrigin && targetOrigin !== 'null') {
      if (!headers.has('Origin')) {
        headers.set('Origin', targetOrigin);
      }
      if (!headers.has('Referer')) {
        headers.set('Referer', `${targetOrigin}/`);
      }
      if (!headers.has('Cookie')) {
        const originCookies = loadTauriCookieJar()[targetOrigin];
        if (originCookies) {
          const cookieHeader = Object.entries(originCookies)
            .map(([k, v]) => `${k}=${v}`)
            .join('; ');
          if (cookieHeader) {
            headers.set('Cookie', cookieHeader);
          }
        }
      }
    }
    const response = await cachedTauriFetch(input, { ...init, headers });
    if (!isTokenAuthRequest && targetOrigin && targetOrigin !== 'null') {
      persistResponseCookies(targetOrigin, response.headers);
    }
    return response;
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
type SilentReloginHandler = (baseUrl: string) => Promise<string | null>;
let silentReloginHandler: SilentReloginHandler | null = null;
let inFlightSilentRelogin: Promise<string | null> | null = null;

export function registerSilentReloginHandler(handler: SilentReloginHandler | null): void {
  silentReloginHandler = handler;
}

async function trySilentRelogin(baseUrl: string): Promise<string | null> {
  if (!silentReloginHandler) return null;
  if (inFlightSilentRelogin) return inFlightSilentRelogin;
  inFlightSilentRelogin = (async () => {
    try {
      return await silentReloginHandler(baseUrl);
    } catch {
      return null;
    } finally {
      inFlightSilentRelogin = null;
    }
  })();
  return inFlightSilentRelogin;
}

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
 * session refresh (or saved-credential re-login during online/offline transitions) on HTTP 401.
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
    const isCloudFallback =
      (response.headers.get('x-qjchat-mode') || '').trim().toLowerCase() === 'cloud-fallback';
    let retried = false;
    if (!isCloudFallback) {
      const refreshed = await tryRefreshCookieSession(baseUrl);
      if (refreshed) {
        response = await doFetch();
        retried = true;
      }
    }
    if ((!retried || response.status === 401) && silentReloginHandler && !rest.signal?.aborted) {
      const freshToken = await trySilentRelogin(baseUrl);
      if (freshToken) {
        finalHeaders.set('Authorization', `Bearer ${freshToken}`);
        response = await doFetch();
      }
    }
  }

  notifyGatewayHeaders(response.headers);
  return response;
}

export async function syncOfflineChatsToOpenWebUI(
  baseUrl: string,
  token: string,
): Promise<{ synced: number; failed: number; remaining: number }> {
  return apiFetch<{ synced: number; failed: number; remaining: number }>(
    baseUrl,
    '/api/offline/sync',
    {
      method: 'POST',
      token,
      skipAuthRefresh: true,
    },
  );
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
