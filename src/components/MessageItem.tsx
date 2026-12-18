import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Brain,
  Briefcase,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileCode2,
  FileText,
  GitBranch,
  Globe,
  Loader2,
  MessageSquare,
  MoreHorizontal,
  Palette,
  PanelRight,
  Pencil,
  Play,
  Quote,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { ChatMessage, FileAttachment, ModelItem } from '../api';
import type { BranchTarget } from '../utils/tools';
import { copyElementAsRichText, stripMarkdownToPlainText } from '../utils/clipboard';
import { speakText, stopAllSpeech } from '../utils/speech';
import { AuthImage } from './AuthImage';
import { MarkdownRenderer } from './MarkdownRenderer';
import { useMediaContext } from './MediaContext';

interface MessageItemProps {
  message: ChatMessage;
  isStreaming: boolean;
  isGeneratingImage?: boolean;
  isLastAssistant: boolean;
  disableActions: boolean;
  thinkingStartedAt?: number | null;
  models?: ModelItem[];
  hideCustomAssistants?: boolean;
  onCopy: (text: string) => void;
  onRegenerate: (messageId: string) => void;
  onRegenerateWithModel?: (messageId: string, modelId: string) => void;
  onSwitchVariant?: (messageId: string, index: number) => void;
  onQuoteReply?: (quote: string) => void;
  onContinueGeneration?: (messageId: string) => void;
  onRetryWithDefaultEffort: (messageId: string) => void;
  onClearMessageError?: (messageId: string) => void;
  onOpenConnectionSettings?: () => void;
  onEditResend: (messageId: string, newContent: string) => void;
  onBranch: (messageId: string, target?: BranchTarget) => void;
  isWorkMode?: boolean;
  isStudyMode?: boolean;
  onExcerptToNote?: (content: string) => void;
  forceEditMessageId?: string | null;
  onClearForceEdit?: () => void;
  onPreviewFile: (file: FileAttachment) => void;
  onSaveToMemory?: (content: string) => void;
}

function formatCompletedDuration(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
    return '已思考';
  }
  if (ms < 1000) {
    return '已思考 <1 秒';
  }
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `已思考 ${seconds} 秒`;
  }
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `已思考 ${mins} 分 ${rem} 秒` : `已思考 ${mins} 分钟`;
}

export const MessageItem: React.FC<MessageItemProps> = ({
  message,
  isStreaming,
  isGeneratingImage = false,
  isLastAssistant,
  disableActions,
  thinkingStartedAt,
  models = [],
  hideCustomAssistants = false,
  onCopy,
  onRegenerate,
  onRegenerateWithModel,
  onSwitchVariant,
  onQuoteReply,
  onContinueGeneration,
  onRetryWithDefaultEffort,
  onClearMessageError,
  onOpenConnectionSettings,
  onEditResend,
  onBranch,
  isWorkMode = false,
  isStudyMode = false,
  onExcerptToNote,
  forceEditMessageId,
  onClearForceEdit,
  onPreviewFile,
  onSaveToMemory,
}) => {
  const { baseUrl, token, ttsPrefs, onOpenCanvas } = useMediaContext();
  const [copied, setCopied] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(message.content);
  const [expandedCitationId, setExpandedCitationId] = useState<string | null>(null);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [branchSubmenuOpen, setBranchSubmenuOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [quotePopup, setQuotePopup] = useState<{ text: string; top: number; left: number } | null>(
    null,
  );
  const contentWrapperRef = useRef<HTMLDivElement>(null);
  const modelPickerRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const ttsStopRef = useRef<(() => void) | null>(null);

  const hasReasoning = Boolean(message.reasoning && message.reasoning.length > 0);
  const hasContent = Boolean(message.content && message.content.length > 0);
  const isThinkingActive = isStreaming && hasReasoning && !hasContent;

  // Default expanded while actively thinking; auto-collapse when answer content begins.
  const [reasoningOpen, setReasoningOpen] = useState<boolean>(isThinkingActive);
  const prevThinkingActiveRef = useRef<boolean>(isThinkingActive);
  const prevHasContentRef = useRef<boolean>(hasContent);
  const userToggledRef = useRef<boolean>(false);

  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(0);

  useEffect(() => {
    // Transition: thinking started
    if (isThinkingActive && !prevThinkingActiveRef.current) {
      userToggledRef.current = false;
      setReasoningOpen(true);
    }
    // Transition: answer content began after thinking -> auto-collapse smoothly
    if (hasContent && !prevHasContentRef.current && hasReasoning && !userToggledRef.current) {
      setReasoningOpen(false);
    }
    // Transition: stream ended without content (e.g., user stopped mid-thought)
    if (!isStreaming && prevThinkingActiveRef.current && !userToggledRef.current) {
      setReasoningOpen(false);
    }

    prevThinkingActiveRef.current = isThinkingActive;
    prevHasContentRef.current = hasContent;
  }, [isThinkingActive, hasContent, hasReasoning, isStreaming]);

  // Live stopwatch while thinking is active
  useEffect(() => {
    if (!isThinkingActive || !thinkingStartedAt) {
      return;
    }
    const update = () => {
      setLiveElapsedMs(Math.max(0, Date.now() - thinkingStartedAt));
    };
    update();
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [isThinkingActive, thinkingStartedAt]);

  // Trigger inline editing when user presses ArrowUp in an empty Composer
  useEffect(() => {
    if (forceEditMessageId && forceEditMessageId === message.id && message.role === 'user' && !disableActions) {
      setEditDraft(message.content);
      setEditing(true);
      onClearForceEdit?.();
    }
  }, [forceEditMessageId, message.id, message.role, message.content, disableActions, onClearForceEdit]);

  // Close switch-model picker, more menu & quote popup on outside click
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (modelPickerRef.current && !modelPickerRef.current.contains(e.target as Node)) {
        setModelPickerOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
        setBranchSubmenuOpen(false);
      }
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-qj-quote-btn="true"]')) {
        setQuotePopup(null);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  // Stop speech if unmounted while speaking
  useEffect(() => {
    return () => {
      if (ttsStopRef.current) {
        ttsStopRef.current();
        ttsStopRef.current = null;
      }
    };
  }, []);

  const handleAssistantMouseUp = () => {
    if (!onQuoteReply || isStreaming || !contentWrapperRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setQuotePopup(null);
      return;
    }
    const text = sel.toString().trim();
    if (text.length < 2) {
      setQuotePopup(null);
      return;
    }
    const anchorEl =
      sel.anchorNode?.nodeType === Node.ELEMENT_NODE
        ? (sel.anchorNode as HTMLElement)
        : sel.anchorNode?.parentElement;
    if (!anchorEl || !contentWrapperRef.current.contains(anchorEl)) {
      setQuotePopup(null);
      return;
    }
    if (anchorEl.closest('[data-qj-ui="true"], button, iframe')) {
      setQuotePopup(null);
      return;
    }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const clampedLeft = Math.min(window.innerWidth - 110, Math.max(60, rect.left + rect.width / 2));
    const top = Math.max(12, rect.top - 40);
    setQuotePopup({ text: text.slice(0, 1200), top, left: clampedLeft });
  };

  const handleToggleSpeak = async (overrideText?: string) => {
    if (speaking || ttsLoading) {
      ttsStopRef.current?.();
      ttsStopRef.current = null;
      stopAllSpeech();
      setSpeaking(false);
      setTtsLoading(false);
      return;
    }
    const targetText = overrideText ?? message.content;
    if (!targetText.trim()) return;
    setTtsError(null);
    setTtsLoading(true);
    const stop = await speakText({
      text: targetText,
      prefs: ttsPrefs,
      baseUrl,
      token,
      onStart: () => {
        setTtsLoading(false);
        setSpeaking(true);
      },
      onEnd: () => {
        ttsStopRef.current = null;
        setTtsLoading(false);
        setSpeaking(false);
      },
      onError: (msg) => {
        ttsStopRef.current = null;
        setTtsLoading(false);
        setSpeaking(false);
        setTtsError(msg);
      },
    });
    ttsStopRef.current = stop;
  };

  const handleToggleReasoning = () => {
    userToggledRef.current = true;
    setReasoningOpen((v) => !v);
  };

  const handleCopyUserText = () => {
    onCopy(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleCopyMarkdownSource = () => {
    onCopy(message.content);
    setCopiedMarkdown(true);
    window.setTimeout(() => setCopiedMarkdown(false), 1600);
  };

  const handleCopyAssistant = async () => {
    if (contentWrapperRef.current) {
      const ok = await copyElementAsRichText(contentWrapperRef.current, message.content);
      if (ok) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
        return;
      }
    }
    onCopy(stripMarkdownToPlainText(message.content));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleSaveEdit = () => {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    setEditing(false);
    onEditResend(message.id, trimmed);
  };

  if (message.role === 'user') {
    return (
      <div className="group flex flex-col items-end w-full">
        {editing ? (
          <div className="w-full max-w-[92%] sm:max-w-[85%] bg-[#FFFFFF] border border-[#2D2A26]/40 rounded-2xl p-3.5 shadow-sm">
            <textarea
              rows={Math.min(10, Math.max(2, editDraft.split('\n').length + 1))}
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSaveEdit();
                }
                if (e.key === 'Escape') {
                  setEditing(false);
                  setEditDraft(message.content);
                }
              }}
              autoFocus
              className="w-full text-[15px] leading-relaxed text-[#24221F] bg-transparent resize-none focus:outline-none"
            />
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setEditDraft(message.content);
                }}
                className="px-3 py-1.5 rounded-lg text-xs text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={!editDraft.trim()}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[#2D2A26] text-[#FAF8F5] hover:bg-[#1E1C19] disabled:opacity-50 cursor-pointer"
              >
                保存并重发
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="max-w-[90%] sm:max-w-[82%] bg-[#EFECE6] text-[#24221F] rounded-2xl px-4 py-3 text-[15px] leading-relaxed">
              {/* Attached images */}
              {message.images && message.images.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {message.images.map((img) => (
                    <AuthImage key={img.id} src={img.dataUrl} alt={img.name} compact />
                  ))}
                </div>
              )}

              {/* Attached files */}
              {message.files && message.files.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {message.files.map((file) => (
                    <button
                      key={file.localId}
                      type="button"
                      onClick={() => onPreviewFile(file)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAF8F5] border border-[#E4DFD5] text-xs text-[#24221F] hover:border-[#2D2A26]/40 transition-colors max-w-full cursor-pointer"
                      title="点击预览提取文本"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                      <span className="truncate max-w-[180px]">{file.name}</span>
                      {file.isEmptyText && (
                        <AlertTriangle className="w-3 h-3 text-[#B07D2B] shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              )}

              {message.quote && (
                <div className="mb-2 pl-2.5 py-1 border-l-2 border-[#CFC8BC] text-xs text-[#6E6961] leading-relaxed line-clamp-3 break-words">
                  {message.quote}
                </div>
              )}

              {message.content && (
                <div className="whitespace-pre-wrap break-words">{message.content}</div>
              )}
            </div>

            {/* User message actions: Copy & Edit only */}
            <div className="mt-1.5 flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={handleCopyUserText}
                title={copied ? '已复制' : '复制'}
                aria-label="复制"
                className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#2E7D5B]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                disabled={disableActions}
                onClick={() => {
                  setEditDraft(message.content);
                  setEditing(true);
                }}
                title="编辑并重发"
                aria-label="编辑并重发"
                className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  // Assistant message
  const thinkingHeaderText = isThinkingActive
    ? `正在思考 · ${(liveElapsedMs / 1000).toFixed(1)}s`
    : formatCompletedDuration(message.reasoningDurationMs);

  const isEffortUnsupported = message.errorCode === 'reasoning_effort_unsupported';

  return (
    <div className="group w-full min-w-0">
      {/* ChatGPT-style collapsible Thinking Card */}
      {hasReasoning && (
        <div className="mb-3.5">
          <div
            className={`inline-flex flex-col max-w-full bg-[#F4F1EB] border border-[#E6E1D8] transition-all duration-200 ${
              reasoningOpen ? 'w-full rounded-2xl' : 'rounded-full hover:bg-[#EFECE6]'
            }`}
          >
            <button
              type="button"
              onClick={handleToggleReasoning}
              aria-expanded={reasoningOpen}
              className={`flex items-center gap-2 text-xs text-[#6E6961] hover:text-[#24221F] transition-colors cursor-pointer select-none ${
                reasoningOpen ? 'w-full justify-between px-3.5 py-2.5' : 'px-3.5 py-1.5'
              }`}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                {isThinkingActive ? (
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="qj-breathe inline-flex h-full w-full rounded-full bg-[#2D2A26]" />
                  </span>
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                )}
                <span className="font-medium tabular-nums truncate">{thinkingHeaderText}</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#6E6961] shrink-0 transition-transform duration-200 ease-out ${
                  reasoningOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Smooth accordion body */}
            <div
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                reasoningOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
              }`}
            >
              <div className="overflow-hidden">
                <div className="px-4 pb-3.5 pt-2.5 border-t border-[#E6E1D8]/80 max-h-[380px] overflow-y-auto qj-thinking-markdown">
                  <MarkdownRenderer content={message.reasoning || ''} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Auto-triggered image badge */}
      {message.autoTriggeredImage && (
        <div className="mb-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F2EFE9] border border-[#E6E0D6] text-[11px] text-[#6E6961]">
            <Palette className="w-3 h-3 text-[#2D2A26]" />
            <span>已自动启用画图</span>
          </span>
        </div>
      )}

      {/* Work Mode lightweight task progress summary if reply has Markdown checklists */}
      {isWorkMode && message.content && (() => {
        const unchecked = (message.content.match(/^[ \t]*[-*+][ \t]+\[ \]/gm) || []).length;
        const checked = (message.content.match(/^[ \t]*[-*+][ \t]+\[[xX]\]/gm) || []).length;
        const total = unchecked + checked;
        if (total === 0) return null;
        const pct = Math.round((checked / total) * 100);
        return (
          <div className="mb-2.5 px-3 py-2 rounded-xl bg-[#F4F1EB] border border-[#E6E0D6] flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#24221F] shrink-0">
              <CheckSquare className="w-3.5 h-3.5 text-[#2D2A26]" />
              <span>任务进度清单</span>
            </span>
            <div className="flex-1 h-1.5 rounded-full bg-[#E6E0D6] overflow-hidden">
              <div
                className="h-full bg-[#2D2A26] rounded-full transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="tabular-nums text-[#6E6961] shrink-0">
              {checked} / {total}
            </span>
          </div>
        );
      })()}

      {/* Main assistant content */}
      {isGeneratingImage ? (
        <div className="inline-flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[#F4F1EB] border border-[#E6E0D6] text-xs text-[#2D2A26]">
          <Loader2 className="w-4 h-4 animate-spin text-[#2D2A26]" />
          <span>正在调用后端图像引擎生成画面，请稍候…</span>
        </div>
      ) : message.content ? (
        <div ref={contentWrapperRef} onMouseUp={handleAssistantMouseUp}>
          <MarkdownRenderer content={message.content} isStreaming={isStreaming} />
        </div>
      ) : isStreaming && !isThinkingActive ? (
        <div className="flex items-center gap-1.5 py-2 text-xs text-[#6E6961]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#2D2A26] animate-pulse" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#2D2A26]/60 animate-pulse [animation-delay:150ms]" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#2D2A26]/35 animate-pulse [animation-delay:300ms]" />
        </div>
      ) : null}

      {/* Interrupted / stopped recovery banner (preserves partial content) */}
      {!isStreaming && message.interrupted && (
        <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#F4F1EB] border border-[#E6E1D8] text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="text-[#6E6961]">
            {message.interruptedReason === 'stopped'
              ? '已停止生成，已保留当前全部已输出内容。'
              : message.interruptedReason === 'timeout'
                ? '响应超时，已保留当前已输出内容。'
                : '网络连接中断，已保留当前已输出内容。'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {onContinueGeneration && message.content.trim().length > 0 && (
              <button
                type="button"
                disabled={disableActions}
                onClick={() => onContinueGeneration(message.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-[11px] font-medium cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>继续生成</span>
              </button>
            )}
            <button
              type="button"
              disabled={disableActions}
              onClick={() => onRegenerate(message.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-[#E6E1D8] hover:bg-[#EFECE6] disabled:opacity-50 text-[#24221F] text-[11px] font-medium cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>重试</span>
            </button>
          </div>
        </div>
      )}

      {/* Error banner (with special fallback for unsupported reasoning_effort) */}
      {message.error && (
        <div className="mt-2.5 px-4 py-3 rounded-2xl bg-[#C44536]/8 border border-[#C44536]/25 text-xs text-[#C44536]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1 space-y-1.5">
              {isEffortUnsupported ? (
                <>
                  <p className="font-medium text-[#24221F]">
                    当前模型可能不支持所选的思考强度档位
                  </p>
                  <p className="text-[11px] text-[#6E6961] leading-relaxed break-words">
                    接口提示：{message.error}
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={disableActions}
                      onClick={() => onRetryWithDefaultEffort(message.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-xs font-medium transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>以默认强度重试</span>
                    </button>
                  </div>
                </>
              ) : message.errorCode === 'image_gen_unconfigured' ? (
                <>
                  <p className="font-medium text-[#24221F]">
                    后端尚未配置可用的图像生成引擎
                  </p>
                  <p className="text-[11px] text-[#6E6961] leading-relaxed break-words">
                    请在 Open WebUI「管理员面板 → 设置 → 图像」中启用图像生成并配置引擎/API Key（或在下方查看连接设置）。详情：{message.error}
                  </p>
                  {onOpenConnectionSettings && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={onOpenConnectionSettings}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-xs font-medium cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        <span>查看连接设置</span>
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="leading-relaxed break-words">
                      {message.retryModelId
                        ? `换模型重答（${models.find((m) => m.id === message.retryModelId)?.name || message.retryModelId}）失败：${message.error}`
                        : message.error}
                    </span>
                    {onClearMessageError && (
                      <button
                        type="button"
                        onClick={() => onClearMessageError(message.id)}
                        title="关闭提示"
                        aria-label="关闭提示"
                        className="p-0.5 rounded text-[#C44536]/80 hover:text-[#C44536] hover:bg-[#C44536]/10 shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {message.retryModelId && onRegenerateWithModel && (
                    <div className="pt-0.5">
                      <button
                        type="button"
                        disabled={disableActions}
                        onClick={() =>
                          onRegenerateWithModel(message.id, message.retryModelId as string)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-xs font-medium cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>重试该模型</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Web search / RAG citations pills */}
      {message.citations && message.citations.length > 0 && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {message.citations.map((cit, idx) => {
              const expanded = expandedCitationId === cit.id;
              return (
                <button
                  key={cit.id || idx}
                  type="button"
                  onClick={() => setExpandedCitationId(expanded ? null : cit.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] transition-colors max-w-[240px] cursor-pointer ${
                    expanded
                      ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26]'
                      : 'bg-[#F2EFE9] text-[#24221F] border-[#E6E1D8] hover:border-[#CFC8BC]'
                  }`}
                  title={cit.url || cit.title}
                >
                  <Globe className="w-3 h-3 shrink-0 opacity-75" />
                  <span className="truncate">{cit.domain || cit.title}</span>
                </button>
              );
            })}
          </div>

          {expandedCitationId && (() => {
            const activeCit = message.citations.find((c) => c.id === expandedCitationId);
            if (!activeCit) return null;
            return (
              <div className="p-3 rounded-xl bg-[#F4F1EB] border border-[#E6E1D8] text-xs space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium text-[#24221F] leading-snug">{activeCit.title}</p>
                  {activeCit.url && (
                    <a
                      href={activeCit.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[#6E6961] hover:text-[#24221F] shrink-0 underline underline-offset-2"
                    >
                      <span>访问</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                {activeCit.snippet && (
                  <p className="text-[11px] text-[#6E6961] leading-relaxed line-clamp-4">
                    {activeCit.snippet}
                  </p>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Floating Quote Reply pill */}
      {quotePopup && onQuoteReply && (
        <button
          type="button"
          data-qj-quote-btn="true"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onQuoteReply(quotePopup.text);
            setQuotePopup(null);
            window.getSelection()?.removeAllRanges();
          }}
          style={{ top: `${quotePopup.top}px`, left: `${quotePopup.left}px` }}
          className="fixed z-40 -translate-x-1/2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFFFF] border border-[#E6E0D6] shadow-[0_6px_20px_rgba(36,34,31,0.14)] text-xs font-medium text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer whitespace-nowrap"
        >
          <Quote className="w-3 h-3 text-[#2D2A26]" />
          <span>引用追问</span>
        </button>
      )}

      {/* Assistant actions: minimal single-row pure-icon bar with tooltips */}
      {!isStreaming && (message.content || message.error) && (
        <div
          className={`mt-2 space-y-1 transition-opacity ${
            isLastAssistant ||
            (message.variants && message.variants.length > 1) ||
            modelPickerOpen ||
            moreMenuOpen ||
            speaking ||
            ttsLoading
              ? 'opacity-100'
              : 'opacity-100 md:opacity-0 md:group-hover:opacity-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2 flex-nowrap min-w-0">
            <div className="flex items-center gap-0.5 shrink-0">
              {/* Multi-model variant switcher (< 1 / 2 >) */}
              {message.variants && message.variants.length > 1 && onSwitchVariant && (() => {
                const total = message.variants.length;
                const idx = Math.min(total - 1, Math.max(0, message.activeVariantIndex ?? total - 1));
                return (
                  <div className="inline-flex items-center gap-0.5 mr-1 px-1 py-0.5 rounded-lg bg-[#F2EFE9] border border-[#E6E0D6] text-[11px] text-[#24221F] tabular-nums shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onSwitchVariant(message.id, idx - 1)}
                      title="上一版本"
                      aria-label="上一版本"
                      className="p-0.5 rounded hover:bg-[#E6E0D6] disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronLeft className="w-3 h-3" />
                    </button>
                    <span className="px-1 whitespace-nowrap">
                      {idx + 1} / {total}
                    </span>
                    <button
                      type="button"
                      disabled={idx === total - 1}
                      onClick={() => onSwitchVariant(message.id, idx + 1)}
                      title="下一版本"
                      aria-label="下一版本"
                      className="p-0.5 rounded hover:bg-[#E6E0D6] disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                );
              })()}

              {message.content && (
                <>
                  {/* Merged dual-MIME Copy icon (clean plain text + styled HTML) */}
                  <button
                    type="button"
                    onClick={() => void handleCopyAssistant()}
                    title={copied ? '已复制' : '复制'}
                    aria-label="复制"
                    className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-[#2E7D5B]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {/* Single TTS Read / Stop icon (settings live in Settings -> General) */}
                  <button
                    type="button"
                    onClick={() => void handleToggleSpeak()}
                    title={ttsLoading ? '正在合成语音…' : speaking ? '停止朗读' : '朗读'}
                    aria-label={speaking || ttsLoading ? '停止朗读' : '朗读'}
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      speaking || ttsLoading
                        ? 'bg-[#2D2A26] text-[#FAF8F5]'
                        : 'text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6]'
                    }`}
                  >
                    {ttsLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : speaking ? (
                      <Square className="w-3 h-3 fill-current" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {/* Excerpt to Study Note (Study Notebook mode) */}
                  {isStudyMode && onExcerptToNote && (
                    <button
                      type="button"
                      onClick={() => {
                        const selected = window.getSelection()?.toString().trim();
                        onExcerptToNote(selected || message.content);
                      }}
                      title="摘录到学习笔记"
                      aria-label="摘录到笔记"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] transition-colors cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden sm:inline">摘录到笔记</span>
                    </button>
                  )}

                  {/* Open in Canvas */}
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCanvas({
                        content: message.content,
                        kind: 'markdown',
                        title: '写作画布',
                        sourceMessageId: message.id,
                      })
                    }
                    title="在画布中打开"
                    aria-label="在画布中打开"
                    className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] transition-colors cursor-pointer"
                  >
                    <PanelRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              {/* Regenerate + Switch-Model dropdown */}
              <div className="relative inline-flex items-center shrink-0" ref={modelPickerRef}>
                <button
                  type="button"
                  disabled={disableActions}
                  onClick={() => onRegenerate(message.id)}
                  title="重新生成"
                  aria-label="重新生成"
                  className={`p-1.5 text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] disabled:opacity-40 transition-colors cursor-pointer ${
                    onRegenerateWithModel && models.length > 0 ? 'rounded-l-lg' : 'rounded-lg'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                {onRegenerateWithModel && models.length > 0 && (
                  <button
                    type="button"
                    disabled={disableActions}
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setModelPickerOpen((v) => !v);
                    }}
                    title="换模型重答"
                    aria-label="换模型重答"
                    className="px-0.5 py-1.5 rounded-r-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                )}

                {modelPickerOpen && onRegenerateWithModel && (() => {
                  const visible = hideCustomAssistants
                    ? models.filter((m) => !m.baseModelId)
                    : models;
                  const base = visible.filter((m) => !m.baseModelId);
                  const custom = visible.filter((m) => Boolean(m.baseModelId));
                  return (
                    <div className="absolute left-0 bottom-8 z-40 w-60 max-h-64 overflow-y-auto bg-[#FFFFFF] border border-[#E6E0D6] rounded-xl shadow-[0_10px_28px_rgba(36,34,31,0.14)] py-1">
                      <div className="px-3 py-1 text-[10px] font-medium text-[#6E6961] border-b border-[#EFECE6]">
                        换模型重答（保留原版本）
                      </div>
                      {base.length > 0 && (
                        <div>
                          <p className="px-3 pt-1.5 pb-0.5 text-[10px] text-[#8E887E]">基础模型</p>
                          {base.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setModelPickerOpen(false);
                                onRegenerateWithModel(message.id, m.id);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-[#24221F] hover:bg-[#F2EFE9] truncate cursor-pointer"
                            >
                              {m.name}
                            </button>
                          ))}
                        </div>
                      )}
                      {custom.length > 0 && (
                        <div className="mt-1 pt-1 border-t border-[#EFECE6]">
                          <p className="px-3 pt-1 pb-0.5 text-[10px] text-[#8E887E]">自定义助手</p>
                          {custom.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setModelPickerOpen(false);
                                onRegenerateWithModel(message.id, m.id);
                              }}
                              className="w-full px-3 py-1.5 text-left text-xs text-[#24221F] hover:bg-[#F2EFE9] truncate cursor-pointer"
                            >
                              {m.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* More menu (···): Copy Markdown source, Branch in new chat, Save to memory */}
              <div className="relative inline-flex items-center shrink-0" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setModelPickerOpen(false);
                    setMoreMenuOpen((v) => !v);
                  }}
                  title="更多操作"
                  aria-label="更多操作"
                  aria-expanded={moreMenuOpen}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    moreMenuOpen
                      ? 'bg-[#EFECE6] text-[#24221F]'
                      : 'text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6]'
                  }`}
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>

                {moreMenuOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 bottom-8 z-40 w-48 bg-[#FFFFFF] border border-[#E6E0D6] rounded-xl shadow-[0_10px_28px_rgba(36,34,31,0.14)] py-1 text-xs"
                  >
                    {branchSubmenuOpen ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setBranchSubmenuOpen(false)}
                          className="w-full px-3 py-1.5 flex items-center gap-1.5 text-left text-[11px] font-medium text-[#6E6961] border-b border-[#EFECE6] hover:text-[#24221F] cursor-pointer"
                        >
                          <ChevronLeft className="w-3 h-3" />
                          <span>选择分支方式</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setBranchSubmenuOpen(false);
                            setMoreMenuOpen(false);
                            onBranch(message.id, 'chat');
                          }}
                          className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                          <span>分支为新聊天</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setBranchSubmenuOpen(false);
                            setMoreMenuOpen(false);
                            onBranch(message.id, 'side');
                          }}
                          className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                        >
                          <GitBranch className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                          <span>在侧边会话中分支</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setBranchSubmenuOpen(false);
                            setMoreMenuOpen(false);
                            onBranch(message.id, 'work');
                          }}
                          className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                        >
                          <Briefcase className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                          <span>分支到工作模式</span>
                        </button>
                      </>
                    ) : (
                      <>
                        {message.content && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              handleCopyMarkdownSource();
                              setMoreMenuOpen(false);
                            }}
                            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                          >
                            {copiedMarkdown ? (
                              <Check className="w-3.5 h-3.5 text-[#2E7D5B] shrink-0" />
                            ) : (
                              <FileCode2 className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                            )}
                            <span>{copiedMarkdown ? '已复制源码' : '复制 Markdown 源码'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          disabled={disableActions}
                          onClick={() => setBranchSubmenuOpen(true)}
                          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left text-[#24221F] hover:bg-[#F2EFE9] disabled:opacity-40 cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            <GitBranch className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                            <span>分支</span>
                          </span>
                          <ChevronRight className="w-3 h-3 text-[#8E887E]" />
                        </button>
                        {onSaveToMemory && message.content && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              const selected = window.getSelection()?.toString().trim() || '';
                              const snippet =
                                selected || message.content.replace(/\s+/g, ' ').trim().slice(0, 220);
                              setMoreMenuOpen(false);
                              onSaveToMemory(snippet);
                            }}
                            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                          >
                            <Brain className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                            <span>记住要点</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Subtle model attribution on the right of the single row */}
            {message.model && message.model !== 'image-generation' && (
              <span
                title={message.model}
                className="text-[11px] font-mono text-[#A39C91] truncate min-w-0 text-right select-none"
              >
                {message.model}
              </span>
            )}
          </div>

          {ttsError && (
            <p className="text-[11px] text-[#C44536] leading-snug">{ttsError}</p>
          )}
        </div>
      )}
    </div>
  );
};
