import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { loadCatalogs } from './catalogs.mjs';

const catalogs = await loadCatalogs();
if (!catalogs.length) throw new Error('Keine Fragenkataloge gefunden.');

for (const catalog of catalogs) {
  if (catalog.error) throw new Error(`${catalog.file}: ${catalog.error}`);
}

const output = new URL('./dist/', import.meta.url);
await mkdir(output, { recursive: true });
for (const file of [
  'index.html', 'app.js', 'styles.css', 'favicon.svg',
  'app.webmanifest', 'app-icon-180.png', 'app-icon-192.png', 'app-icon-512.png',
]) {
  await copyFile(new URL(file, import.meta.url), new URL(file, output));
}
await writeFile(new URL('catalogs.json', output), JSON.stringify({ catalogs }));
