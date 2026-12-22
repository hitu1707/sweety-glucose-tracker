import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';

const sessionCookie = 'sweety_session';

export function createAuthController(auth, secureCookies) {
  const router = Router();
  const cookieOptions = { httpOnly: true, secure: secureCookies, sameSite: 'strict', path: '/api' };
  const limitCredentials = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please try again in 15 minutes.' },
  });

  async function requireUser(req, res, next) {
    req.user = await auth.getSessionUser(req.cookies[sessionCookie]);
    next();
  }

  router.post('/register', limitCredentials, async (req, res) => {
    const user = await auth.register(req.body);
    res.status(201).json({ user });
  });

  router.post('/login', limitCredentials, async (req, res) => {
    const { user, token, expiresInSeconds } = await auth.login(req.body, req.cookies[sessionCookie]);
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: expiresInSeconds * 1000 });
    res.json({ user });
  });

  router.post('/logout', async (req, res) => {
    await auth.logout(req.cookies[sessionCookie]);
    res.clearCookie(sessionCookie, cookieOptions).status(204).end();
  });

  router.get('/me', requireUser, (req, res) => res.json({ user: req.user }));
  return { router, requireUser };
}
