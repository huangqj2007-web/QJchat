import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Brain, Briefcase, Cloud, Ghost, Loader2, X } from 'lucide-react';
import {
  ApiError,
  createChat,
  createMemoryProvider,
  createProject,
  deleteChat,
  deleteLibraryFile,
  deleteProject,
  fetchModels,
  fetchSyncedPreferences,
  generateImages,
  getChat,
  getFileExtractedContent,
  getProject,
  imageUrlToDataUrl,
  isImageGenUnconfiguredError,
  isReasoningEffortUnsupportedError,
  listChats,
  listKnowledgeBases,
  listLibraryFiles,
  listProjectChats,
  listProjects,
  moveChatToProject,
  pollFileProcessing,
  registerSilentReloginHandler,
  renameChat,
  saveSyncedPreferences,
  setProjectExpanded,
  signInWithPassword,
  signOut,
  streamChatCompletion,
  subscribeBackendGatewayState,
  syncOfflineChatsToOpenWebUI,
  togglePinChat,
  updateChat,
  updateProject,
  uploadFileToBackend,
  verifySession,
  type AuthSession,
  type BackendGatewayState,
  type BackendProfile,
  type ChatMessage,
  type ChatSummary,
  type CitationItem,
  type FileAttachment,
  type ImageAttachment,
  type KnowledgeItem,
  type LibraryFileItem,
  type MemoryItem,
  type MessageVariant,
  type ModelItem,
  type ProjectDetail,
  type ProjectResource,
  type ProjectSummary,
  type ReasoningEffort,
  type TtsPreferences,
} from './api';
import { CanvasPanel, type CanvasState } from './components/CanvasPanel';
import { Composer, type ContextEstimate } from './components/Composer';
import { DesktopOnboarding } from './components/DesktopOnboarding';
import { FilePreviewModal } from './components/FilePreviewModal';
import { ImageLightboxModal } from './components/ImageLightboxModal';
import { LibraryView } from './components/LibraryView';
import { LoginView } from './components/LoginView';
import { MediaProvider, type CanvasOpenPayload } from './components/MediaContext';
import { MessageItem } from './components/MessageItem';
import { ProjectHomeView } from './components/ProjectHomeView';
import { SearchModal } from './components/SearchModal';
import { SettingsModal, type SettingsTab, type SyncStatus } from './components/SettingsModal';
import { Sidebar, type ActiveWorkspaceView } from './components/Sidebar';
import { SideChatPanel, type SideChatSession } from './components/SideChatPanel';
import { StudyNotesPanel } from './components/StudyNotesPanel';
import { StudySourcesPane } from './components/StudySourcesPane';
import { SummaryPopover } from './components/SummaryPopover';
import { ToolsManagerModal } from './components/ToolsManagerModal';
import { TopBar } from './components/TopBar';
import { exportChatAsMarkdown, exportChatAsWordDoc } from './utils/exportChat';
import { deriveChatTitle, estimateTokens, readFileAsDataUrl, uid } from './utils/format';
import {
  clearSavedCredentials,
  loadActiveProfileId,
  loadAllReasoningEfforts,
  loadAppZoom,
  loadAutoTriggerTools,
  loadBackendProfiles,
  loadBaseUrl,
  loadCustomInstructions,
  loadHideCustomAssistants,
  loadMemoryEnabled,
  loadModelReasoningEffort,
  loadSavedCredentials,
  loadSelectedModel,
  loadSession,
  loadShowCodeWhileGenerating,
  loadSidebarOpen,
  loadStudyNote,
  loadTools,
  loadTtsPrefs,
  saveActiveProfileId,
  saveAllReasoningEfforts,
  saveAppZoom,
  saveAutoTriggerTools,
  saveBackendProfiles,
  saveBaseUrl,
  saveCustomInstructions,
  saveHideCustomAssistants,
  saveMemoryEnabled,
  saveModelReasoningEffort,
  saveSelectedModel,
  saveSession,
  saveShowCodeWhileGenerating,
  saveSidebarOpen,
  saveStudyNote,
  saveTools,
  saveTtsPrefs,
} from './utils/storage';
import { loadPairResolver, resolveLatestTunnelUrl } from './utils/pairing';
import {
  getBackendStatus,
  getInstallPrefs,
  isTauriDesktop,
  restartBackend,
} from './utils/tauri';
import {
  AUTO_INTERACTIVE_HINT,
  DEFAULT_INTERACTIVE_PROMPT,
  DEFAULT_STUDY_PROMPT,
  DEFAULT_WORK_MODE_PROMPT,
  detectAutoImageIntent,
  type BranchTarget,
  type ChatMode,
  type ToolDefinition,
} from './utils/tools';

const STARTER_PROMPTS = [
  '帮我把这段需求拆解成可执行的技术方案',
  '用通俗的例子解释 Transformer 的注意力机制',
  '写一个带类型约束的 TypeScript 防抖函数',
  '帮我润色一段简洁专业的项目周报',
];

function buildComposedSystemPrompt(params: {
  chatMode: ChatMode;
  projectPrompt?: string;
  globalInstructions?: string;
  memoryEnabled: boolean;
  memories: MemoryItem[];
  temporaryChat: boolean;
  activeTools: ToolDefinition[];
  autoTriggerTools: boolean;
}): string {
  const sections: string[] = [];

  if (params.chatMode === 'work') {
    sections.push(DEFAULT_WORK_MODE_PROMPT);
  } else if (params.chatMode === 'study') {
    sections.push(DEFAULT_STUDY_PROMPT);
    sections.push(DEFAULT_INTERACTIVE_PROMPT);
  }

  if (params.projectPrompt && params.projectPrompt.trim()) {
    sections.push(`【项目专属指令】\n${params.projectPrompt.trim()}`);
  }
  if (params.globalInstructions && params.globalInstructions.trim()) {
    sections.push(`【全局自定义指令】\n${params.globalInstructions.trim()}`);
  }
  if (params.memoryEnabled && !params.temporaryChat && params.memories.length > 0) {
    const snippet = params.memories
      .slice(0, 20)
      .map((m) => `- ${m.content.replace(/\s+/g, ' ').trim()}`)
      .filter((line) => line.length > 2)
      .join('\n');
    if (snippet) {
      sections.push(`【已知用户记忆背景（仅供参考，若与当前指令冲突以当前指令为准）】\n${snippet}`);
    }
  }

  let hasExplicitInteractive = params.chatMode === 'study';
  for (const tool of params.activeTools) {
    if (params.chatMode === 'study' && (tool.kind === 'builtin-study' || tool.kind === 'builtin-interactive')) {
      continue;
    }
    if (tool.kind === 'builtin-interactive') {
      hasExplicitInteractive = true;
    }
    if (tool.systemPrompt && tool.systemPrompt.trim()) {
      sections.push(
        tool.isBuiltin
          ? tool.systemPrompt.trim()
          : `【已启用工具：${tool.name}】\n${tool.systemPrompt.trim()}`,
      );
    }
  }

  if (!hasExplicitInteractive && params.autoTriggerTools) {
    sections.push(AUTO_INTERACTIVE_HINT);
  }

  return sections.join('\n\n');
}

export const App: React.FC = () => {
  const [baseUrl, setBaseUrl] = useState<string>(() => loadBaseUrl());
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  const [checkingSession, setCheckingSession] = useState<boolean>(() =>
    Boolean(loadSession() || loadSavedCredentials(loadBaseUrl())),
  );
  const [gatewayState, setGatewayState] = useState<BackendGatewayState>({
    mode: 'openwebui',
    pendingSyncCount: 0,
  });
  const offlineSyncRunningRef = useRef(false);
  // Default to true (pure client mode) so first launch jumps straight to LoginView without flicker.
  // Only opens DesktopOnboarding when user explicitly checked "自动配置本地 Open WebUI 服务器" in the installer.
  const [desktopOnboarded, setDesktopOnboarded] = useState<boolean>(true);

  useEffect(() => {
    return subscribeBackendGatewayState(setGatewayState);
  }, []);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    try {
      if (localStorage.getItem('qjchat_desktop_onboarded_v1') || loadBaseUrl() || loadSession()) {
        return;
      }
    } catch {
      return;
    }
    let active = true;
    Promise.all([getBackendStatus(), getInstallPrefs()])
      .then(([status, prefs]) => {
        if (active && status.supported && prefs.autoSetupLocal) {
          setDesktopOnboarded(false);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Multi-backend profiles
  const [profiles, setProfiles] = useState<BackendProfile[]>(() => {
    const saved = loadBackendProfiles();
    if (saved.length > 0) return saved;
    const initial: BackendProfile = {
      id: 'default-local',
      name: loadBaseUrl() ? '默认服务' : '本地服务',
      baseUrl: loadBaseUrl(),
      session: loadSession(),
    };
    saveBackendProfiles([initial]);
    saveActiveProfileId(initial.id);
    return [initial];
  });
  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    const savedId = loadActiveProfileId();
    return savedId || 'default-local';
  });

  const [models, setModels] = useState<ModelItem[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [selectedModel, setSelectedModel] = useState<string>(() => loadSelectedModel());
  const [hideCustomAssistants, setHideCustomAssistants] = useState<boolean>(() =>
    loadHideCustomAssistants(),
  );
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(() =>
    loadModelReasoningEffort(loadSelectedModel()),
  );
  const [customInstructions, setCustomInstructions] = useState<string>(() =>
    loadCustomInstructions(),
  );

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => loadSidebarOpen());
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<ActiveWorkspaceView>('chat');

  // Chats
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [loadingChats, setLoadingChats] = useState(false);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeChatTitle, setActiveChatTitle] = useState<string>('新对话');
  const [activeChatFolderId, setActiveChatFolderId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingChatDetail, setLoadingChatDetail] = useState(false);
  const [temporaryChat, setTemporaryChat] = useState(false);

  // Projects (Open WebUI Folders)
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [expandedProjectIds, setExpandedProjectIds] = useState<Set<string>>(new Set());
  const [projectChatsMap, setProjectChatsMap] = useState<Record<string, ChatSummary[]>>({});
  const [loadingProjectChatsId, setLoadingProjectChatsId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectDetail, setActiveProjectDetail] = useState<ProjectDetail | null>(null);
  const [loadingProjectDetail, setLoadingProjectDetail] = useState(false);

  // Library (Files & Knowledge Bases)
  const [libraryFiles, setLibraryFiles] = useState<LibraryFileItem[]>([]);
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);

  // White-box Memory (abstracted behind MemoryProvider)
  const memoryProvider = useMemo(
    () => (session ? createMemoryProvider(baseUrl, session.token) : null),
    [baseUrl, session],
  );
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [loadingMemories, setLoadingMemories] = useState(false);
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(() => loadMemoryEnabled());
  const [quickMemoryDraft, setQuickMemoryDraft] = useState<string | null>(null);
  const [savingQuickMemory, setSavingQuickMemory] = useState(false);

  // Customizable Tools Registry & General UX settings
  const [tools, setTools] = useState<ToolDefinition[]>(() => loadTools());
  const [activeToolIds, setActiveToolIds] = useState<string[]>([]);
  const [toolsManagerOpen, setToolsManagerOpen] = useState(false);
  const [showCodeWhileGenerating, setShowCodeWhileGenerating] = useState<boolean>(() =>
    loadShowCodeWhileGenerating(),
  );
  const [autoTriggerTools, setAutoTriggerTools] = useState<boolean>(() => loadAutoTriggerTools());
  const [appZoom, setAppZoom] = useState<number>(() => loadAppZoom());
  const [ttsPrefs, setTtsPrefs] = useState<TtsPreferences>(() => loadTtsPrefs());
  const [zoomToastVisible, setZoomToastVisible] = useState(false);
  const zoomToastTimerRef = useRef<number | null>(null);

  // Cloud sync (user.settings.ui.qjchat)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const cloudHydratedRef = useRef<boolean>(false);
  const syncTimerRef = useRef<number | null>(null);

  const [generatingImageMessageId, setGeneratingImageMessageId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt?: string } | null>(null);

  // Composer
  const [input, setInput] = useState('');
  const [quotedText, setQuotedText] = useState<string | null>(null);
  const [pendingImages, setPendingImages] = useState<ImageAttachment[]>([]);
  const [pendingFiles, setPendingFiles] = useState<FileAttachment[]>([]);

  // Split-screen right pane (mutually exclusive: none | canvas | sidechat | notes)
  const [rightPane, setRightPane] = useState<'none' | 'canvas' | 'sidechat' | 'notes'>('none');
  const [canvas, setCanvas] = useState<CanvasState | null>(null);
  const [sideChat, setSideChat] = useState<SideChatSession | null>(null);
  const [chatMode, setChatMode] = useState<ChatMode>('chat');

  // Study Notebook state
  const [studySourcesCollapsed, setStudySourcesCollapsed] = useState(false);
  const [studyMobileTab, setStudyMobileTab] = useState<'chat' | 'sources' | 'notes'>('chat');
  const [studySelectedSourceKeys, setStudySelectedSourceKeys] = useState<Set<string>>(() => new Set());
  const [studyReadModeMap, setStudyReadModeMap] = useState<Record<string, 'retrieval' | 'full'>>({});
  const [studyNoteContent, setStudyNoteContent] = useState<string>('');

  // Summary popover & cache
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryCache, setSummaryCache] = useState<Record<string, string>>({});

  // Full-text search content cache (populated as chats are loaded/updated)
  const [chatContentCache, setChatContentCache] = useState<Record<string, string>>({});

  // 5-second undoable delete state
  const [pendingDelete, setPendingDelete] = useState<{
    chat: ChatSummary;
    folderId: string | null;
    timerId: number;
  } | null>(null);

  // Auto-start managed local Open WebUI backend on Tauri desktop when user previously chose local mode
  useEffect(() => {
    if (!isTauriDesktop() || !desktopOnboarded) return;
    try {
      if (localStorage.getItem('qjchat_desktop_mode_v1') !== 'local') return;
    } catch {
      return;
    }
    (async () => {
      try {
        const status = await getBackendStatus();
        if (status.supported && status.state === 'stopped') {
          await restartBackend();
        }
      } catch {
        // ignore; user can restart manually in Settings -> Connection
      }
    })();
  }, [desktopOnboarded]);

  // Auto-resolve latest Cloudflare tunnel URL on startup if paired with a Worker resolver
  useEffect(() => {
    const resolver = loadPairResolver();
    if (!resolver) return;
    let active = true;
    resolveLatestTunnelUrl(resolver)
      .then((resolved) => {
        if (!active || !resolved?.tunnelUrl) return;
        const nextUrl = resolved.tunnelUrl;
        setBaseUrl((prev) => {
          if (prev === nextUrl) return prev;
          saveBaseUrl(nextUrl);
          return nextUrl;
        });
        setProfiles((prev) => {
          const updated = prev.map((p) => (p.id === activeProfileId ? { ...p, baseUrl: nextUrl } : p));
          saveBackendProfiles(updated);
          return updated;
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeProfileId]);

  // ArrowUp quick edit last user message
  const [forceEditMessageId, setForceEditMessageId] = useState<string | null>(null);

  // Streaming
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [thinkingStartedAt, setThinkingStartedAt] = useState<number | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const fileAbortMapRef = useRef<Map<string, AbortController>>(new Map());

  // Modals & Toast
  const [previewFile, setPreviewFile] = useState<FileAttachment | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('general');
  const [searchOpen, setSearchOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const autoFollowRef = useRef<boolean>(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  // Mobile left-to-right swipe on the main view to slide open the history sidebar
  const mainSwipeRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const handleMainTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (typeof window === 'undefined' || window.innerWidth >= 768) return;
      if (
        mobileSidebarOpen ||
        rightPane !== 'none' ||
        settingsOpen ||
        searchOpen ||
        toolsManagerOpen ||
        Boolean(previewFile) ||
        e.touches.length !== 1
      ) {
        mainSwipeRef.current = null;
        return;
      }
      // Do not hijack horizontal swipes inside code blocks, tables, inputs, or scrollable strips
      let node = e.target as HTMLElement | null;
      while (node && node !== e.currentTarget) {
        const tag = node.tagName;
        if (tag === 'PRE' || tag === 'TABLE' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
          mainSwipeRef.current = null;
          return;
        }
        if (node.scrollWidth > node.clientWidth + 4) {
          const ox = window.getComputedStyle(node).overflowX;
          if (ox === 'auto' || ox === 'scroll') {
            mainSwipeRef.current = null;
            return;
          }
        }
        node = node.parentElement;
      }
      const t = e.touches[0];
      mainSwipeRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
    },
    [mobileSidebarOpen, rightPane, settingsOpen, searchOpen, toolsManagerOpen, previewFile],
  );

  const handleMainTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const start = mainSwipeRef.current;
    mainSwipeRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const dt = Date.now() - start.time;
    if (dt < 650 && dx >= 64 && dx > Math.abs(dy) * 1.6 && Math.abs(dy) < 90) {
      setMobileSidebarOpen(true);
    }
  }, []);

  const updateTtsPrefs = useCallback((next: TtsPreferences) => {
    setTtsPrefs(next);
    saveTtsPrefs(next);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  useEffect(() => {
    if (
      gatewayState.mode !== 'openwebui' ||
      gatewayState.pendingSyncCount <= 0 ||
      !session?.token ||
      !baseUrl ||
      offlineSyncRunningRef.current
    ) {
      return;
    }
    offlineSyncRunningRef.current = true;
    syncOfflineChatsToOpenWebUI(baseUrl, session.token)
      .then((res) => {
        if (res.synced > 0) {
          void listChats(baseUrl, session.token)
            .then((fresh) => setChats(fresh))
            .catch(() => {});
          showToast(`已将 ${res.synced} 条云端离线对话自动同步回本地 Open WebUI`);
        }
      })
      .catch(() => {})
      .finally(() => {
        offlineSyncRunningRef.current = false;
      });
  }, [gatewayState.mode, gatewayState.pendingSyncCount, session?.token, baseUrl, showToast]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth', force = false) => {
    if (!force && !autoFollowRef.current) return;
    if (force) {
      autoFollowRef.current = true;
      setShowScrollToBottom(false);
    }
    bottomAnchorRef.current?.scrollIntoView({ behavior, block: 'end' });
  }, []);

  const handleChatScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 72;
    autoFollowRef.current = nearBottom;
    setShowScrollToBottom(!nearBottom && messages.length > 0);
  }, [messages.length]);

  const updateAppZoom = useCallback((nextZoom: number) => {
    const clamped = Math.min(150, Math.max(80, Math.round(nextZoom)));
    setAppZoom(clamped);
    saveAppZoom(clamped);
    setZoomToastVisible(true);
    if (zoomToastTimerRef.current !== null) {
      window.clearTimeout(zoomToastTimerRef.current);
    }
    zoomToastTimerRef.current = window.setTimeout(() => {
      setZoomToastVisible(false);
    }, 2200);
  }, []);

  // Apply CSS zoom to root element and listen for Ctrl+Wheel / Ctrl+Plus / Ctrl+Minus / Ctrl+0
  useEffect(() => {
    (document.documentElement.style as unknown as { zoom?: string }).zoom =
      appZoom === 100 ? '' : `${appZoom}%`;
  }, [appZoom]);

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const step = e.deltaY < 0 ? 5 : -5;
        setAppZoom((prev) => {
          const next = Math.min(150, Math.max(80, Math.round(prev + step)));
          saveAppZoom(next);
          return next;
        });
        setZoomToastVisible(true);
        if (zoomToastTimerRef.current !== null) {
          window.clearTimeout(zoomToastTimerRef.current);
        }
        zoomToastTimerRef.current = window.setTimeout(() => {
          setZoomToastVisible(false);
        }, 2200);
      }
    };
    const onKeyDownZoom = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        setAppZoom((prev) => {
          const next = Math.min(150, Math.round(prev + 10));
          saveAppZoom(next);
          return next;
        });
        setZoomToastVisible(true);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setAppZoom((prev) => {
          const next = Math.max(80, Math.round(prev - 10));
          saveAppZoom(next);
          return next;
        });
        setZoomToastVisible(true);
      } else if (e.key === '0') {
        e.preventDefault();
        updateAppZoom(100);
        return;
      } else {
        return;
      }
      if (zoomToastTimerRef.current !== null) {
        window.clearTimeout(zoomToastTimerRef.current);
      }
      zoomToastTimerRef.current = window.setTimeout(() => {
        setZoomToastVisible(false);
      }, 2200);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDownZoom);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDownZoom);
    };
  }, [updateAppZoom]);

  // Verify saved session on startup, and silently auto-relogin if expired or missing
  useEffect(() => {
    const savedCreds = loadSavedCredentials(baseUrl);
    if (!session && !savedCreds) {
      setCheckingSession(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        if (session) {
          const verified = await verifySession(baseUrl, session.token, session.mode);
          if (!cancelled) {
            setSession(verified);
            saveSession(verified);
          }
          return;
        }
        if (savedCreds) {
          const autoSession = await signInWithPassword(baseUrl, savedCreds.email, savedCreds.password);
          if (!cancelled) {
            setSession(autoSession);
            saveSession(autoSession);
          }
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            if (savedCreds) {
              try {
                const refreshed = await signInWithPassword(
                  baseUrl,
                  savedCreds.email,
                  savedCreds.password,
                );
                if (!cancelled) {
                  setSession(refreshed);
                  saveSession(refreshed);
                  return;
                }
              } catch {
                // Silent auto-login failed; fall back to login screen
              }
            }
            saveSession(null);
            setSession(null);
          }
        }
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshModels = useCallback(async () => {
    if (!session) return;
    setLoadingModels(true);
    try {
      const list = await fetchModels(baseUrl, session.token);
      setModels(list);
      if (list.length > 0) {
        setSelectedModel((prev) => {
          const exists = list.some((m) => m.id === prev);
          const next = exists ? prev : list[0].id;
          saveSelectedModel(next);
          setReasoningEffort(loadModelReasoningEffort(next));
          return next;
        });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '获取模型列表失败');
    } finally {
      setLoadingModels(false);
    }
  }, [baseUrl, session, showToast]);

  const refreshChats = useCallback(async () => {
    if (!session) return;
    setLoadingChats(true);
    try {
      const list = await listChats(baseUrl, session.token);
      setChats(list);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载历史对话失败');
    } finally {
      setLoadingChats(false);
    }
  }, [baseUrl, session, showToast]);

  const loadChatsForProject = useCallback(
    async (projectId: string) => {
      if (!session) return;
      setLoadingProjectChatsId(projectId);
      try {
        const list = await listProjectChats(baseUrl, session.token, projectId);
        setProjectChatsMap((prev) => ({ ...prev, [projectId]: list }));
      } catch {
        // Keep existing cache
      } finally {
        setLoadingProjectChatsId((prev) => (prev === projectId ? null : prev));
      }
    },
    [baseUrl, session],
  );

  const refreshProjects = useCallback(async () => {
    if (!session) return;
    try {
      const list = await listProjects(baseUrl, session.token);
      setProjects(list);
      const initiallyExpanded = list.filter((p) => p.isExpanded).map((p) => p.id);
      setExpandedProjectIds((prev) => {
        if (prev.size > 0) return prev;
        return new Set(initiallyExpanded);
      });
      for (const pid of initiallyExpanded) {
        void loadChatsForProject(pid);
      }
    } catch {
      // Non-fatal if folders endpoint unavailable
    }
  }, [baseUrl, loadChatsForProject, session]);

  const loadProjectDetail = useCallback(
    async (projectId: string | null) => {
      if (!session || !projectId) {
        setActiveProjectDetail(null);
        return;
      }
      setLoadingProjectDetail(true);
      try {
        const detail = await getProject(baseUrl, session.token, projectId);
        setActiveProjectDetail(detail);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '加载项目详情失败');
      } finally {
        setLoadingProjectDetail(false);
      }
    },
    [baseUrl, session, showToast],
  );

  const refreshLibrary = useCallback(async () => {
    if (!session) return;
    setLoadingLibrary(true);
    try {
      const [filesRes, kbRes] = await Promise.all([
        listLibraryFiles(baseUrl, session.token).catch(() => [] as LibraryFileItem[]),
        listKnowledgeBases(baseUrl, session.token).catch(() => [] as KnowledgeItem[]),
      ]);
      setLibraryFiles(filesRes);
      setKnowledgeBases(kbRes);
    } finally {
      setLoadingLibrary(false);
    }
  }, [baseUrl, session]);

  const refreshMemories = useCallback(async () => {
    if (!memoryProvider) return;
    setLoadingMemories(true);
    try {
      const list = await memoryProvider.list();
      setMemories(list);
    } catch {
      // Non-fatal if memories disabled on backend
    } finally {
      setLoadingMemories(false);
    }
  }, [memoryProvider]);

  useEffect(() => {
    if (session && !checkingSession) {
      void refreshModels();
      void refreshChats();
      void refreshProjects();
      void refreshMemories();
    }
  }, [session, checkingSession, refreshModels, refreshChats, refreshProjects, refreshMemories]);

  // Register silent credential re-login so online <-> offline transitions on mobile never get stuck on 401
  useEffect(() => {
    registerSilentReloginHandler(async (targetBaseUrl) => {
      const saved = loadSavedCredentials(targetBaseUrl);
      if (!saved) return null;
      try {
        const refreshed = await signInWithPassword(targetBaseUrl, saved.email, saved.password);
        setSession(refreshed);
        saveSession(refreshed);
        return refreshed.token || null;
      } catch {
        return null;
      }
    });
    return () => {
      registerSilentReloginHandler(null);
    };
  }, []);

  // Auto-refresh models, chats, and memories whenever backend flips between openwebui <-> cloud-fallback
  const prevGatewayModeRef = useRef(gatewayState.mode);
  useEffect(() => {
    const prevMode = prevGatewayModeRef.current;
    prevGatewayModeRef.current = gatewayState.mode;
    if (prevMode === gatewayState.mode || !session || checkingSession) return;
    void refreshModels();
    void refreshChats();
    void refreshMemories();
    if (gatewayState.mode === 'openwebui') {
      void refreshProjects();
      showToast('本地电脑已恢复在线，已切回本地 Open WebUI');
    } else {
      showToast('已自动切换至云端离线模式');
    }
  }, [
    gatewayState.mode,
    session,
    checkingSession,
    refreshModels,
    refreshChats,
    refreshMemories,
    refreshProjects,
    showToast,
  ]);

  // Re-check backend mode & session when returning to foreground on mobile
  const lastForegroundCheckRef = useRef<number>(Date.now());
  useEffect(() => {
    if (!session || checkingSession) return;
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastForegroundCheckRef.current < 30_000) return;
      lastForegroundCheckRef.current = now;
      void verifySession(baseUrl, session.token, session.mode).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [baseUrl, session, checkingSession]);

  // Pull cloud preferences under user.settings.ui.qjchat when session is ready
  useEffect(() => {
    if (!session || checkingSession) {
      cloudHydratedRef.current = false;
      setSyncStatus('idle');
      return;
    }
    let cancelled = false;
    (async () => {
      setSyncStatus('syncing');
      try {
        const cloud = await fetchSyncedPreferences(baseUrl, session.token);
        if (cancelled) return;
        if (cloud) {
          if (Array.isArray(cloud.tools) && cloud.tools.length > 0) {
            setTools(cloud.tools);
            saveTools(cloud.tools);
          }
          if (cloud.reasoningEffortByModel && typeof cloud.reasoningEffortByModel === 'object') {
            saveAllReasoningEfforts(cloud.reasoningEffortByModel);
            const curModel = loadSelectedModel();
            if (curModel && cloud.reasoningEffortByModel[curModel]) {
              setReasoningEffort(cloud.reasoningEffortByModel[curModel]);
            }
          }
          if (typeof cloud.appZoom === 'number' && Number.isFinite(cloud.appZoom)) {
            const clamped = Math.min(150, Math.max(80, Math.round(cloud.appZoom)));
            setAppZoom(clamped);
            saveAppZoom(clamped);
          }
          if (typeof cloud.autoTriggerTools === 'boolean') {
            setAutoTriggerTools(cloud.autoTriggerTools);
            saveAutoTriggerTools(cloud.autoTriggerTools);
          }
          if (typeof cloud.showCodeWhileGenerating === 'boolean') {
            setShowCodeWhileGenerating(cloud.showCodeWhileGenerating);
            saveShowCodeWhileGenerating(cloud.showCodeWhileGenerating);
          }
          if (typeof cloud.hideCustomAssistants === 'boolean') {
            setHideCustomAssistants(cloud.hideCustomAssistants);
            saveHideCustomAssistants(cloud.hideCustomAssistants);
          }
          if (cloud.tts && typeof cloud.tts === 'object') {
            const engine =
              cloud.tts.engine === 'backend' || cloud.tts.engine === 'browser'
                ? cloud.tts.engine
                : 'auto';
            const voice =
              typeof cloud.tts.voice === 'string' && cloud.tts.voice.trim()
                ? cloud.tts.voice.trim()
                : 'zh-CN-XiaoxiaoNeural';
            const rate =
              typeof cloud.tts.rate === 'number' && Number.isFinite(cloud.tts.rate)
                ? Math.min(1.5, Math.max(0.8, Number(cloud.tts.rate.toFixed(1))))
                : 1.0;
            const mergedTts: TtsPreferences = { engine, voice, rate };
            setTtsPrefs(mergedTts);
            saveTtsPrefs(mergedTts);
          }
          setLastSyncedAt(cloud.updatedAt || Date.now());
        }
        cloudHydratedRef.current = true;
        setSyncStatus('synced');
      } catch {
        if (!cancelled) {
          cloudHydratedRef.current = true;
          setSyncStatus('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, checkingSession, baseUrl]);

  const pushPreferencesToCloud = useCallback(async () => {
    if (!session) return;
    setSyncStatus('syncing');
    try {
      await saveSyncedPreferences(baseUrl, session.token, {
        version: 1,
        updatedAt: Date.now(),
        tools,
        reasoningEffortByModel: loadAllReasoningEfforts(),
        appZoom,
        autoTriggerTools,
        showCodeWhileGenerating,
        hideCustomAssistants,
        tts: ttsPrefs,
      });
      setLastSyncedAt(Date.now());
      setSyncStatus('synced');
    } catch {
      setSyncStatus('error');
    }
  }, [
    appZoom,
    autoTriggerTools,
    baseUrl,
    hideCustomAssistants,
    session,
    showCodeWhileGenerating,
    tools,
    ttsPrefs,
  ]);

  // Debounced auto-sync whenever synced preferences change after initial hydration
  useEffect(() => {
    if (!session || checkingSession || !cloudHydratedRef.current) return;
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      void pushPreferencesToCloud();
    }, 900);
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, [
    tools,
    reasoningEffort,
    appZoom,
    autoTriggerTools,
    showCodeWhileGenerating,
    hideCustomAssistants,
    ttsPrefs,
    session,
    checkingSession,
    pushPreferencesToCloud,
  ]);

  const handleNewChat = useCallback(() => {
    streamAbortRef.current?.abort();
    setStreamingMessageId(null);
    setThinkingStartedAt(null);
    setActiveView('chat');
    setActiveChatId(null);
    setActiveChatTitle('新对话');
    setActiveChatFolderId(null);
    setActiveProjectId(null);
    setActiveProjectDetail(null);
    setChatMode('chat');
    setSummaryOpen(false);
    setMessages([]);
    setInput('');
    setPendingImages([]);
    setPendingFiles([]);
  }, []);

  const handleNewWorkChat = useCallback(() => {
    streamAbortRef.current?.abort();
    setStreamingMessageId(null);
    setThinkingStartedAt(null);
    setTemporaryChat(false);
    setActiveView('chat');
    setActiveChatId(null);
    setActiveChatTitle('工作任务');
    setActiveChatFolderId(null);
    setActiveProjectId(null);
    setActiveProjectDetail(null);
    setChatMode('work');
    setSummaryOpen(false);
    setMessages([]);
    setInput('');
    setPendingImages([]);
    setPendingFiles([]);
  }, []);

  const openRightPane = useCallback((pane: 'none' | 'canvas' | 'sidechat' | 'notes') => {
    setRightPane(pane);
    if (pane !== 'none' && typeof window !== 'undefined' && window.innerWidth < 1280) {
      setSidebarOpen(false);
    }
  }, []);

  // Load persisted study note when switching Study Notebook project scope
  const studyNoteScope = activeProjectId ? `project:${activeProjectId}` : 'global';
  useEffect(() => {
    setStudyNoteContent(loadStudyNote(studyNoteScope));
  }, [studyNoteScope]);

  // Global keyboard shortcuts: Ctrl+K (Search), Ctrl+Shift+O (New Chat), Ctrl+B (Sidebar), Esc
  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setTemporaryChat(false);
        handleNewChat();
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => {
          saveSidebarOpen(!v);
          return !v;
        });
      } else if (e.key === 'Escape') {
        if (streamingMessageId) {
          streamAbortRef.current?.abort();
        } else if (lightboxImage) {
          setLightboxImage(null);
        } else if (previewFile) {
          setPreviewFile(null);
        } else if (quickMemoryDraft !== null) {
          setQuickMemoryDraft(null);
        } else if (toolsManagerOpen) {
          setToolsManagerOpen(false);
        } else if (summaryOpen) {
          setSummaryOpen(false);
        } else if (searchOpen) {
          setSearchOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (rightPane !== 'none') {
          setRightPane('none');
          if (rightPane === 'canvas') setCanvas(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    session,
    handleNewChat,
    streamingMessageId,
    lightboxImage,
    previewFile,
    quickMemoryDraft,
    toolsManagerOpen,
    summaryOpen,
    searchOpen,
    settingsOpen,
    rightPane,
  ]);

  const handleLoginSuccess = (newSession: AuthSession, newBaseUrl: string) => {
    setBaseUrl(newBaseUrl);
    saveBaseUrl(newBaseUrl);
    setSession(newSession);
    saveSession(newSession);
    setProfiles((prev) => {
      const next = prev.map((p) =>
        p.id === activeProfileId ? { ...p, baseUrl: newBaseUrl, session: newSession } : p,
      );
      saveBackendProfiles(next);
      return next;
    });
    setCheckingSession(false);
  };

  const handleAddProfile = async (name: string, url: string, apiKey?: string) => {
    const cleanedUrl = url.trim().replace(/\/+$/, '');
    let profileSession: AuthSession | null = null;
    if (apiKey) {
      try {
        profileSession = await verifySession(cleanedUrl, apiKey, 'apiKey');
      } catch (err) {
        showToast(err instanceof Error ? `API Key 验证失败：${err.message}` : 'API Key 验证失败');
        return;
      }
    }
    const created: BackendProfile = {
      id: uid('prof'),
      name,
      baseUrl: cleanedUrl,
      session: profileSession,
    };
    setProfiles((prev) => {
      const next = [...prev, created];
      saveBackendProfiles(next);
      return next;
    });
    showToast(`已保存配置档「${name}」`);
  };

  const handleSwitchProfile = (profileId: string) => {
    const target = profiles.find((p) => p.id === profileId);
    if (!target) return;
    streamAbortRef.current?.abort();
    setActiveProfileId(target.id);
    saveActiveProfileId(target.id);
    setBaseUrl(target.baseUrl);
    saveBaseUrl(target.baseUrl);
    setSession(target.session);
    saveSession(target.session);
    setChats([]);
    setProjects([]);
    setProjectChatsMap({});
    setLibraryFiles([]);
    setKnowledgeBases([]);
    setMemories([]);
    setModels([]);
    setMessages([]);
    setActiveChatId(null);
    setActiveProjectId(null);
    setActiveProjectDetail(null);
    setActiveView('chat');
    setSettingsOpen(false);
    showToast(
      target.session
        ? `已切换到「${target.name}」`
        : `已切换到「${target.name}」，请登录该节点`,
    );
  };

  const handleDeleteProfile = (profileId: string) => {
    if (profiles.length <= 1) return;
    const next = profiles.filter((p) => p.id !== profileId);
    setProfiles(next);
    saveBackendProfiles(next);
    if (activeProfileId === profileId && next[0]) {
      handleSwitchProfile(next[0].id);
    }
    showToast('配置档已删除');
  };

  const handleLogout = async () => {
    if (session) {
      await signOut(baseUrl, session.token);
    }
    streamAbortRef.current?.abort();
    clearSavedCredentials();
    saveSession(null);
    setSession(null);
    setProfiles((prev) => {
      const next = prev.map((p) => (p.id === activeProfileId ? { ...p, session: null } : p));
      saveBackendProfiles(next);
      return next;
    });
    setChats([]);
    setProjects([]);
    setProjectChatsMap({});
    setLibraryFiles([]);
    setKnowledgeBases([]);
    setMemories([]);
    setModels([]);
    setMessages([]);
    setActiveChatId(null);
    setActiveProjectId(null);
    setActiveProjectDetail(null);
    setActiveView('chat');
    setSettingsOpen(false);
  };

  const handleOpenProject = useCallback(
    (projectId: string) => {
      streamAbortRef.current?.abort();
      setStreamingMessageId(null);
      setThinkingStartedAt(null);
      setTemporaryChat(false);
      setActiveView('project');
      setActiveProjectId(projectId);
      setActiveChatId(null);
      setActiveChatFolderId(projectId);
      setMessages([]);
      setInput('');
      setPendingImages([]);
      setPendingFiles([]);
      void loadProjectDetail(projectId);
      void loadChatsForProject(projectId);
    },
    [loadChatsForProject, loadProjectDetail],
  );

  const handleToggleProjectExpand = (projectId: string) => {
    setExpandedProjectIds((prev) => {
      const next = new Set(prev);
      const willExpand = !next.has(projectId);
      if (willExpand) {
        next.add(projectId);
        void loadChatsForProject(projectId);
      } else {
        next.delete(projectId);
      }
      if (session) {
        void setProjectExpanded(baseUrl, session.token, projectId, willExpand);
      }
      return next;
    });
  };

  const handleCreateProject = async (name: string) => {
    if (!session) return;
    try {
      const created = await createProject(baseUrl, session.token, name);
      setProjects((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
      );
      showToast(`已创建项目「${created.name}」`);
      handleOpenProject(created.id);
    } catch (err) {
      showToast(err instanceof Error ? `创建项目失败：${err.message}` : '创建项目失败');
    }
  };

  const handleRenameProject = async (projectId: string, newName: string) => {
    if (!session) return;
    try {
      const updated = await updateProject(baseUrl, session.token, projectId, { name: newName });
      setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, name: updated.name } : p)));
      setActiveProjectDetail((prev) => (prev && prev.id === projectId ? updated : prev));
      showToast('项目已重命名');
    } catch (err) {
      showToast(err instanceof Error ? `重命名失败：${err.message}` : '重命名失败');
    }
  };

  const handleSaveProjectInstructions = async (projectId: string, systemPrompt: string) => {
    if (!session) return;
    try {
      const updated = await updateProject(baseUrl, session.token, projectId, {
        systemPrompt,
        _rawData: activeProjectDetail?.id === projectId ? activeProjectDetail._rawData : undefined,
      });
      setActiveProjectDetail((prev) => (prev && prev.id === projectId ? updated : prev));
      showToast('项目指令已保存');
    } catch (err) {
      showToast(err instanceof Error ? `保存失败：${err.message}` : '保存失败');
    }
  };

  const handleSaveProjectResources = async (projectId: string, resources: ProjectResource[]) => {
    if (!session) return;
    try {
      const updated = await updateProject(baseUrl, session.token, projectId, {
        resources,
        _rawData: activeProjectDetail?.id === projectId ? activeProjectDetail._rawData : undefined,
      });
      setActiveProjectDetail((prev) => (prev && prev.id === projectId ? updated : prev));
    } catch (err) {
      showToast(err instanceof Error ? `更新资料失败：${err.message}` : '更新资料失败');
    }
  };

  const handleDeleteProject = async (projectId: string, deleteContents: boolean) => {
    if (!session) return;
    try {
      await deleteProject(baseUrl, session.token, projectId, deleteContents);
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
      setProjectChatsMap((prev) => {
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      if (activeProjectId === projectId || activeChatFolderId === projectId) {
        handleNewChat();
      }
      if (!deleteContents) {
        void refreshChats();
      }
      showToast('项目已删除');
    } catch (err) {
      showToast(err instanceof Error ? `删除项目失败：${err.message}` : '删除项目失败');
    }
  };

  const handleMoveChatToProject = async (chatId: string, targetFolderId: string | null) => {
    if (!session) return;
    try {
      await moveChatToProject(baseUrl, session.token, chatId, targetFolderId);
      // Remove from old project caches and root list cleanly, then refresh affected lists
      setProjectChatsMap((prev) => {
        const next: Record<string, ChatSummary[]> = {};
        for (const [k, v] of Object.entries(prev)) {
          next[k] = v.filter((c) => c.id !== chatId);
        }
        return next;
      });
      if (targetFolderId) {
        setChats((prev) => prev.filter((c) => c.id !== chatId));
        setExpandedProjectIds((prev) => new Set(prev).add(targetFolderId));
        void loadChatsForProject(targetFolderId);
        const proj = projects.find((p) => p.id === targetFolderId);
        showToast(proj ? `已移入项目「${proj.name}」` : '已移入项目');
      } else {
        void refreshChats();
        showToast('已移出项目');
      }

      if (activeChatId === chatId) {
        setActiveChatFolderId(targetFolderId);
        setActiveProjectId(targetFolderId);
        void loadProjectDetail(targetFolderId);
      }
    } catch (err) {
      showToast(err instanceof Error ? `移动对话失败：${err.message}` : '移动对话失败');
    }
  };

  const handleOpenLibrary = () => {
    setActiveView('library');
    void refreshLibrary();
  };

  const handlePreviewRemoteFile = async (fileId: string, name: string, size = 0) => {
    if (!session) return;
    setPreviewFile({
      localId: fileId,
      fileId,
      name,
      size,
      mimeType: '',
      status: 'ready',
      extractedText: '正在加载提取文本…',
    });
    const text = await getFileExtractedContent(baseUrl, session.token, fileId);
    setPreviewFile({
      localId: fileId,
      fileId,
      name,
      size,
      mimeType: '',
      status: 'ready',
      extractedText: text,
      isEmptyText: text.trim().length === 0,
    });
  };

  const handleAttachLibraryFileToChat = async (file: LibraryFileItem) => {
    if (!session) return;
    const text = await getFileExtractedContent(baseUrl, session.token, file.id);
    const chip: FileAttachment = {
      localId: uid('lib'),
      fileId: file.id,
      name: file.name,
      size: file.size,
      mimeType: file.mimeType,
      status: 'ready',
      extractedText: text,
      isEmptyText: text.trim().length === 0,
    };
    setPendingFiles((prev) => {
      if (prev.some((f) => f.fileId === file.id)) return prev;
      return [...prev, chip];
    });
    setActiveView('chat');
    showToast(`已将「${file.name}」带入输入框`);
  };

  const handleDeleteLibraryFile = async (fileId: string) => {
    if (!session) return;
    try {
      await deleteLibraryFile(baseUrl, session.token, fileId);
      setLibraryFiles((prev) => prev.filter((f) => f.id !== fileId));
      showToast('文件已删除');
    } catch (err) {
      showToast(err instanceof Error ? `删除失败：${err.message}` : '删除失败');
    }
  };

  // Memory CRUD via MemoryProvider
  const handleAddMemory = async (content: string) => {
    if (!memoryProvider) return;
    try {
      const created = await memoryProvider.add(content);
      setMemories((prev) => [created, ...prev]);
      showToast('已保存到记忆');
    } catch (err) {
      showToast(err instanceof Error ? `保存记忆失败：${err.message}` : '保存记忆失败');
    }
  };

  const handleUpdateMemory = async (id: string, content: string) => {
    if (!memoryProvider) return;
    try {
      const updated = await memoryProvider.update(id, content);
      setMemories((prev) => prev.map((m) => (m.id === id ? updated : m)));
      showToast('记忆已更新');
    } catch (err) {
      showToast(err instanceof Error ? `更新记忆失败：${err.message}` : '更新记忆失败');
    }
  };

  const handleDeleteMemory = async (id: string) => {
    if (!memoryProvider) return;
    try {
      await memoryProvider.remove(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
      showToast('记忆已删除');
    } catch (err) {
      showToast(err instanceof Error ? `删除记忆失败：${err.message}` : '删除记忆失败');
    }
  };

  const handleSelectChat = async (chatId: string) => {
    if (!session) return;
    streamAbortRef.current?.abort();
    setStreamingMessageId(null);
    setThinkingStartedAt(null);
    setTemporaryChat(false);
    setActiveView('chat');
    setChatMode('chat');
    setSummaryOpen(false);
    setActiveChatId(chatId);
    setLoadingChatDetail(true);
    try {
      const detail = await getChat(baseUrl, session.token, chatId);
      setActiveChatTitle(detail.title);
      setActiveChatFolderId(detail.folderId ?? null);
      setActiveProjectId(detail.folderId ?? null);
      setMessages(detail.messages);
      const joinedText = detail.messages
        .map((m) => m.content)
        .filter(Boolean)
        .join('\n')
        .slice(0, 20000);
      setChatContentCache((prev) => ({ ...prev, [chatId]: joinedText }));
      if (detail.folderId) {
        void loadProjectDetail(detail.folderId);
      } else {
        setActiveProjectDetail(null);
      }
      if (detail.model && models.some((m) => m.id === detail.model)) {
        setSelectedModel(detail.model);
        saveSelectedModel(detail.model);
        setReasoningEffort(loadModelReasoningEffort(detail.model));
      }
      window.setTimeout(() => scrollToBottom('auto', true), 40);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载对话内容失败');
    } finally {
      setLoadingChatDetail(false);
    }
  };

  const handleRenameChat = async (chatId: string, newTitle: string) => {
    if (!session) return;
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, title: newTitle } : c)));
    setProjectChatsMap((prev) => {
      const next: Record<string, ChatSummary[]> = {};
      for (const [k, v] of Object.entries(prev)) {
        next[k] = v.map((c) => (c.id === chatId ? { ...c, title: newTitle } : c));
      }
      return next;
    });
    if (activeChatId === chatId) setActiveChatTitle(newTitle);
    try {
      await renameChat(baseUrl, session.token, chatId, newTitle);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '重命名失败');
      void refreshChats();
    }
  };

  const handleTogglePinChat = async (chatId: string) => {
    if (!session) return;
    try {
      const pinned = await togglePinChat(baseUrl, session.token, chatId);
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, pinned } : c)));
    } catch (err) {
      showToast(err instanceof Error ? err.message : '置顶操作失败');
    }
  };

  const handleDeleteChat = (chatId: string) => {
    if (!session) return;
    // Locate chat summary across standalone & project lists
    let targetChat = chats.find((c) => c.id === chatId);
    let sourceFolderId: string | null = null;
    if (!targetChat) {
      for (const [fid, list] of Object.entries(projectChatsMap)) {
        const found = list.find((c) => c.id === chatId);
        if (found) {
          targetChat = found;
          sourceFolderId = fid;
          break;
        }
      }
    }
    if (!targetChat) return;

    // Commit any previous pending delete immediately
    if (pendingDelete) {
      window.clearTimeout(pendingDelete.timerId);
      void deleteChat(baseUrl, session.token, pendingDelete.chat.id).catch(() => {});
    }

    // Optimistically remove from UI
    setChats((prev) => prev.filter((c) => c.id !== chatId));
    setProjectChatsMap((prev) => {
      const next: Record<string, ChatSummary[]> = {};
      for (const [k, v] of Object.entries(prev)) {
        next[k] = v.filter((c) => c.id !== chatId);
      }
      return next;
    });
    if (activeChatId === chatId) {
      if (activeChatFolderId) {
        handleOpenProject(activeChatFolderId);
      } else {
        handleNewChat();
      }
    }

    const chatToCommit = targetChat;
    const timerId = window.setTimeout(() => {
      setPendingDelete((cur) => (cur?.chat.id === chatToCommit.id ? null : cur));
      void deleteChat(baseUrl, session.token, chatToCommit.id).catch((err) => {
        showToast(err instanceof Error ? `删除失败：${err.message}` : '删除失败');
        void refreshChats();
      });
    }, 5000);

    setPendingDelete({ chat: chatToCommit, folderId: sourceFolderId, timerId });
  };

  const handleUndoDeleteChat = () => {
    if (!pendingDelete) return;
    window.clearTimeout(pendingDelete.timerId);
    const { chat, folderId } = pendingDelete;
    setPendingDelete(null);
    if (folderId) {
      setProjectChatsMap((prev) => ({
        ...prev,
        [folderId]: [chat, ...(prev[folderId] || []).filter((c) => c.id !== chat.id)],
      }));
    } else {
      setChats((prev) => [chat, ...prev.filter((c) => c.id !== chat.id)]);
    }
    showToast('已撤销删除');
  };

  const handleAddImages = async (fileList: File[]) => {
    const added: ImageAttachment[] = [];
    for (const file of fileList) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const dataUrl = await readFileAsDataUrl(file);
        added.push({
          id: uid('img'),
          name: file.name || '粘贴的图片',
          dataUrl,
          mimeType: file.type,
          size: file.size,
        });
      } catch {
        showToast(`无法读取图片 ${file.name}`);
      }
    }
    if (added.length > 0) {
      setPendingImages((prev) => [...prev, ...added]);
    }
  };

  const handleRemoveImage = (id: string) => {
    setPendingImages((prev) => prev.filter((img) => img.id !== id));
  };

  // Explicit anti-"fake upload" file guard
  const handleAddFiles = (fileList: File[]) => {
    if (!session) return;

    for (const file of fileList) {
      const localId = uid('file');
      const controller = new AbortController();
      fileAbortMapRef.current.set(localId, controller);

      const initialChip: FileAttachment = {
        localId,
        name: file.name,
        size: file.size,
        mimeType: file.type,
        status: 'uploading',
      };
      setPendingFiles((prev) => [...prev, initialChip]);

      void (async () => {
        try {
          const uploaded = await uploadFileToBackend(baseUrl, session.token, file);
          if (controller.signal.aborted) return;

          setPendingFiles((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? { ...item, fileId: uploaded.id, status: 'processing' }
                : item,
            ),
          );

          const polled = await pollFileProcessing(baseUrl, session.token, uploaded.id, {
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;

          if (polled.ok) {
            const finalText = polled.extractedText || uploaded.initialContent || '';
            const isEmptyText = finalText.trim().length === 0;
            setPendingFiles((prev) =>
              prev.map((item) =>
                item.localId === localId
                  ? {
                      ...item,
                      status: 'ready',
                      extractedText: finalText,
                      isEmptyText,
                    }
                  : item,
              ),
            );
          } else {
            setPendingFiles((prev) =>
              prev.map((item) =>
                item.localId === localId
                  ? { ...item, status: 'failed', error: polled.error }
                  : item,
              ),
            );
          }
        } catch (err) {
          if (controller.signal.aborted) return;
          const message = err instanceof Error ? err.message : '文件上传失败';
          setPendingFiles((prev) =>
            prev.map((item) =>
              item.localId === localId ? { ...item, status: 'failed', error: message } : item,
            ),
          );
        } finally {
          fileAbortMapRef.current.delete(localId);
        }
      })();
    }
  };

  const handleRemoveFile = (localId: string) => {
    const controller = fileAbortMapRef.current.get(localId);
    if (controller) {
      controller.abort();
      fileAbortMapRef.current.delete(localId);
    }
    setPendingFiles((prev) => prev.filter((f) => f.localId !== localId));
  };

  const handleToggleFileReadMode = (localId: string) => {
    setPendingFiles((prev) =>
      prev.map((f) =>
        f.localId === localId
          ? { ...f, readMode: f.readMode === 'full' ? 'retrieval' : 'full' }
          : f,
      ),
    );
  };

  const persistConversation = useCallback(
    async (
      finalMessages: ChatMessage[],
      currentChatId: string | null,
      titleCandidate: string,
      folderId: string | null,
      isTemp: boolean,
    ) => {
      if (!session || isTemp) return;

      try {
        if (!currentChatId) {
          const created = await createChat(baseUrl, session.token, {
            title: titleCandidate,
            model: selectedModel,
            messages: finalMessages,
            folderId,
          });
          setActiveChatId(created.id);
          setActiveChatTitle(created.title);
          setActiveChatFolderId(created.folderId ?? folderId);
          const summary: ChatSummary = {
            id: created.id,
            title: created.title,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
            pinned: created.pinned,
            folderId: created.folderId ?? folderId,
          };
          if (summary.folderId) {
            const fid = summary.folderId;
            setProjectChatsMap((prev) => ({
              ...prev,
              [fid]: [summary, ...(prev[fid] || []).filter((c) => c.id !== created.id)],
            }));
          } else {
            setChats((prev) => [summary, ...prev.filter((c) => c.id !== created.id)]);
          }
        } else {
          const updated = await updateChat(baseUrl, session.token, currentChatId, {
            title: titleCandidate,
            model: selectedModel,
            messages: finalMessages,
          });
          if (folderId) {
            setProjectChatsMap((prev) => {
              const existingList = prev[folderId] || [];
              const existing = existingList.find((c) => c.id === currentChatId);
              const nextSummary: ChatSummary = {
                id: updated.id,
                title: updated.title,
                createdAt: existing?.createdAt ?? updated.createdAt,
                updatedAt: Date.now(),
                pinned: existing?.pinned ?? updated.pinned,
                folderId,
              };
              return {
                ...prev,
                [folderId]: [nextSummary, ...existingList.filter((c) => c.id !== currentChatId)],
              };
            });
          } else {
            setChats((prev) => {
              const existing = prev.find((c) => c.id === currentChatId);
              const nextSummary: ChatSummary = {
                id: updated.id,
                title: updated.title,
                createdAt: existing?.createdAt ?? updated.createdAt,
                updatedAt: Date.now(),
                pinned: existing?.pinned ?? updated.pinned,
              };
              return [nextSummary, ...prev.filter((c) => c.id !== currentChatId)];
            });
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? `保存对话失败：${err.message}` : '保存对话失败');
      }
    },
    [baseUrl, selectedModel, session, showToast],
  );

  const handleReferenceImage = useCallback(
    async (src: string, alt?: string) => {
      if (!session) return;
      try {
        const dataUrl = await imageUrlToDataUrl(src, baseUrl, session.token);
        const img: ImageAttachment = {
          id: uid('refimg'),
          name: alt ? `${alt.slice(0, 20)}.png` : '引用图片.png',
          dataUrl,
          mimeType: 'image/png',
          size: 0,
        };
        setPendingImages((prev) => [...prev, img]);
        showToast('已将图片引用到输入框，可直接输入修改说明');
      } catch {
        showToast('无法读取该图片进行引用');
      }
    },
    [baseUrl, session, showToast],
  );

  const runCompletion = useCallback(
    async (
      historyBeforeAssistant: ChatMessage[],
      currentChatId: string | null,
      titleCandidate: string,
      filesForRequest: FileAttachment[],
      folderId: string | null,
      isTemp: boolean,
      options?: {
        effortOverride?: ReasoningEffort;
        modelOverride?: string;
        activeToolsOverride?: ToolDefinition[];
        continueTarget?: ChatMessage;
        baseVariants?: MessageVariant[];
        previousActiveIndex?: number;
        replaceAssistantId?: string;
      },
    ) => {
      if (!session) return;
      const targetModel = options?.modelOverride || selectedModel;
      if (!targetModel) {
        showToast('请先在顶部选择一个可用模型');
        return;
      }

      const activeEffort = options?.effortOverride ?? reasoningEffort;
      const effectiveTools =
        options?.activeToolsOverride ?? tools.filter((t) => activeToolIds.includes(t.id));
      const webSearchActive = effectiveTools.some((t) => t.kind === 'builtin-web');
      const continueTarget = options?.continueTarget;
      const baseVariants = options?.baseVariants;
      const effectiveProject =
        folderId && activeProjectDetail?.id === folderId ? activeProjectDetail : null;

      const effectiveMode: ChatMode = activeView === 'study' ? 'study' : chatMode;
      const composedSystemPrompt = buildComposedSystemPrompt({
        chatMode: effectiveMode,
        projectPrompt: effectiveProject?.systemPrompt,
        globalInstructions: customInstructions,
        memoryEnabled,
        memories,
        temporaryChat: isTemp,
        activeTools: effectiveTools,
        autoTriggerTools,
      });

      const extraResources =
        activeView === 'study'
          ? Array.from(studySelectedSourceKeys).map((key) => {
              const [type, ...rest] = key.split(':');
              return {
                type: (type === 'collection' ? 'collection' : 'file') as 'file' | 'collection',
                id: rest.join(':'),
                readMode: studyReadModeMap[key] || 'retrieval',
              };
            })
          : effectiveProject
            ? effectiveProject.resources.map((r) => ({
                type: r.type,
                id: r.id,
                readMode: r.readMode,
              }))
            : undefined;

      const assistantId = continueTarget
        ? continueTarget.id
        : options?.replaceAssistantId || uid('asst');
      const assistantPlaceholder: ChatMessage = continueTarget
        ? {
            ...continueTarget,
            interrupted: false,
            interruptedReason: undefined,
            error: undefined,
            errorCode: undefined,
          }
        : {
            id: assistantId,
            role: 'assistant',
            content: '',
            reasoning: '',
            createdAt: Date.now(),
            model: targetModel,
            ...(baseVariants && baseVariants.length > 0
              ? {
                  variants: [...baseVariants, { content: '', model: targetModel, createdAt: Date.now() }],
                  activeVariantIndex: baseVariants.length,
                }
              : {}),
          };

      const initialMessages = [...historyBeforeAssistant, assistantPlaceholder];
      setMessages(initialMessages);
      setStreamingMessageId(assistantId);
      setThinkingStartedAt(null);
      autoFollowRef.current = true;
      setShowScrollToBottom(false);
      window.setTimeout(() => scrollToBottom('smooth', true), 20);

      const requestMessages: ChatMessage[] = continueTarget
        ? [
            ...historyBeforeAssistant,
            {
              id: continueTarget.id,
              role: 'assistant',
              content: continueTarget.content,
              createdAt: continueTarget.createdAt,
            },
            {
              id: uid('cont'),
              role: 'user',
              content: '请从刚才中断的地方直接继续输出，不要重复已经写过的内容。',
              createdAt: Date.now(),
            },
          ]
        : historyBeforeAssistant;

      const controller = new AbortController();
      streamAbortRef.current = controller;

      let accContent = continueTarget ? continueTarget.content : '';
      let accReasoning = continueTarget ? continueTarget.reasoning || '' : '';
      let accCitations: CitationItem[] = continueTarget?.citations
        ? [...continueTarget.citations]
        : [];
      let localThinkingStart: number | null = null;
      let finalThinkingDurationMs: number | undefined = continueTarget?.reasoningDurationMs;
      let streamError: string | undefined;
      let streamErrorCode: 'reasoning_effort_unsupported' | 'generic' | undefined;
      let interrupted = false;
      let interruptedReason: 'stopped' | 'network' | 'timeout' | undefined;

      try {
        await streamChatCompletion({
          baseUrl,
          token: session.token,
          model: targetModel,
          messages: requestMessages,
          customInstructions: composedSystemPrompt,
          reasoningEffort: activeEffort,
          files: filesForRequest,
          extraResources,
          webSearch: webSearchActive,
          signal: controller.signal,
          onCitations: (nextCitations) => {
            accCitations = nextCitations;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, citations: accCitations } : m)),
            );
          },
          onToken: (delta) => {
            if (localThinkingStart !== null && finalThinkingDurationMs === undefined) {
              finalThinkingDurationMs = Math.max(0, Date.now() - localThinkingStart);
              setThinkingStartedAt(null);
            }
            accContent += delta;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: accContent,
                      ...(finalThinkingDurationMs !== undefined
                        ? { reasoningDurationMs: finalThinkingDurationMs }
                        : {}),
                    }
                  : m,
              ),
            );
            if (autoFollowRef.current) {
              scrollToBottom('auto');
            }
          },
          onReasoningToken: (delta) => {
            if (localThinkingStart === null) {
              localThinkingStart = Date.now();
              setThinkingStartedAt(localThinkingStart);
            }
            accReasoning += delta;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, reasoning: accReasoning } : m)),
            );
            if (autoFollowRef.current) {
              scrollToBottom('auto');
            }
          },
        });
        if (controller.signal.aborted) {
          interrupted = true;
          interruptedReason = 'stopped';
        }
      } catch (err) {
        if (controller.signal.aborted) {
          interrupted = true;
          interruptedReason = 'stopped';
        } else {
          streamError = err instanceof Error ? err.message : '生成回答失败';
          streamErrorCode =
            activeEffort !== 'default' && isReasoningEffortUnsupportedError(err)
              ? 'reasoning_effort_unsupported'
              : 'generic';
          if (accContent.trim().length > 0 || accReasoning.trim().length > 0) {
            interrupted = true;
            interruptedReason = err instanceof ApiError && err.status === 408 ? 'timeout' : 'network';
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, error: streamError, errorCode: streamErrorCode, interrupted, interruptedReason }
                : m,
            ),
          );
        }
      } finally {
        streamAbortRef.current = null;
        if (localThinkingStart !== null && finalThinkingDurationMs === undefined) {
          finalThinkingDurationMs = Math.max(0, Date.now() - localThinkingStart);
        }
        setThinkingStartedAt(null);
        setStreamingMessageId(null);

        const hasProducedOutput = accContent.trim().length > 0 || accReasoning.trim().length > 0;
        const isSwitchModelRetry = Boolean(baseVariants && baseVariants.length > 0);

        // Never pollute variants (1 / N) with a blank failed or aborted switch-model attempt.
        if (isSwitchModelRetry && !hasProducedOutput && baseVariants) {
          const prevIdx = Math.min(
            baseVariants.length - 1,
            Math.max(0, options?.previousActiveIndex ?? baseVariants.length - 1),
          );
          const restored = baseVariants[prevIdx];
          const restoredAssistant: ChatMessage = {
            ...assistantPlaceholder,
            content: restored.content,
            reasoning: restored.reasoning,
            reasoningDurationMs: restored.reasoningDurationMs,
            model: restored.model,
            citations: restored.citations,
            variants: baseVariants.length > 1 ? baseVariants : undefined,
            activeVariantIndex: baseVariants.length > 1 ? prevIdx : undefined,
            interrupted: undefined,
            interruptedReason: undefined,
            error: streamError,
            errorCode: streamErrorCode,
            retryModelId: streamError ? targetModel : undefined,
          };
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? restoredAssistant : m)));
          return;
        }

        const completedVariant: MessageVariant = {
          content: accContent,
          reasoning: accReasoning || undefined,
          reasoningDurationMs: finalThinkingDurationMs,
          model: targetModel,
          ...(accCitations.length > 0 ? { citations: accCitations } : {}),
          createdAt: Date.now(),
        };

        const finalVariants =
          isSwitchModelRetry && baseVariants
            ? [...baseVariants, completedVariant]
            : continueTarget?.variants
              ? continueTarget.variants.map((v, i) =>
                  i === (continueTarget.activeVariantIndex ?? continueTarget.variants!.length - 1)
                    ? completedVariant
                    : v,
                )
              : undefined;

        const completedAssistant: ChatMessage = {
          ...assistantPlaceholder,
          content: accContent,
          reasoning: accReasoning || undefined,
          reasoningDurationMs: finalThinkingDurationMs,
          model: targetModel,
          ...(accCitations.length > 0 ? { citations: accCitations } : {}),
          ...(finalVariants
            ? {
                variants: finalVariants,
                activeVariantIndex: isSwitchModelRetry
                  ? finalVariants.length - 1
                  : continueTarget?.activeVariantIndex ?? finalVariants.length - 1,
              }
            : {}),
          interrupted: interrupted || undefined,
          interruptedReason,
          error: streamError,
          errorCode: streamErrorCode,
          retryModelId: undefined,
        };
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? completedAssistant : m)));
        const finalMessages = [...historyBeforeAssistant, completedAssistant];

        if (!isTemp && (hasProducedOutput || !streamError)) {
          await persistConversation(finalMessages, currentChatId, titleCandidate, folderId, isTemp);
        }
        if (currentChatId) {
          const joined = finalMessages.map((m) => m.content).filter(Boolean).join('\n').slice(0, 20000);
          setChatContentCache((prev) => ({ ...prev, [currentChatId]: joined }));
        }
      }
    },
    [
      activeProjectDetail,
      activeToolIds,
      activeView,
      autoTriggerTools,
      baseUrl,
      chatMode,
      customInstructions,
      memories,
      memoryEnabled,
      persistConversation,
      reasoningEffort,
      scrollToBottom,
      selectedModel,
      session,
      showToast,
      studyReadModeMap,
      studySelectedSourceKeys,
      tools,
    ],
  );

  const runImageGeneration = useCallback(
    async (
      prompt: string,
      historyWithUser: ChatMessage[],
      currentChatId: string | null,
      titleCandidate: string,
      folderId: string | null,
      isTemp: boolean,
      autoTriggered = false,
    ) => {
      if (!session) return;
      const assistantId = uid('imgasst');
      const placeholder: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        model: 'image-generation',
        autoTriggeredImage: autoTriggered || undefined,
      };
      setMessages([...historyWithUser, placeholder]);
      setGeneratingImageMessageId(assistantId);
      setStreamingMessageId(assistantId);
      autoFollowRef.current = true;
      window.setTimeout(() => scrollToBottom('smooth', true), 20);

      let finalAssistant: ChatMessage = placeholder;
      try {
        const imgs = await generateImages(baseUrl, session.token, prompt);
        const md = imgs
          .map((img, i) => `![${prompt.slice(0, 30) || `生成图片 ${i + 1}`}](${img.url})`)
          .join('\n\n');
        finalAssistant = {
          ...placeholder,
          content: md,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '图像生成失败';
        finalAssistant = {
          ...placeholder,
          error: msg,
          errorCode: isImageGenUnconfiguredError(err) ? 'image_gen_unconfigured' : 'generic',
        };
      } finally {
        setGeneratingImageMessageId(null);
        setStreamingMessageId(null);
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? finalAssistant : m)));
        if (!isTemp && finalAssistant.content) {
          await persistConversation(
            [...historyWithUser, finalAssistant],
            currentChatId,
            titleCandidate,
            folderId,
            isTemp,
          );
        }
      }
    },
    [baseUrl, persistConversation, scrollToBottom, session],
  );

  const handleContinueGeneration = (assistantMessageId: string) => {
    if (streamingMessageId) return;
    const idx = messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const target = messages[idx];
    const preceding = messages.slice(0, idx);
    const lastUser = [...preceding].reverse().find((m) => m.role === 'user');
    const filesToSend = lastUser?.files?.filter((f) => f.status === 'ready') || [];

    void runCompletion(
      preceding,
      activeChatId,
      activeChatTitle,
      filesToSend,
      temporaryChat ? null : activeChatFolderId,
      temporaryChat,
      { continueTarget: target },
    );
  };

  const handleSend = () => {
    if (streamingMessageId) return;
    if (pendingFiles.some((f) => f.status === 'uploading' || f.status === 'processing')) {
      showToast('请等待文件解析完成后再发送');
      return;
    }
    if (pendingFiles.some((f) => f.status === 'failed')) {
      showToast('请先移除解析失败的文件');
      return;
    }

    let trimmed = input.trim();
    const nextActiveIds = new Set(activeToolIds);
    for (const tool of tools) {
      if (!tool.trigger) continue;
      const escaped = tool.trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, 'i');
      if (re.test(trimmed)) {
        nextActiveIds.add(tool.id);
        trimmed = trimmed.replace(new RegExp(`(^|\\s)${escaped}(?:\\s+|$)`, 'gi'), '$1').trim();
      }
    }
    const nextActiveIdList = Array.from(nextActiveIds);
    if (nextActiveIdList.length !== activeToolIds.length) {
      setActiveToolIds(nextActiveIdList);
    }
    const effectiveTools = tools.filter((t) => nextActiveIdList.includes(t.id));

    const readyFiles = pendingFiles.filter((f) => f.status === 'ready');
    if (!trimmed && pendingImages.length === 0 && readyFiles.length === 0) return;

    const targetFolderId =
      activeView === 'project' || activeView === 'study'
        ? activeProjectId
        : temporaryChat
          ? null
          : activeChatFolderId;

    if (activeView === 'project') {
      setActiveView('chat');
      setActiveChatFolderId(targetFolderId);
    }

    const userMsg: ChatMessage = {
      id: uid('user'),
      role: 'user',
      content: trimmed,
      ...(quotedText?.trim() ? { quote: quotedText.trim() } : {}),
      createdAt: Date.now(),
      images: pendingImages.length > 0 ? [...pendingImages] : undefined,
      files: readyFiles.length > 0 ? [...readyFiles] : undefined,
    };

    const nextHistory = [...messages, userMsg];
    const nextTitle =
      messages.length === 0
        ? deriveChatTitle(trimmed || readyFiles[0]?.name || '图片对话')
        : activeChatTitle;

    if (messages.length === 0) {
      setActiveChatTitle(nextTitle);
    }

    setInput('');
    setQuotedText(null);
    setPendingImages([]);
    setPendingFiles([]);

    const manualImageGen = effectiveTools.some((t) => t.kind === 'builtin-image');
    const manualInteractive = effectiveTools.some((t) => t.kind === 'builtin-interactive');
    const autoImageGen =
      !manualImageGen &&
      !manualInteractive &&
      autoTriggerTools &&
      trimmed.length > 0 &&
      detectAutoImageIntent(trimmed);

    if ((manualImageGen || autoImageGen) && trimmed) {
      // Strictly route to backend image generation API (never fall back to text model raw SVG)
      void runImageGeneration(
        trimmed,
        nextHistory,
        activeChatId,
        nextTitle,
        targetFolderId,
        temporaryChat,
        autoImageGen,
      );
      return;
    }

    void runCompletion(
      nextHistory,
      activeChatId,
      nextTitle,
      readyFiles,
      targetFolderId,
      temporaryChat,
      { activeToolsOverride: effectiveTools },
    );
  };

  const handleStop = () => {
    streamAbortRef.current?.abort();
  };

  const handleRegenerate = (assistantMessageId: string) => {
    if (streamingMessageId) return;
    const idx = messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;

    const preceding = messages.slice(0, idx);
    const lastUser = [...preceding].reverse().find((m) => m.role === 'user');
    const filesToSend = lastUser?.files?.filter((f) => f.status === 'ready') || [];

    void runCompletion(
      preceding,
      activeChatId,
      activeChatTitle,
      filesToSend,
      temporaryChat ? null : activeChatFolderId,
      temporaryChat,
    );
  };

  const handleRegenerateWithModel = (assistantMessageId: string, modelId: string) => {
    if (streamingMessageId) return;
    const idx = messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const target = messages[idx];
    const preceding = messages.slice(0, idx);
    const lastUser = [...preceding].reverse().find((m) => m.role === 'user');
    const filesToSend = lastUser?.files?.filter((f) => f.status === 'ready') || [];

    const rawVariants: MessageVariant[] =
      target.variants && target.variants.length > 0
        ? [...target.variants]
        : [
            {
              content: target.content,
              reasoning: target.reasoning,
              reasoningDurationMs: target.reasoningDurationMs,
              model: target.model,
              citations: target.citations,
              createdAt: target.createdAt,
            },
          ];

    const prevRawIdx = Math.min(
      rawVariants.length - 1,
      Math.max(0, target.activeVariantIndex ?? rawVariants.length - 1),
    );
    const activeVariantRef = rawVariants[prevRawIdx];
    const existingVariants = rawVariants.filter((v) =>
      Boolean((v.content && v.content.trim()) || (v.reasoning && v.reasoning.trim())),
    );
    const mappedPrevIdx = existingVariants.indexOf(activeVariantRef);

    void runCompletion(
      preceding,
      activeChatId,
      activeChatTitle,
      filesToSend,
      temporaryChat ? null : activeChatFolderId,
      temporaryChat,
      {
        modelOverride: modelId,
        baseVariants: existingVariants.length > 0 ? existingVariants : undefined,
        previousActiveIndex: mappedPrevIdx >= 0 ? mappedPrevIdx : Math.max(0, existingVariants.length - 1),
        replaceAssistantId: target.id,
      },
    );
  };

  const handleClearMessageError = useCallback((assistantMessageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === assistantMessageId
          ? { ...m, error: undefined, errorCode: undefined, retryModelId: undefined }
          : m,
      ),
    );
  }, []);

  const handleSwitchVariant = (assistantMessageId: string, nextIndex: number) => {
    const nextMessages = messages.map((m) => {
      if (m.id !== assistantMessageId || !m.variants || !m.variants[nextIndex]) return m;
      const v = m.variants[nextIndex];
      return {
        ...m,
        content: v.content,
        reasoning: v.reasoning,
        reasoningDurationMs: v.reasoningDurationMs,
        model: v.model,
        citations: v.citations,
        activeVariantIndex: nextIndex,
        error: undefined,
        errorCode: undefined,
        retryModelId: undefined,
        interrupted: undefined,
        interruptedReason: undefined,
      };
    });
    setMessages(nextMessages);
    if (!temporaryChat && activeChatId) {
      void persistConversation(
        nextMessages,
        activeChatId,
        activeChatTitle,
        activeChatFolderId,
        false,
      );
    }
  };

  const handleOpenCanvas = useCallback(
    (payload: CanvasOpenPayload) => {
      setCanvas({
        id: uid('canvas'),
        title:
          payload.title ||
          (payload.kind === 'code' ? `代码画布 (${payload.language || 'code'})` : '写作画布'),
        kind: payload.kind,
        language: payload.language,
        content: payload.content,
        sourceMessageId: payload.sourceMessageId,
      });
      openRightPane('canvas');
    },
    [openRightPane],
  );

  const handleOpenSideChat = useCallback(
    (baseMessagesOverride?: ChatMessage[], initialMode: 'branch' | 'fresh' = 'branch') => {
      const base = (baseMessagesOverride ?? messages).filter(
        (m) => m.content.trim().length > 0,
      );
      setSideChat({
        id: uid('side'),
        mode: base.length > 0 ? initialMode : 'fresh',
        baseMessages: base,
        messages: [],
      });
      openRightPane('sidechat');
    },
    [messages, openRightPane],
  );

  const handlePromoteSideChatToMain = async (combined: ChatMessage[], asWorkMode: boolean) => {
    if (!session || combined.length === 0) return;
    const cleaned = combined.map((m) => ({
      ...m,
      id: uid(m.role === 'user' ? 'user' : 'asst'),
    }));
    const firstUser = cleaned.find((m) => m.role === 'user');
    const title = asWorkMode
      ? `工作：${deriveChatTitle(firstUser?.content || '侧边任务')}`
      : deriveChatTitle(firstUser?.content || '侧边分支对话');
    try {
      const created = await createChat(baseUrl, session.token, {
        title,
        model: selectedModel,
        messages: cleaned,
        folderId: null,
      });
      const summary: ChatSummary = {
        id: created.id,
        title: created.title,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
        pinned: created.pinned,
      };
      setChats((prev) => [summary, ...prev]);
      setActiveView('chat');
      setChatMode(asWorkMode ? 'work' : 'chat');
      setTemporaryChat(false);
      setActiveChatId(created.id);
      setActiveChatTitle(created.title);
      setActiveChatFolderId(null);
      setMessages(cleaned);
      setRightPane('none');
      showToast(asWorkMode ? '已切入工作模式并保存为主对话' : '已转为独立主对话并保存');
    } catch (err) {
      showToast(err instanceof Error ? `保存失败：${err.message}` : '保存失败');
    }
  };

  const handleOpenStudyNotebook = useCallback(
    (projectId?: string | null) => {
      streamAbortRef.current?.abort();
      setStreamingMessageId(null);
      setThinkingStartedAt(null);
      setTemporaryChat(false);
      setActiveView('study');
      setChatMode('study');
      setStudyMobileTab('chat');
      setSummaryOpen(false);
      if (projectId !== undefined) {
        setActiveProjectId(projectId);
        if (projectId) {
          void loadProjectDetail(projectId);
        } else {
          setActiveProjectDetail(null);
        }
      }
      void refreshLibrary();
      if (typeof window !== 'undefined' && window.innerWidth >= 768) {
        openRightPane('notes');
      } else {
        setRightPane('none');
      }
    },
    [loadProjectDetail, openRightPane, refreshLibrary],
  );

  const handleExcerptToNote = useCallback(
    (snippet: string) => {
      const cleaned = snippet.trim();
      if (!cleaned) return;
      const stamp = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      setStudyNoteContent((prev) => {
        const next = prev.trim()
          ? `${prev.trim()}\n\n---\n**摘录 · ${stamp}**\n\n${cleaned}\n`
          : `# 学习笔记\n\n**摘录 · ${stamp}**\n\n${cleaned}\n`;
        saveStudyNote(studyNoteScope, next);
        return next;
      });
      if (typeof window !== 'undefined' && window.innerWidth >= 768) {
        openRightPane('notes');
      } else {
        setStudyMobileTab('notes');
      }
      showToast('已摘录到学习笔记');
    },
    [openRightPane, showToast, studyNoteScope],
  );

  const handleEditLastUserMessage = useCallback(() => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (lastUser) {
      setForceEditMessageId(lastUser.id);
    }
  }, [messages]);

  const handleApplyCanvasToMessage = (messageId: string, nextContent: string) => {
    if (messageId === '__study_note__') {
      setStudyNoteContent(nextContent);
      saveStudyNote(studyNoteScope, nextContent);
      showToast('已将画布内容同步回学习笔记');
      return;
    }
    const nextMessages = messages.map((m) => {
      if (m.id !== messageId) return m;
      const updatedVariants = m.variants
        ? m.variants.map((v, i) =>
            i === (m.activeVariantIndex ?? m.variants!.length - 1)
              ? { ...v, content: nextContent }
              : v,
          )
        : undefined;
      return {
        ...m,
        content: nextContent,
        ...(updatedVariants ? { variants: updatedVariants } : {}),
      };
    });
    setMessages(nextMessages);
    if (!temporaryChat && activeChatId) {
      void persistConversation(
        nextMessages,
        activeChatId,
        activeChatTitle,
        activeChatFolderId,
        false,
      );
    }
    showToast('已将画布内容同步回原消息');
  };

  const handleRetryWithDefaultEffort = (assistantMessageId: string) => {
    if (streamingMessageId) return;
    const idx = messages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;

    setReasoningEffort('default');
    saveModelReasoningEffort(selectedModel, 'default');
    showToast('已切换为默认思考强度并重试');

    const preceding = messages.slice(0, idx);
    const lastUser = [...preceding].reverse().find((m) => m.role === 'user');
    const filesToSend = lastUser?.files?.filter((f) => f.status === 'ready') || [];

    void runCompletion(
      preceding,
      activeChatId,
      activeChatTitle,
      filesToSend,
      temporaryChat ? null : activeChatFolderId,
      temporaryChat,
      { effortOverride: 'default' },
    );
  };

  const handleEditResend = (userMessageId: string, newContent: string) => {
    if (streamingMessageId) return;
    const idx = messages.findIndex((m) => m.id === userMessageId);
    if (idx === -1) return;

    const target = messages[idx];
    const updatedUser: ChatMessage = {
      ...target,
      content: newContent,
      createdAt: Date.now(),
    };
    const nextHistory = [...messages.slice(0, idx), updatedUser];
    const filesToSend = updatedUser.files?.filter((f) => f.status === 'ready') || [];

    void runCompletion(
      nextHistory,
      activeChatId,
      activeChatTitle,
      filesToSend,
      temporaryChat ? null : activeChatFolderId,
      temporaryChat,
    );
  };

  const handleBranch = async (messageId: string, target: BranchTarget = 'chat') => {
    if (!session || streamingMessageId) return;
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;

    const slice = messages.slice(0, idx + 1);

    if (target === 'side') {
      handleOpenSideChat(slice, 'branch');
      showToast('已在右侧侧边会话中创建分支');
      return;
    }

    const branchedMessages = slice.map((m) => ({
      ...m,
      id: uid(m.role === 'user' ? 'user' : 'asst'),
    }));
    const isWork = target === 'work';
    const branchTitle = `${activeChatTitle.replace(/ \((分支|工作)\)$/, '')} (${isWork ? '工作' : '分支'})`;

    if (temporaryChat && !isWork) {
      setMessages(branchedMessages);
      setActiveChatTitle(branchTitle);
      showToast('已在当前临时会话中创建分支');
      return;
    }

    try {
      const folderId = activeChatFolderId;
      const created = await createChat(baseUrl, session.token, {
        title: branchTitle,
        model: selectedModel,
        messages: branchedMessages,
        folderId,
      });
      const summary: ChatSummary = {
        id: created.id,
        title: created.title,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
        pinned: created.pinned,
        folderId,
      };
      if (folderId) {
        setProjectChatsMap((prev) => ({
          ...prev,
          [folderId]: [summary, ...(prev[folderId] || [])],
        }));
      } else {
        setChats((prev) => [summary, ...prev]);
      }
      setTemporaryChat(false);
      setActiveView('chat');
      setChatMode(isWork ? 'work' : 'chat');
      setActiveChatId(created.id);
      setActiveChatTitle(created.title);
      setMessages(branchedMessages);
      showToast(isWork ? '已分支并切入工作模式' : '已从该消息分支出新对话');
    } catch (err) {
      showToast(err instanceof Error ? `分支创建失败：${err.message}` : '分支创建失败');
    }
  };

  const handleToggleTemporaryChat = () => {
    setTemporaryChat((prev) => {
      const next = !prev;
      if (next) {
        streamAbortRef.current?.abort();
        setStreamingMessageId(null);
        setThinkingStartedAt(null);
        setActiveView('chat');
        setActiveChatId(null);
        setActiveChatFolderId(null);
        setActiveProjectId(null);
        setActiveProjectDetail(null);
        setActiveChatTitle('临时对话');
        setMessages([]);
        showToast('已进入临时对话，本会话不会保存到历史记录');
      } else {
        setActiveChatTitle('新对话');
        setMessages([]);
        showToast('已关闭临时对话');
      }
      return next;
    });
  };

  const handleCopyText = (text: string) => {
    void navigator.clipboard.writeText(text).catch(() => {});
  };

  const handleSaveQuickMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickMemoryDraft?.trim()) return;
    setSavingQuickMemory(true);
    try {
      await handleAddMemory(quickMemoryDraft.trim());
      setQuickMemoryDraft(null);
    } finally {
      setSavingQuickMemory(false);
    }
  };

  const contextEstimate = useMemo<ContextEstimate>(() => {
    const historyText = messages.map((m) => m.content || '').join('\n') + '\n' + input;
    const historyTokens = estimateTokens(historyText);

    const sysText = buildComposedSystemPrompt({
      chatMode: activeView === 'study' ? 'study' : chatMode,
      projectPrompt:
        !temporaryChat &&
        activeProjectDetail &&
        (activeView === 'project' || activeChatFolderId === activeProjectDetail.id)
          ? activeProjectDetail.systemPrompt
          : undefined,
      globalInstructions: customInstructions,
      memoryEnabled,
      memories,
      temporaryChat,
      activeTools: tools.filter((t) => activeToolIds.includes(t.id)),
      autoTriggerTools,
    });
    const systemTokens = estimateTokens(sysText);

    let fileChars = 0;
    for (const f of pendingFiles) {
      if (f.status !== 'ready') continue;
      if (f.readMode === 'full' && f.extractedText) {
        fileChars += f.extractedText.length;
      } else {
        fileChars += Math.min(2000, f.extractedText?.length || 1500);
      }
    }
    if (
      !temporaryChat &&
      activeProjectDetail &&
      (activeView === 'project' || activeChatFolderId === activeProjectDetail.id)
    ) {
      for (const r of activeProjectDetail.resources) {
        fileChars += r.readMode === 'full' ? 12000 : 1500;
      }
    }
    const fileTokens = Math.ceil(fileChars * 0.6);
    const totalChars = historyText.length + sysText.length + fileChars;

    return {
      totalTokens: historyTokens + systemTokens + fileTokens,
      historyTokens,
      systemTokens,
      fileTokens,
      totalChars,
    };
  }, [
    messages,
    input,
    temporaryChat,
    activeProjectDetail,
    activeView,
    activeChatFolderId,
    customInstructions,
    memoryEnabled,
    memories,
    tools,
    activeToolIds,
    autoTriggerTools,
    pendingFiles,
  ]);

  const mediaContextValue = useMemo(
    () => ({
      baseUrl,
      token: session?.token || '',
      showCodeWhileGenerating,
      ttsPrefs,
      onOpenLightbox: (src: string, alt?: string) => setLightboxImage({ src, alt }),
      onReferenceImage: (src: string, alt?: string) => void handleReferenceImage(src, alt),
      onOpenCanvas: handleOpenCanvas,
    }),
    [
      baseUrl,
      session?.token,
      showCodeWhileGenerating,
      ttsPrefs,
      handleReferenceImage,
      handleOpenCanvas,
    ],
  );

  // Loading splash while verifying stored token
  if (checkingSession) {
    return (
      <div className="h-full w-full bg-[#FAF8F5] flex flex-col items-center justify-center gap-3 text-[#6E6961]">
        <Loader2 className="w-5 h-5 animate-spin text-[#2D2A26]" />
        <span className="text-xs">正在恢复 QJchat 会话…</span>
      </div>
    );
  }

  // Tauri desktop first-run onboarding (zero impact on web/mobile)
  if (!desktopOnboarded && !session) {
    return (
      <DesktopOnboarding
        onLocalReady={(url) => {
          setBaseUrl(url);
          saveBaseUrl(url);
          setProfiles((prev) => {
            const next = prev.map((p) =>
              p.id === activeProfileId ? { ...p, name: '本机服务', baseUrl: url } : p,
            );
            saveBackendProfiles(next);
            return next;
          });
          try {
            localStorage.setItem('qjchat_desktop_onboarded_v1', '1');
            localStorage.setItem('qjchat_desktop_mode_v1', 'local');
          } catch {
            // ignore
          }
          setDesktopOnboarded(true);
        }}
        onChooseRemote={() => {
          try {
            localStorage.setItem('qjchat_desktop_onboarded_v1', '1');
            localStorage.setItem('qjchat_desktop_mode_v1', 'remote');
          } catch {
            // ignore
          }
          setDesktopOnboarded(true);
        }}
      />
    );
  }

  // Unauthenticated -> Login page
  if (!session) {
    return <LoginView initialBaseUrl={baseUrl} onSuccess={handleLoginSuccess} />;
  }

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;
  const effectiveProjectContext =
    !temporaryChat &&
    activeProjectDetail &&
    (activeView === 'project' || activeChatFolderId === activeProjectDetail.id)
      ? {
          name: activeProjectDetail.name,
          resourceCount: activeProjectDetail.resources.length,
          hasInstructions: activeProjectDetail.systemPrompt.trim().length > 0,
        }
      : null;

  const composerElement = (
    <Composer
      value={input}
      images={pendingImages}
      files={pendingFiles}
      isStreaming={Boolean(streamingMessageId)}
      disabledSendReason={!selectedModel ? '请先选择模型' : null}
      tools={tools}
      activeToolIds={activeToolIds}
      onToggleTool={(toolId) =>
        setActiveToolIds((prev) =>
          prev.includes(toolId) ? prev.filter((id) => id !== toolId) : [...prev, toolId],
        )
      }
      onOpenToolsManager={() => setToolsManagerOpen(true)}
      contextEstimate={contextEstimate}
      showScrollToBottom={activeView === 'chat' && showScrollToBottom}
      onScrollToBottom={() => scrollToBottom('smooth', true)}
      quotedText={quotedText}
      onClearQuote={() => setQuotedText(null)}
      baseUrl={baseUrl}
      token={session.token}
      onNotify={showToast}
      projectContext={effectiveProjectContext}
      onOpenProjectHome={
        activeView === 'chat' && activeChatFolderId
          ? () => handleOpenProject(activeChatFolderId)
          : undefined
      }
      placeholder={
        activeView === 'study'
          ? '围绕左侧勾选的学习来源提问，将自动引导思考并支持摘录到笔记…'
          : chatMode === 'work'
            ? '输入目标或任务，工作模式将直接拆解步骤并输出可用成品…'
            : activeView === 'project' && activeProjectDetail
              ? `在「${activeProjectDetail.name}」中发起新对话…`
              : undefined
      }
      onChange={setInput}
      onSend={handleSend}
      onStop={handleStop}
      onEditLastUserMessage={handleEditLastUserMessage}
      onAddImages={(files) => void handleAddImages(files)}
      onRemoveImage={handleRemoveImage}
      onAddFiles={handleAddFiles}
      onRemoveFile={handleRemoveFile}
      onToggleFileReadMode={handleToggleFileReadMode}
      onPreviewFile={(file) => setPreviewFile(file)}
    />
  );

  return (
    <MediaProvider value={mediaContextValue}>
    <div className="h-full w-full bg-[#FAF8F5] text-[#24221F] flex overflow-hidden">
      {/* Left Sidebar (Desktop collapsible / Mobile slide-over drawer) */}
      <Sidebar
        open={sidebarOpen}
        mobileOpen={mobileSidebarOpen}
        activeView={activeView}
        chats={chats}
        activeChatId={activeChatId}
        loadingChats={loadingChats}
        projects={projects}
        activeProjectId={activeProjectId}
        expandedProjectIds={expandedProjectIds}
        projectChatsMap={projectChatsMap}
        session={session}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleDesktop={() => {
          setSidebarOpen((v) => {
            saveSidebarOpen(!v);
            return !v;
          });
        }}
        onNewChat={() => {
          setTemporaryChat(false);
          handleNewChat();
        }}
        onOpenLibrary={handleOpenLibrary}
        onOpenMemorySettings={() => {
          setSettingsInitialTab('memory');
          setSettingsOpen(true);
        }}
        onOpenPlugins={() => setToolsManagerOpen(true)}
        onOpenStudyNotebook={handleOpenStudyNotebook}
        onSelectChat={(id) => void handleSelectChat(id)}
        onOpenProject={handleOpenProject}
        onToggleProjectExpand={handleToggleProjectExpand}
        onCreateProject={handleCreateProject}
        onMoveChatToProject={handleMoveChatToProject}
        onOpenSearch={() => setSearchOpen(true)}
        onRenameChat={handleRenameChat}
        onTogglePinChat={handleTogglePinChat}
        onDeleteChat={handleDeleteChat}
        onOpenSettings={() => {
          setSettingsInitialTab('general');
          setSettingsOpen(true);
        }}
      />

      {/* Main Column */}
      <div
        className="flex-1 min-w-0 h-full flex flex-col bg-[#FAF8F5]"
        onTouchStart={handleMainTouchStart}
        onTouchEnd={handleMainTouchEnd}
      >
        <TopBar
          sidebarOpen={sidebarOpen}
          models={models}
          loadingModels={loadingModels}
          selectedModel={selectedModel}
          hideCustomAssistants={hideCustomAssistants}
          reasoningEffort={reasoningEffort}
          temporaryChat={temporaryChat}
          hasMessages={(activeView === 'chat' || activeView === 'study') && messages.length > 0}
          showHomeModeSwitch={activeView === 'chat' && messages.length === 0 && !temporaryChat}
          isWorkMode={chatMode === 'work'}
          isStudyView={activeView === 'study'}
          notesOpen={rightPane === 'notes'}
          sideChatOpen={rightPane === 'sidechat'}
          canExport={(activeView === 'chat' || activeView === 'study') && messages.length > 0}
          onExportMarkdown={(inc) => {
            exportChatAsMarkdown(activeChatTitle, messages, inc);
            showToast('已导出 Markdown 文件');
          }}
          onExportWord={(inc) => {
            exportChatAsWordDoc(activeChatTitle, messages, inc);
            showToast('已导出 Word (.doc) 文件');
          }}
          onOpenSummary={() => setSummaryOpen(true)}
          onOpenSideChat={() => {
            if (rightPane === 'sidechat') {
              setRightPane('none');
            } else if (sideChat && messages.length > 0) {
              openRightPane('sidechat');
            } else {
              handleOpenSideChat(messages, messages.length > 0 ? 'branch' : 'fresh');
            }
          }}
          onSwitchChatMode={(nextMode) => {
            setChatMode(nextMode);
          }}
          onNewWorkChat={handleNewWorkChat}
          onToggleStudyNotes={() => {
            if (rightPane === 'notes') setRightPane('none');
            else openRightPane('notes');
          }}
          onToggleDesktopSidebar={() => {
            setSidebarOpen((v) => {
              saveSidebarOpen(!v);
              return !v;
            });
          }}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onSelectModel={(id) => {
            setSelectedModel(id);
            saveSelectedModel(id);
            setReasoningEffort(loadModelReasoningEffort(id));
          }}
          onRefreshModels={() => void refreshModels()}
          onChangeReasoningEffort={(effort) => {
            setReasoningEffort(effort);
            saveModelReasoningEffort(selectedModel, effort);
          }}
          onToggleTemporaryChat={handleToggleTemporaryChat}
          onNewChat={() => {
            setTemporaryChat(false);
            handleNewChat();
          }}
        />

        {gatewayState.mode === 'cloud-fallback' && (
          <div className="px-3 sm:px-4 py-1.5 bg-[#F6EFE2] border-b border-[#E5D7BC] text-[#6B5434] text-[11px] sm:text-xs flex items-center justify-center gap-1.5 sm:gap-2 shrink-0 text-center leading-snug">
            <Cloud className="w-3.5 h-3.5 shrink-0 text-[#9A7440]" />
            <span className="sm:hidden">
              电脑离线 · 已切至云端直连模式（开机自动同步）
            </span>
            <span className="hidden sm:inline">
              本地电脑离线 · 已自动切至云端直连模式（已加载最近记忆快照，新对话将在电脑开机后自动同步）
            </span>
          </div>
        )}

        {/* Workspace Content */}
        {activeView === 'library' ? (
          <LibraryView
            files={libraryFiles}
            knowledgeBases={knowledgeBases}
            loading={loadingLibrary}
            onRefresh={refreshLibrary}
            onPreviewFile={(file) => void handlePreviewRemoteFile(file.id, file.name, file.size)}
            onDeleteFile={handleDeleteLibraryFile}
            onAttachFileToChat={(file) => void handleAttachLibraryFileToChat(file)}
          />
        ) : activeView === 'project' ? (
          <ProjectHomeView
            project={activeProjectDetail}
            loading={loadingProjectDetail}
            chats={activeProjectId ? projectChatsMap[activeProjectId] || [] : []}
            loadingChats={Boolean(activeProjectId && loadingProjectChatsId === activeProjectId)}
            baseUrl={baseUrl}
            token={session.token}
            libraryFiles={libraryFiles}
            knowledgeBases={knowledgeBases}
            onRefreshLibrary={refreshLibrary}
            onRenameProject={handleRenameProject}
            onDeleteProject={handleDeleteProject}
            onSaveInstructions={handleSaveProjectInstructions}
            onSaveResources={handleSaveProjectResources}
            onSelectChat={(id) => void handleSelectChat(id)}
            onRemoveChatFromProject={(id) => handleMoveChatToProject(id, null)}
            onPreviewResourceFile={(fid, name) => void handlePreviewRemoteFile(fid, name)}
            onOpenStudyNotebook={handleOpenStudyNotebook}
            composerSlot={composerElement}
          />
        ) : (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            {/* Mobile Study Notebook tab switcher */}
            {activeView === 'study' && (
              <div className="md:hidden flex items-center gap-1 px-3 py-2 bg-[#F4F1EB] border-b border-[#E6E0D6] shrink-0 text-xs">
                {(
                  [
                    { id: 'chat', label: '学习对话' },
                    { id: 'sources', label: `来源 (${studySelectedSourceKeys.size})` },
                    { id: 'notes', label: '学习笔记' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setStudyMobileTab(t.id)}
                    className={`flex-1 py-1.5 rounded-lg font-medium cursor-pointer ${
                      studyMobileTab === t.id
                        ? 'bg-[#2D2A26] text-[#FAF8F5]'
                        : 'text-[#6E6961] hover:bg-[#E6E0D6]/60'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            {/* Desktop Study Sources collapsible pane (and mobile tab) */}
            {activeView === 'study' && (
              <div className={studyMobileTab === 'sources' ? 'flex-1 min-h-0 flex flex-col md:flex-none' : 'hidden md:flex'}>
                <StudySourcesPane
                  collapsed={studySourcesCollapsed}
                  onToggleCollapse={() => setStudySourcesCollapsed((v) => !v)}
                  projects={projects}
                  activeProjectId={activeProjectId}
                  onSelectProjectScope={(pid) => {
                    setActiveProjectId(pid);
                    if (pid) void loadProjectDetail(pid);
                    else setActiveProjectDetail(null);
                  }}
                  projectResources={activeProjectDetail?.resources || []}
                  libraryFiles={libraryFiles}
                  knowledgeBases={knowledgeBases}
                  selectedKeys={studySelectedSourceKeys}
                  readModeMap={studyReadModeMap}
                  onToggleSelect={(key) => {
                    setStudySelectedSourceKeys((prev) => {
                      const next = new Set(prev);
                      if (next.has(key)) next.delete(key);
                      else next.add(key);
                      return next;
                    });
                  }}
                  onToggleReadMode={(key) => {
                    setStudyReadModeMap((prev) => ({
                      ...prev,
                      [key]: prev[key] === 'full' ? 'retrieval' : 'full',
                    }));
                  }}
                  onPreviewFile={(fid, name, size) => void handlePreviewRemoteFile(fid, name, size)}
                  onRefreshLibrary={refreshLibrary}
                  embedded={studyMobileTab === 'sources' && typeof window !== 'undefined' && window.innerWidth < 768}
                />
              </div>
            )}

            {/* Mobile embedded Study Notes tab */}
            {activeView === 'study' && studyMobileTab === 'notes' && (
              <div className="md:hidden flex-1 min-h-0 flex flex-col">
                <StudyNotesPanel
                  title={activeProjectDetail ? `${activeProjectDetail.name} · 笔记` : '学习笔记'}
                  content={studyNoteContent}
                  onChangeContent={(next) => {
                    setStudyNoteContent(next);
                    saveStudyNote(studyNoteScope, next);
                  }}
                  onOpenInCanvas={() =>
                    handleOpenCanvas({
                      content: studyNoteContent,
                      kind: 'markdown',
                      title: '学习笔记',
                      sourceMessageId: '__study_note__',
                    })
                  }
                  onClose={() => setStudyMobileTab('chat')}
                  embedded
                />
              </div>
            )}

            {/* Center Chat Column */}
            <div
              className={`flex-1 min-w-0 min-h-0 flex flex-col ${
                activeView === 'study' && studyMobileTab !== 'chat' ? 'hidden md:flex' : 'flex'
              }`}
            >
            {/* Centered Reading Stream */}
            <main
              ref={scrollContainerRef}
              onScroll={handleChatScroll}
              className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-5"
            >
              {loadingChatDetail ? (
                <div className="h-full flex items-center justify-center text-xs text-[#6E6961] gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>正在加载对话…</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="min-h-full max-w-3xl mx-auto flex flex-col items-center justify-center py-12 px-2">
                  <div className="text-center max-w-md">
                    {temporaryChat ? (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2D2A26] text-[#FAF8F5] text-xs font-medium mb-4">
                        <Ghost className="w-3.5 h-3.5" />
                        <span>临时对话模式 · 不保存到历史记录</span>
                      </div>
                    ) : activeView === 'study' ? (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFECE6] border border-[#E2DDD3] text-[#24221F] text-xs font-medium mb-4">
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>学习笔记本 · 已自动启用启发教学与互动图解</span>
                      </div>
                    ) : chatMode === 'work' ? (
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFECE6] border border-[#E2DDD3] text-[#24221F] text-xs font-medium mb-4">
                        <Briefcase className="w-3.5 h-3.5" />
                        <span>工作模式 · 任务拆解与成品交付导向</span>
                      </div>
                    ) : null}
                    <h1 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.025em] text-[#24221F]">
                      {temporaryChat
                        ? '临时对话'
                        : activeView === 'study'
                          ? '开始本节学习'
                          : chatMode === 'work'
                            ? '今天要交付什么任务？'
                            : '有什么可以帮你？'}
                    </h1>
                    <p className="mt-2 text-sm text-[#6E6961]">
                      {temporaryChat
                        ? '关闭或刷新页面后内容即刻清除，适合一次性草稿或隐私提问。'
                        : '支持项目工作区、资料库、白盒记忆、学习模式与文档解析守卫。'}
                    </p>
                  </div>

                  <div className="mt-8 w-full max-w-2xl grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => setInput(prompt)}
                        className="text-left px-4 py-3 rounded-2xl bg-[#FFFFFF] hover:bg-[#F2EFE9]/75 border border-[#E6E1D8] text-[13px] text-[#24221F] leading-snug transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="max-w-3xl mx-auto py-6 sm:py-8 space-y-6 sm:space-y-7">
                  {temporaryChat && (
                    <div className="flex justify-center">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F2EFE9] border border-[#E6E1D8] text-[11px] text-[#6E6961]">
                        <Ghost className="w-3 h-3" />
                        <span>临时对话 · 不会写入历史记录</span>
                      </span>
                    </div>
                  )}

                  {messages.map((msg) => (
                    <MessageItem
                      key={msg.id}
                      message={msg}
                      isStreaming={streamingMessageId === msg.id}
                      isGeneratingImage={generatingImageMessageId === msg.id}
                      isLastAssistant={msg.id === lastAssistantId}
                      disableActions={Boolean(streamingMessageId)}
                      thinkingStartedAt={streamingMessageId === msg.id ? thinkingStartedAt : null}
                      models={models}
                      hideCustomAssistants={hideCustomAssistants}
                      onCopy={handleCopyText}
                      onRegenerate={handleRegenerate}
                      onRegenerateWithModel={handleRegenerateWithModel}
                      onSwitchVariant={handleSwitchVariant}
                      onQuoteReply={(q) => setQuotedText(q)}
                      onContinueGeneration={handleContinueGeneration}
                      onRetryWithDefaultEffort={handleRetryWithDefaultEffort}
                      onClearMessageError={handleClearMessageError}
                      onOpenConnectionSettings={() => {
                        setSettingsInitialTab(
                          session.user.role === 'admin' ? 'admin-media' : 'connection',
                        );
                        setSettingsOpen(true);
                      }}
                      onEditResend={handleEditResend}
                      onBranch={(id, target) => void handleBranch(id, target)}
                      isWorkMode={chatMode === 'work'}
                      isStudyMode={activeView === 'study'}
                      onExcerptToNote={activeView === 'study' ? handleExcerptToNote : undefined}
                      forceEditMessageId={forceEditMessageId}
                      onClearForceEdit={() => setForceEditMessageId(null)}
                      onPreviewFile={(file) => setPreviewFile(file)}
                      onSaveToMemory={
                        memoryProvider && !temporaryChat
                          ? (snippet) => setQuickMemoryDraft(snippet)
                          : undefined
                      }
                    />
                  ))}
                  <div ref={bottomAnchorRef} className="h-2" />
                </div>
              )}
            </main>

            {/* Floating Pill Composer */}
            {composerElement}
            </div>
          </div>
        )}
      </div>

      {/* Unified Mutually-Exclusive Right Split-Pane (Canvas | SideChat | StudyNotes) */}
      {rightPane === 'canvas' && (
        <CanvasPanel
          canvas={canvas}
          baseUrl={baseUrl}
          token={session.token}
          model={selectedModel}
          onChangeContent={(next) => setCanvas((prev) => (prev ? { ...prev, content: next } : null))}
          onApplyToMessage={handleApplyCanvasToMessage}
          onClose={() => {
            setCanvas(null);
            setRightPane('none');
          }}
        />
      )}

      {rightPane === 'sidechat' && sideChat && (
        <SideChatPanel
          session={sideChat}
          baseUrl={baseUrl}
          token={session.token}
          model={selectedModel}
          customInstructions={customInstructions}
          onChangeSession={(updater) =>
            setSideChat((prev) => (prev ? updater(prev) : prev))
          }
          onPromoteToMainChat={handlePromoteSideChatToMain}
          onClose={() => setRightPane('none')}
        />
      )}

      {rightPane === 'notes' && (
        <div className={activeView === 'study' ? 'hidden md:contents' : 'contents'}>
          <StudyNotesPanel
            title={activeProjectDetail ? `${activeProjectDetail.name} · 笔记` : '学习笔记'}
            content={studyNoteContent}
            onChangeContent={(next) => {
              setStudyNoteContent(next);
              saveStudyNote(studyNoteScope, next);
            }}
            onOpenInCanvas={() =>
              handleOpenCanvas({
                content: studyNoteContent,
                kind: 'markdown',
                title: '学习笔记',
                sourceMessageId: '__study_note__',
              })
            }
            onClose={() => setRightPane('none')}
          />
        </div>
      )}

      {/* Conversation Summary Popover */}
      <SummaryPopover
        open={summaryOpen}
        chatKey={`${activeChatId || 'new'}-${messages.length}`}
        messages={messages}
        baseUrl={baseUrl}
        token={session.token}
        model={selectedModel}
        cachedSummary={summaryCache[`${activeChatId || 'new'}-${messages.length}`]}
        onSaveSummary={(key, text) =>
          setSummaryCache((prev) => ({ ...prev, [key]: text }))
        }
        onClose={() => setSummaryOpen(false)}
      />

      {/* Modals */}
      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />

      <SearchModal
        open={searchOpen}
        chats={chats}
        projects={projects}
        projectChatsMap={projectChatsMap}
        chatContentCache={chatContentCache}
        baseUrl={baseUrl}
        token={session.token}
        onSelectChat={(id) => void handleSelectChat(id)}
        onClose={() => setSearchOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsInitialTab}
        session={session}
        baseUrl={baseUrl}
        customInstructions={customInstructions}
        memories={memories}
        loadingMemories={loadingMemories}
        memoryEnabled={memoryEnabled}
        memoryProviderName={memoryProvider?.name || 'Memory'}
        hideCustomAssistants={hideCustomAssistants}
        onToggleHideCustomAssistants={(hide) => {
          setHideCustomAssistants(hide);
          saveHideCustomAssistants(hide);
        }}
        showCodeWhileGenerating={showCodeWhileGenerating}
        onToggleShowCodeWhileGenerating={(show) => {
          setShowCodeWhileGenerating(show);
          saveShowCodeWhileGenerating(show);
        }}
        autoTriggerTools={autoTriggerTools}
        onToggleAutoTriggerTools={(enabled) => {
          setAutoTriggerTools(enabled);
          saveAutoTriggerTools(enabled);
        }}
        ttsPrefs={ttsPrefs}
        onChangeTtsPrefs={updateTtsPrefs}
        onOpenToolsManager={() => setToolsManagerOpen(true)}
        syncStatus={syncStatus}
        lastSyncedAt={lastSyncedAt}
        onManualSync={pushPreferencesToCloud}
        onRefreshModels={refreshModels}
        profiles={profiles}
        activeProfileId={activeProfileId}
        onAddProfile={handleAddProfile}
        onSwitchProfile={handleSwitchProfile}
        onDeleteProfile={handleDeleteProfile}
        onToggleMemoryEnabled={(enabled) => {
          setMemoryEnabled(enabled);
          saveMemoryEnabled(enabled);
        }}
        onRefreshMemories={refreshMemories}
        onAddMemory={handleAddMemory}
        onUpdateMemory={handleUpdateMemory}
        onDeleteMemory={handleDeleteMemory}
        onSaveCustomInstructions={(val) => {
          setCustomInstructions(val);
          saveCustomInstructions(val);
        }}
        onUpdateConnection={(newUrl, newSession) => {
          setBaseUrl(newUrl);
          saveBaseUrl(newUrl);
          if (newSession) {
            setSession(newSession);
            saveSession(newSession);
          }
          setProfiles((prev) => {
            const next = prev.map((p) =>
              p.id === activeProfileId
                ? { ...p, baseUrl: newUrl, session: newSession ?? p.session }
                : p,
            );
            saveBackendProfiles(next);
            return next;
          });
          void refreshModels();
          void refreshChats();
          void refreshProjects();
          void refreshMemories();
        }}
        onLogout={() => void handleLogout()}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Quick Save to Memory Modal */}
      {quickMemoryDraft !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/30 backdrop-blur-[2px] p-4"
          onClick={() => setQuickMemoryDraft(null)}
        >
          <form
            onSubmit={handleSaveQuickMemory}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl shadow-[0_14px_44px_rgba(36,34,31,0.14)] p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-[#2D2A26]" />
                <h3 className="text-sm font-semibold text-[#24221F]">保存到白盒记忆</h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickMemoryDraft(null)}
                className="p-1 rounded-lg text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6E6961]">
              可按需精简为一条清晰、简洁的事实或偏好后再保存。
            </p>
            <textarea
              rows={4}
              autoFocus
              value={quickMemoryDraft}
              onChange={(e) => setQuickMemoryDraft(e.target.value)}
              className="w-full p-3 text-xs leading-relaxed bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] resize-y"
            />
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setQuickMemoryDraft(null)}
                className="px-3 py-1.5 rounded-xl text-xs text-[#6E6961] hover:bg-[#F2EFE9] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={savingQuickMemory || !quickMemoryDraft.trim()}
                className="px-4 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-xs font-medium cursor-pointer"
              >
                {savingQuickMemory ? '保存中…' : '确认记住'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tools Manager Modal */}
      <ToolsManagerModal
        open={toolsManagerOpen}
        tools={tools}
        onChangeTools={(next) => {
          setTools(next);
          saveTools(next);
          const validIds = new Set(next.map((t) => t.id));
          setActiveToolIds((prev) => prev.filter((id) => validIds.has(id)));
        }}
        onClose={() => setToolsManagerOpen(false)}
      />

      {/* Zoomable Image Lightbox */}
      <ImageLightboxModal
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
        onReferenceImage={(src, alt) => void handleReferenceImage(src, alt)}
      />

      {/* App Zoom Indicator Capsule */}
      {zoomToastVisible && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[60] inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#2D2A26] text-[#FAF8F5] text-xs shadow-lg"
        >
          <span className="tabular-nums font-medium">{appZoom}%</span>
          {appZoom !== 100 && (
            <button
              type="button"
              onClick={() => updateAppZoom(100)}
              className="px-1.5 py-0.5 rounded-full bg-[#FAF8F5]/15 hover:bg-[#FAF8F5]/25 text-[11px] cursor-pointer"
            >
              重置
            </button>
          )}
        </div>
      )}

      {/* 5-second Undo Delete Bar */}
      {pendingDelete && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] inline-flex items-center gap-3 px-4 py-2 rounded-full bg-[#2D2A26] text-[#FAF8F5] text-xs shadow-xl max-w-[90vw]"
        >
          <span className="truncate">已删除「{pendingDelete.chat.title}」</span>
          <button
            type="button"
            onClick={handleUndoDeleteChat}
            className="px-2.5 py-0.5 rounded-full bg-[#FAF8F5] text-[#24221F] font-medium hover:bg-[#EFECE6] shrink-0 cursor-pointer"
          >
            撤销
          </button>
        </div>
      )}

      {/* Subtle Toast */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#2D2A26] text-[#FAF8F5] text-xs shadow-lg pointer-events-none max-w-[90vw] truncate">
          {toast}
        </div>
      )}
    </div>
    </MediaProvider>
  );
};

export default App;
