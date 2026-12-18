import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Folder, Loader2, MessageSquare, Pin, Search, X } from 'lucide-react';
import { searchChats, type ChatSummary, type ProjectSummary } from '../api';

interface SearchModalProps {
  open: boolean;
  chats: ChatSummary[];
  projects?: ProjectSummary[];
  projectChatsMap?: Record<string, ChatSummary[]>;
  chatContentCache?: Record<string, string>;
  baseUrl: string;
  token: string;
  onSelectChat: (chatId: string) => void;
  onClose: () => void;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlighted(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  try {
    const re = new RegExp(`(${escapeRegExp(q)})`, 'ig');
    const parts = text.split(re);
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark key={idx} className="bg-[#E8B84B]/45 text-[#24221F] rounded-[2px] px-0.5">
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      ),
    );
  } catch {
    return text;
  }
}

function extractSnippet(content: string, query: string, radius = 42): string | null {
  const lower = content.toLowerCase();
  const q = query.trim().toLowerCase();
  const idx = lower.indexOf(q);
  if (idx === -1) return null;
  const start = Math.max(0, idx - radius);
  const end = Math.min(content.length, idx + q.length + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < content.length ? '…' : '';
  return `${prefix}${content.slice(start, end).replace(/\s+/g, ' ')}${suffix}`;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  open,
  chats,
  projects = [],
  projectChatsMap = {},
  chatContentCache = {},
  baseUrl,
  token,
  onSelectChat,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [remoteResults, setRemoteResults] = useState<ChatSummary[] | null>(null);
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setProjectFilter('all');
      setRemoteResults(null);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setRemoteResults(null);
      setSearching(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await searchChats(baseUrl, token, trimmed);
        if (!cancelled) {
          setRemoteResults(res);
        }
      } catch {
        if (!cancelled) {
          setRemoteResults(null);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open, baseUrl, token]);

  const projectNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.name);
    return map;
  }, [projects]);

  // Combine standalone + loaded project chats
  const allLocalChats = useMemo(() => {
    const seen = new Set<string>();
    const out: ChatSummary[] = [];
    for (const c of chats) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        out.push(c);
      }
    }
    for (const [folderId, list] of Object.entries(projectChatsMap)) {
      for (const c of list) {
        if (!seen.has(c.id)) {
          seen.add(c.id);
          out.push(c.folderId ? c : { ...c, folderId });
        }
      }
    }
    return out;
  }, [chats, projectChatsMap]);

  if (!open) return null;

  const trimmed = query.trim().toLowerCase();

  const matchesProject = (chat: ChatSummary) => {
    if (projectFilter === 'all') return true;
    if (projectFilter === 'none') return !chat.folderId;
    return chat.folderId === projectFilter;
  };

  const localHits = trimmed
    ? allLocalChats.filter((c) => {
        if (!matchesProject(c)) return false;
        if (c.title.toLowerCase().includes(trimmed)) return true;
        const cached = chatContentCache[c.id];
        return Boolean(cached && cached.toLowerCase().includes(trimmed));
      })
    : allLocalChats.filter(matchesProject).slice(0, 15);

  const merged: Array<{ chat: ChatSummary; snippet: string | null }> = [];
  const seen = new Set<string>();
  for (const item of [...(remoteResults || []).filter(matchesProject), ...localHits]) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      const cached = chatContentCache[item.id];
      const snippet = trimmed && cached ? extractSnippet(cached, query) : null;
      merged.push({ chat: item, snippet });
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] bg-[#24221F]/30 backdrop-blur-[2px] px-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="全局搜索"
        className="w-full max-w-xl bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_14px_44px_rgba(36,34,31,0.14)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-[#E6E1D8]">
          <Search className="w-4 h-4 text-[#6E6961] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && merged.length > 0) {
                onSelectChat(merged[0].chat.id);
                onClose();
              }
            }}
            placeholder="搜索对话标题或已加载聊天正文…"
            className="flex-1 bg-transparent text-sm text-[#24221F] placeholder:text-[#9D968C] focus:outline-none"
          />
          {searching && <Loader2 className="w-4 h-4 text-[#6E6961] animate-spin shrink-0" />}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭搜索"
            className="p-1 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Project filter chips */}
        {projects.length > 0 && (
          <div className="flex items-center gap-1.5 px-4 py-2 bg-[#FAF8F5] border-b border-[#EFECE6] overflow-x-auto no-scrollbar text-[11px]">
            <button
              type="button"
              onClick={() => setProjectFilter('all')}
              className={`px-2.5 py-1 rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                projectFilter === 'all'
                  ? 'bg-[#2D2A26] text-[#FAF8F5] font-medium'
                  : 'bg-[#FFFFFF] border border-[#E6E0D6] text-[#6E6961] hover:text-[#24221F]'
              }`}
            >
              全部
            </button>
            <button
              type="button"
              onClick={() => setProjectFilter('none')}
              className={`px-2.5 py-1 rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                projectFilter === 'none'
                  ? 'bg-[#2D2A26] text-[#FAF8F5] font-medium'
                  : 'bg-[#FFFFFF] border border-[#E6E0D6] text-[#6E6961] hover:text-[#24221F]'
              }`}
            >
              未归类
            </button>
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setProjectFilter(p.id)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full whitespace-nowrap shrink-0 cursor-pointer ${
                  projectFilter === p.id
                    ? 'bg-[#2D2A26] text-[#FAF8F5] font-medium'
                    : 'bg-[#FFFFFF] border border-[#E6E0D6] text-[#6E6961] hover:text-[#24221F]'
                }`}
              >
                <Folder className="w-3 h-3" />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        )}

        <div className="max-h-[54vh] overflow-y-auto py-2">
          {merged.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#6E6961]">
              {trimmed ? '没有找到匹配的对话或正文片段' : '暂无历史对话'}
            </div>
          ) : (
            merged.map(({ chat, snippet }) => {
              const projName = chat.folderId ? projectNameMap.get(chat.folderId) : undefined;
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => {
                    onSelectChat(chat.id);
                    onClose();
                  }}
                  className="w-full flex items-start gap-3 px-4 py-2.5 text-left hover:bg-[#F2EFE9] transition-colors cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 text-[#6E6961] shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm text-[#24221F] truncate">
                        {renderHighlighted(chat.title, query)}
                      </span>
                      {projName && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#EFECE6] text-[#6E6961] shrink-0 truncate max-w-[100px]">
                          {projName}
                        </span>
                      )}
                    </div>
                    {snippet && (
                      <p className="text-[11px] text-[#6E6961] mt-0.5 leading-snug line-clamp-2 break-words">
                        {renderHighlighted(snippet, query)}
                      </p>
                    )}
                  </div>
                  {chat.pinned && <Pin className="w-3.5 h-3.5 text-[#6E6961] shrink-0 mt-0.5" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
