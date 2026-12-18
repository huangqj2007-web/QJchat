import { ApiError, apiFetch, clearTauriCookiesForBaseUrl } from './client';
import type { AuthMode, AuthSession, AuthUser } from './types';

export interface ServerConfig {
  status: boolean;
  name?: string;
  version?: string;
  onboarding: boolean;
  enableSignup: boolean;
}

interface RawOpenWebUIConfig {
  status?: boolean;
  name?: string;
  version?: string;
  onboarding?: boolean;
  features?: {
    enable_signup?: boolean;
    auth?: boolean;
  };
}

export async function getServerConfig(baseUrl: string): Promise<ServerConfig> {
  const raw = await apiFetch<RawOpenWebUIConfig>(baseUrl, '/api/config', {
    method: 'GET',
    skipAuthRefresh: true,
  });
  return {
    status: raw?.status !== false,
    name: raw?.name,
    version: raw?.version,
    onboarding: Boolean(raw?.onboarding),
    enableSignup: raw?.features?.enable_signup !== false,
  };
}

interface OpenWebUISigninResponse {
  id?: string;
  name?: string;
  role?: string;
  email?: string;
  profile_image_url?: string;
  token?: string;
  next_step?: string;
}

export async function signInWithPassword(
  baseUrl: string,
  email: string,
  password: string,
): Promise<AuthSession> {
  const data = await apiFetch<OpenWebUISigninResponse>(baseUrl, '/api/v1/auths/signin', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
  });

  if (data.next_step === 'pending') {
    throw new ApiError('账号正在等待管理员审核激活，请先在 Open WebUI 中批准该账号。', 403);
  }

  if (data.next_step && !data.token) {
    throw new ApiError('该账号已开启多因素认证（MFA），请改用 API Key 登录或在 Open WebUI 中处理。', 403);
  }

  if (!data.token && !data.id && !data.email) {
    throw new ApiError('登录响应中未返回有效会话或用户信息，请检查 Open WebUI 配置。', 500);
  }

  const user: AuthUser = {
    id: data.id || 'user',
    name: data.name || email.split('@')[0] || '用户',
    email: data.email || email,
    role: data.role || 'user',
    profileImageUrl: data.profile_image_url,
  };

  // Open WebUI v0.14.2+ uses HttpOnly cookie sessions (SessionUserResponse without `token` in body)
  if (!data.token) {
    return {
      mode: 'cookie',
      token: '',
      user,
    };
  }

  return {
    mode: 'jwt',
    token: data.token,
    user,
  };
}

export async function signup(
  baseUrl: string,
  name: string,
  email: string,
  password: string,
): Promise<AuthSession> {
  const data = await apiFetch<OpenWebUISigninResponse>(baseUrl, '/api/v1/auths/signup', {
    method: 'POST',
    skipAuthRefresh: true,
    body: JSON.stringify({
      name: name.trim(),
      email: email.trim(),
      password,
      profile_image_url: '/user.png',
    }),
  });

  if (data.role === 'pending' || data.next_step === 'pending') {
    throw new ApiError('注册成功，但账号正在等待管理员审核激活。', 403);
  }

  if (!data.token && !data.id && !data.email) {
    throw new ApiError('注册响应中未返回有效会话或用户信息，请检查 Open WebUI 配置。', 500);
  }

  const user: AuthUser = {
    id: data.id || 'user',
    name: data.name || name.trim() || email.split('@')[0] || '用户',
    email: data.email || email.trim(),
    role: data.role || 'user',
    profileImageUrl: data.profile_image_url,
  };

  if (!data.token) {
    return {
      mode: 'cookie',
      token: '',
      user,
    };
  }

  return {
    mode: 'jwt',
    token: data.token,
    user,
  };
}

export async function verifySession(
  baseUrl: string,
  token: string,
  mode: AuthMode,
): Promise<AuthSession> {
  const cleanedToken = (token || '').trim();
  if (mode !== 'cookie' && !cleanedToken) {
    throw new ApiError('请输入有效的访问凭证。', 400);
  }

  try {
    const info = await apiFetch<OpenWebUISigninResponse>(baseUrl, '/api/v1/auths/', {
      method: 'GET',
      token: cleanedToken || undefined,
    });

    const resolvedMode: AuthMode =
      mode === 'apiKey' ? 'apiKey' : cleanedToken || info.token ? 'jwt' : 'cookie';

    return {
      mode: resolvedMode,
      token: cleanedToken || info.token || '',
      user: {
        id: info.id || 'api-user',
        name: info.name || (mode === 'apiKey' ? 'API Key 用户' : '用户'),
        email: info.email || '',
        role: info.role || 'user',
        profileImageUrl: info.profile_image_url,
      },
    };
  } catch (err) {
    // Some Open WebUI deployments restrict /api/v1/auths/ for API keys while allowing /api/models.
    if (mode === 'apiKey') {
      await apiFetch<unknown>(baseUrl, '/api/models', {
        method: 'GET',
        token: cleanedToken,
      });
      return {
        mode: 'apiKey',
        token: cleanedToken,
        user: {
          id: 'api-key-user',
          name: 'API Key 用户',
          email: '',
          role: 'user',
        },
      };
    }
    throw err;
  }
}

export async function signOut(baseUrl: string, token: string): Promise<void> {
  try {
    await apiFetch<unknown>(baseUrl, '/api/v1/auths/signout', {
      method: 'POST',
      token,
    });
  } catch {
    // Best-effort signout; client-side session cleanup still proceeds.
  } finally {
    clearTauriCookiesForBaseUrl(baseUrl);
  }
}
