import { audit } from '../db.js';
import {
  appLogs,
  installApp,
  listApps,
  startApp,
  stopApp,
} from '../apps.js';

export function registerAppRoutes(app, { config, guard, rootDir }) {
  const db = app.db;
  const scope = { rootDir, home: config.home };

  app.get('/api/apps', { preHandler: guard }, async () => ({ apps: listApps(scope) }));

  app.post('/api/apps/:name/start', { preHandler: guard }, async (req, reply) => {
    try {
      const result = startApp(scope, req.params.name);
      audit(db, { action: 'app.start', detail: req.params.name, ip: req.ip });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });

  app.post('/api/apps/:name/stop', { preHandler: guard }, async (req, reply) => {
    try {
      const result = stopApp(scope, req.params.name);
      audit(db, { action: 'app.stop', detail: req.params.name, ip: req.ip });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });

  app.post('/api/apps/:name/install', { preHandler: guard }, async (req, reply) => {
    try {
      const result = await installApp(scope, req.params.name);
      audit(db, { action: 'app.install', detail: req.params.name, ip: req.ip });
      if (!result.ok) return reply.code(400).send({ error: `Install gagal (kode ${result.code})`, log: result.log });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });

  app.get('/api/apps/:name/logs', { preHandler: guard }, async (req) => ({
    logs: appLogs(config.home, req.params.name, Number(req.query.lines) || 200),
  }));
}
