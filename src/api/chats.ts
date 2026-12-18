import { apiFetch } from './client';
import { splitInlineThinking } from './completions';
import type {
  ChatDetail,
  ChatMessage,
  ChatSummary,
  FileAttachment,
  ImageAttachment,
  MessageVariant,
} from './types';

interface RawChatSummary {
  id: string;
  title?: string;
  created_at?: number;
  updated_at?: number;
  archived?: boolean;
  pinned?: boolean | null;
}

interface RawChatMessage {
  id?: string;
  parentId?: string | null;
  childrenIds?: string[];
  role?: 'user' | 'assistant' | 'system';
  content?: string | Array<{ type?: string; text?: string; image_url?: { url?: string } }>;
  quote?: string;
  reasoning?: string;
  reasoning_content?: string;
  thinking?: string;
  reasoningDurationMs?: number;
  timestamp?: number;
  model?: string;
  files?: Array<Record<string, unknown>>;
  images?: ImageAttachment[];
  citations?: Array<{ id?: string; title?: string; url?: string; snippet?: string; domain?: string }>;
  variants?: MessageVariant[];
  activeVariantIndex?: number;
}

interface RawChatPayload {
  id?: string;
  title?: string;
  models?: string[];
  messages?: RawChatMessage[];
  history?: {
    messages?: Record<string, RawChatMessage>;
    currentId?: string | null;
  };
  timestamp?: number;
}

interface RawChatResponse {
  id: string;
  title?: string;
  created_at?: number;
  updated_at?: number;
  archived?: boolean;
  pinned?: boolean | null;
  folder_id?: string | null;
  chat?: RawChatPayload;
}

function normalizeTimestamp(ts?: number): number {
  if (!ts || !Number.isFinite(ts)) return Date.now();
  // Open WebUI stores unix seconds (~1.7e9); convert to ms if below 1e12.
  return ts < 1e12 ? ts * 1000 : ts;
}

function toUnixSeconds(ms: number): number {
  return Math.floor(ms / 1000);
}

function normalizeRawMessage(raw: RawChatMessage, fallbackIndex: number): ChatMessage {
  let textContent = '';
  const images: ImageAttachment[] = Array.isArray(raw.images) ? [...raw.images] : [];

  if (typeof raw.content === 'string') {
    textContent = raw.content;
  } else if (Array.isArray(raw.content)) {
    const parts: string[] = [];
    for (const part of raw.content) {
      if (part?.type === 'text' && typeof part.text === 'string') {
        parts.push(part.text);
      } else if (part?.type === 'image_url' && part.image_url?.url) {
        images.push({
          id: `img-${fallbackIndex}-${images.length}`,
          name: `图片 ${images.length + 1}`,
          dataUrl: part.image_url.url,
          mimeType: 'image/png',
          size: 0,
        });
      }
    }
    textContent = parts.join('\n');
  }

  const files: FileAttachment[] = [];
  if (Array.isArray(raw.files)) {
    for (const f of raw.files) {
      if (f && typeof f === 'object') {
        const type = String(f.type || '');
        if (type === 'image' && typeof f.url === 'string') {
          if (!images.some((img) => img.dataUrl === f.url)) {
            images.push({
              id: String(f.id || `img-${fallbackIndex}-${images.length}`),
              name: String(f.name || `图片 ${images.length + 1}`),
              dataUrl: f.url,
              mimeType: 'image/png',
              size: 0,
            });
          }
          continue;
        }
        const fileId = typeof f.id === 'string' ? f.id : typeof f.fileId === 'string' ? f.fileId : undefined;
        const name = typeof f.name === 'string' ? f.name : typeof f.filename === 'string' ? f.filename : '附件';
        if (fileId || name) {
          files.push({
            localId: String(f.localId || fileId || `file-${fallbackIndex}-${files.length}`),
            fileId,
            name,
            size: typeof f.size === 'number' ? f.size : 0,
            mimeType: typeof f.mimeType === 'string' ? f.mimeType : '',
            status: 'ready',
            extractedText: typeof f.extractedText === 'string' ? f.extractedText : undefined,
            isEmptyText: Boolean(f.isEmptyText),
          });
        }
      }
    }
  }

  const role = raw.role === 'assistant' || raw.role === 'system' ? raw.role : 'user';
  let reasoningText =
    typeof raw.reasoning === 'string'
      ? raw.reasoning
      : typeof raw.reasoning_content === 'string'
        ? raw.reasoning_content
        : typeof raw.thinking === 'string'
          ? raw.thinking
          : '';

  if (role === 'assistant' && textContent) {
    const split = splitInlineThinking(textContent);
    if (split.reasoning) {
      textContent = split.content;
      reasoningText = reasoningText
        ? `${reasoningText}\n\n${split.reasoning}`
        : split.reasoning;
    }
  }

  return {
    id: raw.id || `msg-${fallbackIndex}-${Math.random().toString(36).slice(2, 8)}`,
    role,
    content: textContent,
    ...(typeof raw.quote === 'string' && raw.quote.trim() ? { quote: raw.quote } : {}),
    reasoning: reasoningText || undefined,
    reasoningDurationMs:
      typeof raw.reasoningDurationMs === 'number' && Number.isFinite(raw.reasoningDurationMs)
        ? raw.reasoningDurationMs
        : undefined,
    createdAt: normalizeTimestamp(raw.timestamp),
    model: raw.model,
    images: images.length > 0 ? images : undefined,
    files: files.length > 0 ? files : undefined,
    citations: Array.isArray(raw.citations)
      ? raw.citations
          .filter((c) => c && (c.url || c.title))
          .map((c, idx) => ({
            id: c.id || `cit-${idx}`,
            title: c.title || c.url || '来源',
            url: c.url || '',
            snippet: c.snippet,
            domain: c.domain,
          }))
      : undefined,
    variants: Array.isArray(raw.variants)
      ? (() => {
          const clean = raw.variants.filter(
            (v) => v && (v.content?.trim().length > 0 || v.reasoning?.trim().length),
          );
          return clean.length > 1 ? clean : undefined;
        })()
      : undefined,
    activeVariantIndex:
      typeof raw.activeVariantIndex === 'number' ? raw.activeVariantIndex : undefined,
  };
}

function extractMessagesFromChat(chat?: RawChatPayload): ChatMessage[] {
  if (!chat) return [];

  // Prefer Open WebUI's history graph when currentId is present
  const historyMap = chat.history?.messages;
  const currentId = chat.history?.currentId;
  if (historyMap && currentId && historyMap[currentId]) {
    const chain: RawChatMessage[] = [];
    const visited = new Set<string>();
    let cursor: string | null | undefined = currentId;
    while (cursor && historyMap[cursor] && !visited.has(cursor)) {
      visited.add(cursor);
      const node: RawChatMessage = historyMap[cursor];
      chain.push(node);
      cursor = node.parentId;
    }
    chain.reverse();
    return chain.map((m, i) => normalizeRawMessage(m, i));
  }

  if (Array.isArray(chat.messages)) {
    return chat.messages.map((m, i) => normalizeRawMessage(m, i));
  }

  return [];
}

function serializeChatPayload(title: string, model: string | undefined, messages: ChatMessage[]): RawChatPayload {
  const historyMessages: Record<string, RawChatMessage> = {};
  const serializedList: RawChatMessage[] = [];

  messages.forEach((msg, index) => {
    const parentId = index > 0 ? messages[index - 1].id : null;
    const nextId = index < messages.length - 1 ? messages[index + 1].id : null;

    const filesPayload: Array<Record<string, unknown>> = [];
    if (msg.files?.length) {
      for (const f of msg.files) {
        filesPayload.push({
          type: 'file',
          id: f.fileId || f.localId,
          fileId: f.fileId,
          localId: f.localId,
          name: f.name,
          size: f.size,
          mimeType: f.mimeType,
          extractedText: f.extractedText,
          isEmptyText: f.isEmptyText,
        });
      }
    }
    if (msg.images?.length) {
      for (const img of msg.images) {
        filesPayload.push({
          type: 'image',
          id: img.id,
          name: img.name,
          url: img.dataUrl,
        });
      }
    }

    const raw: RawChatMessage = {
      id: msg.id,
      parentId,
      childrenIds: nextId ? [nextId] : [],
      role: msg.role,
      content: msg.content,
      ...(msg.quote ? { quote: msg.quote } : {}),
      ...(msg.reasoning ? { reasoning: msg.reasoning } : {}),
      ...(typeof msg.reasoningDurationMs === 'number'
        ? { reasoningDurationMs: msg.reasoningDurationMs }
        : {}),
      timestamp: toUnixSeconds(msg.createdAt),
      ...(msg.model ? { model: msg.model } : {}),
      ...(filesPayload.length ? { files: filesPayload } : {}),
      ...(msg.citations?.length ? { citations: msg.citations } : {}),
      ...(msg.variants?.length ? { variants: msg.variants } : {}),
      ...(typeof msg.activeVariantIndex === 'number'
        ? { activeVariantIndex: msg.activeVariantIndex }
        : {}),
    };

    historyMessages[msg.id] = raw;
    serializedList.push(raw);
  });

  return {
    title,
    models: model ? [model] : [],
    messages: serializedList,
    history: {
      messages: historyMessages,
      currentId: messages.length > 0 ? messages[messages.length - 1].id : null,
    },
    timestamp: Date.now(),
  };
}

function toChatSummary(raw: RawChatSummary, pinnedIds?: Set<string>): ChatSummary {
  return {
    id: raw.id,
    title: raw.title?.trim() || '新对话',
    createdAt: normalizeTimestamp(raw.created_at),
    updatedAt: normalizeTimestamp(raw.updated_at),
    pinned: Boolean(raw.pinned || pinnedIds?.has(raw.id)),
    archived: Boolean(raw.archived),
  };
}

export async function listChats(baseUrl: string, token: string): Promise<ChatSummary[]> {
  const [listRes, pinnedRes] = await Promise.all([
    apiFetch<RawChatSummary[]>(baseUrl, '/api/v1/chats/list?page=1&limit=100', {
      method: 'GET',
      token,
    }),
    apiFetch<RawChatSummary[]>(baseUrl, '/api/v1/chats/pinned', {
      method: 'GET',
      token,
    }).catch(() => [] as RawChatSummary[]),
  ]);

  const pinnedIds = new Set((pinnedRes || []).map((c) => c.id));
  const map = new Map<string, ChatSummary>();

  for (const item of pinnedRes || []) {
    map.set(item.id, toChatSummary({ ...item, pinned: true }, pinnedIds));
  }
  for (const item of listRes || []) {
    if (!item.archived) {
      map.set(item.id, toChatSummary(item, pinnedIds));
    }
  }

  return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function searchChats(
  baseUrl: string,
  token: string,
  query: string,
): Promise<ChatSummary[]> {
  const res = await apiFetch<RawChatSummary[]>(
    baseUrl,
    `/api/v1/chats/search?text=${encodeURIComponent(query)}`,
    {
      method: 'GET',
      token,
    },
  );
  return (res || []).map((item) => toChatSummary(item));
}

export async function getChat(
  baseUrl: string,
  token: string,
  chatId: string,
): Promise<ChatDetail> {
  const raw = await apiFetch<RawChatResponse>(baseUrl, `/api/v1/chats/${encodeURIComponent(chatId)}`, {
    method: 'GET',
    token,
  });

  return {
    id: raw.id,
    title: raw.title?.trim() || raw.chat?.title?.trim() || '新对话',
    model: raw.chat?.models?.[0],
    pinned: Boolean(raw.pinned),
    folderId: raw.folder_id ?? null,
    createdAt: normalizeTimestamp(raw.created_at),
    updatedAt: normalizeTimestamp(raw.updated_at),
    messages: extractMessagesFromChat(raw.chat),
  };
}

export async function createChat(
  baseUrl: string,
  token: string,
  params: { title: string; model?: string; messages: ChatMessage[]; folderId?: string | null },
): Promise<ChatDetail> {
  const payload = serializeChatPayload(params.title, params.model, params.messages);
  const raw = await apiFetch<RawChatResponse>(baseUrl, '/api/v1/chats/new', {
    method: 'POST',
    token,
    body: JSON.stringify({
      chat: payload,
      ...(params.folderId ? { folder_id: params.folderId } : {}),
    }),
  });

  return {
    id: raw.id,
    title: raw.title?.trim() || params.title,
    model: params.model,
    pinned: Boolean(raw.pinned),
    folderId: raw.folder_id ?? params.folderId ?? null,
    createdAt: normalizeTimestamp(raw.created_at),
    updatedAt: normalizeTimestamp(raw.updated_at),
    messages: params.messages,
  };
}

export async function updateChat(
  baseUrl: string,
  token: string,
  chatId: string,
  params: { title: string; model?: string; messages: ChatMessage[] },
): Promise<ChatDetail> {
  const payload = serializeChatPayload(params.title, params.model, params.messages);
  const raw = await apiFetch<RawChatResponse>(baseUrl, `/api/v1/chats/${encodeURIComponent(chatId)}`, {
    method: 'POST',
    token,
    body: JSON.stringify({ chat: payload }),
  });

  return {
    id: raw.id,
    title: raw.title?.trim() || params.title,
    model: params.model,
    pinned: Boolean(raw.pinned),
    createdAt: normalizeTimestamp(raw.created_at),
    updatedAt: normalizeTimestamp(raw.updated_at),
    messages: params.messages,
  };
}

export async function renameChat(
  baseUrl: string,
  token: string,
  chatId: string,
  newTitle: string,
): Promise<void> {
  const current = await getChat(baseUrl, token, chatId);
  await updateChat(baseUrl, token, chatId, {
    title: newTitle.trim() || '新对话',
    model: current.model,
    messages: current.messages,
  });
}

export async function togglePinChat(
  baseUrl: string,
  token: string,
  chatId: string,
): Promise<boolean> {
  const raw = await apiFetch<RawChatResponse>(
    baseUrl,
    `/api/v1/chats/${encodeURIComponent(chatId)}/pin`,
    {
      method: 'POST',
      token,
    },
  );
  return Boolean(raw?.pinned);
}

export async function deleteChat(
  baseUrl: string,
  token: string,
  chatId: string,
): Promise<void> {
  await apiFetch<boolean>(baseUrl, `/api/v1/chats/${encodeURIComponent(chatId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function listProjectChats(
  baseUrl: string,
  token: string,
  folderId: string,
): Promise<ChatSummary[]> {
  try {
    const res = await apiFetch<RawChatSummary[]>(
      baseUrl,
      `/api/v1/chats/folder/${encodeURIComponent(folderId)}/list`,
      {
        method: 'GET',
        token,
      },
    );
    return (Array.isArray(res) ? res : [])
      .filter((c) => !c.archived)
      .map((c) => ({ ...toChatSummary(c), folderId }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    const fallback = await apiFetch<RawChatSummary[]>(
      baseUrl,
      `/api/v1/chats/folder/${encodeURIComponent(folderId)}`,
      {
        method: 'GET',
        token,
      },
    );
    return (Array.isArray(fallback) ? fallback : [])
      .filter((c) => !c.archived)
      .map((c) => ({ ...toChatSummary(c), folderId }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

export async function moveChatToProject(
  baseUrl: string,
  token: string,
  chatId: string,
  folderId: string | null,
): Promise<void> {
  await apiFetch<unknown>(
    baseUrl,
    `/api/v1/chats/${encodeURIComponent(chatId)}/folder`,
    {
      method: 'POST',
      token,
      body: JSON.stringify({ folder_id: folderId }),
    },
  );
}
