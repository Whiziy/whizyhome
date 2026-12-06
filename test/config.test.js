import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig, saveConfig } from '../src/config.js';

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-'));
}

test('default port is 8080 and host listens on all interfaces', () => {
  const config = loadConfig({ WHIZY_HOME: tempHome() });
  assert.equal(config.port, 8080);
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.tunnel.mode, 'quick');
});

test('creates home, logs, and backups folders', () => {
  const home = tempHome();
  loadConfig({ WHIZY_HOME: home });
  assert.ok(fs.existsSync(path.join(home, 'logs')));
  assert.ok(fs.existsSync(path.join(home, 'backups')));
});

test('env overrides port', () => {
  const config = loadConfig({ WHIZY_HOME: tempHome(), WHIZY_PORT: '9001' });
  assert.equal(config.port, 9001);
});

test('saveConfig persists values without home key', () => {
  const home = tempHome();
  const config = loadConfig({ WHIZY_HOME: home, WHIZY_PORT: '9100' });
  saveConfig(config);
  const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
  assert.equal(saved.port, 9100);
  assert.equal(saved.home, undefined);
  assert.equal(loadConfig({ WHIZY_HOME: home }).port, 9100);
});

test('saved loopback host cannot keep the panel off the network', () => {
  const home = tempHome();
  fs.writeFileSync(
    path.join(home, 'config.json'),
    JSON.stringify({ port: 8090, host: 'localhost' }),
  );
  const config = loadConfig({ WHIZY_HOME: home });
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 8080);
});

test('WHIZY_HOST loopback is repaired too', () => {
  const config = loadConfig({ WHIZY_HOME: tempHome(), WHIZY_HOST: '127.0.0.1' });
  assert.equal(config.host, '0.0.0.0');
});
