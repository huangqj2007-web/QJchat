import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  Server,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  getServerConfig,
  signInWithPassword,
  signup,
  verifySession,
  type AuthSession,
  type ServerConfig,
} from '../api';
import { decodePairingCode, savePairResolver } from '../utils/pairing';
import {
  clearSavedCredentials,
  loadSavedCredentials,
  saveSavedCredentials,
} from '../utils/storage';
import { isTauriRuntime } from '../utils/tauri';

interface LoginViewProps {
  initialBaseUrl: string;
  onSuccess: (session: AuthSession, baseUrl: string) => void;
}

type AuthTab = 'password' | 'signup' | 'apiKey';

export const LoginView: React.FC<LoginViewProps> = ({ initialBaseUrl, onSuccess }) => {
  const inTauri = isTauriRuntime();
  const existingCreds = loadSavedCredentials(initialBaseUrl);
  const [authTab, setAuthTab] = useState<AuthTab>('password');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(existingCreds?.email || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [rememberAutoLogin, setRememberAutoLogin] = useState<boolean>(inTauri || Boolean(existingCreds));
  const [baseUrl, setBaseUrl] = useState(initialBaseUrl);
  const [showAdvanced, setShowAdvanced] = useState(Boolean(initialBaseUrl) || inTauri);
  const [showPairInput, setShowPairInput] = useState(false);
  const [pairCodeInput, setPairCodeInput] = useState('');
  const [pairNotice, setPairNotice] = useState<string | null>(null);
  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBaseUrl(initialBaseUrl);
    if (initialBaseUrl) setShowAdvanced(true);
  }, [initialBaseUrl]);

  // Auto-probe /api/config to detect fresh uninitialized Open WebUI instances (onboarding)
  useEffect(() => {
    const normalized = baseUrl.trim().replace(/\/+$/, '');
    if (inTauri && !/^https?:\/\/.+/i.test(normalized)) {
      setServerConfig(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const cfg = await getServerConfig(normalized);
        if (cancelled) return;
        setServerConfig(cfg);
        if (cfg.onboarding) {
          setAuthTab((prev) => (prev === 'apiKey' ? prev : 'signup'));
        }
      } catch {
        if (!cancelled) setServerConfig(null);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [baseUrl, inTauri]);

  const isOnboarding = Boolean(serverConfig?.onboarding);
  const signupAllowed = isOnboarding || serverConfig?.enableSignup !== false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const normalizedUrl = baseUrl.trim().replace(/\/+$/, '');
      if (inTauri && !/^https?:\/\/.+/i.test(normalizedUrl)) {
        setError(
          '桌面端 / 移动端请填写完整的 Open WebUI 服务器地址（例如 http://127.0.0.1:8080 或 https://your-domain.com）。',
        );
        setShowAdvanced(true);
        setLoading(false);
        return;
      }

      let session: AuthSession;
      if (authTab === 'signup') {
        if (!signupAllowed) {
          setError('管理员已关闭新用户注册，请联系管理员或直接登录。');
          setLoading(false);
          return;
        }
        if (!name.trim()) {
          setError('请输入昵称或姓名。');
          setLoading(false);
          return;
        }
        if (!email.trim() || !password) {
          setError('请输入邮箱和密码。');
          setLoading(false);
          return;
        }
        if (password !== confirmPassword) {
          setError('两次输入的密码不一致，请重新确认。');
          setLoading(false);
          return;
        }
        session = await signup(normalizedUrl, name, email, password);
        if (rememberAutoLogin) {
          saveSavedCredentials({ baseUrl: normalizedUrl, email, password });
        } else {
          clearSavedCredentials();
        }
      } else if (authTab === 'password') {
        if (!email.trim() || !password) {
          setError('请输入邮箱和密码。');
          setLoading(false);
          return;
        }
        session = await signInWithPassword(normalizedUrl, email, password);
        if (rememberAutoLogin) {
          saveSavedCredentials({ baseUrl: normalizedUrl, email, password });
        } else {
          clearSavedCredentials();
        }
      } else {
        if (!apiKey.trim()) {
          setError('请输入 Open WebUI API Key。');
          setLoading(false);
          return;
        }
        session = await verifySession(normalizedUrl, apiKey, 'apiKey');
        clearSavedCredentials();
      }
      onSuccess(session, normalizedUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : authTab === 'signup'
            ? '注册失败，请检查填写信息或后端配置。'
            : '登录失败，请检查账号或后端连接。',
      );
    } finally {
      setLoading(false);
    }
  };

  const subtitle =
    authTab === 'signup'
      ? isOnboarding
        ? '创建你的管理员账号'
        : '注册一个新的 Open WebUI 账号'
      : authTab === 'apiKey'
        ? '使用个人 API Key 连接后端'
        : '使用你的 Open WebUI 账号登录';

  return (
    <div className="h-full w-full overflow-y-auto bg-[#FAF8F5] flex flex-col px-4 py-10 sm:py-12">
      <div className="w-full max-w-[408px] m-auto">
        {/* Minimal typographic wordmark */}
        <div className="text-center mb-7">
          <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-[#24221F]">QJchat</h1>
          <p className="mt-2 text-sm text-[#6E6961]">{subtitle}</p>
        </div>

        {/* Floating login/signup card */}
        <div className="bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl p-6 sm:p-7 shadow-[0_6px_28px_rgba(36,34,31,0.04)]">
          {authTab === 'signup' && isOnboarding && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#F4F1EB] border border-[#E6E0D6] flex items-start gap-2 text-xs text-[#24221F]">
              <ShieldCheck className="w-4 h-4 text-[#2E7D5B] shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                检测到全新部署的空实例，<strong>首个注册账号将自动成为本机管理员</strong>。
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {authTab === 'signup' && (
              <div>
                <label
                  htmlFor="login-name"
                  className="block text-xs font-medium text-[#6E6961] mb-1.5"
                >
                  昵称 / 姓名
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#6E6961] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：管理员"
                    disabled={loading}
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] transition-colors"
                  />
                </div>
              </div>
            )}

            {authTab !== 'apiKey' ? (
              <>
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-medium text-[#6E6961] mb-1.5"
                  >
                    邮箱地址
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#6E6961] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      disabled={loading}
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-[#6E6961] mb-1.5"
                  >
                    密码
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={authTab === 'signup' ? '设置登录密码' : '输入密码'}
                    disabled={loading}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] transition-colors"
                  />
                </div>

                {authTab === 'signup' && (
                  <div>
                    <label
                      htmlFor="login-confirm-password"
                      className="block text-xs font-medium text-[#6E6961] mb-1.5"
                    >
                      确认密码
                    </label>
                    <input
                      id="login-confirm-password"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="再次输入密码"
                      disabled={loading}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] transition-colors"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2 pt-0.5 text-xs text-[#6E6961] select-none cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberAutoLogin}
                    onChange={(e) => setRememberAutoLogin(e.target.checked)}
                    disabled={loading}
                    className="w-3.5 h-3.5 rounded border-[#D4CEC3] accent-[#24221F] cursor-pointer"
                  />
                  <span>自动保持登录（凭证过期或切换云端模式时自动重登）</span>
                </label>
              </>
            ) : (
              <div>
                <label
                  htmlFor="login-apikey"
                  className="block text-xs font-medium text-[#6E6961] mb-1.5"
                >
                  Open WebUI API Key
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#6E6961] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-apikey"
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-..."
                    disabled={loading}
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] transition-colors"
                  />
                </div>
              </div>
            )}

            {/* Collapsible backend URL & PC pairing code */}
            <div className="pt-0.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#6E6961] hover:text-[#24221F] transition-colors cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>后端服务器地址</span>
                  {showAdvanced ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPairInput((v) => !v);
                    setPairNotice(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs text-[#6E6961] hover:text-[#24221F] transition-colors cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>粘贴电脑配对码</span>
                </button>
              </div>

              {showPairInput && (
                <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] space-y-2">
                  <label className="block text-[11px] font-medium text-[#6E6961]">
                    粘贴电脑端「设置 → 连接配置档」复制的配对码（qjchat://pair?...）
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={pairCodeInput}
                      onChange={(e) => setPairCodeInput(e.target.value)}
                      placeholder="qjchat://pair?data=..."
                      disabled={loading}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-[#FFFFFF] border border-[#E6E1D8] rounded-lg text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = decodePairingCode(pairCodeInput);
                        if (!parsed) {
                          setError('配对码格式无效，请从电脑端重新复制。');
                          return;
                        }
                        setError(null);
                        setBaseUrl(parsed.url);
                        setShowAdvanced(true);
                        if (parsed.workerUrl && parsed.deviceId && parsed.readSecret) {
                          savePairResolver({
                            workerUrl: parsed.workerUrl,
                            deviceId: parsed.deviceId,
                            readSecret: parsed.readSecret,
                          });
                          setPairNotice('已自动填入远程地址，并启用电脑重启后自动寻址。');
                        } else {
                          setPairNotice('已自动填入电脑端远程地址，输入账号密码即可登录。');
                        }
                        setShowPairInput(false);
                        setPairCodeInput('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C19] text-[#FAF8F5] text-xs font-medium shrink-0 cursor-pointer"
                    >
                      应用
                    </button>
                  </div>
                </div>
              )}

              {pairNotice && (
                <div className="text-[11px] text-[#2E7D5B] bg-[#2E7D5B]/8 border border-[#2E7D5B]/20 rounded-xl px-3 py-2">
                  {pairNotice}
                </div>
              )}

              {showAdvanced && (
                <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E1D8]">
                  <label
                    htmlFor="login-baseurl"
                    className="block text-[11px] font-medium text-[#6E6961] mb-1"
                  >
                    {inTauri
                      ? 'Open WebUI 服务器地址（必填，需含 http:// 或 https://）'
                      : '自定义后端地址（留空则走本地代理 /api）'}
                  </label>
                  <input
                    id="login-baseurl"
                    type="url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={
                      inTauri
                        ? '例如：http://127.0.0.1:8080 或 https://chat.example.com'
                        : '留空默认走本地代理（127.0.0.1:8080）'
                    }
                    disabled={loading}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#FFFFFF] border border-[#E6E1D8] rounded-lg text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26]"
                  />
                </div>
              )}
            </div>

            {error && (
              <div
                role="alert"
                className="text-xs text-[#C44536] bg-[#C44536]/8 border border-[#C44536]/20 rounded-xl px-3.5 py-2.5 leading-relaxed"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-xl bg-[#2D2A26] hover:bg-[#1E1C19] disabled:opacity-60 text-[#FAF8F5] text-sm font-medium transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {loading
                  ? authTab === 'signup'
                    ? '正在创建账号…'
                    : '正在连接…'
                  : authTab === 'signup'
                    ? isOnboarding
                      ? '创建管理员账号'
                      : '注册并进入'
                    : '登录'}
              </span>
            </button>
          </form>

          {/* Bottom auth mode switch */}
          <div className="mt-5 pt-4 border-t border-[#E6E1D8] flex items-center justify-center gap-4 text-xs text-[#6E6961] flex-wrap">
            {authTab === 'password' && (
              <>
                {signupAllowed ? (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setAuthTab('signup');
                    }}
                    className="hover:text-[#24221F] underline underline-offset-4 decoration-[#D8D2C7] hover:decoration-[#24221F] transition-colors cursor-pointer"
                  >
                    注册新账号
                  </button>
                ) : (
                  <span className="text-[#8E887E]" title="管理员已关闭公开注册">
                    管理员已关闭新用户注册
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthTab('apiKey');
                  }}
                  className="hover:text-[#24221F] underline underline-offset-4 decoration-[#D8D2C7] hover:decoration-[#24221F] transition-colors cursor-pointer"
                >
                  使用 API Key 登录
                </button>
              </>
            )}

            {authTab === 'signup' && !isOnboarding && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAuthTab('password');
                }}
                className="hover:text-[#24221F] underline underline-offset-4 decoration-[#D8D2C7] hover:decoration-[#24221F] transition-colors cursor-pointer"
              >
                返回登录
              </button>
            )}

            {authTab === 'signup' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAuthTab('apiKey');
                }}
                className="hover:text-[#24221F] underline underline-offset-4 decoration-[#D8D2C7] hover:decoration-[#24221F] transition-colors cursor-pointer"
              >
                改用 API Key
              </button>
            )}

            {authTab === 'apiKey' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAuthTab(isOnboarding ? 'signup' : 'password');
                }}
                className="hover:text-[#24221F] underline underline-offset-4 decoration-[#D8D2C7] hover:decoration-[#24221F] transition-colors cursor-pointer"
              >
                {isOnboarding ? '返回创建管理员' : '返回邮箱和密码登录'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
