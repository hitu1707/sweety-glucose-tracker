import { Router } from 'express';
import { sendError } from '../http-errors.js';
import { createRequestLimit, ipBucket } from '../rate-limits.js';
import { isValidEmail, normalizeEmail } from '../services/credentials.js';

const sessionCookie = '__Host-sweety_session';

function loginBucket(req) {
  const email = normalizeEmail(req.body?.email);
  return isValidEmail(email) ? `login:${email}` : ipBucket(req);
}

export function createAuthController(auth) {
  const router = Router();
  const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };
  const limitLogin = createRequestLimit(5, 60_000);
  const limitSignup = createRequestLimit(10, 60 * 60_000);
  const limitAccountChanges = createRequestLimit(30, 15 * 60_000);
  const limitSessionRequests = createRequestLimit(60, 60_000);
  const limitLoginAccount = createRequestLimit(10, 15 * 60_000, { bucket: loginBucket, failedOnly: true });
  const limitDeletionAccount = createRequestLimit(10, 15 * 60_000, {
    bucket: (req) => `delete:${req.user.id}`,
    failedOnly: true,
  });

  async function requireUser(req, res, next) {
    req.user = await auth.getSessionUser(req.cookies[sessionCookie]);
    next();
  }

  router.post('/register', limitSignup, async (req, res) => {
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
