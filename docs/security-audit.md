# Critical-path security audit

## Findings and fixes

| Finding | Location | Impact | Fix |
| --- | --- | --- | --- |
| State-changing requests without an origin passed the origin middleware. | [`backend/src/origin.js`](../backend/src/origin.js) | The API lacked an independent origin check when the header was absent. It relied on browser cookie behavior and the JSON requirement for those requests. | Require an exact, trusted `Origin` for all state-changing API methods. Read-only requests can omit `Origin`. |
| The session cookie had a regular name. | [`backend/src/controllers/auth-controller.js`](../backend/src/controllers/auth-controller.js), [`backend/src/services/auth-service.js`](../backend/src/services/auth-service.js) | On domains that share a parent, a same-named domain cookie could interfere with session selection. | Set `__Host-sweety_session` with `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, and no `Domain`. Use a versioned session token so old-format sessions cannot be reused. Users sign in again after rollout. [Browser cookie prefix behavior](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) |
| Credential limits were keyed only by IP. | [`backend/src/controllers/auth-controller.js`](../backend/src/controllers/auth-controller.js) | Password attempts aimed at one account could accumulate across multiple client IPs without reaching any single IP's cap. | Keep the IP limits and add a separate 10-attempt, 15-minute failure limit for each normalized login email and each account's deletion password checks. Store only keyed digests and counters in memory. [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#login-throttling) |
| Reading and report requests lacked a request budget. | [`backend/src/app.js`](../backend/src/app.js), [`backend/src/controllers/auth-controller.js`](../backend/src/controllers/auth-controller.js) | Repeated work could consume shared API and database capacity and slow requests for other users. Public signup also shared a relatively broad account-change budget. | Limit API traffic to 240 requests per minute per IP before JSON parsing or session lookup. Limit reading and report work to 60 requests per minute per signed-in account. Give signup its own cap of 10 requests per hour per IP, and accept only uncompressed JSON bodies within the existing 16 KiB limit. [OWASP resource consumption guidance](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/) |
| Runtime SQL statements lacked an app-configured deadline. | [`backend/src/repositories/database.js`](../backend/src/repositories/database.js), [`backend/src/index.js`](../backend/src/index.js) | A slow query or database lock could occupy a shared pool connection and delay unrelated requests. | Set a 10-second PostgreSQL statement timeout on each API connection. A canceled statement returns a generic 503 with a correlation ID. Migration and seed commands use their own pools. |
| Static serving covered the whole frontend build directory. | [`backend/src/app.js`](../backend/src/app.js) | A file accidentally included beside the built page could become public. The reviewed build contained no internal files in that location. | Serve the application shell at `/` and `/index.html`, plus the `/assets` directory. Ignore dotfiles and disable asset directory indexes and redirects. |

## Authentication and authorization

| Route | Authorization |
| --- | --- |
| `POST /api/auth/register` | Public signup with origin and rate checks. Duplicate emails leave the existing account intact. |
| `POST /api/auth/login` | Password verification with per-IP and per-account throttling. Successful login rotates the session token. |
| `POST /api/auth/logout` | Origin and rate checks. Revokes only the session represented by the supplied cookie and clears that cookie. |
| `GET /api/auth/me` | A live session is required. The response includes the signed-in user's display name. |
| `DELETE /api/auth/me` | A live session and current password are required. The account ID comes from the session, and PostgreSQL cascades deletion to the account's readings and sessions. |
| `POST /api/readings` | A live session is required. New readings belong to the account resolved from that session. |
| `PATCH /api/readings/:id`, `DELETE /api/readings/:id` | A live session is required. The repository scopes the write to both the public reading UUID and the signed-in account. |
| `GET /api/reports` | A live session is required. PostgreSQL selects records for the signed-in account. |

The app uses 32 random bytes for each session token and stores its digest with a seven-day expiry in PostgreSQL. It checks expiry on lookup and removes the session on logout. JWTs and password reset are outside the current app. Signup accepts an unverified email as a login identifier. Treat that email as self-reported. A public deployment that relies on mailbox ownership needs an email verification flow. Rate limits are per process, so a multi-replica deployment needs shared limits at ingress or in a shared store.

## Payments, inputs, and uploads

- There are no payment, price, discount, webhook, entitlement, or upload routes or integrations in the application.
- Name, email, password, reading date, slot, glucose value, reading UUID, report period, and time zone are validated server-side. User values are PostgreSQL bound parameters. SQL interpolation is limited to the application's fixed reading projection. [node-postgres query guidance](https://node-postgres.com/features/queries)
- The React UI renders names, error messages, and health values as text or ordinary JSX attributes. There are no raw HTML insertion or script evaluation paths for user content. The production Content Security Policy restricts scripts to the app origin. [React HTML rendering guidance](https://react.dev/reference/react-dom/components/common#dangerously-setting-the-inner-html)

## Abuse and exposure checks

| Area | Result |
| --- | --- |
| Signup and login | Signup has a dedicated IP limit. Login has IP and account limits. Migrations create no users. Demo seeding is a separate command that requires configured credentials. |
| Other users' resources | Reading creation uses the session owner. Edits and deletes require both the public reading UUID and its owner. Report and account endpoints use the session owner and ignore client-supplied account IDs. |
| Session and privilege checks | Protected endpoints reject missing, malformed, or expired session tokens. The app has no administrator role, role-changing endpoint, or privileged dashboard. |
| Messaging, uploads, discounts, referrals, and trials | The app has no such features or routes. The glucose log enforces four slots per day, one reading per slot, and numeric limits in both app validation and database constraints. |
| Internal surfaces | The app contains no database admin panel, API reference UI, or public diagnostic endpoint. The Compose health check uses the normal page or PostgreSQL readiness internally. Environment files and Git metadata are outside the production static allowlist. |
| Error disclosure | Unexpected errors return a generic message and correlation ID. Logs contain sanitized diagnostics. |

Regression tests cover origin checks, cookie attributes, malformed and expired sessions, request limits, statement cancellation, static file exposure, account deletion, and reading ownership. Deployment proxy, ingress, and network controls are outside the repository audit. Use upstream flood protection and shared limits for multi-replica deployments.
