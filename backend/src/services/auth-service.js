import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ServiceError } from './service-error.js';

const sessionSeconds = 7 * 24 * 60 * 60;
const bcryptCost = 10;
const dummyHash = bcrypt.hash('unused password for missing accounts', bcryptCost);

function sessionHash(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return createHash('sha256').update(token).digest('hex');
}

function credentials(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  return { email, password };
}

export function createAuthService(accounts) {
  return {
    async register(body) {
      const { email, password } = credentials(body);
      const name = typeof body?.name === 'string' ? body.name.trim() : '';

      if (!name || name.length > 100 || name.includes('\0')) {
        throw new ServiceError('invalid_input', 'Enter a name between 1 and 100 characters.', 'name');
      }
      if (email.length > 254 || !/^[^\s@\0]+@[^\s@\0]+\.[^\s@\0]+$/.test(email)) {
        throw new ServiceError('invalid_input', 'Enter a valid email address.', 'email');
      }
      if ([...password].length < 8 || Buffer.byteLength(password) > 72 || password.includes('\0')) {
        throw new ServiceError('invalid_input', 'Use at least 8 characters and at most 72 bytes for your password.', 'password');
      }

      const passwordHash = await bcrypt.hash(password, bcryptCost);
      const user = await accounts.insertUser({ name, email, passwordHash });
      if (!user) throw new ServiceError('conflict', 'An account already uses this email.', 'email');
      return user;
    },

    async login(body, previousToken) {
      const { email, password } = credentials(body);
      const invalidLogin = new ServiceError('unauthorized', 'Email or password is incorrect.');
      if (!email || email.length > 254 || email.includes('\0') || !password ||
          Buffer.byteLength(password) > 72 || password.includes('\0')) {
        throw invalidLogin;
      }

      const account = await accounts.findUserByEmail(email);
      const valid = await bcrypt.compare(password, account?.passwordHash ?? await dummyHash);
      if (!account || !valid) throw invalidLogin;

      const token = randomBytes(32).toString('base64url');
      await accounts.replaceSession({
        tokenHash: sessionHash(token),
        previousTokenHash: sessionHash(previousToken),
        userId: account.id,
        expiresInSeconds: sessionSeconds,
      });
      return {
        user: { id: account.id, name: account.name, email: account.email },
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
  };
}
