import React, { useState } from 'react';
import { BookOpen, Check, Code2, Copy, Download, Eye, PanelRight, X } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';

interface StudyNotesPanelProps {
  title: string;
  content: string;
  onChangeContent: (next: string) => void;
  onOpenInCanvas: () => void;
  onClose: () => void;
  /** When true, fills parent container (used inside mobile Study Notebook tab). */
  embedded?: boolean;
}

export const StudyNotesPanel: React.FC<StudyNotesPanelProps> = ({
  title,
  content,
  onChangeContent,
  onOpenInCanvas,
  onClose,
  embedded = false,
}) => {
  const [mode, setMode] = useState<'preview' | 'edit'>('preview');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const handleExport = () => {
    const safe = (title || '学习笔记').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safe}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      aria-label="学习笔记"
      className={
        embedded
          ? 'flex-1 min-h-0 flex flex-col bg-[#FAF8F5]'
          : 'fixed inset-0 z-50 qj-mobile-safe-overlay md:static md:z-auto md:w-[42%] lg:w-[44%] md:min-w-[360px] md:max-w-[660px] h-full bg-[#FAF8F5] border-l border-[#E6E0D6] flex flex-col shrink-0'
      }
    >
      <div className="h-14 px-3 sm:px-4 bg-[#F4F1EB] border-b border-[#E6E0D6] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-[#2D2A26] shrink-0" />
          <span className="text-sm font-semibold text-[#24221F] whitespace-nowrap truncate">
            {title || '学习笔记'}
          </span>
          <div className="inline-flex items-center bg-[#E6E0D6] rounded-lg p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setMode('preview')}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${
                mode === 'preview' ? 'bg-[#FFFFFF] text-[#24221F]' : 'text-[#6E6961]'
              }`}
            >
              <Eye className="w-3 h-3" />
              <span>预览</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('edit')}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${
                mode === 'edit' ? 'bg-[#FFFFFF] text-[#24221F]' : 'text-[#6E6961]'
              }`}
            >
              <Code2 className="w-3 h-3" />
              <span>编辑</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={!content.trim()}
            onClick={onOpenInCanvas}
            title="在写作画布中精修笔记"
            aria-label="在写作画布中精修笔记"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 disabled:opacity-35 cursor-pointer"
          >
            <PanelRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!content.trim()}
            onClick={() => void handleCopy()}
            title="复制笔记"
            aria-label="复制笔记"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 disabled:opacity-35 cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#2E7D5B]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            disabled={!content.trim()}
            onClick={handleExport}
            title="导出 Markdown"
            aria-label="导出笔记"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 disabled:opacity-35 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              title="关闭笔记"
              aria-label="关闭笔记"
              className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {mode === 'preview' ? (
          content.trim() ? (
            <div className="p-4 sm:p-5 text-[13.5px]">
              <MarkdownRenderer content={content} />
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 text-[#6E6961]">
              <p className="text-sm font-medium text-[#24221F]">暂无学习笔记</p>
              <p className="text-xs mt-1.5 leading-relaxed max-w-xs">
                点击学习回复下方的「摘录到笔记」可一键沉淀核心概念与公式，或切换到「编辑」直接撰写。笔记会自动保存。
              </p>
            </div>
          )
        ) : (
          <textarea
            value={content}
            onChange={(e) => onChangeContent(e.target.value)}
            placeholder="使用 Markdown 记录学习笔记、核心概念与公式…（自动保存）"
            className="w-full h-full p-4 sm:p-5 bg-[#FAF8F5] text-[13.5px] leading-relaxed text-[#24221F] resize-none focus:outline-none"
          />
        )}
      </div>

      <div className="px-4 py-1.5 bg-[#F4F1EB]/70 border-t border-[#E6E0D6] text-[11px] text-[#8E887E] flex items-center justify-between shrink-0">
        <span>本地自动持久化保存</span>
        <span className="tabular-nums">{content.length.toLocaleString()} 字</span>
      </div>
    </aside>
  );
};
