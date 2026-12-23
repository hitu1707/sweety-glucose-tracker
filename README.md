# Sweety

Sweety is a blood glucose log built with React, Express, and PostgreSQL. Create an account, log in, and record one reading per time slot for up to four readings a day. The dashboard shows daily, month-to-date, and previous-month reports for the selected date.

[Open the live Sweety app](https://sweety-glucose-tracker-mauve.vercel.app)

## P99 investigation guide

[Open the interactive Archify guide](https://sweety-p99-guide.vercel.app/) to see how to investigate an API latency spike. The jump from 80 ms to 600 ms is an illustrative scenario. Connection pool contention and cold starts are hypotheses to test.

[![Preview of the Sweety P99 investigation workflow](docs/screenshots/p99-latency.png)](https://sweety-p99-guide.vercel.app/)

## Project layout

| Folder | Contents |
| --- | --- |
| [`frontend/`](frontend/) | React dashboard, account screens, and Vite configuration. |
| [`backend/`](backend/) | Express API, PostgreSQL schema, demo seed, and integration tests. |
| [`shared/`](shared/) | Time slots and calendar-date utilities used by both apps. |

The frontend and backend have their own `package.json` files. For local Node.js development, install both from the repository root with `npm ci`. They share the root `.env` file.

### Backend architecture

Express requests flow through three layers.

| Layer | Responsibility |
| --- | --- |
| [Controllers](backend/src/controllers/) | Route requests, read and set cookies, and send HTTP responses. |
| [Services](backend/src/services/) | Validate inputs, manage login and session rules, enforce reading limits, and choose report date ranges. |
| [Repositories](backend/src/repositories/) | Run PostgreSQL queries and transactions. |

When a reading is edited, the service checks ownership, slot availability, and the daily limit inside one repository transaction. The repository locks that user's row so the checks and update stay consistent when requests overlap.

## Get the code

```sh
git clone https://github.com/hitu1707/sweety-glucose-tracker.git
cd sweety-glucose-tracker
```

## Run with Docker Compose

Copy `.env.example` to `.env` and set a unique `POSTGRES_PASSWORD`. With Docker running, start PostgreSQL and build the app from the repository root.

```sh
docker compose up -d --build --wait
```

Open [Sweety on localhost](http://127.0.0.1:3000). The app waits for PostgreSQL and applies the schema on startup. Set `PORT` in the root `.env` to choose a different host port.

To load the optional demo account, set `DEMO_EMAIL` and `DEMO_PASSWORD` in `.env` before starting Compose, then run `docker compose exec app npm run db:seed`. Use `docker compose down` to stop the stack. Readings are kept in the `sweety-data` volume.

## Run locally with Node.js

You’ll need Node.js 22.12+ on the 22.x line or Node.js 24+, and a PostgreSQL database. You can use Docker Compose to start PostgreSQL 17 on `127.0.0.1:5432`.

```powershell
npm ci
Copy-Item .env.example .env
```

On macOS or Linux, use `cp .env.example .env`. For a Compose database, set `POSTGRES_PASSWORD` in `.env` and run `docker compose up -d --wait db`. For the host-run API and tests, set `DATABASE_URL` and `TEST_DATABASE_URL` in `.env` to your PostgreSQL connection strings. The database role needs permission to create the app tables and the isolated test schema.

Once PostgreSQL is ready, apply the schema.

```sh
npm run db:migrate
```

### Run the server and client separately

Run each command in a separate terminal from the repository root.

| Terminal | Command | Default URL |
| --- | --- | --- |
| Express API | `npm run dev:api` | `http://127.0.0.1:3000` |
| React client | `npm run dev` | `http://localhost:5173` |

Open the URL printed by Vite. Vite proxies API requests to the Express port in `.env`.

### Run the built app

Express can also serve the built React client from `frontend/dist/` alongside the API.

```sh
npm run build
npm start
```

Open [Sweety on localhost](http://127.0.0.1:3000).

## Demo account

Set `DEMO_EMAIL` and a unique `DEMO_PASSWORD` in your local `.env`. After applying the schema, run `npm run db:seed` against your local database. The script creates a demo account with the credentials you supplied and adds sample readings for all three report periods. You can rerun it without changing existing readings.

## Screenshots

![Daily report showing four glucose readings and the report summary](docs/screenshots/daily-report.png)

![Previous-month report showing the selected reporting range and summary](docs/screenshots/monthly-report.png)

[Mobile reading form](docs/screenshots/mobile-reading-form.png)

## Reports and validation

- **Daily** includes the selected date and lists the readings in time-slot order.
- **Month-to-date** includes the first day of the selected month through the selected date.
- **Monthly** includes every day of the month immediately before the selected date. Selecting 15 October 2026 gives 1–30 September 2026.
- Each report shows the highest, lowest, average, and count. The average is rounded to one decimal place. All values are in mg/dl.
- If a day is full, the API returns the four-reading limit error. If the day still has room and the requested slot is occupied, the API names that slot. A PostgreSQL uniqueness constraint prevents a duplicate slot even if two requests arrive together.

Passwords are hashed with bcrypt. Login uses an HttpOnly session cookie that expires after seven days. Signing out revokes that session. Each reading query uses the user ID from the authenticated session.

## API

All routes are under `/api`. Authenticated routes use the cookie issued by login. Failed requests return an `error` message and a `correlationId`. Field-specific errors also include `field`. Every response has an `X-Correlation-ID` header.

Requests that change state must send an `Origin` matching `APP_ORIGIN` in production or the app origin in local development. Browsers send this header automatically on the app's writes.

| Method and path | Purpose |
| --- | --- |
| `POST /auth/register` | Accept `name`, `email`, and `password` and return 204. A previously registered email receives the same response. |
| `POST /auth/login` | Start a session with `email` and `password`. |
| `GET /auth/me` | Get the signed-in user's display name. |
| `DELETE /auth/me` | Confirm the current `password`, then delete the signed-in account, its readings, and all its sessions. |
| `POST /auth/logout` | End the current session. Send an empty JSON object. |
| `POST /readings` | Create a reading with `date`, `slot`, and `value`. |
| `PATCH /readings/:id` | Save a reading’s `date`, `slot`, and `value`. |
| `DELETE /readings/:id` | Delete a reading. |
| `GET /reports?period=daily&date=2026-10-15` | Fetch a daily, `month-to-date`, or `monthly` report. Period and date default to daily and today. |

Send dates as `YYYY-MM-DD`. Slot numbers 1–4 map to Morning (fasting), After breakfast, After lunch, and After dinner. Values must be whole numbers from 40 through 600.

The API identifies readings with public UUIDs. Apply the schema before running the updated app against an existing database to assign UUIDs to saved readings. Docker Compose applies the schema on app startup.

## Tests

Run `npm test` with `TEST_DATABASE_URL` set in `.env` or in the shell. The tests create and remove their own PostgreSQL schema. They cover password storage and session revocation, reading validation, simultaneous duplicate submissions, account isolation, report ranges and rounding, and account deletion.

## Privacy and account deletion

To erase your account, select **Delete account** below the report and confirm your current password. Sweety deletes the account, readings, and active sessions from PostgreSQL.

The complete inventory covers collection points, storage, external transfers, response fields, and infrastructure limits. [Personal data audit](docs/privacy-audit.md)

## Secrets and deployment

Use the deployment environment or a secrets manager for database credentials. The Vite build exposes zero custom environment variables to the browser. Keep `.env` files local and serve the deployed app over HTTPS. Session cookies always have `Secure`, `HttpOnly`, and `SameSite=Strict`. For local HTTP, use a browser that supports Secure cookies on loopback or serve the app over HTTPS.

**Rotate any previously hardcoded secrets immediately.** The earlier local PostgreSQL password, connection strings and demo credentials remain visible in Git history. Rotate any database password that reused the old value. Disable or reset any account that used the old demo password and revoke its sessions. [GitHub credential rotation guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)

An existing Docker volume retains its PostgreSQL role password. Change the password in PostgreSQL, for example with `\password` in `psql`, and update `POSTGRES_PASSWORD` and any local connection strings that use it. The Compose password initializes new database volumes. [PostgreSQL Docker image documentation](https://hub.docker.com/_/postgres)

### Production setup

The included Compose file is a local development stack. For deployment, use the production Dockerfile or run the built app with `NODE_ENV=production` behind your HTTPS ingress. The server defaults to production when `NODE_ENV` is unset.

- Set `APP_ORIGIN` to the exact HTTPS origin where Sweety's frontend is served. The API accepts browser requests from that origin.
- Set `DATABASE_URL` to the production PostgreSQL URL with an explicit database, username, and password. Use a database hostname matching its certificate. Sweety requires verified TLS and accepts an optional PEM CA certificate in `DATABASE_CA` for a privately signed database certificate. The URL can omit `sslmode` or use `require` or `verify-full`. [node-postgres TLS documentation](https://node-postgres.com/features/ssl)
- Keep PostgreSQL on a private network accessible only to the app and authorized operators. The development Compose file binds PostgreSQL to host loopback.
- If you use a reverse proxy, set `TRUSTED_PROXIES` to its exact IP addresses or CIDRs. Configure the ingress to control forwarded headers. Rate limits are per IP and process, so deployments with multiple app replicas need a shared limit at the ingress. [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/)
- Run `npm run db:migrate` before a manual deployment. The production container runs the migration before it starts the API.

The API limits work to 240 requests per IP per minute before JSON parsing and 60 reading or report requests per signed-in account per minute. Signup allows ten requests per IP per hour. Login allows five attempts per IP per minute and at most ten failed or in-progress attempts per normalized email per 15 minutes. Account deletion limits password checks per IP and signed-in account. Password reset and OTP endpoints are outside the current app.

API connections have a 10-second PostgreSQL statement timeout. The schema migration uses a separate pool. The server publishes the app shell and compiled `/assets` only.

The `__Host-sweety_session` cookie uses a versioned session token. Upgrading from the old cookie requires users to sign in again. [Critical-path security audit](docs/security-audit.md)

### Vercel deployment

Link the repository root to the Vercel project and connect an empty PostgreSQL database to the deployment environment. Keep preview and production databases separate. Set `DATABASE_URL` in Vercel and supply `DATABASE_URL_UNPOOLED` if the provider gives you a direct connection alongside a pooled one. Sweety uses the direct connection to enforce its PostgreSQL statement timeout.

Vercel builds the React site, applies the database schema, and mounts Express at `/api`. It supplies the HTTPS origin from the deployment domain. Set `APP_ORIGIN` explicitly when you need to override that domain. Run `vercel deploy` for a preview or `vercel deploy --prod` to publish to the production domain. [Vercel CLI deployment guide](https://vercel.com/docs/cli/deploying-from-cli)

## Notes

- **Assumptions.** A reading belongs to a calendar date and one of the four fixed slots. For the future-date check, today follows the browser’s time zone. Direct API callers can set `X-Time-Zone`, which defaults to UTC. The demo seed uses the time zone of the environment running it.
- **With more time.** I’d add a saved account time zone for users who travel, a password reset flow, and automated browser tests for signing in and editing readings.
