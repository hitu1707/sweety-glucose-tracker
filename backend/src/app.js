import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { createAuthController } from './controllers/auth-controller.js';
import { createReadingController } from './controllers/reading-controller.js';
import { logFailure, sendError } from './http-errors.js';
import { restrictOrigin } from './origin.js';
import { createRequestLimit } from './rate-limits.js';
import { createAuthRepository } from './repositories/auth-repository.js';
import { createReadingRepository } from './repositories/reading-repository.js';
import { createAuthService } from './services/auth-service.js';
import { createReadingService } from './services/reading-service.js';
import { ServiceError } from './services/service-error.js';

const serviceStatus = {
  invalid_input: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
};

const builtFrontend = fileURLToPath(new URL('../../frontend/dist/', import.meta.url));

export function createApp({ db, appOrigin, trustedProxies = [], clock = () => new Date(), frontendDir = builtFrontend }) {
  const app = express();
  app.set('env', process.env.NODE_ENV || 'production');
  app.disable('x-powered-by');
  if (trustedProxies.length) app.set('trust proxy', trustedProxies);
  app.use((req, res, next) => {
    req.correlationId = randomUUID();
    res.set('X-Correlation-ID', req.correlationId);
    next();
  });
  app.use(helmet({
    xContentTypeOptions: true,
    xFrameOptions: { action: 'deny' },
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: false },
    contentSecurityPolicy: {
      directives: { scriptSrc: ["'self'"], frameAncestors: ["'none'"], upgradeInsecureRequests: null },
    },
  }));

  const auth = createAuthService(createAuthRepository(db));
  const readings = createReadingService(createReadingRepository(db), clock);
  const authController = createAuthController(auth);

  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(restrictOrigin(appOrigin));
  api.use(createRequestLimit(240, 60_000));
  api.use((req, res, next) => {
    // HTML forms from other origins cannot submit JSON or make PATCH/DELETE requests.
    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json')) {
      return sendError(req, res, 415, 'Send this request as JSON.');
    }
    next();
  });
  api.use(express.json({ limit: '16kb', inflate: false }), cookieParser());
  api.use('/auth', authController.router);
  api.use(authController.requireUser, createRequestLimit(60, 60_000, { bucket: (req) => `account:${req.user.id}` }),
    createReadingController(readings));
  api.use((req, res) => sendError(req, res, 404, 'Endpoint not found.'));
  app.use('/api', api);
  app.get(['/', '/index.html'], (req, res) => res.sendFile('index.html', { root: frontendDir }));
  app.use('/assets', express.static(join(frontendDir, 'assets'), { dotfiles: 'ignore', index: false, redirect: false }));
  app.use((req, res) => sendError(req, res, 404, 'Page not found.'));

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      logFailure('response_interrupted', error, req);
      return res.destroy();
    }
    if (error instanceof ServiceError) {
      return sendError(req, res, serviceStatus[error.code], error.message, error.field);
    }
    if (error.type === 'entity.parse.failed') return sendError(req, res, 400, 'Invalid JSON.');
    if (error.type === 'entity.too.large') return sendError(req, res, 413, 'Request is too large.');
    if (error.status === 400) return sendError(req, res, 400, 'Invalid request.');
    if (error.status === 404) return sendError(req, res, 404, 'Page not found.');
    if (error.status === 415) return sendError(req, res, 415, 'Unsupported request format.');
    logFailure('request_failed', error, req);
    if (error.code === '57014') return sendError(req, res, 503, 'Service is busy. Please try again.');
    return sendError(req, res, 500, 'Something went wrong. Please try again.');
  });
  return app;
}
