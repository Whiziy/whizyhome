import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const QUICK_PATTERN = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i;

let child = null;
let logStream = null;

export function parseQuickUrl(text) {
  const match = String(text).match(QUICK_PATTERN);
  return match ? match[0] : null;
}

export function stateFile(home) {
  return path.join(home, 'tunnel.json');
}

export function readState(home) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(home), 'utf8'));
  } catch {
    return { mode: 'quick', url: null, pid: null, status: 'stopped' };
  }
}

function writeState(home, state) {
  fs.writeFileSync(stateFile(home), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

function alive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function tunnelStatus(home, config) {
  const state = readState(home);
  const running = Boolean(child) && alive(child.pid);
  return {
    mode: config.tunnel?.mode || state.mode || 'quick',
    status: running ? 'running' : 'stopped',
    url: running ? state.url : state.url || null,
    pid: running ? child.pid : null,
    hostname: config.tunnel?.hostname || null,
  };
}

export function startTunnel(config) {
  const { home, port } = config;
  const mode = config.tunnel?.mode || 'quick';
  if (child && alive(child.pid)) return tunnelStatus(home, config);

  const logFile = path.join(home, 'logs', 'cloudflared.log');
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  logStream = fs.createWriteStream(logFile, { flags: 'a' });

  const args =
    mode === 'named'
      ? ['tunnel', '--config', config.tunnel.credentialsFile, 'run', config.tunnel.hostname]
      : ['tunnel', '--url', `http://127.0.0.1:${port}`];

  child = spawn('cloudflared', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  writeState(home, { mode, url: mode === 'named' ? `https://${config.tunnel.hostname}` : null, pid: child.pid, status: 'starting' });

  const scan = (chunk) => {
    logStream.write(chunk);
    const found = parseQuickUrl(chunk.toString());
    if (found) {
      const state = readState(home);
      if (state.url !== found) writeState(home, { ...state, url: found, status: 'running' });
    }
  };

  child.stdout.on('data', scan);
  child.stderr.on('data', scan);

  child.on('exit', (code) => {
    logStream?.end();
    logStream = null;
    child = null;
    writeState(home, { ...readState(home), pid: null, status: code === 0 ? 'stopped' : 'down' });
  });

  return tunnelStatus(home, config);
}

export function stopTunnel(home, config) {
  if (child && alive(child.pid)) {
    try {
      child.kill('SIGTERM');
    } catch {}
  }
  child = null;
  logStream?.end();
  logStream = null;
  writeState(home, { ...readState(home), pid: null, status: 'stopped' });
  return tunnelStatus(home, config);
}
