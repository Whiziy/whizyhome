import { audit } from '../db.js';
import {
  appInstalled,
  appLogs,
  getManifest,
  installApp,
  listApps,
  startApp,
  stopApp,
  uninstallApp,
} from '../apps.js';

export function registerAppRoutes(app, { config, guard, rootDir }) {
  const db = app.db;
  const scope = { rootDir, home: config.home };

  app.get('/api/apps', { preHandler: guard }, async () => ({ apps: listApps(scope) }));

  app.post('/api/apps/:name/start', { preHandler: guard }, async (req, reply) => {
    try {
      // Tombol Jalankan tidak boleh berakhir di "folder kerja belum ada".
      // Kalau foldernya belum ada, pasang dulu, baru start.
      const manifest = getManifest(rootDir, req.params.name);
      if (manifest && !appInstalled(config.home, manifest)) {
        const installed = await installApp(scope, req.params.name);
        if (!installed.ok) {
          return reply.code(400).send({
            error: `Pasang ${req.params.name} gagal (kode ${installed.code})`,
            log: installed.log,
          });
        }
      }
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

  app.post('/api/apps/:name/uninstall', { preHandler: guard }, async (req, reply) => {
    try {
      const result = uninstallApp(scope, req.params.name);
      audit(db, { action: 'app.uninstall', detail: req.params.name, ip: req.ip });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });

  app.get('/api/apps/:name/logs', { preHandler: guard }, async (req) => ({
    logs: appLogs(config.home, req.params.name, Number(req.query.lines) || 200),
  }));
}
