import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { isValidEmail, isValidNewPassword, normalizeEmail } from './credentials.js';
import { ServiceError } from './service-error.js';

const sessionSeconds = 7 * 24 * 60 * 60;
const bcryptCost = 10;
const dummyHash = bcrypt.hash(randomBytes(32).toString('base64url'), bcryptCost);
const sessionVersion = 'v2.';

function sessionHash(token) {
  if (typeof token !== 'string' || !token.startsWith(sessionVersion) ||
      !/^[A-Za-z0-9_-]{43}$/.test(token.slice(sessionVersion.length))) return null;
  return createHash('sha256').update(token).digest('hex');
}

function credentials(body) {
  const email = normalizeEmail(body?.email);
  const password = typeof body?.password === 'string' ? body.password : '';
  return { email, password };
}

function isComparablePassword(password) {
  return typeof password === 'string' && password.length > 0 &&
    Buffer.byteLength(password) <= 72 && !password.includes('\0');
}

export function createAuthService(accounts) {
  return {
    async register(body) {
      const { email, password } = credentials(body);
      const name = typeof body?.name === 'string' ? body.name.trim() : '';

      if (!name || name.length > 100 || name.includes('\0')) {
        throw new ServiceError('invalid_input', 'Enter a name between 1 and 100 characters.', 'name');
      }
      if (!isValidEmail(email)) {
        throw new ServiceError('invalid_input', 'Enter a valid email address.', 'email');
      }
      if (!isValidNewPassword(password)) {
        throw new ServiceError('invalid_input', 'Use at least 8 characters and at most 72 bytes for your password.', 'password');
      }

      const passwordHash = await bcrypt.hash(password, bcryptCost);
      await accounts.insertUser({ name, email, passwordHash });
    },

    async login(body, previousToken) {
      const { email, password } = credentials(body);
      const invalidLogin = new ServiceError('unauthorized', 'Email or password is incorrect.');
      if (!email || email.length > 254 || email.includes('\0') || !isComparablePassword(password)) {
        throw invalidLogin;
      }

      const account = await accounts.findUserByEmail(email);
      const valid = await bcrypt.compare(password, account?.passwordHash ?? await dummyHash);
      if (!account || !valid) throw invalidLogin;

      const token = `${sessionVersion}${randomBytes(32).toString('base64url')}`;
      await accounts.replaceSession({
        tokenHash: sessionHash(token),
        previousTokenHash: sessionHash(previousToken),
        userId: account.id,
        expiresInSeconds: sessionSeconds,
      });
      return {
        user: { name: account.name },
        token,
        expiresInSeconds: sessionSeconds,
      };
    },

    async logout(token) {
      const hash = sessionHash(token);
      if (hash) await accounts.deleteSession(hash);
    },

    async getSessionUser(token) {
      const hash = sessionHash(token);
      const user = hash && await accounts.findSessionUser(hash);
      if (!user) throw new ServiceError('unauthorized', 'Please log in to continue.');
      return user;
    },

    async deleteAccount(userId, password) {
      if (!isComparablePassword(password)) {
        throw new ServiceError('invalid_input', 'Enter your current password.', 'password');
      }
      const passwordHash = await accounts.findPasswordHash(userId);
      if (!passwordHash) throw new ServiceError('unauthorized', 'Please log in to continue.');
      if (!await bcrypt.compare(password, passwordHash)) {
        throw new ServiceError('forbidden', 'Current password is incorrect.', 'password');
      }
      if (!await accounts.deleteUser(userId)) {
        throw new ServiceError('unauthorized', 'Please log in to continue.');
      }
    },
  };
}
