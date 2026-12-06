import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULTS = {
  port: 8090,
  host: '127.0.0.1',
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

  const config = {
    ...DEFAULTS,
    ...saved,
    tunnel: { ...DEFAULTS.tunnel, ...saved.tunnel },
  };
  if (env.WHIZY_PORT) config.port = Number(env.WHIZY_PORT);
  if (env.WHIZY_HOST) config.host = env.WHIZY_HOST;

  return { ...config, home };
}

export function saveConfig(config) {
  const file = path.join(config.home, 'config.json');
  const { home, ...rest } = config;
  fs.writeFileSync(file, `${JSON.stringify(rest, null, 2)}\n`, { mode: 0o600 });
  return config;
}
