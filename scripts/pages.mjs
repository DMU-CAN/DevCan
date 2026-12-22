import { mkdir, cp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { siteCollections } from '../js/site-data.js';
import { build } from 'esbuild';
import { parse } from 'yaml';
import { carouselMarkup, photoList } from '../js/carousel.js';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export async function contentFiles(folder) {
  try { return (await readdir(folder)).filter(file => file.endsWith('.json')).sort(); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
async function versionAssets(html, directory) {
  const references = [...html.matchAll(/(?:src|href)="((?:\.\.\/)?(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:js|css))"/g)];
  const versions = await Promise.all(references.map(async ([, file]) => {
    const bytes = await readFile(resolve(directory, file));
    return [file, createHash('sha256').update(bytes).digest('hex').slice(0,12)];
  }));
  for (const [file, version] of versions) html = html.replaceAll(`="${file}"`, `="${file}?v=${version}"`);
  return html;
}
export async function buildPages() {
  const rawBase = process.env.BASE_PATH ?? '/DevCan/';
  if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(rawBase)) throw new Error('BASE_PATH must be / or /path/');
  const base = rawBase;
  // This directory is exclusively generated output; clear it so deleted entries disappear.
  await rm('dist', { recursive: true, force: true });
  await mkdir('dist', { recursive: true });
  for (const dir of ['css', 'js', 'assets']) await cp(dir, `dist/${dir}`, { recursive: true });
  await cp('public/admin', 'dist/admin', { recursive: true });
  const asset = value => {
    if (!value) return '';
    const path = String(value).replace(/^\/(?:DevCan\/)?/, '');
    if (!path.startsWith('assets/') || path.split('/').includes('..') || /[\\?#]/.test(path)) {
      throw new Error(`Use repository assets/ images, not external or legacy /media/ URLs: ${value}`);
    }
    return base + path;
  };
  const page = (title, content) => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} | CAN</title><link rel="stylesheet" href="${base}css/styles.css"><link rel="stylesheet" href="${base}css/carousel.css"></head><body><main class="container" style="padding:60px 24px"><a href="${base}">← CAN 홈</a><article style="max-width:900px;margin:32px auto"><h1>${escape(title)}</h1>${content}</article></main><script type="module" src="${base}js/carousel.js"></script></body></html>`;
  const data = structuredClone(siteCollections);
  for (const [folder, route, key] of [['gallery', 'activities', 'gallery'], ['projects', 'portfolio', 'projects']]) {
    data[key] = [];
    for (const file of await contentFiles(`content/${folder}`)) {
      const id = file.slice(0, -5);
      if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error(`Invalid content filename: ${file}`);
      const item = JSON.parse(await readFile(`content/${folder}/${file}`, 'utf8'));
      if (typeof item.title !== 'string' || !item.title.trim()) throw new Error(`Missing title: ${file}`);
      const required = key === 'gallery' ? ['date', 'imageUrl'] : ['year', 'team', 'desc'];
      for (const field of required) if (typeof item[field] !== 'string') throw new Error(`Invalid ${field}: ${file}`);
      const categories = key === 'gallery' ? ['news', 'study', 'event', 'project'] : ['app', 'game', 'hw', 'env'];
      if (!categories.includes(item.category)) throw new Error(`Invalid category: ${file}`);
      if (item.tags && (!Array.isArray(item.tags) || item.tags.some(t => typeof t !== 'string'))) throw new Error(`Invalid tags: ${file}`);
      if (item.link && !/^https?:\/\//i.test(item.link)) throw new Error(`Invalid link: ${file}`);
      for (const field of ['imageUrl', 'thumbnail']) if (item[field]) item[field] = asset(item[field]);
      item.images = (item.images ?? []).map(asset);
      for (const src of [item.imageUrl, item.thumbnail, ...item.images].filter(Boolean)) {
        await readFile(src.slice(base.length)); // Fail on missing uploaded files.
      }
      item.id = id;
      item.detailUrl = `${base}${route}/${id}/`;
      data[key].push(item);
      await mkdir(`dist/${route}/${id}`, { recursive: true });
      const detail = `<p>${escape(item.date || item.period || item.year)}</p><p>${escape(item.team)}</p><div class="detail-gallery">${carouselMarkup(photoList(item),item.title)}</div><p style="white-space:pre-wrap">${escape(item.desc)}</p><p>${escape((item.tags ?? []).join(' · '))}</p><div style="white-space:pre-wrap">${escape(item.body)}</div>${item.link ? `<p><a href="${escape(item.link)}" rel="noopener noreferrer">프로젝트 방문</a></p>` : ''}`;
      await writeFile(`dist/${route}/${id}/index.html`, page(item.title, detail));
    }
    await mkdir(`dist/${route}`, { recursive: true });
    await writeFile(`dist/${route}/index.html`, page(key === 'gallery' ? '활동 사진' : '포트폴리오', data[key].length ? data[key].map(item => `<p><a href="${item.detailUrl}">${escape(item.title)}</a></p>`).join('') : '<p>등록된 콘텐츠가 없습니다.</p>'));
  }
  data.members = [];
  for (const file of await contentFiles('content/members')) {
    const member = JSON.parse(await readFile(`content/members/${file}`,'utf8'));
    if (!member.name || !['president','vp','general'].includes(member.role)) throw new Error(`Invalid member: ${file}`);
    member.photoUrl = asset(member.photoUrl);
    await readFile(member.photoUrl.slice(base.length));
    data.members.push(member);
  }
  data.settings = JSON.parse(await readFile('content/settings/site.json','utf8'));
  await mkdir('dist/content', { recursive: true });
  await writeFile('dist/content/site.json', JSON.stringify(data));
  let home = await readFile('index.html', 'utf8');
  home = home.replace('<html lang="ko">', '<html lang="ko" data-content-source="git">');
  home = home.replace('<script type="module" src="js/application-form.js"></script>', '<script type="module" src="js/pages-form.js"></script>');
  await writeFile('dist/index.html', home);
  await writeFile('dist/admin.html', '<!doctype html><html lang="ko"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=admin/"><title>CAN 관리자</title><a href="admin/">관리자 페이지 열기</a></html>');
  let config = await readFile('public/admin/config.yml', 'utf8');
  config = config.replace('public_folder: /DevCan/assets/images', `public_folder: ${base}assets/images`);
  if (process.env.DECAP_OAUTH_URL) {
    const url = new URL(process.env.DECAP_OAUTH_URL);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) throw new Error('DECAP_OAUTH_URL must be an HTTPS origin');
    config = config.replace(/^  base_url: .+$/m, `  base_url: ${url.origin}`);
  }
  await writeFile('dist/admin/config.yml', config);
  const settings = { ...parse(config), base };
  await writeFile('dist/content/runtime.json',JSON.stringify({applicationsApi:settings.applications_api}));
  await writeFile('dist/admin/settings.json', JSON.stringify(settings));
  await build({ entryPoints: ['public/admin/app.js'], outfile: 'dist/admin/app.js', bundle: true, format: 'esm', platform: 'browser', target: ['es2022'], minify: true, define: { 'process.env.NODE_ENV': '"production"' }, alias: { path: 'path-browserify' }, legalComments: 'linked' });
  for (const [file, directory] of [['dist/index.html','dist'],['dist/admin/index.html','dist/admin'],['dist/admin/decap.html','dist/admin']]) {
    await writeFile(file, await versionAssets(await readFile(file,'utf8'),directory));
  }
  await writeFile('dist/.nojekyll', '');
  console.log(`GitHub Pages built in dist/ (base ${base}, branch main)`);
}
