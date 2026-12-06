import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const MAX_BACKUPS = 10;

function stamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

export function backup(home, { keep = MAX_BACKUPS } = {}) {
  const dir = path.join(home, 'backups');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  const name = `whizyhome-${stamp()}`;
  const target = path.join(dir, name);
  fs.mkdirSync(target, { mode: 0o700 });

  const copied = [];
  for (const file of ['panel.db', 'config.json']) {
    const source = path.join(home, file);
    if (!fs.existsSync(source)) continue;
    fs.copyFileSync(source, path.join(target, file));
    fs.chmodSync(path.join(target, file), 0o600);
    copied.push(file);
  }

  const entries = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('whizyhome-'))
    .map((entry) => entry.name)
    .sort();

  const removed = [];
  while (entries.length > keep) {
    const old = entries.shift();
    fs.rmSync(path.join(dir, old), { recursive: true, force: true });
    removed.push(old);
  }

  return { name, path: target, files: copied, removed };
}

export function listBackups(home) {
  const dir = path.join(home, 'backups');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('whizyhome-'))
    .map((entry) => {
      const full = path.join(dir, entry.name);
      const stat = fs.statSync(full);
      return { name: entry.name, createdAt: stat.mtime.toISOString(), files: fs.readdirSync(full) };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

function git(rootDir, args) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd: rootDir, timeout: 60000 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`${stderr || stdout || error.message}`.trim()));
        return;
      }
      resolve(`${stdout}${stderr}`.trim());
    });
  });
}

export async function currentVersion(rootDir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const commit = await git(rootDir, ['rev-parse', '--short', 'HEAD']);
    const branch = await git(rootDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
    return { version: pkg.version, commit, branch };
  } catch (error) {
    return { version: null, commit: null, branch: null, error: error.message };
  }
}

export async function pullUpdate(rootDir) {
  const before = await git(rootDir, ['rev-parse', 'HEAD']);
  const output = await git(rootDir, ['pull', '--ff-only']);
  const after = await git(rootDir, ['rev-parse', 'HEAD']);
  return { updated: before !== after, before: before.slice(0, 7), after: after.slice(0, 7), output };
}
