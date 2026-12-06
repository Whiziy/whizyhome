import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTerminal } from '../src/terminal.js';

function tempHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-term-'));
}

function collect(run, command) {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    run(command, {
      onData: (event) => {
        if (event.type === 'out') out += event.data;
        else err += event.data;
      },
      onExit: (event) => resolve({ out, err, code: event.code }),
    });
  });
}

test('terminal runs a command and streams stdout', async () => {
  const run = createTerminal({ db: null, home: tempHome(), shell: process.platform === 'win32' ? 'cmd.exe' : '/bin/sh' });
  const command = process.platform === 'win32' ? 'echo halo' : 'echo halo';
  const result = await collect(run, command);
  assert.equal(result.code, 0);
  assert.match(result.out, /halo/);
});

test('terminal reports the exit code of a failing command', async () => {
  const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
  const run = createTerminal({ db: null, home: tempHome(), shell });
  const result = await collect(run, 'exit 3');
  assert.equal(result.code, 3);
});

test('terminal rejects empty and oversized commands', () => {
  const run = createTerminal({ db: null, home: tempHome() });
  assert.throws(() => run('   '), /kosong/);
  assert.throws(() => run('a'.repeat(5000)), /terlalu panjang/);
});
