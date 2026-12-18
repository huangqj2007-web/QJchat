import { appFetch } from '../api/client';

export interface PairingPayload {
  url: string;
  lanUrl?: string;
  workerUrl?: string;
  deviceId?: string;
  readSecret?: string;
}

export interface PairResolverConfig {
  workerUrl: string;
  deviceId: string;
  readSecret: string;
}

const PAIR_RESOLVER_KEY = 'qjchat_pair_resolver_v1';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(encoded.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodePairingCode(payload: PairingPayload): string {
  const clean: PairingPayload = {
    url: payload.url.trim().replace(/\/+$/, ''),
  };
  if (payload.lanUrl?.trim()) clean.lanUrl = payload.lanUrl.trim().replace(/\/+$/, '');
  if (payload.workerUrl?.trim()) clean.workerUrl = payload.workerUrl.trim().replace(/\/+$/, '');
  if (payload.deviceId?.trim()) clean.deviceId = payload.deviceId.trim();
  if (payload.readSecret?.trim()) clean.readSecret = payload.readSecret.trim();
  return `qjchat://pair?data=${toBase64Url(JSON.stringify(clean))}`;
}

export function decodePairingCode(raw: string): PairingPayload | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return { url: trimmed.replace(/\/+$/, '') };
  }

  let dataPart = trimmed;
  if (trimmed.startsWith('qjchat://')) {
    const match = trimmed.match(/[?&]data=([^&\s]+)/i);
    if (!match?.[1]) return null;
    dataPart = decodeURIComponent(match[1]);
  }

  try {
    const parsed = JSON.parse(fromBase64Url(dataPart)) as Partial<PairingPayload>;
    if (!parsed || typeof parsed.url !== 'string' || !/^https?:\/\/.+/i.test(parsed.url.trim())) {
      return null;
    }
    return {
      url: parsed.url.trim().replace(/\/+$/, ''),
      lanUrl: typeof parsed.lanUrl === 'string' && parsed.lanUrl.trim() ? parsed.lanUrl.trim().replace(/\/+$/, '') : undefined,
      workerUrl:
        typeof parsed.workerUrl === 'string' && parsed.workerUrl.trim()
          ? parsed.workerUrl.trim().replace(/\/+$/, '')
          : undefined,
      deviceId: typeof parsed.deviceId === 'string' && parsed.deviceId.trim() ? parsed.deviceId.trim() : undefined,
      readSecret:
        typeof parsed.readSecret === 'string' && parsed.readSecret.trim() ? parsed.readSecret.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export function savePairResolver(config: PairResolverConfig | null): void {
  try {
    if (!config) {
      localStorage.removeItem(PAIR_RESOLVER_KEY);
      return;
    }
    localStorage.setItem(PAIR_RESOLVER_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function loadPairResolver(): PairResolverConfig | null {
  try {
    const raw = localStorage.getItem(PAIR_RESOLVER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PairResolverConfig>;
    if (
      typeof parsed.workerUrl === 'string' &&
      /^https?:\/\/.+/i.test(parsed.workerUrl.trim()) &&
      typeof parsed.deviceId === 'string' &&
      parsed.deviceId.trim() &&
      typeof parsed.readSecret === 'string' &&
      parsed.readSecret.trim()
    ) {
      return {
        workerUrl: parsed.workerUrl.trim().replace(/\/+$/, ''),
        deviceId: parsed.deviceId.trim(),
        readSecret: parsed.readSecret.trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveLatestTunnelUrl(
  config: PairResolverConfig,
): Promise<{ tunnelUrl: string | null; lanUrl: string | null } | null> {
  const endpoint = `${config.workerUrl}/v1/resolve?id=${encodeURIComponent(config.deviceId)}&secret=${encodeURIComponent(config.readSecret)}`;
  try {
    const res = await appFetch(endpoint, { method: 'GET' });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      tunnelUrl?: string | null;
      lanUrl?: string | null;
    };
    if (!data?.ok) return null;
    const tunnelUrl =
      typeof data.tunnelUrl === 'string' && /^https?:\/\/.+/i.test(data.tunnelUrl.trim())
        ? data.tunnelUrl.trim().replace(/\/+$/, '')
        : null;
    const lanUrl =
      typeof data.lanUrl === 'string' && /^https?:\/\/.+/i.test(data.lanUrl.trim())
        ? data.lanUrl.trim().replace(/\/+$/, '')
        : null;
    return { tunnelUrl, lanUrl };
  } catch {
    return null;
  }
}
