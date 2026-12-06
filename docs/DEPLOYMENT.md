# SolarFlow Deployment and Operations Runbook

This runbook covers the production deployment on Render, the release sequence,
smoke testing, secret handling, and rollback. The canonical test expectations
remain in `docs/06-testing-and-delivery.md`; this document explains how to
operate them.

## Production topology

| Component | Render resource | Notes |
|---|---|---|
| React client | Static site `solarflow-client` | `npm run build`; publishes `client/dist`; proxies `/api/*` to the API and rewrites app routes to `index.html`. |
| Express API | Web service `solarflow-api` | Node runtime, root `server`; health check `GET /api/health`. |
| Database | Render PostgreSQL `solarflow-db` | Managed PostgreSQL; `DATABASE_URL` is injected from the database connection string. |
| Sessions | PostgreSQL `session` table | `connect-pg-simple` creates the table on first use; no MemoryStore in production. |

The infrastructure is declared in [`render.yaml`](../render.yaml). Render derives
each `onrender.com` URL from the service name, but if a name is already taken it
assigns a suffixed URL instead. For this deployment the API resolved to
`https://solarflow-api-r4aq.onrender.com` (the unsuffixed
`solarflow-api.onrender.com` belongs to another account and is not part of this
project). Always copy the URL shown in the Render dashboard.

The static site keeps browser API calls on its own origin: the first route in
`render.yaml` rewrites `/api/*` to the API's public URL. This is not optional.
`onrender.com` is on the [Public Suffix List](https://publicsuffix.org/), so
`solarflow-client.onrender.com` and `solarflow-api-r4aq.onrender.com` count as
different sites. A `SameSite=Lax` session cookie is never sent on a cross-site
fetch, which produces the confusing pattern "login succeeds, then every API
call returns 401". Proxying through the static site makes the requests
same-origin, so the existing cookie policy keeps working in all browsers.

If you rename a service, confirm the assigned URL, or attach a custom domain,
update `CLIENT_ORIGIN` on the API **and** the `/api/*` rewrite destination on the
static site, then redeploy both services. Requests that reach the wrong host
fail as a network/CORS error in the browser, so verify both values after any
rename.

## Environment variables

### API service (`solarflow-api`)

| Variable | Required | Secret | Source / example | Purpose |
|---|---|---|---|---|
| `DATABASE_URL` | Yes | Yes | `fromDatabase: solarflow-db` | PostgreSQL connection string. |
| `SESSION_SECRET` | Yes | Yes | `generateValue: true` or a 32+ character random value | Signs the session cookie. Rotating it signs everyone out. |
| `ADMIN_USERNAME` | Yes for seed | No | `admin` | Username created by the seed when it does not exist. |
| `ADMIN_PASSWORD` | Yes for seed | Yes | Set in the Render dashboard (`sync: false`) | Password for the **first** seed only. The seed never rewrites an existing password. |
| `CLIENT_ORIGIN` | Yes in production | No | `https://solarflow-client.onrender.com` | Exact browser origin allowed by CORS. No trailing slash. |
| `NODE_ENV` | Yes | No | `production` | Enables secure cookies and generic production errors. |
| `WARRANTY_ALERT_DAYS` | No | No | `30` | Warranty “expiring soon” window in days. |
| `PORT` | Injected by Render | No | `10000`(Render) | API listener port. Do not hardcode it in the blueprint. |

The API fails fast at startup if `DATABASE_URL` or `SESSION_SECRET` is missing.
In production it also fails fast when `CLIENT_ORIGIN` is missing, instead of
silently allowing only `localhost`.

### Static site (`solarflow-client`)

| Variable | Required | Secret | Source / example | Purpose |
|---|---|---|---|---|
| `VITE_API_URL` | No | No | unset | Optional build-time override for a direct cross-origin API. Leave it unset in the Render deployment so the client uses relative `/api` paths and the same-origin rewrite. |

The API location for production lives in the static site's `/api/*` rewrite
destination (`render.yaml`), not in a build-time variable. Leave
`VITE_API_URL` empty during local development too; the Vite `/api` proxy
forwards requests to `http://localhost:3000`.

If you deploy the client and API on deliberately separate origins, set
`VITE_API_URL` to the API origin and use a custom domain shared by both origins
(for example `app.example.com` and `api.example.com`), so the session cookie is
still same-site. Setting `SameSite=None` on the API instead weakens CSRF
protection and is blocked in Safari, partitioned in Firefox, and blocked by
default in Chrome Incognito.

Never commit `.env` files or credentials. `.env` is ignored in both packages,
`server/generated/` is ignored, and Render stores the real secrets.

## First deployment

1. Push the repository with `render.yaml` to the deployment branch.
2. In Render, choose **New → Blueprint** and select this repository.
3. Review the three resources (`solarflow-db`, `solarflow-api`,
   `solarflow-client`) and apply the blueprint.
4. When prompted for the `ADMIN_PASSWORD` secret, use a strong password. Store
   it in the team password manager.
5. Confirm `CLIENT_ORIGIN` and the static site's `/api/*` rewrite destination
   match the final service URLs or custom domains, then redeploy both services.
   Check the exact URL in the Render dashboard: a service name that is already
   taken gets a suffix, for example this project's API runs at
   `https://solarflow-api-r4aq.onrender.com`.
6. Wait for the API health check to pass and for the first static build to
   finish.
7. Run the deployment smoke test against the API (see below).
8. Open the static site, sign in with `ADMIN_USERNAME` / `ADMIN_PASSWORD`, and
   verify the dashboard loads live data.

## Release sequence

Render runs the API build and start commands from `render.yaml`:

```text
install dependencies (npm ci --include=dev)
  -> generate Prisma client (npm run db:generate)
  -> migrate deploy (npm run db:migrate)
  -> idempotent admin seed (npm run db:seed)
  -> start API (npm start)
```

The complete start command is `npm run start:production`. The free Render plan
does not support `preDeployCommand`, so migrations and the seed run in the start
command on every instance boot. Both are idempotent:

- `prisma migrate deploy` applies only pending migrations and is safe to repeat.
- `npm run seed` creates the admin only when the username is absent; an existing
  password is never rewritten.

When moving to a paid plan with multiple API instances, move
`npm run db:migrate && npm run db:seed` into `preDeployCommand` and keep
`startCommand: npm start` so only one release job touches the database.

### Manual release commands

From `server/` with production variables configured:

```bash
npm ci --include=dev
npm run db:generate
npm run db:migrate
npm run db:seed
npm start
```

## Production settings

- **CORS** reflects only `CLIENT_ORIGIN` and sends
  `Access-Control-Allow-Credentials: true`. Requests without an `Origin`
  header (server-to-server and health checks) are allowed. The deployed client
  reaches the API through the same-origin `/api/*` rewrite, so normal browser
  traffic does not need CORS; the policy remains for direct API calls and smoke
  tests.
- **Cookies** are `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` when
  `NODE_ENV=production`. Logout clears the cookie with the same attributes. Keep
  the static-site `/api/*` rewrite so browser requests are same-origin; `Lax`
  cookies are intentionally not sent across the sibling `onrender.com`
  subdomains.
- **Trust proxy** is fixed at `1` for the single Render proxy hop, so
  `req.secure` and secure cookies work over HTTPS.
- **Sessions** always use PostgreSQL through `connect-pg-simple`; the
  `session` table is created automatically if missing.
- **Errors** do not leak stack traces or internal messages in production.
- **PDF** downloads are authenticated and generated from stored document
  snapshots.
- **PWA** assets are plain files in `client/public`, so they publish with the
  static site without an extra service. `/sw.js`, `/index.html`, and
  `/manifest.webmanifest` are sent with `Cache-Control: no-cache` in
  `render.yaml`; Render serves files before applying the SPA rewrite, so the
  service worker and manifest are not replaced by `index.html`. The service
  worker never caches `/api/*`. If a release changes the precache list or
  `offline.html`, bump `CACHE_VERSION` in `client/public/sw.js` so clients drop
  the previous cache set on activation.

## Smoke test

Run the committed smoke script against a deployed API:

```bash
cd server
SMOKE_BASE_URL=https://solarflow-api-r4aq.onrender.com \
ADMIN_USERNAME=admin \
ADMIN_PASSWORD='<the deployed admin password>' \
npm run smoke:deployment
```

PowerShell:

```powershell
cd server
$env:SMOKE_BASE_URL = "https://solarflow-api-r4aq.onrender.com"
$env:ADMIN_USERNAME = "admin"
$env:ADMIN_PASSWORD = "<the deployed admin password>"
npm run smoke:deployment
```

The script verifies:

1. `GET /api/health` returns `200 {"status":"ok"}`.
2. A protected route returns `401` without a session.
3. Login returns the safe user (no `passwordHash`) and a session cookie.
4. `GET /api/auth/me` restores the session.
5. `GET /api/products` reads the database.
6. A customer is created, read, updated, and deleted (the fixture is cleaned up
   even if a later step fails).
7. Logout clears the cookie.
8. The old cookie is rejected with `401` after logout.

For a local production-like run over plain HTTP, set
`SMOKE_FORWARDED_PROTO=https` so the API treats the request as proxied HTTPS and
sets the `Secure` cookie, matching Render.

### Manual acceptance checklist

- [ ] API health check is green in Render.
- [ ] `GET /api/health` returns `200`.
- [ ] Login works from the static-site origin; browser devtools show a
      `Secure`/`HttpOnly` `solarflow.sid` cookie.
- [ ] Dashboard summary, inventory, quotations, invoices, installations,
      warranties, and activity load live data.
- [ ] Create a product, receive stock, and confirm the movement ledger.
- [ ] Create a customer or edit/delete an unreferenced customer.
- [ ] Download one quotation PDF and one invoice PDF.
- [ ] Logout returns to `/login`; a protected deep link redirects to `/login`.
- [ ] API logs contain no passwords, hashes, session secrets, or database
      credentials.

## Migration and seed repeatability

Before every release, verify locally against a disposable database:

```bash
cd server
npx prisma migrate deploy
npx prisma migrate deploy
npm run seed
npm run seed
```

Expected result: the second migration run reports no pending migrations, the
second seed reports that the admin already exists, and `User` still contains one
row with the original password hash. The committed `server/tests/deployment.test.js`
automates this sequence and then starts a production-mode server.

`npm run seed:demo` is a separate, local-only command and is **not** part of the
release sequence. It requires the explicit `SEED_DEMO=1` opt-in, refuses to run
when `NODE_ENV=production`, and rejects a remote target unless the database name
clearly contains `demo`, `test`, or `local`. It never deletes or resets data and
never changes users or passwords. Never run it against the Render database.

Never run `prisma migrate reset` or `prisma db push` against production. Never
test against production data; use a disposable database.

## Rollback

### Application rollback

1. Stop or pause further deploys.
2. In Render, open the API service and choose **Deploys → Rollback** to the last
   known-good deploy (or redeploy the previous commit).
3. Do the same for the static site if the client changed.
4. Wait for the API health check to pass.
5. Re-run the smoke test.
6. Confirm login, dashboard data, and PDF downloads.

Migrations are applied before the old code starts. The current migrations are
additive; a code rollback that runs after a newer additive migration should
still work. If a release contained a destructive or incompatible migration, do
not roll back code alone — use the database restore path below.

### Database restore

Render PostgreSQL backups are the primary recovery path.

1. Put the API in maintenance mode (paid plans) or pause it so writes stop.
2. Create a new Render PostgreSQL instance or use the provider’s restore flow to
   restore the most recent backup before the incident.
3. Point the API `DATABASE_URL` at the restored database.
4. Run `npm run db:migrate` and `npm run db:seed` (both idempotent).
5. Restart the API, run the smoke test, and verify the dashboard counts.
6. Resume traffic and record the incident, the backup timestamp, and the data
   loss window.

For a manual logical backup/restore, use `pg_dump` and `pg_restore` against a
new database, then swap `DATABASE_URL`; never restore over the live database.

### Failed migration

1. Read the Render deploy log and the `_prisma_migrations` row that failed.
2. Do not rerun `migrate deploy` blindly if a migration is partially applied;
   fix the migration or restore the backup first.
3. Roll back the application code, then apply a forward fix in a new migration.
4. Re-run migrations twice locally, run the full test suite, and deploy the fix.

### Secret rotation

- **`SESSION_SECRET`**: setting a new value invalidates every existing session;
  users must sign in again. This is the correct emergency response to a leaked
  session secret.
- **`ADMIN_PASSWORD`**: the seed only uses it when creating the admin. Changing
  the environment variable does **not** change an existing password. Sign in and
  use the in-app password-change flow, then update the password manager.
- **`DATABASE_URL`**: rotate through the Render dashboard and redeploy. The API
  reconnects; existing sessions remain valid because the session table is in the
  same database.

## Troubleshooting

| Symptom | Check |
|---|---|
| Browser says the API is unreachable | Check the static site's `/api/*` rewrite exists and its destination is the exact API origin shown in the Render dashboard (HTTPS, no trailing slash). `VITE_API_URL` should be unset so the client uses relative `/api` paths. A renamed or colliding service may have a suffixed URL such as `https://solarflow-api-r4aq.onrender.com`. |
| CORS error in the browser | `CLIENT_ORIGIN` must exactly match the browser origin (scheme, host, port, no trailing slash). Also confirm the `/api/*` rewrite points at this project's API, not a same-named service owned by another account. |
| Login succeeds but the next request is `401` | The session cookie is not reaching the API. Confirm the static-site `/api/*` rewrite is present and comes before the `/* → /index.html` fallback. Sibling `onrender.com` subdomains are cross-site because `onrender.com` is on the Public Suffix List, so `SameSite=Lax` cookies are dropped on direct cross-origin calls. Also confirm the browser is using HTTPS: secure cookies are not sent over HTTP. |
| API returns `502` after idle | Render free services spin down; the first request wakes the service. Retry after the cold start. |
| Deploy fails at `prisma migrate deploy` | Check `DATABASE_URL`, database status, migration logs, and whether a prior migration failed. Restore before retrying a partially applied migration. |
| Deploy fails at `npm run seed` | Set `ADMIN_USERNAME` and `ADMIN_PASSWORD`; passwords must be 8–72 characters and usernames 3–30 characters from `[a-zA-Z0-9._-]`. |
| Static deep link returns 404 | The Render static-site rewrite `/* → /index.html` must be present. |
| Health check fails | The API must listen on Render’s injected `PORT`; do not pin `PORT` in the blueprint. |

## Monitoring and maintenance

- Use the Render health check and deploy logs as the first signal.
- The dashboard’s low-stock, shortage, and warranty alerts are in-app only; no
  email/SMS is part of the MVP.
- Review dependency advisories before each milestone. The known pre-existing
  Prisma `effect` advisory and build-tool advisories are tracked outside T42.
- Keep `server/generated/prisma/`, `node_modules/`, `.env`, `dist/`, and
  `coverage/` out of git.
