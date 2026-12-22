import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { after, before, beforeEach, test } from 'node:test';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { createApp } from '../src/app.js';

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString) throw new Error('Set TEST_DATABASE_URL to run the PostgreSQL integration tests.');

const schema = `sweety_test_${randomUUID().replaceAll('-', '')}`;
const admin = new pg.Pool({ connectionString });
const db = new pg.Pool({ connectionString, options: `-c search_path=${schema}` });
const password = randomBytes(24).toString('base64url');
let server;
let baseUrl;
let alex;
let sam;

async function request(method, path, { body, cookie, timeZone = 'UTC' } = {}) {
  const headers = { 'X-Time-Zone': timeZone };
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.Origin = baseUrl;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    json: response.status === 204 ? undefined : await response.json(),
    setCookie: response.headers.get('set-cookie'),
    correlationId: response.headers.get('x-correlation-id'),
    rateLimitPolicy: response.headers.get('ratelimit-policy'),
  };
}

async function makeAccount(name, email) {
  const registration = await request('POST', '/auth/register', { body: { name, email, password } });
  assert.equal(registration.status, 204);
  assert.equal(registration.json, undefined);
  assert.match(registration.rateLimitPolicy, /^10;w=3600$/);
  const response = await request('POST', '/auth/login', { body: { email, password } });
  assert.equal(response.status, 200);
  return response.setCookie.split(';')[0];
}

function add(cookie, date, slot, value) {
  return request('POST', '/readings', { cookie, body: { date, slot, value } });
}

function report(cookie, period, date = '2026-10-15') {
  return request('GET', `/reports?period=${period}&date=${date}`, { cookie });
}

async function startApp() {
  const app = createApp({ db, clock: () => new Date('2026-10-15T23:30:00Z') });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
}

before(async () => {
  await admin.query(`CREATE SCHEMA ${schema}`);
  await db.query(await readFile(new URL('../src/schema.sql', import.meta.url), 'utf8'));
  const { rows: [initial] } = await db.query('SELECT count(*)::integer AS users FROM users');
  assert.equal(initial.users, 0);
  await startApp();
  alex = await makeAccount('Alex Rao', 'Alex@example.com');
  sam = await makeAccount('Sam Chen', 'sam@example.com');
});

beforeEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  await startApp();
  await db.query('DELETE FROM readings');
});

after(async () => {
  try {
    if (server) await new Promise((resolve) => server.close(resolve));
    await db.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  } finally {
    await admin.end();
  }
});

test('registration hashes the password, login normalizes email, and logout revokes the session', async () => {
  const { rows: [account] } = await db.query(
    'SELECT id, name, email, password_hash FROM users WHERE name = $1',
    ['Alex Rao'],
  );
  assert.equal(account.email, 'alex@example.com');
  assert.notEqual(account.password_hash, password);
  assert.ok(await bcrypt.compare(password, account.password_hash));

  const duplicate = await request('POST', '/auth/register', {
    body: { name: 'Another Alex', email: ' ALEX@example.com ', password },
  });
  assert.equal(duplicate.status, 204);
  assert.equal(duplicate.json, undefined);
  assert.equal((await request('POST', '/auth/login', { body: { email: account.email, password: randomUUID() } })).status, 401);
  const login = await request('POST', '/auth/login', { body: { email: ' ALEX@example.com ', password } });
  assert.equal(login.status, 200);
  assert.deepEqual(login.json, { user: { name: account.name } });
  assert.match(login.setCookie, /^__Host-sweety_session=v2\./);
  assert.match(login.setCookie, /; Path=\/;/);
  assert.doesNotMatch(login.setCookie, /; Domain=/i);
  assert.match(login.setCookie, /HttpOnly/);
  assert.match(login.setCookie, /SameSite=Strict/);
  assert.match(login.setCookie, /; Secure(?:;|$)/);

  const firstCookie = login.setCookie.split(';')[0];
  const renewed = await request('POST', '/auth/login', { cookie: firstCookie, body: { email: account.email, password } });
  assert.equal(renewed.status, 200);
  assert.equal((await request('GET', '/auth/me', { cookie: firstCookie })).status, 401);

  const cookie = renewed.setCookie.split(';')[0];
  assert.deepEqual((await request('GET', '/auth/me', { cookie })).json, { user: { name: account.name } });
  assert.equal((await request('POST', '/auth/logout', { cookie, body: {} })).status, 204);
  assert.equal((await request('GET', '/auth/me', { cookie })).status, 401);
});

test('reading validation covers missing values, integer bounds, slots, and local dates', async () => {
  const cases = [
    ['', 'Please enter a glucose value.'],
    [39, 'Enter a whole number between 40 and 600 mg/dl.'],
    [601, 'Enter a whole number between 40 and 600 mg/dl.'],
    [112.5, 'Enter a whole number between 40 and 600 mg/dl.'],
    ['1e2', 'Enter a whole number between 40 and 600 mg/dl.'],
  ];
  for (const [value, message] of cases) {
    const result = await add(alex, '2026-10-15', 1, value);
    assert.equal(result.status, 400);
    assert.deepEqual(result.json, { error: message, field: 'value', correlationId: result.correlationId });
  }

  assert.equal((await add(alex, '2026-10-15', 5, 100)).json.field, 'slot');
  assert.equal((await add(alex, '2026-02-29', 1, 100)).json.error, 'Choose a valid date.');
  assert.equal((await add(alex, '2026-10-16', 1, 100)).json.error, 'Date cannot be in the future.');
  const localToday = await request('POST', '/readings', {
    cookie: alex, body: { date: '2026-10-16', slot: 1, value: 40 }, timeZone: 'Asia/Kolkata',
  });
  assert.equal(localToday.status, 201);
  assert.equal((await add(alex, '2026-10-15', 2, '600')).json.reading.value, 600);
  assert.equal((await report(alex, 'daily', '2026-10-16')).status, 400);
});

test('concurrent duplicate posts create one row and a full day rejects a fifth reading', async () => {
  const date = '2026-10-15';
  const attempts = await Promise.all([add(alex, date, 3, 100), add(alex, date, 3, 130)]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [201, 409]);
  assert.equal(attempts.find(({ status }) => status === 409).json.error,
    'You already have an After lunch reading for this date.');
  for (const slot of [1, 2, 4]) assert.equal((await add(alex, date, slot, 105)).status, 201);

  const fifth = await add(alex, date, 1, 110);
  assert.equal(fifth.status, 409);
  assert.equal(fifth.json.error, 'You can add only 4 readings per day.');
  const daily = await report(alex, 'daily');
  assert.deepEqual(daily.json.readings.map(({ slot }) => slot), [1, 2, 3, 4]);

  const id = daily.json.readings[0].id;
  const body = { date, slot: 1, value: 140 };
  const updated = await request('PATCH', `/readings/${id}`, { cookie: alex, body });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.reading.value, 140);
  const other = (await add(alex, '2026-10-14', 1, 100)).json.reading;
  const moved = await request('PATCH', `/readings/${other.id}`, { cookie: alex, body });
  assert.equal(moved.status, 409);
  assert.equal(moved.json.error, 'You can add only 4 readings per day.');
  assert.equal((await report(alex, 'daily', '2026-10-14')).json.readings[0].id, other.id);
});

test('reading edits, deletes and reports stay scoped to the signed-in user', async () => {
  const date = '2026-10-15';
  assert.equal((await report(undefined, 'daily')).status, 401);
  const { rows: [{ id: samId }] } = await db.query('SELECT id FROM users WHERE email = $1', ['sam@example.com']);
  const { json: { reading } } = await request('POST', '/readings', {
    cookie: alex, body: { date, slot: 1, value: 123, userId: samId },
  });
  assert.match(reading.id, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/);
  assert.deepEqual(reading, { id: reading.id, date, slot: 1, value: 123 });
  assert.equal((await add(sam, date, 1, 80)).status, 201);

  const path = `/readings/${reading.id}`;
  const changes = { date: '2026-10-14', slot: 2, value: 125 };
  const { rows: [{ id: internalId }] } = await db.query('SELECT id FROM readings WHERE public_id = $1', [reading.id]);
  assert.equal((await request('PATCH', `/readings/${internalId}`, { cookie: alex, body: changes })).status, 404);
  assert.equal((await request('PATCH', path, { cookie: sam, body: changes })).status, 404);
  assert.equal((await request('DELETE', path, { cookie: sam })).status, 404);
  assert.deepEqual((await report(sam, 'daily')).json.readings.map(({ value }) => value), [80]);
  const scoped = await request('GET', `/reports?date=${date}&userId=${samId}`, { cookie: alex });
  assert.deepEqual(scoped.json.readings, [reading]);
  assert.match(scoped.rateLimitPolicy, /^60;w=60$/);
  assert.deepEqual((await report(sam, 'month-to-date')).json.stats, { count: 1, highest: 80, lowest: 80, average: 80 });
  assert.deepEqual((await request('PATCH', path, { cookie: alex, body: changes })).json.reading, { id: reading.id, ...changes });
  assert.equal((await report(alex, 'daily')).json.stats.count, 0);
  assert.equal((await report(alex, 'daily', changes.date)).json.stats.count, 1);
  assert.equal((await request('DELETE', path, { cookie: alex })).status, 204);
  assert.deepEqual((await report(alex, 'daily', changes.date)).json.stats, { count: 0, highest: null, lowest: null, average: null });
});

test('date ranges are inclusive and averages round to one decimal', async () => {
  for (const [date, slot, value] of [
    ['2026-08-31', 2, 550], ['2026-09-01', 1, 99], ['2026-09-30', 2, 134],
    ['2026-10-01', 3, 100], ['2026-10-14', 1, 101], ['2026-10-15', 2, 103],
  ]) {
    assert.equal((await add(alex, date, slot, value)).status, 201);
  }

  const daily = (await report(alex, 'daily')).json;
  assert.deepEqual(daily.range, { start: '2026-10-15', end: '2026-10-15' });
  assert.deepEqual(daily.stats, { count: 1, highest: 103, lowest: 103, average: 103 });
  assert.equal(daily.readings[0].slot, 2);

  const toDate = (await report(alex, 'month-to-date')).json;
  assert.deepEqual(toDate.range, { start: '2026-10-01', end: '2026-10-15' });
  assert.deepEqual(toDate.stats, { count: 3, highest: 103, lowest: 100, average: 101.3 });
  assert.equal(toDate.readings, undefined);
  assert.equal((await report(alex, 'month-to-date', '2026-10-14')).json.stats.count, 2);

  const monthly = (await report(alex, 'monthly')).json;
  assert.deepEqual(monthly.range, { start: '2026-09-01', end: '2026-09-30' });
  assert.deepEqual(monthly.stats, { count: 2, highest: 134, lowest: 99, average: 116.5 });
  assert.deepEqual((await report(alex, 'monthly', '2026-01-01')).json.range, { start: '2025-12-01', end: '2025-12-31' });
  assert.deepEqual((await report(alex, 'monthly', '2024-03-05')).json.range, { start: '2024-02-01', end: '2024-02-29' });
});

test('password-confirmed account deletion removes only that account, its readings, and all its sessions', async () => {
  const email = `delete-${randomUUID()}@example.test`;
  const cookie = await makeAccount('Deletion test', email);
  const secondLogin = await request('POST', '/auth/login', { body: { email, password } });
  const secondCookie = secondLogin.setCookie.split(';')[0];
  const { rows: [{ id }] } = await db.query('SELECT id FROM users WHERE email = $1', [email]);
  const date = '2026-10-15';
  await add(cookie, date, 1, 110);
  await add(sam, date, 1, 91);

  assert.equal((await request('DELETE', '/auth/me', { body: { password } })).status, 401);
  const denied = await request('DELETE', '/auth/me', { cookie, body: { password: randomUUID() } });
  assert.equal(denied.status, 403);
  assert.equal((await report(cookie, 'daily')).json.stats.count, 1);

  const { rows: [{ id: otherUserId }] } = await db.query('SELECT id FROM users WHERE email = $1', ['sam@example.com']);
  const deleted = await request('DELETE', '/auth/me', { cookie, body: { password, userId: otherUserId } });
  assert.equal(deleted.status, 204);
  assert.match(deleted.setCookie, /^__Host-sweety_session=;/);
  assert.match(deleted.setCookie, /; Secure(?:;|$)/);
  assert.equal((await request('GET', '/auth/me', { cookie })).status, 401);
  assert.equal((await report(secondCookie, 'daily')).status, 401);
  assert.equal((await request('POST', '/auth/login', { body: { email, password } })).status, 401);
  assert.deepEqual((await report(sam, 'daily')).json.readings.map(({ value }) => value), [91]);

  const { rows: [remaining] } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM users WHERE id = $1) AS account,
            EXISTS (SELECT 1 FROM sessions WHERE user_id = $1) AS sessions,
            EXISTS (SELECT 1 FROM readings WHERE user_id = $1) AS readings`,
    [id],
  );
  assert.deepEqual(remaining, { account: false, sessions: false, readings: false });
});

test('the schema upgrades existing readings with stable public references', async () => {
  const migration = await readFile(new URL('../src/schema.sql', import.meta.url), 'utf8');
  await db.query('ALTER TABLE readings DROP COLUMN public_id');
  const { rows: [{ id }] } = await db.query(
    `INSERT INTO readings (user_id, reading_date, slot, value)
     SELECT id, '2026-10-15', 1, 108 FROM users WHERE email = $1 RETURNING id`,
    ['alex@example.com'],
  );

  await db.query(migration);
  const first = (await report(alex, 'daily')).json.readings[0];
  assert.notEqual(first.id, id);
  assert.equal(first.value, 108);

  await db.query(migration);
  assert.deepEqual((await report(alex, 'daily')).json.readings, [first]);
});

test('protected account and reading routes reject missing and expired sessions', async () => {
  const cookie = await makeAccount('Expiry test', `expiry-${randomUUID()}@example.test`);
  const token = cookie.slice(cookie.indexOf('=') + 1);
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const expiration = await db.query('UPDATE sessions SET expires_at = now() WHERE token_hash = $1', [tokenHash]);
  assert.equal(expiration.rowCount, 1);

  const reading = { date: '2026-10-15', slot: 1, value: 120 };
  const path = `/readings/${randomUUID()}`;
  for (const [method, route, body] of [
    ['GET', '/auth/me'], ['DELETE', '/auth/me', { password }],
    ['POST', '/readings', reading], ['PATCH', path, reading], ['DELETE', path],
    ['GET', '/reports?date=2026-10-15'],
  ]) {
    assert.equal((await request(method, route, { body })).status, 401);
    assert.equal((await request(method, route, { body, cookie })).status, 401);
  }
});
