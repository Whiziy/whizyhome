import {
  listDir,
  makeDir,
  readText,
  removePath,
  renamePath,
  writeBinary,
  writeText,
} from '../files.js';
import { audit } from '../db.js';

export function registerFileRoutes(app, { config, guard }) {
  const db = app.db;
  const home = config.home;
  const wrap = (handler) => async (req, reply) => {
    try {
      return await handler(req, reply);
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  };

  app.get('/api/files', { preHandler: guard }, wrap(async (req) => {
    const rel = req.query.path || '.';
    return { ...listDir(home, rel), home };
  }));

  app.get('/api/files/read', { preHandler: guard }, wrap(async (req) => {
    return readText(home, req.query.path);
  }));

  app.post('/api/files/write', { preHandler: guard }, wrap(async (req) => {
    const { path: rel, content } = req.body || {};
    const result = writeText(home, rel, content);
    audit(db, { actor: 'admin', action: 'file.write', detail: rel, ip: req.ip });
    return result;
  }));

  app.post('/api/files/mkdir', { preHandler: guard }, wrap(async (req) => {
    const { path: rel } = req.body || {};
    const result = makeDir(home, rel);
    audit(db, { actor: 'admin', action: 'file.mkdir', detail: rel, ip: req.ip });
    return result;
  }));

  app.post('/api/files/rename', { preHandler: guard }, wrap(async (req) => {
    const { from, to } = req.body || {};
    const result = renamePath(home, from, to);
    audit(db, { actor: 'admin', action: 'file.rename', detail: `${from} -> ${to}`, ip: req.ip });
    return result;
  }));

  app.post('/api/files/upload', { preHandler: guard }, wrap(async (req) => {
    const { path: rel, content, encoding } = req.body || {};
    const buffer = Buffer.from(String(content || ''), encoding === 'base64' ? 'base64' : 'utf8');
    if (buffer.length > 32 * 1024 * 1024) throw new Error('File lebih dari 32 MB');
    const result = encoding === 'base64'
      ? writeBinary(home, rel, buffer)
      : writeText(home, rel, buffer.toString('utf8'));
    audit(db, { actor: 'admin', action: 'file.upload', detail: rel, ip: req.ip });
    return result;
  }));

  app.delete('/api/files', { preHandler: guard }, wrap(async (req) => {
    const rel = req.query.path;
    const result = removePath(home, rel);
    audit(db, { actor: 'admin', action: 'file.remove', detail: rel, ip: req.ip });
    return result;
  }));
}
