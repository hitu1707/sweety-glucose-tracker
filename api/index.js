import { attachDatabasePool } from '@vercel/functions';
import { createApp } from '../backend/src/app.js';
import { readServerConfig } from '../backend/src/config.js';
import { createPool } from '../backend/src/repositories/database.js';

const env = process.env;
const hostname = env.VERCEL_ENV === 'production' ? env.VERCEL_PROJECT_PRODUCTION_URL : env.VERCEL_URL;
const { appOrigin } = readServerConfig({
  ...env,
  APP_ORIGIN: env.APP_ORIGIN || (hostname && `https://${hostname}`),
});
const db = createPool({ limitStatements: true, max: 3 });
attachDatabasePool(db);

const app = createApp({ db, appOrigin });
// Vercel replaces the forwarded IP at its ingress before invoking the function.
app.set('trust proxy', 1);

export default app;
