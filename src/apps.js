import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { defaultShell, shellArgs, shellOptions } from './shell.js';

const NAME = /^[a-z0-9-]+$/;

/** Ganti `$VAR` dan `${VAR}` dengan nilai env, plus `%VAR%` ala cmd. */
export function expandVars(value, env = process.env) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (all, key) => env[key] ?? all)
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (all, key) => env[key] ?? all)
    .replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (all, key) => env[key] ?? all);
}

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

/**
 * Env yang dipakai saat mengganti `$VAR` di manifest. `PREFIX` tidak selalu
 * diwariskan saat panel dijalankan lewat nohup, jadi nilainya diisi sendiri.
 */
function manifestEnv(home, extra = {}) {
  const env = { ...process.env, WHIZY_HOME: home, ...extra };
  // PREFIX diisi Termux, tapi tidak selalu terwarisi saat panel dijalankan
  // lewat nohup. Tanpa ini `$PREFIX/bin/php` jadi path aneh.
  if (!env.PREFIX && process.platform !== 'win32') {
    env.PREFIX = '/data/data/com.termux/files/usr';
  }
  return env;
}

export function appCwd(home, manifest) {
  return path.resolve(expandVars(manifest.cwd || home, manifestEnv(home)));
}

/**
 * Folder kerja dibuat saat install, jadi folder yang ada belum tentu berarti
 * paketnya benar-benar terpasang. Manifest boleh menunjuk file penanda lewat
 * `installCheck`.
 */
export function appInstalled(home, manifest) {
  if (manifest.unsupported) return false;
  const env = manifestEnv(home);
  const target = manifest.installCheck
    ? path.resolve(expandVars(manifest.installCheck, env))
    : appCwd(home, manifest);
  return fs.existsSync(target);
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
      tagline: manifest.tagline || null,
      description: manifest.description || '',
      port: manifest.port,
      healthUrl: manifest.healthUrl || null,
      icon: manifest.icon || null,
      color: manifest.color || null,
      version: manifest.version || null,
      credentials: manifest.credentials || null,
      url: manifest.url || null,
      unsupported: Boolean(manifest.unsupported),
      installed: appInstalled(home, manifest),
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

  const env = manifestEnv(home, manifest.env || {});
  const command = expandVars(manifest.start, env);
  const cwd = appCwd(home, manifest);

  if (!fs.existsSync(cwd)) {
    throw new Error(`Folder kerja ${cwd} belum ada. Klik Pasang untuk aplikasi ${name}.`);
  }

  const logFile = path.join(home, 'logs', `${name}.log`);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  fs.mkdirSync(path.dirname(pidPath), { recursive: true });
  const out = fs.openSync(logFile, 'a');

  const shell = defaultShell();
  let child;
  try {
    child = spawn(shell, shellArgs(shell, command), {
      cwd,
      detached: true,
      stdio: ['ignore', out, out],
      env,
      ...shellOptions(shell),
    });
  } catch (error) {
    fs.closeSync(out);
    throw new Error(`Gagal menjalankan ${name}: ${error.message}`);
  }

  // spawn yang gagal (shell atau cwd hilang) memicu 'error' async.
  // Tanpa handler ini seluruh proses panel ikut mati.
  child.on('error', (error) => {
    fs.appendFileSync(logFile, `--- gagal menjalankan: ${error.message} ---\n`);
    fs.rmSync(pidPath, { force: true });
  });

  child.unref();
  fs.writeFileSync(pidPath, String(child.pid), { mode: 0o600 });
  return { ok: true, pid: child.pid };
}

/**
 * npm 11 memblokir install script dependency kecuali paketnya tercatat di
 * `allowScripts` milik project. Tanpa entri itu 9router tidak pernah membuat
 * runtime-nya, dan instalasi hanya menghasilkan warning.
 */
export function writeAllowScripts(cwd, allowScripts) {
  if (!allowScripts || typeof allowScripts !== 'object') return;
  const file = path.join(cwd, 'package.json');
  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  pkg.name ||= 'whizyhome-app';
  pkg.private = true;
  pkg.allowScripts = { ...(pkg.allowScripts || {}), ...allowScripts };
  fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

// npm on Android sering berhenti dengan ENOTEMPTY saat membersihkan sisa
// node_modules dari percobaan sebelumnya. Sisa itu dibuang lalu diulang sekali.
function needsFreshModules(log) {
  return /npm error code ENOTEMPTY|npm error code EEXIST/.test(log);
}

export function installApp({ rootDir, home }, name, { timeoutMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const manifest = getManifest(rootDir, name);
    if (!manifest) {
      reject(new Error(`Aplikasi ${name} tidak ditemukan`));
      return;
    }
    if (manifest.unsupported) {
      reject(new Error(manifest.install || `Aplikasi ${name} tidak didukung di Termux`));
      return;
    }

    const env = manifestEnv(home, manifest.env || {});
    const cwd = path.resolve(expandVars(manifest.cwd || home, env));
    fs.mkdirSync(cwd, { recursive: true });
    writeAllowScripts(cwd, manifest.allowScripts);

    const logFile = path.join(home, 'logs', `${name}.log`);
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.writeFileSync(logFile, `--- install ${name} ---\n`);

    const command = expandVars(manifest.install, env);
    const shell = defaultShell();

    const run = () =>
      new Promise((done, fail) => {
        const out = fs.openSync(logFile, 'a');
        let child;
        try {
          child = spawn(shell, shellArgs(shell, command), {
            cwd,
            env,
            stdio: ['ignore', out, out],
            ...shellOptions(shell),
          });
        } catch (error) {
          fs.closeSync(out);
          fail(new Error(`Gagal install ${name}: ${error.message}`));
          return;
        }

        const timer = setTimeout(() => {
          fs.appendFileSync(logFile, `--- install ${name} timeout ---\n`);
          child.kill();
        }, timeoutMs);

        child.on('error', (error) => {
          clearTimeout(timer);
          fs.closeSync(out);
          fail(new Error(`Gagal install ${name}: ${error.message}`));
        });

        child.on('exit', (code) => {
          clearTimeout(timer);
          fs.closeSync(out);
          done(code);
        });
      });

    run()
      .then((code) => {
        if (code === 0 || !needsFreshModules(appLogs(home, name, 60))) return code;
        fs.appendFileSync(logFile, `--- node_modules kotor, dibersihkan lalu diulang ---\n`);
        fs.rmSync(path.join(cwd, 'node_modules'), { recursive: true, force: true });
        return run();
      })
      .then((code) => resolve({ ok: code === 0, code, log: appLogs(home, name, 40) }))
      .catch(reject);
  });
}

/**
 * Uninstall menghapus folder kerja aplikasi supaya `installed` kembali false.
 * Panel sendiri tidak pernah menyentuh folder di luar `home`, jadi `cwd` yang
 * ternyata `home` atau di atasnya ditolak.
 */
export function uninstallApp({ rootDir, home }, name) {
  const manifest = getManifest(rootDir, name);
  if (!manifest) throw new Error(`Aplikasi ${name} tidak ditemukan`);

  stopApp({ home }, name);

  const cwd = appCwd(home, manifest);
  const base = path.resolve(home);
  if (cwd === base || !cwd.startsWith(`${base}${path.sep}`)) {
    throw new Error(`Folder ${cwd} di luar ${base}, tidak dihapus otomatis.`);
  }

  const existed = fs.existsSync(cwd);
  fs.rmSync(cwd, { recursive: true, force: true });
  fs.rmSync(path.join(home, 'logs', `${name}.log`), { force: true });
  return { ok: true, removed: existed, cwd };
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
