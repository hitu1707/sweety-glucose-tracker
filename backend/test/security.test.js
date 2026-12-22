import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { readDatabaseConfig, readServerConfig } from '../src/config.js';

const frontendOrigin = 'https://sweety.example.test';

async function startApp(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

test('production requires database credentials and an HTTPS frontend origin', () => {
  assert.throws(() => readDatabaseConfig({}), /Set DATABASE_URL/);
  assert.throws(() => readServerConfig({}), /Set APP_ORIGIN/);
  assert.throws(() => readServerConfig({ APP_ORIGIN: 'http://sweety.example.test' }), /Set APP_ORIGIN/);
  assert.throws(() => readServerConfig({ APP_ORIGIN: frontendOrigin, TRUSTED_PROXIES: '0.0.0.0/0' }), /TRUSTED_PROXIES/);
  assert.equal(readServerConfig({ APP_ORIGIN: frontendOrigin }).port, 3000);

  const databaseUrl = new URL(['postgres:', '', 'db.example.test', 'sweety'].join('/'));
  databaseUrl.username = 'test-role';
  assert.throws(() => readDatabaseConfig({ DATABASE_URL: databaseUrl.href }), /password/);
  databaseUrl.password = randomUUID();
  databaseUrl.searchParams.set('sslmode', 'disable');
  assert.throws(() => readDatabaseConfig({ DATABASE_URL: databaseUrl.href }), /connection overrides/);
  databaseUrl.searchParams.set('sslmode', 'require');
  const options = readDatabaseConfig({ DATABASE_URL: databaseUrl.href });
  assert.deepEqual(options.ssl, { rejectUnauthorized: true, minVersion: 'TLSv1.2' });
  assert.equal(new URL(options.connectionString).searchParams.has('sslmode'), false);
});

test('security headers and correlation IDs are present on successful and rejected requests', async (t) => {
  const base = await startApp(t, { db: {}, appOrigin: frontendOrigin });
  const preflight = await fetch(`${base}/api/auth/login`, { method: 'OPTIONS', headers: { Origin: frontendOrigin } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), frontendOrigin);
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');

  const denied = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { Origin: 'https://other.example.test' },
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  const correlationId = denied.headers.get('x-correlation-id');
  assert.match(correlationId, /^[\da-f-]{36}$/);
  assert.deepEqual(await denied.json(), { error: 'Request origin is not allowed.', correlationId });

  const missingOrigin = await fetch(`${base}/api/auth/login`, { method: 'POST' });
  assert.equal(missingOrigin.status, 403);

  const missing = await fetch(`${base}/missing`);
  assert.equal(missing.status, 404);
  for (const response of [preflight, denied, missing]) {
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000');
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'(?:;|$)/);
  }
  assert.notEqual(missing.headers.get('x-correlation-id'), correlationId);
});

test('login permits five attempts per IP and has a separate limit from signup', async (t) => {
  const base = await startApp(t, { db: {}, trustedProxies: ['127.0.0.1'] });
  const headers = { 'Content-Type': 'application/json', Origin: base, 'X-Forwarded-For': '192.0.2.10' };
  const options = { method: 'POST', headers, body: '{}' };
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await fetch(`${base}/api/auth/login`, options)).status, 401);
  }
  const limited = await fetch(`${base}/api/auth/login`, options);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await limited.json()).correlationId, limited.headers.get('x-correlation-id'));

  assert.equal((await fetch(`${base}/api/auth/register`, options)).status, 400);
  assert.equal((await fetch(`${base}/api/auth/login`, {
    ...options, headers: { ...headers, 'X-Forwarded-For': '192.0.2.11' },
  })).status, 401);
});

test('failed logins share a limit for the normalized account across client IPs', async (t) => {
  const db = { async query() { return { rows: [] }; } };
  const base = await startApp(t, { db, trustedProxies: ['127.0.0.1'] });
  const password = randomUUID();

  for (let attempt = 0; attempt < 11; attempt++) {
    const response = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base, 'X-Forwarded-For': `192.0.2.${attempt + 1}` },
      body: JSON.stringify({ email: attempt % 2 ? ' TEST@example.test ' : 'test@example.test', password }),
    });
    assert.equal(response.status, attempt === 10 ? 429 : 401);
  }
});

test('unexpected errors return a generic reply and log only safe details with its correlation ID', async (t) => {
  const marker = randomUUID();
  const db = { async query() { throw Object.assign(new Error(`Database detail ${marker}`), { code: 'XX000' }); } };
  const logger = t.mock.method(console, 'error', () => {});
  const base = await startApp(t, { db });
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ email: 'test@example.test', password: marker }),
  });
  assert.equal(response.status, 500);
  const correlationId = response.headers.get('x-correlation-id');
  assert.deepEqual(await response.json(), { error: 'Something went wrong. Please try again.', correlationId });
  const log = logger.mock.calls[0].arguments[0];
  assert.ok(!log.includes(marker));
  assert.equal(JSON.parse(log).correlationId, correlationId);
  assert.equal(JSON.parse(log).code, 'XX000');
});
