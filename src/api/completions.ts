import { ApiError, apiRawFetch, parseErrorMessage } from './client';
import type { ChatMessage, CitationItem, StreamCompletionParams } from './types';

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function collectCitationsFromPayload(
  raw: Record<string, unknown> | undefined,
  outMap: Map<string, CitationItem>,
): boolean {
  if (!raw || typeof raw !== 'object') return false;
  let changed = false;

  const pushCitation = (title: string, url: string, snippet?: string) => {
    const cleanUrl = (url || '').trim();
    const cleanTitle = (title || '').trim() || extractDomain(cleanUrl) || cleanUrl || '参考来源';
    const key = cleanUrl || cleanTitle;
    if (!key) return;
    if (!outMap.has(key)) {
      outMap.set(key, {
        id: `cit-${outMap.size + 1}`,
        title: cleanTitle,
        url: cleanUrl,
        snippet: snippet?.trim() || undefined,
        domain: cleanUrl ? extractDomain(cleanUrl) : undefined,
      });
      changed = true;
    } else if (snippet && !outMap.get(key)?.snippet) {
      outMap.get(key)!.snippet = snippet.trim();
      changed = true;
    }
  };

  const inspectSourceArray = (arr: unknown) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (typeof item === 'string' && /^https?:\/\//i.test(item)) {
        pushCitation(extractDomain(item) || item, item);
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;

      // OpenAI / Perplexity annotation style: { type: 'url_citation', url_citation: { url, title, content } }
      if (obj.url_citation && typeof obj.url_citation === 'object') {
        const uc = obj.url_citation as Record<string, unknown>;
        pushCitation(String(uc.title || ''), String(uc.url || ''), String(uc.content || uc.snippet || ''));
        continue;
      }

      // Open WebUI citations/sources style: { source: { name, url, title }, document: [...], metadata: [{ source, title, url }] }
      const src = obj.source && typeof obj.source === 'object' ? (obj.source as Record<string, unknown>) : null;
      const docs = Array.isArray(obj.document) ? obj.document.map(String) : [];
      const metas = Array.isArray(obj.metadata) ? (obj.metadata as Array<Record<string, unknown>>) : [];

      if (metas.length > 0) {
        metas.forEach((m, i) => {
          const url = String(m?.source || m?.url || src?.url || '');
          const title = String(m?.title || m?.name || src?.name || src?.title || '');
          const snippet = docs[i] || (typeof m?.description === 'string' ? m.description : '');
          if (url || title) pushCitation(title, url, snippet);
        });
        continue;
      }

      if (src) {
        const url = String(src.url || (typeof src.id === 'string' && /^https?:\/\//.test(src.id) ? src.id : ''));
        const title = String(src.title || src.name || '');
        if (url || title) pushCitation(title, url, docs[0] || '');
        continue;
      }

      // Flat citation object: { title, url, snippet }
      if (typeof obj.url === 'string' || typeof obj.title === 'string') {
        pushCitation(
          String(obj.title || obj.name || ''),
          String(obj.url || ''),
          typeof obj.snippet === 'string' ? obj.snippet : typeof obj.content === 'string' ? obj.content : undefined,
        );
      }
    }
  };

  inspectSourceArray(raw.citations);
  inspectSourceArray(raw.sources);
  inspectSourceArray(raw.annotations);
  if (raw.data && typeof raw.data === 'object') {
    const dataObj = raw.data as Record<string, unknown>;
    inspectSourceArray(dataObj.citations);
    inspectSourceArray(dataObj.sources);
  }
  const choices = Array.isArray(raw.choices) ? (raw.choices as Array<Record<string, unknown>>) : [];
  if (choices[0]) {
    const delta = choices[0].delta as Record<string, unknown> | undefined;
    const message = choices[0].message as Record<string, unknown> | undefined;
    if (delta) {
      inspectSourceArray(delta.citations);
      inspectSourceArray(delta.sources);
      inspectSourceArray(delta.annotations);
    }
    if (message) {
      inspectSourceArray(message.citations);
      inspectSourceArray(message.sources);
      inspectSourceArray(message.annotations);
    }
  }

  return changed;
}

type OpenAIMessageContent =
  | string
  | Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    >;

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant';
  content: OpenAIMessageContent;
}

const OPEN_TAGS = ['<think>', '<thought>'] as const;
const CLOSE_TAG_MAP: Record<(typeof OPEN_TAGS)[number], string> = {
  '<think>': '</think>',
  '<thought>': '</thought>',
};

/**
 * Incremental parser that extracts <think>...</think> and <thought>...</thought>
 * from streamed content chunks without ever leaking partial or raw tags into main content.
 */
export class InlineThinkingStreamParser {
  private inThinking = false;
  private activeCloseTag = '</think>';
  private pending = '';
  private trimLeadingNewlinesAfterClose = false;
  private onToken: (delta: string) => void;
  private onReasoningToken?: (delta: string) => void;

  constructor(onToken: (delta: string) => void, onReasoningToken?: (delta: string) => void) {
    this.onToken = onToken;
    this.onReasoningToken = onReasoningToken;
  }

  private emitContent(text: string): void {
    if (!text) return;
    let out = text;
    if (this.trimLeadingNewlinesAfterClose) {
      out = out.replace(/^\s*\n+/, '');
      if (!out) return;
      this.trimLeadingNewlinesAfterClose = false;
    }
    this.onToken(out);
  }

  private emitReasoning(text: string): void {
    if (!text) return;
    this.onReasoningToken?.(text);
  }

  private findPartialTagSuffixLength(buffer: string, targets: readonly string[]): number {
    const lower = buffer.toLowerCase();
    let maxKeep = 0;
    for (const tag of targets) {
      const limit = Math.min(lower.length, tag.length - 1);
      for (let len = limit; len >= 1; len -= 1) {
        if (lower.endsWith(tag.slice(0, len))) {
          if (len > maxKeep) maxKeep = len;
          break;
        }
      }
    }
    return maxKeep;
  }

  push(chunk: string): void {
    if (!chunk) return;
    this.pending += chunk;

    while (this.pending.length > 0) {
      const lower = this.pending.toLowerCase();

      if (!this.inThinking) {
        let earliestIdx = -1;
        let matchedTag: (typeof OPEN_TAGS)[number] | null = null;
        for (const tag of OPEN_TAGS) {
          const idx = lower.indexOf(tag);
          if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
            earliestIdx = idx;
            matchedTag = tag;
          }
        }

        if (earliestIdx !== -1 && matchedTag) {
          const before = this.pending.slice(0, earliestIdx);
          if (before) this.emitContent(before);
          this.pending = this.pending.slice(earliestIdx + matchedTag.length);
          this.inThinking = true;
          this.activeCloseTag = CLOSE_TAG_MAP[matchedTag];
          continue;
        }

        const keepLen = this.findPartialTagSuffixLength(this.pending, OPEN_TAGS);
        const safeOut = this.pending.slice(0, this.pending.length - keepLen);
        if (safeOut) this.emitContent(safeOut);
        this.pending = this.pending.slice(this.pending.length - keepLen);
        break;
      } else {
        const closeIdx = lower.indexOf(this.activeCloseTag);
        if (closeIdx !== -1) {
          const thoughtSegment = this.pending.slice(0, closeIdx);
          if (thoughtSegment) this.emitReasoning(thoughtSegment);
          this.pending = this.pending.slice(closeIdx + this.activeCloseTag.length);
          this.inThinking = false;
          this.trimLeadingNewlinesAfterClose = true;
          continue;
        }

        const keepLen = this.findPartialTagSuffixLength(this.pending, [this.activeCloseTag]);
        const safeThought = this.pending.slice(0, this.pending.length - keepLen);
        if (safeThought) this.emitReasoning(safeThought);
        this.pending = this.pending.slice(this.pending.length - keepLen);
        break;
      }
    }
  }

  flush(): void {
    if (!this.pending) return;
    const rem = this.pending;
    this.pending = '';
    if (this.inThinking) {
      this.emitReasoning(rem);
    } else {
      this.emitContent(rem);
    }
  }
}

/**
 * Static helper to separate <think>...</think> or <thought>...</thought> blocks
 * from non-streaming responses or historical messages loaded from backend.
 */
export function splitInlineThinking(rawText: string): { content: string; reasoning: string } {
  if (!rawText || !/<(?:think|thought)>/i.test(rawText)) {
    return { content: rawText, reasoning: '' };
  }
  let content = '';
  let reasoning = '';
  const parser = new InlineThinkingStreamParser(
    (c) => {
      content += c;
    },
    (r) => {
      reasoning += r;
    },
  );
  parser.push(rawText);
  parser.flush();
  return { content: content.trimStart(), reasoning: reasoning.trim() };
}

export function isReasoningEffortUnsupportedError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  const statusMatches = err.status === 400 || err.status === 422;
  if (!statusMatches) return false;
  const text = `${err.message || ''} ${err.detail || ''}`.toLowerCase();
  return (
    text.includes('reasoning_effort') ||
    text.includes('unsupported parameter') ||
    text.includes('invalid enum') ||
    text.includes('invalid_value') ||
    text.includes('extra_forbidden') ||
    (text.includes('reasoning') && (text.includes('unsupported') || text.includes('invalid')))
  );
}

function formatUserTextWithQuote(msg: ChatMessage): string {
  if (msg.role === 'user' && msg.quote && msg.quote.trim()) {
    const quotedLines = msg.quote
      .trim()
      .split('\n')
      .map((l) => `> ${l}`)
      .join('\n');
    return `> 【引用自上文】\n${quotedLines}\n\n${msg.content}`;
  }
  return msg.content;
}

function formatMessageForCompletion(msg: ChatMessage): OpenAIMessage {
  const effectiveText = formatUserTextWithQuote(msg);
  if (msg.role === 'user' && msg.images && msg.images.length > 0) {
    const parts: Array<
      { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
    > = [];
    if (effectiveText.trim()) {
      parts.push({ type: 'text', text: effectiveText });
    }
    for (const img of msg.images) {
      parts.push({
        type: 'image_url',
        image_url: { url: img.dataUrl },
      });
    }
    return { role: 'user', content: parts };
  }

  return {
    role: msg.role,
    content: effectiveText,
  };
}

export async function streamChatCompletion(params: StreamCompletionParams): Promise<void> {
  const {
    baseUrl,
    token,
    model,
    messages,
    customInstructions,
    reasoningEffort,
    files,
    extraResources,
    webSearch,
    signal,
    onToken,
    onReasoningToken,
    onCitations,
  } = params;

  const formattedMessages: OpenAIMessage[] = [];
  if (customInstructions && customInstructions.trim()) {
    formattedMessages.push({
      role: 'system',
      content: customInstructions.trim(),
    });
  }

  for (const msg of messages) {
    if (msg.role === 'system' && !msg.content.trim()) continue;
    formattedMessages.push(formatMessageForCompletion(msg));
  }

  const resourceMap = new Map<
    string,
    { type: 'file' | 'collection'; id: string; context?: 'full' }
  >();
  for (const r of extraResources || []) {
    if (r?.id) {
      resourceMap.set(`${r.type}:${r.id}`, {
        type: r.type,
        id: r.id,
        ...(r.readMode === 'full' ? { context: 'full' } : {}),
      });
    }
  }
  for (const f of files || []) {
    if (f.status === 'ready' && f.fileId) {
      resourceMap.set(`file:${f.fileId}`, {
        type: 'file',
        id: f.fileId,
        ...(f.readMode === 'full' ? { context: 'full' } : {}),
      });
    }
  }
  const readyFiles = Array.from(resourceMap.values());

  // CRITICAL: Deliberately omit chat_id, id, parent_id, session_id so Open WebUI
  // streams standard SSE chunks directly without server-side WebSocket hijacking.
  const body: Record<string, unknown> = {
    model,
    messages: formattedMessages,
    stream: true,
  };

  // Strictly omit reasoning_effort when set to 'default' (or unset);
  // pass exact string value for 'none' | 'low' | 'medium' | 'high' | 'xhigh'.
  if (reasoningEffort && reasoningEffort !== 'default') {
    body.reasoning_effort = reasoningEffort;
  }

  if (readyFiles.length > 0) {
    body.files = readyFiles;
  }

  if (webSearch) {
    body.features = { web_search: true };
  }

  let response: Response;
  try {
    response = await apiRawFetch(baseUrl, '/api/chat/completions', {
      method: 'POST',
      token,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return;
    }
    if (err instanceof ApiError) throw err;
    const msg = err instanceof Error ? err.message : '网络异常';
    throw new ApiError(`发送失败：${msg}`, 0);
  }

  if (!response.ok) {
    const detail = await parseErrorMessage(response);
    if (response.status === 401) {
      throw new ApiError('登录状态已过期，请刷新页面或重新登录后重试', 401, detail);
    }
    throw new ApiError(detail, response.status, detail);
  }

  const inlineParser = new InlineThinkingStreamParser(onToken, onReasoningToken);
  const citationsMap = new Map<string, CitationItem>();

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
    const data = (await response.json()) as Record<string, unknown> & {
      choices?: Array<{
        message?: {
          content?: string;
          reasoning_content?: string;
          reasoning?: string;
          thinking?: string;
        };
      }>;
    };
    if (collectCitationsFromPayload(data, citationsMap) && onCitations) {
      onCitations(Array.from(citationsMap.values()));
    }
    const choice = data.choices?.[0]?.message;
    const directReasoning = choice?.reasoning_content || choice?.reasoning || choice?.thinking;
    if (directReasoning && onReasoningToken) {
      onReasoningToken(directReasoning);
    }
    if (choice?.content) {
      inlineParser.push(choice.content);
      inlineParser.flush();
    }
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new ApiError('后端未返回可读的流式响应体。', 500);
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  const IDLE_TIMEOUT_MS = 60_000;

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) return;
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;

    try {
      const parsed = JSON.parse(payload) as Record<string, unknown> & {
        error?: { message?: string; code?: number | string } | string;
        choices?: Array<{
          delta?: {
            content?: string | null;
            reasoning_content?: string | null;
            reasoning?: string | null;
            thinking?: string | null;
          };
          message?: {
            content?: string | null;
            reasoning_content?: string | null;
            reasoning?: string | null;
            thinking?: string | null;
          };
        }>;
      };

      if (parsed.error) {
        const errMsg =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error.message || '模型返回错误';
        const statusNum =
          typeof parsed.error === 'object' && typeof parsed.error.code === 'number'
            ? parsed.error.code
            : 500;
        throw new ApiError(errMsg, statusNum, errMsg);
      }

      if (collectCitationsFromPayload(parsed, citationsMap) && onCitations) {
        onCitations(Array.from(citationsMap.values()));
      }

      const delta = parsed.choices?.[0]?.delta;
      if (delta) {
        const reasoningDelta = delta.reasoning_content || delta.reasoning || delta.thinking;
        if (reasoningDelta && onReasoningToken) {
          onReasoningToken(reasoningDelta);
        }
        if (typeof delta.content === 'string' && delta.content.length > 0) {
          inlineParser.push(delta.content);
        }
      } else {
        const msg = parsed.choices?.[0]?.message;
        const reasoningFull = msg?.reasoning_content || msg?.reasoning || msg?.thinking;
        if (reasoningFull && onReasoningToken) {
          onReasoningToken(reasoningFull);
        }
        if (typeof msg?.content === 'string' && msg.content.length > 0) {
          inlineParser.push(msg.content);
        }
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      // Ignore partial/non-JSON SSE keep-alive lines
    }
  };

  try {
    while (true) {
      let timeoutId: number | undefined;
      const readPromise = reader.read();
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timeoutId = window.setTimeout(() => {
          reject(new ApiError('响应超时，流式连接长时间未收到新数据。', 408));
        }, IDLE_TIMEOUT_MS);
      });
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await Promise.race([readPromise, timeoutPromise]);
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      }
      const { value, done } = result;
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = buffer.slice(0, newlineIndex);
        buffer = buffer.slice(newlineIndex + 1);
        processLine(line);
        newlineIndex = buffer.indexOf('\n');
      }
    }

    if (buffer.trim()) {
      processLine(buffer);
    }
    inlineParser.flush();
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      inlineParser.flush();
      return;
    }
    throw err;
  } finally {
    reader.releaseLock();
  }
}
