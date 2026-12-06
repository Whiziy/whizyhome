import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KEY_TYPES = [
  'ssh-ed25519',
  'ssh-rsa',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'sk-ssh-ed25519@openssh.com',
  'sk-ecdsa-sha2-nistp256@openssh.com',
];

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

function pidFile(home) {
  return path.join(home, 'sshd.pid');
}

function readPid(home) {
  try {
    const pid = Number(fs.readFileSync(pidFile(home), 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function authorizedKeysFile() {
  return path.join(os.homedir(), '.ssh', 'authorized_keys');
}

export function sshStatus(home, port) {
  const binary = which('sshd');
  const pid = readPid(home);
  const running = Boolean(binary) && isAlive(pid);
  return {
    available: Boolean(binary),
    running,
    pid: running ? pid : null,
    port,
    keys: listKeys().length,
  };
}

export function startSsh(home, port) {
  const binary = which('sshd');
  if (!binary) {
    throw new Error('sshd tidak ditemukan. Pasang openssh lebih dulu.');
  }
  const current = readPid(home);
  if (isAlive(current)) {
    return { ok: true, pid: current, already: true };
  }

  ensureHostKeys();

  const child = spawn(binary, ['-D', '-p', String(port)], {
    detached: true,
    stdio: 'ignore',
  });
  child.on('error', (error) => {
    try {
      fs.rmSync(pidFile(home), { force: true });
      const log = path.join(home, 'logs', 'sshd.log');
      fs.mkdirSync(path.dirname(log), { recursive: true });
      fs.appendFileSync(log, `--- gagal menjalankan sshd: ${error.message} ---\n`);
    } catch {}
  });
  child.unref();
  fs.writeFileSync(pidFile(home), `${child.pid}\n`, { mode: 0o600 });
  return { ok: true, pid: child.pid };
}

function ensureHostKeys() {
  const keygen = which('ssh-keygen');
  if (!keygen) return;
  try {
    spawn(keygen, ['-A'], { stdio: 'ignore' }).on('error', () => {});
  } catch {}
}

export function stopSsh(home) {
  const pid = readPid(home);
  if (!isAlive(pid)) {
    fs.rmSync(pidFile(home), { force: true });
    return { ok: true, stopped: false };
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch (error) {
    throw new Error(`Gagal menghentikan sshd: ${error.message}`);
  }
  fs.rmSync(pidFile(home), { force: true });
  return { ok: true, stopped: true };
}

export function listKeys() {
  let text = '';
  try {
    text = fs.readFileSync(authorizedKeysFile(), 'utf8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line, index) => {
      const [type, body, ...rest] = line.split(/\s+/);
      return { index, type, comment: rest.join(' ') || '(tanpa komentar)', line };
    });
}

export function validateKey(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return 'Baris kunci kosong.';
  if (/[\r\n]/.test(trimmed)) return 'Kunci tidak boleh berisi baris baru.';
  const [type, body] = trimmed.split(/\s+/);
  if (!KEY_TYPES.includes(type)) return `Tipe kunci tidak didukung: ${type || '(kosong)'}`;
  if (!body || !/^[A-Za-z0-9+/=]+$/.test(body)) return 'Isi kunci tidak valid (base64).';
  if (body.length < 40) return 'Isi kunci terlalu pendek.';
  return null;
}

export function addKey(line) {
  const error = validateKey(line);
  if (error) throw new Error(error);
  const file = authorizedKeysFile();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const normalized = line.trim();
  if (existing.split('\n').some((row) => row.trim() === normalized)) {
    return { ok: true, duplicate: true, keys: listKeys().length };
  }
  const prefix = existing && !existing.endsWith('\n') ? `${existing}\n` : existing;
  fs.writeFileSync(file, `${prefix}${normalized}\n`, { mode: 0o600 });
  return { ok: true, duplicate: false, keys: listKeys().length };
}

export function removeKey(index) {
  const keys = listKeys();
  const target = keys[Number(index)];
  if (!target) throw new Error('Kunci tidak ditemukan.');
  const file = authorizedKeysFile();
  const kept = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((row) => row.trim() !== target.line);
  fs.writeFileSync(file, `${kept.join('\n').replace(/\n+$/, '')}\n`, { mode: 0o600 });
  return { ok: true, keys: listKeys().length };
}
