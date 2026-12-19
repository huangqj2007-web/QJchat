import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Briefcase,
  GitBranch,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  Square,
  X,
} from 'lucide-react';
import { streamChatCompletion, type ChatMessage } from '../api';
import { uid } from '../utils/format';
import { MarkdownRenderer } from './MarkdownRenderer';

export type SideChatMode = 'branch' | 'fresh';

export interface SideChatSession {
  id: string;
  mode: SideChatMode;
  baseMessages: ChatMessage[];
  messages: ChatMessage[];
}

interface SideChatPanelProps {
  session: SideChatSession;
  baseUrl: string;
  token: string;
  model: string;
  customInstructions?: string;
  onChangeSession: (updater: (prev: SideChatSession) => SideChatSession) => void;
  onPromoteToMainChat: (messages: ChatMessage[], asWorkMode: boolean) => Promise<void>;
  onClose: () => void;
}

export const SideChatPanel: React.FC<SideChatPanelProps> = ({
  session,
  baseUrl,
  token,
  model,
  customInstructions,
  onChangeSession,
  onPromoteToMainChat,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [promoting, setPromoting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || streaming) return;
    if (!model) {
      setError('请先在顶部选择一个可用模型');
      return;
    }

    const userMsg: ChatMessage = {
      id: uid('suser'),
      role: 'user',
      content: trimmed,
      createdAt: Date.now(),
    };
    const asstId = uid('sasst');
    const asstPlaceholder: ChatMessage = {
      id: asstId,
      role: 'assistant',
      content: '',
      model,
      createdAt: Date.now(),
    };

    const nextSideMessages = [...session.messages, userMsg];
    onChangeSession((prev) => ({
      ...prev,
      messages: [...prev.messages, userMsg, asstPlaceholder],
    }));
    setInput('');
    setError(null);
    setStreaming(true);
    window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);

    const requestMessages: ChatMessage[] =
      session.mode === 'branch'
        ? [...session.baseMessages, ...nextSideMessages]
        : nextSideMessages;

    const controller = new AbortController();
    abortRef.current = controller;
    let acc = '';

    try {
      await streamChatCompletion({
        baseUrl,
        token,
        model,
        messages: requestMessages,
        customInstructions: customInstructions
          ? `${customInstructions}\n\n【侧边会话提示】这是用户在主线对话旁开启的轻量支线会话，请简洁、直接地回答发散性问题，无需重复主线已确认的结论。`
          : '【侧边会话提示】这是用户在主线对话旁开启的轻量支线会话，请简洁、直接地回答发散性问题。',
        signal: controller.signal,
        onToken: (delta) => {
          acc += delta;
          onChangeSession((prev) => ({
            ...prev,
            messages: prev.messages.map((m) => (m.id === asstId ? { ...m, content: acc } : m)),
          }));
          bottomRef.current?.scrollIntoView({ behavior: 'auto' });
        },
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : '侧边会话请求失败');
        if (!acc.trim()) {
          onChangeSession((prev) => ({
            ...prev,
            messages: prev.messages.filter((m) => m.id !== asstId),
          }));
        }
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const handleSwitchMode = (nextMode: SideChatMode) => {
    if (streaming || nextMode === session.mode) return;
    onChangeSession((prev) => ({ ...prev, mode: nextMode }));
  };

  const handleReset = () => {
    if (streaming) handleStop();
    onChangeSession((prev) => ({ ...prev, messages: [] }));
    setError(null);
  };

  const handlePromote = async (asWorkMode: boolean) => {
    if (promoting || streaming) return;
    const combined =
      session.mode === 'branch'
        ? [...session.baseMessages, ...session.messages]
        : [...session.messages];
    if (combined.length === 0) return;
    setPromoting(true);
    try {
      await onPromoteToMainChat(combined, asWorkMode);
    } finally {
      setPromoting(false);
    }
  };

  const hasSideMessages = session.messages.length > 0;
  const canPromote =
    (session.mode === 'branch' ? session.baseMessages.length + session.messages.length : session.messages.length) > 0;

  return (
    <aside
      aria-label="侧边会话"
      className="fixed inset-0 z-50 md:static md:z-auto md:w-[44%] lg:w-[44%] md:min-w-[380px] md:max-w-[680px] h-full bg-[#FAF8F5] border-l border-[#E6E0D6] flex flex-col shrink-0"
    >
      {/* Header */}
      <div className="px-3 sm:px-4 pb-2.5 qj-mobile-safe-top-bar bg-[#F4F1EB] border-b border-[#E6E0D6] space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <GitBranch className="w-4 h-4 text-[#2D2A26] shrink-0" />
            <span className="text-sm font-semibold text-[#24221F] whitespace-nowrap">侧边会话</span>
            <div className="inline-flex items-center bg-[#E6E0D6] rounded-lg p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => handleSwitchMode('branch')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                  session.mode === 'branch' ? 'bg-[#FFFFFF] text-[#24221F]' : 'text-[#6E6961]'
                }`}
              >
                主线分支
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('fresh')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                  session.mode === 'fresh' ? 'bg-[#FFFFFF] text-[#24221F]' : 'text-[#6E6961]'
                }`}
              >
                全新独立
              </button>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {hasSideMessages && (
              <button
                type="button"
                onClick={handleReset}
                title="清空侧边消息"
                aria-label="清空侧边消息"
                className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title="关闭侧边会话 (Esc)"
              aria-label="关闭侧边会话"
              className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] flex-wrap">
          <span className="text-[#6E6961] truncate">
            {session.mode === 'branch'
              ? `已继承主线 ${session.baseMessages.length} 条上下文 · 不写入主线`
              : '全新独立上下文 · 不写入主线'}
          </span>
          {canPromote && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={promoting || streaming}
                onClick={() => void handlePromote(false)}
                title="将此侧边会话保存为左侧列表中的独立主对话"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] text-[#24221F] disabled:opacity-50 cursor-pointer"
              >
                <MessageSquarePlus className="w-3 h-3" />
                <span>转为主对话</span>
              </button>
              <button
                type="button"
                disabled={promoting || streaming}
                onClick={() => void handlePromote(true)}
                title="转为主窗口并切入工作模式"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] disabled:opacity-50 cursor-pointer"
              >
                <Briefcase className="w-3 h-3" />
                <span>切入工作模式</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4">
        {!hasSideMessages ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-medium text-[#24221F]">随时发散思路，不打断主线</p>
            <p className="text-xs text-[#6E6961] mt-1.5 leading-relaxed max-w-xs">
              {session.mode === 'branch'
                ? '这里已自动带上主线对话上下文。适合追问概念、验证假设或记下零星灵感，不会污染主线记录。'
                : '这里是一个完全独立的空白侧边栏，适合快速查偏门问题。'}
            </p>
          </div>
        ) : (
          session.messages.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[88%] rounded-2xl bg-[#EFECE6] px-3.5 py-2 text-xs sm:text-[13px] text-[#24221F] leading-relaxed whitespace-pre-wrap break-words">
                  {m.content}
                </div>
              </div>
            ) : (
              <div key={m.id} className="min-w-0 text-[13px]">
                {m.content ? (
                  <MarkdownRenderer content={m.content} isStreaming={streaming && m === session.messages[session.messages.length - 1]} />
                ) : streaming ? (
                  <div className="flex items-center gap-1.5 py-1 text-xs text-[#6E6961]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>正在思考…</span>
                  </div>
                ) : null}
              </div>
            ),
          )
        )}
        {error && (
          <div className="px-3 py-2 rounded-xl bg-[#C44536]/8 border border-[#C44536]/20 text-xs text-[#C44536]">
            {error}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Compact Composer */}
      <div className="px-3 pt-3 qj-mobile-safe-bottom-bar border-t border-[#E6E0D6] bg-[#FAF8F5] shrink-0">
        <div className="flex items-end gap-2 bg-[#FFFFFF] border border-[#E6E0D6] focus-within:border-[#2D2A26]/50 rounded-2xl px-3 py-2">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              session.mode === 'branch' ? '基于主线追问或发散…' : '在独立侧边会话中提问…'
            }
            className="flex-1 min-w-0 max-h-32 resize-none bg-transparent text-xs sm:text-[13px] text-[#24221F] placeholder:text-[#9D968C] focus:outline-none leading-relaxed"
          />
          {streaming ? (
            <button
              type="button"
              onClick={handleStop}
              aria-label="停止生成"
              className="p-1.5 rounded-full bg-[#2D2A26] text-[#FAF8F5] hover:bg-[#1E1C19] shrink-0 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              disabled={!input.trim()}
              onClick={() => void handleSend()}
              aria-label="发送"
              className="p-1.5 rounded-full bg-[#2D2A26] text-[#FAF8F5] hover:bg-[#1E1C19] disabled:opacity-35 shrink-0 cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
