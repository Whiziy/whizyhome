import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { defaultShell, shellArgs } from './shell.js';

const NAME = /^[a-z0-9-]+$/;

export function appsDir(rootDir) {
  return path.join(rootDir, 'apps');
}

export function validateManifest(json) {
  const errors = [];
  if (!json || typeof json !== 'object') return { ok: false, errors: ['manifest harus objek'] };
  if (!NAME.test(String(json.name || ''))) errors.push('name wajib cocok ^[a-z0-9-]+$');
  if (!Number.isInteger(json.port) || json.port < 1 || json.port > 65535) errors.push('port tidak valid');
  if (!json.start || typeof json.start !== 'string') errors.push('start wajib diisi');
  if (!json.install || typeof json.install !== 'string') errors.push('install wajib diisi');
  return { ok: errors.length === 0, errors };
}

export function loadManifests(rootDir) {
  const dir = appsDir(rootDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => {
      try {
        const json = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        return { ...json, file };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function pidFile(home, name) {
  return path.join(home, 'run', `${name}.pid`);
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

export function listApps({ rootDir, home }) {
  return loadManifests(rootDir).map((manifest) => {
    let pid = null;
    try {
      pid = Number(fs.readFileSync(pidFile(home, manifest.name), 'utf8').trim()) || null;
    } catch {}
    return {
      name: manifest.name,
      title: manifest.title || manifest.name,
      description: manifest.description || '',
      port: manifest.port,
      healthUrl: manifest.healthUrl || null,
      icon: manifest.icon || null,
      color: manifest.color || null,
      version: manifest.version || null,
      credentials: manifest.credentials || null,
      url: manifest.url || null,
      status: alive(pid) ? 'running' : 'stopped',
      pid: alive(pid) ? pid : null,
    };
  });
}

export function getManifest(rootDir, name) {
  if (!NAME.test(name)) return null;
  const file = path.join(appsDir(rootDir), `${name}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function appLogs(home, name, lines = 200) {
  const file = path.join(home, 'logs', `${name}.log`);
  if (!fs.existsSync(file)) return '';
  const content = fs.readFileSync(file, 'utf8').split('\n');
  return content.slice(-lines).join('\n');
}

export function startApp({ rootDir, home }, name) {
  const manifest = getManifest(rootDir, name);
  if (!manifest) throw new Error(`Aplikasi ${name} tidak ditemukan`);

  const pidPath = pidFile(home, name);
  try {
    const pid = Number(fs.readFileSync(pidPath, 'utf8').trim());
    if (alive(pid)) return { ok: true, pid, already: true };
  } catch {}

  fs.mkdirSync(path.dirname(pidPath), { recursive: true });
  const logFile = path.join(home, 'logs', `${name}.log`);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const out = fs.openSync(logFile, 'a');

  const shell = defaultShell();
  const child = spawn(shell, shellArgs(shell, manifest.start), {
    cwd: manifest.cwd || home,
    detached: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, ...(manifest.env || {}) },
  });
  child.unref();
  fs.writeFileSync(pidPath, String(child.pid), { mode: 0o600 });
  return { ok: true, pid: child.pid };
}

export function stopApp({ home }, name) {
  if (!NAME.test(name)) throw new Error('Nama aplikasi tidak valid');
  const pidPath = pidFile(home, name);
  let pid = null;
  try {
    pid = Number(fs.readFileSync(pidPath, 'utf8').trim());
  } catch {
    return { ok: true, stopped: false };
  }
  if (alive(pid)) {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {}
    }
  }
  fs.rmSync(pidPath, { force: true });
  return { ok: true, stopped: true };
}
