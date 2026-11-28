import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { validateApplication, validateContent, requireAdmin } from '../worker/index.js';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

let mf;
let db;
const origin = 'http://localhost';
const application = { name: '테스트', studentId: '20260001', dept: '컴퓨터소프트웨어공학과', phone: '010-1234-5678', interest: '웹', message: '함께 개발하고 싶습니다.' };
const gallery = { imageUrl: 'assets/images/OT.png', size: 'normal', category: 'news', title: '테스트 사진', date: '2026.11', order: 1 };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=', 'base64');

async function request(path, method = 'GET', data, headers = {}) {
  const options = { method, headers: { ...(['GET', 'HEAD'].includes(method) ? {} : { Origin: origin }), ...headers } };
  if (data instanceof FormData) {
    const encoded = new Response(data);
    options.body = new Uint8Array(await encoded.arrayBuffer());
    options.headers['Content-Type'] = encoded.headers.get('Content-Type');
  }
  else if (data !== undefined) { options.body = JSON.stringify(data); options.headers['Content-Type'] = 'application/json'; }
  return mf.dispatchFetch(origin + path, options);
}

before(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, scriptPath: '.wrangler/test-worker/index.js',
    compatibilityDate: '2026-11-28', compatibilityFlags: ['nodejs_compat'],
    bindings: { ENVIRONMENT: 'development', DEV_AUTH: 'true' },
    d1Databases: { DB: 'test-db' }, r2Buckets: { PHOTOS: 'test-photos' },
    serviceBindings: { ASSETS: request => new URL(request.url).pathname.endsWith('.html')
      ? Response.redirect(new URL('/admin', request.url), 307)
      : new Response('<html>admin</html>', { headers: { 'Content-Type': 'text/html' } }) }
  }));
  db = await mf.getD1Database('DB');
  // D1 exec expects one statement per line.
  const schema = await readFile('migrations/0001_schema.sql', 'utf8');
  for (const statement of schema.split(';').map(v => v.trim()).filter(Boolean)) await db.prepare(statement).run();
  const seed = await readFile('migrations/0002_initial_content.sql', 'utf8');
  await db.exec(seed.split('\n').filter(line => !line.startsWith('--')).join('\n'));
});
after(async () => { await mf?.dispose(); });

test('production rejects unconfigured, absent and forged admin authentication', async () => {
  const request = new Request('https://devcan.site/api/admin/session');
  await assert.rejects(requireAdmin(request, {}), { status: 503 });
  const env = { ACCESS_TEAM_DOMAIN: 'club.cloudflareaccess.com', ACCESS_AUD: 'test', ADMIN_EMAILS: 'club@gmail.com', DEV_AUTH: 'true', ENVIRONMENT: 'development' };
  await assert.rejects(requireAdmin(request, env), { status: 401 });
  await assert.rejects(requireAdmin(new Request(request, { headers: { 'Cf-Access-Authenticated-User-Email': 'club@gmail.com', 'Cf-Access-Jwt-Assertion': 'fake.jwt.token' } }), env), { status: 401 });
});

test('Google Access JWT requires a valid signature, audience, expiry and allowed email', async () => {
  const issuer = 'https://auth-test.cloudflareaccess.com';
  const env = { ACCESS_TEAM_DOMAIN: 'auth-test.cloudflareaccess.com', ACCESS_AUD: 'club-admin', ADMIN_EMAILS: 'club@gmail.com' };
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.equal(String(url), issuer + '/cdn-cgi/access/certs');
    return Response.json({ keys: [jwk] });
  };
  async function authenticate(email, audience = 'club-admin', expiration = '5m', key = privateKey) {
    const token = await new SignJWT({ email }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime(expiration).sign(key);
    return requireAdmin(new Request('https://devcan.site/api/admin/session', { headers: { 'Cf-Access-Jwt-Assertion': token } }), env);
  }
  try {
    assert.equal((await authenticate('club@gmail.com')).email, 'club@gmail.com');
    await assert.rejects(authenticate('other@gmail.com'), { status: 403 });
    await assert.rejects(authenticate('club@gmail.com', 'another-application'), { status: 401 });
    await assert.rejects(authenticate('club@gmail.com', 'club-admin', Math.floor(Date.now() / 1000) - 60), { status: 401 });
    const attacker = await generateKeyPair('RS256');
    await assert.rejects(authenticate('club@gmail.com', 'club-admin', '5m', attacker.privateKey), { status: 401 });
  } finally { globalThis.fetch = originalFetch; }
});

test('local session is explicit, admin page never cached, and origin checks protect writes', async () => {
  const session = await (await request('/api/admin/session')).json();
  assert.equal(session.development, true);
  const page = await request('/admin');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal((await request('/api/admin/seed', 'POST', undefined, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await mf.dispatchFetch(origin + '/api/admin/seed', { method: 'POST' })).status, 403);
});

test('content CRUD preserves an intentionally empty collection', async () => {
  const initial = await (await request('/api/content')).json();
  assert.equal(initial.members.length, 6);
  const data = { icon: 'code', title: '새 활동', desc: '설명', tags: ['웹'], order: 1 };
  assert.equal((await request('/api/admin/collections/activities/test', 'PUT', data)).status, 200);
  assert.equal((await (await request('/api/content')).json()).activities.find(v => v.id === 'test').title, data.title);
  for (const item of (await (await request('/api/content')).json()).activities) {
    assert.equal((await request('/api/admin/collections/activities/' + item.id, 'DELETE')).status, 200);
  }
  assert.deepEqual((await (await request('/api/content')).json()).activities, []);
  assert.equal((await request('/api/admin/seed', 'POST')).status, 200);
  assert.equal((await (await request('/api/content')).json()).activities.length, 6);
});

test('server validates content, sanitizes notice HTML and rejects unsafe image URLs', () => {
  const data = validateContent('notices', { title: '공지', detailHtml: '<p onclick="alert(1)">안내<script>alert(1)</script><a href="javascript:alert(1)">링크</a></p>', pinned: false, order: 0, badgeType: 'default' });
  assert.equal(data.detailHtml, '<p>안내<a>링크</a></p>');
  assert.throws(() => validateContent('gallery', { ...gallery, imageUrl: 'javascript:alert(1)' }), { status: 400 });
  assert.throws(() => validateContent('gallery', { ...gallery, order: -1 }), { status: 400 });
  assert.throws(() => validateApplication({ ...application, studentId: '../x' }), { status: 400 });
});

test('photo upload, retrieval, replacement and deletion manage R2 and storage accounting', async () => {
  async function upload() {
    const form = new FormData();
    form.set('data', JSON.stringify(gallery));
    form.set('image', new Blob([png], { type: 'image/png' }), 'photo.png');
    const response = await request('/api/admin/collections/gallery/upload-test', 'PUT', form);
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).imageUrl;
  }
  const first = await upload();
  const image = await request(first);
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  const second = await upload();
  assert.notEqual(second, first);
  assert.equal((await request(first)).status, 404);
  assert.equal((await request('/api/admin/collections/gallery/upload-test', 'DELETE')).status, 200);
  assert.equal((await request(second)).status, 404);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM images').first()).n, 0);
});

test('upload rejects disguised HTML, oversize requests and total storage over limit', async () => {
  const invalid = new FormData();
  invalid.set('data', JSON.stringify(gallery));
  invalid.set('image', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'fake.png');
  assert.equal((await request('/api/admin/collections/gallery/invalid', 'PUT', invalid)).status, 400);
  const huge = new FormData();
  huge.set('data', JSON.stringify(gallery));
  huge.set('image', new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: 'image/png' }), 'large.png');
  assert.equal((await request('/api/admin/collections/gallery/large', 'PUT', huge)).status, 400);
  await db.prepare('INSERT INTO images (key, size) VALUES (?, ?)').bind('quota-test', 2 * 1024 * 1024 * 1024).run();
  try {
    const form = new FormData();
    form.set('data', JSON.stringify(gallery));
    form.set('image', new Blob([png], { type: 'image/png' }), 'quota.png');
    assert.equal((await request('/api/admin/collections/gallery/quota', 'PUT', form)).status, 413);
  } finally { await db.prepare('DELETE FROM images WHERE key = ?').bind('quota-test').run(); }
});

test('applications validate input, handle concurrent duplicates atomically and keep PII private', async () => {
  assert.equal((await request('/api/applications', 'POST', { ...application, phone: 'x' })).status, 400);
  const responses = await Promise.all([request('/api/applications', 'POST', application), request('/api/applications', 'POST', application)]);
  assert.deepEqual(responses.map(v => v.status).sort(), [201, 409]);
  const publicContent = await (await request('/api/content')).json();
  assert.equal(publicContent.applications, undefined);
  assert.equal((await request('/api/applications')).status, 404);
  const items = await (await request('/api/admin/collections/applications')).json();
  assert.equal(items.length, 1);
  assert.equal(items[0].message, application.message);
  assert.ok(items[0].submittedAt);
  const backup = await (await request('/api/admin/export')).json();
  assert.equal(backup.applications[0].studentId, application.studentId);
  assert.equal((await request('/api/admin/collections/applications/' + application.studentId, 'DELETE')).status, 200);
});

test('submission attempts are rate limited per hour', async () => {
  for (let i = 0; i < 21; i++) {
    const response = await request('/api/applications', 'POST', { ...application, studentId: String(20300000 + i) }, { 'CF-Connecting-IP': '192.0.2.20' });
    if (i < 20) assert.equal(response.status, 201);
    else assert.equal(response.status, 429);
  }
});
