import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { createAuthController } from './controllers/auth-controller.js';
import { createReadingController } from './controllers/reading-controller.js';
import { createAuthRepository } from './repositories/auth-repository.js';
import { createReadingRepository } from './repositories/reading-repository.js';
import { createAuthService } from './services/auth-service.js';
import { createReadingService } from './services/reading-service.js';
import { ServiceError } from './services/service-error.js';

const serviceStatus = {
  invalid_input: 400,
  unauthorized: 401,
  not_found: 404,
  conflict: 409,
};

export function createApp({ db, secureCookies = false, clock = () => new Date() }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: secureCookies ? [] : null } },
    strictTransportSecurity: secureCookies ? undefined : false,
  }));

  const auth = createAuthService(createAuthRepository(db));
  const readings = createReadingService(createReadingRepository(db), clock);
  const authController = createAuthController(auth, secureCookies);

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // HTML forms from other origins cannot submit JSON or make PATCH/DELETE requests.
    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      return res.status(415).json({ error: 'Send this request as JSON.' });
    }
    next();
  });
  api.use(express.json({ limit: '16kb' }), cookieParser());
  api.use('/auth', authController.router);
  api.use(authController.requireUser, createReadingController(readings));
  api.use((req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
  app.use('/api', api);
  app.use(express.static(fileURLToPath(new URL('../../frontend/dist/', import.meta.url))));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ServiceError) {
      return res.status(serviceStatus[error.code]).json({ error: error.message, field: error.field });
    }
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (error.status === 400) return res.status(400).json({ error: 'Invalid request.' });
    console.error('Request failed.', error.code ?? error.name);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
