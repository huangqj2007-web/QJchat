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

async function proxyToOpenWebUI(request, env) {
  const upstream = (env.OPEN_WEBUI_ORIGIN || '').trim().replace(/\/+$/, '');
  if (!upstream) {
    return new Response(
      JSON.stringify({
        detail: '尚未在 Cloudflare Worker 环境变量中配置 OPEN_WEBUI_ORIGIN（例如你的 Open WebUI 域名）。',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }

  const reqUrl = new URL(request.url);
  const targetUrl = `${upstream}${reqUrl.pathname}${reqUrl.search}`;
  const upstreamOrigin = new URL(upstream).origin;
  const isTokenAuthRequest =
    reqUrl.pathname === '/api/v1/auths/signin' || reqUrl.pathname === '/api/v1/auths/signup';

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
    // Request Open WebUI 0.14.2 non-browser JWT token in response body instead of short-lived browser refresh cookie
    headers.set('User-Agent', 'QJchat-Client/1.0');
  } else {
    headers.set('Origin', upstreamOrigin);
    headers.set('Referer', `${upstreamOrigin}/`);
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const upstreamRes = await fetch(targetUrl, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
  });

  const resHeaders = new Headers();
  for (const [k, v] of upstreamRes.headers.entries()) {
    if (k.toLowerCase() === 'set-cookie') continue;
    resHeaders.append(k, v);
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/openai/')) {
      return proxyToOpenWebUI(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
