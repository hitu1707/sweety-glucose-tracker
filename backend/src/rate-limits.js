import { createHmac, randomBytes } from 'node:crypto';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { sendError } from './http-errors.js';

export function ipBucket(req) {
  return `ip:${ipKeyGenerator(req.ip ?? 'unknown')}`;
}

export function createRequestLimit(limit, windowMs, { bucket = ipBucket, failedOnly = false } = {}) {
  const key = randomBytes(32);
  return rateLimit({
    windowMs,
    limit,
    keyGenerator: (req) => createHmac('sha256', key).update(bucket(req)).digest('hex'),
    skipSuccessfulRequests: failedOnly,
    logger: {
      error: () => console.error('Request rate limiter error.'),
      warn: () => console.warn('Request rate limiter warning.'),
    },
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => sendError(req, res, 429, 'Too many attempts. Please try again later.'),
  });
}
