/**
 * QJchat Auto-Resolver Worker (Cloudflare Workers + KV)
 * -------------------------------------------------------------------------
 * 作用：充当极轻量的「云端寻址通讯录」，只存设备最新的 Cloudflare Quick Tunnel 网址
 *       和局域网地址，不经过任何聊天内容、不保存 Open WebUI 账号或 API Key。
 *
 * 3 步部署（免费额度每天 10 万次请求）：
 * 1. 登录 Cloudflare Dashboard → Workers & Pages → 创建 Worker，粘贴本文件代码。
 * 2. 在 Storage & Databases → KV 创建一个命名空间（例如 QJCHAT_KV），
 *    回到 Worker 设置 → Bindings → 添加 KV 绑定，变量名填写：QJCHAT_KV。
 * 3. 点击 Deploy，把 Cloudflare 分配给你的 Worker 网址填入
 *    QJchat 电脑端「设置 → 连接配置档 → 手机远程连接」中即可。
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const kv = env.QJCHAT_KV;
    if (!kv) {
      return jsonResponse({ error: 'KV binding QJCHAT_KV is not configured' }, 500);
    }

    // Desktop pushes latest Quick Tunnel URL
    if (request.method === 'POST' && url.pathname === '/v1/update') {
      let payload;
      try {
        payload = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON payload' }, 400);
      }

      const deviceId = String(payload.deviceId || '').trim();
      const writeSecret = String(payload.writeSecret || '').trim();
      const readSecret = String(payload.readSecret || '').trim();
      const tunnelUrl = String(payload.tunnelUrl || '').trim();
      const lanUrl = String(payload.lanUrl || '').trim();

      if (!deviceId || !writeSecret || !readSecret || !tunnelUrl) {
        return jsonResponse({ error: 'Missing required fields' }, 400);
      }

      const key = `dev:${deviceId}`;
      const writeHash = await sha256Hex(writeSecret);
      const readHash = await sha256Hex(readSecret);

      const existingRaw = await kv.get(key);
      if (existingRaw) {
        try {
          const existing = JSON.parse(existingRaw);
          if (existing.writeHash && existing.writeHash !== writeHash) {
            return jsonResponse({ error: 'Forbidden: invalid writeSecret' }, 403);
          }
        } catch {
          // overwrite corrupted entry
        }
      }

      const record = {
        tunnelUrl,
        lanUrl: lanUrl || null,
        writeHash,
        readHash,
        updatedAt: Date.now(),
      };
      await kv.put(key, JSON.stringify(record));
      return jsonResponse({ ok: true, updatedAt: record.updatedAt });
    }

    // Mobile resolves latest URL using deviceId + readSecret
    if (request.method === 'GET' && url.pathname === '/v1/resolve') {
      const deviceId = (url.searchParams.get('id') || '').trim();
      const readSecret = (url.searchParams.get('secret') || '').trim();
      if (!deviceId || !readSecret) {
        return jsonResponse({ error: 'Missing id or secret' }, 400);
      }

      const existingRaw = await kv.get(`dev:${deviceId}`);
      if (!existingRaw) {
        return jsonResponse({ error: 'Device not found' }, 404);
      }

      const record = JSON.parse(existingRaw);
      const readHash = await sha256Hex(readSecret);
      if (record.readHash !== readHash) {
        return jsonResponse({ error: 'Forbidden: invalid readSecret' }, 403);
      }

      return jsonResponse({
        tunnelUrl: record.tunnelUrl,
        lanUrl: record.lanUrl || null,
        updatedAt: record.updatedAt || null,
      });
    }

    return jsonResponse({ status: 'ok', service: 'qjchat-resolver' });
  },
};
