/**
 * QJchat Hybrid Gateway Worker (Route 1: Local Open WebUI + Cloud LLM Fallback)
 * Standalone directory: E:\我的网站\offlineAI
 *
 * Behavior:
 * 1. Online (PC / Open WebUI reachable):
 *    - Transparently proxies `/api/*` and `/openai/*` to `env.OPEN_WEBUI_ORIGIN`.
 *    - Strips browser origin headers on `/api/v1/auths/signin` & `/signup` so Open WebUI 0.14.2+
 *      returns a long-lived JWT token in JSON body.
 *    - Asynchronously snapshots memories, user settings, and verified Bearer token hashes into
 *      Cloudflare D1 (`env.OFFLINE_DB`) via `ctx.waitUntil(...)` with zero added latency.
 *    - Exposes `POST /api/offline/sync` to flush staged offline chats back into Open WebUI.
 *
 * 2. Offline (PC powered off / Tunnel returns 530/502/504 or times out):
 *    - Enters a 30s upstream cooldown and seamlessly serves QJchat in `cloud-fallback` mode.
 *    - Supports multiple OpenAI-compatible providers (DeepSeek, MiMo, relay/aggregator, etc.)
 *      configured via Worker Secret `CLOUD_LLM_PROVIDERS`.
 *    - Authenticates via previously verified Open WebUI Bearer token (hashed in D1) or offline
 *      email/password login (`OFFLINE_AUTH_EMAIL`, `OFFLINE_AUTH_PASSWORD`, `OFFLINE_JWT_SECRET`).
 *    - Auto-injects the latest snapshotted white-box memories into cloud chat system prompts.
 *    - Saves new offline chats into D1 `offline_chats` for automatic sync when the PC wakes up.
 */

const HOP_BY_HOP = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'x-forwarded-host',
  'x-forwarded-proto',
]);

const UPSTREAM_COOLDOWN_MS = 30_000;
const UPSTREAM_PROBE_TIMEOUT_MS = 3_000;
const UPSTREAM_OFFLINE_STATUSES = new Set([502, 503, 504, 521, 522, 523, 524, 530]);
const CLOUD_TOKEN_PREFIX = 'qjcloud.';

let upstreamOfflineUntil = 0;

function isUpstreamInCooldown() {
  return Date.now() < upstreamOfflineUntil;
}

function markUpstreamOffline() {
  upstreamOfflineUntil = Date.now() + UPSTREAM_COOLDOWN_MS;
}

function markUpstreamOnline() {
  upstreamOfflineUntil = 0;
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function base64UrlEncode(bytes) {
  let binary = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecodeToString(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256Base64Url(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return base64UrlEncode(new Uint8Array(sig));
}

function getJwtSecret(env) {
  return (
    (env.OFFLINE_JWT_SECRET || '').trim() ||
    (env.OFFLINE_AUTH_PASSWORD || '').trim() ||
    ''
  );
}

async function signCloudToken(env, user) {
  const secret = getJwtSecret(env);
  if (!secret) return '';
  const payload = {
    id: user.id || 'cloud-user',
    name: user.name || 'QJchat 用户',
    email: user.email || '',
    role: user.role || 'admin',
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30,
  };
  const payloadB64 = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await hmacSha256Base64Url(secret, payloadB64);
  return `${CLOUD_TOKEN_PREFIX}${payloadB64}.${sig}`;
}

async function verifyCloudToken(env, token) {
  if (!token || !token.startsWith(CLOUD_TOKEN_PREFIX)) return null;
  const secret = getJwtSecret(env);
  if (!secret) return null;
  const raw = token.slice(CLOUD_TOKEN_PREFIX.length);
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  const expectedSig = await hmacSha256Base64Url(secret, payloadB64);
  if (sig !== expectedSig) return null;
  try {
    const payload = JSON.parse(base64UrlDecodeToString(payloadB64));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function extractBearerToken(request) {
  const auth = request.headers.get('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function parseCloudProviders(env) {
  const raw = (env.CLOUD_LLM_PROVIDERS || '').trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && typeof p.baseUrl === 'string' && typeof p.apiKey === 'string')
      .map((p, idx) => ({
        id: String(p.id || `provider${idx + 1}`).trim(),
        name: String(p.name || p.id || `云端 ${idx + 1}`).trim(),
        baseUrl: p.baseUrl.trim().replace(/\/+$/, ''),
        apiKey: p.apiKey.trim(),
        models: Array.isArray(p.models)
          ? p.models
              .map((m) =>
                typeof m === 'string'
                  ? { id: m.trim(), name: m.trim() }
                  : {
                      id: String(m?.id || '').trim(),
                      name: String(m?.name || m?.id || '').trim(),
                    },
              )
              .filter((m) => m.id)
          : [],
      }));
  } catch {
    return [];
  }
}

function buildCloudModelList(providers) {
  const list = [];
  for (const p of providers) {
    for (const m of p.models) {
      list.push({
        id: `cloud/${p.id}/${m.id}`,
        name: `${m.name} (${p.name} · 云端)`,
        owned_by: p.name,
        info: {
          meta: {
            description: `云端直连 · ${p.name}`,
          },
        },
      });
    }
  }
  return list;
}

function resolveCloudProviderAndModel(providers, requestedModel) {
  if (!providers.length) return null;
  const rawModel = String(requestedModel || '').trim();

  if (rawModel.startsWith('cloud/')) {
    const rest = rawModel.slice('cloud/'.length);
    const slashIdx = rest.indexOf('/');
    if (slashIdx > 0) {
      const providerId = rest.slice(0, slashIdx);
      const modelId = rest.slice(slashIdx + 1);
      const provider = providers.find((p) => p.id === providerId);
      if (provider && modelId) {
        return { provider, modelId };
      }
    }
  }

  for (const p of providers) {
    const found = p.models.find((m) => m.id === rawModel);
    if (found) return { provider: p, modelId: found.id };
  }

  const firstProvider = providers.find((p) => p.models.length > 0);
  if (firstProvider) {
    return { provider: firstProvider, modelId: firstProvider.models[0].id };
  }
  return null;
}

async function getSnapshot(env, key) {
  if (!env.OFFLINE_DB) return null;
  try {
    const row = await env.OFFLINE_DB.prepare(
      'SELECT value_json FROM kv_snapshots WHERE key = ?',
    )
      .bind(key)
      .first();
    if (!row || !row.value_json) return null;
    return JSON.parse(row.value_json);
  } catch {
    return null;
  }
}

async function setSnapshot(env, key, value) {
  if (!env.OFFLINE_DB) return;
  try {
    const now = Date.now();
    await env.OFFLINE_DB.prepare(
      `INSERT INTO kv_snapshots (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    )
      .bind(key, JSON.stringify(value), now)
      .run();
  } catch {
    // ignore
  }
}

async function recordVerifiedOnlineToken(env, token, user) {
  if (!env.OFFLINE_DB || !token || token.startsWith(CLOUD_TOKEN_PREFIX)) return;
  try {
    const hash = await sha256Hex(token);
    const existing = (await getSnapshot(env, 'verified_tokens')) || {};
    const entries = Object.entries(existing)
      .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
      .slice(0, 9);
    const nextMap = Object.fromEntries(entries);
    nextMap[hash] = {
      id: user?.id || 'user',
      name: user?.name || '用户',
      email: user?.email || '',
      role: user?.role || 'user',
      updatedAt: Date.now(),
    };
    await setSnapshot(env, 'verified_tokens', nextMap);
  } catch {
    // ignore
  }
}

async function authenticateOfflineRequest(request, env) {
  const token = extractBearerToken(request);
  if (!token) return null;

  const cloudUser = await verifyCloudToken(env, token);
  if (cloudUser) return cloudUser;

  if (env.OFFLINE_DB) {
    const hash = await sha256Hex(token);
    const map = await getSnapshot(env, 'verified_tokens');
    if (map && map[hash]) {
      return map[hash];
    }
  }
  return null;
}

async function getPendingSyncCount(env) {
  if (!env.OFFLINE_DB) return 0;
  try {
    const row = await env.OFFLINE_DB.prepare(
      'SELECT COUNT(*) AS cnt FROM offline_chats WHERE synced = 0',
    ).first();
    return Number(row?.cnt || 0);
  } catch {
    return 0;
  }
}

async function handleCloudChatCompletion(request, env, user) {
  const providers = parseCloudProviders(env);
  if (providers.length === 0) {
    return jsonResponse(
      {
        detail:
          '当前本地电脑离线，且尚未在 Cloudflare Worker 中配置 CLOUD_LLM_PROVIDERS（云端模型密钥）。',
      },
      503,
      { 'X-QJchat-Mode': 'cloud-fallback' },
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ detail: '无效的请求体 JSON' }, 400, {
      'X-QJchat-Mode': 'cloud-fallback',
    });
  }

  const resolved = resolveCloudProviderAndModel(providers, body.model);
  if (!resolved) {
    return jsonResponse({ detail: '未找到可用的云端模型配置' }, 400, {
      'X-QJchat-Mode': 'cloud-fallback',
    });
  }

  let messages = Array.isArray(body.messages) ? [...body.messages] : [];
  const [snapMemories, pendingMemories] = await Promise.all([
    getSnapshot(env, 'memories'),
    getSnapshot(env, 'pending_memories'),
  ]);
  const memories = [
    ...(Array.isArray(pendingMemories) ? pendingMemories : []),
    ...(Array.isArray(snapMemories) ? snapMemories : []),
  ];
  if (memories.length > 0) {
    const memLines = memories
      .filter((m) => m && typeof m.content === 'string' && m.content.trim())
      .slice(0, 40)
      .map((m) => `- ${m.content.trim()}`)
      .join('\n');
    if (memLines) {
      const memSystem = `【云端离线模式 · 用户白盒记忆快照】\n以下是用户已保存的个人背景与偏好，请在回答中自然参考（不要生硬复述）：\n${memLines}`;
      if (messages.length > 0 && messages[0]?.role === 'system' && typeof messages[0].content === 'string') {
        messages[0] = {
          ...messages[0],
          content: `${messages[0].content}\n\n${memSystem}`,
        };
      } else {
        messages.unshift({ role: 'system', content: memSystem });
      }
    }
  }

  const outboundBody = {
    model: resolved.modelId,
    messages,
    stream: body.stream !== false,
  };
  if (typeof body.temperature === 'number') outboundBody.temperature = body.temperature;
  if (typeof body.max_tokens === 'number') outboundBody.max_tokens = body.max_tokens;
  if (typeof body.top_p === 'number') outboundBody.top_p = body.top_p;
  if (body.reasoning_effort && body.reasoning_effort !== 'default') {
    outboundBody.reasoning_effort = body.reasoning_effort;
  }

  const endpoint = resolved.provider.baseUrl.endsWith('/chat/completions')
    ? resolved.provider.baseUrl
    : `${resolved.provider.baseUrl}/chat/completions`;

  const llmRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${resolved.provider.apiKey}`,
      Accept: outboundBody.stream ? 'text/event-stream' : 'application/json',
    },
    body: JSON.stringify(outboundBody),
  });

  const outHeaders = new Headers();
  const ct = llmRes.headers.get('content-type');
  if (ct) outHeaders.set('Content-Type', ct);
  outHeaders.set('Cache-Control', 'no-store');
  outHeaders.set('X-QJchat-Mode', 'cloud-fallback');
  if (user?.email) {
    outHeaders.set('X-QJchat-Provider', resolved.provider.id);
  }

  return new Response(llmRes.body, {
    status: llmRes.status,
    statusText: llmRes.statusText,
    headers: outHeaders,
  });
}

async function handleOfflineFallback(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const modeHeader = { 'X-QJchat-Mode': 'cloud-fallback' };

  if (path === '/api/version' && method === 'GET') {
    return jsonResponse({ version: 'cloud-fallback' }, 200, modeHeader);
  }
  if (path === '/api/config' && method === 'GET') {
    return jsonResponse(
      {
        status: true,
        name: 'QJchat 云端离线模式',
        version: 'cloud-fallback',
        onboarding: false,
        features: { enable_signup: false, auth: true },
      },
      200,
      modeHeader,
    );
  }

  if (path === '/api/v1/auths/signin' && method === 'POST') {
    const allowedEmail = (env.OFFLINE_AUTH_EMAIL || '').trim().toLowerCase();
    const allowedPassword = (env.OFFLINE_AUTH_PASSWORD || '').trim();
    if (!allowedEmail || !allowedPassword) {
      return jsonResponse(
        {
          detail:
            '本地电脑当前离线，且未配置 OFFLINE_AUTH_EMAIL / OFFLINE_AUTH_PASSWORD 离线登录凭证。',
        },
        503,
        modeHeader,
      );
    }
    let body = {};
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ detail: '无效的登录请求' }, 400, modeHeader);
    }
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (email !== allowedEmail || password !== allowedPassword) {
      return jsonResponse({ detail: '邮箱或密码错误（云端离线模式）' }, 401, modeHeader);
    }
    const profile = (await getSnapshot(env, 'user_profile')) || {};
    const user = {
      id: profile.id || 'cloud-admin',
      name: profile.name || email.split('@')[0] || '用户',
      email,
      role: profile.role || 'admin',
    };
    const token = await signCloudToken(env, user);
    return jsonResponse({ ...user, token }, 200, modeHeader);
  }

  if (path === '/api/v1/auths/signout' && method === 'POST') {
    return jsonResponse({ status: true }, 200, modeHeader);
  }

  const user = await authenticateOfflineRequest(request, env);
  if (!user) {
    return jsonResponse(
      { detail: '电脑离线中，请使用账号密码登录云端模式。' },
      401,
      modeHeader,
    );
  }

  if ((path === '/api/v1/auths/' || path === '/api/v1/auths') && method === 'GET') {
    return jsonResponse(
      {
        id: user.id || 'cloud-admin',
        name: user.name || '用户',
        email: user.email || '',
        role: user.role || 'admin',
      },
      200,
      modeHeader,
    );
  }

  if (path === '/api/models' && method === 'GET') {
    const providers = parseCloudProviders(env);
    return jsonResponse({ data: buildCloudModelList(providers) }, 200, modeHeader);
  }

  if (
    (path === '/api/chat/completions' || path === '/openai/chat/completions') &&
    method === 'POST'
  ) {
    return handleCloudChatCompletion(request, env, user);
  }

  if ((path === '/api/v1/memories/' || path === '/api/v1/memories') && method === 'GET') {
    const [snapMemories, pendingMemories] = await Promise.all([
      getSnapshot(env, 'memories'),
      getSnapshot(env, 'pending_memories'),
    ]);
    const merged = [
      ...(Array.isArray(pendingMemories) ? pendingMemories : []),
      ...(Array.isArray(snapMemories) ? snapMemories : []),
    ];
    return jsonResponse(merged, 200, modeHeader);
  }

  if (path === '/api/v1/memories/add' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const content = String(body.content || '').trim();
    if (!content) {
      return jsonResponse({ detail: '记忆内容不能为空' }, 400, modeHeader);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const item = {
      id: `offline_mem_${crypto.randomUUID()}`,
      content,
      type: body.type === 'context' ? 'context' : 'user',
      folder_id: body.folder_id || null,
      created_at: nowSec,
      updated_at: nowSec,
    };
    const pending = (await getSnapshot(env, 'pending_memories')) || [];
    const nextPending = [item, ...(Array.isArray(pending) ? pending : [])];
    await setSnapshot(env, 'pending_memories', nextPending);
    return jsonResponse(item, 200, modeHeader);
  }

  const memUpdateMatch = path.match(/^\/api\/v1\/memories\/([^/]+)\/update$/);
  if (memUpdateMatch && method === 'POST') {
    const id = decodeURIComponent(memUpdateMatch[1]);
    const body = await request.json().catch(() => ({}));
    const content = String(body.content || '').trim();
    const pending = (await getSnapshot(env, 'pending_memories')) || [];
    const list = Array.isArray(pending) ? [...pending] : [];
    const idx = list.findIndex((m) => m && m.id === id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], content, updated_at: Math.floor(Date.now() / 1000) };
      await setSnapshot(env, 'pending_memories', list);
      return jsonResponse(list[idx], 200, modeHeader);
    }
    return jsonResponse({ detail: '离线模式仅支持修改离线期间新增的记忆' }, 400, modeHeader);
  }

  const memDeleteMatch = path.match(/^\/api\/v1\/memories\/([^/]+)$/);
  if (memDeleteMatch && method === 'DELETE') {
    const id = decodeURIComponent(memDeleteMatch[1]);
    const pending = (await getSnapshot(env, 'pending_memories')) || [];
    const list = Array.isArray(pending) ? pending.filter((m) => m && m.id !== id) : [];
    await setSnapshot(env, 'pending_memories', list);
    return jsonResponse(true, 200, modeHeader);
  }

  if (path === '/api/v1/users/user/settings' && method === 'GET') {
    const settings = (await getSnapshot(env, 'user_settings')) || { ui: {} };
    return jsonResponse(settings, 200, modeHeader);
  }
  if (path === '/api/v1/users/user/settings/update' && method === 'POST') {
    try {
      const payload = await request.json();
      await setSnapshot(env, 'user_settings', payload);
      return jsonResponse(payload, 200, modeHeader);
    } catch {
      return jsonResponse({ detail: '无法保存设置' }, 400, modeHeader);
    }
  }

  if (
    (path === '/api/v1/folders/' ||
      path === '/api/v1/folders' ||
      path === '/api/v1/knowledge/' ||
      path === '/api/v1/knowledge' ||
      path === '/api/v1/files/' ||
      path === '/api/v1/files') &&
    method === 'GET'
  ) {
    return jsonResponse([], 200, modeHeader);
  }

  if (path === '/api/v1/chats/list' && method === 'GET') {
    const [offlineRows, recentChats] = await Promise.all([
      env.OFFLINE_DB
        ? env.OFFLINE_DB.prepare(
            'SELECT id, title, created_at, updated_at, pinned FROM offline_chats WHERE synced = 0 ORDER BY updated_at DESC LIMIT 100',
          )
            .all()
            .then((r) => r.results || [])
            .catch(() => [])
        : Promise.resolve([]),
      getSnapshot(env, 'recent_chats'),
    ]);
    const map = new Map();
    for (const c of Array.isArray(recentChats) ? recentChats : []) {
      if (c && c.id) {
        map.set(c.id, {
          id: c.id,
          title: c.title || '历史对话',
          created_at: c.created_at || 0,
          updated_at: c.updated_at || 0,
          pinned: Boolean(c.pinned),
          archived: Boolean(c.archived),
        });
      }
    }
    for (const r of offlineRows) {
      map.set(r.id, {
        id: r.id,
        title: r.title,
        created_at: r.created_at,
        updated_at: r.updated_at,
        pinned: Boolean(r.pinned),
        archived: false,
      });
    }
    const merged = Array.from(map.values()).sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
    return jsonResponse(merged, 200, modeHeader);
  }

  if (path === '/api/v1/chats/pinned' && method === 'GET') {
    const [pinnedRows, pinnedSnap] = await Promise.all([
      env.OFFLINE_DB
        ? env.OFFLINE_DB.prepare(
            'SELECT id, title, created_at, updated_at, pinned FROM offline_chats WHERE synced = 0 AND pinned = 1 ORDER BY updated_at DESC',
          )
            .all()
            .then((r) => r.results || [])
            .catch(() => [])
        : Promise.resolve([]),
      getSnapshot(env, 'pinned_chats'),
    ]);
    const map = new Map();
    for (const c of Array.isArray(pinnedSnap) ? pinnedSnap : []) {
      if (c && c.id) map.set(c.id, { ...c, pinned: true });
    }
    for (const r of pinnedRows) {
      map.set(r.id, {
        id: r.id,
        title: r.title,
        created_at: r.created_at,
        updated_at: r.updated_at,
        pinned: true,
        archived: false,
      });
    }
    return jsonResponse(Array.from(map.values()), 200, modeHeader);
  }

  if (path === '/api/v1/chats/search' && method === 'GET') {
    const q = (url.searchParams.get('text') || '').trim().toLowerCase();
    if (!env.OFFLINE_DB || !q) return jsonResponse([], 200, modeHeader);
    const [rows, recentChats] = await Promise.all([
      env.OFFLINE_DB.prepare(
        'SELECT id, title, created_at, updated_at, pinned FROM offline_chats WHERE lower(title) LIKE ? OR lower(chat_json) LIKE ? ORDER BY updated_at DESC LIMIT 50',
      )
        .bind(`%${q}%`, `%${q}%`)
        .all()
        .then((r) => r.results || [])
        .catch(() => []),
      getSnapshot(env, 'recent_chats'),
    ]);
    const map = new Map();
    for (const r of rows) {
      map.set(r.id, {
        id: r.id,
        title: r.title,
        created_at: r.created_at,
        updated_at: r.updated_at,
        pinned: Boolean(r.pinned),
        archived: false,
      });
    }
    for (const c of Array.isArray(recentChats) ? recentChats : []) {
      if (c && c.id && String(c.title || '').toLowerCase().includes(q) && !map.has(c.id)) {
        map.set(c.id, c);
      }
    }
    return jsonResponse(Array.from(map.values()), 200, modeHeader);
  }

  if (path === '/api/v1/chats/new' && method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const chatPayload = body.chat || {};
    const title = String(chatPayload.title || '云端新对话').trim() || '云端新对话';
    const nowSec = Math.floor(Date.now() / 1000);
    const id = `offline_${crypto.randomUUID()}`;
    if (env.OFFLINE_DB) {
      await env.OFFLINE_DB.prepare(
        `INSERT INTO offline_chats (id, title, chat_json, pinned, folder_id, created_at, updated_at, synced)
         VALUES (?, ?, ?, 0, ?, ?, ?, 0)`,
      )
        .bind(id, title, JSON.stringify(chatPayload), body.folder_id || null, nowSec, nowSec)
        .run();
    }
    return jsonResponse(
      {
        id,
        title,
        created_at: nowSec,
        updated_at: nowSec,
        pinned: false,
        folder_id: body.folder_id || null,
        chat: chatPayload,
      },
      200,
      modeHeader,
    );
  }

  const chatPinMatch = path.match(/^\/api\/v1\/chats\/([^/]+)\/pin$/);
  if (chatPinMatch && method === 'POST') {
    const id = decodeURIComponent(chatPinMatch[1]);
    if (!env.OFFLINE_DB) return jsonResponse({ pinned: false }, 200, modeHeader);
    const row = await env.OFFLINE_DB.prepare('SELECT pinned FROM offline_chats WHERE id = ?')
      .bind(id)
      .first();
    const nextPinned = row?.pinned ? 0 : 1;
    await env.OFFLINE_DB.prepare('UPDATE offline_chats SET pinned = ? WHERE id = ?')
      .bind(nextPinned, id)
      .run();
    return jsonResponse({ id, pinned: Boolean(nextPinned) }, 200, modeHeader);
  }

  const chatIdMatch = path.match(/^\/api\/v1\/chats\/([^/]+)$/);
  if (chatIdMatch) {
    const id = decodeURIComponent(chatIdMatch[1]);
    if (method === 'GET') {
      if (!env.OFFLINE_DB) {
        return jsonResponse({ detail: '离线数据库未绑定' }, 404, modeHeader);
      }
      const row = await env.OFFLINE_DB.prepare('SELECT * FROM offline_chats WHERE id = ?')
        .bind(id)
        .first();
      if (row) {
        return jsonResponse(
          {
            id: row.id,
            title: row.title,
            created_at: row.created_at,
            updated_at: row.updated_at,
            pinned: Boolean(row.pinned),
            folder_id: row.folder_id || null,
            chat: JSON.parse(row.chat_json || '{}'),
          },
          200,
          modeHeader,
        );
      }
      const cachedChat = await getSnapshot(env, `chat_cache:${id}`);
      if (cachedChat) {
        return jsonResponse(cachedChat, 200, modeHeader);
      }
      return jsonResponse(
        { detail: '该较早的历史对话尚未缓存在云端，待电脑开机后即可查看完整内容。' },
        404,
        modeHeader,
      );
    }

    if (method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const chatPayload = body.chat || {};
      const title = String(chatPayload.title || '云端对话').trim() || '云端对话';
      const nowSec = Math.floor(Date.now() / 1000);
      if (env.OFFLINE_DB) {
        await env.OFFLINE_DB.prepare(
          `INSERT INTO offline_chats (id, title, chat_json, pinned, created_at, updated_at, synced)
           VALUES (?, ?, ?, 0, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, chat_json = excluded.chat_json, updated_at = excluded.updated_at, synced = 0`,
        )
          .bind(id, title, JSON.stringify(chatPayload), nowSec, nowSec)
          .run();
      }
      return jsonResponse(
        {
          id,
          title,
          created_at: nowSec,
          updated_at: nowSec,
          pinned: false,
          chat: chatPayload,
        },
        200,
        modeHeader,
      );
    }

    if (method === 'DELETE') {
      if (env.OFFLINE_DB) {
        await env.OFFLINE_DB.prepare('DELETE FROM offline_chats WHERE id = ?').bind(id).run();
      }
      return jsonResponse(true, 200, modeHeader);
    }
  }

  return jsonResponse(
    { detail: '当前处于云端离线模式，此功能需等待本地电脑开机后使用。' },
    503,
    modeHeader,
  );
}

let inFlightOfflineSync = null;

async function flushOfflineDataToOpenWebUI(env, upstream, token, opts = {}) {
  if (!upstream || !env.OFFLINE_DB || !token || token.startsWith(CLOUD_TOKEN_PREFIX)) {
    return { synced: 0, syncedMemories: 0, failed: 0, remaining: 0 };
  }
  if (inFlightOfflineSync) {
    return inFlightOfflineSync;
  }
  const runSync = async () => {
    const upstreamOrigin = new URL(upstream).origin;
    const syncChats = opts.chats !== false;
    const syncMemories = opts.memories !== false;
    let synced = 0;
    let syncedMemories = 0;
    let failed = 0;

    if (syncChats) {
      const rows =
        (
          await env.OFFLINE_DB.prepare(
            'SELECT * FROM offline_chats WHERE synced = 0 ORDER BY updated_at ASC LIMIT 30',
          ).all()
        ).results || [];

      for (const row of rows) {
        // Atomically claim row (synced: 0 -> 2) so concurrent requests can NEVER post duplicates
        const claim = await env.OFFLINE_DB.prepare(
          'UPDATE offline_chats SET synced = 2 WHERE id = ? AND synced = 0',
        )
          .bind(row.id)
          .run();
        if (!claim?.meta?.changes) continue;

        try {
          const chatPayload = JSON.parse(row.chat_json || '{}');
          const isExistingRemote = !String(row.id || '').startsWith('offline_');
          const targetEndpoint = isExistingRemote
            ? `${upstream}/api/v1/chats/${encodeURIComponent(row.id)}`
            : `${upstream}/api/v1/chats/new`;
          const res = await fetch(targetEndpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
              Origin: upstreamOrigin,
              Referer: `${upstreamOrigin}/`,
            },
            body: JSON.stringify({
              chat: chatPayload,
              ...(!isExistingRemote && row.folder_id ? { folder_id: row.folder_id } : {}),
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (res.ok) {
            const created = await res.json().catch(() => ({}));
            await env.OFFLINE_DB.prepare(
              'UPDATE offline_chats SET synced = 1, remote_id = ? WHERE id = ?',
            )
              .bind(created?.id || row.id, row.id)
              .run();
            synced++;
          } else {
            await env.OFFLINE_DB.prepare(
              'UPDATE offline_chats SET synced = 0 WHERE id = ? AND synced = 2',
            )
              .bind(row.id)
              .run();
            failed++;
          }
        } catch {
          await env.OFFLINE_DB.prepare(
            'UPDATE offline_chats SET synced = 0 WHERE id = ? AND synced = 2',
          )
            .bind(row.id)
            .run();
          failed++;
        }
      }
    }

    if (syncMemories) {
      const pendingMemories = await getSnapshot(env, 'pending_memories');
      if (Array.isArray(pendingMemories) && pendingMemories.length > 0) {
        await setSnapshot(env, 'pending_memories', []);
        const stillPending = [];
        for (const mem of pendingMemories) {
          if (!mem || !mem.content) continue;
          try {
            const res = await fetch(`${upstream}/api/v1/memories/add`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                Origin: upstreamOrigin,
                Referer: `${upstreamOrigin}/`,
              },
              body: JSON.stringify({
                content: mem.content,
                type: mem.type || 'user',
                ...(mem.folder_id ? { folder_id: mem.folder_id } : {}),
              }),
              signal: AbortSignal.timeout(5000),
            });
            if (res.ok) {
              syncedMemories++;
            } else {
              stillPending.push(mem);
              failed++;
            }
          } catch {
            stillPending.push(mem);
            failed++;
          }
        }
        if (stillPending.length > 0) {
          await setSnapshot(env, 'pending_memories', stillPending);
        }
      }
    }

    const remaining = await getPendingSyncCount(env);
    return { synced, syncedMemories, failed, remaining };
  };

  inFlightOfflineSync = runSync().finally(() => {
    inFlightOfflineSync = null;
  });
  return inFlightOfflineSync;
}

async function handleSyncOfflineChats(request, env) {
  const upstream = (env.OPEN_WEBUI_ORIGIN || '').trim().replace(/\/+$/, '');
  if (!upstream || !env.OFFLINE_DB) {
    return jsonResponse({ synced: 0, syncedMemories: 0, failed: 0, remaining: 0 }, 200, {
      'X-QJchat-Mode': 'openwebui',
    });
  }
  const token = extractBearerToken(request);
  if (!token || token.startsWith(CLOUD_TOKEN_PREFIX)) {
    return jsonResponse(
      { detail: '需要有效的本地 Open WebUI 登录凭证才能回写离线对话' },
      401,
      { 'X-QJchat-Mode': 'openwebui' },
    );
  }
  const result = await flushOfflineDataToOpenWebUI(env, upstream, token);
  return jsonResponse(result, 200, {
    'X-QJchat-Mode': 'openwebui',
    'X-QJchat-Pending-Sync': String(result.remaining),
  });
}

async function proxyToOpenWebUI(request, env, ctx) {
  const upstream = (env.OPEN_WEBUI_ORIGIN || '').trim().replace(/\/+$/, '');
  const reqUrl = new URL(request.url);
  const path = reqUrl.pathname;
  const method = request.method.toUpperCase();

  if (path === '/api/offline/sync' && method === 'POST') {
    return handleSyncOfflineChats(request, env);
  }

  if (!upstream) {
    return handleOfflineFallback(request, env);
  }

  const hasCloudProviders = parseCloudProviders(env).length > 0;
  const isStreamingChat =
    (path === '/api/chat/completions' || path === '/openai/chat/completions') && method === 'POST';

  if (isStreamingChat) {
    const clonedForInspect = request.clone();
    try {
      const peek = await clonedForInspect.json();
      if (typeof peek?.model === 'string' && peek.model.startsWith('cloud/')) {
        const user = await authenticateOfflineRequest(request, env);
        if (user) {
          return handleCloudChatCompletion(request, env, user);
        }
      }
    } catch {
      // ignore
    }
  }

  if (isUpstreamInCooldown() && hasCloudProviders && path !== '/api/version') {
    return handleOfflineFallback(request, env);
  }

  const targetUrl = `${upstream}${path}${reqUrl.search}`;
  const upstreamOrigin = new URL(upstream).origin;
  const isTokenAuthRequest =
    path === '/api/v1/auths/signin' || path === '/api/v1/auths/signup';

  const headers = new Headers();
  for (const [k, v] of request.headers.entries()) {
    const lower = k.toLowerCase();
    if (HOP_BY_HOP.has(lower)) continue;
    if (
      isTokenAuthRequest &&
      (lower === 'origin' ||
        lower === 'referer' ||
        lower === 'cookie' ||
        lower === 'user-agent' ||
        lower.startsWith('sec-fetch-') ||
        lower.startsWith('sec-ch-ua'))
    ) {
      continue;
    }
    headers.set(k, v);
  }

  if (isTokenAuthRequest) {
    headers.set('User-Agent', 'QJchat-Client/1.0');
  } else {
    headers.set('Origin', upstreamOrigin);
    headers.set('Referer', `${upstreamOrigin}/`);
  }

  // Server-side auto-sync: flush chats on /chats/list and memories on /memories/ with atomic D1 claim
  const bearerForSync = extractBearerToken(request);
  if (
    env.OFFLINE_DB &&
    bearerForSync &&
    !bearerForSync.startsWith(CLOUD_TOKEN_PREFIX) &&
    method === 'GET'
  ) {
    if (path === '/api/v1/chats/list') {
      try {
        const pendingChats = await getPendingSyncCount(env);
        if (pendingChats > 0) {
          await flushOfflineDataToOpenWebUI(env, upstream, bearerForSync, {
            chats: true,
            memories: false,
          });
        }
      } catch {
        // ignore
      }
    } else if (path === '/api/v1/memories/' || path === '/api/v1/memories') {
      try {
        const pendingMems = await getSnapshot(env, 'pending_memories');
        if (Array.isArray(pendingMems) && pendingMems.length > 0) {
          await flushOfflineDataToOpenWebUI(env, upstream, bearerForSync, {
            chats: false,
            memories: true,
          });
        }
      } catch {
        // ignore
      }
    }
  }

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const fallbackClone = hasCloudProviders ? request.clone() : null;

  let upstreamRes;
  try {
    upstreamRes = await fetch(targetUrl, {
      method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
      signal: isStreamingChat ? undefined : AbortSignal.timeout(UPSTREAM_PROBE_TIMEOUT_MS),
    });
  } catch {
    if (hasCloudProviders && fallbackClone) {
      markUpstreamOffline();
      return handleOfflineFallback(fallbackClone, env);
    }
    return jsonResponse(
      { detail: '无法连接到本地 Open WebUI 服务器（可能已关机或隧道断开）。' },
      502,
    );
  }

  if (UPSTREAM_OFFLINE_STATUSES.has(upstreamRes.status) && hasCloudProviders && fallbackClone) {
    markUpstreamOffline();
    return handleOfflineFallback(fallbackClone, env);
  }

  markUpstreamOnline();

  if (upstreamRes.ok && env.OFFLINE_DB && ctx && typeof ctx.waitUntil === 'function') {
    const ct = (upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json')) {
      const shouldSnapshotMemories =
        (path === '/api/v1/memories/' || path === '/api/v1/memories') && method === 'GET';
      const shouldSnapshotSettings =
        path === '/api/v1/users/user/settings' && method === 'GET';
      const shouldSnapshotAuth =
        (path === '/api/v1/auths/' || path === '/api/v1/auths') && method === 'GET';
      const shouldSnapshotSignin = path === '/api/v1/auths/signin' && method === 'POST';
      const shouldSnapshotChatsList = path === '/api/v1/chats/list' && method === 'GET';
      const shouldSnapshotPinnedChats = path === '/api/v1/chats/pinned' && method === 'GET';
      const chatDetailMatch = path.match(/^\/api\/v1\/chats\/([^/]+)$/);
      const shouldSnapshotChatDetail =
        Boolean(chatDetailMatch) &&
        chatDetailMatch[1] !== 'list' &&
        chatDetailMatch[1] !== 'pinned' &&
        chatDetailMatch[1] !== 'search' &&
        (method === 'GET' || method === 'POST');

      if (
        shouldSnapshotMemories ||
        shouldSnapshotSettings ||
        shouldSnapshotAuth ||
        shouldSnapshotSignin ||
        shouldSnapshotChatsList ||
        shouldSnapshotPinnedChats ||
        shouldSnapshotChatDetail
      ) {
        const snapClone = upstreamRes.clone();
        const bearerToken = extractBearerToken(request);
        ctx.waitUntil(
          (async () => {
            try {
              const data = await snapClone.json();
              if (shouldSnapshotMemories && Array.isArray(data)) {
                await setSnapshot(env, 'memories', data);
              } else if (shouldSnapshotSettings && data && typeof data === 'object') {
                await setSnapshot(env, 'user_settings', data);
              } else if (shouldSnapshotAuth && data && typeof data === 'object') {
                await setSnapshot(env, 'user_profile', {
                  id: data.id,
                  name: data.name,
                  email: data.email,
                  role: data.role,
                });
                if (bearerToken) {
                  await recordVerifiedOnlineToken(env, bearerToken, data);
                }
              } else if (shouldSnapshotSignin && data && typeof data === 'object' && data.token) {
                await setSnapshot(env, 'user_profile', {
                  id: data.id,
                  name: data.name,
                  email: data.email,
                  role: data.role,
                });
                await recordVerifiedOnlineToken(env, data.token, data);
              } else if (shouldSnapshotChatsList && Array.isArray(data)) {
                await setSnapshot(env, 'recent_chats', data.slice(0, 80));
                if (bearerToken) {
                  for (const item of data.slice(0, 8)) {
                    if (!item?.id) continue;
                    try {
                      const existingCache = await getSnapshot(env, `chat_cache:${item.id}`);
                      if (existingCache && existingCache.updated_at === item.updated_at) continue;
                      const detailRes = await fetch(
                        `${upstream}/api/v1/chats/${encodeURIComponent(item.id)}`,
                        {
                          method: 'GET',
                          headers: {
                            Authorization: `Bearer ${bearerToken}`,
                            Origin: upstreamOrigin,
                            Referer: `${upstreamOrigin}/`,
                          },
                          signal: AbortSignal.timeout(5000),
                        },
                      );
                      if (detailRes.ok) {
                        const detailJson = await detailRes.json().catch(() => null);
                        if (detailJson && detailJson.id) {
                          await setSnapshot(env, `chat_cache:${item.id}`, detailJson);
                        }
                      }
                    } catch {
                      // ignore
                    }
                  }
                }
              } else if (shouldSnapshotPinnedChats && Array.isArray(data)) {
                await setSnapshot(env, 'pinned_chats', data.slice(0, 30));
              } else if (shouldSnapshotChatDetail && data && typeof data === 'object' && data.id) {
                await setSnapshot(env, `chat_cache:${data.id}`, data);
              }
            } catch {
              // ignore
            }
          })(),
        );
      }
    }
  }

  const resHeaders = new Headers();
  for (const [k, v] of upstreamRes.headers.entries()) {
    if (k.toLowerCase() === 'set-cookie') continue;
    resHeaders.append(k, v);
  }
  resHeaders.set('X-QJchat-Mode', 'openwebui');

  if (path === '/api/v1/chats/list' && method === 'GET' && env.OFFLINE_DB) {
    const pending = await getPendingSyncCount(env);
    if (pending > 0) {
      resHeaders.set('X-QJchat-Pending-Sync', String(pending));
    }
  }

  const setCookies =
    typeof upstreamRes.headers.getSetCookie === 'function'
      ? upstreamRes.headers.getSetCookie()
      : upstreamRes.headers.get('set-cookie')
        ? [upstreamRes.headers.get('set-cookie')]
        : [];

  for (const cookie of setCookies) {
    const rewritten = cookie.replace(/;\s*Domain=[^;]*/gi, '');
    resHeaders.append('Set-Cookie', rewritten);
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: resHeaders,
  });
}

function withCorsHeaders(request, response) {
  const origin = request.headers.get('origin');
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set(
    'Access-Control-Expose-Headers',
    'X-QJchat-Mode, X-QJchat-Pending-Sync, X-QJchat-Provider',
  );
  headers.append('Vary', 'Origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      const origin = request.headers.get('origin') || '*';
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers':
            request.headers.get('access-control-request-headers') ||
            'Authorization, Content-Type, Accept',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/openai/')) {
      const res = await proxyToOpenWebUI(request, env, ctx);
      return withCorsHeaders(request, res);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return jsonResponse({ ok: true, service: 'qjchat-offline-ai-gateway' }, 200);
  },
};
