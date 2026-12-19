import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderInput,
  FolderMinus,
  FolderOpen,
  LayoutGrid,
  Library,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Puzzle,
  Search,
  Settings,
  SquarePen,
  Trash2,
} from 'lucide-react';
import type { AuthSession, ChatSummary, ProjectSummary } from '../api';
import { groupChatsByDate } from '../utils/format';

export type ActiveWorkspaceView = 'chat' | 'project' | 'library' | 'study';

interface SidebarProps {
  open: boolean;
  mobileOpen: boolean;
  activeView: ActiveWorkspaceView;
  chats: ChatSummary[];
  activeChatId: string | null;
  loadingChats: boolean;
  projects: ProjectSummary[];
  activeProjectId: string | null;
  expandedProjectIds: Set<string>;
  projectChatsMap: Record<string, ChatSummary[]>;
  session: AuthSession;
  onCloseMobile: () => void;
  onToggleDesktop: () => void;
  onNewChat: () => void;
  onOpenLibrary: () => void;
  onOpenMemorySettings: () => void;
  onOpenPlugins: () => void;
  onOpenStudyNotebook: (projectId?: string | null) => void;
  onSelectChat: (chatId: string) => void;
  onOpenProject: (projectId: string) => void;
  onToggleProjectExpand: (projectId: string) => void;
  onCreateProject: (name: string) => Promise<void>;
  onMoveChatToProject: (chatId: string, folderId: string | null) => Promise<void>;
  onOpenSearch: () => void;
  onRenameChat: (chatId: string, newTitle: string) => Promise<void>;
  onTogglePinChat: (chatId: string) => Promise<void>;
  onDeleteChat: (chatId: string) => void;
  onOpenSettings: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  mobileOpen,
  activeView,
  chats,
  activeChatId,
  loadingChats,
  projects,
  activeProjectId,
  expandedProjectIds,
  projectChatsMap,
  session,
  onCloseMobile,
  onToggleDesktop,
  onNewChat,
  onOpenLibrary,
  onOpenMemorySettings,
  onOpenPlugins,
  onOpenStudyNotebook,
  onSelectChat,
  onOpenProject,
  onToggleProjectExpand,
  onCreateProject,
  onMoveChatToProject,
  onOpenSearch,
  onRenameChat,
  onTogglePinChat,
  onDeleteChat,
  onOpenSettings,
}) => {
  const [moreExpanded, setMoreExpanded] = useState(false);
  const [projectsSectionOpen, setProjectsSectionOpen] = useState(true);
  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [moveSubmenuChatId, setMoveSubmenuChatId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');

  const groups = useMemo(() => groupChatsByDate(chats), [chats]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, ProjectSummary[]>();
    const validIds = new Set(projects.map((p) => p.id));
    for (const p of projects) {
      const parentKey = p.parentId && validIds.has(p.parentId) ? p.parentId : null;
      const arr = map.get(parentKey) || [];
      arr.push(p);
      map.set(parentKey, arr);
    }
    return map;
  }, [projects]);

  const startRename = (chat: ChatSummary) => {
    setMenuChatId(null);
    setMoveSubmenuChatId(null);
    setRenamingId(chat.id);
    setRenameDraft(chat.title);
  };

  const commitRename = async () => {
    if (!renamingId) return;
    const targetId = renamingId;
    const nextTitle = renameDraft.trim();
    setRenamingId(null);
    if (nextTitle) {
      await onRenameChat(targetId, nextTitle);
    }
  };

  const handleCommitCreateProject = async () => {
    const name = newProjectName.trim();
    setCreatingProject(false);
    setNewProjectName('');
    if (name) {
      await onCreateProject(name);
    }
  };

  const renderChatRow = (chat: ChatSummary, indentPx = 0) => {
    const isActive = activeView === 'chat' && chat.id === activeChatId;
    const isRenaming = renamingId === chat.id;
    const isMenuOpen = menuChatId === chat.id;
    const isMoveOpen = moveSubmenuChatId === chat.id;
    const inProject = Boolean(chat.folderId);

    return (
      <div
        key={chat.id}
        className="relative group"
        style={indentPx ? { paddingLeft: indentPx } : undefined}
      >
        {isRenaming ? (
          <div className="flex items-center gap-1 px-2 py-1 rounded-xl bg-[#FFFFFF] border border-[#2D2A26]/40">
            <input
              type="text"
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitRename();
                if (e.key === 'Escape') setRenamingId(null);
              }}
              onBlur={() => void commitRename()}
              className="flex-1 min-w-0 text-xs text-[#24221F] bg-transparent focus:outline-none"
            />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                void commitRename();
              }}
              className="p-0.5 text-[#2E7D5B] cursor-pointer"
              aria-label="确认重命名"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div
            onClick={() => {
              onSelectChat(chat.id);
              onCloseMobile();
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[13px] transition-colors cursor-pointer ${
              isActive
                ? 'bg-[#E6E1D8]/85 text-[#24221F] font-medium'
                : 'text-[#24221F]/90 hover:bg-[#E6E1D8]/45'
            }`}
          >
            {chat.pinned && <Pin className="w-3 h-3 text-[#6E6961] shrink-0" />}
            <span className="flex-1 truncate">{chat.title}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMoveSubmenuChatId(null);
                setMenuChatId(isMenuOpen ? null : chat.id);
              }}
              aria-label="对话操作"
              className={`p-1 rounded-md text-[#6E6961] hover:text-[#24221F] hover:bg-[#DBD5CA] transition-opacity duration-150 cursor-pointer shrink-0 ${
                isMenuOpen
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
              }`}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Context dropdown */}
        {isMenuOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-2 top-8 z-30 w-36 py-1 bg-[#FFFFFF] border border-[#E6E1D8] rounded-xl shadow-[0_8px_24px_rgba(36,34,31,0.12)]"
          >
            {isMoveOpen ? (
              <div className="max-h-48 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => setMoveSubmenuChatId(null)}
                  className="w-full px-3 py-1.5 text-left text-[11px] font-medium text-[#6E6961] border-b border-[#EFECE6] hover:text-[#24221F] cursor-pointer"
                >
                  ← 选择目标项目
                </button>
                {projects.length === 0 ? (
                  <p className="px-3 py-2 text-[11px] text-[#6E6961]">暂无项目</p>
                ) : (
                  projects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setMenuChatId(null);
                        setMoveSubmenuChatId(null);
                        void onMoveChatToProject(chat.id, p.id);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer text-left"
                    >
                      <Folder className="w-3 h-3 text-[#6E6961] shrink-0" />
                      <span className="truncate">{p.name}</span>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuChatId(null);
                    void onTogglePinChat(chat.id);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                >
                  {chat.pinned ? (
                    <>
                      <PinOff className="w-3.5 h-3.5 text-[#6E6961]" />
                      <span>取消置顶</span>
                    </>
                  ) : (
                    <>
                      <Pin className="w-3.5 h-3.5 text-[#6E6961]" />
                      <span>置顶</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => startRename(chat)}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#6E6961]" />
                  <span>重命名</span>
                </button>
                {inProject ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuChatId(null);
                      void onMoveChatToProject(chat.id, null);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                  >
                    <FolderMinus className="w-3.5 h-3.5 text-[#6E6961]" />
                    <span>移出项目</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMoveSubmenuChatId(chat.id)}
                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
                  >
                    <FolderInput className="w-3.5 h-3.5 text-[#6E6961]" />
                    <span>移入项目</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuChatId(null);
                    onDeleteChat(chat.id);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[#C44536] hover:bg-[#C44536]/8 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderProjectNode = (project: ProjectSummary, depth = 0): React.ReactNode => {
    const isExpanded = expandedProjectIds.has(project.id);
    const isActiveHome = activeView === 'project' && activeProjectId === project.id;
    const isActiveStudy = activeView === 'study' && activeProjectId === project.id;
    const children = childrenByParent.get(project.id) || [];
    const folderChats = projectChatsMap[project.id] || [];
    const indentPx = depth * 12;

    return (
      <div key={project.id}>
        <div
          style={indentPx ? { paddingLeft: indentPx } : undefined}
          className={`group flex items-center gap-1 px-1.5 py-1.5 rounded-xl text-[13px] transition-colors cursor-pointer ${
            isActiveHome || isActiveStudy
              ? 'bg-[#E6E1D8]/85 text-[#24221F] font-medium'
              : 'text-[#24221F]/90 hover:bg-[#E6E1D8]/45'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleProjectExpand(project.id);
            }}
            aria-label={isExpanded ? '折叠项目' : '展开项目'}
            className="p-0.5 rounded text-[#6E6961] hover:text-[#24221F] shrink-0 cursor-pointer"
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenProject(project.id);
              onCloseMobile();
            }}
            className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer"
          >
            {isExpanded || isActiveHome ? (
              <FolderOpen className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
            ) : (
              <Folder className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
            )}
            <span className="truncate">{project.name}</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenStudyNotebook(project.id);
              onCloseMobile();
            }}
            title="以学习笔记本打开此项目"
            aria-label={`以学习笔记本打开 ${project.name}`}
            className="p-1 rounded-md text-[#6E6961] hover:text-[#24221F] hover:bg-[#DBD5CA] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
          </button>
        </div>

        {isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {children.map((child) => renderProjectNode(child, depth + 1))}
            {folderChats.map((c) => renderChatRow(c, indentPx + 18))}
          </div>
        )}
      </div>
    );
  };

  const rootProjects = childrenByParent.get(null) || [];

  const sidebarBody = (
    <div className="h-full w-[264px] bg-[#F2EFE9] border-r border-[#E6E1D8] flex flex-col select-none">
      {/* Minimal Top Header: QJchat + collapse on left, Search icon on right */}
      <div className="flex items-center justify-between px-3 h-14 shrink-0">
        <div className="flex items-center gap-1 min-w-0">
          <span className="text-[17px] font-semibold tracking-[-0.025em] text-[#24221F] px-1.5">
            QJchat
          </span>
          <button
            type="button"
            onClick={() => {
              if (mobileOpen) onCloseMobile();
              else onToggleDesktop();
            }}
            title="收起侧边栏 (Ctrl+B)"
            aria-label="收起侧边栏"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E1D8]/65 transition-colors cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onOpenSearch();
          }}
          title="全局搜索 (Ctrl+K)"
          aria-label="全局搜索"
          className="p-2 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E1D8]/65 transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4" />
        </button>
      </div>

      {/* Compact Vertical Primary Navigation */}
      <nav aria-label="主导航" className="px-2.5 pb-2 space-y-0.5 shrink-0">
        {/* New Chat (single direct click, no dropdown arrow) */}
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
            activeView === 'chat' && !activeChatId
              ? 'bg-[#E6E1D8]/80 text-[#24221F]'
              : 'text-[#24221F]/90 hover:bg-[#E6E1D8]/50'
          }`}
        >
          <SquarePen className="w-4 h-4 text-[#2D2A26] shrink-0" />
          <span>新聊天</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenLibrary();
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
            activeView === 'library'
              ? 'bg-[#E6E1D8]/85 text-[#24221F]'
              : 'text-[#24221F]/90 hover:bg-[#E6E1D8]/50'
          }`}
        >
          <Library className="w-4 h-4 text-[#6E6961] shrink-0" />
          <span>资料库</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenMemorySettings();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium text-[#24221F]/90 hover:bg-[#E6E1D8]/50 transition-colors cursor-pointer"
        >
          <Brain className="w-4 h-4 text-[#6E6961] shrink-0" />
          <span>记忆</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenPlugins();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium text-[#24221F]/90 hover:bg-[#E6E1D8]/50 transition-colors cursor-pointer"
        >
          <Puzzle className="w-4 h-4 text-[#6E6961] shrink-0" />
          <span>插件</span>
        </button>

        {/* More (Study Notebook + Work Mode) */}
        <div>
          <button
            type="button"
            onClick={() => setMoreExpanded((v) => !v)}
            aria-expanded={moreExpanded}
            className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-[13px] font-medium text-[#24221F]/90 hover:bg-[#E6E1D8]/50 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5">
              <LayoutGrid className="w-4 h-4 text-[#6E6961] shrink-0" />
              <span>更多</span>
            </span>
            <ChevronRight
              className={`w-3.5 h-3.5 text-[#6E6961] transition-transform duration-150 ${
                moreExpanded ? 'rotate-90' : ''
              }`}
            />
          </button>

          {moreExpanded && (
            <div className="mt-0.5 pl-4 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  onOpenStudyNotebook(activeProjectId);
                  onCloseMobile();
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-[13px] transition-colors cursor-pointer ${
                  activeView === 'study'
                    ? 'bg-[#E6E1D8]/85 text-[#24221F] font-medium'
                    : 'text-[#24221F]/85 hover:bg-[#E6E1D8]/45'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 text-[#6E6961] shrink-0" />
                <span>学习笔记本</span>
              </button>
            </div>
          )}
        </div>
      </nav>

      {/* Scrollable Projects + Recent Chats */}
      <div
        className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4 border-t border-[#E6E1D8]/60"
        onClick={() => {
          if (menuChatId) setMenuChatId(null);
          if (moveSubmenuChatId) setMoveSubmenuChatId(null);
        }}
      >
        {/* Collapsible Projects Section */}
        <div>
          <div className="flex items-center justify-between px-1.5 pb-1">
            <button
              type="button"
              onClick={() => setProjectsSectionOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6961] hover:text-[#24221F] cursor-pointer"
            >
              {projectsSectionOpen ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
              <span>项目</span>
            </button>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => {
                  setProjectsSectionOpen(true);
                  setCreatingProject(true);
                  setNewProjectName('');
                }}
                title="新建项目"
                aria-label="新建项目"
                className="p-1 rounded-md text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E1D8]/60 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {projectsSectionOpen && (
            <>
              {creatingProject && (
                <div className="mb-1.5 flex items-center gap-1 px-2 py-1 rounded-xl bg-[#FFFFFF] border border-[#2D2A26]/40">
                  <input
                    type="text"
                    autoFocus
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleCommitCreateProject();
                      if (e.key === 'Escape') {
                        setCreatingProject(false);
                        setNewProjectName('');
                      }
                    }}
                    onBlur={() => void handleCommitCreateProject()}
                    placeholder="输入项目名称…"
                    className="flex-1 min-w-0 text-xs text-[#24221F] bg-transparent focus:outline-none"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void handleCommitCreateProject();
                    }}
                    className="p-0.5 text-[#2E7D5B] cursor-pointer"
                    aria-label="确认创建项目"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {rootProjects.length === 0 && !creatingProject ? (
                <p className="px-2.5 py-1 text-[11px] text-[#8E887E]">暂无项目</p>
              ) : (
                <div className="space-y-0.5">
                  {rootProjects.map((p) => renderProjectNode(p, 0))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Recent Chat History grouped by date */}
        <div>
          <div className="px-2 pb-1 text-[11px] font-medium text-[#6E6961]">最近</div>
          {loadingChats && chats.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs text-[#6E6961]">正在加载历史对话…</div>
          ) : groups.length === 0 ? (
            <div className="px-2 py-4 text-center text-xs text-[#8E887E]">暂无历史对话</div>
          ) : (
            <div className="space-y-3">
              {groups.map((group) => (
                <div key={group.label}>
                  <div className="px-2.5 pb-0.5 text-[10px] font-medium text-[#8E887E]">
                    {group.label}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((chat) => renderChatRow(chat))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer: User & Settings */}
      <div className="p-2.5 border-t border-[#E6E1D8] shrink-0">
        <button
          type="button"
          onClick={() => {
            onCloseMobile();
            onOpenSettings();
          }}
          className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl hover:bg-[#E6E1D8]/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-full bg-[#2D2A26] text-[#FAF8F5] text-xs font-medium flex items-center justify-center shrink-0">
              {(session.user.name || session.user.email || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="text-left min-w-0">
              <p className="text-xs font-medium text-[#24221F] truncate">
                {session.user.name || '用户'}
              </p>
              <p className="text-[11px] text-[#6E6961] truncate">
                {session.user.email || (session.mode === 'apiKey' ? 'API Key' : '已连接')}
              </p>
            </div>
          </div>
          <Settings className="w-4 h-4 text-[#6E6961] shrink-0" />
        </button>
      </div>
    </div>
  );

  const drawerTouchRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const handleDrawerTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    drawerTouchRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const handleDrawerTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = drawerTouchRef.current;
    drawerTouchRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const dt = Date.now() - start.time;
    if (dt < 600 && dx <= -56 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      onCloseMobile();
    }
  };

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden md:block shrink-0 transition-[width] duration-200 ease-out overflow-hidden ${
          open ? 'w-[264px]' : 'w-0'
        }`}
      >
        {sidebarBody}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 md:hidden flex"
          onTouchStart={handleDrawerTouchStart}
          onTouchEnd={handleDrawerTouchEnd}
        >
          <div
            className="fixed inset-0 bg-[#24221F]/30 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div
            className="relative z-10 h-full max-w-[82vw] bg-[#F4F1EB] shadow-2xl box-border"
            style={{
              paddingTop: 'var(--qj-safe-top)',
              paddingBottom: 'var(--qj-safe-bottom)',
            }}
          >
            {sidebarBody}
          </div>
        </div>
      )}
    </>
  );
};
