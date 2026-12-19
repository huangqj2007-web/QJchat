import type { AuthSession, BackendProfile, ReasoningEffort, TtsPreferences } from '../api';
import { DEFAULT_TOOLS, type ToolDefinition } from './tools';

const KEYS = {
  session: 'qjchat_session_v1',
  savedCreds: 'qjchat_saved_creds_v1',
  baseUrl: 'qjchat_base_url_v1',
  customInstructions: 'qjchat_custom_instructions_v1',
  selectedModel: 'qjchat_selected_model_v1',
  reasoningEffortByModel: 'qjchat_reasoning_effort_by_model_v1',
  sidebarOpen: 'qjchat_sidebar_open_v1',
  memoryEnabled: 'qjchat_memory_enabled_v1',
  hideCustomAssistants: 'qjchat_hide_custom_assistants_v1',
  backendProfiles: 'qjchat_backend_profiles_v1',
  activeProfileId: 'qjchat_active_profile_id_v1',
  showCodeWhileGenerating: 'qjchat_show_code_while_generating_v1',
  autoTriggerTools: 'qjchat_auto_trigger_tools_v1',
  appZoom: 'qjchat_app_zoom_v1',
  tools: 'qjchat_tools_v1',
  studyUnpinnedMigrated: 'qjchat_study_unpinned_v1',
  ttsPrefs: 'qjchat_tts_prefs_v1',
  studyNotes: 'qjchat_study_notes_v1',
} as const;

const VALID_EFFORTS: readonly ReasoningEffort[] = [
  'default',
  'none',
  'low',
  'medium',
  'high',
  'xhigh',
];

function isValidReasoningEffort(val: unknown): val is ReasoningEffort {
  return typeof val === 'string' && (VALID_EFFORTS as readonly string[]).includes(val);
}

export function loadSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(KEYS.session);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (
      parsed &&
      ((typeof parsed.token === 'string' && parsed.token.trim().length > 0) ||
        (parsed.mode === 'cookie' && parsed.user && typeof parsed.user.id === 'string'))
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(KEYS.session);
    } else {
      localStorage.setItem(KEYS.session, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface SavedLoginCredentials {
  baseUrl: string;
  email: string;
  password: string;
  savedAt: number;
}

export function loadSavedCredentials(expectedBaseUrl?: string): SavedLoginCredentials | null {
  try {
    const raw = localStorage.getItem(KEYS.savedCreds);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedLoginCredentials>;
    if (
      !parsed ||
      typeof parsed.email !== 'string' ||
      !parsed.email.trim() ||
      typeof parsed.password !== 'string' ||
      !parsed.password
    ) {
      return null;
    }
    const storedUrl = typeof parsed.baseUrl === 'string' ? parsed.baseUrl.trim().replace(/\/+$/, '') : '';
    if (expectedBaseUrl !== undefined) {
      const normExpected = expectedBaseUrl.trim().replace(/\/+$/, '');
      if (storedUrl !== normExpected) return null;
    }
    return {
      baseUrl: storedUrl,
      email: parsed.email.trim(),
      password: parsed.password,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveSavedCredentials(creds: Omit<SavedLoginCredentials, 'savedAt'>): void {
  try {
    localStorage.setItem(
      KEYS.savedCreds,
      JSON.stringify({
        baseUrl: creds.baseUrl.trim().replace(/\/+$/, ''),
        email: creds.email.trim(),
        password: creds.password,
        savedAt: Date.now(),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSavedCredentials(): void {
  try {
    localStorage.removeItem(KEYS.savedCreds);
  } catch {
    // Ignore
  }
}

export function loadBaseUrl(): string {
  try {
    return localStorage.getItem(KEYS.baseUrl) || '';
  } catch {
    return '';
  }
}

export function saveBaseUrl(baseUrl: string): void {
  try {
    const trimmed = baseUrl.trim().replace(/\/+$/, '');
    if (!trimmed) {
      localStorage.removeItem(KEYS.baseUrl);
    } else {
      localStorage.setItem(KEYS.baseUrl, trimmed);
    }
  } catch {
    // Ignore
  }
}

export function loadCustomInstructions(): string {
  try {
    return localStorage.getItem(KEYS.customInstructions) || '';
  } catch {
    return '';
  }
}

export function saveCustomInstructions(text: string): void {
  try {
    localStorage.setItem(KEYS.customInstructions, text);
  } catch {
    // Ignore
  }
}

export function loadSelectedModel(): string {
  try {
    return localStorage.getItem(KEYS.selectedModel) || '';
  } catch {
    return '';
  }
}

export function saveSelectedModel(modelId: string): void {
  try {
    localStorage.setItem(KEYS.selectedModel, modelId);
  } catch {
    // Ignore
  }
}

export function loadAllReasoningEfforts(): Record<string, ReasoningEffort> {
  try {
    const raw = localStorage.getItem(KEYS.reasoningEffortByModel);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, ReasoningEffort> = {};
    for (const [k, v] of Object.entries(parsed || {})) {
      if (isValidReasoningEffort(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveAllReasoningEfforts(map: Record<string, ReasoningEffort>): void {
  try {
    localStorage.setItem(KEYS.reasoningEffortByModel, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function loadModelReasoningEffort(modelId: string): ReasoningEffort {
  if (!modelId) return 'default';
  try {
    const raw = localStorage.getItem(KEYS.reasoningEffortByModel);
    if (!raw) return 'default';
    const map = JSON.parse(raw) as Record<string, unknown>;
    const val = map?.[modelId];
    return isValidReasoningEffort(val) ? val : 'default';
  } catch {
    return 'default';
  }
}

export function saveModelReasoningEffort(modelId: string, effort: ReasoningEffort): void {
  if (!modelId) return;
  try {
    const raw = localStorage.getItem(KEYS.reasoningEffortByModel);
    const map: Record<string, ReasoningEffort> = raw ? (JSON.parse(raw) as Record<string, ReasoningEffort>) : {};
    map[modelId] = effort;
    localStorage.setItem(KEYS.reasoningEffortByModel, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

export function loadSidebarOpen(): boolean {
  try {
    const raw = localStorage.getItem(KEYS.sidebarOpen);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function saveSidebarOpen(open: boolean): void {
  try {
    localStorage.setItem(KEYS.sidebarOpen, String(open));
  } catch {
    // Ignore
  }
}

export function loadMemoryEnabled(): boolean {
  try {
    const raw = localStorage.getItem(KEYS.memoryEnabled);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function saveMemoryEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.memoryEnabled, String(enabled));
  } catch {
    // Ignore
  }
}

export function loadHideCustomAssistants(): boolean {
  try {
    return localStorage.getItem(KEYS.hideCustomAssistants) === 'true';
  } catch {
    return false;
  }
}

export function saveHideCustomAssistants(hide: boolean): void {
  try {
    localStorage.setItem(KEYS.hideCustomAssistants, String(hide));
  } catch {
    // Ignore
  }
}

export function loadBackendProfiles(): BackendProfile[] {
  try {
    const raw = localStorage.getItem(KEYS.backendProfiles);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as BackendProfile[]) : [];
  } catch {
    return [];
  }
}

export function saveBackendProfiles(profiles: BackendProfile[]): void {
  try {
    localStorage.setItem(KEYS.backendProfiles, JSON.stringify(profiles));
  } catch {
    // Ignore
  }
}

export function loadActiveProfileId(): string {
  try {
    return localStorage.getItem(KEYS.activeProfileId) || '';
  } catch {
    return '';
  }
}

export function saveActiveProfileId(id: string): void {
  try {
    if (!id) localStorage.removeItem(KEYS.activeProfileId);
    else localStorage.setItem(KEYS.activeProfileId, id);
  } catch {
    // Ignore
  }
}

export function loadShowCodeWhileGenerating(): boolean {
  try {
    return localStorage.getItem(KEYS.showCodeWhileGenerating) === 'true';
  } catch {
    return false;
  }
}

export function saveShowCodeWhileGenerating(show: boolean): void {
  try {
    localStorage.setItem(KEYS.showCodeWhileGenerating, String(show));
  } catch {
    // Ignore
  }
}

export function loadAutoTriggerTools(): boolean {
  try {
    const raw = localStorage.getItem(KEYS.autoTriggerTools);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

export function saveAutoTriggerTools(enabled: boolean): void {
  try {
    localStorage.setItem(KEYS.autoTriggerTools, String(enabled));
  } catch {
    // Ignore
  }
}

export function loadAppZoom(): number {
  try {
    const raw = localStorage.getItem(KEYS.appZoom);
    const num = raw ? Number(raw) : 100;
    if (!Number.isFinite(num)) return 100;
    return Math.min(150, Math.max(80, Math.round(num)));
  } catch {
    return 100;
  }
}

export function saveAppZoom(zoom: number): void {
  try {
    localStorage.setItem(KEYS.appZoom, String(Math.min(150, Math.max(80, Math.round(zoom)))));
  } catch {
    // Ignore
  }
}

export function loadTools(): ToolDefinition[] {
  try {
    const raw = localStorage.getItem(KEYS.tools);
    if (!raw) return DEFAULT_TOOLS.map((t) => ({ ...t }));
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_TOOLS.map((t) => ({ ...t }));
    }
    const valid = (parsed as ToolDefinition[]).filter(
      (t) => t && typeof t.id === 'string' && typeof t.name === 'string',
    );
    if (valid.length === 0) return DEFAULT_TOOLS.map((t) => ({ ...t }));
    // One-time migration: unpin Study Mode from default bottom toolbar (keeps @study trigger)
    if (!localStorage.getItem(KEYS.studyUnpinnedMigrated)) {
      localStorage.setItem(KEYS.studyUnpinnedMigrated, '1');
      const migrated = valid.map((t) =>
        t.kind === 'builtin-study' ? { ...t, visible: false } : t,
      );
      localStorage.setItem(KEYS.tools, JSON.stringify(migrated));
      return migrated;
    }
    return valid;
  } catch {
    return DEFAULT_TOOLS.map((t) => ({ ...t }));
  }
}

export function saveTools(tools: ToolDefinition[]): void {
  try {
    localStorage.setItem(KEYS.tools, JSON.stringify(tools));
  } catch {
    // Ignore
  }
}

export function loadTtsPrefs(): TtsPreferences {
  try {
    const raw = localStorage.getItem(KEYS.ttsPrefs);
    if (!raw) return { engine: 'auto', voice: 'zh-CN-XiaoxiaoNeural', rate: 1.0 };
    const p = JSON.parse(raw) as Partial<TtsPreferences>;
    const engine = p.engine === 'backend' || p.engine === 'browser' ? p.engine : 'auto';
    const voice = typeof p.voice === 'string' && p.voice.trim() ? p.voice.trim() : 'zh-CN-XiaoxiaoNeural';
    const rate =
      typeof p.rate === 'number' && Number.isFinite(p.rate)
        ? Math.min(1.5, Math.max(0.8, Number(p.rate.toFixed(1))))
        : 1.0;
    return { engine, voice, rate };
  } catch {
    return { engine: 'auto', voice: 'zh-CN-XiaoxiaoNeural', rate: 1.0 };
  }
}

export function saveTtsPrefs(prefs: TtsPreferences): void {
  try {
    localStorage.setItem(KEYS.ttsPrefs, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

export function loadStudyNote(scope: string): string {
  try {
    const raw = localStorage.getItem(KEYS.studyNotes);
    if (!raw) return '';
    const map = JSON.parse(raw) as Record<string, string>;
    return typeof map?.[scope] === 'string' ? map[scope] : '';
  } catch {
    return '';
  }
}

export function saveStudyNote(scope: string, content: string): void {
  try {
    const raw = localStorage.getItem(KEYS.studyNotes);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[scope] = content;
    localStorage.setItem(KEYS.studyNotes, JSON.stringify(map));
  } catch {
    // Ignore
  }
}
