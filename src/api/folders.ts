import { apiFetch } from './client';
import type { ProjectDetail, ProjectResource, ProjectSummary } from './types';

interface RawFolderResponse {
  id: string;
  name?: string;
  parent_id?: string | null;
  is_expanded?: boolean;
  created_at?: number;
  updated_at?: number;
  data?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
}

function normalizeTs(ts?: number): number {
  if (!ts || !Number.isFinite(ts)) return Date.now();
  return ts < 1e12 ? ts * 1000 : ts;
}

function toProjectSummary(raw: RawFolderResponse): ProjectSummary {
  return {
    id: raw.id,
    name: raw.name?.trim() || '未命名项目',
    parentId: raw.parent_id ?? null,
    isExpanded: Boolean(raw.is_expanded),
    createdAt: normalizeTs(raw.created_at),
    updatedAt: normalizeTs(raw.updated_at),
  };
}

function parseResources(data?: Record<string, unknown> | null): ProjectResource[] {
  const rawFiles = data?.files;
  if (!Array.isArray(rawFiles)) return [];
  const list: ProjectResource[] = [];
  for (const item of rawFiles) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id : '';
    if (!id) continue;
    const rawType = String(obj.type || 'file').toLowerCase();
    const type: 'file' | 'collection' =
      rawType === 'collection' || rawType === 'knowledge' ? 'collection' : 'file';
    const name =
      (typeof obj.name === 'string' && obj.name.trim()) ||
      (typeof obj.filename === 'string' && obj.filename.trim()) ||
      id;
    list.push({
      id,
      type,
      name,
      description: typeof obj.description === 'string' ? obj.description : undefined,
      size: typeof obj.size === 'number' ? obj.size : undefined,
      mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : undefined,
      readMode: obj.context === 'full' ? 'full' : 'retrieval',
    });
  }
  return list;
}

function toProjectDetail(raw: RawFolderResponse): ProjectDetail {
  const rawData = raw.data && typeof raw.data === 'object' ? { ...raw.data } : {};
  const systemPrompt =
    typeof rawData.system_prompt === 'string' ? rawData.system_prompt : '';
  return {
    ...toProjectSummary(raw),
    systemPrompt,
    resources: parseResources(rawData),
    _rawData: rawData,
  };
}

export async function listProjects(
  baseUrl: string,
  token: string,
): Promise<ProjectSummary[]> {
  const res = await apiFetch<RawFolderResponse[]>(baseUrl, '/api/v1/folders/', {
    method: 'GET',
    token,
  });
  return (Array.isArray(res) ? res : [])
    .map(toProjectSummary)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

export async function getProject(
  baseUrl: string,
  token: string,
  projectId: string,
): Promise<ProjectDetail> {
  const raw = await apiFetch<RawFolderResponse>(
    baseUrl,
    `/api/v1/folders/${encodeURIComponent(projectId)}`,
    {
      method: 'GET',
      token,
    },
  );
  return toProjectDetail(raw);
}

export async function createProject(
  baseUrl: string,
  token: string,
  name: string,
  parentId?: string | null,
): Promise<ProjectSummary> {
  const body: Record<string, unknown> = {
    name: name.trim() || '新建项目',
  };
  if (parentId) {
    body.parent_id = parentId;
  }
  const raw = await apiFetch<RawFolderResponse>(baseUrl, '/api/v1/folders/', {
    method: 'POST',
    token,
    body: JSON.stringify(body),
  });
  return toProjectSummary(raw);
}

export async function updateProject(
  baseUrl: string,
  token: string,
  projectId: string,
  patch: {
    name?: string;
    systemPrompt?: string;
    resources?: ProjectResource[];
    _rawData?: Record<string, unknown>;
  },
): Promise<ProjectDetail> {
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) {
    body.name = patch.name.trim() || '未命名项目';
  }
  if (patch.systemPrompt !== undefined || patch.resources !== undefined) {
    const mergedData: Record<string, unknown> = { ...(patch._rawData || {}) };
    if (patch.systemPrompt !== undefined) {
      mergedData.system_prompt = patch.systemPrompt;
    }
    if (patch.resources !== undefined) {
      mergedData.files = patch.resources.map((r) => ({
        type: r.type,
        id: r.id,
        name: r.name,
        ...(r.description ? { description: r.description } : {}),
        ...(typeof r.size === 'number' ? { size: r.size } : {}),
        ...(r.mimeType ? { mimeType: r.mimeType } : {}),
        ...(r.readMode === 'full' ? { context: 'full' } : {}),
      }));
    }
    body.data = mergedData;
  }

  const raw = await apiFetch<RawFolderResponse>(
    baseUrl,
    `/api/v1/folders/${encodeURIComponent(projectId)}/update`,
    {
      method: 'POST',
      token,
      body: JSON.stringify(body),
    },
  );
  return toProjectDetail(raw);
}

export async function setProjectExpanded(
  baseUrl: string,
  token: string,
  projectId: string,
  isExpanded: boolean,
): Promise<void> {
  try {
    await apiFetch<unknown>(
      baseUrl,
      `/api/v1/folders/${encodeURIComponent(projectId)}/update/expanded`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ is_expanded: isExpanded }),
      },
    );
  } catch {
    // Best-effort UI expand state sync
  }
}

export async function deleteProject(
  baseUrl: string,
  token: string,
  projectId: string,
  deleteContents = false,
): Promise<void> {
  await apiFetch<unknown>(
    baseUrl,
    `/api/v1/folders/${encodeURIComponent(projectId)}?delete_contents=${deleteContents ? 'true' : 'false'}`,
    {
      method: 'DELETE',
      token,
    },
  );
}
