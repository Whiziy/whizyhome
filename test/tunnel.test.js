import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseQuickUrl, readState, tunnelStatus } from '../src/tunnel.js';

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
