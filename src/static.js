import fs from 'node:fs';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export function registerStatic(app, publicDir) {
  app.get('/*', async (req, reply) => {
    const rel = req.params['*'] || 'index.html';
    const file = path.join(publicDir, rel);
    const resolved = path.resolve(file);
    if (!resolved.startsWith(path.resolve(publicDir))) {
      return reply.code(404).send({ error: 'Not found' });
    }
    if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      return reply.code(404).send({ error: 'Not found' });
    }
    const ext = path.extname(resolved);
    const body = fs.readFileSync(resolved);
    // Tanpa ini browser memakai salinan lama setelah `git pull`, jadi tombol
    // baru tidak muncul walau server sudah versi terbaru.
    const cache = ext === '.html' ? 'no-store' : 'no-cache';
    return reply
      .header('content-type', TYPES[ext] || 'application/octet-stream')
      .header('cache-control', cache)
      .send(body);
  });
}
