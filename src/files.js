import fs from 'node:fs';
import path from 'node:path';

const MAX_READ = 1024 * 1024;

function realOrSelf(target) {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

export function resolveSafe(home, rel = '.') {
  const root = path.resolve(home);
  if (typeof rel !== 'string' || rel.includes('\u0000')) return null;

  const target = path.resolve(root, rel);
  if (target !== root && !target.startsWith(root + path.sep)) return null;

  let probe = target;
  const missing = [];
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe);
    if (parent === probe) return null;
    missing.unshift(path.basename(probe));
    probe = parent;
  }

  const realProbe = realOrSelf(probe);
  const full = missing.length ? path.join(realProbe, ...missing) : realProbe;
  const realRoot = realOrSelf(root);
  if (full !== realRoot && !full.startsWith(realRoot + path.sep)) return null;
  return full;
}

export function listDir(home, rel = '.') {
  const dir = resolveSafe(home, rel);
  if (!dir) throw new Error('Path tidak diizinkan');
  if (!fs.existsSync(dir)) throw new Error('Folder tidak ditemukan');
  if (!fs.statSync(dir).isDirectory()) throw new Error('Bukan folder');

  const entries = fs.readdirSync(dir, { withFileTypes: true }).map((entry) => {
    const full = path.join(dir, entry.name);
    let size = 0;
    let mtime = null;
    try {
      const stat = fs.statSync(full);
      size = stat.size;
      mtime = stat.mtime.toISOString();
    } catch {
      size = 0;
    }
    return {
      name: entry.name,
      type: entry.isDirectory() ? 'dir' : entry.isSymbolicLink() ? 'link' : 'file',
      size,
      mtime,
    };
  });

  entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
  return { path: path.relative(realOrSelf(home), dir) || '.', entries };
}

export function readText(home, rel) {
  const file = resolveSafe(home, rel);
  if (!file) throw new Error('Path tidak diizinkan');
  const stat = fs.statSync(file);
  if (stat.isDirectory()) throw new Error('Bukan file');
  if (stat.size > MAX_READ) throw new Error('File terlalu besar untuk dibuka di editor');
  return { path: rel, content: fs.readFileSync(file, 'utf8') };
}

export function writeText(home, rel, content) {
  const file = resolveSafe(home, rel);
  if (!file) throw new Error('Path tidak diizinkan');
  if (typeof content !== 'string') throw new Error('Isi file harus teks');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { mode: 0o600 });
  return { ok: true, path: rel, size: Buffer.byteLength(content) };
}

export function writeBinary(home, rel, buffer) {
  const file = resolveSafe(home, rel);
  if (!file) throw new Error('Path tidak diizinkan');
  if (!Buffer.isBuffer(buffer)) throw new Error('Isi file harus biner');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buffer, { mode: 0o600 });
  return { ok: true, path: rel, size: buffer.length };
}

export function makeDir(home, rel) {
  const dir = resolveSafe(home, rel);
  if (!dir) throw new Error('Path tidak diizinkan');
  fs.mkdirSync(dir, { recursive: true });
  return { ok: true, path: rel };
}

export function removePath(home, rel) {
  const target = resolveSafe(home, rel);
  if (!target) throw new Error('Path tidak diizinkan');
  const root = realOrSelf(home);
  if (target === root) throw new Error('Folder utama tidak bisa dihapus');
  fs.rmSync(target, { recursive: true, force: true });
  return { ok: true, path: rel };
}

export function renamePath(home, from, to) {
  const source = resolveSafe(home, from);
  const dest = resolveSafe(home, to);
  if (!source || !dest) throw new Error('Path tidak diizinkan');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(source, dest);
  return { ok: true, from, to };
}
