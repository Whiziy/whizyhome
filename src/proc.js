import fs from 'node:fs';
import path from 'node:path';

const PROC = '/proc';
const CLOCK_TICKS = 100;

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

export function parseStatus(text) {
  const out = { name: null, state: null, rss: 0 };
  for (const line of text.split('\n')) {
    const match = line.match(/^(\w+):\s+(.*)$/);
    if (!match) continue;
    const [, key, value] = match;
    if (key === 'Name') out.name = value.trim();
    else if (key === 'State') out.state = value.trim().split(/\s+/)[0];
    else if (key === 'VmRSS') out.rss = Number(value.trim().split(/\s+/)[0]) * 1024;
  }
  return out;
}

export function parseStat(text) {
  const close = text.lastIndexOf(')');
  if (close < 0) return null;
  const fields = text.slice(close + 2).trim().split(/\s+/);
  const utime = Number(fields[11]);
  const stime = Number(fields[12]);
  if (!Number.isFinite(utime) || !Number.isFinite(stime)) return null;
  return { ticks: utime + stime };
}

export function parseCmdline(buffer) {
  const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer);
  return text.split('\0').filter(Boolean).join(' ');
}

function decodeAddress(hex) {
  if (hex.length === 8) {
    const bytes = [];
    for (let i = 6; i >= 0; i -= 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
    return bytes.join('.');
  }
  let bytes = '';
  for (let i = 0; i < hex.length; i += 8) {
    const word = hex.slice(i, i + 8);
    for (let j = 6; j >= 0; j -= 2) bytes += word.slice(j, j + 2);
  }
  return bytes.match(/.{4}/g).join(':');
}

export function parseTcp(text) {
  const out = [];
  for (const line of text.split('\n').slice(1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const [local, , state] = [parts[1], parts[2], parts[3]];
    const [address, port] = local.split(':');
    if (!address || !port) continue;
    out.push({
      address: decodeAddress(address),
      port: parseInt(port, 16),
      state,
    });
  }
  return out;
}

let previousSample = null;

export function listProcesses() {
  let entries = [];
  try {
    entries = fs.readdirSync(PROC).filter((name) => /^\d+$/.test(name));
  } catch {
    return { processes: [], cpu: 0 };
  }

  const now = Date.now();
  let totalTicks = 0;
  const rows = [];

  for (const pid of entries) {
    const base = path.join(PROC, pid);
    const status = parseStatus(readText(path.join(base, 'status')));
    if (!status.name) continue;
    const stat = parseStat(readText(path.join(base, 'stat')));
    const cmdline = parseCmdline(fs.existsSync(path.join(base, 'cmdline')) ? fs.readFileSync(path.join(base, 'cmdline')) : '');
    const ticks = stat ? stat.ticks : 0;
    totalTicks += ticks;
    rows.push({
      pid: Number(pid),
      name: status.name,
      state: status.state,
      rss: status.rss,
      cmd: cmdline || status.name,
      ticks,
    });
  }

  let cpuPercent = 0;
  if (previousSample) {
    const elapsed = (now - previousSample.at) / 1000;
    const deltaTotal = totalTicks - previousSample.ticks;
    if (elapsed > 0 && deltaTotal > 0) {
      cpuPercent = Math.min(100, Math.round((deltaTotal / CLOCK_TICKS / elapsed / cores()) * 100));
    }
  }
  previousSample = { at: now, ticks: totalTicks };

  for (const row of rows) {
    row.cpu = 0;
  }

  rows.sort((a, b) => b.rss - a.rss);
  return { processes: rows, cpu: cpuPercent };
}

function cores() {
  try {
    return Math.max(1, Number(fs.readFileSync('/proc/cpuinfo', 'utf8').match(/^processor\s*:/gm)?.length || 1));
  } catch {
    return 1;
  }
}

export function killProcess(pid, signal = 'SIGTERM') {
  const id = Number(pid);
  if (!Number.isInteger(id) || id <= 1) {
    throw new Error('PID tidak valid');
  }
  try {
    process.kill(id, signal);
    return { ok: true, pid: id, signal };
  } catch (error) {
    throw new Error(`Gagal menghentikan PID ${id}: ${error.code || error.message}`);
  }
}

export function listPorts() {
  const ports = [];
  for (const file of ['tcp', 'tcp6']) {
    const text = readText(path.join(PROC, 'net', file));
    for (const entry of parseTcp(text)) {
      if (entry.state !== '0A') continue;
      ports.push({ ...entry, family: file === 'tcp' ? 'v4' : 'v6' });
    }
  }
  ports.sort((a, b) => a.port - b.port);
  return ports;
}

const series = [];

export function recordCpuSample(cpu) {
  series.push({ at: Date.now(), cpu });
  while (series.length > 60) series.shift();
  return series;
}

export function cpuSeries() {
  return series.slice();
}
