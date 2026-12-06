import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULTS = {
  port: 8080,
  host: '0.0.0.0',
  sshPort: 8022,
  tunnel: { mode: 'quick', hostname: null, credentialsFile: null },
};

export function homeDir(env = process.env) {
  return path.resolve(env.WHIZY_HOME || path.join(os.homedir(), '.whizyhome'));
}

export function loadConfig(env = process.env) {
  const home = homeDir(env);
  for (const dir of [home, path.join(home, 'logs'), path.join(home, 'backups')]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  const file = path.join(home, 'config.json');
  let saved = {};
  if (fs.existsSync(file)) saved = JSON.parse(fs.readFileSync(file, 'utf8'));

  // 8090 dan 127.0.0.1 adalah default lama. Panel sekarang memakai 8080 dan
  // mendengarkan semua interface, jadi nilai lama tidak boleh menahan upgrade.
  if (saved.port === 8090) delete saved.port;
  if (isLoopbackHost(saved.host)) delete saved.host;

  const config = {
    ...DEFAULTS,
    ...saved,
    tunnel: { ...DEFAULTS.tunnel, ...saved.tunnel },
  };
  if (env.WHIZY_PORT) config.port = Number(env.WHIZY_PORT);
  if (env.WHIZY_HOST) config.host = env.WHIZY_HOST;

  // Host loopback membuat panel hanya bisa dibuka dari HP itu sendiri, dan
  // dari luar terlihat seperti "connection refused". Semua interface dipakai.
  if (isLoopbackHost(config.host)) config.host = DEFAULTS.host;

  return { ...config, home };
}

function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

export function saveConfig(config) {
  const file = path.join(config.home, 'config.json');
  const { home, ...rest } = config;
  fs.writeFileSync(file, `${JSON.stringify(rest, null, 2)}\n`, { mode: 0o600 });
  return config;
}
