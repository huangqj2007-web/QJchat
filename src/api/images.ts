import { ApiError, apiFetch, apiRawFetch, appFetch, buildApiUrl, normalizeBaseUrl } from './client';
import type { GeneratedImage } from './types';

interface RawImageItem {
  url?: string;
  b64_json?: string;
  revised_prompt?: string;
}

interface RawImageResponse {
  data?: RawImageItem[];
}

export function isImageGenUnconfiguredError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  if (err.status === 404 || err.status === 501) return true;
  if (err.status === 400 || err.status === 403 || err.status === 422 || err.status === 500) {
    const text = `${err.message || ''} ${err.detail || ''}`.toLowerCase();
    return (
      text.includes('not enabled') ||
      text.includes('disabled') ||
      text.includes('not configured') ||
      text.includes('api key') ||
      text.includes('no image') ||
      text.includes('image generation') ||
      text.includes('engine') ||
      text.includes('unauthorized') ||
      text.includes('permission') ||
      text.includes('connection') ||
      text.includes('default model')
    );
  }
  return false;
}

export async function generateImages(
  baseUrl: string,
  token: string,
  prompt: string,
  options?: { model?: string; size?: string; n?: number },
): Promise<GeneratedImage[]> {
  const body: Record<string, unknown> = {
    prompt: prompt.trim(),
    n: options?.n ?? 1,
  };
  if (options?.model) body.model = options.model;
  if (options?.size) body.size = options.size;

  const res = await apiFetch<RawImageItem[] | RawImageResponse>(
    baseUrl,
    '/api/v1/images/generations',
    {
      method: 'POST',
      token,
      body: JSON.stringify(body),
    },
  );

  const items = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
  const results: GeneratedImage[] = [];
  for (const item of items) {
    if (typeof item?.url === 'string' && item.url.trim()) {
      results.push({
        url: item.url.trim(),
        revisedPrompt: item.revised_prompt,
      });
    } else if (typeof item?.b64_json === 'string' && item.b64_json.trim()) {
      results.push({
        url: `data:image/png;base64,${item.b64_json.trim()}`,
        revisedPrompt: item.revised_prompt,
      });
    }
  }

  if (results.length === 0) {
    throw new ApiError('后端未返回生成的图片结果。', 500);
  }

  return results;
}

export function isProtectedBackendImageUrl(src: string, baseUrl: string): boolean {
  if (!src || src.startsWith('data:') || src.startsWith('blob:')) return false;
  if (src.startsWith('/api/v1/files/') || src.startsWith('/cache/')) return true;
  const normalizedBase = normalizeBaseUrl(baseUrl);
  if (normalizedBase && src.startsWith(`${normalizedBase}/api/v1/files/`)) return true;
  return false;
}

export function resolveBackendImageUrl(src: string, baseUrl: string): string {
  if (!src) return '';
  if (src.startsWith('data:') || src.startsWith('blob:') || /^https?:\/\//i.test(src)) {
    return src;
  }
  return buildApiUrl(baseUrl, src);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片数据失败'));
    reader.readAsDataURL(blob);
  });
}

export async function fetchAuthenticatedImageAsDataUrl(
  src: string,
  baseUrl: string,
  token: string,
): Promise<string> {
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const path =
    normalizedBase && src.startsWith(normalizedBase)
      ? src.slice(normalizedBase.length)
      : src;
  const res = await apiRawFetch(baseUrl, path, {
    method: 'GET',
    token: token || undefined,
  });
  if (!res.ok) {
    throw new Error(`图片加载失败 (${res.status})`);
  }
  const blob = await res.blob();
  return blobToDataUrl(blob);
}

export async function imageUrlToDataUrl(
  src: string,
  baseUrl: string,
  token?: string,
): Promise<string> {
  if (src.startsWith('data:')) return src;
  if (isProtectedBackendImageUrl(src, baseUrl)) {
    return fetchAuthenticatedImageAsDataUrl(src, baseUrl, token || '');
  }
  const res = await appFetch(resolveBackendImageUrl(src, baseUrl));
  if (!res.ok) throw new Error('无法读取该图片');
  const blob = await res.blob();
  return blobToDataUrl(blob);
}
