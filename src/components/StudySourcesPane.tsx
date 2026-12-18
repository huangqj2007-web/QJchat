import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Database,
  FileText,
  Folder,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { DocumentReadMode, KnowledgeItem, LibraryFileItem, ProjectResource, ProjectSummary } from '../api';
import { formatFileSize } from '../utils/format';

export interface StudySourceItem {
  key: string;
  id: string;
  type: 'file' | 'collection';
  name: string;
  size?: number;
  readMode: DocumentReadMode;
  fromProject?: boolean;
}

interface StudySourcesPaneProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  projects: ProjectSummary[];
  activeProjectId: string | null;
  onSelectProjectScope: (projectId: string | null) => void;
  projectResources: ProjectResource[];
  libraryFiles: LibraryFileItem[];
  knowledgeBases: KnowledgeItem[];
  selectedKeys: Set<string>;
  readModeMap: Record<string, DocumentReadMode>;
  onToggleSelect: (key: string) => void;
  onToggleReadMode: (key: string) => void;
  onPreviewFile: (fileId: string, name: string, size?: number) => void;
  onRefreshLibrary: () => Promise<void>;
  /** When true, fills container (mobile tab view). */
  embedded?: boolean;
}

export const StudySourcesPane: React.FC<StudySourcesPaneProps> = ({
  collapsed,
  onToggleCollapse,
  projects,
  activeProjectId,
  onSelectProjectScope,
  projectResources,
  libraryFiles,
  knowledgeBases,
  selectedKeys,
  readModeMap,
  onToggleSelect,
  onToggleReadMode,
  onPreviewFile,
  onRefreshLibrary,
  embedded = false,
}) => {
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const items = useMemo<StudySourceItem[]>(() => {
    const out: StudySourceItem[] = [];
    const seen = new Set<string>();

    const add = (
      id: string,
      type: 'file' | 'collection',
      name: string,
      size?: number,
      fromProject?: boolean,
      defaultMode: DocumentReadMode = 'retrieval',
    ) => {
      const key = `${type}:${id}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        key,
        id,
        type,
        name,
        size,
        readMode: readModeMap[key] || defaultMode,
        fromProject,
      });
    };

    for (const r of projectResources) {
      add(r.id, r.type, r.name, r.size, true, r.readMode || 'retrieval');
    }
    if (!activeProjectId) {
      for (const f of libraryFiles) {
        add(f.id, 'file', f.name, f.size, false, 'retrieval');
      }
      for (const kb of knowledgeBases) {
        add(kb.id, 'collection', kb.name, undefined, false, 'retrieval');
      }
    } else {
      // Also allow picking from global library below project resources
      for (const f of libraryFiles) {
        add(f.id, 'file', f.name, f.size, false, 'retrieval');
      }
      for (const kb of knowledgeBases) {
        add(kb.id, 'collection', kb.name, undefined, false, 'retrieval');
      }
    }
    return out;
  }, [activeProjectId, knowledgeBases, libraryFiles, projectResources, readModeMap]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((i) => i.name.toLowerCase().includes(q));
  }, [items, query]);

  if (!embedded && collapsed) {
    return (
      <div className="hidden md:flex flex-col items-center py-3 px-1 bg-[#F4F1EB] border-r border-[#E6E0D6] shrink-0">
        <button
          type="button"
          onClick={onToggleCollapse}
          title="展开学习来源"
          aria-label="展开学习来源"
          className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <span className="mt-3 text-[11px] text-[#6E6961] [writing-mode:vertical-rl] tracking-wider">
          学习来源 ({selectedKeys.size})
        </span>
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? 'flex-1 min-h-0 flex flex-col bg-[#F7F4EE]'
          : 'hidden md:flex flex-col w-[260px] lg:w-[280px] shrink-0 bg-[#F7F4EE] border-r border-[#E6E0D6] h-full min-h-0'
      }
    >
      <div className="px-3 py-2.5 border-b border-[#E6E0D6] space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#24221F]">
            <BookOpen className="w-3.5 h-3.5 text-[#2D2A26]" />
            <span>学习来源</span>
            <span className="text-[11px] font-normal text-[#6E6961] tabular-nums">
              已选 {selectedKeys.size}
            </span>
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onRefreshLibrary();
                } finally {
                  setRefreshing(false);
                }
              }}
              title="刷新资料列表"
              aria-label="刷新资料列表"
              className="p-1 rounded-md text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            {!embedded && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title="折叠学习来源"
                aria-label="折叠学习来源"
                className="p-1 rounded-md text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/70 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Scope switcher */}
        <select
          value={activeProjectId || ''}
          onChange={(e) => onSelectProjectScope(e.target.value || null)}
          aria-label="选择学习笔记本范围"
          className="w-full px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] text-xs text-[#24221F] focus:outline-none focus:border-[#2D2A26]"
        >
          <option value="">全局资料库</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              项目：{p.name}
            </option>
          ))}
        </select>

        {/* Quick filter */}
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-[#8E887E] absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选来源…"
            className="w-full pl-8 pr-2.5 py-1 text-xs bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26]"
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#8E887E] px-3">
            {query ? '无匹配资料' : '暂无可用资料，可在项目或资料库中上传'}
          </div>
        ) : (
          filtered.map((item) => {
            const checked = selectedKeys.has(item.key);
            return (
              <div
                key={item.key}
                className={`p-2 rounded-xl border text-xs transition-colors ${
                  checked
                    ? 'bg-[#FFFFFF] border-[#2D2A26]/35'
                    : 'bg-transparent border-transparent hover:bg-[#EFECE6]/70'
                }`}
              >
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleSelect(item.key)}
                    aria-label={`勾选来源 ${item.name}`}
                    className="mt-0.5 accent-[#2D2A26] cursor-pointer shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (item.type === 'file') {
                          onPreviewFile(item.id, item.name, item.size);
                        } else {
                          onToggleSelect(item.key);
                        }
                      }}
                      title={item.type === 'file' ? '点击预览并搜索原文' : item.name}
                      className="w-full flex items-center gap-1.5 text-left text-[#24221F] hover:underline underline-offset-2 cursor-pointer"
                    >
                      {item.type === 'collection' ? (
                        <Database className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                      )}
                      <span className="truncate font-medium">{item.name}</span>
                    </button>
                    <div className="mt-1 flex items-center justify-between gap-1.5 text-[10px] text-[#6E6961]">
                      <span className="inline-flex items-center gap-1 truncate">
                        {item.fromProject && (
                          <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded bg-[#EFECE6] text-[#6E6961]">
                            <Folder className="w-2.5 h-2.5" />
                            项目
                          </span>
                        )}
                        {typeof item.size === 'number' && item.size > 0 && (
                          <span>{formatFileSize(item.size)}</span>
                        )}
                        {item.type === 'collection' && <span>知识库</span>}
                      </span>
                      {item.type === 'file' && (
                        <button
                          type="button"
                          onClick={() => onToggleReadMode(item.key)}
                          title="切换检索模式或全文直读"
                          className={`px-1.5 py-0.5 rounded-md border text-[10px] shrink-0 cursor-pointer ${
                            item.readMode === 'full'
                              ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26]'
                              : 'bg-[#FAF8F5] text-[#6E6961] border-[#E6E0D6] hover:text-[#24221F]'
                          }`}
                        >
                          {item.readMode === 'full' ? '全文直读' : '检索'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
