import { spawn } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { COOKIE, getSession, parseCookies } from './auth.js';
import { audit } from './db.js';

const MAX_COMMAND = 4096;
const CMD_EXE = /(^|[\\/])cmd(\.exe)?$/i;

function shellArgs(shell, command) {
  if (CMD_EXE.test(shell)) return ['/d', '/s', '/c', command];
  return ['-c', command];
}

export function createTerminal({ db, home, shell = '/bin/sh', timeoutMs = 120000 }) {
  return function run(command, { onData, onExit } = {}) {
    if (typeof command !== 'string' || !command.trim()) {
      throw new Error('Perintah kosong');
    }
    if (command.length > MAX_COMMAND) {
      throw new Error('Perintah terlalu panjang');
    }

    const child = spawn(shell, shellArgs(shell, command), {
      cwd: home,
      env: { ...process.env, HOME: home, PWD: home },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let timer = null;
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          /* already gone */
        }
      }, timeoutMs);
    }

    const forward = (type) => (chunk) => onData?.({ type, data: chunk.toString('utf8') });
    child.stdout.on('data', forward('out'));
    child.stderr.on('data', forward('err'));

    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      onData?.({ type: 'err', data: `${error.message}\n` });
      onExit?.({ code: -1 });
    });

    child.on('close', (code, signal) => {
      if (timer) clearTimeout(timer);
      onExit?.({ code: code ?? (signal ? 128 : 0), signal });
    });

    return {
      pid: child.pid,
      kill: () => {
        try {
          child.kill('SIGTERM');
        } catch {
          /* already gone */
        }
      },
    };
  };
}

export function attachTerminal(httpServer, { db, config, path = '/api/terminal' }) {
  const wss = new WebSocketServer({ noServer: true });
  const run = createTerminal({ db, home: config.home });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== path) return;

    const cookies = parseCookies(req.headers.cookie);
    const session = getSession(db, cookies[COOKIE]);
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, { session, ip: req.socket.remoteAddress });
    });
  });

  wss.on('connection', (ws, meta) => {
    let current = null;

    ws.send(JSON.stringify({ type: 'ready', cwd: config.home }));

    ws.on('message', (raw) => {
      let message;
      try {
        message = JSON.parse(raw.toString('utf8'));
      } catch {
        ws.send(JSON.stringify({ type: 'err', data: 'Pesan bukan JSON\n' }));
        return;
      }

      if (message.type === 'kill') {
        current?.kill();
        return;
      }

      if (message.type !== 'run') return;

      if (current) {
        ws.send(JSON.stringify({ type: 'err', data: 'Masih ada perintah berjalan\n' }));
        return;
      }

      try {
        audit(db, {
          actor: 'admin',
          action: 'terminal.run',
          detail: String(message.command).slice(0, 200),
          ip: meta.ip,
        });
        current = run(message.command, {
          onData: (event) => {
            if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
          },
          onExit: (event) => {
            current = null;
            if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'exit', ...event }));
          },
        });
      } catch (error) {
        ws.send(JSON.stringify({ type: 'err', data: `${error.message}\n` }));
        ws.send(JSON.stringify({ type: 'exit', code: -1 }));
      }
    });

    ws.on('close', () => current?.kill());
  });

  return wss;
}
