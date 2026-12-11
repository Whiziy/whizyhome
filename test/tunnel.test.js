import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseQuickUrl, readState, repairIngress, tunnelStatus } from '../src/tunnel.js';

function tempHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-'));
  fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
  return home;
}

test('parseQuickUrl extracts the trycloudflare host', () => {
  const line = 'INF |  https://rapid-forest-jump.trycloudflare.com  |';
  assert.equal(parseQuickUrl(line), 'https://rapid-forest-jump.trycloudflare.com');
});

test('parseQuickUrl ignores the api subdomain', () => {
  assert.equal(parseQuickUrl('https://api.trycloudflare.com'), null);
});

test('parseQuickUrl returns null when there is no url', () => {
  assert.equal(parseQuickUrl('INF Starting tunnel'), null);
});

test('readState defaults to a stopped quick tunnel', () => {
  const home = tempHome();
  assert.deepEqual(readState(home), { mode: 'quick', url: null, pid: null, status: 'stopped' });
});

test('tunnelStatus reports stopped with the saved url when no process runs', () => {
  const home = tempHome();
  fs.writeFileSync(
    path.join(home, 'tunnel.json'),
    JSON.stringify({ mode: 'quick', url: 'https://saved.trycloudflare.com', pid: 999999, status: 'running' }),
  );
  const status = tunnelStatus(home, { port: 8090, tunnel: { mode: 'quick' } });
  assert.equal(status.status, 'stopped');
  assert.equal(status.url, 'https://saved.trycloudflare.com');
  assert.equal(status.pid, null);
});

test('tunnelStatus exposes the named hostname from config', () => {
  const home = tempHome();
  const status = tunnelStatus(home, {
    port: 8090,
    tunnel: { mode: 'named', hostname: 'whizyhome.example.com' },
  });
  assert.equal(status.mode, 'named');
  assert.equal(status.hostname, 'whizyhome.example.com');
});

function namedConfig(text) {
  const home = tempHome();
  const file = path.join(home, 'cloudflared.yml');
  fs.writeFileSync(file, text);
  return { home, file, tunnel: { mode: 'named', hostname: 'whizy.home', credentialsFile: file } };
}

test('repairIngress points the service at the current panel port', () => {
  const config = namedConfig(
    [
      'tunnel: whizyhome',
      'ingress:',
      '  - hostname: whizy.home',
      '    service: http://127.0.0.1:8090',
      '  - hostname: lain.home',
      '    service: http://127.0.0.1:9999',
      '  - service: http_status:404',
      '',
    ].join('\n'),
  );

  const result = repairIngress(3000, config);
  assert.equal(result.changed, true);
  assert.equal(result.from, 'http://127.0.0.1:8090');

  const text = fs.readFileSync(config.file, 'utf8');
  assert.match(text, /hostname: whizy\.home\n\s+service: http:\/\/127\.0\.0\.1:3000/);
  assert.match(text, /hostname: lain\.home\n\s+service: http:\/\/127\.0\.0\.1:9999/);
});

test('repairIngress leaves a matching service untouched', () => {
  const config = namedConfig('ingress:\n  - hostname: whizy.home\n    service: http://127.0.0.1:3000\n');
  const before = fs.readFileSync(config.file, 'utf8');
  const result = repairIngress(3000, config);
  assert.equal(result.changed, false);
  assert.equal(fs.readFileSync(config.file, 'utf8'), before);
});

test('repairIngress skips a config without our hostname', () => {
  const config = namedConfig('ingress:\n  - hostname: lain.home\n    service: http://127.0.0.1:3000\n');
  const result = repairIngress(3000, config);
  assert.equal(result.changed, false);
  assert.match(result.reason, /tidak ada/);
});
