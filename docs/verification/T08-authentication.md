# T08 — Authentication end-to-end verification

**Verified:** 2026-12-01

**Scope:** Verify the complete authentication slice from the browser, through the Vite proxy and Express session, to the PostgreSQL-backed session store and admin row. This ticket adds no product features; it records evidence for the M1 authentication acceptance checks.

## Environment

| Item | Value |
|---|---|
| Platform | Windows (PowerShell) |
| Node.js | 26.14.0 |
| PostgreSQL | 16 (disposable Docker container `solarflow-test-pg`) |
| Browser | Headless Chrome 158.0.8127.37 driven through the DevTools Protocol |
| API | `http://127.0.0.1:3000` (real Express app + PostgreSQL) |
| Client | `http://127.0.0.1:5173` (Vite dev server with the `/api` proxy) |

The development database was created from the committed `20261201113715_init` migration and seeded with `npm run seed`. The Docker container was removed after verification; no test or verification step touched production data.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: npm test` | 9 files, **91 tests passed** |
| Client Vitest + React Testing Library | `client: npm test` | 3 files, **20 tests passed** |
| Server lint | `server: npm run lint` | passed |
| Client lint | `client: npm run lint` | passed |
| Client production build | `client: npm run build` | passed (47 modules) |

The server suite includes the authentication API, unit tests for validation/hashing/password change, session persistence across app instances, cookie attributes, CORS, error shape, and the absence of a registration route. The client suite includes the session check on mount, redirects, login, return-to-requested-page, error display, and logout.

Lint note: the repository has no root `package.json`, while the shared root `eslint.config.js` imports its plugins. This pre-existing tooling gap (recorded in T07) was worked around for this verification by temporarily exposing the client dev dependencies at the repository root. The application source did not need any lint fix.

## Real browser smoke test

A headless Chrome session was driven against the real Vite dev server, real Express API, and real PostgreSQL database. The following checks passed:

1. An unauthenticated visit to `/inventory` redirects to `/login`.
2. The login form signs in with the seeded admin and returns to the originally requested `/inventory` page.
3. The authenticated shell and primary navigation render.
4. `document.cookie` does not expose `solarflow.sid`; the session cookie is `HttpOnly`.
5. `GET /api/auth/me` returns `200` with the safe user and no `passwordHash`.
6. `PATCH /api/auth/password` rejects a wrong current password with `401 UNAUTHORIZED`.
7. `PATCH /api/auth/password` rejects a reused password with `400 VALIDATION_ERROR`.
8. `PATCH /api/auth/password` changes the password through the browser session and returns no `passwordHash`.
9. The original password was restored successfully after the change.
10. A full page reload keeps the session and still renders `/inventory`, proving client session restoration from the cookie.
11. Signing out through the account menu returns to `/login`.
12. `GET /api/auth/me` after logout returns `401 UNAUTHORIZED` (server guard, independent of the client guard).
13. `POST /api/auth/logout` after logout returns `401 UNAUTHORIZED`.
14. `PATCH /api/auth/password` after logout returns `401 UNAUTHORIZED`.
15. `POST /api/auth/register` returns `404 NOT_FOUND`; no registration endpoint exists.
16. A direct visit to `/warranties` after logout redirects to `/login` (client guard).
17. An authenticated screenshot was captured as evidence.

## Session persistence across a process restart

A separate check used a cookie jar against a real server process on port `3101`:

1. Log in through process A; a `solarflow.sid` cookie is issued.
2. `GET /api/auth/me` succeeds on process A.
3. Stop process A and start process B against the same PostgreSQL database.
4. `GET /api/auth/me` with the original cookie succeeds on process B and returns no `passwordHash`.
5. `POST /api/auth/logout` on process B succeeds and removes the persisted session.

This confirms the session is stored in PostgreSQL, not in process memory.

## Acceptance checklist from `docs/06-testing-and-delivery.md`

| Check | Evidence | Result |
|---|---|---|
| Unauthenticated `/api` requests (except login) return `401` | Server auth suite; browser checks 12–14 | Pass |
| No registration route exists (`404`) | Server auth suite; browser check 15 | Pass |
| Login sets a session; `/auth/me` omits `passwordHash`; logout clears the session | Server auth/app suites; browser checks 2, 5, 11 | Pass |
| Password change rejects wrong and reused passwords; stored hash verifies with bcryptjs | Server auth suite; browser checks 6–9 | Pass |
| Client guard redirects unauthenticated users | RTL suite; browser checks 1 and 16 | Pass |
| Server guard rejects unauthenticated requests independently | Browser checks 12–14; server auth suite | Pass |
| Session persists in PostgreSQL | `app.test.js` cross-instance test; real process-restart check | Pass |

`/api/health` remains intentionally public as the liveness probe defined by T04. Every protected authentication route enforces the session.

## Result

**T08 passes.** No authentication defects were found and no application changes were required. The ledger in `state.md` records this ticket as complete.

## Reproduction outline

```text
1. Start a disposable PostgreSQL 16 instance on localhost:5432.
2. In server/: npx prisma generate && npx prisma migrate deploy && npm run seed
3. In server/: npm test && npm run lint
4. In client/: npm test && npm run lint && npm run build
5. Start the API (server: npm start) and Vite (client: npm run dev).
6. Open http://127.0.0.1:5173/inventory and exercise login, reload, password change, logout, and the direct API checks above.
7. Restart the API process and confirm the existing session cookie still works.
```
