import { createRemoteJWKSet, jwtVerify } from 'jose';
import sanitizeHtml from 'sanitize-html';
import { siteCollections } from '../js/site-data.js';

const COLLECTIONS = Object.keys(siteCollections);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_STORAGE_BYTES = 2 * 1024 * 1024 * 1024;
const jwksCache = new Map();

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const json = (data, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
});

function localDevelopment(request, env) {
  return env.ENVIRONMENT === 'development' && env.DEV_AUTH === 'true'
    && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname);
}

export async function requireAdmin(request, env) {
  if (localDevelopment(request, env)) return { email: 'local@devcan.test', development: true };
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.ADMIN_EMAILS) {
    fail(503, '관리자 인증 설정이 필요합니다. 운영 안내를 확인해주세요.');
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) fail(401, 'Google 관리자 로그인이 필요합니다.');
  try {
    const issuer = `https://${env.ACCESS_TEAM_DOMAIN}`;
    if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)) throw new Error('Invalid issuer');
    let jwks = jwksCache.get(issuer);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
      jwksCache.set(issuer, jwks);
    }
    const { payload } = await jwtVerify(token, jwks, { issuer, audience: env.ACCESS_AUD, algorithms: ['RS256'] });
    const allowed = env.ADMIN_EMAILS.split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
    if (typeof payload.email !== 'string' || !allowed.includes(payload.email.toLowerCase())) {
      fail(403, '허용된 관리자 계정이 아닙니다.');
    }
    return { email: payload.email, development: false };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    fail(401, '관리자 인증이 만료되었거나 유효하지 않습니다. 다시 로그인해주세요.');
  }
}

function checkOrigin(request) {
  if (['GET', 'HEAD'].includes(request.method)) return;
  if (request.headers.get('Origin') !== new URL(request.url).origin) fail(403, '허용되지 않은 요청 출처입니다.');
}

async function readJson(request, maxBytes = 65536) {
  if (!request.headers.get('content-type')?.includes('application/json')) fail(415, 'JSON 요청이 필요합니다.');
  // Count actual bytes too; Content-Length alone is controlled by the caller.
  if (Number(request.headers.get('content-length')) > maxBytes) fail(413, '요청이 너무 큽니다.');
  const bytes = await readBytes(request, maxBytes);
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { fail(400, '올바른 JSON 형식이 아닙니다.'); }
}

async function readBytes(request, limit) {
  const reader = request.body?.getReader();
  if (!reader) fail(400, '요청 내용이 없습니다.');
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); fail(413, '요청 용량 제한을 초과했습니다.'); }
    chunks.push(value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

function text(value, label, max, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    fail(400, `${label} 항목을 확인해주세요. (최대 ${max}자)`);
  }
  return value.trim();
}

const fields = {
  members: ['name', 'photoUrl', 'role', 'roleLabel', 'grade', 'skills', 'order'],
  activities: ['icon', 'title', 'desc', 'tags', 'order'],
  projects: ['year', 'category', 'badge', 'icon', 'title', 'subtitle', 'team', 'desc', 'tags', 'order'],
  notices: ['badge', 'badgeType', 'icon', 'title', 'summary', 'date', 'detailHtml', 'pinned', 'order'],
  gallery: ['imageUrl', 'size', 'category', 'title', 'date', 'order']
};

function safeImageUrl(value) {
  if (/^assets\/images\/[a-zA-Z0-9._/-]+$/.test(value) && !value.includes('..')) return value;
  if (/^\/media\/[a-f0-9-]+\.(jpg|png|webp)$/.test(value)) return value;
  try { if (new URL(value).protocol === 'https:') return value; } catch { /* invalid URL */ }
  fail(400, '이미지는 업로드하거나 HTTPS 이미지 URL을 입력해주세요.');
}

export function validateContent(collection, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, '콘텐츠 형식을 확인해주세요.');
  const output = {};
  for (const field of fields[collection]) {
    const value = input[field];
    if (field === 'order') {
      if (!Number.isInteger(value) || value < 0 || value > 100000) fail(400, '순서는 0~100000의 정수여야 합니다.');
      output[field] = value;
    } else if (field === 'pinned') {
      if (typeof value !== 'boolean') fail(400, '고정 여부를 확인해주세요.');
      output[field] = value;
    } else if (['tags', 'skills'].includes(field)) {
      if (!Array.isArray(value) || value.length > 30) fail(400, '태그는 최대 30개입니다.');
      output[field] = value.map(item => text(item, '태그', 100, true));
    } else {
      output[field] = text(value ?? '', field, field === 'detailHtml' ? 30000 : ['desc', 'summary'].includes(field) ? 4000 : 2000,
        ['title', 'name'].includes(field));
    }
  }
  if (output.detailHtml) output.detailHtml = sanitizeHtml(output.detailHtml, {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'h3', 'h4', 'blockquote', 'a'],
    allowedAttributes: { a: ['href', 'title'] }, allowedSchemes: ['https', 'http', 'mailto'], allowProtocolRelative: false
  });
  for (const field of ['imageUrl', 'photoUrl']) if (field in output) output[field] = safeImageUrl(output[field]);
  const enums = {
    members: { role: ['president', 'vp', 'general'] },
    projects: { category: ['app', 'game', 'hw', 'env'] },
    notices: { badgeType: ['default', 'pin', 'event'] },
    gallery: { category: ['news', 'study', 'event', 'project'], size: ['normal', 'large', 'tall'] }
  };
  for (const [field, choices] of Object.entries(enums[collection] || {})) {
    if (!choices.includes(output[field])) fail(400, `${field} 값을 확인해주세요.`);
  }
  return output;
}

async function contentData(env) {
  const { results } = await env.DB.prepare('SELECT collection, id, data FROM content').all();
  const output = Object.fromEntries(COLLECTIONS.map(name => [name, []]));
  for (const row of results) if (output[row.collection]) output[row.collection].push({ ...JSON.parse(row.data), id: row.id });
  return output;
}

async function removeUnusedImage(env, url) {
  if (!url?.startsWith('/media/')) return;
  const referenced = await env.DB.prepare("SELECT 1 FROM content WHERE json_extract(data, '$.imageUrl') = ? OR json_extract(data, '$.photoUrl') = ? LIMIT 1").bind(url, url).first();
  if (referenced) return;
  const key = url.slice('/media/'.length);
  await env.PHOTOS.delete(key);
  await env.DB.prepare('DELETE FROM images WHERE key = ?').bind(key).run();
}

function imageType(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return ['jpg', 'image/jpeg'];
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return ['png', 'image/png'];
  const string = new TextDecoder().decode(bytes.slice(0, 12));
  if (string.startsWith('RIFF') && string.slice(8) === 'WEBP') return ['webp', 'image/webp'];
  fail(400, 'JPG, PNG, WebP 이미지만 업로드할 수 있습니다.');
}

async function saveContent(request, env, collection, id) {
  let input;
  let image;
  if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
    if (!['gallery', 'members'].includes(collection)) fail(400, '이 항목은 사진 업로드를 지원하지 않습니다.');
    const bytes = await readBytes(request, MAX_IMAGE_BYTES + 65536);
    const form = await new Response(bytes, { headers: { 'Content-Type': request.headers.get('content-type') } }).formData();
    try { input = JSON.parse(form.get('data')); } catch { fail(400, '콘텐츠 형식을 확인해주세요.'); }
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, '콘텐츠 형식을 확인해주세요.');
    image = form.get('image');
    if (!image || typeof image.arrayBuffer !== 'function' || !image.size || image.size > MAX_IMAGE_BYTES) {
      fail(400, '이미지는 2MB 이하여야 합니다.');
    }
  } else input = await readJson(request);

  const imageField = collection === 'members' ? 'photoUrl' : 'imageUrl';
  let key;
  let mime;
  let imageBytes;
  if (image) {
    imageBytes = new Uint8Array(await image.arrayBuffer());
    const [extension, type] = imageType(imageBytes);
    mime = type;
    key = `${crypto.randomUUID()}.${extension}`;
    input[imageField] = `/media/${key}`;
  }
  const payload = validateContent(collection, input);
  const previous = await env.DB.prepare('SELECT data FROM content WHERE collection = ? AND id = ?').bind(collection, id).first();
  if (key) {
    // Single SQL statement reserves capacity atomically across concurrent uploads.
    const reservation = await env.DB.prepare('INSERT INTO images (key, size) SELECT ?, ? WHERE (SELECT COALESCE(SUM(size), 0) FROM images) + ? <= ?')
      .bind(key, imageBytes.byteLength, imageBytes.byteLength, MAX_STORAGE_BYTES).run();
    if (!reservation.meta.changes) fail(413, '사진 보관 한도(2GB)에 도달했습니다. 기존 사진을 정리해주세요.');
    try {
      await env.PHOTOS.put(key, imageBytes, { httpMetadata: { contentType: mime } });
    } catch (error) {
      await env.DB.prepare('DELETE FROM images WHERE key = ?').bind(key).run();
      throw error;
    }
  }
  try {
    await env.DB.prepare("INSERT INTO content (collection, id, data) VALUES (?, ?, ?) ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')")
      .bind(collection, id, JSON.stringify(payload)).run();
  } catch (error) {
    if (key) { await env.PHOTOS.delete(key); await env.DB.prepare('DELETE FROM images WHERE key = ?').bind(key).run(); }
    throw error;
  }
  if (previous) await removeUnusedImage(env, JSON.parse(previous.data)[imageField]);
  return json({ id, ...payload });
}

export function validateApplication(input) {
  if (!input || typeof input !== 'object') fail(400, '지원서 내용을 확인해주세요.');
  const output = {};
  for (const [field, label, max] of [
    ['name', '이름', 80], ['studentId', '학번', 20], ['dept', '학과', 120],
    ['phone', '연락처', 30], ['interest', '관심 분야', 100], ['message', '지원 동기', 3000]
  ]) output[field] = text(input[field], label, max, true);
  if (!/^\d{6,20}$/.test(output.studentId)) fail(400, '학번은 6~20자리 숫자로 입력해주세요.');
  if (!/^[+\d()\s-]{8,30}$/.test(output.phone)) fail(400, '연락처 형식을 확인해주세요.');
  return output;
}

async function submitApplication(request, env) {
  const input = await readJson(request, 16384);
  if (input.website) fail(400, '지원서를 접수할 수 없습니다.');
  const data = validateApplication(input);
  if (!localDevelopment(request, env)) {
    if (!env.TURNSTILE_SECRET_KEY || !env.TURNSTILE_SITE_KEY) fail(503, '현재 지원 접수를 준비 중입니다.');
    const token = text(input.turnstileToken ?? '', '봇 방지 인증', 2048, true);
    const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token,
        remoteip: request.headers.get('CF-Connecting-IP') || '' })
    });
    const result = await check.json();
    if (!result.success || result.hostname !== new URL(request.url).hostname || result.action !== 'application') {
      fail(400, '봇 방지 인증을 다시 진행해주세요.');
    }
  }
  const hour = Math.floor(Date.now() / 3600000);
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  // Rotating hash keeps raw IP addresses out of the application database.
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${hour}:${ip}`)))].map(v => v.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare('DELETE FROM submission_limits WHERE window < ?').bind(hour - 1).run();
  const limit = await env.DB.prepare('INSERT INTO submission_limits (client_hash, window, count) VALUES (?, ?, 1) ON CONFLICT(client_hash) DO UPDATE SET count = count + 1 RETURNING count').bind(hash, hour).first();
  if (limit.count > 20) fail(429, '접수 시도가 많습니다. 잠시 후 다시 시도해주세요.');
  const result = await env.DB.prepare('INSERT INTO applications (student_id, name, dept, phone, interest, message) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(student_id) DO NOTHING')
    .bind(data.studentId, data.name, data.dept, data.phone, data.interest, data.message).run();
  if (!result.meta.changes) fail(409, '이미 접수된 학번입니다. 수정이 필요하면 동아리에 문의해주세요.');
  return json({ ok: true }, 201);
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  checkOrigin(request);
  if (path === '/api/config' && request.method === 'GET') return json({
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
    applicationsEnabled: localDevelopment(request, env) || !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY),
    development: localDevelopment(request, env)
  });
  if (path === '/api/content' && request.method === 'GET') return json(await contentData(env));
  if (path === '/api/applications' && request.method === 'POST') return submitApplication(request, env);
  if (path.startsWith('/media/') && ['GET', 'HEAD'].includes(request.method)) {
    const key = path.slice('/media/'.length);
    if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(key)) fail(404, '사진을 찾을 수 없습니다.');
    const object = await env.PHOTOS.get(key);
    if (!object) fail(404, '사진을 찾을 수 없습니다.');
    const headers = new Headers({ 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", ETag: object.httpEtag });
    object.writeHttpMetadata(headers);
    if (request.headers.get('If-None-Match') === object.httpEtag) return new Response(null, { status: 304, headers });
    return new Response(request.method === 'HEAD' ? null : object.body, { headers });
  }
  if (path.startsWith('/api/admin/') || path === '/admin' || path.startsWith('/admin/') || path === '/admin.html') {
    const user = await requireAdmin(request, env);
    if (path === '/api/admin/session' && request.method === 'GET') return json(user);
    if (path === '/api/admin/export' && request.method === 'GET') {
      const applications = await env.DB.prepare('SELECT student_id AS studentId, name, dept, phone, interest, message, submitted_at AS submittedAt FROM applications ORDER BY submitted_at DESC').all();
      const response = json({ exportedAt: new Date().toISOString(), content: await contentData(env), applications: applications.results });
      response.headers.set('Content-Disposition', 'attachment; filename="devcan-backup.json"');
      return response;
    }
    if (path === '/api/admin/seed' && request.method === 'POST') {
      const statements = [];
      for (const [collection, items] of Object.entries(siteCollections)) for (const { id, ...data } of items) {
        statements.push(env.DB.prepare('INSERT INTO content (collection, id, data) VALUES (?, ?, ?) ON CONFLICT(collection, id) DO NOTHING').bind(collection, id, JSON.stringify(validateContent(collection, data))));
      }
      await env.DB.batch(statements);
      return json({ ok: true });
    }
    const match = path.match(/^\/api\/admin\/collections\/([a-z]+)(?:\/([^/]+))?$/);
    if (match) {
      const [, collection, rawId] = match;
      const id = rawId ? decodeURIComponent(rawId) : null;
      if (!COLLECTIONS.includes(collection) && collection !== 'applications') fail(404, '항목을 찾을 수 없습니다.');
      if (id && (id.length > 120 || /[\x00-\x1f/]/.test(id))) fail(400, '잘못된 ID입니다.');
      if (request.method === 'GET' && !id) {
        if (collection === 'applications') {
          const { results } = await env.DB.prepare('SELECT student_id AS id, student_id AS studentId, name, dept, phone, interest, message, submitted_at AS submittedAt FROM applications ORDER BY submitted_at DESC').all();
          return json(results);
        }
        return json((await contentData(env))[collection]);
      }
      if (id && request.method === 'PUT' && collection !== 'applications') return saveContent(request, env, collection, id);
      if (id && request.method === 'DELETE') {
        if (collection === 'applications') await env.DB.prepare('DELETE FROM applications WHERE student_id = ?').bind(id).run();
        else {
          const previous = await env.DB.prepare('SELECT data FROM content WHERE collection = ? AND id = ?').bind(collection, id).first();
          await env.DB.prepare('DELETE FROM content WHERE collection = ? AND id = ?').bind(collection, id).run();
          if (previous) {
            const data = JSON.parse(previous.data);
            await removeUnusedImage(env, data.imageUrl || data.photoUrl);
          }
        }
        return json({ ok: true });
      }
    }
    if (!path.startsWith('/api/')) {
      // Static Assets canonicalizes admin.html to /admin. Fetch the canonical URL
      // to avoid returning a redirect back to this same authenticated route.
      const response = await env.ASSETS.fetch(new Request(new URL('/admin', url), request));
      const secured = new Response(response.body, response);
      secured.headers.set('Cache-Control', 'no-store');
      return secured;
    }
  }
  if (path.startsWith('/api/')) fail(404, 'API를 찾을 수 없습니다.');
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    try { return await route(request, env); }
    catch (error) {
      if (!(error instanceof HttpError)) console.error('Request failed', error);
      return json({ error: error instanceof HttpError ? error.message : '서버 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.' }, error.status || 500);
    }
  }
};
