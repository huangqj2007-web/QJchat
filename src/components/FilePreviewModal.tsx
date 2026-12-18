import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, FileText, Search, X } from 'lucide-react';
import type { FileAttachment } from '../api';
import { formatFileSize } from '../utils/format';

interface FilePreviewModalProps {
  file: FileAttachment | null;
  onClose: () => void;
}

const LARGE_FILE_CHAR_THRESHOLD = 30_000;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({ file, onClose }) => {
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setSearchQuery('');
    setCopied(false);
  }, [file?.localId, file?.fileId]);

  const text = file?.extractedText || '';
  const isEmpty = text.trim().length === 0;
  const isLarge = text.length >= LARGE_FILE_CHAR_THRESHOLD;
  const nonWhitespaceCount = useMemo(() => text.replace(/\s+/g, '').length, [text]);

  const { matchCount, highlightedNodes } = useMemo(() => {
    const q = searchQuery.trim();
    if (!q || !text) {
      return { matchCount: 0, highlightedNodes: text };
    }
    const re = new RegExp(`(${escapeRegExp(q)})`, 'gi');
    const parts = text.split(re);
    let count = 0;
    const nodes = parts.map((part, idx) => {
      if (idx % 2 === 1) {
        count += 1;
        return (
          <mark key={idx} className="bg-[#E6D39A] text-[#24221F] rounded-xs px-0.5">
            {part}
          </mark>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
    return { matchCount: count, highlightedNodes: nodes };
  }, [searchQuery, text]);

  if (!file) return null;

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/30 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_12px_40px_rgba(36,34,31,0.12)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-[#E6E1D8]">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-[#6E6961] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#24221F] truncate">{file.name}</h3>
              <p className="text-xs text-[#6E6961] tabular-nums">
                {file.size > 0 ? `${formatFileSize(file.size)} · ` : ''}
                {isEmpty
                  ? '提取字数 0'
                  : `约 ${nonWhitespaceCount.toLocaleString()} 字（共 ${text.length.toLocaleString()} 字符）`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isEmpty && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#2E7D5B]" />
                    <span className="text-[#2E7D5B]">已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">复制全文</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭预览"
              className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Keyword search bar */}
        {!isEmpty && file.status !== 'failed' && (
          <div className="px-4 sm:px-5 py-2.5 border-b border-[#EFECE6] bg-[#FAF8F5]/70 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="在提取出的正文中搜索关键词…"
              className="flex-1 min-w-0 bg-transparent text-xs text-[#24221F] placeholder:text-[#9D968C] focus:outline-none"
            />
            {searchQuery.trim() && (
              <>
                <span className="text-[11px] text-[#6E6961] tabular-nums shrink-0">
                  {matchCount > 0 ? `${matchCount} 处匹配` : '无匹配'}
                </span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-0.5 text-[#6E6961] hover:text-[#24221F] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {isLarge && file.status !== 'failed' && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#B07D2B]/10 border border-[#B07D2B]/25 text-xs text-[#8A5F1B] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#B07D2B] shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                该文档字数较多（约 {(nonWhitespaceCount / 10000).toFixed(1)} 万字）。日常提问建议使用「检索」模式以节省上下文并加快速度；仅在需要通篇精读时切换「全文直读」。
              </span>
            </div>
          )}

          {file.status === 'failed' ? (
            <div className="p-4 rounded-xl bg-[#C44536]/8 border border-[#C44536]/25 text-sm text-[#C44536] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">文件解析失败</p>
                <p className="text-xs mt-1 opacity-90">{file.error || '后端未能完成解析，请重新上传。'}</p>
              </div>
            </div>
          ) : isEmpty ? (
            <div className="p-4 rounded-xl bg-[#B07D2B]/10 border border-[#B07D2B]/30 text-sm text-[#8A5F1B] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[#B07D2B]" />
              <div>
                <p className="font-medium text-[#24221F]">未从该文件中提取到文本内容</p>
                <p className="text-xs mt-1 text-[#6E6961] leading-relaxed">
                  这通常意味着该 PDF 是纯图片扫描件、已加密，或后端尚未配置 OCR 解析。直接发送后，模型可能无法读取文件内容。
                </p>
              </div>
            </div>
          ) : (
            <pre className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[#24221F] font-mono bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl p-4">
              {highlightedNodes}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
