# T43 — Final Acceptance Verification

**Completed:** 2026-12-04

## Scope

T43 is the final acceptance gate for the SolarFlow MVP. It re-ran the complete
automated suite, lint, and production build; repeated the production-mode
deployment smoke test; executed a live-browser acceptance walkthrough against
the real Express API and PostgreSQL; audited the production paths for mock or
hardcoded business data; and reconciled every item in
`docs/06-testing-and-delivery.md`.

No application code, schema, migration, or specification file was changed for
this ticket. Only this verification record and `state.md` were updated.

## Environment

- Node.js 26.14.0 on Windows.
- Disposable embedded PostgreSQL 19.0 cluster on `127.0.0.1:5432`.
- Chrome 158 (headless, DevTools Protocol) for the browser walkthrough.
- Vite 8.3.8 dev server (`127.0.0.1:5173`) proxying `/api` to the Express API.
- Every database used by the suite was created and dropped by the tests; the
  development database was never touched.

## Full automated suite

### Server

```text
node node_modules/vitest/vitest.mjs run --maxWorkers=1
Test Files  42 passed (42)
Tests       765 passed (765)
Duration    130.20s
```

The suite includes the module unit/integration suites, the cross-module
`workflow.e2e.test.js`, `security.audit.test.js`, `integrity.performance.test.js`,
and `deployment.test.js` (which starts a real `NODE_ENV=production` process and
runs the deployment smoke script).

### Client

```text
node node_modules/vitest/vitest.mjs run --maxWorkers=1
Test Files  15 passed (15)
Tests       91 passed (91)
Duration    23.28s
```

### Lint and production build

```text
server: node node_modules/eslint/bin/eslint.js .   -> passed
client: node node_modules/eslint/bin/eslint.js .   -> passed
client: node node_modules/vite/bin/vite.js build
  dist/index.html                 0.62 kB
  dist/assets/index-*.css        32.96 kB
  dist/assets/index-*.js        417.49 kB
  built in 1.76s
```

The pre-existing root ESLint resolution gap still applies: the root
`eslint.config.js` imports packages that are only installed under
`client/node_modules`. Lint was run with the documented temporary
`node_modules` junction at the repository root, which was removed afterwards.
No source-level lint issue was found.

## Production-mode deployment smoke test

A fresh database (`solarflow_t43_deploy`) received both committed migrations and
the idempotent admin seed, then the real entry point was started with
`NODE_ENV=production`, `CLIENT_ORIGIN`, and `PORT=4310`. The committed
`scripts/deployment-smoke.js` was run against it with
`SMOKE_FORWARDED_PROTO=https`:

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

The full server suite also re-ran the same smoke script inside
`deployment.test.js`, including secure/`HttpOnly`/`SameSite=Lax` cookies,
`CLIENT_ORIGIN`-only CORS with credentials, and the production process mode.

## Live browser acceptance walkthrough

A disposable database was seeded through the public API: two products, one
customer, an approved/converted/approved invoice, an invoice-backed
installation completed to generate a warranty, an owner warranty override into
the 30-day window, a second unfillable approved invoice, and an open draft
quotation. Headless Chrome then drove the live Vite client through the `/api`
proxy against the real Express API:

```text
PASS  Unauthenticated /inventory redirects to /login
PASS  Seeded administrator signs in and returns to the originally requested page
PASS  Dashboard summary matches live data — value 700.00, low stock 1,
      shortages 1, pending quotes 1, warranty alerts 1
PASS  Low-stock, warranty, and activity panels render live data —
      T43 Battery, Expiring soon, newest activity
PASS  Inventory list shows live products and low-stock state
PASS  Product form blocks empty required fields with validation messages
PASS  Invoice list renders the live shortage flag
PASS  Warranty list renders the computed expiring status
PASS  Layout has no page-level horizontal overflow — 600px
PASS  No browser runtime exceptions — 0 errors

11 checks passed.
```

## Acceptance criteria — `docs/06-testing-and-delivery.md`

| # | Criterion | Evidence |
|---|---|---|
| 1 | Unauthenticated `/api` requests (except login) return `401`; no registration route (`404`). | `security.audit.test.js` (47 protected routes, login/health public, registration `404`); `auth.test.js`; T40 record. |
| 2 | Login sets a session; `/auth/me` omits `passwordHash`; logout clears the session. | `auth.test.js`, `app.test.js`, `security.audit.test.js`; T08 record; T43 deployment smoke. |
| 3 | Password change rejects a wrong current password and a reused password; stored hash verifies with bcryptjs. | `auth.unit.test.js`, `auth.test.js`; T05/T08 records. |
| 4 | Stock-in/adjustment append movements; `available = onHand - reserved`; adjustment cannot make `onHand < reserved`. | `inventory.test.js`, `inventory.unit.test.js`, `inventory.e2e.test.js`, `workflow.e2e.test.js`, `integrity.performance.test.js`. |
| 5 | Low-stock alert appears when `available <= threshold`. | `inventory.test.js` boundary cases, `dashboard.e2e.test.js`; T43 browser walkthrough. |
| 6 | Invoice approval reserves FIFO by `approvedAt`; partial reservation sets `hasShortage`; new stock allocates oldest first. | `invoices.test.js`, `invoices.e2e.test.js`, `reservationAllocator.test.js`, `workflow.e2e.test.js`. |
| 7 | Invoice fields cannot be edited; void preserves the record, releases remaining reserved stock, keeps consumption history. | `invoices.test.js` (no PATCH/DELETE, void history), `invoices.e2e.test.js`, `workflow.e2e.test.js`. |
| 8 | Invoice void returns `409` while active installations or unreconciled released stock exist. | `invoices.test.js`, `invoices.unit.test.js`; T26 detail-contract tests. |
| 9 | Expired quotations cannot be approved or converted; extending `validUntil` allows the action. | `quotations.test.js`, `quotations.e2e.test.js`, `workflow.e2e.test.js`. |
| 10 | Quotation/invoice numbers use yearly sequences and remain unique. | `quotations.test.js`, `invoices.test.js`, `workflow.e2e.test.js`, `quotations.e2e.test.js`. |
| 11 | Standalone installations: release deducts `onHand`, return restores, consume records actuals, damage writes off released units, completion does not deduct twice. | `installations.e2e.test.js`, `installations.unit.test.js`; T32 record. |
| 12 | Invoice-backed installation: release does not change stock, consume records actuals, return increases availability, damage deducts both and requires a reason, completion blocked with outstanding released stock. | `installations.e2e.test.js`, `workflow.e2e.test.js`; T32 record. |
| 13 | Completion deducts actual installed quantities, sets `completedAt`, creates default-duration warranties; overrides recompute `expiresAt`; alert uses 30-day default. | `installations.e2e.test.js`, `warranties.test.js`, `warranties.e2e.test.js`, `warranties.unit.test.js`; T35 record. |
| 14 | Cancellation deducts recorded consumption and returns usable quantities. | `installations.e2e.test.js`, `workflow.e2e.test.js`; T32 record. |
| 15 | Recent activity records documented events; `PAYMENT_RECORDED` is never emitted. | `activity.test.js`, `dashboard.test.js`, `dashboard.e2e.test.js`, `workflow.e2e.test.js`; T36/T39 records. |
| 16 | Paginated endpoints default to 20 and reject `limit > 100`. | Module list suites, `security.audit.test.js`, `security.unit.test.js`; T40/T41 records. |
| 17 | PDF endpoints return `application/pdf` with snapshot names/prices generated by PDFKit. | `quotations.pdf.test.js`, `invoices.pdf.test.js`, `pdf.unit.test.js`; T20/T25 records. |
| 18 | Frontend redirects unauthenticated users, renders live low-stock/shortage/expiry states, validates required fields. | Client RTL suites (`App.test.jsx`, `DashboardPage.test.jsx`, `InventoryPage.test.jsx`, `InvoicesPage.test.jsx`, `WarrantiesPage.test.jsx`); T43 live browser walkthrough. |

## Mock-data audit

- `grep` over `client/src` (excluding tests) found no `Lorem`, sample names,
  dummy figures, `TODO`, or `FIXME` markers.
- `grep` over `server/src` found no mock/sample/dummy/TODO/FIXME markers.
- Every client page uses a module service built on `services/api.js`; no
  component calls `fetch` directly or hardcodes an API host.
- The dashboard renders only API values; no invented summary figures remain.
- `client/src/components/PlaceholderPage.jsx` is now unused because every route
  has a live page. It is inert dead code, not a production data path.
- Test doubles exist only in `*.test.js(x)` files and are not part of the
  production bundle.

## Known issues and residual risks

- **Root ESLint resolution:** the root `eslint.config.js` imports packages that
  are only installed under `client/node_modules`. Lint needs a temporary
  root-level junction in this environment. This is a pre-existing tooling gap,
  not a product defect; `npm run lint` inside each package works once the
  packages are resolvable.
- **Server dependency advisories:** `npm audit --omit=dev` reports 4 advisories
  (3 high, 1 critical) in transitive tooling (`cross-spawn` via
  ESLint/Prisma and `effect` via `@prisma/config`). Fixing them requires a
  breaking Prisma downgrade. They are pre-existing and do not affect the
  application runtime paths exercised here. The client reports 0
  vulnerabilities.
- **Payments** remain out of scope by owner decision (`BLK-01`); the reserved
  `PAYMENT_RECORDED` activity type is never emitted.
- **Browser walkthrough fixtures:** the live browser check seeded its business
  scenario through the public API (no direct database edits); the workflow
  itself was previously proven without manual edits in `workflow.e2e.test.js`.
- The production smoke test used a disposable PostgreSQL cluster and a local
  production-mode process, not a live Render deployment; the same commands,
  environment, and smoke script are defined in `render.yaml` and
  `docs/DEPLOYMENT.md`.

## Final status

- Server: **42 files / 765 tests passed**.
- Client: **15 files / 91 tests passed**.
- Lint: **passed** in both packages.
- Production build: **passed**.
- Deployment smoke: **11/11 checks passed**.
- Live browser acceptance: **11/11 checks passed**.
- All 18 critical acceptance checks in `docs/06-testing-and-delivery.md` are
  covered by passing automated or live evidence.
- The MVP is complete; `state.md` reflects T43 and M9 as complete.
