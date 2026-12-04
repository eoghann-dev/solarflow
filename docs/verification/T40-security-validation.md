# T40 — Security, validation, and error audit

**Verified:** 2026-12-04

**Scope:** Audit the running Express API against the authentication, validation, error, CORS, cookie, proxy, and production-session contracts in `SPEC.md`, `docs/01-architecture.md`, `docs/04-api-spec.md`, and `docs/06-testing-and-delivery.md`. The ticket adds no business features; it records the audit, closes the gaps found, and adds committed coverage for every route.

## Environment

| Item | Value |
|---|---|
| Platform | Windows (`win32`) |
| Node.js | 26.14.0 |
| PostgreSQL | 19.0, disposable embedded instance on `localhost:55432` |
| Test runner | Vitest 5.1.2 + Supertest 7.3.2 |
| API | Real Express app, PostgreSQL session store, Prisma 7 |

Each server test file provisioned and dropped its own throwaway database. No development or production data was touched.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: node node_modules/vitest/vitest.mjs run --maxWorkers=1` | 39 files, **754 tests passed** |
| Security audit | `server: node node_modules/vitest/vitest.mjs run tests/security.audit.test.js` | **98 tests passed** |
| Security unit contract | `server: node node_modules/vitest/vitest.mjs run tests/security.unit.test.js` | **13 tests passed** |
| Server lint | `server: eslint .` (ESLint 10.15.0, shared root config) | passed |
| Client Vitest + React Testing Library | `client: node node_modules/vitest/vitest.mjs run --maxWorkers=1` | 15 files, **91 tests passed** |
| Client lint | `client: eslint .` (ESLint 10.15.0, shared root config) | passed |
| Client production build | `client: node node_modules/vite/bin/vite.js build` | passed (`417.49 kB` JS, `32.96 kB` CSS) |

No client source changed for this ticket; the client suite, lint, and production build were rerun to confirm the repository remains healthy.

## Route authentication audit

The API exposes 49 routes: 47 protected business/auth routes, the public login route, and the public health probe.

| Module | Protected routes | Public routes |
|---|---|---|
| Auth | `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/password` | `POST /api/auth/login` |
| Products | list, create, get, update, delete | — |
| Inventory | stock-in, adjustments, movements, alerts, allocate | — |
| Customers | list, create, get, update, delete | — |
| Quotations | list, create, get, PDF, update, approve, reject, convert, validity | — |
| Invoices | list, get, PDF, approve, void | — |
| Installations | list, create, get, update, release, consume, return, damage, complete, cancel | — |
| Warranties | list, get, update | — |
| Alerts | `GET /api/alerts/warranties` | — |
| Dashboard | `GET /api/dashboard/summary` | — |
| Health | — | `GET /api/health` |

`server/tests/security.audit.test.js` sends an unauthenticated request to every protected route and asserts `401 UNAUTHORIZED` with the standard error shape. It also proves that login is reachable, that no registration route exists (`404 NOT_FOUND`), that unknown `/api` routes return `404 NOT_FOUND`, and that the health probe remains `200 { status: "ok" }`.

`GET /api/health` is intentionally public as a liveness probe, following the T04 foundation. Every other route outside `POST /api/auth/login` requires a session. The module routers mount `router.use(requireAuth)` once, and the three protected auth routes attach `requireAuth` individually.

## Server-side validation audit

Every controller passes raw `req.body`, `req.query`, and `req.params` into a service or auth validator. No route writes request data directly. The audit confirmed:

- **Objects:** create/update/action payloads reject `null`, arrays, and primitives with `400 VALIDATION_ERROR`.
- **Identifiers:** route ids and foreign keys are normalized to positive 32-bit integers; `0`, negatives, fractions, and non-numeric values return `400`.
- **Strings:** required names/reasons are trimmed and length-limited; optional strings reject non-string values.
- **Enums:** document statuses, movement types, reference types, and filter statuses are allow-listed case-insensitively.
- **Dates:** ISO-8601 and date-only filters are parsed and rejected when invalid; warranty/installation date ranges are checked.
- **Numbers:** quantities, money, thresholds, and activity limits are range-checked; `limit > 100` is rejected.
- **Pagination:** `page`/`limit` must be positive integers; unsafe integers and offsets above the PostgreSQL/Prisma 32-bit range return `400` instead of reaching the database.
- **Nested items:** quotation/invoice/installation line items reject empty arrays, duplicate keys, missing quantities, and invalid item types.
- **Cross-field rules:** invoice-backed versus standalone installation items cannot mix; damage items require a reason; void requires a reason; approval requires `customerApprovedAt`.
- **Query filters:** products (`lowStock`), inventory (`productId`, `type`, `from`, `to`), quotations/invoices (`status`), warranties (`status`, `productId`, `customerId`), and dashboard (`limit`) are validated.

### Validation fixes made

1. **Pagination overflow (`server/src/lib/pagination.js`).** Added `MAX_PAGE_SKIP = 2_147_483_647` and `Number.isSafeInteger` checks so an oversized `page` produces `400 VALIDATION_ERROR` with `details[0].field = "page"` instead of a database-driver `500`.
2. **Oversized bodies (`server/src/middlewares/errorHandler.js`).** `entity.too.large` now maps to `413 VALIDATION_ERROR` with a safe message, and `413`/`415` are included in the status-to-code map.

## Sensitive-data exposure audit

- `getSafeUser` is the only serializer used by login, `/auth/me`, and password change; it returns `id`, `username`, `createdAt`, and `updatedAt` and never `passwordHash`.
- No route returns `app.locals.config`, `DATABASE_URL`, `SESSION_SECRET`, or session-store details.
- Login failure, wrong current password, malformed input, and unknown resources never echo a stored hash.
- The production error handler hides unexpected `500` messages and never includes a stack; it logs the server-side error only.
- No application log statement prints request bodies, passwords, password hashes, session secrets, or database credentials. The only request-time log is the centralized `500` error logger.
- `server/tests/security.audit.test.js` recursively scans login and `/auth/me` responses for sensitive keys (`password`, `passwordHash`, `sessionSecret`, `databaseUrl`, `secret`, `stack`) and asserts the actual hash, `SESSION_SECRET`, and `DATABASE_URL` do not appear.

## CORS, cookie, proxy, and session-store audit

| Setting | Verified behavior |
|---|---|
| CORS origin | Only `CLIENT_ORIGIN` is reflected; a different origin receives no `Access-Control-Allow-Origin`. |
| CORS credentials | `Access-Control-Allow-Credentials: true` for the configured origin. |
| No `Origin` header | Allowed for same-origin/server-to-server calls. |
| Session cookie | `solarflow.sid`; `HttpOnly`, `SameSite=Lax`, `Path=/`, 7-day `maxAge`. |
| Secure cookie | Added when `NODE_ENV=production`; proven over `X-Forwarded-Proto: https`. |
| Logout clearing | Clears `solarflow.sid` with the same name/path/`HttpOnly`/`SameSite`/`Secure` attributes used at login. |
| Trust proxy | `app.set("trust proxy", 1)`. |
| Fingerprinting | `x-powered-by` disabled. |
| Session store | `connect-pg-simple` in every environment; production never uses `MemoryStore`. |
| Session table | Created on first use (`createTableIfMissing: true`), so deploy remains migrate → seed → start. |
| CSRF posture | `SameSite=Lax` keeps the session cookie off cross-site `POST`/`PATCH`/`DELETE` requests; all mutations are non-GET, and the spec does not require a separate CSRF token. |

### Cookie fix made

3. **Logout cookie attributes (`server/src/middlewares/session.js`, `server/src/modules/auth/auth.controller.js`).** Extracted `getSessionCookieOptions(config)` and used it for both session creation and `res.clearCookie`. Previously logout cleared the cookie without `Secure` in production, so a browser could retain the stale cookie after logout. The production integration test now asserts `HttpOnly`, `SameSite=Lax`, `Secure`, and `Path=/` on both the login and logout `Set-Cookie` headers.

The production session-store decision (`AMB-04`) is already resolved in code: `createSessionMiddleware` always builds a PostgreSQL-backed store through `connect-pg-simple`; there is no fallback to `MemoryStore`.

## Error contract audit

All route failures funnel through `server/src/middlewares/errorHandler.js` and produce exactly:

```json
{ "error": { "code": "...", "message": "...", "details": [] } }
```

| Condition | Status | Code |
|---|---|---|
| Invalid field, malformed JSON, oversized body, unsupported media type | `400` / `413` / `415` | `VALIDATION_ERROR` |
| Missing/invalid session or bad credentials | `401` | `UNAUTHORIZED` |
| Unknown route or missing resource | `404` | `NOT_FOUND` |
| Reference conflict or concurrent stock conflict | `409` | `CONFLICT` |
| Impossible status/stock transition | `409` | `INVALID_STATE` |
| PDF generation failure | `500` | `PDF_ERROR` |
| Unexpected server failure | `500` | `INTERNAL_ERROR` |

`details` is always an array. `HttpError` codes are restricted to the documented `ERROR_CODES` list. In production, unexpected `500` messages become `Internal server error`; exposed `4xx` messages remain specific. Unknown routes use the same shape and never leak a stack.

### Error fix made

4. **Documented status mapping (`server/src/middlewares/errorHandler.js`).** Added explicit `413` and `415` mappings so body-parser and media-type errors never fall through to `INTERNAL_ERROR`.

## Committed tests

- `server/tests/security.audit.test.js` (98 tests): route-by-route authentication, public-route boundaries, sensitive-field scanning, malformed/oversized bodies, invalid identifiers, missing resources, conflict/invalid-state mapping, validation across every module, and production CORS/cookie/proxy/session-store configuration.
- `server/tests/security.unit.test.js` (13 tests): pagination boundaries, malformed/oversized body normalization, `415` mapping, `HttpError` passthrough, production error hiding, unknown-route shape, and cookie options.

## Acceptance checklist

| Check | Evidence | Result |
|---|---|---|
| Every `/api` route except login requires a session | 47-route Supertest audit; health documented as the public liveness exception; registration absent | Pass |
| All inputs are validated server-side | Module validation audit plus 39 malformed-input cases in the audit suite | Pass |
| No password hash or secret is exposed in responses or logs | Safe-user serializer, sensitive-key scan, production error hiding, log review | Pass |
| CORS, cookie, and trust-proxy settings are correct | Production app CORS/cookie tests, trust-proxy assertion, `x-powered-by` assertion | Pass |
| Centralized error shape and documented status codes | Unit + integration error-contract tests; `ERROR_CODES` assertion | Pass |
| Production session-store decision is resolved | `connect-pg-simple` store asserted in production; no `MemoryStore` | Pass |
| Auth coverage test for every route | `server/tests/security.audit.test.js` route matrix | Pass |
| Validation/error contract tests | `security.unit.test.js` and `security.audit.test.js` | Pass |
| Manual configuration review | CORS/cookie/proxy/session table above | Pass |

## Result

**T40 passes.** The API protects every business route, validates request input in its services, never serializes password hashes or configuration secrets, returns the documented error shape and codes, restricts CORS to the configured client, uses production-safe PostgreSQL-backed sessions, and clears the session cookie with matching security attributes. Four hardening gaps were fixed: pagination overflow, oversized-body mapping, `413`/`415` error codes, and production logout cookie attributes. The full server suite now passes 39 files / 754 tests, the client suite remains at 15 files / 91 tests, and both lints and the client production build pass. M9 remains in progress; T41 is next.

## Reproduction outline

```text
1. Start PostgreSQL and create a throwaway database from the committed migration.
2. In server/: set DATABASE_URL, SESSION_SECRET, CLIENT_ORIGIN, and NODE_ENV=test.
3. In server/: run `npx vitest run tests/security.audit.test.js` and `npx vitest run tests/security.unit.test.js`.
4. In server/: run `npx vitest run --maxWorkers=1 && npm run lint`.
5. In client/: run `npm test -- --maxWorkers=1 && npm run lint && npm run build`.
6. Review the CORS/cookie/proxy/session table against `server/src/app.js` and `server/src/middlewares/session.js`.
7. Drop the throwaway database.
```
