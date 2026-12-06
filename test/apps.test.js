import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listApps, validateManifest } from '../src/apps.js';

const rootDir = path.resolve(import.meta.dirname, '..');

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-apps-'));
}

test('validateManifest accepts a complete manifest', () => {
  const result = validateManifest({
    name: 'demo',
    port: 9000,
    install: 'echo install',
    start: 'echo start',
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
});

test('validateManifest rejects bad names and ports', () => {
  const result = validateManifest({ name: 'Demo App', port: 99999, install: 'x', start: 'y' });
  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 2);
});

test('validateManifest rejects non-object input', () => {
  assert.equal(validateManifest(null).ok, false);
});

test('listApps reads bundled manifests and reports them stopped', () => {
  const apps = listApps({ rootDir, home: tempHome() });
  const names = apps.map((app) => app.name).sort();
  assert.deepEqual(names, ['9router', 'immich', 'nextcloud']);
  for (const app of apps) {
    assert.equal(app.status, 'stopped');
    assert.equal(app.pid, null);
  }
});
