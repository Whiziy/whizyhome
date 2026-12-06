import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Versi panel dipakai UI untuk memastikan browser benar-benar memuat build baru.
const PANEL_VERSION = (() => {
  try {
    const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
    return JSON.parse(fs.readFileSync(file, 'utf8')).version || null;
  } catch {
    return null;
  }
})();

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

/** Windows dan macOS tidak punya /proc/stat; os.cpus() memberi waktu kumulatif. */
function cpuSample() {
  const proc = readCpu();
  if (proc) return proc;
  const cores = os.cpus();
  if (!cores.length) return null;
  let total = 0;
  let idle = 0;
  for (const core of cores) {
    const t = core.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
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
  return localIpEntries().map((entry) => entry.address);
}

// Alamat operator (misalnya IP seluler) tidak bisa dihubungi dari HP lain.
// Hanya rentang lokal yang layak dipromosikan sebagai alamat panel.
export function isPrivateIp(address) {
  const parts = String(address).split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n))) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/**
 * Nama interface ikut dibawa supaya UI bisa membedakan IP WiFi dan tethering,
 * bukan hanya menumpuk dua alamat tanpa keterangan.
 */
export function localIpEntries() {
  const out = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      out.push({ name, address: entry.address, private: isPrivateIp(entry.address) });
    }
  }
  return out;
}

let winBattery = { at: 0, value: null, plugged: null };

/** Win32_Battery lewat PowerShell; dipanggil tiap 5 detik, jadi di-cache semenit. */
function readWindowsBattery() {
  if (Date.now() - winBattery.at < 60000) return winBattery;
  let value = null;
  let plugged = null;
  try {
    const out = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_Battery | ForEach-Object { "$($_.EstimatedChargeRemaining) $($_.BatteryStatus)" }',
      ],
      { encoding: 'utf8', timeout: 5000, windowsHide: true },
    ).trim();
    const [rawPercent, rawStatus] = out.split(/\s+/);
    const number = Number(rawPercent);
    if (rawPercent && Number.isFinite(number)) value = Math.round(number);
    // BatteryStatus 2 = sedang diisi daya, 1 = tidak diisi.
    if (rawStatus) plugged = rawStatus === '2';
  } catch {
    value = null;
    plugged = null;
  }
  winBattery = { at: Date.now(), value, plugged };
  return winBattery;
}

function readLinuxBatteryState() {
  for (const name of ['battery', 'BAT0', 'BAT1', 'BAT2', 'bms']) {
    const raw = readFile(`/sys/class/power_supply/${name}/capacity`).trim();
    if (!raw) continue;
    const status = readFile(`/sys/class/power_supply/${name}/status`).trim().toLowerCase();
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    return { value, plugged: status === 'charging' || status === 'full', error: null };
  }
  // Nama node beda-beda per perangkat, jadi sisir semua yang punya capacity.
  for (const file of fs.globSync?.('/sys/class/power_supply/*/capacity') ?? []) {
    const value = Number(readFile(file).trim());
    if (!Number.isFinite(value)) continue;
    const status = readFile(file.replace(/capacity$/, 'status')).trim().toLowerCase();
    return { value, plugged: status === 'charging' || status === 'full', error: null };
  }
  return readTermuxBattery();
}

/**
 * Android tidak membuka /sys/class/power_supply untuk aplikasi biasa, jadi
 * sysfs hampir selalu kosong di Termux. termux-api membaca lewat service sistem.
 */
function readTermuxBattery() {
  try {
    const out = execFileSync('termux-battery-status', [], { encoding: 'utf8', timeout: 4000 });
    const data = JSON.parse(out);
    const value = Number(data.percentage);
    if (!Number.isFinite(value)) {
      return { value: null, plugged: null, error: 'termux-battery-status tidak mengembalikan persentase' };
    }
    const status = String(data.status || '').toUpperCase();
    return { value, plugged: status === 'CHARGING' || status === 'FULL', error: null };
  } catch (err) {
    // ENOENT berarti paket termux-api belum ada; selain itu aplikasi Termux:API
    // belum terpasang sehingga service-nya tidak menjawab.
    const error =
      err && err.code === 'ENOENT'
        ? 'termux-api belum terpasang. Jalankan: pkg install termux-api'
        : 'Termux:API belum aktif. Pasang aplikasinya dari F-Droid, lalu buka sekali.';
    return { value: null, plugged: null, error };
  }
}

let linuxBattery = { at: 0, value: null, plugged: null, error: null };

export function readBatteryInfo(platform = process.platform) {
  if (platform === 'win32') {
    const { value, plugged } = readWindowsBattery();
    return { value, plugged, error: null };
  }
  // termux-battery-status adalah proses terpisah dan lambat; panel memanggil
  // status tiap 5 detik, jadi hasilnya disimpan 30 detik.
  if (Date.now() - linuxBattery.at < 30000) {
    return { value: linuxBattery.value, plugged: linuxBattery.plugged, error: linuxBattery.error };
  }
  const { value, plugged, error } = readLinuxBatteryState();
  linuxBattery = { at: Date.now(), value, plugged, error };
  return { value, plugged, error };
}

export function readBattery(platform = process.platform) {
  return readBatteryInfo(platform).value;
}

export function readCpuTemp() {
  for (const zone of fs.globSync?.('/sys/class/thermal/thermal_zone*/temp') ?? []) {
    const raw = Number(readFile(zone).trim());
    if (Number.isFinite(raw) && raw > 0) return Math.round(raw / 1000);
  }
  return null;
}

export function cpuModel() {
  const cores = os.cpus();
  return cores.length ? cores[0].model.trim() : null;
}

let previousCpu = null;

export function readSystemStatus(home) {
  const cpu = cpuSample();
  const percent = cpuPercent(previousCpu, cpu);
  previousCpu = cpu;
  const batteryInfo = readBatteryInfo();
  return {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    uptime: Math.round(os.uptime()),
    loadavg: os.loadavg(),
    cores: os.cpus().length,
    cpuModel: cpuModel(),
    cpuPercent: percent,
    cpuTemp: readCpuTemp(),
    memory: readMemory(),
    disk: diskUsage(home),
    ips: localIps(),
    ipEntries: localIpEntries(),
    battery: batteryInfo.value,
    batteryPlugged: batteryInfo.plugged,
    batteryError: batteryInfo.error,
    version: PANEL_VERSION,
    node: process.version,
  };
}
