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

function which(bin) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  const names = process.platform === 'win32' ? [`${bin}.exe`, `${bin}.cmd`, bin] : [bin];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const name of names) {
      const file = path.join(dir, name);
      try {
        fs.accessSync(file, fs.constants.X_OK);
        return file;
      } catch {}
    }
  }
  return null;
}

/**
 * cloudflared bisa berada di PATH atau diunduh installer ke <home>/bin.
 * Cek keduanya supaya tunnel tetap jalan walau PATH dirapikan.
 */
export function resolveCloudflared(home) {
  const local = path.join(home, 'bin', 'cloudflared');
  try {
    fs.accessSync(local, fs.constants.X_OK);
    return local;
  } catch {}

  const found = which('cloudflared');
  return found || null;
}

export function tunnelStatus(home, config) {
  const state = readState(home);
  const running = Boolean(child) && alive(child.pid);
  return {
    mode: config.tunnel?.mode || state.mode || 'quick',
    status: running ? 'running' : state.status === 'down' ? 'down' : 'stopped',
    url: running ? state.url : state.url || null,
    pid: running ? child.pid : null,
    hostname: config.tunnel?.hostname || null,
    error: running ? null : state.error || null,
  };
}

/**
 * Cloudflare 502 muncul saat named tunnel hidup tapi `service:` di
 * `~/.cloudflared/config.yml` menunjuk port lain (misalnya 8090 dari panduan
 * lama), karena cloudflared tidak bisa menghubungi origin. Port panel bisa
 * berubah, jadi baris service untuk hostname kita disamakan setiap kali
 * tunnel dinyalakan. Entri hostname lain tidak disentuh.
 */
export function repairIngress(port, config) {
  const file = config.tunnel?.credentialsFile;
  const hostname = config.tunnel?.hostname;
  if (!file || !hostname) return { changed: false, reason: 'config named tunnel belum lengkap' };

  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { changed: false, reason: `config tidak terbaca: ${file}` };
  }

  const lines = text.split('\n');
  const wanted = hostname.toLowerCase();
  let hostAt = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const found = lines[i].match(/^\s*-\s*hostname:\s*['"]?([^'"\s#]+)/);
    if (found && found[1].toLowerCase() === wanted) {
      hostAt = i;
      break;
    }
  }
  if (hostAt === -1) return { changed: false, reason: `hostname ${hostname} tidak ada di ${file}` };

  for (let i = hostAt + 1; i < lines.length; i += 1) {
    if (/^\s*-\s/.test(lines[i])) break;
    const service = lines[i].match(/^(\s*service:\s*['"]?)(https?:\/\/[^'"\s#]+)(.*)$/);
    if (!service) continue;
    const next = `http://127.0.0.1:${port}`;
    if (service[2] === next) return { changed: false, from: service[2], to: next };
    lines[i] = `${service[1]}${next}${service[3]}`;
    fs.writeFileSync(file, lines.join('\n'));
    return { changed: true, from: service[2], to: next, file };
  }
  return { changed: false, reason: `service untuk ${hostname} tidak ada di ${file}` };
}

/** Sisa cloudflared dari panel lama masih memakai config lama dan bikin 502 bergantian. */
function stopOrphan(pid) {
  if (!pid) return false;
  try {
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    if (!cmd.includes('cloudflared')) return false;
  } catch {
    return false;
  }
  try {
    process.kill(pid, 'SIGTERM');
    return true;
  } catch {
    return false;
  }
}

export function startTunnel(config) {
  const { home, port } = config;
  const mode = config.tunnel?.mode || 'quick';
  if (child && alive(child.pid)) return tunnelStatus(home, config);

  const logFile = path.join(home, 'logs', 'cloudflared.log');
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  logStream = fs.createWriteStream(logFile, { flags: 'a' });

  if (mode === 'named') {
    const repaired = repairIngress(port, config);
    if (repaired.changed) {
      logStream.write(`--- ingress ${repaired.from} diganti ${repaired.to} ---\n`);
    }
    if (stopOrphan(readState(home).pid)) {
      logStream.write('--- cloudflared sisa panel lama dihentikan ---\n');
    }
  }

  const args =
    mode === 'named'
      ? ['tunnel', '--config', config.tunnel.credentialsFile, 'run', config.tunnel.hostname]
      : ['tunnel', '--url', `http://127.0.0.1:${port}`];

  const binary = resolveCloudflared(home);
  if (!binary) {
    const message = 'cloudflared tidak ditemukan. Jalankan ulang scripts/install.sh atau pasang cloudflared.';
    logStream?.write(`--- ${message} ---\n`);
    logStream?.end();
    logStream = null;
    writeState(home, { mode, url: null, pid: null, status: 'down', error: message });
    throw new Error(message);
  }

  child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });

  child.on('error', (error) => {
    logStream?.write(`--- gagal menjalankan cloudflared: ${error.message} ---\n`);
    logStream?.end();
    logStream = null;
    child = null;
    writeState(home, { mode, url: null, pid: null, status: 'down', error: error.message });
  });

  writeState(home, { mode, url: mode === 'named' ? `https://${config.tunnel.hostname}` : null, pid: child.pid, status: 'starting', error: null });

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
