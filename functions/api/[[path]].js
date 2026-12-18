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

export async function onRequest(context) {
  const { request, env } = context;
  const upstream = (env.OPEN_WEBUI_ORIGIN || '').trim().replace(/\/+$/, '');

  if (!upstream) {
    return new Response(
      JSON.stringify({
        detail: '尚未在 Cloudflare Pages 环境变量中配置 OPEN_WEBUI_ORIGIN（例如你的 Open WebUI 域名）。',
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

  const headers = new Headers();
  for (const [k, v] of request.headers.entries()) {
    if (!HOP_BY_HOP.has(k.toLowerCase())) {
      headers.set(k, v);
    }
  }
  headers.set('Origin', upstreamOrigin);
  headers.set('Referer', `${upstreamOrigin}/`);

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
    // Strip upstream Domain attribute so the session cookie binds cleanly to the Pages domain
    const rewritten = cookie.replace(/;\s*Domain=[^;]*/gi, '');
    resHeaders.append('Set-Cookie', rewritten);
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: resHeaders,
  });
}
