// Tiny static server for local use: `node serve.mjs [port]`. Or let beacon-core serve this folder (BEACON_WEB_DIR).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
http.createServer(async (req, res) => {
  const p = normalize(new URL(req.url, 'http://x').pathname === '/' ? '/index.html' : new URL(req.url, 'http://x').pathname).replace(/^([/\\])+/, '');
  const full = join(root, p);
  if (!full.startsWith(root + sep) || !MIME[extname(full)]) { res.writeHead(404).end('not found'); return; }
  try { res.writeHead(200, { 'content-type': MIME[extname(full)] }).end(await readFile(full)); } catch { res.writeHead(404).end('not found'); }
}).listen(Number(process.argv[2]) || 5173, '127.0.0.1', () => console.log('beacon-web on http://127.0.0.1:' + (process.argv[2] || 5173)));
