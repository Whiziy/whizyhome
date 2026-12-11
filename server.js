import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { loadConfig } from './src/config.js';
import { openDb, audit } from './src/db.js';
import {
  COOKIE,
  clearFailures,
  createSession,
  destroySession,
  getSession,
  hashPassword,
  isBlocked,
  parseCookies,
  recordFailure,
  verifyPassword,
} from './src/auth.js';
import { readSystemStatus, localIpEntries } from './src/status.js';
import { registerStatic } from './src/static.js';
import { registerSshRoutes } from './src/routes/ssh.js';
import { registerTunnelRoutes } from './src/routes/tunnel.js';
import { registerAppRoutes } from './src/routes/apps.js';
import { registerProcRoutes } from './src/routes/proc.js';
import { registerFileRoutes } from './src/routes/files.js';
import { registerOpsRoutes } from './src/routes/ops.js';
import { attachTerminal } from './src/terminal.js';
import { stopAllApps } from './src/apps.js';
import { startTunnel, stopTunnel } from './src/tunnel.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, 'public');

function sessionCookie(token, secure) {
  const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=604800'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildServer(config) {
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024 });
  const { db } = openDb(config.home);

  app.decorate('config', config);
  app.decorate('db', db);
  app.addHook('onClose', async () => db.close());

  const currentSession = (req) => {
    const cookies = parseCookies(req.headers.cookie);
    return { token: cookies[COOKIE], session: getSession(db, cookies[COOKIE]) };
  };

  const guard = async (req, reply) => {
    const { token, session } = currentSession(req);
    if (!session) return reply.code(401).send({ error: 'Belum masuk' });
    if (req.method !== 'GET' && req.headers['x-csrf'] !== session.csrf) {
      return reply.code(403).send({ error: 'Token CSRF tidak valid' });
    }
    req.whizy = { token, session };
  };

  app.get('/api/health', async () => ({ ok: true }));

  app.post('/api/auth/login', async (req, reply) => {
    const ip = req.ip;
    if (isBlocked(ip)) {
      return reply.code(429).send({ error: 'Terlalu banyak percobaan. Coba lagi nanti.' });
    }
    const { username = '', password = '' } = req.body || {};
    const user = db.prepare('SELECT id, username, password, must_change FROM users WHERE username = ?').get(username);
    if (!user || !verifyPassword(password, user.password)) {
      recordFailure(ip);
      audit(db, { actor: username || null, action: 'login.failed', ip });
      return reply.code(401).send({ error: 'Username atau password salah' });
    }

    clearFailures(ip);
    const session = createSession(db, { userId: user.id, ip, userAgent: req.headers['user-agent'] });
    audit(db, { actor: user.username, action: 'login.ok', ip });
    return reply
      .header('set-cookie', sessionCookie(session.token, req.protocol === 'https'))
      .send({ ok: true, csrf: session.csrf, mustChangePassword: Boolean(user.must_change) });
  });

  app.post('/api/auth/logout', { preHandler: guard }, async (req, reply) => {
    destroySession(db, req.whizy.token);
    return reply
      .header('set-cookie', `${COOKIE}=; Path=/; HttpOnly; Max-Age=0`)
      .send({ ok: true });
  });

  app.get('/api/auth/me', async (req, reply) => {
    const { session } = currentSession(req);
    if (!session) return reply.code(401).send({ error: 'Belum masuk' });
    const user = db.prepare('SELECT username, must_change FROM users WHERE id = ?').get(session.userId);
    return { username: user.username, csrf: session.csrf, mustChangePassword: Boolean(user.must_change) };
  });

  app.post('/api/password', { preHandler: guard }, async (req, reply) => {
    const { current = '', next = '' } = req.body || {};
    if (String(next).length < 8) {
      return reply.code(400).send({ error: 'Password baru minimal 8 karakter' });
    }
    const user = db.prepare('SELECT id, username, password FROM users WHERE id = ?').get(req.whizy.session.userId);
    if (!verifyPassword(current, user.password)) {
      return reply.code(401).send({ error: 'Password lama salah' });
    }
    db.prepare('UPDATE users SET password = ?, must_change = 0 WHERE id = ?').run(hashPassword(next), user.id);
    audit(db, { actor: user.username, action: 'password.changed', ip: req.ip });
    return { ok: true };
  });

  app.get('/api/status', { preHandler: guard }, async () => readSystemStatus(config.home));

  registerSshRoutes(app, { config, guard });
  registerTunnelRoutes(app, { config, guard });
  registerAppRoutes(app, { config, guard, rootDir: here });
  registerProcRoutes(app, { guard });
  registerFileRoutes(app, { config, guard });
  registerOpsRoutes(app, { config, guard, rootDir: here });
  attachTerminal(app.server, { db, config });

  registerStatic(app, PUBLIC);
  return app;
}

async function main() {
  const config = loadConfig();
  const app = buildServer(config);
  try {
    await app.listen({ port: config.port, host: config.host });
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      console.error(
        `Port ${config.port} sudah dipakai proses lain. Cek pemakainya dengan ` +
          `ss -ltnp | grep :${config.port}, hentikan, lalu jalankan ulang.`,
      );
      process.exit(1);
    }
    throw error;
  }
  const lan = localIpEntries().filter((entry) => entry.private);
  console.log(`WhizyHome ${config.port} http://127.0.0.1:${config.port}`);
  // Hanya alamat jaringan lokal yang bisa dibuka dari perangkat lain. IP
  // operator (misalnya 102.x) selalu berakhir connection refused.
  for (const entry of lan) {
    console.log(`           http://${entry.address}:${config.port} (${entry.name})`);
  }

  // Named tunnel memakai domain tetap. Tanpa dinyalakan ulang di sini, situs
  // mati setiap panel restart dan Cloudflare menjawab 502.
  if (config.tunnel?.mode === 'named' && config.tunnel.hostname && config.tunnel.credentialsFile) {
    try {
      startTunnel(config);
      console.log(`tunnel https://${config.tunnel.hostname} dinyalakan`);
    } catch (error) {
      console.error(`tunnel gagal dinyalakan: ${error.message}`);
    }
  }

  // Aplikasi dijalankan detached, jadi tanpa ini 9router dan kawan-kawan tetap
  // hidup setelah panel dihentikan dan portnya tidak bisa dipakai lagi.
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    const results = await stopAllApps({ home: config.home, rootDir: here });
    for (const item of results) {
      if (item.ok) console.log(`app berhenti: ${item.name}`);
      else console.error(`app masih hidup: ${item.name}`);
    }
    stopTunnel(config.home, config);
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
