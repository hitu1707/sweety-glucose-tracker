# Critical-path security audit

## Findings and fixes

| Finding | Location | Impact | Fix |
| --- | --- | --- | --- |
| State-changing requests without an origin passed the origin middleware. | [`backend/src/origin.js`](../backend/src/origin.js) | The API lacked an independent origin check when the header was absent. It relied on browser cookie behavior and the JSON requirement for those requests. | Require an exact, trusted `Origin` for all state-changing API methods. Read-only requests can omit `Origin`. |
| The session cookie had a regular name. | [`backend/src/controllers/auth-controller.js`](../backend/src/controllers/auth-controller.js), [`backend/src/services/auth-service.js`](../backend/src/services/auth-service.js) | On domains that share a parent, a same-named domain cookie could interfere with session selection. | Set `__Host-sweety_session` with `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, and no `Domain`. Use a versioned session token so old-format sessions cannot be reused. Users sign in again after rollout. [Browser cookie prefix behavior](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) |
| Credential limits were keyed only by IP. | [`backend/src/controllers/auth-controller.js`](../backend/src/controllers/auth-controller.js) | Password attempts aimed at one account could accumulate across multiple client IPs without reaching any single IP's cap. | Keep the IP limits and add a separate 10-attempt, 15-minute failure limit for each normalized login email and each account's deletion password checks. Store only keyed digests and counters in memory. [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#login-throttling) |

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

Regression tests cover origin checks, cookie attributes, expired sessions, account throttling, account deletion, and reading ownership. Deployment proxy and ingress controls are outside the repository audit.
