import { audit } from '../db.js';
import { listAudit } from '../audit.js';
import { backup, currentVersion, listBackups, pullUpdate } from '../ops.js';

export function registerOpsRoutes(app, { config, guard, rootDir }) {
  const db = app.db;

  app.get('/api/audit', { preHandler: guard }, async (req) => {
    return listAudit(db, { limit: req.query.limit, offset: req.query.offset });
  });

  app.get('/api/ops/backups', { preHandler: guard }, async () => {
    return { backups: listBackups(config.home) };
  });

  app.post('/api/ops/backup', { preHandler: guard }, async (req, reply) => {
    try {
      const result = backup(config.home);
      audit(db, {
        actor: req.whizy?.session ? 'admin' : null,
        action: 'ops.backup',
        detail: result.name,
        ip: req.ip,
      });
      return { ok: true, ...result };
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });

  app.get('/api/ops/version', { preHandler: guard }, async () => {
    return currentVersion(rootDir);
  });

  app.post('/api/ops/update', { preHandler: guard }, async (req, reply) => {
    try {
      const result = await pullUpdate(rootDir);
      audit(db, {
        actor: 'admin',
        action: 'ops.update',
        detail: `${result.before} -> ${result.after}`,
        ip: req.ip,
      });
      return { ok: true, ...result, restartRequired: result.updated };
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
}
