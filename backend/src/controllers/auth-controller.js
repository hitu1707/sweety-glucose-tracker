import { createHmac, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { sendError } from '../http-errors.js';
import { isValidEmail, normalizeEmail } from '../services/credentials.js';

const sessionCookie = '__Host-sweety_session';

function ipBucket(req) {
  return `ip:${ipKeyGenerator(req.ip ?? 'unknown')}`;
}

function loginBucket(req) {
  const email = normalizeEmail(req.body?.email);
  return isValidEmail(email) ? `login:${email}` : ipBucket(req);
}

export function createAuthController(auth) {
  const router = Router();
  const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };
  const rateLimitKey = randomBytes(32);
  function credentialLimit(limit, windowMs, { bucket = ipBucket, failedOnly = false } = {}) {
    return rateLimit({
      windowMs,
      limit,
      keyGenerator: (req) => createHmac('sha256', rateLimitKey)
        .update(bucket(req)).digest('hex'),
      skipSuccessfulRequests: failedOnly,
      logger: {
        error: () => console.error('Authentication rate limiter error.'),
        warn: () => console.warn('Authentication rate limiter warning.'),
      },
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (req, res) => sendError(req, res, 429, 'Too many attempts. Please try again later.'),
    });
  }

  const limitLogin = credentialLimit(5, 60_000);
  const limitAccountChanges = credentialLimit(30, 15 * 60_000);
  const limitSessionRequests = credentialLimit(60, 60_000);
  const limitLoginAccount = credentialLimit(10, 15 * 60_000, { bucket: loginBucket, failedOnly: true });
  const limitDeletionAccount = credentialLimit(10, 15 * 60_000, {
    bucket: (req) => `delete:${req.user.id}`,
    failedOnly: true,
  });

  async function requireUser(req, res, next) {
    req.user = await auth.getSessionUser(req.cookies[sessionCookie]);
    next();
  }

  router.post('/register', limitAccountChanges, async (req, res) => {
    await auth.register(req.body);
    res.status(204).end();
  });

  router.post('/login', limitLogin, limitLoginAccount, async (req, res) => {
    const { user, token, expiresInSeconds } = await auth.login(req.body, req.cookies[sessionCookie]);
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: expiresInSeconds * 1000 });
    res.json({ user: { name: user.name } });
  });

  router.post('/logout', limitSessionRequests, async (req, res) => {
    await auth.logout(req.cookies[sessionCookie]);
    res.clearCookie(sessionCookie, cookieOptions).status(204).end();
  });

  router.get('/me', limitSessionRequests, requireUser, (req, res) => res.json({ user: { name: req.user.name } }));

  router.delete('/me', limitAccountChanges, requireUser, limitDeletionAccount, async (req, res) => {
    if (!req.is('application/json')) return sendError(req, res, 415, 'Send this request as JSON.');
    await auth.deleteAccount(req.user.id, req.body?.password);
    res.clearCookie(sessionCookie, cookieOptions).status(204).end();
  });
  return { router, requireUser };
}
