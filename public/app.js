const state = { csrf: null, timer: null, view: 'ringkasan', ws: null, fileDir: '.', editing: null };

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
  setText('cpu-sub', `load ${Number(load).toFixed(2)} · ${data.arch}`);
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
  setText('battery-value', battery === null ? 'tidak tersedia' : `${battery}%`);
  setText('battery-pct', battery === null ? '—' : `${battery}%`);
  const batteryMeter = document.getElementById('battery-meter');
  if (batteryMeter) batteryMeter.style.width = battery === null ? '0%' : `${battery}%`;

  // baterai mini grid
  setText('sys-host', data.hostname);
  setText('spec-platform', data.platform || '—');
  setText('spec-load', Array.isArray(data.loadavg) ? data.loadavg.map((n) => Number(n).toFixed(2)).join(' · ') : '—');
  setText('spec-ip', data.ips.length ? data.ips.join(', ') : 'tidak ada');

  // sistem mini grid
  setText('spec-cpu-model', `${data.platform} ${data.arch}`);
  setText('sys-arch', data.arch || '—');
  setText('sys-node-2', data.node);
  setText('sys-platform-2', data.platform || '—');
  setText('sys-cores', `${data.cores || '—'} core`);
  setText('sys-uptime', duration(data.uptime));

  setText('host-line', `${data.hostname} · ${data.platform}/${data.arch}`);
  setText('refresh-note', `diperbarui ${new Date().toLocaleTimeString('id-ID')}`);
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
          'article',
          { class: 'card' },
          el(
            'div',
            { class: 'card-head' },
            el('span', { class: 'card-title' }, item.title || item.name),
            el('span', { class: `pill ${item.status === 'running' ? 'ok' : ''}` }, item.status),
          ),
          el('p', { class: 'muted' }, item.description || ''),
          el('p', { class: 'mono muted' }, `port ${item.port ?? '—'}${item.pid ? ` · pid ${item.pid}` : ''}`),
          el(
            'div',
            { class: 'toolbar' },
            el('button', { class: 'btn primary', onclick: () => appAction(item.name, 'start') }, 'Jalankan'),
            el('button', { class: 'btn', onclick: () => appAction(item.name, 'stop') }, 'Hentikan'),
            el('button', { class: 'btn ghost', onclick: () => appLogs(item.name) }, 'Log'),
          ),
          el('pre', { class: 'terminal small', id: `log-${item.name}`, hidden: 'hidden' }),
        ),
      ),
    );
  } catch (err) {
    container.replaceChildren(el('p', { class: 'error' }, err.message));
  }
}

async function appAction(name, action) {
  try {
    await api(`/api/apps/${name}/${action}`, { method: 'POST' });
    await loadApps();
  } catch (err) {
    toast(`${name}: ${err.message}`);
  }
}

async function appLogs(name) {
  const target = document.getElementById(`log-${name}`);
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
  setText('tunnel-state', data.status);
  setText('tunnel-mode', data.mode);
  setText('tunnel-url', data.url || '—');
  setText('tunnel-pid', data.pid ?? '—');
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

async function loadFiles(rel = state.fileDir) {
  const data = await api(`/api/files?path=${encodeURIComponent(rel)}`);
  state.fileDir = data.path;
  setText('file-path', data.path === '.' ? data.home : data.path);

  const body = document.querySelector('#file-table tbody');
  body.replaceChildren(
    ...data.entries.map((entry) =>
      el(
        'tr',
        {},
        el('td', {}, entry.type === 'dir'
          ? el('button', { class: 'link', onclick: () => loadFiles(joinPath(state.fileDir, entry.name)) }, entry.name)
          : entry.name),
        el('td', {}, entry.type),
        el('td', { class: 'mono' }, entry.type === 'dir' ? '—' : bytes(entry.size)),
        el('td', {}, entry.type !== 'dir'
          ? el('button', { class: 'btn ghost small', onclick: () => openFile(joinPath(state.fileDir, entry.name)) }, 'Buka')
          : ''),
      ),
    ),
  );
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
  if (state.ws && state.ws.readyState <= 1) return state.ws;
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${scheme}://${location.host}/api/terminal`);
  state.ws = ws;
  const output = document.getElementById('term-output');

  ws.addEventListener('open', () => setText('term-state', 'tersambung'));
  ws.addEventListener('close', () => setText('term-state', 'terputus'));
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
    if (state.fileDir === '.') return;
    const parts = state.fileDir.split('/');
    parts.pop();
    loadFiles(parts.length ? parts.join('/') : '.');
  });
  document.getElementById('file-save').addEventListener('click', saveFile);
  document.getElementById('file-editor-close').addEventListener('click', () => {
    document.getElementById('file-editor-panel').hidden = true;
    state.editing = null;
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
