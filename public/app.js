const state = { csrf: null, timer: null };

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['content-type'] = 'application/json';
  if (state.csrf && options.method && options.method !== 'GET') headers['x-csrf'] = state.csrf;

  const res = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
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

function setupLogin() {
  const form = document.getElementById('login-form');
  const error = document.getElementById('login-error');
  const submit = document.getElementById('login-submit');

  api('/api/auth/me').then(() => {
    location.replace('/');
  }).catch(() => {});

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

async function loadStatus() {
  const data = await api('/api/status');

  document.getElementById('mem-value').textContent = `${bytes(data.memory.used)} / ${bytes(data.memory.total)}`;
  document.getElementById('mem-meter').style.width = `${percent(data.memory.used, data.memory.total)}%`;
  document.getElementById('disk-value').textContent = `${bytes(data.disk.used)} / ${bytes(data.disk.total)}`;
  document.getElementById('disk-meter').style.width = `${percent(data.disk.used, data.disk.total)}%`;
  document.getElementById('cpu-value').textContent = `${data.cpuPercent}%`;
  document.getElementById('cpu-meter').style.width = `${data.cpuPercent}%`;
  document.getElementById('uptime-value').textContent = duration(data.uptime);

  document.getElementById('host-line').textContent = `${data.hostname} · ${data.platform}/${data.arch}`;
  document.getElementById('sys-host').textContent = data.hostname;
  document.getElementById('sys-platform').textContent = `${data.platform} ${data.arch}`;
  document.getElementById('sys-ip').textContent = data.ips.length ? data.ips.join(', ') : 'tidak ada';
  document.getElementById('sys-battery').textContent = data.battery === null ? 'tidak tersedia' : `${data.battery}%`;
  document.getElementById('sys-node').textContent = data.node;
  document.getElementById('refresh-note').textContent = `diperbarui ${new Date().toLocaleTimeString('id-ID')}`;
}

async function setupDashboard() {
  let me;
  try {
    me = await api('/api/auth/me');
  } catch {
    location.replace('/login.html');
    return;
  }

  state.csrf = me.csrf;
  document.getElementById('foot-user').textContent = me.username;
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

  const tick = async () => {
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
if (document.getElementById('system-rows')) setupDashboard();
