import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import worker from '../../oauth/index.js';

const env = { CMS_ORIGIN: 'https://dmu-can.github.io', GITHUB_CLIENT_ID: 'test-id', GITHUB_CLIENT_SECRET: 'test-secret' };
const auth = 'https://oauth.example/auth?provider=github&site_id=dmu-can.github.io';

test('authorization binds unpredictable state to secure cookie and fixes scope/site', async () => {
  const a = await worker.fetch(new Request(auth), env);
  const b = await worker.fetch(new Request(auth), env);
  assert.equal(a.status, 302);
  const url = new URL(a.headers.get('location'));
  assert.equal(url.origin, 'https://github.com');
  assert.equal(url.searchParams.get('scope'), 'public_repo');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://oauth.example/callback');
  assert.notEqual(a.headers.get('set-cookie'), b.headers.get('set-cookie'));
  assert.match(a.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax; Max-Age=600/);
  assert.equal((await worker.fetch(new Request(auth.replace('dmu-can.github.io', 'other.example')), env)).status, 403);
  assert.equal((await worker.fetch(new Request(auth), {})).status, 503);
});

test('callback rejects missing/mismatched state without exchanging a token', async t => {
  const exchange = t.mock.method(globalThis, 'fetch', () => { throw new Error('must not exchange'); });
  const response = await worker.fetch(new Request('https://oauth.example/callback?code=abc&state=forged'), env);
  assert.equal(response.status, 403);
  assert.equal(exchange.mock.callCount(), 0);
});

test('valid callback exchanges code and only sends token to approved opener', async t => {
  const start = await worker.fetch(new Request(auth), env);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const exchange = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://github.com/login/oauth/access_token');
    assert.equal(options.body.get('client_secret'), 'test-secret');
    return Response.json({ access_token: 'test-token' });
  });
  const response = await worker.fetch(new Request(`https://oauth.example/callback?code=abc&state=${state}`, { headers: { Cookie: start.headers.get('set-cookie').split(';')[0] } }), env);
  assert.equal(response.status, 200);
  assert.equal(exchange.mock.callCount(), 1);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(response.headers.get('set-cookie'), /Max-Age=0/);
  const html = await response.text();
  const nonce = html.match(/script nonce="([^"]+)"/)[1];
  assert.ok(response.headers.get('content-security-policy').includes(`'nonce-${nonce}'`));
  const sent = [];
  const opener = { postMessage: (...args) => sent.push(args) };
  let receive;
  const window = { opener, addEventListener: (_, fn) => { receive = fn; }, removeEventListener() {}, close() {} };
  vm.runInNewContext(html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1], { window });
  assert.equal(sent[0][0], 'authorizing:github');
  receive({ origin: 'https://untrusted.example', source: opener, data: 'authorizing:github' });
  receive({ origin: env.CMS_ORIGIN, source: {}, data: 'authorizing:github' });
  assert.equal(sent.length, 1);
  receive({ origin: env.CMS_ORIGIN, source: opener, data: 'authorizing:github' });
  assert.equal(sent.length, 2);
  assert.equal(sent[1][1], env.CMS_ORIGIN);
  assert.ok(sent[1][0].startsWith('authorization:github:success:'));
});
