import { audit } from '../db.js';
import {
  appInstalled,
  appLogs,
  getManifest,
  installApp,
  listApps,
  listeningOnLan,
  probePort,
  startApp,
  startAppVerified,
  stopAppAndWait,
  uninstallApp,
} from '../apps.js';

export function registerAppRoutes(app, { config, guard, rootDir }) {
  const db = app.db;
  const scope = { rootDir, home: config.home };

  app.get('/api/apps', { preHandler: guard }, async () => {
    // Status "Berjalan" harus berarti portnya benar-benar menerima koneksi.
    // Proses yang hidup tapi tidak listen hanya menipu dan berakhir di
    // ERR_CONNECTION_REFUSED di browser.
    const apps = listApps(scope);
    const probed = await Promise.all(
      apps.map(async (item) => {
        if (item.status !== 'running' || !item.port) return item;
        if (!(await probePort(item.port, 600))) return { ...item, status: 'zombie' };
        return { ...item, lan: listeningOnLan(item.port) };
      }),
    );
    return { apps: probed };
  });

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
      const result = await startAppVerified(scope, req.params.name);
      audit(db, { action: 'app.start', detail: req.params.name, ip: req.ip });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message, log: error.log || null });
    }
  });

  app.post('/api/apps/:name/stop', { preHandler: guard }, async (req, reply) => {
    try {
      const result = await stopAppAndWait(scope, req.params.name);
      audit(db, { action: 'app.stop', detail: req.params.name, ip: req.ip });
      if (!result.ok) {
        return reply.code(409).send({
          error: `${req.params.name} masih memakai port ${result.port}. Coba lagi sebentar.`,
        });
      }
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
      // Hentikan dulu sampai prosesnya benar-benar hilang, baru foldernya
      // dibuang. Kalau tidak, file bisa dibuka ulang oleh proses yang masih hidup.
      await stopAppAndWait(scope, req.params.name);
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
