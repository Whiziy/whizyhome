import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { backup, listBackups } from '../src/ops.js';
import { listAudit, pruneAudit } from '../src/audit.js';
import { openDb, audit } from '../src/db.js';

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-ops-'));
}

test('backup copies the database and config into a timestamped folder', () => {
  const home = tempHome();
  fs.writeFileSync(path.join(home, 'panel.db'), 'db');
  fs.writeFileSync(path.join(home, 'config.json'), '{}');

  const result = backup(home);
  assert.deepEqual(result.files.sort(), ['config.json', 'panel.db']);
  assert.ok(fs.existsSync(path.join(result.path, 'panel.db')));
  assert.equal(fs.readFileSync(path.join(result.path, 'config.json'), 'utf8'), '{}');
});

test('backup keeps only the requested number of folders', () => {
  const home = tempHome();
  fs.writeFileSync(path.join(home, 'config.json'), '{}');
  for (let index = 0; index < 3; index += 1) {
    fs.mkdirSync(path.join(home, 'backups', `whizyhome-2026-01-0${index + 1}T00-00-00`), {
      recursive: true,
    });
  }
  const result = backup(home, { keep: 2 });
  assert.equal(result.removed.length, 2);
  assert.equal(listBackups(home).length, 2);
});

test('listBackups is empty when nothing was backed up', () => {
  assert.deepEqual(listBackups(tempHome()), []);
});

test('audit entries are returned newest first with paging', () => {
  const home = tempHome();
  const { db } = openDb(home);
  for (let index = 0; index < 5; index += 1) {
    audit(db, { action: `test.${index}` });
  }
  const page = listAudit(db, { limit: 2 });
  assert.equal(page.total, 5);
  assert.equal(page.entries.length, 2);
  assert.equal(page.entries[0].action, 'test.4');
  db.close();
});

test('pruneAudit trims old rows down to the keep count', () => {
  const home = tempHome();
  const { db } = openDb(home);
  for (let index = 0; index < 8; index += 1) {
    audit(db, { action: `test.${index}` });
  }
  const result = pruneAudit(db, 3);
  assert.equal(result.removed, 5);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit').get().n, 3);
  db.close();
});
