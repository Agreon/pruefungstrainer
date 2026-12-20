import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const catalogRoot = fileURLToPath(new URL('./catalogs/', import.meta.url));

async function findCatalogFiles(dir) {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await findCatalogFiles(full)));
    else if (e.name.endsWith('.json') && path.basename(dir) === 'pruefungen') out.push(full);
  }
  return out;
}

// "01-physische-geographie" -> "Physische Geographie"
function prettyModule(dirName) {
  return dirName
    .replace(/^\d+[-_]/, '')
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export async function loadCatalogs(root = catalogRoot) {
  const files = (await findCatalogFiles(root)).sort();
  return Promise.all(
    files.map(async (file) => {
      const rel = path.relative(root, file).split(path.sep);
      // ws-2026-27 / 01-physische-geographie / pruefungen / x.json
      const semester = rel[0];
      const moduleDir = rel.length >= 4 ? rel[rel.length - 3] : rel[0];
      const id = rel.join('/').replace(/\/pruefungen\//, '/').replace(/\.json$/, '');
      const base = { id, semester, module: prettyModule(moduleDir), file: rel.join('/') };
      try {
        const data = JSON.parse(await readFile(file, 'utf8'));
        if (!Array.isArray(data.items)) throw new Error('Feld "items" fehlt');
        return {
          ...base,
          category: data.category || path.basename(file, '.json'),
          description: data.description || '',
          items: data.items,
        };
      } catch (err) {
        return { ...base, category: path.basename(file, '.json'), items: [], error: String(err.message || err) };
      }
    }),
  );
}
