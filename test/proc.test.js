import assert from 'node:assert/strict';
import test from 'node:test';
import {
  killProcess,
  parseCmdline,
  parseStat,
  parseStatus,
  parseTcp,
} from '../src/proc.js';

test('parseStatus reads name, state, and rss', () => {
  const status = parseStatus('Name:\tnode\nState:\tS (sleeping)\nVmRSS:\t  1234 kB\n');
  assert.equal(status.name, 'node');
  assert.equal(status.state, 'S');
  assert.equal(status.rss, 1234 * 1024);
});

test('parseStat sums utime and stime after the comm field', () => {
  const fields = ['S', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  const stat = parseStat(`42 (node (x)) ${fields.join(' ')}`);
  assert.deepEqual(stat, { ticks: 23 });
});

test('parseCmdline joins null separated arguments', () => {
  assert.equal(parseCmdline(Buffer.from('node\u0000server.js\u0000--port\u00008090\u0000')), 'node server.js --port 8090');
});

test('parseTcp decodes ipv4 addresses and ports', () => {
  const text = '  sl  local_address rem_address   st\n   0: 0100007F:1F9A 00000000:0000 0A\n';
  const rows = parseTcp(text);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].address, '127.0.0.1');
  assert.equal(rows[0].port, 8090);
  assert.equal(rows[0].state, '0A');
});

test('parseTcp decodes ipv6 addresses', () => {
  const text = '  sl  local_address rem_address   st\n   0: 00000000000000000000000000000000:0050 00000000000000000000000000000000:0000 0A\n';
  const rows = parseTcp(text);
  assert.equal(rows[0].address, '0000:0000:0000:0000:0000:0000:0000:0000');
  assert.equal(rows[0].port, 80);
});

test('killProcess rejects invalid and privileged pids', () => {
  assert.throws(() => killProcess(0), /PID tidak valid/);
  assert.throws(() => killProcess(1), /PID tidak valid/);
  assert.throws(() => killProcess('abc'), /PID tidak valid/);
});
