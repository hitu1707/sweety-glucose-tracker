import { createHmac, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

const sessionCookie = 'sweety_session';

export function createAuthController(auth) {
  const router = Router();
  const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/api' };
  const rateLimitKey = randomBytes(32);
  const limitCredentials = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    keyGenerator: (req) => createHmac('sha256', rateLimitKey)
      .update(ipKeyGenerator(req.ip ?? 'unknown')).digest('hex'),
    logger: {
      error: () => console.error('Authentication rate limiter error.'),
      warn: () => console.warn('Authentication rate limiter warning.'),
    },
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please try again in 15 minutes.' },
  });

  async function requireUser(req, res, next) {
    req.user = await auth.getSessionUser(req.cookies[sessionCookie]);
    next();
  }

  router.post('/register', limitCredentials, async (req, res) => {
    await auth.register(req.body);
    res.status(204).end();
  });

  router.post('/login', limitCredentials, async (req, res) => {
    const { user, token, expiresInSeconds } = await auth.login(req.body, req.cookies[sessionCookie]);
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: expiresInSeconds * 1000 });
    res.json({ user: { name: user.name } });
  });

  router.post('/logout', async (req, res) => {
    await auth.logout(req.cookies[sessionCookie]);
    res.clearCookie(sessionCookie, cookieOptions).status(204).end();
  });

  router.get('/me', requireUser, (req, res) => res.json({ user: { name: req.user.name } }));

  router.delete('/me', requireUser, limitCredentials, async (req, res) => {
    if (!req.is('application/json')) return res.status(415).json({ error: 'Send this request as JSON.' });
    await auth.deleteAccount(req.user.id, req.body?.password);
    res.clearCookie(sessionCookie, cookieOptions).status(204).end();
  });
  return { router, requireUser };
}
