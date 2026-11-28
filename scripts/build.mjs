import { mkdir, cp, copyFile } from 'node:fs/promises';

// Only this allowlist is published. Backend files, secrets and application data stay private.
await mkdir('dist', { recursive: true });
for (const file of ['index.html', 'admin.html']) await copyFile(file, `dist/${file}`);
for (const directory of ['css', 'assets']) await cp(directory, `dist/${directory}`, { recursive: true });
await mkdir('dist/js', { recursive: true });
for (const file of ['script.js', 'admin.js', 'site-data.js', 'api.js', 'application-form.js']) {
  await copyFile(`js/${file}`, `dist/js/${file}`);
}
await copyFile('public/_headers', 'dist/_headers');
console.log('Static assets built in dist/');
