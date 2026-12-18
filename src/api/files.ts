import { apiFetch } from './client';
import type { KnowledgeItem, LibraryFileItem } from './types';

interface RawUploadResponse {
  id: string;
  filename?: string;
  created_at?: number;
  updated_at?: number;
  data?: {
    content?: string;
    status?: string;
  } | null;
  meta?: {
    name?: string;
    content_type?: string;
    size?: number;
    [key: string]: unknown;
  } | null;
}

interface RawFileListResponse {
  items?: RawUploadResponse[];
  total?: number;
}

interface RawKnowledgeItem {
  id: string;
  name?: string;
  description?: string;
  file_count?: number | null;
  created_at?: number;
  updated_at?: number;
}

interface RawKnowledgeListResponse {
  items?: RawKnowledgeItem[];
  total?: number;
}

function normalizeTs(ts?: number): number {
  if (!ts || !Number.isFinite(ts)) return Date.now();
  return ts < 1e12 ? ts * 1000 : ts;
}

export interface FileProcessStatusResult {
  status: 'pending' | 'processing' | 'completed' | 'failed';
  error?: string;
}

export async function uploadFileToBackend(
  baseUrl: string,
  token: string,
  file: File,
): Promise<{ id: string; filename: string; initialContent?: string }> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await apiFetch<RawUploadResponse>(
    baseUrl,
    '/api/v1/files/?process=true&process_in_background=true',
    {
      method: 'POST',
      token,
      body: formData,
    },
  );

  return {
    id: res.id,
    filename: res.filename || file.name,
    initialContent: typeof res.data?.content === 'string' ? res.data.content : undefined,
  };
}

export async function getFileProcessStatus(
  baseUrl: string,
  token: string,
  fileId: string,
): Promise<FileProcessStatusResult> {
  const raw = await apiFetch<Record<string, unknown>>(
    baseUrl,
    `/api/v1/files/${encodeURIComponent(fileId)}/process/status`,
    {
      method: 'GET',
      token,
    },
  );

  const rawStatus =
    typeof raw?.status === 'string'
      ? raw.status
      : typeof (raw?.data as Record<string, unknown> | undefined)?.status === 'string'
        ? String((raw.data as Record<string, unknown>).status)
        : '';

  const normalized = rawStatus.toLowerCase();
  const error =
    typeof raw?.error === 'string'
      ? raw.error
      : typeof (raw?.data as Record<string, unknown> | undefined)?.error === 'string'
        ? String((raw.data as Record<string, unknown>).error)
        : undefined;

  if (normalized === 'completed' || normalized === 'done' || normalized === 'success') {
    return { status: 'completed' };
  }
  if (normalized === 'failed' || normalized === 'error') {
    return { status: 'failed', error: error || '文件解析失败' };
  }
  if (normalized === 'processing' || normalized === 'in_progress') {
    return { status: 'processing' };
  }
  return { status: 'pending' };
}

export async function getFileExtractedContent(
  baseUrl: string,
  token: string,
  fileId: string,
): Promise<string> {
  try {
    const res = await apiFetch<Record<string, unknown> | string>(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(fileId)}/data/content`,
      {
        method: 'GET',
        token,
      },
    );
    if (typeof res === 'string') return res;
    if (typeof res?.content === 'string') return res.content;
    if (typeof (res?.data as Record<string, unknown> | undefined)?.content === 'string') {
      return String((res.data as Record<string, unknown>).content);
    }
  } catch {
    // Fallback to GET /api/v1/files/{id}
  }

  try {
    const fileRecord = await apiFetch<Record<string, unknown>>(
      baseUrl,
      `/api/v1/files/${encodeURIComponent(fileId)}`,
      {
        method: 'GET',
        token,
      },
    );
    const data = fileRecord?.data as Record<string, unknown> | undefined;
    if (typeof data?.content === 'string') return data.content;
  } catch {
    // Return empty string if unavailable
  }

  return '';
}

export async function pollFileProcessing(
  baseUrl: string,
  token: string,
  fileId: string,
  options: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<{ ok: true; extractedText: string; isEmptyText: boolean } | { ok: false; error: string }> {
  const intervalMs = options.intervalMs ?? 1000;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (options.signal?.aborted) {
      return { ok: false, error: '已取消上传' };
    }

    const result = await getFileProcessStatus(baseUrl, token, fileId);
    if (result.status === 'completed') {
      const extractedText = await getFileExtractedContent(baseUrl, token, fileId);
      return {
        ok: true,
        extractedText,
        isEmptyText: extractedText.trim().length === 0,
      };
    }

    if (result.status === 'failed') {
      return { ok: false, error: result.error || '文件解析失败' };
    }

    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, intervalMs);
      options.signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }

  return { ok: false, error: '文件解析超时，请稍后重试' };
}

export async function listLibraryFiles(
  baseUrl: string,
  token: string,
): Promise<LibraryFileItem[]> {
  const res = await apiFetch<RawFileListResponse | RawUploadResponse[]>(
    baseUrl,
    '/api/v1/files/?content=false',
    {
      method: 'GET',
      token,
    },
  );
  const items = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
  return items
    .map((f) => ({
      id: f.id,
      name: f.meta?.name || f.filename || f.id,
      size: typeof f.meta?.size === 'number' ? f.meta.size : 0,
      mimeType: typeof f.meta?.content_type === 'string' ? f.meta.content_type : '',
      createdAt: normalizeTs(f.created_at),
      updatedAt: normalizeTs(f.updated_at ?? f.created_at),
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteLibraryFile(
  baseUrl: string,
  token: string,
  fileId: string,
): Promise<void> {
  await apiFetch<unknown>(baseUrl, `/api/v1/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function listKnowledgeBases(
  baseUrl: string,
  token: string,
): Promise<KnowledgeItem[]> {
  const res = await apiFetch<RawKnowledgeListResponse | RawKnowledgeItem[]>(
    baseUrl,
    '/api/v1/knowledge/',
    {
      method: 'GET',
      token,
    },
  );
  const items = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
  return items
    .map((k) => ({
      id: k.id,
      name: k.name?.trim() || '未命名知识库',
      description: k.description?.trim() || '',
      fileCount: typeof k.file_count === 'number' ? k.file_count : 0,
      createdAt: normalizeTs(k.created_at),
      updatedAt: normalizeTs(k.updated_at ?? k.created_at),
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
