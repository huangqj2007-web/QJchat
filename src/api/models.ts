import { apiFetch } from './client';
import type { ModelItem } from './types';

interface RawModel {
  id?: string;
  name?: string;
  owned_by?: string;
  base_model_id?: string | null;
  info?: {
    base_model_id?: string | null;
    meta?: {
      description?: string;
    };
  };
}

interface RawModelsResponse {
  data?: RawModel[];
}

export async function fetchModels(baseUrl: string, token: string): Promise<ModelItem[]> {
  const res = await apiFetch<RawModelsResponse | RawModel[]>(baseUrl, '/api/models', {
    method: 'GET',
    token,
  });

  const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];

  return list
    .filter((item): item is RawModel & { id: string } => typeof item?.id === 'string' && item.id.length > 0)
    .map((item) => ({
      id: item.id,
      name: item.name?.trim() || item.id,
      ownedBy: item.owned_by,
      description: item.info?.meta?.description,
      baseModelId: item.info?.base_model_id ?? item.base_model_id ?? null,
    }));
}
