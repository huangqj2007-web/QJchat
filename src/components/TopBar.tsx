import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Check,
  ChevronDown,
  Download,
  FileText,
  Ghost,
  GitBranch,
  Menu,
  MessageSquare,
  NotebookPen,
  PanelLeftOpen,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { ModelItem, ReasoningEffort } from '../api';

interface TopBarProps {
  sidebarOpen: boolean;
  models: ModelItem[];
  loadingModels: boolean;
  selectedModel: string;
  hideCustomAssistants?: boolean;
  reasoningEffort: ReasoningEffort;
  temporaryChat: boolean;
  hasMessages: boolean;
  showHomeModeSwitch: boolean;
  isWorkMode: boolean;
  isStudyView: boolean;
  notesOpen?: boolean;
  sideChatOpen?: boolean;
  canExport?: boolean;
  onExportMarkdown?: (includeReasoning: boolean) => void;
  onExportWord?: (includeReasoning: boolean) => void;
  onOpenSummary?: () => void;
  onOpenSideChat?: () => void;
  onSwitchChatMode?: (mode: 'chat' | 'work') => void;
  onNewWorkChat?: () => void;
  onToggleStudyNotes?: () => void;
  onToggleDesktopSidebar: () => void;
  onOpenMobileSidebar: () => void;
  onSelectModel: (modelId: string) => void;
  onRefreshModels: () => void;
  onChangeReasoningEffort: (effort: ReasoningEffort) => void;
  onToggleTemporaryChat: () => void;
  onNewChat: () => void;
}

interface EffortOption {
  value: ReasoningEffort;
  label: string;
  compactLabel: string;
  desktopLabel: string;
  description: string;
  apiTag?: string;
}

export const EFFORT_OPTIONS: readonly EffortOption[] = [
  {
    value: 'default',
    label: '默认',
    compactLabel: '默认',
    desktopLabel: '默认',
    description: '不传 reasoning_effort，交由模型默认',
  },
  {
    value: 'none',
    label: '关闭',
    compactLabel: '关闭',
    desktopLabel: '思考：关闭',
    description: '极速直出，不进行额外思考',
    apiTag: 'none',
  },
  {
    value: 'low',
    label: '低',
    compactLabel: '低',
    desktopLabel: '思考：低',
    description: '轻量思考，响应更快',
    apiTag: 'low',
  },
  {
    value: 'medium',
    label: '中',
    compactLabel: '中',
    desktopLabel: '思考：中',
    description: '均衡推理与速度',
    apiTag: 'medium',
  },
  {
    value: 'high',
    label: '高',
    compactLabel: '思考·高',
    desktopLabel: '思考：高',
    description: '深度思考，适合复杂问题',
    apiTag: 'high',
  },
  {
    value: 'xhigh',
    label: '极高',
    compactLabel: '极高',
    desktopLabel: '思考：极高',
    description: '极限深度推理',
    apiTag: 'xhigh',
  },
];

export const TopBar: React.FC<TopBarProps> = ({
  sidebarOpen,
  models,
  loadingModels,
  selectedModel,
  hideCustomAssistants = false,
  reasoningEffort,
  temporaryChat,
  hasMessages,
  showHomeModeSwitch,
  isWorkMode,
  isStudyView,
  notesOpen = false,
  sideChatOpen = false,
  canExport = false,
  onExportMarkdown,
  onExportWord,
  onOpenSummary,
  onOpenSideChat,
  onSwitchChatMode,
  onNewWorkChat,
  onToggleStudyNotes,
  onToggleDesktopSidebar,
  onOpenMobileSidebar,
  onSelectModel,
  onRefreshModels,
  onChangeReasoningEffort,
  onToggleTemporaryChat,
  onNewChat,
}) => {
  const [modelDropdownOpen, setModelDropdownOpen] = useState(false);
  const [effortDropdownOpen, setEffortDropdownOpen] = useState(false);
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);
  const [newPageDropdownOpen, setNewPageDropdownOpen] = useState(false);
  const [includeReasoningExport, setIncludeReasoningExport] = useState(false);
  const [modelFilter, setModelFilter] = useState('');
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const effortMenuRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const newPageMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setModelDropdownOpen(false);
      }
      if (effortMenuRef.current && !effortMenuRef.current.contains(e.target as Node)) {
        setEffortDropdownOpen(false);
      }
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportDropdownOpen(false);
      }
      if (newPageMenuRef.current && !newPageMenuRef.current.contains(e.target as Node)) {
        setNewPageDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelDropdownOpen(false);
        setEffortDropdownOpen(false);
        setExportDropdownOpen(false);
        setNewPageDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const currentModel = models.find((m) => m.id === selectedModel);
  const visibleModels = hideCustomAssistants
    ? models.filter((m) => !m.baseModelId || m.id === selectedModel)
    : models;
  const filteredModels = modelFilter.trim()
    ? visibleModels.filter(
        (m) =>
          m.name.toLowerCase().includes(modelFilter.toLowerCase()) ||
          m.id.toLowerCase().includes(modelFilter.toLowerCase()),
      )
    : visibleModels;
  const baseModels = filteredModels.filter((m) => !m.baseModelId);
  const customAssistants = filteredModels.filter((m) => Boolean(m.baseModelId));

  const currentEffort =
    EFFORT_OPTIONS.find((o) => o.value === reasoningEffort) || EFFORT_OPTIONS[0];
  const isDeepEffort = reasoningEffort === 'high' || reasoningEffort === 'xhigh';
  const isCustomEffort = reasoningEffort !== 'default';

  const effortButtonClass = isDeepEffort
    ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26] hover:bg-[#1E1C19]'
    : isCustomEffort
      ? 'bg-[#EFECE6] text-[#24221F] border-[#D8D2C7] hover:bg-[#E6E1D8]'
      : 'bg-[#FFFFFF] text-[#6E6961] border-[#E6E1D8] hover:text-[#24221F] hover:border-[#CFC8BC]';

  return (
    <header className="sticky top-0 z-20 h-14 px-2.5 sm:px-4 bg-[#FAF8F5]/90 backdrop-blur-md border-b border-[#E6E1D8]/70 flex md:grid md:grid-cols-[1fr_auto_1fr] items-center justify-between gap-2 shrink-0">
      {/* Left: Sidebar trigger + Model selector + compact mode badge */}
      <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-1 md:flex-none">
        {/* Mobile menu button */}
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="打开侧边栏"
          className="md:hidden p-2 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] transition-colors cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Desktop expand sidebar button when collapsed */}
        {!sidebarOpen && (
          <div className="hidden md:flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleDesktopSidebar}
              title="展开侧边栏"
              aria-label="展开侧边栏"
              className="p-2 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] transition-colors cursor-pointer"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onNewChat}
              title="新建对话 (Ctrl+Shift+O)"
              aria-label="新建对话"
              className="p-2 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Model Selector */}
        <div className="relative min-w-0 max-w-full" ref={modelMenuRef}>
          <button
            type="button"
            onClick={() => {
              setEffortDropdownOpen(false);
              setModelDropdownOpen((v) => !v);
              setModelFilter('');
            }}
            className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl hover:bg-[#EFECE6] text-[#24221F] transition-colors max-w-full sm:max-w-[300px] cursor-pointer"
          >
            <span className="text-sm font-semibold truncate">
              {currentModel?.name || selectedModel || (loadingModels ? '加载模型…' : '选择模型')}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
          </button>

          {modelDropdownOpen && (
            <div className="absolute left-0 top-11 z-30 w-[280px] sm:w-[320px] max-w-[calc(100vw-24px)] bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_12px_36px_rgba(36,34,31,0.12)] overflow-hidden">
              <div className="p-2.5 border-b border-[#E6E1D8] flex items-center gap-2">
                <input
                  type="text"
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  placeholder="搜索模型…"
                  autoFocus
                  className="flex-1 px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E6E1D8] rounded-lg text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26]"
                />
                <button
                  type="button"
                  onClick={onRefreshModels}
                  title="刷新模型列表"
                  className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingModels ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto py-1">
                {filteredModels.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-[#6E6961]">
                    {loadingModels ? '正在获取模型列表…' : '暂无可用模型'}
                  </div>
                ) : (
                  <>
                    {baseModels.length > 0 && (
                      <div>
                        <div className="px-3.5 pt-1.5 pb-1 text-[10px] font-medium text-[#6E6961] uppercase tracking-wide">
                          基础模型
                        </div>
                        {baseModels.map((model) => {
                          const active = model.id === selectedModel;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              onClick={() => {
                                onSelectModel(model.id);
                                setModelDropdownOpen(false);
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left hover:bg-[#F2EFE9] transition-colors cursor-pointer ${
                                active ? 'bg-[#FAF8F5]' : ''
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[#24221F] truncate">
                                  {model.name}
                                </p>
                                {model.name !== model.id && (
                                  <p className="text-[11px] font-mono text-[#6E6961] truncate">
                                    {model.id}
                                  </p>
                                )}
                              </div>
                              {active && <Check className="w-3.5 h-3.5 text-[#2D2A26] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {customAssistants.length > 0 && (
                      <div className={baseModels.length > 0 ? 'mt-1 pt-1 border-t border-[#EFECE6]' : ''}>
                        <div className="px-3.5 pt-1.5 pb-1 text-[10px] font-medium text-[#6E6961] uppercase tracking-wide">
                          自定义助手
                        </div>
                        {customAssistants.map((model) => {
                          const active = model.id === selectedModel;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              onClick={() => {
                                onSelectModel(model.id);
                                setModelDropdownOpen(false);
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-left hover:bg-[#F2EFE9] transition-colors cursor-pointer ${
                                active ? 'bg-[#FAF8F5]' : ''
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[#24221F] truncate">
                                  {model.name}
                                </p>
                                <p className="text-[11px] font-mono text-[#6E6961] truncate">
                                  基于 {model.baseModelId}
                                </p>
                              </div>
                              {active && <Check className="w-3.5 h-3.5 text-[#2D2A26] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Subtle mode indicator badge (only in active conversation or Study Notebook) */}
        {isStudyView ? (
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EFECE6] border border-[#E2DDD3] text-[11px] font-medium text-[#24221F] whitespace-nowrap shrink-0">
            <BookOpen className="w-3 h-3 text-[#6E6961]" />
            <span>学习笔记本</span>
          </span>
        ) : isWorkMode && hasMessages ? (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#EFECE6] border border-[#E2DDD3] text-[11px] font-medium text-[#6E6961] whitespace-nowrap shrink-0">
            工作
          </span>
        ) : null}
      </div>

      {/* Center: Blank home [ 聊天 | 工作 ] segmented pill switcher */}
      <div className="flex items-center justify-center shrink-0">
        {showHomeModeSwitch && onSwitchChatMode && (
          <div
            role="tablist"
            aria-label="切换对话模式"
            className="inline-flex items-center bg-[#EFECE6] border border-[#E2DDD3] rounded-full p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isWorkMode}
              onClick={() => onSwitchChatMode('chat')}
              className={`px-3 sm:px-3.5 py-1 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                !isWorkMode
                  ? 'bg-[#FFFFFF] text-[#24221F] shadow-2xs'
                  : 'text-[#6E6961] hover:text-[#24221F]'
              }`}
            >
              聊天
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isWorkMode}
              onClick={() => onSwitchChatMode('work')}
              className={`px-3 sm:px-3.5 py-1 rounded-full text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                isWorkMode
                  ? 'bg-[#FFFFFF] text-[#24221F] shadow-2xs'
                  : 'text-[#6E6961] hover:text-[#24221F]'
              }`}
            >
              工作
            </button>
          </div>
        )}
      </div>

      {/* Right: Context-aware actions */}
      <div className="flex items-center justify-end gap-1 sm:gap-1.5 shrink-0">

        {/* Study Notes toggle when in Study Notebook view */}
        {isStudyView && onToggleStudyNotes && (
          <button
            type="button"
            onClick={onToggleStudyNotes}
            title={notesOpen ? '收起学习笔记' : '打开学习笔记'}
            aria-label="学习笔记"
            className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              notesOpen
                ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26]'
                : 'bg-[#FFFFFF] text-[#6E6961] border-[#E6E1D8] hover:text-[#24221F] hover:border-[#CFC8BC]'
            }`}
          >
            <NotebookPen className="w-3.5 h-3.5 shrink-0" />
            <span>笔记</span>
          </button>
        )}
        <div className="relative" ref={effortMenuRef}>
          <button
            type="button"
            onClick={() => {
              setModelDropdownOpen(false);
              setEffortDropdownOpen((v) => !v);
            }}
            aria-haspopup="menu"
            aria-expanded={effortDropdownOpen}
            title={`思考强度：${currentEffort.label}（${currentEffort.description}）`}
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${effortButtonClass}`}
          >
            <Sparkles
              className={`w-3.5 h-3.5 shrink-0 ${
                isDeepEffort ? 'text-[#E6DFD3]' : isCustomEffort ? 'text-[#2D2A26]' : 'text-[#6E6961]'
              }`}
            />
            <span className="sm:hidden">{currentEffort.compactLabel}</span>
            <span className="hidden sm:inline">{currentEffort.desktopLabel}</span>
            <ChevronDown
              className={`w-3 h-3 shrink-0 transition-transform duration-150 ${
                effortDropdownOpen ? 'rotate-180' : ''
              } ${isDeepEffort ? 'text-[#D8D2C7]' : 'text-[#6E6961]'}`}
            />
          </button>

          {effortDropdownOpen && (
            <div
              role="menu"
              aria-label="选择思考强度"
              className="absolute right-0 top-11 z-30 w-[268px] max-w-[calc(100vw-24px)] bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_14px_38px_rgba(36,34,31,0.13)] overflow-hidden py-1.5 qj-popover-enter"
            >
              <div className="px-3.5 pt-1 pb-2 border-b border-[#EFECE6]">
                <p className="text-[11px] font-medium text-[#6E6961]">模型思考强度</p>
              </div>
              <div className="py-1">
                {EFFORT_OPTIONS.map((opt) => {
                  const active = reasoningEffort === opt.value;
                  const optIsDeep = opt.value === 'high' || opt.value === 'xhigh';
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onChangeReasoningEffort(opt.value);
                        setEffortDropdownOpen(false);
                      }}
                      className={`w-full flex items-start justify-between gap-2.5 px-3.5 py-2 text-left transition-colors cursor-pointer ${
                        active ? 'bg-[#F4F1EB]' : 'hover:bg-[#FAF8F5]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-xs font-medium ${
                              active ? 'text-[#24221F]' : 'text-[#24221F]/90'
                            }`}
                          >
                            {opt.label}
                          </span>
                          {opt.apiTag && (
                            <span
                              className={`text-[10px] font-mono px-1.5 py-0.5 rounded-md ${
                                optIsDeep
                                  ? 'bg-[#2D2A26]/10 text-[#2D2A26]'
                                  : 'bg-[#EFECE6] text-[#6E6961]'
                              }`}
                            >
                              {opt.apiTag}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#6E6961] mt-0.5 leading-snug">
                          {opt.description}
                        </p>
                      </div>
                      <span className="mt-0.5 w-4 h-4 flex items-center justify-center shrink-0">
                        {active && <Check className="w-3.5 h-3.5 text-[#2D2A26]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Context-aware: Summary + Side Chat / New Page (only when formal conversation has messages) */}
        {hasMessages && !temporaryChat && onOpenSummary && (
          <button
            type="button"
            onClick={() => {
              setModelDropdownOpen(false);
              setEffortDropdownOpen(false);
              setExportDropdownOpen(false);
              setNewPageDropdownOpen(false);
              onOpenSummary();
            }}
            title="生成当前对话的结构化摘要"
            aria-label="对话摘要"
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-full border border-[#E6E1D8] bg-[#FFFFFF] text-xs font-medium text-[#6E6961] hover:text-[#24221F] hover:border-[#CFC8BC] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">摘要</span>
          </button>
        )}

        {hasMessages && !temporaryChat && onOpenSideChat && (
          <div className="relative" ref={newPageMenuRef}>
            <div className="inline-flex items-center rounded-full border border-[#E6E1D8] bg-[#FFFFFF] overflow-hidden shrink-0">
              <button
                type="button"
                onClick={() => {
                  setNewPageDropdownOpen(false);
                  onOpenSideChat();
                }}
                title="在右侧分屏打开侧边会话（默认继承当前主线上下文）"
                aria-label="侧边会话"
                className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  sideChatOpen
                    ? 'bg-[#2D2A26] text-[#FAF8F5]'
                    : 'text-[#6E6961] hover:text-[#24221F] hover:bg-[#FAF8F5]'
                }`}
              >
                <PanelRightOpen className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">侧边会话</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setModelDropdownOpen(false);
                  setEffortDropdownOpen(false);
                  setExportDropdownOpen(false);
                  setNewPageDropdownOpen((v) => !v);
                }}
                title="侧边会话或新建主窗口页面"
                aria-label="新建页选项"
                className="px-1.5 py-1.5 border-l border-[#E6E1D8] text-[#6E6961] hover:text-[#24221F] hover:bg-[#FAF8F5] cursor-pointer"
              >
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>

            {newPageDropdownOpen && (
              <div className="absolute right-0 top-11 z-30 w-56 bg-[#FFFFFF] border border-[#E6E0D6] rounded-2xl shadow-[0_12px_34px_rgba(36,34,31,0.12)] py-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setNewPageDropdownOpen(false);
                    onOpenSideChat();
                  }}
                  className="w-full flex items-start gap-2.5 px-3.5 py-2 text-left hover:bg-[#F2EFE9] cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5 text-[#2D2A26] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium text-[#24221F]">侧边会话（推荐）</p>
                    <p className="text-[10px] text-[#6E6961] mt-0.5">
                      右侧分屏继承当前主线，不打断主线
                    </p>
                  </div>
                </button>
                <div className="my-1 border-t border-[#EFECE6]" />
                <button
                  type="button"
                  onClick={() => {
                    setNewPageDropdownOpen(false);
                    onNewChat();
                  }}
                  className="w-full flex items-center gap-2 px-3.5 py-2 text-left text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#6E6961]" />
                  <span>新建普通聊天</span>
                </button>
                {onNewWorkChat && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewPageDropdownOpen(false);
                      onNewWorkChat();
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-left text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                  >
                    <Briefcase className="w-3.5 h-3.5 text-[#6E6961]" />
                    <span>新建工作模式</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Export conversation dropdown */}
        {canExport && onExportMarkdown && onExportWord && (
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => {
                setModelDropdownOpen(false);
                setEffortDropdownOpen(false);
                setExportDropdownOpen((v) => !v);
              }}
              title="导出整篇对话"
              aria-label="导出对话"
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-full border border-[#E6E1D8] bg-[#FFFFFF] text-xs font-medium text-[#6E6961] hover:text-[#24221F] hover:border-[#CFC8BC] transition-colors cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">导出</span>
            </button>

            {exportDropdownOpen && (
              <div className="absolute right-0 top-11 z-30 w-56 bg-[#FFFFFF] border border-[#E6E0D6] rounded-2xl shadow-[0_12px_34px_rgba(36,34,31,0.12)] py-2 qj-popover-enter">
                <div className="px-3.5 pb-2 border-b border-[#EFECE6]">
                  <p className="text-[11px] font-medium text-[#6E6961]">导出整篇对话</p>
                </div>
                <label className="flex items-center gap-2 px-3.5 py-2 text-xs text-[#24221F] cursor-pointer hover:bg-[#FAF8F5]">
                  <input
                    type="checkbox"
                    checked={includeReasoningExport}
                    onChange={(e) => setIncludeReasoningExport(e.target.checked)}
                    className="accent-[#2D2A26]"
                  />
                  <span>包含思考过程</span>
                </label>
                <div className="pt-1 border-t border-[#EFECE6]">
                  <button
                    type="button"
                    onClick={() => {
                      setExportDropdownOpen(false);
                      onExportMarkdown(includeReasoningExport);
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-left text-xs text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#6E6961]" />
                    <span>导出 Markdown (.md)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportDropdownOpen(false);
                      onExportWord(includeReasoningExport);
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-left text-xs text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#2D2A26]" />
                    <span>导出 Word 文档 (.doc)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Temporary Chat toggle: visible ONLY on blank new page or while already in temporary chat */}
        {(!hasMessages || temporaryChat) && (
          <button
            type="button"
            onClick={onToggleTemporaryChat}
            title={
              temporaryChat
                ? '临时对话已开启：纯前端会话，不保存到历史记录'
                : '开启临时对话（不入库）'
            }
            aria-label="临时对话"
            className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
              temporaryChat
                ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26]'
                : 'bg-[#FFFFFF] text-[#6E6961] border-[#E6E1D8] hover:text-[#24221F] hover:border-[#CFC8BC]'
            }`}
          >
            <Ghost className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">临时对话</span>
          </button>
        )}

        {/* Side Chat icon on blank home page */}
        {showHomeModeSwitch && onOpenSideChat && (
          <button
            type="button"
            onClick={onOpenSideChat}
            title="打开右侧侧边会话"
            aria-label="侧边会话"
            className={`p-1.5 rounded-full border transition-colors cursor-pointer shrink-0 ${
              sideChatOpen
                ? 'bg-[#2D2A26] text-[#FAF8F5] border-[#2D2A26]'
                : 'bg-[#FFFFFF] text-[#6E6961] border-[#E6E1D8] hover:text-[#24221F] hover:border-[#CFC8BC]'
            }`}
          >
            <PanelRightOpen className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </header>
  );
};
