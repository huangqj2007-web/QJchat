import { apiFetch } from './client';
import type { MemoryItem, MemoryProvider } from './types';

interface RawMemoryModel {
  id: string;
  content?: string;
  type?: 'user' | 'context';
  folder_id?: string | null;
  created_at?: number;
  updated_at?: number;
}

function normalizeTs(ts?: number): number {
  if (!ts || !Number.isFinite(ts)) return Date.now();
  return ts < 1e12 ? ts * 1000 : ts;
}

function toMemoryItem(raw: RawMemoryModel): MemoryItem {
  return {
    id: raw.id,
    content: raw.content || '',
    type: raw.type === 'user' ? 'user' : 'context',
    folderId: raw.folder_id ?? null,
    createdAt: normalizeTs(raw.created_at),
    updatedAt: normalizeTs(raw.updated_at),
  };
}

/**
 * Default MemoryProvider backed by Open WebUI /api/v1/memories/* endpoints.
 * Future backends (e.g. OpenMemory MCP) only need to implement MemoryProvider.
 */
export class OpenWebUIMemoryProvider implements MemoryProvider {
  readonly name = 'Open WebUI Memory';
  private baseUrl: string;
  private token: string;

  constructor(baseUrl: string, token: string) {
    this.baseUrl = baseUrl;
    this.token = token;
  }

  async list(): Promise<MemoryItem[]> {
    const res = await apiFetch<RawMemoryModel[]>(this.baseUrl, '/api/v1/memories/', {
      method: 'GET',
      token: this.token,
    });
    return (Array.isArray(res) ? res : [])
      .map(toMemoryItem)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async add(
    content: string,
    options?: { type?: 'user' | 'context'; folderId?: string | null },
  ): Promise<MemoryItem> {
    const raw = await apiFetch<RawMemoryModel>(this.baseUrl, '/api/v1/memories/add', {
      method: 'POST',
      token: this.token,
      body: JSON.stringify({
        content: content.trim(),
        type: options?.type ?? 'user',
        ...(options?.folderId ? { folder_id: options.folderId } : {}),
      }),
    });
    return toMemoryItem(raw);
  }

  async update(id: string, content: string): Promise<MemoryItem> {
    const raw = await apiFetch<RawMemoryModel>(
      this.baseUrl,
      `/api/v1/memories/${encodeURIComponent(id)}/update`,
      {
        method: 'POST',
        token: this.token,
        body: JSON.stringify({ content: content.trim() }),
      },
    );
    return toMemoryItem(raw);
  }

  async remove(id: string): Promise<void> {
    await apiFetch<boolean>(
      this.baseUrl,
      `/api/v1/memories/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        token: this.token,
      },
    );
  }
}

export function createMemoryProvider(baseUrl: string, token: string): MemoryProvider {
  return new OpenWebUIMemoryProvider(baseUrl, token);
}
