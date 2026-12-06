import { audit } from '../db.js';
import { addKey, listKeys, removeKey, sshStatus, startSsh, stopSsh } from '../ssh.js';

export function registerSshRoutes(app, { config, guard }) {
  const db = app.db;

  app.get('/api/ssh', { preHandler: guard }, async () => {
    const status = sshStatus(config.home, config.sshPort);
    return { ...status, keyList: listKeys().map(({ index, type, comment }) => ({ index, type, comment })) };
  });

  app.post('/api/ssh/start', { preHandler: guard }, async (req, reply) => {
    try {
      const result = startSsh(config.home, config.sshPort);
      audit(db, { action: 'ssh.start', detail: String(result.pid), ip: req.ip });
      return { ...result, ...sshStatus(config.home, config.sshPort) };
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });

  app.post('/api/ssh/stop', { preHandler: guard }, async (req) => {
    const result = stopSsh(config.home);
    audit(db, { action: 'ssh.stop', ip: req.ip });
    return { ...result, ...sshStatus(config.home, config.sshPort) };
  });

  app.post('/api/ssh/keys', { preHandler: guard }, async (req, reply) => {
    try {
      const result = addKey(req.body?.key);
      audit(db, { action: 'ssh.key.add', detail: req.body?.key?.slice(0, 40) || null, ip: req.ip });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });

  app.delete('/api/ssh/keys/:index', { preHandler: guard }, async (req, reply) => {
    try {
      const result = removeKey(req.params.index);
      audit(db, { action: 'ssh.key.remove', detail: String(req.params.index), ip: req.ip });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
}
