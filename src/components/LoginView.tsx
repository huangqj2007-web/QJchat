import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, KeyRound, Loader2, Mail, Server } from 'lucide-react';
import { signInWithPassword, verifySession, type AuthSession } from '../api';
import { isTauriRuntime } from '../utils/tauri';

interface LoginViewProps {
  initialBaseUrl: string;
  onSuccess: (session: AuthSession, baseUrl: string) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ initialBaseUrl, onSuccess }) => {
  const [authTab, setAuthTab] = useState<'password' | 'apiKey'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const inTauri = isTauriRuntime();
  const [baseUrl, setBaseUrl] = useState(initialBaseUrl);
  const [showAdvanced, setShowAdvanced] = useState(Boolean(initialBaseUrl) || inTauri);

  useEffect(() => {
    setBaseUrl(initialBaseUrl);
    if (initialBaseUrl) setShowAdvanced(true);
  }, [initialBaseUrl]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const normalizedUrl = baseUrl.trim().replace(/\/+$/, '');
      if (inTauri && !/^https?:\/\/.+/i.test(normalizedUrl)) {
        setError('桌面端 / 移动端请填写完整的 Open WebUI 服务器地址（例如 http://127.0.0.1:8080 或 https://your-domain.com）。');
        setShowAdvanced(true);
        setLoading(false);
        return;
      }
      let session: AuthSession;
      if (authTab === 'password') {
        if (!email.trim() || !password) {
          setError('请输入邮箱和密码。');
          setLoading(false);
          return;
        }
        session = await signInWithPassword(normalizedUrl, email, password);
      } else {
        if (!apiKey.trim()) {
          setError('请输入 Open WebUI API Key。');
          setLoading(false);
          return;
        }
        session = await verifySession(normalizedUrl, apiKey, 'apiKey');
      }
      onSuccess(session, normalizedUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请检查账号或后端连接。');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-full w-full bg-[#FAF8F5] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[400px]">
        {/* Minimal typographic wordmark */}
        <div className="text-center mb-8">
          <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-[#24221F]">QJchat</h1>
          <p className="mt-2 text-sm text-[#6E6961]">
            {authTab === 'password'
              ? '使用你的 Open WebUI 账号登录'
              : '使用个人 API Key 连接后端'}
          </p>
        </div>

        {/* Floating login card */}
        <div className="bg-[#FFFFFF] border border-[#E6E1D8] rounded-2xl p-6 sm:p-7 shadow-[0_6px_28px_rgba(36,34,31,0.04)]">
          <form onSubmit={handleSubmit} className="space-y-4">
            {authTab === 'password' ? (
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
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="输入密码"
                    disabled={loading}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8F5] border border-[#E6E1D8] rounded-xl text-[#24221F] placeholder:text-[#9D968C] focus:outline-none focus:border-[#2D2A26] focus:bg-[#FFFFFF] transition-colors"
                  />
                </div>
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
                <p className="mt-1.5 text-[11px] text-[#6E6961]">
                  可在 Open WebUI 右下角「设置 → 账号 → API 密钥」中生成。
                </p>
              </div>
            )}

            {/* Collapsible backend URL configuration */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs text-[#6E6961] hover:text-[#24221F] transition-colors"
              >
                <Server className="w-3.5 h-3.5" />
                <span>后端地址设置</span>
                {showAdvanced ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {showAdvanced && (
                <div className="mt-2.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#E6E1D8]">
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
              <span>{loading ? '正在连接…' : '登录'}</span>
            </button>
          </form>

          {/* Bottom auth mode switch */}
          <div className="mt-5 pt-4 border-t border-[#E6E1D8] text-center">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setAuthTab((prev) => (prev === 'password' ? 'apiKey' : 'password'));
              }}
              className="text-xs text-[#6E6961] hover:text-[#24221F] underline underline-offset-4 decoration-[#D8D2C7] hover:decoration-[#24221F] transition-colors cursor-pointer"
            >
              {authTab === 'password' ? '使用 API Key 登录' : '返回邮箱和密码登录'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
