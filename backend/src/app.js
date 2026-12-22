import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { authRoutes, requireUser } from './auth.js';
import { HttpError } from './http-error.js';
import { readingRoutes } from './readings.js';

export function createApp({ db, secureCookies = false, clock = () => new Date() }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: secureCookies ? [] : null } },
    strictTransportSecurity: secureCookies ? undefined : false,
  }));

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // HTML forms from other origins cannot submit JSON or make PATCH/DELETE requests.
    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      throw new HttpError(415, 'Send this request as JSON.');
    }
    next();
  });
  api.use(express.json({ limit: '16kb' }), cookieParser());
  api.use('/auth', authRoutes(db, secureCookies));
  api.use(requireUser(db), readingRoutes(db, clock));
  api.use((req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  app.use('/api', api);
  app.use(express.static(fileURLToPath(new URL('../../frontend/dist/', import.meta.url))));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) {
      return res.status(error.status).json({ error: error.message, field: error.field });
    }
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (error.status === 400) return res.status(400).json({ error: 'Invalid request.' });
    console.error('Request failed.', error.code ?? error.name);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
