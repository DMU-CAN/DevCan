const cookieName = '__Host-decap-state';
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
const cookie = (value, age) => `${cookieName}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY'
};
const text = (message, status, extra = {}) => new Response(message, { status, headers: { ...headers, ...extra } });

// Decap popup protocol: tokens are sent only to the configured origin and opener.
function popup(token, origin) {
  const nonce = random();
  const payload = JSON.stringify(`authorization:github:success:${JSON.stringify({ token, provider: 'github' })}`).replaceAll('<', '\\u003c');
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>CAN GitHub 인증</title><p>인증을 완료했습니다. 관리자 창으로 돌아가세요.</p><script nonce="${nonce}">
const origin = ${JSON.stringify(origin)};
if (window.opener) {
  const receive = event => {
    if (event.origin !== origin || event.source !== window.opener || event.data !== 'authorizing:github') return;
    window.removeEventListener('message', receive);
    window.opener.postMessage(${payload}, origin);
    window.close();
  };
  window.addEventListener('message', receive);
  window.opener.postMessage('authorizing:github', origin);
}
</script></html>`;
  return text(html, 200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Set-Cookie': cookie('', 0),
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET') return text('Method not allowed', 405, { Allow: 'GET' });
    if (url.pathname === '/') return text('DevCan CMS OAuth proxy', 200);
    if (!['/auth', '/callback'].includes(url.pathname)) return text('Not found', 404);
    let origin;
    try {
      const cms = new URL(env.CMS_ORIGIN);
      if (cms.protocol !== 'https:' || cms.origin !== env.CMS_ORIGIN) throw new Error();
      origin = cms.origin;
    } catch { return text('Invalid CMS_ORIGIN configuration', 503); }
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return text('OAuth credentials not configured', 503);
    const redirect = `${url.origin}/callback`;
    if (url.pathname === '/auth') {
      if (url.searchParams.get('provider') !== 'github') return text('Unsupported provider', 400);
      if (url.searchParams.get('site_id') !== new URL(origin).hostname) return text('Unapproved CMS site', 403);
      const state = random();
      const authorize = new URL('https://github.com/login/oauth/authorize');
      authorize.search = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: redirect, scope: 'public_repo', state }).toString();
      return text('', 302, { Location: authorize.href, 'Set-Cookie': cookie(state, 600) });
    }
    const state = url.searchParams.get('state');
    const stored = request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    if (!state || !/^[a-f0-9]{64}$/.test(state) || stored !== state) return text('Invalid OAuth state. Start login again.', 403, { 'Set-Cookie': cookie('', 0) });
    if (url.searchParams.has('error') || !url.searchParams.get('code')) return text('GitHub authorization cancelled. Start login again.', 400, { 'Set-Cookie': cookie('', 0) });
    try {
      const response = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code: url.searchParams.get('code'), redirect_uri: redirect })
      });
      const result = await response.json();
      if (!response.ok || result.error || typeof result.access_token !== 'string' || !result.access_token) throw new Error();
      return popup(result.access_token, origin);
    } catch {
      return text('GitHub token exchange failed. Start login again.', 502, { 'Set-Cookie': cookie('', 0) });
    }
  }
};
