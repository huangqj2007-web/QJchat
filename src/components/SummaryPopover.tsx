import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, FileText, Loader2, RefreshCw, X } from 'lucide-react';
import { streamChatCompletion, type ChatMessage } from '../api';
import { stripMarkdownToPlainText } from '../utils/clipboard';
import { MarkdownRenderer } from './MarkdownRenderer';

interface SummaryPopoverProps {
  open: boolean;
  chatKey: string;
  messages: ChatMessage[];
  baseUrl: string;
  token: string;
  model: string;
  cachedSummary?: string;
  onSaveSummary: (chatKey: string, summary: string) => void;
  onClose: () => void;
}

export const SummaryPopover: React.FC<SummaryPopoverProps> = ({
  open,
  chatKey,
  messages,
  baseUrl,
  token,
  model,
  cachedSummary,
  onSaveSummary,
  onClose,
}) => {
  const [content, setContent] = useState(cachedSummary || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const lastGeneratedKeyRef = useRef<string | null>(null);

  const generate = useCallback(async () => {
    if (!model || messages.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    setContent('');

    const transcript = messages
      .filter((m) => m.content.trim().length > 0)
      .slice(-40)
      .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content.slice(0, 1500)}`)
      .join('\n\n');

    let acc = '';
    try {
      await streamChatCompletion({
        baseUrl,
        token,
        model,
        customInstructions: `你是一个精准的对话摘要助手。请基于以下对话记录，输出清晰克制的中文结构化摘要，严格包含以下三个二级标题：
### 核心结论
（1~3 条最关键的结论或共识）
### 关键脉络
（按讨论推进顺序概括主要议题与转折，每条不超过 1 句话）
### 待跟进要点
（尚未解决的问题、后续行动或可继续深挖的方向；若无则写“暂无明确待办”）
不要添加多余寒暄。`,
        messages: [
          {
            id: 'summary-req',
            role: 'user',
            content: `请总结以下对话：\n\n${transcript}`,
            createdAt: Date.now(),
          },
        ],
        signal: controller.signal,
        onToken: (delta) => {
          acc += delta;
          setContent(acc);
        },
      });
      if (!controller.signal.aborted && acc.trim()) {
        onSaveSummary(chatKey, acc);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : '生成摘要失败');
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
    }
  }, [baseUrl, chatKey, messages, model, onSaveSummary, token]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      lastGeneratedKeyRef.current = null;
      return;
    }
    if (cachedSummary) {
      setContent(cachedSummary);
      setError(null);
    } else if (messages.length > 0 && lastGeneratedKeyRef.current !== chatKey) {
      lastGeneratedKeyRef.current = chatKey;
      void generate();
    }
  }, [open, chatKey, cachedSummary, generate, messages.length]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!content.trim()) return;
    try {
      await navigator.clipboard.writeText(stripMarkdownToPlainText(content));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end pt-16 px-3 sm:px-5 bg-[#24221F]/20 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="对话摘要"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[75vh] flex flex-col bg-[#FFFFFF] border border-[#E6E0D6] rounded-2xl shadow-[0_14px_40px_rgba(36,34,31,0.14)] overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 bg-[#F4F1EB] border-b border-[#E6E0D6] shrink-0">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#2D2A26]" />
            <h3 className="text-xs sm:text-sm font-semibold text-[#24221F]">对话摘要</h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={loading}
              onClick={() => void generate()}
              title="重新生成摘要"
              aria-label="重新生成摘要"
              className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              disabled={!content.trim() || loading}
              onClick={() => void handleCopy()}
              title="复制摘要"
              aria-label="复制摘要"
              className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 disabled:opacity-40 cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#2E7D5B]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="关闭"
              aria-label="关闭"
              className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 text-xs sm:text-[13px]">
          {error ? (
            <div className="p-3 rounded-xl bg-[#C44536]/8 border border-[#C44536]/20 text-[#C44536]">
              {error}
            </div>
          ) : content ? (
            <MarkdownRenderer content={content} isStreaming={loading} />
          ) : loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#6E6961]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在提炼核心结论与脉络…</span>
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-[#6E6961]">暂无可摘要的对话内容</p>
          )}
        </div>
      </div>
    </div>
  );
};
