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
    const body = fs.readFileSync(resolved);
    return reply
      .header('content-type', TYPES[path.extname(resolved)] || 'application/octet-stream')
      .send(body);
  });
}
