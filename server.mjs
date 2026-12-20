import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { catalogRoot, loadCatalogs } from './catalogs.mjs';

const root = process.env.CATALOG_DIR ? path.resolve(process.env.CATALOG_DIR) : catalogRoot;
const port = Number(process.env.PORT) || 8090;
const host = process.env.HOST || '127.0.0.1';

const assets = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/styles.css', 'text/css; charset=utf-8'],
  ['/app.js', 'text/javascript; charset=utf-8'],
  ['/favicon.svg', 'image/svg+xml'],
  ['/app.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['/app-icon-180.png', 'image/png'],
  ['/app-icon-192.png', 'image/png'],
  ['/app-icon-512.png', 'image/png'],
]);

const server = http.createServer(async (req, res) => {
  const requestPath = req.url.split('?')[0];
  const asset = requestPath === '/' ? '/index.html' : requestPath;
  try {
    if (requestPath === '/catalogs.json') {
      const body = JSON.stringify({ catalogs: await loadCatalogs(root) });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      return res.end(body);
    }

    const type = assets.get(asset);
    if (type) {
      const body = await readFile(new URL('.' + asset, import.meta.url));
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      return res.end(body);
    }

    res.writeHead(404);
    res.end('Nicht gefunden');
  } catch (error) {
    console.error(error);
    res.writeHead(500);
    res.end('Interner Serverfehler');
  }
});

server.listen(port, host, () => {
  const address = host === '0.0.0.0' ? 'localhost' : host;
  console.log(`Prüfungstrainer läuft auf http://${address}:${port}`);
});
