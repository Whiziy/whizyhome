import { audit } from '../db.js';
import { cpuSeries, killProcess, listPorts, listProcesses, recordCpuSample } from '../proc.js';

export function registerProcRoutes(app, { guard }) {
  const db = app.db;

  app.get('/api/proc', { preHandler: guard }, async () => {
    const { processes, cpu } = listProcesses();
    recordCpuSample(cpu);
    return { processes, cpu, series: cpuSeries() };
  });

  app.get('/api/proc/ports', { preHandler: guard }, async () => ({ ports: listPorts() }));

  app.post('/api/proc/:pid/kill', { preHandler: guard }, async (req, reply) => {
    const pid = Number(req.params.pid);
    try {
      const result = killProcess(pid);
      audit(db, { actor: 'admin', action: 'proc.kill', detail: `pid ${pid}`, ip: req.ip });
      return result;
    } catch (error) {
      return reply.code(400).send({ error: error.message });
    }
  });
}
