import fs from 'node:fs';
import os from 'node:os';

function readFile(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function parseMeminfo(text) {
  const out = {};
  for (const line of text.split('\n')) {
    const match = line.match(/^(\w+):\s+(\d+)\s*kB/);
    if (match) out[match[1]] = Number(match[2]) * 1024;
  }
  return out;
}

export function readMemory(text = readFile('/proc/meminfo')) {
  const info = parseMeminfo(text);
  const total = info.MemTotal || 0;
  const available = info.MemAvailable || info.MemFree || 0;
  if (!total) {
    const fallbackTotal = os.totalmem();
    const fallbackFree = os.freemem();
    return { total: fallbackTotal, available: fallbackFree, used: Math.max(fallbackTotal - fallbackFree, 0) };
  }
  return { total, available, used: Math.max(total - available, 0) };
}

export function readCpu(text = readFile('/proc/stat')) {
  const line = text.split('\n').find((row) => row.startsWith('cpu '));
  if (!line) return null;
  const values = line.trim().split(/\s+/).slice(1).map(Number);
  const idle = values[3] + (values[4] || 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  return { total, idle };
}

export function cpuPercent(prev, next) {
  if (!prev || !next) return 0;
  const total = next.total - prev.total;
  const idle = next.idle - prev.idle;
  if (total <= 0) return 0;
  return Math.round((1 - idle / total) * 100);
}

export function diskUsage(home) {
  try {
    const stat = fs.statfsSync(home);
    const total = stat.blocks * stat.bsize;
    const free = stat.bavail * stat.bsize;
    return { total, free, used: total - free };
  } catch {
    return { total: 0, free: 0, used: 0 };
  }
}

export function localIps() {
  const out = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) out.push(entry.address);
    }
  }
  return out;
}

export function readBattery() {
  const raw = readFile('/sys/class/power_supply/battery/capacity').trim();
  return raw ? Number(raw) : null;
}

let previousCpu = null;

export function readSystemStatus(home) {
  const cpu = readCpu();
  const percent = cpuPercent(previousCpu, cpu);
  previousCpu = cpu;
  return {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    uptime: Math.round(os.uptime()),
    loadavg: os.loadavg(),
    cores: os.cpus().length,
    cpuPercent: percent,
    memory: readMemory(),
    disk: diskUsage(home),
    ips: localIps(),
    battery: readBattery(),
    node: process.version,
  };
}
