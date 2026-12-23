# Sweety personal data audit

## Collection, processing, and storage

| Data | Where it enters and travels | Where it ends up |
| --- | --- | --- |
| Name | The registration form sends the name to `POST /api/auth/register`. Express validates and trims it, then sends it to PostgreSQL. | `users.name` stays until account deletion. The display name returns to that user's browser on login and `GET /api/auth/me` and is held in React state and shown in the dashboard. |
| Email | The registration and login forms send the email to the same-origin API. The backend trims and lowercases it. Registration writes it and login uses it to find the account. | `users.email` stays until account deletion. The browser holds the entered value in form state. API responses omit the stored email. |
| Password | Registration, login, and account deletion send the password from the password input directly to Sweety's API. The backend uses it in memory for validation and bcrypt hashing or comparison. | PostgreSQL holds a bcrypt hash in `users.password_hash` until deletion. The application clears the password input on submission. API responses and logs omit both the password and hash. The browser's own password manager may retain credentials if the user chooses to save them. |
| Glucose records | The reading form sends date, time slot, and glucose value in mg/dL to the same-origin API. Express uses the signed-in account for each database query. | `readings` stores the record with an internal owner key and a separate public UUID. Values return only to the owner's browser in create, edit, and daily report responses. Records stay until the user deletes the reading or account. |
| Report selection and statistics | The browser sends the selected date and period in the URL query for `GET /api/reports`. PostgreSQL aggregates matching rows for that account. | Report selections and derived counts, ranges, highs, lows, and averages are held in React state. The application stores no separate report rows. The response is marked `Cache-Control: no-store`. |
| Browser time zone | The browser reads its configured IANA time zone and sends it as `X-Time-Zone` for reading creation, edits, and reports. | The API uses it in request memory to determine the local date. It is neither written to PostgreSQL nor returned to the browser. |
| Session credential and account linkage | The API generates a random session token after password verification. The browser receives it in a first-party `__Host-` cookie with `HttpOnly`, `Secure`, `SameSite=Strict`, and `Path=/`. | The browser stores the cookie for up to seven days. `sessions` stores the SHA-256 token digest, internal account key, and expiration. Expired sessions fail validation and are removed on successful logins. Sign-out removes the current session. Account deletion removes all of them. |
| IP address and rate limits | The HTTP connection supplies a peer IP used for API and authentication rate limits. Login also limits attempts per normalized email. Reading requests and account deletion use separate limits per signed-in account. | The rate limiter keeps keyed digests, counters, and expiry in process memory. The longest window is one hour for signup, and the default cleanup can retain a key for up to two windows. These counters disappear on process restart. The application does not store raw IP addresses in PostgreSQL or emit them in logs. |
| Ordinary network metadata | Browsers and network intermediaries can send headers such as User-Agent, language, origin, and referrer to the app as part of HTTP requests. | The application has no device profile or fingerprint. It uses normal HTTP headers for request processing and keeps no application-level history of those headers. A hosting provider or reverse proxy may handle them under its own settings. |

The app has no fields for phone numbers, addresses, dates of birth, or payment details. It does not request precise location, advertising IDs, or hardware identifiers. Browser storage is limited to the session cookie and transient page state. App code makes no use of localStorage, sessionStorage, or IndexedDB for personal data.

## Response boundaries

| Endpoint | Data returned |
| --- | --- |
| `POST /api/auth/register` | 204 with an empty body for valid submissions, including already registered email addresses. |
| `POST /api/auth/login`, `GET /api/auth/me` | The signed-in user's display name. Login separately sets the HttpOnly session cookie. |
| `POST /api/auth/logout`, `DELETE /api/auth/me` | 204 with an empty body and a cleared session cookie. |
| `POST /api/readings`, `PATCH /api/readings/:id` | The owner's reading UUID, date, slot, and glucose value. |
| `GET /api/reports` | Period, date range, and the four report statistics. A daily report adds the same allowlisted reading fields as above. |
| `DELETE /api/readings/:id` | 204 with an empty body. |
| Errors | A controlled error message and, for field errors, the field name. |

API responses omit account IDs, database reading IDs, email addresses, passwords, hashes, and other users' data. The public reading UUID lets the client edit or delete a reading without exposing the database row ID. Ownership is still enforced on the server.

## External transfers and logging

There are no analytics, error tracking, payment, email delivery, AI, or other third-party runtime API integrations. React, the bundled font and icons, Express, bcrypt, and the PostgreSQL driver run in the browser or app environment without sending user data to their vendors. The browser sends account and health requests to the app's origin. During development, Vite forwards `/api` requests to the local backend. Express sends database fields and queries to the configured PostgreSQL instance. In Docker Compose it runs on the local Compose network and stores data in the `sweety-data` volume. A remotely hosted PostgreSQL instance would receive those database fields.

The live demo runs on Vercel and uses a separate Neon PostgreSQL database. Vercel serves the frontend and runs the Express API, so browser requests pass through its HTTPS infrastructure. Neon receives the database fields described above over verified TLS. Local Docker records stay in the local volume.

Application request, rate-limit, and development proxy errors use generic log messages. The bundled PostgreSQL service suppresses ordinary SQL errors and statement logging. Deployment infrastructure, managed databases, reverse proxies, and backups have separate controls. Review their access and retention settings before going live, including whether they log client IPs, query strings, request bodies, or database parameters. Use HTTPS for the browser connection. [Cookie security guidance](https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/Cookies)

## Deletion

**Delete account** asks the signed-in user to confirm their current password. The server deletes that account from `users`, and the PostgreSQL foreign keys delete its readings and sessions in the same operation. The current browser's cookie is cleared and its dashboard is removed. Other sessions stop working on their next request. [PostgreSQL foreign key behavior](https://www.postgresql.org/docs/17/ddl-constraints.html#DDL-CONSTRAINTS-FK)

Deletion removes live app records. A page already displayed on another device, a browser-managed saved password, or copies in database recovery logs, snapshots, backups, or external logs follow their own retention rules.
