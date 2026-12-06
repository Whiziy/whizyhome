import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildServer } from '../server.js';

function tempConfig() {
  return { home: fs.mkdtempSync(path.join(os.tmpdir(), 'whizy-')), port: 0, host: '127.0.0.1' };
}

async function login(app, ip = '10.0.0.1') {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'admin', password: 'admin123' },
    remoteAddress: ip,
  });
  const cookies = res.cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
  return { res, body: res.json(), cookies };
}

test('health endpoint responds', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const res = await app.inject({ method: 'GET', url: '/api/health' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true });
});

test('login with default credentials returns csrf and flags password change', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const { res, body } = await login(app);
  assert.equal(res.statusCode, 200);
  assert.equal(body.ok, true);
  assert.equal(body.mustChangePassword, true);
  assert.ok(body.csrf.length > 20);
});

test('login with wrong password returns 401', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'admin', password: 'salah' },
    remoteAddress: '10.0.0.2',
  });
  assert.equal(res.statusCode, 401);
});

test('status requires a session', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const res = await app.inject({ method: 'GET', url: '/api/status' });
  assert.equal(res.statusCode, 401);
});

test('status works with the session cookie', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const { cookies } = await login(app, '10.0.0.3');
  const res = await app.inject({ method: 'GET', url: '/api/status', headers: { cookie: cookies } });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.ok(body.memory.total > 0);
  assert.ok(Array.isArray(body.ips));
});

test('password change without csrf header is rejected', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const { cookies } = await login(app, '10.0.0.4');
  const res = await app.inject({
    method: 'POST',
    url: '/api/password',
    headers: { cookie: cookies },
    payload: { current: 'admin123', next: 'rahasia123' },
  });
  assert.equal(res.statusCode, 403);
});

test('password change with csrf works and clears the must-change flag', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const { cookies, body } = await login(app, '10.0.0.5');
  const change = await app.inject({
    method: 'POST',
    url: '/api/password',
    headers: { cookie: cookies, 'x-csrf': body.csrf },
    payload: { current: 'admin123', next: 'rahasia123' },
  });
  assert.equal(change.statusCode, 200);

  const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: cookies } });
  assert.equal(me.json().mustChangePassword, false);

  const relogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'admin', password: 'rahasia123' },
    remoteAddress: '10.0.0.6',
  });
  assert.equal(relogin.statusCode, 200);
});

test('five failed logins from one ip return 429', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username: 'admin', password: 'salah' },
      remoteAddress: '10.9.9.9',
    });
    assert.equal(res.statusCode, 401);
  }
  const blocked = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { username: 'admin', password: 'salah' },
    remoteAddress: '10.9.9.9',
  });
  assert.equal(blocked.statusCode, 429);
});

test('unknown static paths return 404', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const res = await app.inject({ method: 'GET', url: '/..%2fsecret.txt' });
  assert.equal(res.statusCode, 404);
});

test('static files are not cached by the browser', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const page = await app.inject({ method: 'GET', url: '/' });
  assert.equal(page.statusCode, 200);
  assert.equal(page.headers['cache-control'], 'no-store');
  const script = await app.inject({ method: 'GET', url: '/app.js' });
  assert.equal(script.statusCode, 200);
  assert.equal(script.headers['cache-control'], 'no-cache');
});

test('status payload reports the panel version', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const { cookies, body } = await login(app, '10.0.0.44');
  const res = await app.inject({
    method: 'GET',
    url: '/api/status',
    headers: { cookie: cookies, 'x-csrf': body.csrf },
  });
  assert.equal(res.statusCode, 200);
  assert.match(res.json().version, /^\d+\.\d+\.\d+$/);
});

test('uninstall endpoint refuses a name that is only a path', async (t) => {
  const app = buildServer(tempConfig());
  t.after(() => app.close());
  const { cookies, body } = await login(app, '10.0.0.55');
  const bad = await app.inject({
    method: 'POST',
    url: '/api/apps/..%2F..%2Fetc/uninstall',
    headers: { cookie: cookies, 'x-csrf': body.csrf },
  });
  assert.equal(bad.statusCode, 400);

  const missing = await app.inject({
    method: 'POST',
    url: '/api/apps/tidak-ada/uninstall',
    headers: { cookie: cookies, 'x-csrf': body.csrf },
  });
  assert.equal(missing.statusCode, 400);
});
