import { isIP } from 'node:net';

export class ConfigError extends Error {}

function isProduction(env) {
  const mode = env.NODE_ENV || 'production';
  if (!['production', 'development', 'test'].includes(mode)) {
    throw new ConfigError('Set NODE_ENV to production, development, or test.');
  }
  return mode === 'production';
}

function parseUrl(value, message) {
  try {
    return new URL(value);
  } catch {
    throw new ConfigError(message);
  }
}

function readPort(value, fallback, name) {
  const port = Number(value || fallback);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError(`Set ${name} to a whole number between 1 and 65535.`);
  }
  return port;
}

export function readServerConfig(env = process.env) {
  const production = isProduction(env);
  const port = readPort(env.PORT, 3000, 'PORT');

  const originError = 'Set APP_ORIGIN to the exact frontend origin (HTTPS in production).';
  let appOrigin;
  if (env.APP_ORIGIN) {
    const url = parseUrl(env.APP_ORIGIN, originError);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        !(url.protocol === 'https:' || (!production && url.protocol === 'http:'))) {
      throw new ConfigError(originError);
    }
    appOrigin = url.origin;
  } else if (production) {
    throw new ConfigError(originError);
  }

  const trustedProxies = env.TRUSTED_PROXIES ? env.TRUSTED_PROXIES.split(',').map((entry) => entry.trim()) : [];
  for (const entry of trustedProxies) {
    const [address, prefix, extra] = entry.split('/');
    const family = isIP(address);
    if (!family || extra !== undefined || (prefix !== undefined &&
        (!/^[1-9]\d*$/.test(prefix) || Number(prefix) > (family === 4 ? 32 : 128)))) {
      throw new ConfigError('Use a comma-separated list of trusted proxy IP addresses or CIDRs in TRUSTED_PROXIES.');
    }
  }

  return { host: env.HOST || '127.0.0.1', port, appOrigin, trustedProxies };
}

export function readDatabaseConfig(env = process.env) {
  const production = isProduction(env);
  const { PGHOST, PGDATABASE, PGUSER, PGPASSWORD } = env;
  const databaseUrl = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  const connectionTimeoutMillis = 5000;

  if (!databaseUrl) {
    if (production) throw new ConfigError('Set DATABASE_URL to an authenticated PostgreSQL URL for production.');
    if (!(PGHOST && PGDATABASE && PGUSER && PGPASSWORD)) {
      throw new ConfigError('Set DATABASE_URL or all of PGHOST, PGDATABASE, PGUSER, and PGPASSWORD.');
    }
    const port = readPort(env.PGPORT, 5432, 'PGPORT');
    return { host: PGHOST, database: PGDATABASE, user: PGUSER, password: PGPASSWORD, port, connectionTimeoutMillis };
  }

  const url = parseUrl(databaseUrl, 'DATABASE_URL must be a valid PostgreSQL URL.');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
    throw new ConfigError('DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (!production) return { connectionString: databaseUrl, connectionTimeoutMillis };

  if (!url.username || !url.password || url.pathname.length <= 1) {
    throw new ConfigError('Production DATABASE_URL must include the database name, username, and password.');
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new ConfigError('Remove NODE_TLS_REJECT_UNAUTHORIZED=0 before starting in production.');
  }
  for (const [key, value] of url.searchParams) {
    if (key === 'sslmode' && ['require', 'verify-full'].includes(value)) continue;
    if (/^ssl/i.test(key) || ['uselibpqcompat', 'host', 'port', 'database', 'user', 'password'].includes(key.toLowerCase())) {
      throw new ConfigError('Remove connection overrides from production DATABASE_URL. Use DATABASE_CA for a private CA.');
    }
  }
  // node-postgres URL SSL options would replace the certificate verification settings below.
  url.searchParams.delete('sslmode');
  const ssl = { rejectUnauthorized: true, minVersion: 'TLSv1.2' };
  if (env.DATABASE_CA) ssl.ca = env.DATABASE_CA.replaceAll('\\n', '\n');
  return { connectionString: url.href, connectionTimeoutMillis, ssl };
}
