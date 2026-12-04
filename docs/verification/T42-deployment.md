# T42 — Deployment Configuration and Runbook

**Completed:** 2026-12-04

## Scope

T42 prepared the Render deployment for SolarFlow and documented the release,
smoke-test, secret-handling, and rollback procedures. No business logic,
database schema, or client UI behavior changed.

## Delivered

- `render.yaml` — Render Blueprint with:
  - managed PostgreSQL `solarflow-db`;
  - Node web service `solarflow-api` (`rootDir: server`, health check
    `/api/health`);
  - static site `solarflow-client` (`rootDir: client`, SPA rewrite
    `/* → /index.html`, security headers);
  - production environment variables, including a generated
    `SESSION_SECRET`, a dashboard-managed `ADMIN_PASSWORD`, and
    `DATABASE_URL` from the database resource.
- `server/package.json` — release scripts:
  - `db:generate`;
  - `db:migrate` (`prisma migrate deploy`);
  - `db:seed`;
  - `start:production` (migrate → idempotent seed → start);
  - `smoke:deployment`.
- `server/scripts/deployment-smoke.js` — production-safe HTTP smoke check:
  health, unauthenticated protection, login, session restore, product read,
  customer create/read/update/delete with cleanup, logout, and rejection of the
  old session.
- `server/src/config/env.js` — production now fails fast when `CLIENT_ORIGIN`
  is missing, and trailing slashes are removed from the configured client
  origin. Development keeps the `http://localhost:5173` fallback.
- `docs/DEPLOYMENT.md` — environment-variable reference, first-deploy steps,
  release sequence, production settings, smoke-test checklist, migration/seed
  repeatability, rollback (application, database, failed migration, secrets),
  and troubleshooting.
- `README.md` — links the deployment runbook and documents the start sequence
  and smoke command.
- `server/tests/deployment.config.test.js` — 6 configuration/documentation
  tests.
- `server/tests/deployment.test.js` — 2 production-like integration tests.

## Release sequence verification

A disposable PostgreSQL 19.0 cluster was used. The server release sequence was
run exactly as Render will run it:

```text
npm run db:migrate   -> prisma migrate deploy
npm run db:seed      -> node scripts/seed-admin.js
npm start            -> node src/index.js
```

Observed first-run output:

- both committed migrations applied
  (`20261201113715_init`, `20261204115822_t41_data_integrity_indexes`);
- `Admin user "t42admin" created.`;
- `SolarFlow API listening on port 4300 (production).`

`server/tests/deployment.test.js` repeats the sequence inside a throwaway
database and proves:

- `prisma migrate deploy` succeeds twice with no failed or rolled-back
  migration rows;
- the admin seed creates exactly one user;
- the second seed skips the existing user and leaves the bcrypt hash unchanged;
- the stored hash verifies the seed password with bcryptjs.

## Production-like deployment smoke test

`npm run start:production` was started with `NODE_ENV=production`, a disposable
database, an explicit `CLIENT_ORIGIN`, and `PORT=4300`. The committed smoke
script was then run against the live process with
`SMOKE_FORWARDED_PROTO=https` to simulate Render's HTTPS proxy locally:

```text
PASS GET /api/health returns 200
PASS Protected route rejects requests without a session
PASS POST /api/auth/login returns a solarflow.sid session
PASS GET /api/auth/me restores the session
PASS GET /api/products reads the database
PASS POST /api/customers creates a record
PASS GET /api/customers/:id reads the created record
PASS PATCH /api/customers/:id updates the record
PASS DELETE /api/customers/:id removes the record
PASS POST /api/auth/logout clears the session cookie
PASS The old session is rejected after logout

Deployment smoke passed (11 checks).
```

The integration test additionally asserts:

- the login cookie contains `HttpOnly`, `SameSite=Lax`, `Secure`, and `Path=/`;
- logout returns a cleared `solarflow.sid` cookie;
- CORS reflects only `https://solarflow-client.onrender.com` with credentials
  and omits `Access-Control-Allow-Origin` for a malicious origin;
- the running process reports `production`.

## Test and build results

- Server: `node node_modules/vitest/vitest.mjs run --maxWorkers=1`
  - **42 files, 765 tests passed** (8 new T42 tests).
- Client: `node node_modules/vitest/vitest.mjs run --maxWorkers=1`
  - **15 files, 91 tests passed**.
- Client production build: `npm run build`
  - `dist/assets/index-*.css` 32.96 kB;
  - `dist/assets/index-*.js` 417.49 kB;
  - build completed successfully.
- Server lint: passed.
- Client lint: passed.
- The pre-existing root ESLint resolution gap was handled with the documented
  temporary `client/node_modules` junction at the repository root; the junction
  was removed afterwards. No source-level lint issue was found.

## Acceptance checklist

| Criterion | Evidence |
|---|---|
| Client static site configured for Render | `render.yaml` static service, `rootDir: client`, `npm run build`, `dist`, SPA rewrite. |
| Server web service configured for Render | `render.yaml` Node service, `rootDir: server`, health check, `start:production`. |
| All environment variables and secrets documented | `docs/DEPLOYMENT.md` tables; `render.yaml` env vars; `.env.example` files. |
| Start sequence install → generate → migrate → seed → start | `render.yaml` build/start commands and `server/package.json` scripts; verified with `npm run start:production`. |
| Production CORS, secure cookies, trust proxy | Existing T40 settings plus production smoke assertions; production now requires `CLIENT_ORIGIN`. |
| Deployment/rollback runbook and smoke checklist | `docs/DEPLOYMENT.md`. |
| Migrations and seed run idempotently | `server/tests/deployment.test.js` and manual release run. |
| Production build | Client build passed. |
| Health, login, CRUD, logout smoke test | 11-check `deployment-smoke.js` run against the production-mode process. |

## Notes / decisions

- The Render free web plan does not support `preDeployCommand`, so migrations
  and the seed run in `start:production` before `npm start`. Both commands are
  idempotent. The runbook explains moving them to `preDeployCommand` if the
  service scales to multiple paid instances.
- `npm ci --include=dev` is explicit because `NODE_ENV=production` makes npm
  omit dev dependencies by default; Prisma CLI and Vite are build-time dev
  dependencies.
- `CLIENT_ORIGIN` is now mandatory in production instead of silently falling
  back to localhost. Development keeps the localhost fallback.
- Service names in `render.yaml` produce the documented onrender.com origins.
  Renaming a service or adding a custom domain requires updating both
  `CLIENT_ORIGIN` and `VITE_API_URL`, then redeploying the static site.
- `ADMIN_PASSWORD` is seed-only. Changing it in Render does not change an
  existing admin password; the runbook directs password rotation through the
  in-app flow.
- Verification used a disposable embedded PostgreSQL cluster on localhost; it
  and the production-mode process were stopped and removed afterwards. The
  development database was not touched.
- No schema changes, migrations, or specification files were modified. No new
  blockers or ambiguities were introduced.
