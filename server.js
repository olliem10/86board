// 86 Board dev server. Node.js built-ins only: nothing to install.
// Development use with made-up data only (see docs/BRIEF.md, sections 8 and 9).
//
// Step 2: serves the page and styles.json. Shared live board state, the
// server-side PIN check and the change log arrive in step 4.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 8686;
// Only this laptop by default. Set HOST=0.0.0.0 to test from another device on your own Wi-Fi.
const HOST = process.env.HOST || '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

async function send(res, file) {
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  const { pathname } = new URL(req.url, 'http://localhost');

  if (pathname === '/styles.json') return send(res, path.join(ROOT, 'styles.json'));

  let rel;
  try {
    rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    res.writeHead(400).end(); // malformed %-encoding
    return;
  }
  const file = path.resolve(PUBLIC_DIR, rel);
  // Refuse anything that resolves outside public/ (e.g. "/../.env").
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(404).end();
    return;
  }
  return send(res, file);
});

server.listen(PORT, HOST, () => {
  console.log(`86 Board dev server: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log('Made-up data only. Do not use on the work iPads until approved.');
});
