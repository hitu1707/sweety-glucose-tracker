import { sendError } from './http-errors.js';

const readMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

export function restrictOrigin(appOrigin) {
  return (req, res, next) => {
    res.vary('Origin');
    const origin = req.get('Origin');
    if (!origin) {
      if (readMethods.has(req.method)) return next();
      return sendError(req, res, 403, 'Request origin is required.');
    }

    const sameOrigin = `${req.protocol}://${req.get('Host')}`;
    if (origin !== (appOrigin ?? sameOrigin)) {
      return sendError(req, res, 403, 'Request origin is not allowed.');
    }

    if (appOrigin) {
      res.set('Access-Control-Allow-Origin', appOrigin);
      res.set('Access-Control-Allow-Credentials', 'true');
      res.set('Access-Control-Expose-Headers', 'X-Correlation-ID');
      if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, DELETE');
        res.set('Access-Control-Allow-Headers', 'Content-Type, X-Time-Zone');
        return res.status(204).end();
      }
    }

    next();
  };
}
