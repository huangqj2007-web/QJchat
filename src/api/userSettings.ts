import { apiFetch } from './client';
import type { ReasoningEffort, TtsPreferences } from './types';
import type { ToolDefinition } from '../utils/tools';

/**
 * Frontend-only preferences synced across devices under Open WebUI's
 * `user.settings.ui.qjchat` namespace.
 * NOTE: Backend server URL profiles are intentionally excluded (kept strictly local).
 */
export interface QJchatSyncedPreferences {
  version: 1;
  updatedAt: number;
  tools?: ToolDefinition[];
  reasoningEffortByModel?: Record<string, ReasoningEffort>;
  appZoom?: number;
  autoTriggerTools?: boolean;
  showCodeWhileGenerating?: boolean;
  hideCustomAssistants?: boolean;
  tts?: TtsPreferences;
}

interface RawUserSettings {
  ui?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export async function fetchSyncedPreferences(
  baseUrl: string,
  token: string,
): Promise<QJchatSyncedPreferences | null> {
  const raw = await apiFetch<RawUserSettings | null>(baseUrl, '/api/v1/users/user/settings', {
    method: 'GET',
    token,
  });
  const qj = raw?.ui?.qjchat;
  if (!qj || typeof qj !== 'object') return null;
  return qj as QJchatSyncedPreferences;
}

/**
 * Strictly performs GET-merge-POST on `/api/v1/users/user/settings` so native
 * Open WebUI `ui` fields are never overwritten or lost.
 */
export async function saveSyncedPreferences(
  baseUrl: string,
  token: string,
  prefs: QJchatSyncedPreferences,
): Promise<void> {
  let existing: RawUserSettings = {};
  try {
    const res = await apiFetch<RawUserSettings | null>(baseUrl, '/api/v1/users/user/settings', {
      method: 'GET',
      token,
    });
    if (res && typeof res === 'object') {
      existing = res;
    }
  } catch {
    existing = {};
  }

  const existingUi =
    existing.ui && typeof existing.ui === 'object' ? { ...existing.ui } : {};

  const payload: RawUserSettings = {
    ...existing,
    ui: {
      ...existingUi,
      qjchat: {
        ...prefs,
        version: 1,
        updatedAt: Date.now(),
      },
    },
  };

  await apiFetch<unknown>(baseUrl, '/api/v1/users/user/settings/update', {
    method: 'POST',
    token,
    body: JSON.stringify(payload),
  });
}
