import fs from 'node:fs';
import zlib from 'node:zlib';

const BASE = 'https://packages.termux.dev/apt/termux-main';
const INDEX = `${BASE}/dists/stable/main/binary-aarch64/Packages.gz`;
const ROOTS = ['bash', 'nodejs', 'openssh', 'git', 'cloudflared', 'tar', 'coreutils', 'curl'];

const response = await fetch(INDEX);
if (!response.ok) throw new Error(`index ${response.status}`);
const gz = Buffer.from(await response.arrayBuffer());
const text = zlib.gunzipSync(gz).toString('utf8');

const stanzas = text.split(/\n\n+/).map((block) => {
  const fields = {};
  let key = null;
  for (const line of block.split('\n')) {
    if (line.startsWith(' ') || line.startsWith('\t')) {
      if (key) fields[key] += `\n${line.trim()}`;
      continue;
    }
    const at = line.indexOf(':');
    if (at < 0) continue;
    key = line.slice(0, at).trim();
    fields[key] = line.slice(at + 1).trim();
  }
  return fields;
});

const byName = new Map();
const provides = new Map();

for (const stanza of stanzas) {
  if (!stanza.Package || !stanza.Filename) continue;
  byName.set(stanza.Package, stanza);
  for (const item of (stanza.Provides ?? '').split(',')) {
    const name = item.trim().split(/[\s(]/)[0];
    if (name) provides.set(name, stanza.Package);
  }
}

function cleanDeps(value) {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim().split(/[\s(|]/)[0])
    .filter(Boolean);
}

const resolved = new Map();
const order = [];
const missing = [];

function resolve(name) {
  if (resolved.has(name)) return;
  const stanza = byName.get(name) ?? byName.get(provides.get(name));
  if (!stanza) {
    missing.push(name);
    return;
  }
  resolved.set(stanza.Package, stanza);
  for (const dep of cleanDeps(stanza.Depends)) resolve(dep);
  order.push(stanza);
}

for (const root of ROOTS) resolve(root);

const packages = order.map((stanza) => ({
  name: stanza.Package,
  version: stanza.Version,
  filename: stanza.Filename,
  sha256: stanza.SHA256,
  size: Number(stanza.Size ?? 0),
}));

const totalBytes = packages.reduce((sum, item) => sum + item.size, 0);

const lock = {
  generatedAt: new Date().toISOString(),
  arch: 'aarch64',
  base: BASE,
  index: INDEX,
  totalBytes,
  packages,
};

fs.writeFileSync('app/assets/runtime.lock.json', `${JSON.stringify(lock, null, 2)}\n`);

console.log(`packages: ${packages.length}`);
console.log(`total: ${(totalBytes / 1024 / 1024).toFixed(1)} MB`);
if (missing.length) console.log(`missing: ${missing.join(', ')}`);
