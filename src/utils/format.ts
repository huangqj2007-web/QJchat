import type { ChatSummary } from '../api';

export function uid(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let size = bytes;
  while (size >= 1024 && idx < units.length - 1) {
    size /= 1024;
    idx += 1;
  }
  return `${size >= 10 || idx === 0 ? Math.round(size) : size.toFixed(1)} ${units[idx]}`;
}

export function deriveChatTitle(firstPrompt: string): string {
  const cleaned = firstPrompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '新对话';
  return cleaned.length > 28 ? `${cleaned.slice(0, 28)}…` : cleaned;
}

export interface ChatGroup {
  label: string;
  items: ChatSummary[];
}

export function groupChatsByDate(chats: ChatSummary[]): ChatGroup[] {
  const pinned: ChatSummary[] = [];
  const today: ChatSummary[] = [];
  const yesterday: ChatSummary[] = [];
  const last7Days: ChatSummary[] = [];
  const last30Days: ChatSummary[] = [];
  const older: ChatSummary[] = [];

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 86_400_000;
  const startOfYesterday = startOfToday - dayMs;
  const startOf7Days = startOfToday - 7 * dayMs;
  const startOf30Days = startOfToday - 30 * dayMs;

  const sorted = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);

  for (const chat of sorted) {
    if (chat.pinned) {
      pinned.push(chat);
      continue;
    }
    const ts = chat.updatedAt;
    if (ts >= startOfToday) {
      today.push(chat);
    } else if (ts >= startOfYesterday) {
      yesterday.push(chat);
    } else if (ts >= startOf7Days) {
      last7Days.push(chat);
    } else if (ts >= startOf30Days) {
      last30Days.push(chat);
    } else {
      older.push(chat);
    }
  }

  const groups: ChatGroup[] = [];
  if (pinned.length) groups.push({ label: '置顶', items: pinned });
  if (today.length) groups.push({ label: '今天', items: today });
  if (yesterday.length) groups.push({ label: '昨天', items: yesterday });
  if (last7Days.length) groups.push({ label: '过去 7 天', items: last7Days });
  if (last30Days.length) groups.push({ label: '过去 30 天', items: last30Days });
  if (older.length) groups.push({ label: '更早', items: older });

  return groups;
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

/**
 * Rough token estimation: CJK characters average ~0.65 tokens (or ~1 token for safety),
 * Latin/other characters average ~0.25 tokens.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const cjkMatches = text.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const otherCount = Math.max(0, text.length - cjkCount);
  return Math.ceil(cjkCount * 0.75 + otherCount * 0.28);
}

export function formatTokenCount(tokens: number): string {
  if (tokens < 1000) return `${tokens}`;
  return `${(tokens / 1000).toFixed(tokens >= 10000 ? 0 : 1)}k`;
}
