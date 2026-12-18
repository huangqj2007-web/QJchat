import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Globe,
  HardDrive,
  Loader2,
  Terminal,
} from 'lucide-react';
import {
  getBackendStatus,
  listenBackendLog,
  listenBackendStatus,
  pickDirectory,
  setAutostartEnabled,
  setupAndStartBackend,
  startTunnel,
  type LocalBackendLogEvent,
  type LocalBackendStatus,
} from '../utils/tauri';

interface DesktopOnboardingProps {
  onLocalReady: (url: string) => void;
  onChooseRemote: () => void;
}

export const DesktopOnboarding: React.FC<DesktopOnboardingProps> = ({
  onLocalReady,
  onChooseRemote,
}) => {
  const [dataDir, setDataDir] = useState('');
  const [useCnMirror, setUseCnMirror] = useState(true);
  const [autoStart, setAutoStart] = useState(true);
  const [enableTunnel, setEnableTunnel] = useState(true);
  const enableTunnelRef = useRef(true);
  enableTunnelRef.current = enableTunnel;
  const [status, setStatus] = useState<LocalBackendStatus | null>(null);
  const [logs, setLogs] = useState<LocalBackendLogEvent[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);
  const [invokeError, setInvokeError] = useState<string | null>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let unlistenStatus: (() => void) | null = null;
    let unlistenLog: (() => void) | null = null;
    let active = true;

    (async () => {
      try {
        const cur = await getBackendStatus();
        if (!active) return;
        setStatus(cur);
        if (cur.dataDir) setDataDir(cur.dataDir);
        setUseCnMirror(cur.useCnMirror);
        if (cur.state === 'running' && cur.url) {
          onLocalReady(cur.url);
          return;
        }
      } catch {
        // ignore
      }

      unlistenStatus = await listenBackendStatus((next) => {
        if (!active) return;
        setStatus(next);
        if (next.state === 'error') {
          setLogsOpen(true);
        }
        if (next.state === 'running' && next.url) {
          if (enableTunnelRef.current) {
            void startTunnel(next.port ?? undefined).catch(() => {});
          }
          window.setTimeout(() => {
            if (active && next.url) onLocalReady(next.url);
          }, 600);
        }
      });

      unlistenLog = await listenBackendLog((entry) => {
        if (!active) return;
        setLogs((prev) => [...prev.slice(-240), entry]);
      });
    })();

    return () => {
      active = false;
      unlistenStatus?.();
      unlistenLog?.();
    };
  }, [onLocalReady]);

  useEffect(() => {
    if (logsOpen) {
      logEndRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [logs, logsOpen]);

  const handlePickDir = async () => {
    try {
      const chosen = await pickDirectory();
      if (chosen) setDataDir(chosen);
    } catch {
      // ignore
    }
  };

  const handleStart = async (mirrorOverride?: boolean) => {
    const effectiveMirror = mirrorOverride ?? useCnMirror;
    if (mirrorOverride !== undefined) {
      setUseCnMirror(mirrorOverride);
    }
    setInvokeError(null);
    setLogs([]);
    try {
      await setAutostartEnabled(autoStart).catch(() => {});
      const next = await setupAndStartBackend(dataDir, effectiveMirror);
      setStatus(next);
    } catch (err) {
      setInvokeError(err instanceof Error ? err.message : String(err));
      setLogsOpen(true);
    }
  };

  const isStarting = status?.state === 'starting';
  const isRunning = status?.state === 'running';
  const displayError = invokeError || (status?.state === 'error' ? status.error : null);
  const combinedLogsText = logs.map((l) => l.line).join('\n') + '\n' + (displayError || '');
  const isMirrorTlsConflict =
    useCnMirror &&
    Boolean(displayError) &&
    /tls handshake eof|pypi\.tuna|hf-mirror|failed to download|error sending request|ssl|certificate/i.test(
      combinedLogsText,
    );

  return (
    <div className="h-full w-full overflow-y-auto bg-[#FAF8F5] flex flex-col px-4 py-10 sm:py-14">
      <div className="w-full max-w-[500px] m-auto space-y-6">
        <div className="text-center">
          <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-[#24221F]">QJchat</h1>
          <p className="mt-2 text-sm text-[#6E6961]">选择你的后端连接方式以开始使用</p>
        </div>

        {/* Option 1: One-click local Open WebUI 0.14.2 */}
        <div className="bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl p-6 shadow-[0_6px_28px_rgba(36,34,31,0.04)] space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#F2EFE9] border border-[#E6E1D8] flex items-center justify-center shrink-0">
              <HardDrive className="w-4 h-4 text-[#2D2A26]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#24221F]">本机一键部署 Open WebUI</h2>
              <p className="text-xs text-[#6E6961] mt-0.5 leading-relaxed">
                通过内置 <code className="font-mono">uv</code> 自动准备 Python 3.12 与 Open WebUI 0.14.2，无黑窗运行，全部缓存与数据隔离在指定目录内。
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-[#6E6961] mb-1.5">
                数据与环境存放目录（可自由选盘，避免占用 C 盘）
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={dataDir}
                  disabled={isStarting || isRunning}
                  onChange={(e) => setDataDir(e.target.value)}
                  placeholder="例如：E:\QJchatData"
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] focus:outline-none focus:border-[#2D2A26] disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={isStarting || isRunning}
                  onClick={() => void handlePickDir()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#F2EFE9] hover:bg-[#E6E1D8] disabled:opacity-50 text-xs font-medium text-[#24221F] shrink-0 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>选择目录</span>
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#24221F] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useCnMirror}
                disabled={isStarting || isRunning}
                onChange={(e) => setUseCnMirror(e.target.checked)}
                className="accent-[#2D2A26]"
              />
              <span>启用国内镜像加速（清华 PyPI 源 / HF 镜像，推荐）</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-[#24221F] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoStart}
                disabled={isStarting || isRunning}
                onChange={(e) => setAutoStart(e.target.checked)}
                className="accent-[#2D2A26]"
              />
              <span>开机自动启动本地服务（后台静默运行，不弹窗打扰）</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-[#24221F] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={enableTunnel}
                disabled={isStarting || isRunning}
                onChange={(e) => setEnableTunnel(e.target.checked)}
                className="accent-[#2D2A26]"
              />
              <span>同时自动开启 Cloudflare 免费远程隧道（供手机随时远程连接）</span>
            </label>
          </div>

          {/* Live stage status */}
          {(isStarting || isRunning) && status && (
            <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#24221F]">
                {isRunning ? (
                  <CheckCircle2 className="w-4 h-4 text-[#2E7D5B] shrink-0" />
                ) : (
                  <Loader2 className="w-4 h-4 animate-spin text-[#B07D2B] shrink-0" />
                )}
                <span className="truncate">{status.stage}</span>
              </div>
              {isStarting && (
                <div className="w-full h-1.5 rounded-full bg-[#E6E1D8] overflow-hidden">
                  <div className="h-full w-2/3 bg-[#2D2A26] rounded-full animate-pulse" />
                </div>
              )}
              {isStarting && (
                <p className="text-[11px] text-[#6E6961]">
                  首次部署需下载 Python 3.12 与依赖包，耗时视网络情况约 1–5 分钟，后续启动仅需数秒。
                </p>
              )}
            </div>
          )}

          {displayError && (
            <div className="p-3 rounded-xl bg-[#C44536]/8 border border-[#C44536]/25 space-y-2 text-xs text-[#C44536]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  {isMirrorTlsConflict && (
                    <p className="font-medium text-[#24221F]">
                      检测到代理环境与国内镜像冲突，建议关闭国内镜像后重试。
                    </p>
                  )}
                  <span className="leading-relaxed break-words block">{displayError}</span>
                </div>
              </div>
              {isMirrorTlsConflict && (
                <button
                  type="button"
                  onClick={() => void handleStart(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-xs font-medium cursor-pointer"
                >
                  <span>关闭镜像并立即重试</span>
                </button>
              )}
            </div>
          )}

          {/* Collapsible logs */}
          {(logs.length > 0 || isStarting) && (
            <div className="border border-[#E6E1D8] rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setLogsOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2 bg-[#F4F1EB] text-[11px] font-medium text-[#6E6961] hover:text-[#24221F] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5" />
                  <span>安装与启动日志（{logs.length} 行）</span>
                </span>
                {logsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
              {logsOpen && (
                <div className="max-h-48 overflow-y-auto bg-[#F3F0EA] p-3 text-[11px] font-mono leading-relaxed text-[#24221F] space-y-0.5">
                  {logs.length === 0 ? (
                    <p className="text-[#8E887E]">等待输出…</p>
                  ) : (
                    logs.map((entry, idx) => (
                      <div
                        key={idx}
                        className={`break-all whitespace-pre-wrap ${
                          entry.stream === 'system' ? 'text-[#2E7D5B]' : 'text-[#24221F]'
                        }`}
                      >
                        {entry.line}
                      </div>
                    ))
                  )}
                  <div ref={logEndRef} />
                </div>
              )}
            </div>
          )}

          {isRunning && status?.url ? (
            <button
              type="button"
              onClick={() => onLocalReady(status.url as string)}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#2E7D5B] hover:bg-[#246348] text-white text-sm font-medium cursor-pointer"
            >
              <span>立即进入 QJchat</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={isStarting}
              onClick={() => void handleStart()}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-sm font-medium cursor-pointer"
            >
              {isStarting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>正在部署并启动…</span>
                </>
              ) : (
                <span>{displayError ? '重试部署并启动' : '开始一键部署并启动'}</span>
              )}
            </button>
          )}
        </div>

        {/* Option 2: Remote server */}
        <button
          type="button"
          disabled={isStarting}
          onClick={onChooseRemote}
          className="w-full flex items-center justify-between gap-3 px-5 py-4 rounded-2xl bg-[#FFFFFF] hover:bg-[#F2EFE9]/70 border border-[#E6E1D8] disabled:opacity-50 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Globe className="w-4 h-4 text-[#6E6961] shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#24221F]">仅连接远程服务器</p>
              <p className="text-xs text-[#6E6961] mt-0.5">
                已有公网域名或局域网 Open WebUI 实例，直接填写地址登录
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#6E6961] shrink-0" />
        </button>
      </div>
    </div>
  );
};
