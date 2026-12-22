import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError } from './http-error.js';

const sessionCookie = 'sweety_session';
const sessionSeconds = 7 * 24 * 60 * 60;
const bcryptCost = 10;
const dummyHash = bcrypt.hash('unused password for missing accounts', bcryptCost);

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function readSessionToken(req) {
  const token = req.cookies[sessionCookie];
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function credentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  return { email, password };
}

export function authRoutes(db, secureCookies) {
  const router = Router();
  const cookieOptions = { httpOnly: true, secure: secureCookies, sameSite: 'strict', path: '/api' };
  const limitCredentials = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please try again in 15 minutes.' },
  });

  router.post('/register', limitCredentials, async (req, res) => {
    const { email, password } = credentials(req.body);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

    if (!name || name.length > 100 || name.includes('\0')) {
      throw new HttpError(400, 'Enter a name between 1 and 100 characters.', 'name');
    }
    if (email.length > 254 || !/^[^\s@\0]+@[^\s@\0]+\.[^\s@\0]+$/.test(email)) {
      throw new HttpError(400, 'Enter a valid email address.', 'email');
    }
    if ([...password].length < 8 || Buffer.byteLength(password) > 72 || password.includes('\0')) {
      throw new HttpError(400, 'Use at least 8 characters and at most 72 bytes for your password.', 'password');
    }

    const passwordHash = await bcrypt.hash(password, bcryptCost);
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id, name, email`,
      [name, email, passwordHash],
    );
    if (!rows.length) throw new HttpError(409, 'An account already uses this email.', 'email');
    res.status(201).json({ user: rows[0] });
  });

  router.post('/login', limitCredentials, async (req, res) => {
    const { email, password } = credentials(req.body);
    const invalidLogin = new HttpError(401, 'Email or password is incorrect.');
    if (!email || email.length > 254 || email.includes('\0') || !password ||
        Buffer.byteLength(password) > 72 || password.includes('\0')) {
      throw invalidLogin;
    }

    const { rows: [account] } = await db.query(
      'SELECT id, name, email, password_hash FROM users WHERE email = $1',
      [email],
    );
    const valid = await bcrypt.compare(password, account?.password_hash ?? await dummyHash);
    if (!account || !valid) throw invalidLogin;

    const token = randomBytes(32).toString('base64url');
    const previousToken = readSessionToken(req);
    await db.query(
      `WITH cleared AS (
         DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $4
       )
       INSERT INTO sessions (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() + $3::integer * interval '1 second')`,
      [tokenHash(token), account.id, sessionSeconds, previousToken && tokenHash(previousToken)],
    );
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: sessionSeconds * 1000 });
    res.json({ user: { id: account.id, name: account.name, email: account.email } });
  });

  router.post('/logout', async (req, res) => {
    const token = readSessionToken(req);
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
    res.clearCookie(sessionCookie, cookieOptions).status(204).end();
  });

  router.get('/me', requireUser(db), (req, res) => res.json({ user: req.user }));
  return router;
}

export function requireUser(db) {
  return async (req, res, next) => {
    const token = readSessionToken(req);
    const signInRequired = new HttpError(401, 'Please log in to continue.');
    if (!token) throw signInRequired;

    const { rows: [user] } = await db.query(
      `SELECT users.id, users.name, users.email
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`,
      [tokenHash(token)],
    );
    if (!user) throw signInRequired;
    req.user = user;
    next();
  };
}
