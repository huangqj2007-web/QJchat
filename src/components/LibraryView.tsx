import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Eye,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { KnowledgeItem, LibraryFileItem } from '../api';
import { formatFileSize } from '../utils/format';

interface LibraryViewProps {
  files: LibraryFileItem[];
  knowledgeBases: KnowledgeItem[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onPreviewFile: (file: LibraryFileItem) => void;
  onDeleteFile: (fileId: string) => Promise<void>;
  onAttachFileToChat: (file: LibraryFileItem) => void;
}

type FilterType = 'all' | 'pdf' | 'doc' | 'text' | 'knowledge';

function getFileCategory(file: LibraryFileItem): Exclude<FilterType, 'all' | 'knowledge'> {
  const lower = `${file.name} ${file.mimeType}`.toLowerCase();
  if (lower.includes('pdf')) return 'pdf';
  if (
    lower.includes('.doc') ||
    lower.includes('.xls') ||
    lower.includes('.ppt') ||
    lower.includes('wordprocessingml') ||
    lower.includes('spreadsheetml') ||
    lower.includes('presentationml')
  ) {
    return 'doc';
  }
  return 'text';
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  files,
  knowledgeBases,
  loading,
  onRefresh,
  onPreviewFile,
  onDeleteFile,
  onAttachFileToChat,
}) => {
  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();

  const filteredFiles = useMemo(() => {
    if (filterType === 'knowledge') return [];
    return files.filter((f) => {
      if (q && !f.name.toLowerCase().includes(q)) return false;
      if (filterType !== 'all' && getFileCategory(f) !== filterType) return false;
      return true;
    });
  }, [files, q, filterType]);

  const filteredKnowledge = useMemo(() => {
    if (filterType !== 'all' && filterType !== 'knowledge') return [];
    return knowledgeBases.filter((k) => {
      if (!q) return true;
      return k.name.toLowerCase().includes(q) || k.description.toLowerCase().includes(q);
    });
  }, [knowledgeBases, q, filterType]);

  const handleDelete = async (fileId: string) => {
    setDeletingId(fileId);
    try {
      await onDeleteFile(fileId);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const tabs: Array<{ value: FilterType; label: string }> = [
    { value: 'all', label: '全部' },
    { value: 'pdf', label: 'PDF' },
    { value: 'doc', label: 'Office' },
    { value: 'text', label: '文本/代码' },
    { value: 'knowledge', label: '知识库' },
  ];

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden">
      <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 pt-6 sm:pt-10 pb-12 space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#24221F]">
              资料库
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#6E6961]">
              统一查看 Open WebUI 中已上传的文档与知识库，支持预览解析文本或一键带入当前对话。
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            title="刷新资料库"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E1D8] hover:border-[#CFC8BC] text-xs font-medium text-[#24221F] shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>

        {/* Search + Type Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#6E6961] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="按文件名或知识库名称搜索…"
              className="w-full pl-9 pr-8 py-2 text-sm bg-[#FFFFFF] border border-[#E6E1D8] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#6E6961] hover:text-[#24221F] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0">
            {tabs.map((t) => {
              const active = filterType === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setFilterType(t.value)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2D2A26] text-[#FAF8F5]'
                      : 'bg-[#F2EFE9] text-[#6E6961] hover:text-[#24221F]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading && files.length === 0 && knowledgeBases.length === 0 ? (
          <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#6E6961]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>正在加载资料库…</span>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Knowledge Bases */}
            {filteredKnowledge.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-xs font-medium text-[#6E6961] px-1">
                  知识库（{filteredKnowledge.length}）
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {filteredKnowledge.map((kb) => (
                    <div
                      key={kb.id}
                      className="p-4 rounded-2xl bg-[#FFFFFF] border border-[#E6E1D8] flex items-start gap-3 min-w-0"
                    >
                      <div className="w-9 h-9 rounded-xl bg-[#F2EFE9] flex items-center justify-center shrink-0">
                        <BookOpen className="w-4 h-4 text-[#2D2A26]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#24221F] truncate">{kb.name}</p>
                        <p className="text-xs text-[#6E6961] mt-0.5 line-clamp-2">
                          {kb.description || '无描述'}
                        </p>
                        <p className="text-[11px] text-[#8E887E] mt-2 tabular-nums">
                          {kb.fileCount} 份文档 · 更新于 {formatDate(kb.updatedAt)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Uploaded Files */}
            {filterType !== 'knowledge' && (
              <section className="space-y-2.5">
                <h2 className="text-xs font-medium text-[#6E6961] px-1">
                  已上传文件（{filteredFiles.length}）
                </h2>
                {filteredFiles.length === 0 ? (
                  <div className="py-12 rounded-2xl border border-dashed border-[#E6E1D8] text-center text-xs text-[#6E6961]">
                    {q ? '没有匹配的文件' : '暂无已上传文件'}
                  </div>
                ) : (
                  <div className="bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl divide-y divide-[#EFECE6] overflow-hidden">
                    {filteredFiles.map((file) => {
                      const isConfirming = confirmDeleteId === file.id;
                      return (
                        <div
                          key={file.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3 hover:bg-[#FAF8F5] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onPreviewFile(file)}
                            className="flex items-center gap-3 min-w-0 text-left cursor-pointer flex-1"
                          >
                            <FileText className="w-4 h-4 text-[#6E6961] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-sm text-[#24221F] truncate">{file.name}</p>
                              <p className="text-[11px] text-[#6E6961] tabular-nums mt-0.5">
                                {formatFileSize(file.size)} · {formatDate(file.updatedAt)}
                              </p>
                            </div>
                          </button>

                          {isConfirming ? (
                            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                              <span className="text-xs text-[#C44536]">确认删除？</span>
                              <button
                                type="button"
                                disabled={deletingId === file.id}
                                onClick={() => void handleDelete(file.id)}
                                className="px-2.5 py-1 rounded-lg bg-[#C44536] text-white text-xs cursor-pointer"
                              >
                                删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded-lg text-xs text-[#6E6961] hover:bg-[#EFECE6] cursor-pointer"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                              <button
                                type="button"
                                onClick={() => onPreviewFile(file)}
                                title="预览提取文本"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>预览</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onAttachFileToChat(file)}
                                title="带入当前对话输入框"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F2EFE9] hover:bg-[#E6E1D8] text-[#24221F] cursor-pointer"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                <span>带入对话</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(file.id)}
                                title="删除文件"
                                aria-label="删除文件"
                                className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#C44536] hover:bg-[#C44536]/8 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {filteredKnowledge.length === 0 && filteredFiles.length === 0 && filterType === 'knowledge' && (
              <div className="py-12 rounded-2xl border border-dashed border-[#E6E1D8] text-center text-xs text-[#6E6961]">
                {q ? '没有匹配的知识库' : '暂无知识库'}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
