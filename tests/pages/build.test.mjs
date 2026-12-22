import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile, readdir, access } from 'node:fs/promises';
import { contentFiles } from '../../scripts/pages.mjs';

test('Pages uses Git JSON, preserves schemas and resolves all detail/media paths', async () => {
  const base = process.env.BASE_PATH ?? '/DevCan/';
  const data = JSON.parse(await readFile('dist/content/site.json', 'utf8'));
  for (const [folder, route, key] of [['gallery', 'activities', 'gallery'], ['projects', 'portfolio', 'projects']]) {
    const files = await contentFiles(`content/${folder}`);
    assert.equal(data[key].length, files.length);
    const generated = await readdir(`dist/${route}`);
    assert.deepEqual(generated.filter(f => f !== 'index.html').sort(), files.map(f => f.slice(0, -5)).sort());
    for (const item of data[key]) {
      assert.ok(item.detailUrl.startsWith(base + route + '/'));
      const html = await readFile('dist/' + item.detailUrl.slice(base.length) + 'index.html', 'utf8');
      assert.ok(html.includes(`href="${base}"`));
      assert.ok(html.includes(`href="${base}css/styles.css"`));
      for (const image of [item.imageUrl, item.thumbnail, ...item.images].filter(Boolean)) {
        assert.ok(image.startsWith(base + 'assets/'));
        await access('dist/' + image.slice(base.length));
      }
    }
  }
  const home = await readFile('dist/index.html', 'utf8');
  assert.ok(home.includes('data-content-source="git"'));
  assert.ok(home.includes('js/pages-form.js'));
  const admin = await readFile('dist/admin.html', 'utf8');
  assert.ok(admin.includes('href="admin/"'));
  assert.ok(!admin.includes('src="js/admin.js"'));
  const config = await readFile('dist/admin/config.yml', 'utf8');
  assert.ok(config.includes('branch: main'));
  assert.ok(config.includes(`base_url: ${process.env.DECAP_OAUTH_URL || 'https://devcan-cms-oauth.dmu-can-1988.workers.dev'}`));
  assert.ok(!config.includes('netlify'));
  assert.ok(config.includes('media_folder: assets/images'));
  assert.ok(config.includes(`public_folder: ${base}assets/images`));
  await access('dist/admin/index.html');
  const app = await readFile('dist/admin/index.html', 'utf8');
  assert.match(app, /src="app\.js\?v=[a-f0-9]{12}"/);
  assert.match(home, /src="js\/pages-form\.js\?v=[a-f0-9]{12}"/);
  assert.ok(!app.includes('unpkg.com'));
  const settings = JSON.parse(await readFile('dist/admin/settings.json', 'utf8'));
  assert.equal(settings.backend.name, 'github');
  assert.equal(settings.base, base);
  assert.equal(settings.collections[0].folder, 'content/gallery');
  await access('dist/admin/decap.html');
  const members=await contentFiles('content/members');assert.equal(data.members.length,members.length);
  for(const member of data.members)await access('dist/'+member.photoUrl.slice(base.length));
  assert.equal(data.settings.phone,JSON.parse(await readFile('content/settings/site.json','utf8')).phone);
  const runtime=JSON.parse(await readFile('dist/content/runtime.json','utf8'));assert.ok(runtime.applicationsApi.startsWith('https://'));
});

test('CMS image references map to files in the configured media library', async () => {
  const config = await readFile('public/admin/config.yml', 'utf8');
  const mediaFolder = config.match(/^media_folder: (.+)$/m)[1].trim();
  const publicFolder = config.match(/^public_folder: (.+)$/m)[1].trim();
  const files = await contentFiles('content/gallery');
  for (const file of files) {
    const item = JSON.parse(await readFile(`content/gallery/${file}`, 'utf8'));
    for (const image of [item.imageUrl, ...(item.images ?? [])].filter(Boolean)) {
      assert.ok(image.startsWith(publicFolder + '/'), `${file}: image must use the CMS public path`);
      const repoPath = mediaFolder + image.slice(publicFolder.length);
      await access(repoPath);
      assert.equal(new URL(image, 'https://dmu-can.github.io/DevCan/admin/').pathname, image);
    }
  }
});

test('grid thumbnails exist and changing the CMS image updates the frontend imageUrl', async () => {
  const config = await readFile('dist/admin/config.yml', 'utf8');
  const activitiesConfig = config.split('  - name: activities')[1].split('  - name: portfolio')[0];
  assert.ok(activitiesConfig.includes('name: thumbnail, label: 대표 이미지, widget: image'));
  for (const file of await contentFiles('content/gallery')) {
    if (!file.endsWith('.json')) continue;
    const item = JSON.parse(await readFile(`content/gallery/${file}`, 'utf8'));
    assert.equal(item.thumbnail, item.imageUrl, `${file} must display the same image in the CMS grid and website`);
  }
  let handler;
  let initialized = false;
  vm.runInNewContext(await readFile('dist/admin/cms.js', 'utf8'), {
    CMS: {
      registerEventListener: event => { assert.equal(event.name, 'preSave'); handler = event.handler; },
      init: () => { assert.ok(handler); initialized = true; }
    }
  });
  assert.ok(initialized);
  const changed = new Map([['thumbnail', '/DevCan/assets/images/replacement.png'], ['imageUrl', '/DevCan/assets/images/old.png']]);
  const saved = handler({ entry: new Map([['collection', 'activities'], ['data', changed]]) });
  assert.equal(saved.get('imageUrl'), '/DevCan/assets/images/replacement.png');
  const project = new Map([['thumbnail', '/DevCan/assets/images/project.png'], ['title', 'Project']]);
  const result = handler({ entry: new Map([['collection', 'portfolio'], ['data', project]]) });
  assert.equal(result, project);
  assert.ok(!result.has('imageUrl'));
});

test('deleting the last entry leaves a valid empty collection even without its Git folder', async () => {
  assert.deepEqual(await contentFiles('content/nonexistent-collection-for-test'), []);
  await assert.rejects(contentFiles('package.json'), { code: 'ENOTDIR' });
});
