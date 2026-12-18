import { apiFetch } from './client';

/* ================= OpenAI Connections ================= */

export interface OpenAIConnectionEntry {
  url: string;
  key: string;
  config: Record<string, unknown>;
}

export interface OpenAIConfigSummary {
  enabled: boolean;
  connections: OpenAIConnectionEntry[];
}

interface RawOpenAIConfig {
  ENABLE_OPENAI_API?: boolean | null;
  OPENAI_API_BASE_URLS?: string[];
  OPENAI_API_KEYS?: string[];
  OPENAI_API_CONFIGS?: Record<string, Record<string, unknown>>;
  [key: string]: unknown;
}

export async function getOpenAIConfig(
  baseUrl: string,
  token: string,
): Promise<OpenAIConfigSummary> {
  const raw = await apiFetch<RawOpenAIConfig>(baseUrl, '/openai/config', {
    method: 'GET',
    token,
  });
  const urls = Array.isArray(raw?.OPENAI_API_BASE_URLS) ? raw.OPENAI_API_BASE_URLS : [];
  const keys = Array.isArray(raw?.OPENAI_API_KEYS) ? raw.OPENAI_API_KEYS : [];
  const configs = raw?.OPENAI_API_CONFIGS && typeof raw.OPENAI_API_CONFIGS === 'object'
    ? raw.OPENAI_API_CONFIGS
    : {};

  const connections: OpenAIConnectionEntry[] = urls.map((url, idx) => ({
    url: url || '',
    key: keys[idx] || '',
    config: configs[String(idx)] && typeof configs[String(idx)] === 'object'
      ? { ...configs[String(idx)] }
      : {},
  }));

  return {
    enabled: raw?.ENABLE_OPENAI_API !== false,
    connections,
  };
}

/**
 * Ironclad GET -> merge -> POST for /openai/config/update
 */
export async function updateOpenAIConfig(
  baseUrl: string,
  token: string,
  patch: { enabled?: boolean; connections: OpenAIConnectionEntry[] },
): Promise<OpenAIConfigSummary> {
  const current = await apiFetch<RawOpenAIConfig>(baseUrl, '/openai/config', {
    method: 'GET',
    token,
  });

  const nextUrls: string[] = [];
  const nextKeys: string[] = [];
  const nextConfigs: Record<string, Record<string, unknown>> = {};

  patch.connections.forEach((conn, idx) => {
    nextUrls.push(conn.url.trim().replace(/\/+$/, ''));
    nextKeys.push(conn.key.trim());
    nextConfigs[String(idx)] = conn.config && typeof conn.config === 'object' ? { ...conn.config } : {};
  });

  const payload = {
    ENABLE_OPENAI_API: patch.enabled !== undefined ? patch.enabled : current?.ENABLE_OPENAI_API ?? true,
    OPENAI_API_BASE_URLS: nextUrls,
    OPENAI_API_KEYS: nextKeys,
    OPENAI_API_CONFIGS: nextConfigs,
  };

  await apiFetch<unknown>(baseUrl, '/openai/config/update', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  });

  return getOpenAIConfig(baseUrl, token);
}

export async function verifyOpenAIConnection(
  baseUrl: string,
  token: string,
  url: string,
  key: string,
  config?: Record<string, unknown>,
): Promise<void> {
  await apiFetch<unknown>(baseUrl, '/openai/verify', {
    method: 'POST',
    token,
    body: JSON.stringify({
      url: url.trim().replace(/\/+$/, ''),
      key: key.trim(),
      config: config || {},
    }),
  });
}

/* ================= Retrieval & Web Search ================= */

export interface RetrievalConfigSummary {
  pdfLoaderMode: string;
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  hybridSearch: boolean;
  hybridSearchEnriched: boolean;
  bm25Weight: number;
  fullTextThreshold: number;
  fullTextThresholdType: string;
  webSearchEnabled: boolean;
  webSearchEngine: string;
  webSearchResultCount: number;
}

export interface EmbeddingConfigSummary {
  engine: string;
  model: string;
  batchSize: number;
}

export async function getRetrievalConfig(
  baseUrl: string,
  token: string,
): Promise<RetrievalConfigSummary> {
  const raw = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/retrieval/config', {
    method: 'GET',
    token,
  });
  const web = (raw?.web && typeof raw.web === 'object' ? raw.web : {}) as Record<string, unknown>;
  return {
    pdfLoaderMode: String(raw?.PDF_LOADER_MODE || 'single'),
    chunkSize: Number(raw?.CHUNK_SIZE ?? 1000),
    chunkOverlap: Number(raw?.CHUNK_OVERLAP ?? 100),
    topK: Number(raw?.TOP_K ?? 5),
    hybridSearch: Boolean(raw?.ENABLE_RAG_HYBRID_SEARCH),
    hybridSearchEnriched: Boolean(raw?.ENABLE_RAG_HYBRID_SEARCH_ENRICHED_TEXTS),
    bm25Weight: Number(raw?.HYBRID_BM25_WEIGHT ?? 0.5),
    fullTextThreshold: Number(raw?.RAG_FULL_TEXT_THRESHOLD ?? 0),
    fullTextThresholdType: String(raw?.RAG_FULL_TEXT_THRESHOLD_TYPE || 'tokens'),
    webSearchEnabled: Boolean(web.ENABLE_WEB_SEARCH),
    webSearchEngine: String(web.WEB_SEARCH_ENGINE || ''),
    webSearchResultCount: Number(web.WEB_SEARCH_RESULT_COUNT ?? 5),
  };
}

/**
 * Ironclad GET -> merge -> POST for /api/v1/retrieval/config/update
 */
export async function updateRetrievalConfig(
  baseUrl: string,
  token: string,
  patch: Partial<{
    pdfLoaderMode: string;
    chunkSize: number;
    chunkOverlap: number;
    topK: number;
    hybridSearch: boolean;
    hybridSearchEnriched: boolean;
    bm25Weight: number;
    fullTextThreshold: number;
    fullTextThresholdType: string;
    webSearchEnabled: boolean;
    webSearchEngine: string;
    webSearchResultCount: number;
  }>,
): Promise<RetrievalConfigSummary> {
  const current = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/retrieval/config', {
    method: 'GET',
    token,
  });

  const payload: Record<string, unknown> = { ...current };
  delete payload.status;

  if (patch.pdfLoaderMode !== undefined) payload.PDF_LOADER_MODE = patch.pdfLoaderMode;
  if (patch.chunkSize !== undefined) payload.CHUNK_SIZE = patch.chunkSize;
  if (patch.chunkOverlap !== undefined) payload.CHUNK_OVERLAP = patch.chunkOverlap;
  if (patch.topK !== undefined) payload.TOP_K = patch.topK;
  if (patch.hybridSearch !== undefined) payload.ENABLE_RAG_HYBRID_SEARCH = patch.hybridSearch;
  if (patch.hybridSearchEnriched !== undefined) {
    payload.ENABLE_RAG_HYBRID_SEARCH_ENRICHED_TEXTS = patch.hybridSearchEnriched;
  }
  if (patch.bm25Weight !== undefined) payload.HYBRID_BM25_WEIGHT = patch.bm25Weight;
  if (patch.fullTextThreshold !== undefined) {
    payload.RAG_FULL_TEXT_THRESHOLD = patch.fullTextThreshold;
  }
  if (patch.fullTextThresholdType !== undefined) {
    payload.RAG_FULL_TEXT_THRESHOLD_TYPE = patch.fullTextThresholdType;
  }

  if (
    patch.webSearchEnabled !== undefined ||
    patch.webSearchEngine !== undefined ||
    patch.webSearchResultCount !== undefined
  ) {
    const currentWeb =
      current?.web && typeof current.web === 'object'
        ? { ...(current.web as Record<string, unknown>) }
        : {};
    if (patch.webSearchEnabled !== undefined) currentWeb.ENABLE_WEB_SEARCH = patch.webSearchEnabled;
    if (patch.webSearchEngine !== undefined) currentWeb.WEB_SEARCH_ENGINE = patch.webSearchEngine;
    if (patch.webSearchResultCount !== undefined) {
      currentWeb.WEB_SEARCH_RESULT_COUNT = patch.webSearchResultCount;
    }
    payload.web = currentWeb;
  }

  await apiFetch<unknown>(baseUrl, '/api/v1/retrieval/config/update', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  });

  return getRetrievalConfig(baseUrl, token);
}

export async function getEmbeddingConfig(
  baseUrl: string,
  token: string,
): Promise<EmbeddingConfigSummary> {
  const raw = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/retrieval/embedding', {
    method: 'GET',
    token,
  });
  return {
    engine: String(raw?.embedding_engine ?? raw?.RAG_EMBEDDING_ENGINE ?? ''),
    model: String(raw?.embedding_model ?? raw?.RAG_EMBEDDING_MODEL ?? ''),
    batchSize: Number(raw?.embedding_batch_size ?? raw?.RAG_EMBEDDING_BATCH_SIZE ?? 1),
  };
}

/**
 * Ironclad GET -> merge -> POST for /api/v1/retrieval/embedding/update
 */
export async function updateEmbeddingConfig(
  baseUrl: string,
  token: string,
  patch: { model?: string; batchSize?: number },
): Promise<EmbeddingConfigSummary> {
  const current = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/retrieval/embedding', {
    method: 'GET',
    token,
  });
  const payload: Record<string, unknown> = {
    RAG_EMBEDDING_ENGINE: String(current?.embedding_engine ?? current?.RAG_EMBEDDING_ENGINE ?? ''),
    RAG_EMBEDDING_MODEL:
      patch.model !== undefined
        ? patch.model.trim()
        : String(current?.embedding_model ?? current?.RAG_EMBEDDING_MODEL ?? ''),
    RAG_EMBEDDING_BATCH_SIZE:
      patch.batchSize !== undefined
        ? patch.batchSize
        : Number(current?.embedding_batch_size ?? current?.RAG_EMBEDDING_BATCH_SIZE ?? 1),
    ...(current?.openai_config ? { openai_config: current.openai_config } : {}),
    ...(current?.ollama_config ? { ollama_config: current.ollama_config } : {}),
    ...(current?.azure_openai_config ? { azure_openai_config: current.azure_openai_config } : {}),
    ...(current?.RAG_EMBEDDING_QUERY_PREFIX !== undefined
      ? { RAG_EMBEDDING_QUERY_PREFIX: current.RAG_EMBEDDING_QUERY_PREFIX }
      : {}),
    ...(current?.RAG_EMBEDDING_CONTENT_PREFIX !== undefined
      ? { RAG_EMBEDDING_CONTENT_PREFIX: current.RAG_EMBEDDING_CONTENT_PREFIX }
      : {}),
    ...(current?.ENABLE_ASYNC_EMBEDDING !== undefined
      ? { ENABLE_ASYNC_EMBEDDING: current.ENABLE_ASYNC_EMBEDDING }
      : {}),
    ...(current?.RAG_EMBEDDING_CONCURRENT_REQUESTS !== undefined
      ? { RAG_EMBEDDING_CONCURRENT_REQUESTS: current.RAG_EMBEDDING_CONCURRENT_REQUESTS }
      : {}),
  };

  await apiFetch<unknown>(baseUrl, '/api/v1/retrieval/embedding/update', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  });

  return getEmbeddingConfig(baseUrl, token);
}

/**
 * Triggers safe vector index rebuild ONLY (never resets or deletes libraries).
 */
export async function triggerRetrievalReindex(baseUrl: string, token: string): Promise<void> {
  await apiFetch<unknown>(baseUrl, '/api/v1/retrieval/reindex', {
    method: 'POST',
    token,
    body: JSON.stringify({}),
  });
}

/* ================= Images Config ================= */

export interface ImageConnectionEntry {
  id?: string | null;
  name: string;
  type: string;
  url: string;
  key: string;
  config: Record<string, unknown>;
}

export interface ImagesConfigSummary {
  enabled: boolean;
  promptGenerationEnabled: boolean;
  editEnabled: boolean;
  defaultModel: string;
  editDefaultModel: string;
  connections: ImageConnectionEntry[];
}

export async function getImagesConfig(
  baseUrl: string,
  token: string,
): Promise<ImagesConfigSummary> {
  const raw = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/images/config', {
    method: 'GET',
    token,
  });
  const conns = Array.isArray(raw?.IMAGE_CONNECTIONS)
    ? (raw.IMAGE_CONNECTIONS as Array<Record<string, unknown>>)
    : [];
  return {
    enabled: Boolean(raw?.ENABLE_IMAGE_GENERATION),
    promptGenerationEnabled: Boolean(raw?.ENABLE_IMAGE_PROMPT_GENERATION),
    editEnabled: Boolean(raw?.ENABLE_IMAGE_EDIT),
    defaultModel: String(raw?.IMAGE_GENERATION_DEFAULT_MODEL || ''),
    editDefaultModel: String(raw?.IMAGE_EDIT_DEFAULT_MODEL || ''),
    connections: conns.map((c) => ({
      id: typeof c.id === 'string' ? c.id : null,
      name: String(c.name || ''),
      type: String(c.type || 'openai'),
      url: String(c.url || ''),
      key: String(c.key || ''),
      config: c.config && typeof c.config === 'object' ? { ...(c.config as Record<string, unknown>) } : {},
    })),
  };
}

/**
 * Ironclad GET -> merge -> POST for /api/v1/images/config/update
 */
export async function updateImagesConfig(
  baseUrl: string,
  token: string,
  patch: Partial<{
    enabled: boolean;
    defaultModel: string;
    primaryUrl: string;
    primaryKey: string;
    primaryType: string;
  }>,
): Promise<ImagesConfigSummary> {
  const current = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/images/config', {
    method: 'GET',
    token,
  });
  const payload: Record<string, unknown> = { ...current };
  if (patch.enabled !== undefined) payload.ENABLE_IMAGE_GENERATION = patch.enabled;
  if (patch.defaultModel !== undefined) {
    payload.IMAGE_GENERATION_DEFAULT_MODEL = patch.defaultModel.trim();
  }

  if (patch.primaryUrl !== undefined || patch.primaryKey !== undefined) {
    const existing = Array.isArray(current?.IMAGE_CONNECTIONS)
      ? (current.IMAGE_CONNECTIONS as Array<Record<string, unknown>>).map((c) => ({ ...c }))
      : [];
    if (existing.length === 0) {
      if (patch.primaryUrl?.trim() || patch.primaryKey?.trim()) {
        existing.push({
          name: 'Default',
          type: patch.primaryType || 'openai',
          url: (patch.primaryUrl || '').trim().replace(/\/+$/, ''),
          key: (patch.primaryKey || '').trim(),
          config: {},
        });
      }
    } else {
      if (patch.primaryUrl !== undefined) {
        existing[0].url = patch.primaryUrl.trim().replace(/\/+$/, '');
      }
      if (patch.primaryKey !== undefined) {
        existing[0].key = patch.primaryKey.trim();
      }
    }
    payload.IMAGE_CONNECTIONS = existing;
  }

  await apiFetch<unknown>(baseUrl, '/api/v1/images/config/update', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  });

  return getImagesConfig(baseUrl, token);
}

/* ================= Auth Admin / Security ================= */

export interface AuthAdminConfigSummary {
  enableSignup: boolean;
  defaultUserRole: string;
}

export async function getAuthAdminConfig(
  baseUrl: string,
  token: string,
): Promise<AuthAdminConfigSummary> {
  const raw = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/auths/admin/config', {
    method: 'GET',
    token,
  });
  return {
    enableSignup: Boolean(raw?.ENABLE_SIGNUP),
    defaultUserRole: String(raw?.DEFAULT_USER_ROLE || 'pending'),
  };
}

/**
 * Ironclad GET -> merge -> POST for /api/v1/auths/admin/config
 */
export async function updateAuthAdminConfig(
  baseUrl: string,
  token: string,
  patch: Partial<{ enableSignup: boolean; defaultUserRole: string }>,
): Promise<AuthAdminConfigSummary> {
  const current = await apiFetch<Record<string, unknown>>(baseUrl, '/api/v1/auths/admin/config', {
    method: 'GET',
    token,
  });
  const payload: Record<string, unknown> = { ...current };
  if (patch.enableSignup !== undefined) payload.ENABLE_SIGNUP = patch.enableSignup;
  if (patch.defaultUserRole !== undefined) payload.DEFAULT_USER_ROLE = patch.defaultUserRole;

  await apiFetch<unknown>(baseUrl, '/api/v1/auths/admin/config', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  });

  return getAuthAdminConfig(baseUrl, token);
}
