import { audit } from '../db.js';
import { startTunnel, stopTunnel, tunnelStatus } from '../tunnel.js';

export function registerTunnelRoutes(app, { config, guard }) {
  const db = app.db;

  app.get('/api/tunnel', { preHandler: guard }, async () => tunnelStatus(config.home, config));

  app.post('/api/tunnel/start', { preHandler: guard }, async (req, reply) => {
    try {
      const result = startTunnel(config);
      audit(db, { action: 'tunnel.start', detail: result.mode, ip: req.ip });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });

  app.post('/api/tunnel/stop', { preHandler: guard }, async (req) => {
    const result = stopTunnel(config.home, config);
    audit(db, { action: 'tunnel.stop', ip: req.ip });
    return result;
  });
}
