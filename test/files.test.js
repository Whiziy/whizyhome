import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  listDir,
  makeDir,
  readText,
  removePath,
  renamePath,
  resolveSafe,
  writeBinary,
  writeText,
} from '../src/files.js';

function tempHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-files-'));
  fs.writeFileSync(path.join(home, 'catatan.txt'), 'halo\n');
  fs.mkdirSync(path.join(home, 'docs'));
  return home;
}

test('resolveSafe keeps paths inside the home directory', () => {
  const home = tempHome();
  assert.equal(resolveSafe(home, 'catatan.txt'), path.join(fs.realpathSync(home), 'catatan.txt'));
  assert.equal(resolveSafe(home, '.'), fs.realpathSync(home));
});

test('resolveSafe rejects traversal outside the home directory', () => {
  const home = tempHome();
  assert.equal(resolveSafe(home, '../../etc/passwd'), null);
  assert.equal(resolveSafe(home, 'docs/../../luar.txt'), null);
  assert.equal(resolveSafe(home, '/etc/passwd'), null);
});

test('resolveSafe rejects a symlink that points outside the home directory', (t) => {
  const home = tempHome();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-outside-'));
  fs.writeFileSync(path.join(outside, 'rahasia.txt'), 'jangan dibaca\n');

  const link = path.join(home, 'tautan');
  try {
    fs.symlinkSync(path.join(outside, 'rahasia.txt'), link);
  } catch {
    t.skip('symlink tidak didukung di lingkungan ini');
    return;
  }

  assert.equal(resolveSafe(home, 'tautan'), null);
  assert.throws(() => readText(home, 'tautan'), /tidak diizinkan/);
});

test('listDir sorts folders before files', () => {
  const home = tempHome();
  const listing = listDir(home, '.');
  assert.equal(listing.path, '.');
  assert.deepEqual(listing.entries.map((entry) => entry.name), ['docs', 'catatan.txt']);
  assert.equal(listing.entries[0].type, 'dir');
  assert.equal(listing.entries[1].type, 'file');
});

test('readText and writeText round trip', () => {
  const home = tempHome();
  assert.equal(readText(home, 'catatan.txt').content, 'halo\n');
  writeText(home, 'docs/baru.txt', 'isi baru');
  assert.equal(fs.readFileSync(path.join(home, 'docs', 'baru.txt'), 'utf8'), 'isi baru');
});

test('writeText refuses to escape the home directory', () => {
  const home = tempHome();
  assert.throws(() => writeText(home, '../luar.txt', 'x'), /tidak diizinkan/);
});

test('makeDir creates nested folders and renamePath moves a file', () => {
  const home = tempHome();
  makeDir(home, 'a/b/c');
  assert.ok(fs.statSync(path.join(home, 'a/b/c')).isDirectory());

  renamePath(home, 'catatan.txt', 'docs/pindah.txt');
  assert.equal(fs.existsSync(path.join(home, 'catatan.txt')), false);
  assert.equal(fs.readFileSync(path.join(home, 'docs', 'pindah.txt'), 'utf8'), 'halo\n');
});

test('removePath deletes a file but refuses the home root', () => {
  const home = tempHome();
  removePath(home, 'catatan.txt');
  assert.equal(fs.existsSync(path.join(home, 'catatan.txt')), false);
  assert.throws(() => removePath(home, '.'), /tidak bisa dihapus/);
});

test('writeBinary stores raw bytes inside the home directory', () => {
  const home = tempHome();
  const result = writeBinary(home, 'docs/gambar.bin', Buffer.from([0, 1, 2, 255]));
  assert.equal(result.size, 4);
  assert.deepEqual([...fs.readFileSync(path.join(home, 'docs', 'gambar.bin'))], [0, 1, 2, 255]);
  assert.throws(() => writeBinary(home, '../luar.bin', Buffer.from([1])), /tidak diizinkan/);
});

test('readText rejects a file larger than the editor limit', () => {
  const home = tempHome();
  fs.writeFileSync(path.join(home, 'besar.bin'), Buffer.alloc(1024 * 1024 + 1));
  assert.throws(() => readText(home, 'besar.bin'), /terlalu besar/);
});
