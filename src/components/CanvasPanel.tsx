import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  ListPlus,
  Loader2,
  Play,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { streamChatCompletion } from '../api';
import {
  findPreviewRectsForMarkdownSlice,
  getRelativeRangeRects,
  getSelectionAnchors,
  mapPreviewSelectionToMarkdown,
  type HighlightRect,
} from '../utils/markdownMapping';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface CanvasState {
  id: string;
  title: string;
  kind: 'markdown' | 'code';
  language?: string;
  content: string;
  sourceMessageId?: string;
}

interface TextSelection {
  start: number;
  end: number;
  text: string;
  previewText?: string;
}

interface StagedEdit {
  id: string;
  start: number;
  end: number;
  originalText: string;
  instruction: string;
}

interface CanvasPanelProps {
  canvas: CanvasState | null;
  baseUrl: string;
  token: string;
  model: string;
  onChangeContent: (next: string) => void;
  onApplyToMessage?: (messageId: string, nextContent: string) => void;
  onClose: () => void;
}

const QUICK_REFINEMENTS = ['更精炼', '改成学术表达', '补充一个例子', '润色更流畅'];
const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

function circledNumber(index: number): string {
  return CIRCLED_NUMS[index] || `(${index + 1})`;
}

function getFileExtension(kind: 'markdown' | 'code', language?: string): string {
  if (kind === 'markdown') return 'md';
  const lang = (language || '').toLowerCase();
  const map: Record<string, string> = {
    typescript: 'ts',
    javascript: 'js',
    python: 'py',
    rust: 'rs',
    markdown: 'md',
    yaml: 'yml',
  };
  return map[lang] || lang || 'txt';
}

export const CanvasPanel: React.FC<CanvasPanelProps> = ({
  canvas,
  baseUrl,
  token,
  model,
  onChangeContent,
  onApplyToMessage,
  onClose,
}) => {
  const [mode, setMode] = useState<'edit' | 'preview'>(() =>
    canvas?.kind === 'markdown' ? 'preview' : 'edit',
  );
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [copied, setCopied] = useState(false);

  // Local AI refinement state
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<TextSelection | null>(null);
  const [activePreviewRects, setActivePreviewRects] = useState<HighlightRect[]>([]);
  const [stagedPreviewRects, setStagedPreviewRects] = useState<
    Array<{ id: string; badge: string; rects: HighlightRect[] }>
  >([]);
  const [refinePrompt, setRefinePrompt] = useState('');
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState<string | null>(null);
  const [proposedText, setProposedText] = useState<string | null>(null);
  const [tweakingProposed, setTweakingProposed] = useState(false);
  const [tweakPrompt, setTweakPrompt] = useState('');
  const [appliedCount, setAppliedCount] = useState(0);

  // Staged batch refinement state
  const [stagedEdits, setStagedEdits] = useState<StagedEdit[]>([]);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null,
  );

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (canvas) {
      setHistory([canvas.content]);
      setHistoryIndex(0);
      setMode(canvas.kind === 'markdown' ? 'preview' : 'edit');
      setSelection(null);
      setActivePreviewRects([]);
      setStagedPreviewRects([]);
      setRefinePrompt('');
      setProposedText(null);
      setTweakingProposed(false);
      setTweakPrompt('');
      setRefineError(null);
      setStagedEdits([]);
      setBatchProgress(null);
      setAppliedCount(0);
    }
    return () => {
      abortRef.current?.abort();
    };
    // Only reset when a new canvas document is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas?.id]);

  // Synchronize mirror overlay scroll with textarea
  const syncMirrorScroll = () => {
    const ta = textareaRef.current;
    const mirror = mirrorRef.current;
    if (ta && mirror) {
      mirror.scrollTop = ta.scrollTop;
      mirror.scrollLeft = ta.scrollLeft;
    }
  };

  // Build non-overlapping highlight segments for the mirror overlay
  const currentContent = canvas?.content ?? '';

  // Keep preview-mode overlay rects synchronized for active selection & staged edits
  useEffect(() => {
    if (mode !== 'preview' || !canvas || canvas.kind !== 'markdown') {
      setStagedPreviewRects([]);
      return;
    }
    const container = previewContainerRef.current;
    if (!container) return;

    const recompute = () => {
      if (selection) {
        const mappedRects = findPreviewRectsForMarkdownSlice(
          container,
          currentContent,
          selection.start,
          selection.end,
        );
        if (mappedRects.length > 0) {
          setActivePreviewRects(mappedRects);
        }
      } else {
        setActivePreviewRects([]);
      }

      const nextStaged = stagedEdits.map((edit, idx) => ({
        id: edit.id,
        badge: circledNumber(idx),
        rects: findPreviewRectsForMarkdownSlice(container, currentContent, edit.start, edit.end),
      }));
      setStagedPreviewRects(nextStaged);
    };

    const rafId = window.requestAnimationFrame(recompute);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recompute) : null;
    ro?.observe(container);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [mode, canvas, currentContent, selection, stagedEdits]);
  const mirrorSegments = useMemo(() => {
    if (!currentContent) return [] as Array<{ text: string; kind: 'plain' | 'active' | 'staged'; badge?: string }>;

    type Range = { start: number; end: number; kind: 'active' | 'staged'; badge?: string };
    const ranges: Range[] = [];

    stagedEdits.forEach((edit, idx) => {
      if (edit.start >= 0 && edit.end > edit.start && edit.end <= currentContent.length) {
        ranges.push({
          start: edit.start,
          end: edit.end,
          kind: 'staged',
          badge: circledNumber(idx),
        });
      }
    });

    if (selection && selection.start >= 0 && selection.end > selection.start && selection.end <= currentContent.length) {
      const overlapsStaged = ranges.some((r) => !(selection.end <= r.start || selection.start >= r.end));
      if (!overlapsStaged) {
        ranges.push({ start: selection.start, end: selection.end, kind: 'active' });
      }
    }

    if (ranges.length === 0) {
      return [{ text: currentContent, kind: 'plain' as const }];
    }

    ranges.sort((a, b) => a.start - b.start);
    const out: Array<{ text: string; kind: 'plain' | 'active' | 'staged'; badge?: string }> = [];
    let cursor = 0;
    for (const r of ranges) {
      if (r.start > cursor) {
        out.push({ text: currentContent.slice(cursor, r.start), kind: 'plain' });
      }
      if (r.end > r.start && r.start >= cursor) {
        out.push({
          text: currentContent.slice(r.start, r.end),
          kind: r.kind,
          badge: r.badge,
        });
        cursor = r.end;
      }
    }
    if (cursor < currentContent.length) {
      out.push({ text: currentContent.slice(cursor), kind: 'plain' });
    }
    return out;
  }, [currentContent, selection, stagedEdits]);

  if (!canvas) return null;

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;
  const isBusy = refining || batchProgress !== null;

  const commitHistorySnapshot = (base: string, next: string) => {
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1);
      if (sliced[sliced.length - 1] !== base) {
        sliced.push(base);
      }
      if (sliced[sliced.length - 1] !== next) {
        sliced.push(next);
      }
      const trimmed = sliced.slice(-50);
      setHistoryIndex(trimmed.length - 1);
      return trimmed;
    });
  };

  const handleTextChange = (next: string) => {
    onChangeContent(next);
    // Clear selection & staged edits on manual edits so character offsets never drift
    if (selection) setSelection(null);
    if (stagedEdits.length > 0) setStagedEdits([]);
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1);
      if (Math.abs(next.length - (sliced[sliced.length - 1]?.length || 0)) >= 12) {
        const updated = [...sliced, next].slice(-50);
        setHistoryIndex(updated.length - 1);
        return updated;
      }
      if (sliced.length === 0) return [next];
      sliced[sliced.length - 1] = next;
      return sliced;
    });
  };

  const handleUndo = () => {
    if (!canUndo || isBusy) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    onChangeContent(history[nextIdx]);
    setSelection(null);
    setActivePreviewRects([]);
    setProposedText(null);
    setTweakingProposed(false);
    setStagedEdits([]);
  };

  const handleRedo = () => {
    if (!canRedo || isBusy) return;
    const nextIdx = historyIndex + 1;
    setHistoryIndex(nextIdx);
    onChangeContent(history[nextIdx]);
    setSelection(null);
    setActivePreviewRects([]);
    setProposedText(null);
    setTweakingProposed(false);
    setStagedEdits([]);
  };

  const handleSelect = () => {
    const el = textareaRef.current;
    // Preserve active selection while textarea is blurred (e.g. typing in instruction input)
    if (!el || document.activeElement !== el || isBusy || proposedText !== null) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start !== end) {
      const text = el.value.slice(start, end);
      if (text.trim().length > 0) {
        setSelection({ start, end, text });
        setActivePreviewRects([]);
        setRefineError(null);
        return;
      }
    }
    setSelection(null);
    setActivePreviewRects([]);
  };

  const handlePreviewMouseUp = () => {
    const container = previewContainerRef.current;
    if (!container || isBusy || proposedText !== null) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelection(null);
      setActivePreviewRects([]);
      return;
    }
    const rawSelected = sel.toString();
    if (!rawSelected.trim()) {
      setSelection(null);
      setActivePreviewRects([]);
      return;
    }
    const range = sel.getRangeAt(0);
    const commonEl =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement;
    if (!commonEl || !container.contains(commonEl)) return;
    if (commonEl.closest('[data-qj-ui="true"], button, iframe')) return;

    const rects = getRelativeRangeRects(range, container);
    const { before, after } = getSelectionAnchors(range, container);
    const mapped = mapPreviewSelectionToMarkdown(currentContent, rawSelected, before, after);
    if (!mapped) {
      setRefineError('未能将该选区精准对应到 Markdown 源码，请尝试略微扩大选区或切换到「源码」模式选中。');
      return;
    }

    setActivePreviewRects(rects);
    setSelection({
      start: mapped.start,
      end: mapped.end,
      text: mapped.text,
      previewText: rawSelected.trim(),
    });
    setRefineError(null);
  };

  const requestRefinementText = async (
    docText: string,
    targetStart: number,
    targetEnd: number,
    targetText: string,
    instruction: string,
    controller: AbortController,
    onDelta?: (acc: string) => void,
  ): Promise<string> => {
    const beforeCtx = docText.slice(Math.max(0, targetStart - 500), targetStart);
    const afterCtx = docText.slice(targetEnd, Math.min(docText.length, targetEnd + 500));
    let acc = '';
    await streamChatCompletion({
      baseUrl,
      token,
      model,
      customInstructions: `你是一个精准的局部编辑助手。用户会提供一份${canvas.kind === 'code' ? `${canvas.language || ''} 代码` : 'Markdown 文档'}的上下文、其中选中的片段，以及修改指令。
请**只输出修改后的选中片段替换文本**，不要输出解释、不要重复前后未选中的上下文、不要额外包裹多余的代码块围栏（除非原选中片段本身包含）。`,
      messages: [
        {
          id: 'refine-req',
          role: 'user',
          createdAt: Date.now(),
          content: `【前文上下文】\n${beforeCtx || '（无）'}\n\n【需要修改的选中片段】\n${targetText}\n\n【后文上下文】\n${afterCtx || '（无）'}\n\n【修改指令】\n${instruction}`,
        },
      ],
      signal: controller.signal,
      onToken: (delta) => {
        acc += delta;
        onDelta?.(acc);
      },
    });
    return acc;
  };

  const handleRunRefine = async (instructionOverride?: string, baseOverride?: string) => {
    const instruction = (instructionOverride ?? refinePrompt).trim();
    if (!selection || !instruction) return;
    if (!model) {
      setRefineError('请先在顶部选择一个可用模型');
      return;
    }

    setRefining(true);
    setRefineError(null);
    setTweakingProposed(false);
    setProposedText('');
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await requestRefinementText(
        currentContent,
        selection.start,
        selection.end,
        baseOverride ?? selection.text,
        instruction,
        controller,
        (acc) => setProposedText(acc),
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setRefineError(err instanceof Error ? err.message : '局部精修请求失败');
        setProposedText(baseOverride ?? null);
      }
    } finally {
      setRefining(false);
    }
  };

  const handleAcceptRefine = () => {
    if (!selection || proposedText === null) return;
    const next =
      currentContent.slice(0, selection.start) + proposedText + currentContent.slice(selection.end);
    const deltaLen = proposedText.length - (selection.end - selection.start);
    commitHistorySnapshot(currentContent, next);
    onChangeContent(next);
    // Shift non-overlapping staged edits after this range; drop overlapping ones
    setStagedEdits((prev) =>
      prev
        .filter((e) => e.end <= selection.start || e.start >= selection.end)
        .map((e) =>
          e.start >= selection.end ? { ...e, start: e.start + deltaLen, end: e.end + deltaLen } : e,
        ),
    );
    setProposedText(null);
    setTweakingProposed(false);
    setTweakPrompt('');
    setSelection(null);
    setActivePreviewRects([]);
    setRefinePrompt('');
    setAppliedCount((c) => c + 1);
  };

  const handleStageEdit = () => {
    if (!selection) return;
    const instruction = refinePrompt.trim();
    if (!instruction) {
      setRefineError('请先输入该片段的修改指令再暂存');
      return;
    }
    const overlaps = stagedEdits.some(
      (e) => !(selection.end <= e.start || selection.start >= e.end),
    );
    if (overlaps) {
      setRefineError('该选区与已暂存的修改范围重叠，请先移除重叠项或选择其他片段');
      return;
    }
    setStagedEdits((prev) => [
      ...prev,
      {
        id: `stage-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        start: selection.start,
        end: selection.end,
        originalText: selection.text,
        instruction,
      },
    ]);
    setSelection(null);
    setActivePreviewRects([]);
    setRefinePrompt('');
    setRefineError(null);
  };

  const handleRunBatchRefine = async () => {
    if (stagedEdits.length === 0 || isBusy) return;
    if (!model) {
      setRefineError('请先在顶部选择一个可用模型');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Sort descending by start offset so earlier character indices never shift
    const ordered = [...stagedEdits].sort((a, b) => b.start - a.start);
    const initialDoc = currentContent;
    let workingDoc = currentContent;
    const completedIds = new Set<string>();
    setRefineError(null);
    setSelection(null);
    setProposedText(null);

    try {
      for (let i = 0; i < ordered.length; i += 1) {
        if (controller.signal.aborted) break;
        const item = ordered[i];
        setBatchProgress({ current: i + 1, total: ordered.length });
        const replacement = await requestRefinementText(
          workingDoc,
          item.start,
          item.end,
          item.originalText,
          item.instruction,
          controller,
        );
        if (controller.signal.aborted) break;
        workingDoc = workingDoc.slice(0, item.start) + replacement + workingDoc.slice(item.end);
        completedIds.add(item.id);
        onChangeContent(workingDoc);
      }

      if (workingDoc !== initialDoc) {
        commitHistorySnapshot(initialDoc, workingDoc);
        setAppliedCount((c) => c + completedIds.size);
      }
      setStagedEdits((prev) => prev.filter((e) => !completedIds.has(e.id)));
    } catch (err) {
      if (workingDoc !== initialDoc) {
        commitHistorySnapshot(initialDoc, workingDoc);
      }
      setStagedEdits((prev) => prev.filter((e) => !completedIds.has(e.id)));
      if (!controller.signal.aborted) {
        setRefineError(
          err instanceof Error ? `批量精修中断：${err.message}` : '批量精修请求失败',
        );
      }
    } finally {
      setBatchProgress(null);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    const ext = getFileExtension(canvas.kind, canvas.language);
    const safeTitle = (canvas.title || 'qjchat-canvas').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
    const blob = new Blob([currentContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeTitle}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const editorTypographyClass =
    canvas.kind === 'code' ? 'font-mono text-[13px] leading-relaxed' : 'text-[14px] leading-relaxed';

  return (
    <aside
      aria-label="分屏画布"
      className="fixed inset-0 z-50 qj-mobile-safe-overlay md:static md:z-auto md:w-[48%] lg:w-[48%] md:min-w-[420px] md:max-w-[780px] h-full bg-[#FAF8F5] border-l border-[#E6E0D6] flex flex-col shrink-0"
    >
      {/* Header — keep title fully visible without truncating to "写.." */}
      <div className="h-14 px-3 sm:px-4 bg-[#F4F1EB] border-b border-[#E6E0D6] flex items-center justify-between gap-2 shrink-0 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs sm:text-sm font-semibold text-[#24221F] whitespace-nowrap shrink-0">
            {canvas.title ||
              (canvas.kind === 'code' ? `代码画布 (${canvas.language || 'code'})` : '写作画布')}
          </span>
          {canvas.kind === 'markdown' && (
            <div className="inline-flex items-center bg-[#E6E0D6] rounded-lg p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setMode('preview')}
                className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                  mode === 'preview' ? 'bg-[#FFFFFF] text-[#24221F]' : 'text-[#6E6961]'
                }`}
              >
                <Eye className="w-3 h-3 shrink-0" />
                <span>预览</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('edit')}
                className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                  mode === 'edit' ? 'bg-[#FFFFFF] text-[#24221F]' : 'text-[#6E6961]'
                }`}
              >
                <Code2 className="w-3 h-3 shrink-0" />
                <span>源码</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!canUndo || isBusy}
            onClick={handleUndo}
            title="撤销"
            aria-label="撤销"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo || isBusy}
            onClick={handleRedo}
            title="重做"
            aria-label="重做"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 disabled:opacity-30 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            title="复制全部"
            aria-label="复制全部"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#2E7D5B]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            title="下载文件"
            aria-label="下载文件"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          {canvas.sourceMessageId && onApplyToMessage && canvas.kind === 'markdown' && (
            <button
              type="button"
              onClick={() => onApplyToMessage(canvas.sourceMessageId as string, currentContent)}
              title="将画布修改同步回原消息"
              className="inline-flex items-center px-2 sm:px-2.5 py-1 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-[11px] font-medium ml-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="xl:hidden">同步</span>
              <span className="hidden xl:inline">同步回消息</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="关闭画布"
            aria-label="关闭画布"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 ml-0.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Subtle hint */}
      {!selection && proposedText === null && !batchProgress && (
        <div className="px-4 py-1.5 bg-[#FAF8F5] border-b border-[#EFECE6] text-[11px] text-[#8E887E] flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">
            {mode === 'preview'
              ? '直接在正文划选任意文字或段落即可局部精修，或暂存多处批量处理。'
              : '划选任意段落可局部精修，或点「+ 暂存此修改」多处标注后批量处理。'}
          </span>
          <span className="tabular-nums shrink-0 flex items-center gap-2">
            {appliedCount > 0 && (
              <span className="text-[#2E7D5B] font-medium">已应用 {appliedCount} 处</span>
            )}
            <span>{currentContent.length.toLocaleString()} 字</span>
          </span>
        </div>
      )}

      {/* Batch refine running banner */}
      {batchProgress && (
        <div className="px-4 py-2 bg-[#FFFFFF] border-b border-[#E6E0D6] flex items-center justify-between gap-2 text-xs text-[#24221F] shrink-0">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2D2A26]" />
            <span>
              正在一键依次精修 ({batchProgress.current} / {batchProgress.total})…
            </span>
          </span>
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="px-2.5 py-1 rounded-lg text-[11px] text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
          >
            停止
          </button>
        </div>
      )}

      {/* Staged batch edits list */}
      {stagedEdits.length > 0 && !batchProgress && (
        <div className="px-3.5 py-2 bg-[#F8F3E6] border-b border-[#E6D9B8] space-y-1.5 shrink-0 max-h-36 overflow-y-auto">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#6B4A12]">
              待批量精修（{stagedEdits.length} 处）
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setStagedEdits([])}
                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg text-[11px] text-[#6E6961] hover:text-[#C44536] hover:bg-[#EFECE6] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>清空</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRunBatchRefine()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-[11px] font-medium cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>一键依次精修 ({stagedEdits.length})</span>
              </button>
            </div>
          </div>
          <div className="space-y-1">
            {stagedEdits.map((item, idx) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 text-[11px] bg-[#FFFFFF]/80 border border-[#E6D9B8]/70 rounded-lg px-2 py-1"
              >
                <div className="min-w-0 truncate text-[#24221F]">
                  <span className="font-semibold text-[#8A5A10] mr-1">{circledNumber(idx)}</span>
                  <span className="text-[#6E6961]">
                    “{item.originalText.replace(/\s+/g, ' ').slice(0, 18)}
                    {item.originalText.length > 18 ? '…' : ''}”
                  </span>
                  <span className="mx-1 text-[#B0A89B]">→</span>
                  <span>{item.instruction}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStagedEdits((prev) => prev.filter((e) => e.id !== item.id))}
                  aria-label="移除暂存修改"
                  className="p-0.5 text-[#6E6961] hover:text-[#C44536] shrink-0 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Local AI Refinement floating instruction bar */}
      {selection && proposedText === null && !batchProgress && (
        <div className="px-3.5 py-2.5 bg-[#FFFFFF] border-b border-[#E6E0D6] space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#6E6961]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#24221F] shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-[#B07D2B]" />
              <span>局部 AI 精修 · 已选中 {(selection.previewText ?? selection.text).length} 字</span>
            </span>
            <div className="flex items-center gap-1 flex-wrap justify-end">
              {QUICK_REFINEMENTS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={refining}
                  onClick={() => void handleRunRefine(preset)}
                  className="px-2 py-0.5 rounded-full bg-[#F2EFE9] hover:bg-[#E6E0D6] text-[10px] text-[#24221F] cursor-pointer"
                >
                  {preset}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setSelection(null);
                  setActivePreviewRects([]);
                  setRefineError(null);
                  window.getSelection()?.removeAllRanges();
                }}
                title="取消选中"
                aria-label="取消选中"
                className="p-0.5 rounded text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] ml-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRunRefine();
            }}
            className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap"
          >
            <input
              type="text"
              value={refinePrompt}
              onChange={(e) => {
                setRefinePrompt(e.target.value);
                if (refineError) setRefineError(null);
              }}
              placeholder="输入局部修改指令，例如：改成更简洁的学术表达…"
              disabled={refining}
              className="flex-1 min-w-[160px] px-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26]"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={refining || !refinePrompt.trim()}
                onClick={handleStageEdit}
                title="先暂存此修改，继续圈选其他片段后一键批量精修"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#F2EFE9] hover:bg-[#E6E0D6] disabled:opacity-45 text-[#24221F] text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>+ 暂存此修改</span>
              </button>
              <button
                type="submit"
                disabled={refining || !refinePrompt.trim()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                {refining ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                <span>精修</span>
              </button>
            </div>
          </form>
          {refineError && <p className="text-[11px] text-[#C44536]">{refineError}</p>}
        </div>
      )}

      {/* Standalone error banner when no selection bar is shown */}
      {!selection && refineError && proposedText === null && (
        <div className="px-4 py-1.5 bg-[#C44536]/8 border-b border-[#C44536]/20 flex items-center justify-between gap-2 text-[11px] text-[#C44536] shrink-0">
          <span className="truncate">{refineError}</span>
          <button
            type="button"
            onClick={() => setRefineError(null)}
            className="p-0.5 hover:bg-[#C44536]/10 rounded cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Proposed replacement confirmation card */}
      {selection && proposedText !== null && (
        <div className="px-4 py-3 bg-[#FFFFFF] border-b border-[#E6E0D6] space-y-2.5 shrink-0 max-h-[48%] overflow-y-auto">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#24221F]">
              {refining ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>正在生成局部改写…</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-[#2E7D5B]" />
                  <span>对比预览 · 确认后可继续精修其他段落</span>
                </>
              )}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setProposedText(null);
                  setTweakingProposed(false);
                  setRefining(false);
                }}
                className="px-2.5 py-1 rounded-lg text-xs text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                放弃
              </button>
              {!refining && (
                <button
                  type="button"
                  onClick={() => {
                    setTweakingProposed((v) => !v);
                    setTweakPrompt('');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#F2EFE9] hover:bg-[#E6E0D6] text-xs font-medium text-[#24221F] cursor-pointer"
                >
                  继续微调
                </button>
              )}
              <button
                type="button"
                disabled={refining || !proposedText.trim()}
                onClick={handleAcceptRefine}
                className="px-3 py-1 rounded-lg bg-[#2E7D5B] hover:bg-[#246348] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
              >
                应用修改
              </button>
            </div>
          </div>

          {tweakingProposed && !refining && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!tweakPrompt.trim()) return;
                void handleRunRefine(tweakPrompt.trim(), proposedText);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                autoFocus
                value={tweakPrompt}
                onChange={(e) => setTweakPrompt(e.target.value)}
                placeholder="在此改写结果基础上继续微调，例如：再简短一半、语气更克制…"
                className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26]"
              />
              <button
                type="submit"
                disabled={!tweakPrompt.trim()}
                className="px-3 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-xs font-medium shrink-0 cursor-pointer"
              >
                生成
              </button>
            </form>
          )}

          {refineError && <p className="text-[11px] text-[#C44536]">{refineError}</p>}

          <div className="space-y-1.5 text-xs font-mono leading-relaxed">
            <div className="p-2.5 rounded-xl bg-[#C44536]/8 border border-[#C44536]/20 text-[#8A2F24] line-through whitespace-pre-wrap break-words max-h-28 overflow-y-auto">
              {selection.text}
            </div>
            <div className="p-2.5 rounded-xl bg-[#2E7D5B]/8 border border-[#2E7D5B]/25 text-[#1F543D] whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
              {proposedText || '…'}
            </div>
          </div>
        </div>
      )}

      {/* Main Editor (with synchronized-scroll mirror highlight overlay) / Preview Area */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {mode === 'preview' && canvas.kind === 'markdown' ? (
          <div className="w-full h-full overflow-y-auto p-5 sm:p-6">
            <div
              ref={previewContainerRef}
              onMouseUp={handlePreviewMouseUp}
              className="relative"
            >
              {/* Persistent warm amber highlight overlay for preview-mode selections */}
              <div
                aria-hidden="true"
                data-qj-canvas-preview-overlay="true"
                className="pointer-events-none select-none absolute inset-0 z-10 overflow-visible"
              >
                {stagedPreviewRects.map((group) =>
                  group.rects.map((r, rIdx) => (
                    <span
                      key={`${group.id}-${rIdx}`}
                      data-qj-canvas-preview-highlight="staged"
                      style={{
                        top: `${r.top}px`,
                        left: `${r.left}px`,
                        width: `${r.width}px`,
                        height: `${r.height}px`,
                      }}
                      className="absolute bg-[#E2C275]/45 border-b border-[#B07D2B]/65 rounded-[2px] mix-blend-multiply"
                    >
                      {rIdx === 0 && (
                        <span className="absolute -top-3.5 left-0 text-[10px] leading-none font-sans font-semibold text-[#7A4E0D] bg-[#F3DFAD] px-1 py-0.5 rounded shadow-2xs">
                          {group.badge}
                        </span>
                      )}
                    </span>
                  )),
                )}
                {activePreviewRects.map((r, rIdx) => (
                  <span
                    key={`active-${rIdx}`}
                    data-qj-canvas-preview-highlight="active"
                    style={{
                      top: `${r.top}px`,
                      left: `${r.left}px`,
                      width: `${r.width}px`,
                      height: `${r.height}px`,
                    }}
                    className="absolute bg-[#E8B84B]/42 rounded-[2px] mix-blend-multiply"
                  />
                ))}
              </div>

              <MarkdownRenderer content={currentContent} />
            </div>
          </div>
        ) : (
          <div className="relative w-full h-full bg-[#FAF8F5] overflow-hidden">
            {/* Mirror overlay for persistent warm amber selection & staged numbered highlights */}
            <div
              ref={mirrorRef}
              aria-hidden="true"
              data-qj-canvas-mirror="true"
              className={`pointer-events-none select-none absolute inset-0 overflow-hidden p-4 sm:p-6 whitespace-pre-wrap break-words text-transparent ${editorTypographyClass}`}
            >
              {mirrorSegments.map((seg, idx) =>
                seg.kind === 'plain' ? (
                  <React.Fragment key={idx}>{seg.text}</React.Fragment>
                ) : seg.kind === 'active' ? (
                  <mark
                    key={idx}
                    data-qj-canvas-highlight="active"
                    className="bg-[#E8B84B]/42 text-transparent rounded-[2px]"
                  >
                    {seg.text}
                  </mark>
                ) : (
                  <mark
                    key={idx}
                    data-qj-canvas-highlight="staged"
                    className="relative bg-[#E2C275]/45 text-transparent rounded-[2px] border-b border-[#B07D2B]/60"
                  >
                    {seg.badge && (
                      <span className="absolute -top-3.5 left-0 text-[10px] leading-none font-sans font-semibold text-[#7A4E0D] bg-[#F3DFAD] px-1 py-0.5 rounded shadow-2xs">
                        {seg.badge}
                      </span>
                    )}
                    {seg.text}
                  </mark>
                ),
              )}
              {'\n'}
            </div>

            <textarea
              ref={textareaRef}
              value={currentContent}
              onChange={(e) => handleTextChange(e.target.value)}
              onScroll={syncMirrorScroll}
              onSelect={handleSelect}
              onKeyUp={handleSelect}
              spellCheck={false}
              className={`relative z-10 w-full h-full p-4 sm:p-6 bg-transparent text-[#24221F] caret-[#24221F] resize-none focus:outline-none overflow-y-auto whitespace-pre-wrap break-words ${editorTypographyClass}`}
            />
          </div>
        )}
      </div>
    </aside>
  );
};
