export interface InstallPrefs {
  autoSetupLocal: boolean;
}

export interface LocalBackendStatus {
  supported: boolean;
  state: 'stopped' | 'starting' | 'running' | 'error';
  stage: string;
  port: number | null;
  url: string | null;
  dataDir: string;
  useCnMirror: boolean;
  error: string | null;
}

export interface LocalBackendLogEvent {
  line: string;
  stream: 'stdout' | 'stderr' | 'system';
}

const UNSUPPORTED_STATUS: LocalBackendStatus = {
  supported: false,
  state: 'stopped',
  stage: '不支持',
  port: null,
  url: null,
  dataDir: '',
  useCnMirror: true,
  error: null,
};

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isTauriMobile(): boolean {
  if (!isTauriRuntime()) return false;
  return /android|iphone|ipad|ipod/i.test(navigator.userAgent || '');
}

export function isTauriDesktop(): boolean {
  return isTauriRuntime() && !isTauriMobile();
}

export async function getInstallPrefs(): Promise<InstallPrefs> {
  if (!isTauriDesktop()) return { autoSetupLocal: false };
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<InstallPrefs>('get_install_prefs');
  } catch {
    return { autoSetupLocal: false };
  }
}

export async function getBackendStatus(): Promise<LocalBackendStatus> {
  if (!isTauriRuntime()) return UNSUPPORTED_STATUS;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<LocalBackendStatus>('get_backend_status');
}

export async function setupAndStartBackend(
  dataDir: string,
  useCnMirror: boolean,
): Promise<LocalBackendStatus> {
  if (!isTauriDesktop()) return UNSUPPORTED_STATUS;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<LocalBackendStatus>('setup_and_start_backend', { dataDir, useCnMirror });
}

export async function stopBackend(): Promise<LocalBackendStatus> {
  if (!isTauriDesktop()) return UNSUPPORTED_STATUS;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<LocalBackendStatus>('stop_backend');
}

export async function restartBackend(): Promise<LocalBackendStatus> {
  if (!isTauriDesktop()) return UNSUPPORTED_STATUS;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<LocalBackendStatus>('restart_backend');
}

export async function openDataDir(): Promise<void> {
  if (!isTauriDesktop()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_data_dir');
}

export async function pickDirectory(): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string | null>('pick_directory');
}

export async function listenBackendStatus(
  cb: (status: LocalBackendStatus) => void,
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen<LocalBackendStatus>('backend-status', (ev) => cb(ev.payload));
}

export async function listenBackendLog(
  cb: (entry: LocalBackendLogEvent) => void,
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen<LocalBackendLogEvent>('backend-log', (ev) => cb(ev.payload));
}

export interface TunnelStatus {
  supported: boolean;
  enabled: boolean;
  state: 'stopped' | 'downloading' | 'starting' | 'running' | 'error';
  stage: string;
  tunnelUrl: string | null;
  lanUrl: string | null;
  deviceId: string;
  readSecret: string;
  workerUrl: string;
  syncedToWorker: boolean;
  error: string | null;
}

const UNSUPPORTED_TUNNEL: TunnelStatus = {
  supported: false,
  enabled: false,
  state: 'stopped',
  stage: '不支持',
  tunnelUrl: null,
  lanUrl: null,
  deviceId: '',
  readSecret: '',
  workerUrl: '',
  syncedToWorker: false,
  error: null,
};

export async function getTunnelStatus(): Promise<TunnelStatus> {
  if (!isTauriDesktop()) return UNSUPPORTED_TUNNEL;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<TunnelStatus>('get_tunnel_status');
}

export async function startTunnel(port?: number, workerUrl?: string): Promise<TunnelStatus> {
  if (!isTauriDesktop()) return UNSUPPORTED_TUNNEL;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<TunnelStatus>('start_tunnel', {
    port: port ?? null,
    workerUrl: workerUrl ?? null,
  });
}

export async function stopTunnel(): Promise<TunnelStatus> {
  if (!isTauriDesktop()) return UNSUPPORTED_TUNNEL;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<TunnelStatus>('stop_tunnel');
}

export async function setTunnelWorkerUrl(workerUrl: string): Promise<TunnelStatus> {
  if (!isTauriDesktop()) return UNSUPPORTED_TUNNEL;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<TunnelStatus>('set_tunnel_worker_url', { workerUrl });
}

export async function listenTunnelStatus(
  cb: (status: TunnelStatus) => void,
): Promise<() => void> {
  if (!isTauriDesktop()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen<TunnelStatus>('tunnel-status', (ev) => cb(ev.payload));
}

export async function isAutostartEnabled(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const { isEnabled } = await import('@tauri-apps/plugin-autostart');
    return await isEnabled();
  } catch {
    return false;
  }
}

export async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  const { enable, disable, isEnabled } = await import('@tauri-apps/plugin-autostart');
  if (enabled) {
    await enable();
  } else {
    await disable();
  }
  return isEnabled();
}
