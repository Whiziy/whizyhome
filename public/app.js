const state = { csrf: null, timer: null, view: 'ringkasan', ws: null, fileDir: '.', editing: null, ips: [] };

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['content-type'] = 'application/json';
  if (state.csrf && options.method && options.method !== 'GET') headers['x-csrf'] = state.csrf;

  const res = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  const isJson = res.headers.get('content-type')?.includes('json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    const error = new Error(data?.error || `Permintaan gagal (${res.status})`);
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
}

function bytes(value) {
  if (!value) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function duration(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}h ${hours}j`;
  if (hours) return `${hours}j ${minutes}m`;
  return `${minutes}m`;
}

function percent(used, total) {
  if (!total) return 0;
  return Math.min(100, Math.round((used / total) * 100));
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== null && value !== undefined) node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function setText(id, value) {
  const node = document.getElementById(id);
  if (node) node.textContent = value;
}

function toast(message) {
  const note = document.getElementById('refresh-note');
  if (note) note.textContent = message;
}

/* ---------- login ---------- */

function setupLogin() {
  const form = document.getElementById('login-form');
  const error = document.getElementById('login-error');
  const submit = document.getElementById('login-submit');

  api('/api/auth/me')
    .then(() => location.replace('/'))
    .catch(() => {});

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Memeriksa…';
    try {
      const body = JSON.stringify({
        username: form.username.value.trim(),
        password: form.password.value,
      });
      await api('/api/auth/login', { method: 'POST', body });
      location.replace('/');
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      submit.textContent = 'Masuk';
    }
  });
}

/* ---------- ringkasan ---------- */

async function loadStatus() {
  const data = await api('/api/status');

  const memPct = percent(data.memory.used, data.memory.total);
  const diskPct = percent(data.disk.used, data.disk.total);
  const cpuPct = Math.min(100, Math.round(data.cpuPercent));
  const free = Math.max(0, data.disk.total - data.disk.used);
  const load = Array.isArray(data.loadavg) ? data.loadavg[0] : 0;
  const battery = data.battery;

  // stat row
  setText('cpu-value', `${cpuPct}%`);
  setText('cpu-pct', `${data.cores || '—'} core`);
  const loadText = Number(load) > 0 ? `load ${Number(load).toFixed(2)}` : 'load tidak tersedia';
  setText('cpu-sub', `${loadText} · ${data.arch}`);
  document.getElementById('cpu-meter').style.width = `${cpuPct}%`;

  setText('mem-value', bytes(data.memory.used));
  setText('mem-pct', `${memPct}%`);
  setText('mem-sub', `dari ${bytes(data.memory.total)}`);
  document.getElementById('mem-meter').style.width = `${memPct}%`;

  setText('disk-value', `${bytes(free)} bebas`);
  setText('disk-pct', `${diskPct}%`);
  setText('disk-sub', `dari ${bytes(data.disk.total)}`);
  document.getElementById('disk-meter').style.width = `${diskPct}%`;

  setText('uptime-value', duration(data.uptime));
  setText('uptime-sub', `node ${data.node}`);

  // battery detail
  const plugged = data.batteryPlugged;
  const batteryNote =
    battery === null
      ? data.batteryError ||
        (data.platform === 'android'
          ? 'baterai tidak terbaca. Jalankan: pkg install termux-api'
          : plugged === true
            ? 'tidak ada baterai, adaptor terpasang'
            : 'tidak ada baterai di perangkat ini')
      : plugged
        ? `${battery}% · sedang diisi`
        : `${battery}%`;
  setText('battery-value', battery === null ? 'tidak tersedia' : `${battery}%`);
  setText('battery-pct', battery === null ? '—' : `${battery}%`);
  setText('battery-sub', batteryNote);
  const batteryMeter = document.getElementById('battery-meter');
  if (batteryMeter) batteryMeter.style.width = battery === null ? '0%' : `${battery}%`;

  // baterai mini grid
  setText('sys-host', data.hostname);
  state.ips = Array.isArray(data.ips) ? data.ips : [];
  state.ipEntries = Array.isArray(data.ipEntries) ? data.ipEntries : [];
  setText('spec-platform', data.platform || '—');
  setText('spec-load', Array.isArray(data.loadavg) ? data.loadavg.map((n) => Number(n).toFixed(2)).join(' · ') : '—');
  // Alamat lengkap dengan port, karena port default bukan 80: tanpa port
  // browser membuka :80 dan hasilnya "connection refused".
  const panelPort = location.port || (location.protocol === 'https:' ? '443' : '80');
  setText(
    'spec-ip',
    state.ipEntries.length
      ? state.ipEntries
          .map((entry) => {
            const label = entry.name ? ` (${entry.name})` : '';
            const url = `http://${entry.address}:${panelPort}`;
            return entry.private === false ? `${url}${label} - hanya di HP ini` : `${url}${label}`;
          })
          .join('\n')
      : 'tidak ada',
  );

  // sistem mini grid
  const model = data.cpuModel || `${data.platform} ${data.arch}`;
  setText('spec-cpu-model', data.cpuTemp ? `${model} · ${data.cpuTemp}°C` : model);
  setText('sys-arch', data.arch || '—');
  setText('sys-node-2', data.node);
  setText('sys-platform-2', data.platform || '—');
  setText('sys-cores', `${data.cores || '—'} core`);
  setText('sys-uptime', duration(data.uptime));

  setText('host-line', `${data.hostname} · ${data.platform}/${data.arch}`);
  const version = data.version ? `v${data.version} · ` : '';
  setText('refresh-note', `${version}diperbarui ${new Date().toLocaleTimeString('id-ID')}`);
}

/* ---------- aplikasi ---------- */

async function loadApps() {
  const container = document.getElementById('apps-list');
  container.replaceChildren(el('p', { class: 'muted' }, 'memuat…'));
  try {
    const { apps } = await api('/api/apps');
    if (!apps.length) {
      container.replaceChildren(el('p', { class: 'muted' }, 'Belum ada manifest aplikasi.'));
      return;
    }
    container.replaceChildren(
      ...apps.map((item) =>
        el(
          'button',
          {
            class: `app-tile${item.status === 'running' ? ' on' : ''}`,
            type: 'button',
            onclick: () => openAppDialog(item),
          },
          el(
            'span',
            { class: 'app-tile-mark' },
            item.icon ? el('img', { src: item.icon, alt: '' }) : el('span', {}, (item.title || item.name).slice(0, 1).toUpperCase()),
          ),
          el(
            'span',
            { class: 'app-tile-body' },
            el('span', { class: 'app-tile-title' }, item.title || item.name),
            el(
              'span',
              { class: 'app-tile-sub mono' },
              item.unsupported
                ? 'tidak didukung di HP ini'
                : item.installed
                  ? `port ${item.port ?? '—'}`
                  : `port ${item.port ?? '—'} · belum dipasang`,
            ),
          ),
          el(
            'span',
            {
              class: `pill ${
                item.status === 'running' ? 'ok' : item.status === 'zombie' ? 'warn' : item.installed ? '' : 'warn'
              }`,
            },
            item.unsupported
              ? 'n/a'
              : item.status === 'running'
                ? 'jalan'
                : item.status === 'zombie'
                  ? 'port tertutup'
                  : item.installed
                    ? 'berhenti'
                    : 'pasang',
          ),
        ),
      ),
    );
  } catch (err) {
    container.replaceChildren(el('p', { class: 'error' }, err.message));
  }
}

let activeApp = null;

function appUrlsFor(item) {
  // Hanya alamat lokal yang bisa dibuka dari perangkat lain. IP operator
  // (misalnya 102.x) tampak wajar di daftar tapi selalu refused.
  const entries = (state.ipEntries || []).filter((entry) => entry.private !== false).map((entry) => entry.address);
  const ips = (entries.length ? entries : state.ips?.length ? state.ips : [location.hostname]).filter(Boolean);
  return ips.map((ip) => `http://${ip}:${item.port}`);
}

function appUrlFor(item) {
  return (item.url || appUrlsFor(item)[0]) ?? '';
}

function openAppDialog(item) {
  activeApp = item;
  const dialog = document.getElementById('app-dialog');
  const url = item.url || appUrlFor(item);

  setText('app-title', item.title || item.name);
  setText('app-subtitle', item.tagline || item.name);
  setText('app-desc', item.description || '');
  setText('app-port', item.port ?? '—');
  const statusText =
    item.status === 'running'
      ? 'Berjalan'
      : item.status === 'zombie'
        ? 'Port tertutup'
        : 'Berhenti';
  setText('app-status', statusText);
  setText('app-version', item.version || '—');

  const mark = document.getElementById('app-mark');
  mark.replaceChildren(
    item.icon
      ? el('img', { src: item.icon, alt: '' })
      : el('span', {}, (item.title || item.name).slice(0, 1).toUpperCase()),
  );

  const link = document.getElementById('app-url');
  link.textContent = url;
  link.href = url;

  // Panel sering punya dua alamat (WiFi dan tethering). Tampilkan semuanya
  // supaya tidak perlu menebak IP mana yang bisa dibuka dari HP lain.
  const extra = document.getElementById('app-url-extra');
  const others = appUrlsFor(item).filter((candidate) => candidate !== url);
  extra.replaceChildren(
    ...others.map((candidate) =>
      el('a', { class: 'app-url mono', href: candidate, target: '_blank', rel: 'noreferrer' }, candidate),
    ),
  );
  extra.hidden = others.length === 0;

  // Aplikasi yang hanya listen di 127.0.0.1 bisa dibuka dari HP itu sendiri,
  // tapi dari HP lain selalu refused. Sebutkan, jangan biarkan user menebak.
  const note = document.getElementById('app-url-note');
  if (item.status === 'running' && item.lan === false) {
    note.textContent = 'Aplikasi ini hanya menerima koneksi dari HP ini (127.0.0.1), jadi alamat di atas tidak bisa dibuka dari perangkat lain.';
    note.hidden = false;
  } else if (item.status === 'zombie') {
    note.textContent = 'Proses masih hidup tapi port-nya tidak menerima koneksi. Klik Jalankan ulang.';
    note.hidden = false;
  } else {
    note.hidden = true;
  }

  const cred = document.getElementById('app-cred');
  if (item.credentials) {
    cred.textContent = `Kata sandi bawaan: ${item.credentials}`;
    cred.hidden = false;
  } else {
    cred.hidden = true;
  }

  const log = document.getElementById('app-log');
  log.hidden = true;
  log.textContent = '';

  document.getElementById('app-stop').disabled = false;
  // Proses zombie (hidup tapi port tertutup) harus ditawari Jalankan ulang,
  // bukan Stop, karena Stop tidak memperbaiki apa pun.
  const running = item.status === 'running';
  document.getElementById('app-stop').textContent = running ? 'Stop (Hentikan)' : 'Jalankan';
  document.getElementById('app-stop').dataset.action = running ? 'stop' : 'start';

  const install = document.getElementById('app-install');
  if (item.unsupported) {
    install.disabled = true;
    install.textContent = 'Tidak didukung';
    install.classList.remove('primary');
  } else {
    install.disabled = Boolean(item.installed);
    install.textContent = item.installed ? 'Sudah terpasang' : 'Pasang';
    install.classList.toggle('primary', !item.installed);
  }

  document.getElementById('app-stop').disabled = Boolean(item.unsupported);

  const uninstall = document.getElementById('app-uninstall');
  uninstall.hidden = Boolean(item.unsupported) || !item.installed;

  dialog.showModal();
}

async function appAction(name, action) {
  const labels = {
    start: 'menjalankan',
    stop: 'menghentikan',
    install: 'memasang',
    uninstall: 'menghapus',
  };
  const label = labels[action] || action;
  toast(`${label} ${name}…`);
  try {
    await api(`/api/apps/${name}/${action}`, { method: 'POST' });
    await loadApps();
    const { apps } = await api('/api/apps').catch(() => ({ apps: [] }));
    const fresh = apps.find((a) => a.name === name);
    if (action === 'start' && fresh && fresh.status === 'running') {
      toast(`${name} jalan di ${appUrlFor(fresh)}`);
    } else if (action === 'install') {
      toast(`${name} terpasang`);
    } else if (action === 'uninstall') {
      toast(`${name} dihapus`);
    } else {
      toast(`${name}: ${action} selesai`);
    }
    if (fresh && activeApp && activeApp.name === name && document.getElementById('app-dialog').open) {
      openAppDialog(fresh);
    }
  } catch (err) {
    toast(`${name}: ${err.message}`);
    await loadApps();
    const target = document.getElementById('app-log');
    if (target) {
      const { logs } = await api(`/api/apps/${name}/logs`).catch(() => ({ logs: '' }));
      target.textContent = logs || err.message;
      target.hidden = false;
    }
  }
}

async function appLogs(name) {
  const target = document.getElementById('app-log');
  if (!target) return;
  try {
    const { logs } = await api(`/api/apps/${name}/logs`);
    target.textContent = logs || '(kosong)';
    target.hidden = !target.hidden;
  } catch (err) {
    target.textContent = err.message;
    target.hidden = false;
  }
}

/* ---------- ssh ---------- */

async function loadSsh() {
  const data = await api('/api/ssh');
  setText('ssh-state', data.running ? `aktif · port ${data.port}` : 'mati');
  setText('ssh-command', data.available ? `ssh <user>@<ip> -p ${data.port}` : 'sshd tidak terpasang di sistem ini');
  setText('ssh-key-count', `${data.keys} key`);

  const rows = document.getElementById('ssh-keys');
  if (!data.keyList.length) {
    rows.replaceChildren(el('div', { class: 'row' }, el('dt', {}, '—'), el('dd', { class: 'muted' }, 'Belum ada public key')));
    return;
  }
  rows.replaceChildren(
    ...data.keyList.map((key) =>
      el(
        'div',
        { class: 'row' },
        el('dt', { class: 'mono' }, key.type),
        el('dd', { class: 'key-line' }, el('span', { class: 'mono' }, key.comment || '(tanpa komentar)'),
          el('button', { class: 'btn ghost small', onclick: () => removeKey(key.index) }, 'Hapus')),
      ),
    ),
  );
}

async function sshAction(action) {
  try {
    await api(`/api/ssh/${action}`, { method: 'POST' });
    await loadSsh();
  } catch (err) {
    setText('ssh-error', err.message);
  }
}

async function removeKey(index) {
  try {
    await api(`/api/ssh/keys/${index}`, { method: 'DELETE' });
    await loadSsh();
  } catch (err) {
    setText('ssh-error', err.message);
  }
}

/* ---------- tunnel ---------- */

async function loadTunnel() {
  const data = await api('/api/tunnel');
  setText('tunnel-state', data.error ? 'gagal' : data.status);
  setText('tunnel-mode', data.mode);
  setText('tunnel-url', data.error || data.url || '-');
  setText('tunnel-pid', data.pid ?? '-');
}

async function tunnelAction(action) {
  try {
    await api(`/api/tunnel/${action}`, { method: 'POST' });
  } catch (err) {
    toast(`tunnel: ${err.message}`);
  }
  await loadTunnel();
}

/* ---------- proses ---------- */

async function loadProc() {
  const data = await api('/api/proc');
  setText('cpu-value', `${data.cpu}%`);

  const body = document.querySelector('#proc-table tbody');
  body.replaceChildren(
    ...data.processes.slice(0, 40).map((item) =>
      el(
        'tr',
        {},
        el('td', { class: 'mono' }, item.pid),
        el('td', {}, item.name),
        el('td', { class: 'mono' }, bytes(item.rss)),
        el('td', {}, item.state),
        el('td', {}, el('button', { class: 'btn ghost small', onclick: () => killProc(item.pid, item.name) }, 'Hentikan')),
      ),
    ),
  );

  const ports = await api('/api/proc/ports');
  const portBody = document.querySelector('#port-table tbody');
  portBody.replaceChildren(
    ...ports.ports.map((item) =>
      el('tr', {}, el('td', { class: 'mono' }, item.address), el('td', { class: 'mono' }, item.port), el('td', {}, item.family)),
    ),
  );
}

async function killProc(pid, name) {
  if (!window.confirm(`Hentikan proses ${name} (PID ${pid})?`)) return;
  try {
    await api(`/api/proc/${pid}/kill`, { method: 'POST' });
  } catch (err) {
    toast(err.message);
  }
  await loadProc();
}

/* ---------- file ---------- */

function stamp(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fileIcon(type) {
  const svg = type === 'dir'
    ? '<path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5Z" />'
    : type === 'link'
      ? '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1" /><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1" />'
      : '<path d="M6.5 3.5h7L19 9v11.5h-12.5Z" /><path d="M13 3.5V9h5.5" />';
  const wrap = document.createElement('span');
  wrap.className = `file-icon ${type}`;
  wrap.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${svg}</svg>`;
  return wrap;
}

function fileMenu(entry) {
  const wrap = document.createElement('div');
  wrap.className = 'opt-wrap';

  const trigger = el('button', { class: 'icon-btn tiny', type: 'button', 'aria-label': 'Opsi' });
  trigger.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>';

  const menu = el('div', { class: 'opt-menu hidden' });
  const full = joinPath(state.fileDir, entry.name);

  const add = (label, handler, danger = false) => {
    const button = el('button', { class: danger ? 'opt-item danger' : 'opt-item', type: 'button' }, label);
    button.addEventListener('click', () => {
      menu.classList.add('hidden');
      handler();
    });
    menu.append(button);
  };

  if (entry.type === 'dir') add('Buka', () => loadFiles(full));
  else add('Edit', () => openFile(full));
  add('Ganti nama', () => renameFile(full));
  add('Hapus', () => removeFile(full), true);

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = document.querySelectorAll('.opt-menu:not(.hidden)');
    open.forEach((node) => node.classList.add('hidden'));
    menu.classList.toggle('hidden');
  });

  wrap.append(trigger, menu);
  return wrap;
}

async function loadFiles(rel = state.fileDir) {
  const data = await api(`/api/files?path=${encodeURIComponent(rel)}`);
  state.fileDir = data.path;
  const pathInput = document.getElementById('file-path');
  if (pathInput) pathInput.value = data.path === '.' ? data.home : data.path;

  const body = document.querySelector('#file-table tbody');
  const rows = data.entries.map((entry) =>
    el(
      'tr',
      {},
      el(
        'td',
        {},
        el(
          'button',
          {
            class: 'file-name',
            type: 'button',
            onclick: () => (entry.type === 'dir' ? loadFiles(joinPath(state.fileDir, entry.name)) : openFile(joinPath(state.fileDir, entry.name))),
          },
          fileIcon(entry.type),
          el('span', {}, entry.name),
        ),
      ),
      el('td', { class: 'mono muted' }, entry.type === 'dir' ? '-' : bytes(entry.size)),
      el('td', { class: 'mono muted' }, entry.type === 'dir' ? '-' : stamp(entry.mtime)),
      el('td', { class: 'opt' }, fileMenu(entry)),
    ),
  );

  if (data.path !== '.') {
    rows.unshift(
      el(
        'tr',
        {},
        el('td', {}, el('button', { class: 'file-name', type: 'button', onclick: () => loadFiles(parentPath(state.fileDir)) }, fileIcon('dir'), el('span', {}, '..'))),
        el('td', { class: 'mono muted' }, '-'),
        el('td', { class: 'mono muted' }, '-'),
        el('td', { class: 'opt' }),
      ),
    );
  }

  body.replaceChildren(...rows);
}

function parentPath(rel) {
  if (!rel || rel === '.') return '.';
  const parts = rel.split('/').filter(Boolean);
  parts.pop();
  return parts.length ? parts.join('/') : '.';
}

async function renameFile(rel) {
  const current = rel.split('/').pop();
  const next = window.prompt('Nama baru', current);
  if (!next || next === current) return;
  const target = joinPath(parentPath(rel), next);
  try {
    await api('/api/files/rename', { method: 'POST', body: JSON.stringify({ from: rel, to: target }) });
    toast('nama diganti');
    await loadFiles();
  } catch (err) {
    toast(err.message);
  }
}

async function removeFile(rel) {
  if (!window.confirm(`Hapus ${rel}?`)) return;
  try {
    await api(`/api/files?path=${encodeURIComponent(rel)}`, { method: 'DELETE' });
    toast('terhapus');
    await loadFiles();
  } catch (err) {
    toast(err.message);
  }
}

async function makeFolder() {
  const name = window.prompt('Nama folder baru');
  if (!name) return;
  try {
    await api('/api/files/mkdir', { method: 'POST', body: JSON.stringify({ path: joinPath(state.fileDir, name) }) });
    toast('folder dibuat');
    await loadFiles();
  } catch (err) {
    toast(err.message);
  }
}

async function uploadFile(file) {
  if (!file) return;
  try {
    const buffer = await file.arrayBuffer();
    const bytesArr = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let index = 0; index < bytesArr.length; index += chunk) {
      binary += String.fromCharCode.apply(null, bytesArr.subarray(index, index + chunk));
    }
    await api('/api/files/upload', {
      method: 'POST',
      body: JSON.stringify({ path: joinPath(state.fileDir, file.name), content: btoa(binary), encoding: 'base64' }),
    });
    toast('file terunggah');
    await loadFiles();
  } catch (err) {
    toast(err.message);
  }
}

function joinPath(base, name) {
  return base === '.' ? name : `${base}/${name}`;
}

async function openFile(rel) {
  try {
    const data = await api(`/api/files/read?path=${encodeURIComponent(rel)}`);
    state.editing = data.path;
    setText('file-editor-title', data.path);
    document.getElementById('file-editor').value = data.content;
    document.getElementById('file-editor-panel').hidden = false;
    setText('file-error', '');
  } catch (err) {
    setText('file-error', err.message);
  }
}

async function saveFile() {
  if (!state.editing) return;
  try {
    await api('/api/files/write', {
      method: 'POST',
      body: JSON.stringify({ path: state.editing, content: document.getElementById('file-editor').value }),
    });
    setText('file-error', '');
    toast('tersimpan');
  } catch (err) {
    setText('file-error', err.message);
  }
}

/* ---------- terminal ---------- */

function terminalSocket() {
  if (state.ws && (state.ws.readyState === 0 || state.ws.readyState === 1)) return state.ws;
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${scheme}://${location.host}/api/terminal`);
  state.ws = ws;
  const output = document.getElementById('term-output');
  setText('term-state', 'menyambung');

  ws.addEventListener('open', () => setText('term-state', 'tersambung'));
  ws.addEventListener('error', () => setText('term-state', 'gagal'));
  ws.addEventListener('close', () => {
    state.ws = null;
    setText('term-state', 'terputus');
    // Tab Terminal yang masih terbuka menyambung lagi sendiri, tanpa
    // menunggu user mengetik perintah lebih dulu.
    if (state.view === 'terminal') setTimeout(() => terminalSocket(), 1500);
  });
  ws.addEventListener('message', (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    if (payload.type === 'ready') {
      output.textContent += `# direktori ${payload.cwd}\n`;
    } else if (payload.type === 'out' || payload.type === 'err') {
      output.textContent += payload.data;
      output.scrollTop = output.scrollHeight;
    } else if (payload.type === 'exit') {
      output.textContent += `\n# selesai kode ${payload.code}\n`;
      output.scrollTop = output.scrollHeight;
    }
  });
  return ws;
}

function runTerminal(command) {
  const ws = terminalSocket();
  const send = () => ws.send(JSON.stringify({ type: 'run', command }));
  if (ws.readyState === 1) send();
  else ws.addEventListener('open', send, { once: true });
}

/* ---------- operasional ---------- */

async function loadOps() {
  try {
    const version = await api('/api/ops/version');
    setText('ops-version', version.version ?? '—');
    setText('ops-commit', version.commit ?? '—');
    setText('ops-branch', version.branch ?? '—');
  } catch (err) {
    setText('ops-version', err.message);
  }

  const backups = await api('/api/ops/backups');
  const container = document.getElementById('ops-backups');
  if (!backups.backups.length) {
    container.replaceChildren(el('div', { class: 'row' }, el('dt', {}, '—'), el('dd', { class: 'muted' }, 'Belum ada backup')));
  } else {
    container.replaceChildren(
      ...backups.backups.map((item) =>
        el('div', { class: 'row' }, el('dt', { class: 'mono' }, item.name.replace('whizyhome-', '')),
          el('dd', { class: 'muted' }, item.files.join(', '))),
      ),
    );
  }
  await loadAudit();
}

async function loadAudit() {
  const data = await api('/api/audit?limit=50');
  const body = document.querySelector('#audit-table tbody');
  body.replaceChildren(
    ...data.entries.map((item) =>
      el('tr', {},
        el('td', { class: 'mono small' }, item.at),
        el('td', {}, item.action),
        el('td', { class: 'muted' }, item.detail || '—'),
        el('td', { class: 'mono small' }, item.ip || '—')),
    ),
  );
}

/* ---------- view router ---------- */

const VIEW_TITLES = {
  ringkasan: 'Ringkasan',
  aplikasi: 'Aplikasi',
  ssh: 'SSH',
  tunnel: 'Tunnel',
  proses: 'Proses',
  file: 'File',
  terminal: 'Terminal',
  operasional: 'Operasional',
};

function showView(name) {
  if (!VIEW_TITLES[name]) name = 'ringkasan';
  state.view = name;
  for (const node of document.querySelectorAll('.view')) {
    node.classList.toggle('hidden', node.id !== `view-${name}`);
  }
  for (const link of document.querySelectorAll('.nav-item')) {
    link.classList.toggle('active', link.dataset.view === name);
  }
  setText('view-title', VIEW_TITLES[name]);
  if (location.hash.slice(1) !== name) history.replaceState(null, '', `#${name}`);

  const loaders = {
    ringkasan: loadStatus,
    aplikasi: loadApps,
    ssh: loadSsh,
    tunnel: loadTunnel,
    proses: loadProc,
    file: () => loadFiles(),
    operasional: loadOps,
  };
  // Terminal langsung menyambung saat tabnya dibuka, bukan menunggu perintah
  // pertama diketik.
  if (name === 'terminal') terminalSocket();
  loaders[name]?.().catch((err) => {
    if (err.status === 401) location.replace('/login.html');
  });
}

/* ---------- dashboard bootstrap ---------- */

async function setupDashboard() {
  let me;
  try {
    me = await api('/api/auth/me');
  } catch {
    location.replace('/login.html');
    return;
  }

  state.csrf = me.csrf;
  setText('foot-user', me.username);
  document.getElementById('default-banner').classList.toggle('hidden', !me.mustChangePassword);

  const dialog = document.getElementById('password-dialog');
  const passwordError = document.getElementById('password-error');

  const openDialog = () => {
    passwordError.textContent = '';
    document.getElementById('current-password').value = '';
    document.getElementById('new-password').value = '';
    dialog.showModal();
  };

  document.getElementById('open-password').addEventListener('click', openDialog);
  document.getElementById('banner-password').addEventListener('click', openDialog);
  document.getElementById('password-cancel').addEventListener('click', () => dialog.close());

  document.getElementById('password-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    passwordError.textContent = '';
    try {
      await api('/api/password', {
        method: 'POST',
        body: JSON.stringify({
          current: document.getElementById('current-password').value,
          next: document.getElementById('new-password').value,
        }),
      });
      dialog.close();
      document.getElementById('default-banner').classList.add('hidden');
    } catch (err) {
      passwordError.textContent = err.message;
    }
  });

  document.getElementById('logout').addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      location.replace('/login.html');
    }
  });

  for (const link of document.querySelectorAll('.nav-item')) {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showView(link.dataset.view);
    });
  }

  document.getElementById('apps-refresh').addEventListener('click', () => loadApps());

  document.getElementById('app-close').addEventListener('click', () => {
    document.getElementById('app-dialog').close();
  });
  document.getElementById('app-visit').addEventListener('click', () => {
    const link = document.getElementById('app-url');
    if (link?.href) window.open(link.href, '_blank', 'noreferrer');
  });
  document.getElementById('app-copy').addEventListener('click', async () => {
    const text = document.getElementById('app-url')?.textContent || '';
    try {
      await navigator.clipboard.writeText(text);
      toast('URL disalin');
    } catch {
      toast('Gagal menyalin');
    }
  });
  document.getElementById('app-stop').addEventListener('click', async () => {
    if (!activeApp) return;
    const action = document.getElementById('app-stop').dataset.action || 'stop';
    await appAction(activeApp.name, action);
  });
  document.getElementById('app-restart').addEventListener('click', async () => {
    if (!activeApp) return;
    await appAction(activeApp.name, 'stop');
    await appAction(activeApp.name, 'start');
  });
  document.getElementById('app-logs').addEventListener('click', () => {
    if (activeApp) appLogs(activeApp.name);
  });
  document.getElementById('app-uninstall').addEventListener('click', async () => {
    if (!activeApp) return;
    const name = activeApp.name;
    // Hapus folder kerja tidak bisa dibatalkan, jadi minta konfirmasi dulu.
    if (!window.confirm(`Hapus ${name}? Folder dan isinya akan dibuang.`)) return;
    await appAction(name, 'uninstall');
  });
  document.getElementById('app-install').addEventListener('click', async () => {
    if (!activeApp) return;
    await appAction(activeApp.name, 'install');
  });
  document.getElementById('proc-refresh').addEventListener('click', () => loadProc());
  document.getElementById('audit-refresh').addEventListener('click', () => loadAudit());
  document.getElementById('ssh-start').addEventListener('click', () => sshAction('start'));
  document.getElementById('ssh-stop').addEventListener('click', () => sshAction('stop'));
  document.getElementById('tunnel-start').addEventListener('click', () => tunnelAction('start'));
  document.getElementById('tunnel-stop').addEventListener('click', () => tunnelAction('stop'));

  document.getElementById('ssh-key-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = document.getElementById('ssh-key-input');
    try {
      await api('/api/ssh/keys', { method: 'POST', body: JSON.stringify({ key: input.value.trim() }) });
      input.value = '';
      setText('ssh-error', '');
      await loadSsh();
    } catch (err) {
      setText('ssh-error', err.message);
    }
  });

  document.getElementById('file-up').addEventListener('click', () => {
    loadFiles(parentPath(state.fileDir));
  });

  document.getElementById('file-refresh').addEventListener('click', () => {
    loadFiles();
  });

  document.getElementById('file-path-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const value = document.getElementById('file-path').value.trim();
    loadFiles(value || '.').catch((err) => toast(err.message));
  });

  const newMenu = document.getElementById('file-new-menu');
  document.getElementById('file-new').addEventListener('click', (event) => {
    event.stopPropagation();
    newMenu.classList.toggle('hidden');
  });
  document.getElementById('file-mkdir').addEventListener('click', () => {
    newMenu.classList.add('hidden');
    makeFolder();
  });
  document.getElementById('file-upload').addEventListener('click', () => {
    newMenu.classList.add('hidden');
    document.getElementById('file-upload-input').click();
  });
  document.getElementById('file-upload-input').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    uploadFile(file);
  });
  document.addEventListener('click', () => {
    document.querySelectorAll('.opt-menu:not(.hidden)').forEach((node) => node.classList.add('hidden'));
    newMenu.classList.add('hidden');
  });

  document.getElementById('file-save').addEventListener('click', saveFile);
  document.getElementById('file-editor-close').addEventListener('click', () => {
    document.getElementById('file-editor-panel').hidden = true;
    state.editing = null;
  });

  document.querySelectorAll('.term-keys button').forEach((button) => {
    button.addEventListener('click', () => {
      const input = document.getElementById('term-input');
      const key = button.dataset.key;
      if (key === 'ctrl-c') {
        runTerminal('\u0003');
        return;
      }
      if (key === 'tab') {
        input.value += '  ';
        input.focus();
        return;
      }
      input.value += key;
      input.focus();
    });
  });

  document.getElementById('term-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = document.getElementById('term-input');
    const command = input.value.trim();
    if (!command) return;
    const output = document.getElementById('term-output');
    output.textContent += `$ ${command}\n`;
    runTerminal(command);
    input.value = '';
  });

  document.getElementById('ops-backup').addEventListener('click', async () => {
    try {
      const result = await api('/api/ops/backup', { method: 'POST' });
      setText('ops-update-note', `backup dibuat: ${result.name}`);
      await loadOps();
    } catch (err) {
      setText('ops-update-note', err.message);
    }
  });

  document.getElementById('ops-update').addEventListener('click', async () => {
    try {
      const result = await api('/api/ops/update', { method: 'POST' });
      setText('ops-update-note', result.updated
        ? `diperbarui ${result.before} → ${result.after}. Restart panel untuk memakai kode baru.`
        : 'sudah versi terbaru.');
      await loadOps();
    } catch (err) {
      setText('ops-update-note', err.message);
    }
  });

  showView(location.hash.slice(1) || 'ringkasan');

  const tick = async () => {
    if (state.view !== 'ringkasan') return;
    try {
      await loadStatus();
    } catch (err) {
      if (err.status === 401) location.replace('/login.html');
    }
  };

  await tick();
  state.timer = setInterval(tick, 5000);
}

if (document.getElementById('login-form')) setupLogin();
if (document.querySelector('.shell')) setupDashboard();
