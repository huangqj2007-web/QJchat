import React, { useEffect, useState } from 'react';
import {
  Brain,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Cpu,
  Download,
  FileText,
  FolderOpen,
  Globe,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shield,
  Square,
  Trash2,
  Volume2,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import {
  pingBackend,
  verifySession,
  type AuthSession,
  type BackendProfile,
  type MemoryItem,
  type TtsEngine,
  type TtsPreferences,
} from '../api';
import {
  isTtsSupported,
  listBrowserChineseVoices,
  RECOMMENDED_BACKEND_VOICES,
  speakText,
  stopAllSpeech,
} from '../utils/speech';
import { encodePairingCode } from '../utils/pairing';
import {
  getBackendStatus,
  getTunnelStatus,
  isAutostartEnabled,
  isTauriDesktop,
  listenBackendStatus,
  listenTunnelStatus,
  openDataDir,
  pickDirectory,
  setAutostartEnabled,
  setTunnelWorkerUrl,
  setupAndStartBackend,
  startTunnel,
  stopBackend,
  stopTunnel,
  type LocalBackendStatus,
  type TunnelStatus,
} from '../utils/tauri';
import {
  AdminDocsPanel,
  AdminMediaPanel,
  AdminModelsPanel,
  AdminSecurityPanel,
} from './AdminSettingsPanels';

export type SettingsTab =
  | 'general'
  | 'connection'
  | 'memory'
  | 'admin-models'
  | 'admin-docs'
  | 'admin-media'
  | 'admin-security';

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  session: AuthSession;
  baseUrl: string;
  customInstructions: string;
  memories: MemoryItem[];
  loadingMemories: boolean;
  memoryEnabled: boolean;
  memoryProviderName: string;
  hideCustomAssistants: boolean;
  onToggleHideCustomAssistants: (hide: boolean) => void;
  showCodeWhileGenerating: boolean;
  onToggleShowCodeWhileGenerating: (show: boolean) => void;
  autoTriggerTools: boolean;
  onToggleAutoTriggerTools: (enabled: boolean) => void;
  ttsPrefs: TtsPreferences;
  onChangeTtsPrefs: (next: TtsPreferences) => void;
  onOpenToolsManager: () => void;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  onManualSync: () => Promise<void>;
  onRefreshModels: () => Promise<void>;
  profiles: BackendProfile[];
  activeProfileId: string;
  onAddProfile: (name: string, baseUrl: string, apiKey?: string) => Promise<void>;
  onSwitchProfile: (profileId: string) => void;
  onDeleteProfile: (profileId: string) => void;
  onToggleMemoryEnabled: (enabled: boolean) => void;
  onRefreshMemories: () => Promise<void>;
  onAddMemory: (content: string) => Promise<void>;
  onUpdateMemory: (id: string, content: string) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onSaveCustomInstructions: (val: string) => void;
  onUpdateConnection: (newBaseUrl: string, newSession?: AuthSession) => void;
  onLogout: () => void;
  onClose: () => void;
}

const MAX_INSTRUCTIONS_LENGTH = 10000;

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'general',
  session,
  baseUrl,
  customInstructions,
  memories,
  loadingMemories,
  memoryEnabled,
  memoryProviderName,
  hideCustomAssistants,
  onToggleHideCustomAssistants,
  showCodeWhileGenerating,
  onToggleShowCodeWhileGenerating,
  autoTriggerTools,
  onToggleAutoTriggerTools,
  ttsPrefs,
  onChangeTtsPrefs,
  onOpenToolsManager,
  syncStatus,
  lastSyncedAt,
  onManualSync,
  onRefreshModels,
  profiles,
  activeProfileId,
  onAddProfile,
  onSwitchProfile,
  onDeleteProfile,
  onToggleMemoryEnabled,
  onRefreshMemories,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onSaveCustomInstructions,
  onUpdateConnection,
  onLogout,
  onClose,
}) => {
  const isAdmin = session.user.role === 'admin';
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [draftInstructions, setDraftInstructions] = useState(customInstructions);
  const [draftBaseUrl, setDraftBaseUrl] = useState(baseUrl);
  const [draftApiKey, setDraftApiKey] = useState('');
  const [savingConn, setSavingConn] = useState(false);
  const [connMessage, setConnMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  // Memory management states
  const [memoryQuery, setMemoryQuery] = useState('');
  const [newMemoryText, setNewMemoryText] = useState('');
  const [addingMemory, setAddingMemory] = useState(false);
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryText, setEditingMemoryText] = useState('');

  // Multi-backend profile states
  const [addingProfile, setAddingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileUrl, setNewProfileUrl] = useState('');
  const [newProfileKey, setNewProfileKey] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [testingProfileId, setTestingProfileId] = useState<string | null>(null);
  const [profileStatusMap, setProfileStatusMap] = useState<
    Record<string, { ok: boolean; text: string }>
  >({});

  // Desktop local Open WebUI engine & Cloudflare tunnel status (hidden on web & mobile)
  const inTauriDesktop = isTauriDesktop();
  const [localBackend, setLocalBackend] = useState<LocalBackendStatus | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const [localActionError, setLocalActionError] = useState<string | null>(null);
  const [draftLocalDir, setDraftLocalDir] = useState('');
  const [draftLocalCnMirror, setDraftLocalCnMirror] = useState(true);
  const [autostartOn, setAutostartOn] = useState(false);
  const [togglingAutostart, setTogglingAutostart] = useState(false);
  const [tunnelStatus, setTunnelStatus] = useState<TunnelStatus | null>(null);
  const [tunnelBusy, setTunnelBusy] = useState(false);
  const [tunnelActionError, setTunnelActionError] = useState<string | null>(null);
  const [draftWorkerUrl, setDraftWorkerUrl] = useState('');
  const [savingWorkerUrl, setSavingWorkerUrl] = useState(false);
  const [copiedTunnelField, setCopiedTunnelField] = useState<'url' | 'pair' | null>(null);
  const baseUrlRef = React.useRef(baseUrl);
  baseUrlRef.current = baseUrl;
  const onUpdateConnectionRef = React.useRef(onUpdateConnection);
  onUpdateConnectionRef.current = onUpdateConnection;

  useEffect(() => {
    if (!open || !inTauriDesktop) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    let unlistenTunnel: (() => void) | null = null;
    setLocalActionError(null);
    setTunnelActionError(null);
    (async () => {
      try {
        const [s, auto, t] = await Promise.all([
          getBackendStatus(),
          isAutostartEnabled(),
          getTunnelStatus(),
        ]);
        if (active) {
          setLocalBackend(s);
          setDraftLocalDir(s.dataDir || '');
          setDraftLocalCnMirror(s.useCnMirror);
          setAutostartOn(auto);
          setTunnelStatus(t);
          setDraftWorkerUrl(t.workerUrl || '');
        }
        unlisten = await listenBackendStatus((next) => {
          if (active) {
            setLocalBackend(next);
            if (next.state === 'running' && next.url && !baseUrlRef.current) {
              onUpdateConnectionRef.current(next.url);
            }
          }
        });
        unlistenTunnel = await listenTunnelStatus((nextTunnel) => {
          if (active) {
            setTunnelStatus(nextTunnel);
          }
        });
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
      unlisten?.();
      unlistenTunnel?.();
    };
  }, [open, inTauriDesktop]);

  // TTS preview state
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>(() =>
    listBrowserChineseVoices(),
  );
  const [testingTts, setTestingTts] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const ttsStopRef = React.useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open) {
      if (ttsStopRef.current) {
        ttsStopRef.current();
        ttsStopRef.current = null;
      }
      setTestingTts(false);
      setTtsError(null);
      return;
    }
    const refreshVoices = () => setBrowserVoices(listBrowserChineseVoices());
    refreshVoices();
    if (isTtsSupported() && typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
      return () => window.speechSynthesis.removeEventListener('voiceschanged', refreshVoices);
    }
  }, [open]);

  const handleToggleTtsPreview = async () => {
    if (testingTts) {
      ttsStopRef.current?.();
      ttsStopRef.current = null;
      stopAllSpeech();
      setTestingTts(false);
      return;
    }
    setTtsError(null);
    setTestingTts(true);
    const stop = await speakText({
      text: '你好，我是 QJchat 语音朗读试听效果，当前语速与音色已应用。',
      prefs: ttsPrefs,
      baseUrl,
      token: session.token,
      onStart: () => setTestingTts(true),
      onEnd: () => {
        ttsStopRef.current = null;
        setTestingTts(false);
      },
      onError: (msg) => {
        setTtsError(msg);
        setTestingTts(false);
      },
    });
    ttsStopRef.current = stop;
  };

  useEffect(() => {
    if (open) {
      const safeTab = !isAdmin && initialTab.startsWith('admin-') ? 'general' : initialTab;
      setTab(safeTab);
      setDraftInstructions(customInstructions);
      setDraftBaseUrl(baseUrl);
      setDraftApiKey('');
      setConnMessage(null);
      setSavedToast(false);
      setEditingMemoryId(null);
      setMemoryQuery('');
      void onRefreshMemories();
    }
  }, [open, initialTab, isAdmin, customInstructions, baseUrl, onRefreshMemories]);

  if (!open) return null;

  const userNav: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: '通用与个性化', icon: <Settings className="w-4 h-4 shrink-0" /> },
    { id: 'connection', label: '连接配置档', icon: <Server className="w-4 h-4 shrink-0" /> },
    { id: 'memory', label: '记忆管理', icon: <Brain className="w-4 h-4 shrink-0" /> },
  ];

  const adminNav: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'admin-models', label: '模型与接口', icon: <Cpu className="w-4 h-4 shrink-0" /> },
    { id: 'admin-docs', label: '文档与阅读', icon: <FileText className="w-4 h-4 shrink-0" /> },
    { id: 'admin-media', label: '画图与联网', icon: <ImageIcon className="w-4 h-4 shrink-0" /> },
    { id: 'admin-security', label: '安全与访问', icon: <Shield className="w-4 h-4 shrink-0" /> },
  ];

  const handleSaveInstructions = () => {
    onSaveCustomInstructions(draftInstructions);
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 1800);
  };

  const handleAddMemorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMemoryText.trim();
    if (!trimmed) return;
    setAddingMemory(true);
    try {
      await onAddMemory(trimmed);
      setNewMemoryText('');
    } finally {
      setAddingMemory(false);
    }
  };

  const handleCommitEditMemory = async (id: string) => {
    const trimmed = editingMemoryText.trim();
    setEditingMemoryId(null);
    if (trimmed) {
      await onUpdateMemory(id, trimmed);
    }
  };

  const handleExportMemories = (format: 'json' | 'md') => {
    if (memories.length === 0) return;
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const sorted = [...memories].sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));

    let content = '';
    let mime = '';
    let filename = '';

    if (format === 'json') {
      const payload = {
        exported_at: now.toISOString(),
        count: sorted.length,
        memories: sorted.map((m) => ({
          id: m.id,
          content: m.content,
          created_at: m.createdAt ? new Date(m.createdAt).toISOString() : null,
          updated_at: m.updatedAt ? new Date(m.updatedAt).toISOString() : null,
        })),
      };
      content = JSON.stringify(payload, null, 2);
      mime = 'application/json;charset=utf-8';
      filename = `qjchat-memories-${dateStr}.json`;
    } else {
      const lines = [
        `# QJchat 白盒记忆导出`,
        '',
        `- 导出时间：${now.toLocaleString('zh-CN')}`,
        `- 记忆总数：${sorted.length} 条`,
        '',
        '---',
        '',
      ];
      sorted.forEach((m, idx) => {
        const ts = m.updatedAt || m.createdAt;
        const label = ts ? new Date(ts).toLocaleString('zh-CN') : '';
        lines.push(`${idx + 1}. ${m.content.replace(/\n+/g, ' ').trim()}${label ? `  _(更新于 ${label})_` : ''}`);
      });
      content = `${lines.join('\n')}\n`;
      mime = 'text/markdown;charset=utf-8';
      filename = `qjchat-memories-${dateStr}.md`;
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConn(true);
    setConnMessage(null);
    const cleanedUrl = draftBaseUrl.trim().replace(/\/+$/, '');
    try {
      if (draftApiKey.trim()) {
        const verified = await verifySession(cleanedUrl, draftApiKey.trim(), 'apiKey');
        onUpdateConnection(cleanedUrl, verified);
        setDraftApiKey('');
        setConnMessage({ type: 'ok', text: '已验证并切换到新的 API Key 与后端地址。' });
      } else {
        const verified = await verifySession(cleanedUrl, session.token, session.mode);
        onUpdateConnection(cleanedUrl, verified);
        setConnMessage({ type: 'ok', text: '后端连接验证成功，配置已保存。' });
      }
    } catch (err) {
      setConnMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '连接测试失败，请检查地址与凭证。',
      });
    } finally {
      setSavingConn(false);
    }
  };

  const handleTestProfile = async (profile: BackendProfile) => {
    setTestingProfileId(profile.id);
    try {
      const res = await pingBackend(profile.baseUrl);
      if (res.ok) {
        const ver = res.version ? ` v${res.version}` : '';
        setProfileStatusMap((prev) => ({
          ...prev,
          [profile.id]: { ok: true, text: `连通正常${ver} (${res.latencyMs}ms)` },
        }));
      } else if (res.status > 0) {
        setProfileStatusMap((prev) => ({
          ...prev,
          [profile.id]: { ok: false, text: `HTTP ${res.status}` },
        }));
      } else {
        setProfileStatusMap((prev) => ({
          ...prev,
          [profile.id]: { ok: false, text: '无法连接' },
        }));
      }
    } finally {
      setTestingProfileId(null);
    }
  };

  const handleCreateProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    setSavingProfile(true);
    try {
      await onAddProfile(
        newProfileName.trim(),
        newProfileUrl.trim(),
        newProfileKey.trim() || undefined,
      );
      setNewProfileName('');
      setNewProfileUrl('');
      setNewProfileKey('');
      setAddingProfile(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const filteredMemories = memoryQuery.trim()
    ? memories.filter((m) => m.content.toLowerCase().includes(memoryQuery.trim().toLowerCase()))
    : memories;

  const syncLabel =
    syncStatus === 'syncing'
      ? '正在同步…'
      : syncStatus === 'synced'
        ? lastSyncedAt
          ? `已同步 · ${new Date(lastSyncedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
          : '已同步至云端'
        : syncStatus === 'error'
          ? '同步失败（请重试）'
          : '等待同步';

  const allNav = isAdmin ? [...userNav, ...adminNav] : userNav;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#24221F]/30 backdrop-blur-[2px] p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="设置中心"
        className="w-full max-w-4xl h-[88vh] max-h-[760px] flex flex-col bg-[#FFFFFF] border border-[#E6E0D6] rounded-2xl shadow-[0_14px_44px_rgba(36,34,31,0.14)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-[#E6E0D6] shrink-0">
          <h2 className="text-base font-semibold text-[#24221F]">设置</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="p-1.5 rounded-lg text-[#6E6961] hover:text-[#24221F] hover:bg-[#F2EFE9] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mobile horizontal tabs */}
        <div className="md:hidden flex items-center gap-1 px-3 py-2 border-b border-[#E6E0D6] bg-[#FAF8F5] overflow-x-auto no-scrollbar shrink-0">
          {allNav.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#2D2A26] text-[#FAF8F5]'
                    : 'text-[#6E6961] hover:bg-[#EFECE6]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body: Desktop Left Sidebar + Right Content */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <nav
            aria-label="设置分类"
            className="hidden md:flex flex-col w-[208px] shrink-0 bg-[#F2EFE9]/75 border-r border-[#E6E0D6] p-3 space-y-1 overflow-y-auto"
          >
            {userNav.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FFFFFF] text-[#24221F] shadow-2xs border border-[#E6E0D6]'
                      : 'text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/50 border border-transparent'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}

            {isAdmin && (
              <>
                <div className="pt-4 pb-1 px-3 text-[10px] font-medium text-[#6E6961] uppercase tracking-wider">
                  管理员配置
                </div>
                {adminNav.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#FFFFFF] text-[#24221F] shadow-2xs border border-[#E6E0D6]'
                          : 'text-[#6E6961] hover:text-[#24221F] hover:bg-[#E6E0D6]/50 border border-transparent'
                      }`}
                    >
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </>
            )}
          </nav>

          {/* Right Pane */}
          <div className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6">
            {tab === 'general' && (
              <div className="space-y-5">
                {/* Cloud Sync status */}
                <section className="p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D6] flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Cloud className="w-4 h-4 text-[#2D2A26] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#24221F]">跨端云同步（ui.qjchat）</p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          syncStatus === 'error'
                            ? 'text-[#C44536]'
                            : syncStatus === 'synced'
                              ? 'text-[#2E7D5B]'
                              : 'text-[#6E6961]'
                        }`}
                      >
                        {syncLabel} · 同步工具栏、思考强度与界面偏好（不含本地服务器地址）
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={syncStatus === 'syncing'}
                    onClick={() => void onManualSync()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] disabled:opacity-50 text-xs font-medium text-[#24221F] shrink-0 cursor-pointer"
                  >
                    {syncStatus === 'syncing' && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>立即同步</span>
                  </button>
                </section>

                {/* Smart auto-trigger */}
                <section className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-[#24221F]">
                      智能自动触发（自动识别画图与互动图解）
                    </h3>
                    <p className="text-xs text-[#6E6961] mt-1 leading-relaxed">
                      开启后，说“画一张…”（不含流程图/函数图）自动走后端画图并防 SVG 回退；遇到函数、曲线或动态规律时模型可按需输出互动图解。
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoTriggerTools}
                    onClick={() => onToggleAutoTriggerTools(!autoTriggerTools)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      autoTriggerTools ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-[#FAF8F5] transition-transform ${
                        autoTriggerTools ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </section>

                <hr className="border-[#EFECE6]" />

                {/* Show code while generating */}
                <section className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-[#24221F]">
                      生成图解或图像时实时显示代码
                    </h3>
                    <p className="text-xs text-[#6E6961] mt-1 leading-relaxed">
                      默认关闭：生成互动图解、HTML 或 SVG 时隐藏原始代码流，仅展示加载状态卡（可随时点「查看源码」）。
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showCodeWhileGenerating}
                    onClick={() => onToggleShowCodeWhileGenerating(!showCodeWhileGenerating)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      showCodeWhileGenerating ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-[#FAF8F5] transition-transform ${
                        showCodeWhileGenerating ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </section>

                <hr className="border-[#EFECE6]" />

                {/* Hide custom assistants */}
                <section className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-[#24221F]">
                      在模型列表中隐藏自定义助手
                    </h3>
                    <p className="text-xs text-[#6E6961] mt-0.5">
                      开启后，顶部模型下拉框仅显示基础模型。
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hideCustomAssistants}
                    onClick={() => onToggleHideCustomAssistants(!hideCustomAssistants)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      hideCustomAssistants ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-[#FAF8F5] transition-transform ${
                        hideCustomAssistants ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </section>

                <hr className="border-[#EFECE6]" />

                {/* TTS Voice & Speed */}
                <section className="space-y-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <h3 className="text-sm font-medium text-[#24221F] inline-flex items-center gap-1.5">
                        <Volume2 className="w-4 h-4 text-[#2D2A26]" />
                        <span>语音朗读（TTS）</span>
                      </h3>
                      <p className="text-xs text-[#6E6961] mt-0.5">
                        默认自动优选后端高清语音（如 Edge 拟真音色），不可用时平滑回退到浏览器高清中文音色；偏好随账号云同步。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleTtsPreview()}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium shrink-0 cursor-pointer transition-colors ${
                        testingTts
                          ? 'bg-[#2D2A26] text-[#FAF8F5]'
                          : 'bg-[#F2EFE9] hover:bg-[#E6E0D6] text-[#24221F]'
                      }`}
                    >
                      {testingTts ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          <span>停止试听</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          <span>试听</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D6]">
                    <label className="space-y-1 text-xs">
                      <span className="text-[#6E6961] font-medium block">朗读引擎</span>
                      <select
                        value={ttsPrefs.engine}
                        onChange={(e) =>
                          onChangeTtsPrefs({ ...ttsPrefs, engine: e.target.value as TtsEngine })
                        }
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] text-[#24221F] text-xs focus:outline-none focus:border-[#2D2A26]"
                      >
                        <option value="auto">自动优选（后端优先，失败回退浏览器）</option>
                        <option value="backend">后端高清语音（Edge / OpenAI TTS）</option>
                        <option value="browser">浏览器高清语音（speechSynthesis）</option>
                      </select>
                    </label>

                    <label className="space-y-1 text-xs">
                      <span className="text-[#6E6961] font-medium block">音色选择</span>
                      <select
                        value={ttsPrefs.voice}
                        onChange={(e) => onChangeTtsPrefs({ ...ttsPrefs, voice: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] text-[#24221F] text-xs focus:outline-none focus:border-[#2D2A26]"
                      >
                        {ttsPrefs.engine !== 'browser' && (
                          <optgroup label="后端推荐拟真音色">
                            {RECOMMENDED_BACKEND_VOICES.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.label}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {browserVoices.length > 0 && (
                          <optgroup label="浏览器可用音色（已优先高清中文）">
                            {browserVoices.map((v) => (
                              <option key={v.name} value={v.name}>
                                {v.name} ({v.lang})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </label>

                    <label className="sm:col-span-2 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#6E6961] font-medium">语速</span>
                        <span className="text-[#24221F] font-medium tabular-nums">
                          {ttsPrefs.rate.toFixed(1)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.8}
                        max={1.5}
                        step={0.1}
                        value={ttsPrefs.rate}
                        onChange={(e) =>
                          onChangeTtsPrefs({
                            ...ttsPrefs,
                            rate: Number(Number(e.target.value).toFixed(1)),
                          })
                        }
                        className="w-full accent-[#2D2A26] cursor-pointer"
                      />
                    </label>
                  </div>
                  {ttsError && <p className="text-[11px] text-[#C44536]">{ttsError}</p>}
                </section>

                <hr className="border-[#EFECE6]" />

                {/* Tools Manager shortcut */}
                <section className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium text-[#24221F]">底部自定义工具栏</h3>
                    <p className="text-xs text-[#6E6961] mt-0.5">
                      隐藏/排序内置工具，或创建带 `@触发词` 的专属提示词插件。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenToolsManager();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F2EFE9] hover:bg-[#E6E0D6] text-xs font-medium text-[#24221F] shrink-0 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>管理工具</span>
                  </button>
                </section>

                <hr className="border-[#EFECE6]" />

                {/* Custom Instructions */}
                <section className="space-y-2.5">
                  <label
                    htmlFor="custom-instructions"
                    className="block text-sm font-medium text-[#24221F]"
                  >
                    全局自定义指令（Custom Instructions）
                  </label>
                  <textarea
                    id="custom-instructions"
                    rows={5}
                    maxLength={MAX_INSTRUCTIONS_LENGTH}
                    value={draftInstructions}
                    onChange={(e) => setDraftInstructions(e.target.value)}
                    placeholder="例如：请始终使用简洁、结构化的中文回答；代码优先给出 TypeScript 示例…"
                    className="w-full p-3.5 text-xs leading-relaxed bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] resize-y"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] text-[#6E6961] tabular-nums">
                      {draftInstructions.length.toLocaleString()} /{' '}
                      {MAX_INSTRUCTIONS_LENGTH.toLocaleString()} 字符
                    </span>
                    <div className="flex items-center gap-2">
                      {savedToast && (
                        <span className="inline-flex items-center gap-1 text-xs text-[#2E7D5B]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          已保存
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={handleSaveInstructions}
                        className="px-3.5 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-xs font-medium cursor-pointer"
                      >
                        保存指令
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {tab === 'memory' && (
              <section className="space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-semibold text-[#24221F]">白盒记忆（Memory）</h3>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F2EFE9] text-[#6E6961]">
                        {memoryProviderName}
                      </span>
                    </div>
                    <p className="text-xs text-[#6E6961] mt-1 leading-relaxed">
                      所有记忆均透明可见、可编辑、可删除。开启后将在对话时按需注入记忆背景。
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={memoryEnabled}
                    onClick={() => onToggleMemoryEnabled(!memoryEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      memoryEnabled ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-[#FAF8F5] transition-transform ${
                        memoryEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Export memories bar */}
                <div className="flex items-center justify-between gap-2 flex-wrap px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#E6E0D6] text-xs">
                  <span className="text-[11px] text-[#6E6961]">
                    {memories.length > 0
                      ? `共 ${memories.length} 条记忆，支持一键备份导出`
                      : '暂无可导出的记忆条目'}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={memories.length === 0}
                      onClick={() => handleExportMemories('json')}
                      title="导出为包含完整字段的 JSON 文件"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] disabled:opacity-45 text-[11px] font-medium text-[#24221F] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>导出 JSON</span>
                    </button>
                    <button
                      type="button"
                      disabled={memories.length === 0}
                      onClick={() => handleExportMemories('md')}
                      title="导出为按时间整理的 Markdown 清单"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] disabled:opacity-45 text-[11px] font-medium text-[#24221F] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>导出 Markdown</span>
                    </button>
                  </div>
                </div>

                <form onSubmit={handleAddMemorySubmit} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newMemoryText}
                    onChange={(e) => setNewMemoryText(e.target.value)}
                    placeholder="手动新增一条记忆…"
                    disabled={addingMemory}
                    className="flex-1 min-w-0 px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF]"
                  />
                  <button
                    type="submit"
                    disabled={addingMemory || !newMemoryText.trim()}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[#FAF8F5] text-xs font-medium shrink-0 cursor-pointer"
                  >
                    {addingMemory ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>新增</span>
                  </button>
                </form>

                {memories.length > 0 && (
                  <div className="relative flex items-center">
                    <Search className="w-3.5 h-3.5 text-[#6E6961] absolute left-3 pointer-events-none" />
                    <input
                      type="text"
                      value={memoryQuery}
                      onChange={(e) => setMemoryQuery(e.target.value)}
                      placeholder={`搜索 ${memories.length} 条记忆…`}
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#FAF8F5]/70 border border-[#E6E0D6] rounded-lg"
                    />
                  </div>
                )}

                <div className="max-h-[420px] overflow-y-auto rounded-xl border border-[#E6E0D6] bg-[#FAF8F5]/50 divide-y divide-[#EFECE6]">
                  {loadingMemories && memories.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#6E6961] flex items-center justify-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>正在加载记忆…</span>
                    </div>
                  ) : filteredMemories.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#6E6961]">
                      {memoryQuery ? '没有匹配的记忆条目' : '暂无已存记忆'}
                    </div>
                  ) : (
                    filteredMemories.map((mem) => {
                      const isEditing = editingMemoryId === mem.id;
                      return (
                        <div key={mem.id} className="px-3.5 py-2.5 flex items-start gap-2">
                          {isEditing ? (
                            <div className="flex-1 flex items-center gap-1.5 min-w-0">
                              <input
                                type="text"
                                autoFocus
                                value={editingMemoryText}
                                onChange={(e) => setEditingMemoryText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void handleCommitEditMemory(mem.id);
                                  if (e.key === 'Escape') setEditingMemoryId(null);
                                }}
                                className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-[#FFFFFF] border border-[#2D2A26]/40 rounded-lg"
                              />
                              <button
                                type="button"
                                onClick={() => void handleCommitEditMemory(mem.id)}
                                className="p-1 text-[#2E7D5B] hover:bg-[#EFECE6] rounded cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMemoryId(null)}
                                className="p-1 text-[#6E6961] hover:bg-[#EFECE6] rounded cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <p className="flex-1 text-xs text-[#24221F] leading-relaxed break-words">
                                {mem.content}
                              </p>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMemoryId(mem.id);
                                    setEditingMemoryText(mem.content);
                                  }}
                                  title="编辑"
                                  className="p-1 rounded text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onDeleteMemory(mem.id)}
                                  title="删除"
                                  className="p-1 rounded text-[#6E6961] hover:text-[#C44536] hover:bg-[#C44536]/8 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            )}

            {tab === 'connection' && (
              <div className="space-y-5">
                {/* Desktop-only local Open WebUI engine status & manual setup card */}
                {inTauriDesktop && localBackend?.supported && (
                  <section className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D6] space-y-3">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <HardDrive className="w-4 h-4 text-[#2D2A26] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-xs font-semibold text-[#24221F]">
                              本地引擎状态（Open WebUI 0.14.2）
                            </h3>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                                localBackend.state === 'running'
                                  ? 'bg-[#2E7D5B]/12 text-[#2E7D5B]'
                                  : localBackend.state === 'starting'
                                    ? 'bg-[#B07D2B]/15 text-[#B07D2B]'
                                    : localBackend.state === 'error'
                                      ? 'bg-[#C44536]/12 text-[#C44536]'
                                      : 'bg-[#E6E0D6] text-[#6E6961]'
                              }`}
                            >
                              {localBackend.stage}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#6E6961] mt-1 font-mono truncate">
                            {localBackend.url ? `地址：${localBackend.url}` : '地址：未运行'}
                            {localBackend.port ? `（端口 ${localBackend.port}）` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        <button
                          type="button"
                          onClick={() => void openDataDir()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] text-[11px] font-medium text-[#24221F] cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>打开目录</span>
                        </button>
                        {(localBackend.state === 'running' || localBackend.state === 'starting') && (
                          <button
                            type="button"
                            disabled={localBusy}
                            onClick={async () => {
                              setLocalBusy(true);
                              setLocalActionError(null);
                              try {
                                const next = await stopBackend();
                                setLocalBackend(next);
                              } catch (err) {
                                setLocalActionError(err instanceof Error ? err.message : String(err));
                              } finally {
                                setLocalBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] disabled:opacity-50 text-[11px] font-medium text-[#C44536] cursor-pointer"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            <span>停止服务</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={localBusy || localBackend.state === 'starting'}
                          onClick={async () => {
                            setLocalBusy(true);
                            setLocalActionError(null);
                            try {
                              const targetDir = draftLocalDir.trim() || localBackend.dataDir;
                              const next = await setupAndStartBackend(targetDir, draftLocalCnMirror);
                              setLocalBackend(next);
                              try {
                                localStorage.setItem('qjchat_desktop_onboarded_v1', '1');
                                localStorage.setItem('qjchat_desktop_mode_v1', 'local');
                              } catch {
                                // ignore
                              }
                            } catch (err) {
                              setLocalActionError(err instanceof Error ? err.message : String(err));
                            } finally {
                              setLocalBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[11px] font-medium text-[#FAF8F5] cursor-pointer"
                        >
                          {localBackend.state === 'stopped' || localBackend.state === 'error' ? (
                            <>
                              <Play className="w-3 h-3 fill-current" />
                              <span>启动本地服务</span>
                            </>
                          ) : (
                            <>
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  localBusy || localBackend.state === 'starting' ? 'animate-spin' : ''
                                }`}
                              />
                              <span>重启</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Data directory picker (preserves existing data/ folder) */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-[#6E6961]">
                        本地数据目录（可直接指定已有 Open WebUI 目录，保留原有 <code className="font-mono">data/</code> 数据）
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={draftLocalDir}
                          disabled={localBusy || localBackend.state === 'starting'}
                          onChange={(e) => setDraftLocalDir(e.target.value)}
                          placeholder="例如：E:\QJchatData"
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] disabled:opacity-60"
                        />
                        <button
                          type="button"
                          disabled={localBusy || localBackend.state === 'starting'}
                          onClick={async () => {
                            try {
                              const chosen = await pickDirectory();
                              if (chosen) setDraftLocalDir(chosen);
                            } catch {
                              // ignore
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] disabled:opacity-50 text-[11px] font-medium text-[#24221F] shrink-0 cursor-pointer"
                        >
                          选择/更改目录
                        </button>
                      </div>
                    </div>

                    {/* Prompt to connect when local backend is running on a different URL */}
                    {localBackend.state === 'running' && localBackend.url && localBackend.url !== baseUrl && (
                      <div className="px-3 py-2 rounded-xl bg-[#2E7D5B]/8 border border-[#2E7D5B]/25 flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#1F543D] truncate">
                          本地服务已就绪（{localBackend.url}），当前仍连接远程节点。
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateConnection(localBackend.url as string)}
                          className="px-2.5 py-1 rounded-lg bg-[#2E7D5B] hover:bg-[#246348] text-white font-medium shrink-0 cursor-pointer"
                        >
                          切换到本地
                        </button>
                      </div>
                    )}

                    {(localActionError || localBackend.error) && (
                      <p className="text-[11px] text-[#C44536] leading-snug">
                        {localActionError || localBackend.error}
                      </p>
                    )}

                    <div className="pt-2 border-t border-[#E6E0D6]/80 space-y-2">
                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <span className="text-[11px] text-[#6E6961]">
                          国内镜像加速（清华 PyPI 源 / HF 镜像，启动/重启后生效）
                        </span>
                        <input
                          type="checkbox"
                          checked={draftLocalCnMirror}
                          disabled={localBusy || localBackend.state === 'starting'}
                          onChange={(e) => setDraftLocalCnMirror(e.target.checked)}
                          className="accent-[#2D2A26] cursor-pointer"
                        />
                      </label>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11px] text-[#6E6961]">
                          开机自动启动本地服务（静默驻留系统托盘，不弹窗打扰）
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={autostartOn}
                          disabled={togglingAutostart}
                          onClick={async () => {
                            setTogglingAutostart(true);
                            try {
                              const next = await setAutostartEnabled(!autostartOn);
                              setAutostartOn(next);
                            } finally {
                              setTogglingAutostart(false);
                            }
                          }}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                            autostartOn ? 'bg-[#2D2A26]' : 'bg-[#D8D2C7]'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#FAF8F5] transition-transform ${
                              autostartOn ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                {/* Desktop-only Cloudflare Quick Tunnel & mobile pairing card */}
                {inTauriDesktop && tunnelStatus?.supported && (
                  <section className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#E6E0D6] space-y-3">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Globe className="w-4 h-4 text-[#2D2A26] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-xs font-semibold text-[#24221F]">
                              手机远程连接（Cloudflare 免费隧道）
                            </h3>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                                tunnelStatus.state === 'running'
                                  ? 'bg-[#2E7D5B]/12 text-[#2E7D5B]'
                                  : tunnelStatus.state === 'starting' || tunnelStatus.state === 'downloading'
                                    ? 'bg-[#B07D2B]/15 text-[#B07D2B]'
                                    : tunnelStatus.state === 'error'
                                      ? 'bg-[#C44536]/12 text-[#C44536]'
                                      : 'bg-[#E6E0D6] text-[#6E6961]'
                              }`}
                            >
                              {tunnelStatus.stage}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#6E6961] mt-1 leading-relaxed">
                            无需注册账号或购买域名，自动生成公网 HTTPS 地址供手机端外网访问本机 Open WebUI。
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {tunnelStatus.state === 'running' ||
                        tunnelStatus.state === 'starting' ||
                        tunnelStatus.state === 'downloading' ? (
                          <button
                            type="button"
                            disabled={tunnelBusy}
                            onClick={async () => {
                              setTunnelBusy(true);
                              setTunnelActionError(null);
                              try {
                                const next = await stopTunnel();
                                setTunnelStatus(next);
                              } catch (err) {
                                setTunnelActionError(err instanceof Error ? err.message : String(err));
                              } finally {
                                setTunnelBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] disabled:opacity-50 text-[11px] font-medium text-[#C44536] cursor-pointer"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            <span>停止隧道</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={tunnelBusy}
                            onClick={async () => {
                              setTunnelBusy(true);
                              setTunnelActionError(null);
                              try {
                                const next = await startTunnel(
                                  localBackend?.port ?? undefined,
                                  draftWorkerUrl.trim() || undefined,
                                );
                                setTunnelStatus(next);
                              } catch (err) {
                                setTunnelActionError(err instanceof Error ? err.message : String(err));
                              } finally {
                                setTunnelBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-50 text-[11px] font-medium text-[#FAF8F5] cursor-pointer"
                          >
                            {tunnelBusy ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Play className="w-3 h-3 fill-current" />
                            )}
                            <span>开启远程隧道</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {tunnelStatus.tunnelUrl && (
                      <div className="p-3 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-[#24221F] truncate">
                            {tunnelStatus.tunnelUrl}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(tunnelStatus.tunnelUrl || '');
                              setCopiedTunnelField('url');
                              window.setTimeout(() => setCopiedTunnelField(null), 1800);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F2EFE9] hover:bg-[#E6E0D6] text-[11px] font-medium text-[#24221F] shrink-0 cursor-pointer"
                          >
                            {copiedTunnelField === 'url' ? (
                              <Check className="w-3 h-3 text-[#2E7D5B]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedTunnelField === 'url' ? '已复制' : '复制网址'}</span>
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-[#E6E0D6]/60">
                          <span className="text-[11px] text-[#6E6961]">
                            {tunnelStatus.syncedToWorker
                              ? '已同步到云端寻址 Worker，手机重启后自动跟新地址'
                              : '复制配对码后在手机端登录页一键粘贴即可连接'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const code = encodePairingCode({
                                url: tunnelStatus.tunnelUrl || '',
                                lanUrl: tunnelStatus.lanUrl || undefined,
                                workerUrl: tunnelStatus.workerUrl || undefined,
                                deviceId: tunnelStatus.deviceId || undefined,
                                readSecret: tunnelStatus.readSecret || undefined,
                              });
                              void navigator.clipboard.writeText(code);
                              setCopiedTunnelField('pair');
                              window.setTimeout(() => setCopiedTunnelField(null), 2000);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-[11px] font-medium shrink-0 cursor-pointer"
                          >
                            {copiedTunnelField === 'pair' ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Link2 className="w-3 h-3" />
                            )}
                            <span>{copiedTunnelField === 'pair' ? '已复制配对码' : '复制手机配对码'}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {(tunnelActionError || tunnelStatus.error) && (
                      <p className="text-[11px] text-[#C44536] leading-snug">
                        {tunnelActionError || tunnelStatus.error}
                      </p>
                    )}

                    {/* Optional Cloudflare Worker auto-resolver for seamless reboot reconnect */}
                    <div className="pt-2 border-t border-[#E6E0D6]/80 space-y-1.5">
                      <label className="block text-[11px] text-[#6E6961]">
                        云端自动寻址 Worker 地址（可选：填写后电脑重启会自动推送新地址给手机，免重新配对）
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={draftWorkerUrl}
                          disabled={savingWorkerUrl}
                          onChange={(e) => setDraftWorkerUrl(e.target.value)}
                          placeholder="https://your-worker.workers.dev"
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] disabled:opacity-60"
                        />
                        <button
                          type="button"
                          disabled={savingWorkerUrl}
                          onClick={async () => {
                            setSavingWorkerUrl(true);
                            setTunnelActionError(null);
                            try {
                              const next = await setTunnelWorkerUrl(draftWorkerUrl.trim());
                              setTunnelStatus(next);
                            } catch (err) {
                              setTunnelActionError(err instanceof Error ? err.message : String(err));
                            } finally {
                              setSavingWorkerUrl(false);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-[#FFFFFF] border border-[#E6E0D6] hover:bg-[#EFECE6] disabled:opacity-50 text-[11px] font-medium text-[#24221F] shrink-0 cursor-pointer"
                        >
                          {savingWorkerUrl ? '保存中…' : '保存'}
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#24221F]">后端配置档（仅本地保存）</h3>
                      <p className="text-[11px] text-[#6E6961] mt-0.5">
                        保存本地服务、公网域名或备用节点，不随账号云同步。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddingProfile((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F2EFE9] hover:bg-[#E6E0D6] text-xs font-medium text-[#24221F] shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>新增配置档</span>
                    </button>
                  </div>

                  {addingProfile && (
                    <form
                      onSubmit={handleCreateProfileSubmit}
                      className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E6E0D6] space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          required
                          value={newProfileName}
                          onChange={(e) => setNewProfileName(e.target.value)}
                          placeholder="名称，如：公网域名 / 家庭备用"
                          className="px-3 py-1.5 text-xs bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
                        />
                        <input
                          type="url"
                          value={newProfileUrl}
                          onChange={(e) => setNewProfileUrl(e.target.value)}
                          placeholder="Base URL（留空走本地代理）"
                          className="px-3 py-1.5 text-xs font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
                        />
                      </div>
                      <input
                        type="password"
                        value={newProfileKey}
                        onChange={(e) => setNewProfileKey(e.target.value)}
                        placeholder="可选：该节点的 API Key（留空则切换后重新登录）"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-[#FFFFFF] border border-[#E6E0D6] rounded-lg"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAddingProfile(false)}
                          className="px-2.5 py-1 rounded-lg text-xs text-[#6E6961] hover:bg-[#EFECE6] cursor-pointer"
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          disabled={savingProfile || !newProfileName.trim()}
                          className="px-3 py-1 rounded-lg bg-[#2D2A26] text-[#FAF8F5] text-xs font-medium disabled:opacity-50 cursor-pointer"
                        >
                          {savingProfile ? '保存中…' : '保存配置档'}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="rounded-xl border border-[#E6E0D6] divide-y divide-[#EFECE6] overflow-hidden">
                    {profiles.map((p) => {
                      const isActive = p.id === activeProfileId;
                      const status = profileStatusMap[p.id];
                      return (
                        <div
                          key={p.id}
                          className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                            isActive ? 'bg-[#F4F1EB]' : 'bg-[#FFFFFF]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-medium text-[#24221F]">{p.name}</span>
                              {isActive && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#2D2A26] text-[#FAF8F5]">
                                  当前
                                </span>
                              )}
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded ${
                                  p.session
                                    ? 'bg-[#2E7D5B]/12 text-[#2E7D5B]'
                                    : 'bg-[#EFECE6] text-[#6E6961]'
                                }`}
                              >
                                {p.session ? '已保存凭证' : '未登录'}
                              </span>
                              {status && (
                                <span
                                  className={`text-[10px] ${
                                    status.ok ? 'text-[#2E7D5B]' : 'text-[#C44536]'
                                  }`}
                                >
                                  {status.text}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-mono text-[#6E6961] truncate mt-0.5">
                              {p.baseUrl || '默认本地代理 (/api → 127.0.0.1:8080)'}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                            <button
                              type="button"
                              disabled={testingProfileId === p.id}
                              onClick={() => void handleTestProfile(p)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[#6E6961] hover:text-[#24221F] hover:bg-[#EFECE6] cursor-pointer"
                            >
                              {testingProfileId === p.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Wifi className="w-3 h-3" />
                              )}
                              <span>测试</span>
                            </button>
                            {!isActive && (
                              <button
                                type="button"
                                onClick={() => onSwitchProfile(p.id)}
                                className="px-2.5 py-1 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-[11px] font-medium cursor-pointer"
                              >
                                切换
                              </button>
                            )}
                            {profiles.length > 1 && (
                              <button
                                type="button"
                                onClick={() => onDeleteProfile(p.id)}
                                title="删除配置档"
                                className="p-1 rounded-lg text-[#6E6961] hover:text-[#C44536] hover:bg-[#C44536]/8 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <hr className="border-[#EFECE6]" />

                <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E6E0D6] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#24221F] truncate">
                      {session.user.name || '已登录用户'}
                      {isAdmin && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-[#2D2A26] text-[#FAF8F5]">
                          管理员
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[#6E6961] truncate mt-0.5">
                      {session.user.email ||
                        (session.mode === 'apiKey'
                          ? 'API Key 模式'
                          : session.mode === 'cookie'
                            ? 'Cookie 安全会话'
                            : 'JWT 会话')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C44536]/30 text-xs font-medium text-[#C44536] hover:bg-[#C44536]/8 shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>退出登录</span>
                  </button>
                </div>

                <form onSubmit={handleSaveConnection} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#24221F] mb-1">
                      当前节点后端地址（Base URL）
                    </label>
                    <input
                      type="url"
                      value={draftBaseUrl}
                      onChange={(e) => setDraftBaseUrl(e.target.value)}
                      placeholder="留空则使用本地开发代理 /api → http://127.0.0.1:8080"
                      className="w-full px-3 py-2 text-xs font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#24221F] mb-1">
                      更换为新的 API Key（可选）
                    </label>
                    <div className="relative flex items-center">
                      <KeyRound className="w-3.5 h-3.5 text-[#6E6961] absolute left-3 pointer-events-none" />
                      <input
                        type="password"
                        value={draftApiKey}
                        onChange={(e) => setDraftApiKey(e.target.value)}
                        placeholder="留空则保持当前登录凭证"
                        className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-[#FAF8F5] border border-[#E6E0D6] rounded-xl"
                      />
                    </div>
                  </div>
                  {connMessage && (
                    <div
                      className={`text-xs rounded-xl px-3 py-2 border ${
                        connMessage.type === 'ok'
                          ? 'text-[#2E7D5B] bg-[#2E7D5B]/8 border-[#2E7D5B]/25'
                          : 'text-[#C44536] bg-[#C44536]/8 border-[#C44536]/25'
                      }`}
                    >
                      {connMessage.text}
                    </div>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingConn}
                      className="px-4 py-1.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-xs font-medium cursor-pointer"
                    >
                      {savingConn ? '正在验证…' : '验证并保存连接'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {isAdmin && tab === 'admin-models' && (
              <AdminModelsPanel
                baseUrl={baseUrl}
                token={session.token}
                onRefreshModels={onRefreshModels}
              />
            )}
            {isAdmin && tab === 'admin-docs' && (
              <AdminDocsPanel baseUrl={baseUrl} token={session.token} />
            )}
            {isAdmin && tab === 'admin-media' && (
              <AdminMediaPanel baseUrl={baseUrl} token={session.token} />
            )}
            {isAdmin && tab === 'admin-security' && (
              <AdminSecurityPanel baseUrl={baseUrl} token={session.token} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
