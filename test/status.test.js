import assert from 'node:assert/strict';
import test from 'node:test';
import { cpuPercent, isPrivateIp, localIpEntries, readCpu, readMemory } from '../src/status.js';

test('readMemory parses totals from meminfo', () => {
  const memory = readMemory('MemTotal:       1000 kB\nMemAvailable:    250 kB\n');
  assert.equal(memory.total, 1024000);
  assert.equal(memory.available, 256000);
  assert.equal(memory.used, 768000);
});

test('readCpu parses the aggregate cpu line', () => {
  const cpu = readCpu('cpu  10 20 30 40 50 60 70 0 0 0\ncpu0 1 2 3 4 5 6 7 0 0 0\n');
  assert.equal(cpu.total, 280);
  assert.equal(cpu.idle, 90);
});

test('cpuPercent returns zero without a previous sample', () => {
  assert.equal(cpuPercent(null, { total: 10, idle: 5 }), 0);
});

test('cpuPercent computes usage between samples', () => {
  const percent = cpuPercent({ total: 100, idle: 50 }, { total: 200, idle: 100 });
  assert.equal(percent, 50);
});

test('localIpEntries includes the interface name for each address', () => {
  const entries = localIpEntries();
  assert.ok(Array.isArray(entries));
  for (const entry of entries) {
    assert.equal(typeof entry.name, 'string');
    assert.match(entry.address, /^\d+\.\d+\.\d+\.\d+$/);
  }
});

test('isPrivateIp separates LAN addresses from carrier addresses', () => {
  assert.equal(isPrivateIp('192.168.1.5'), true);
  assert.equal(isPrivateIp('10.0.0.7'), true);
  assert.equal(isPrivateIp('172.16.4.2'), true);
  assert.equal(isPrivateIp('172.32.4.2'), false);
  assert.equal(isPrivateIp('102.220.224.211'), false);
  assert.equal(isPrivateIp('bukan-ip'), false);
});

test('localIpEntries marks whether each address is reachable on the LAN', () => {
  for (const entry of localIpEntries()) {
    assert.equal(typeof entry.private, 'boolean');
    assert.equal(entry.private, isPrivateIp(entry.address));
  }
});
