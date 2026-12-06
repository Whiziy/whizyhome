import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { appCwd, appInstalled, listApps, uninstallApp, validateManifest, writeAllowScripts } from '../src/apps.js';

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

test('appInstalled follows installCheck instead of the work folder', () => {
  const home = tempHome();
  const manifest = {
    name: 'demo',
    cwd: '$WHIZY_HOME/apps/demo',
    installCheck: '$WHIZY_HOME/apps/demo/node_modules/demo/cli.js',
  };
  fs.mkdirSync(appCwd(home, manifest), { recursive: true });
  assert.equal(appInstalled(home, manifest), false);

  fs.mkdirSync(path.dirname(path.resolve(home, 'apps/demo/node_modules/demo/cli.js')), { recursive: true });
  fs.writeFileSync(path.resolve(home, 'apps/demo/node_modules/demo/cli.js'), '');
  assert.equal(appInstalled(home, manifest), true);
});

test('appInstalled reports unsupported apps as not installed', () => {
  const home = tempHome();
  const manifest = { name: 'demo', cwd: home, unsupported: true };
  assert.equal(appInstalled(home, manifest), false);
});

test('listApps marks immich as unsupported', () => {
  const apps = listApps({ rootDir, home: tempHome() });
  const immich = apps.find((app) => app.name === 'immich');
  assert.equal(immich.unsupported, true);
  assert.equal(immich.installed, false);
});

test('writeAllowScripts records npm install-script approval', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-allow-'));
  writeAllowScripts(dir, { '9router': true });
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.allowScripts, { '9router': true });
  assert.equal(pkg.private, true);
  assert.equal(pkg.name, 'whizyhome-app');

  writeAllowScripts(dir, { other: false });
  const again = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.deepEqual(again.allowScripts, { '9router': true, other: false });
});

test('writeAllowScripts leaves the folder alone without approvals', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-allow-'));
  writeAllowScripts(dir, undefined);
  assert.equal(fs.existsSync(path.join(dir, 'package.json')), false);
});

test('uninstallApp removes the app folder but keeps the home', () => {
  const home = tempHome();
  const dir = path.join(home, 'apps', 'demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'file.txt'), 'x');

  const result = uninstallApp({ rootDir, home }, 'nextcloud');
  assert.equal(fs.existsSync(path.join(home, 'apps', 'nextcloud')), false);
  assert.equal(fs.existsSync(home), true);
  assert.equal(result.ok, true);
});

test('uninstallApp refuses to delete the home itself', () => {
  const home = tempHome();
  const manifest = { name: 'immich', cwd: home };
  assert.throws(() => uninstallApp({ rootDir, home }, 'immich'), /di luar/);
  assert.equal(fs.existsSync(home), true);
});
