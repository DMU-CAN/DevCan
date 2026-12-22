import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, access } from 'node:fs/promises';

test('Pages uses Git JSON, preserves schemas and resolves all detail/media paths', async () => {
  const base = process.env.BASE_PATH ?? '/DevCan/';
  const data = JSON.parse(await readFile('dist/content/site.json', 'utf8'));
  for (const [folder, route, key] of [['gallery', 'activities', 'gallery'], ['projects', 'portfolio', 'projects']]) {
    const files = (await readdir(`content/${folder}`)).filter(f => f.endsWith('.json'));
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
});

test('CMS image references map to files in the configured media library', async () => {
  const config = await readFile('public/admin/config.yml', 'utf8');
  const mediaFolder = config.match(/^media_folder: (.+)$/m)[1].trim();
  const publicFolder = config.match(/^public_folder: (.+)$/m)[1].trim();
  const files = (await readdir('content/gallery')).filter(file => file.endsWith('.json'));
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
