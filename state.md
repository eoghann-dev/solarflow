# SolarFlow Development State

> Persistent development ledger. Every agent must read `state.md`, the effective specification set, and `implementation-plan.md` before implementation. Update this file after completing an assigned ticket.

## Project overview

SolarFlow is an admin-only business management system for a solar installation business. The MVP covers:

- Admin authentication with Passport sessions and a seeded initial admin.
- Products, on-hand/reserved/available stock, movement ledger, and low-stock alerts.
- Customers.
- Quotations with owner-confirmed approval, PDF output, and conversion to invoices.
- Immutable invoices with inventory reservation, shortage flags, voiding, and PDF output.
- Installations with status tracking, stock release, consumption, returns, and damage; invoice-backed or standalone. Physical stock is deducted at completion; standalone release deducts `onHand` and return restores it (`BLK-02` resolved).
- Warranties with computed expiry and in-app alerts.
- Dashboard summaries for inventory (valued at unit cost), installations, quotations, invoices, and warranties.
- An append-only recent-activity feed.

## Current milestone

**M1 — Foundation & Authentication** — complete (T01–T08 complete).

**M2 — Products & Inventory** — complete (T09–T14 complete).

**M3 — Customers** — complete (T15–T17 complete).

**M4 — Quotations** — complete (T18–T22 complete).

**M5 — Invoices** — complete (T23–T27 complete).

**M6 — Installations** — complete (T28–T32 complete).

**M7 — Warranties** — complete (T33–T35 complete).

**M8 — Dashboard & Alerts** — complete (T36–T38 complete; payments remain out of scope).

**M9 — Hardening & Delivery** — complete (T39–T43 complete).

## Current development status

- Planning artifacts are complete and reflect the owner’s decisions of 2026-11-30.
- `T01` is complete: scaffolding, test runners, environment templates, favicon, Vite proxy, lint/git hygiene, and folder skeleton are in place.
- `T02` is complete: the Prisma schema matches the target data model, the old migration history was replaced with `20261201113715_init`, and the client was generated into `server/generated/prisma`.
- `T03` is complete: `npm run seed` creates the initial admin idempotently from `ADMIN_USERNAME`/`ADMIN_PASSWORD`, using bcryptjs at 10 salt rounds and never rewriting an existing password.
- `T04` is complete: `server/src/app.js` exports the configured Express app; `server/src/server.js` listens and shuts down gracefully; `server/src/index.js` remains the thin entry. Sessions are backed by `connect-pg-simple` (added with `cors`).
- `T04A` is complete: `activityService.record(tx, event)` writes validated events inside caller transactions, `activityService.list(limit, before?)` reads newest-first with deterministic pagination, and the module exposes no update/delete operations.
- `T05` is complete: login/logout/me/password-change endpoints validated and tested; auth failures use the standard error shape; password change verifies the stored hash and rejects reuse; logout destroys the session.
- `T06` is complete: React Router shell with a session-aware `AuthProvider`, protected routes, login page, responsive sidebar/topbar shell, shared state components, and placeholder pages for every MVP route. Styles now live under `client/src/styles/`.
- `T07` is complete: one credentialed API wrapper with normalized errors, non-JSON/empty-response handling, production `VITE_API_URL` support, a dedicated unit suite, a live HTTP integration check, and a verified Vite `/api` proxy.
- `T08` is complete: the full authentication slice was verified from headless Chrome through the Vite proxy, Express/Passport, and PostgreSQL, including login, session restore, password change, logout, server/client guards, the absence of registration, and session persistence across a real server process restart. Evidence is in `docs/verification/T08-authentication.md`.
- `T09` is complete: the product module provides CRUD, derived availability, search and low-stock filters, pagination, stock-counter edit protection, and reference-safe deletion, with unit and disposable-database Supertest coverage.
- `T10` is complete: `inventoryService` applies all seven documented movement effects transactionally; stock-in and signed adjustments append ledger rows and activity events; movement history supports product/type/date filters and pagination; invalid adjustments return `409 INVALID_STATE` without writing.
- `T11` is complete: `reservationAllocator.allocateReservations(tx, productIds?)` reserves approved invoice items FIFO, supports partial reservations and shortages, is idempotent, writes `RESERVE` movements and `INVENTORY_RESERVATION` activity events, and guards against concurrent double-reservation.
- `T12` is complete: `GET /api/inventory/alerts` reports products whose non-zero threshold is at or above availability; `POST /api/inventory/reservations/allocate` exposes the idempotent allocator with an optional product filter; stock-in and positive adjustments now invoke the allocator in the same transaction.
- `T13` is complete: the inventory page is live against `/api/products` and `/api/inventory`, with search, low-stock filtering, pagination, product create/edit, stock receipts, adjustments with a required reason, per-product movement history, and shared `Modal`/`FormField`/`StatusBadge` components. RTL tests and a headless-Chrome smoke test pass.
- `T14` is complete: the inventory slice was verified end to end against real PostgreSQL through both a committed API workflow test and a headless-Chrome run of the live UI. Product creation, receipts, adjustments, low-stock alerts, FIFO allocation, idempotency, movement history, and the `available = onHand - reserved` invariant all passed. Evidence is in `docs/verification/T14-inventory.md`.
- `T15` is complete: the customer module provides authenticated CRUD, case-insensitive search across name/email/phone, pagination, quotation/invoice/installation counts, related-document summaries on detail, and reference-safe deletion via `409 CONFLICT`, with unit and disposable-database Supertest coverage.
- `T16` is complete: the customers page is live against `/api/customers` with search, 20-row pagination, create/edit forms, reference-safe deletion with confirmation, and a detail modal showing contact information plus quotation/invoice/installation counts and summaries. RTL tests and a headless-Firefox smoke test pass.
- `T17` is complete: the customer slice was verified end to end against real PostgreSQL through both a committed API workflow test and a headless-Brave run of the live UI. Customer creation, case-insensitive search, editing, detail counts/summaries, reference-safe deletion (`409`), and unreferenced deletion all passed. Evidence is in `docs/verification/T17-customers.md`.
- `T20` is complete: `pdfService.renderQuotation` renders PDFKit quotations from stored item snapshots and document metadata, and authenticated `GET /api/quotations/:id/pdf` returns an `application/pdf` attachment; generation failures are reported as `PDF_ERROR`.
- `T21` is complete: the quotation pages are live against `/api/quotations`, with search/status filters, 20-row pagination, a customer/product builder with quantity and price overrides plus live totals, draft editing, approve/reject actions, validity extension, snapshot-based detail rendering, expired badges, and PDF download. RTL tests and a headless-Chrome smoke test pass.
- `T22` is complete: the quotation slice was verified end to end against real PostgreSQL through both a committed API workflow test and a headless-Chrome run of the live UI. Draft creation/editing, approval with both timestamps, PDF content and snapshot stability, expiry blocking with validity extension, terminal rejection, yearly numbering, pagination, and the activity events all passed. Evidence is in `docs/verification/T22-quotations.md`.
- `T23` is complete: approved quotations convert into immutable `PENDING` invoices with `INV-YYYY-0001` numbers, copied item snapshots, and an `INVOICE_ISSUED` activity event. Authenticated `GET /api/invoices` and `GET /api/invoices/:id` expose items, reservation aggregates, and computed `hasShortage`; no update or delete endpoints exist.
- The client is no longer a mock dashboard, but business pages are placeholders until their modules land. Auth, inventory, customers, quotations, invoices, installations, warranties, and the dashboard are live against the API; the dashboard now renders the `T36` summary plus the inventory, warranty-alert, and recent-activity feeds from `T37`. The installation pages are live and `T31` and `T32` are recorded as complete; the warranty page is live and `T34` and `T35` are recorded as complete.
- `T24` is complete: `POST /api/invoices/:id/approve` transitions `PENDING → APPROVED`, sets `approvedAt`, and runs FIFO reservation in the same transaction; partial reservations yield `hasShortage`. `POST /api/invoices/:id/void` requires a reason, blocks active installations and unreconciled released stock with `409 INVALID_STATE`, releases only remaining `reservedQty` through `RETURN` movements, re-runs allocation for freed stock, preserves consumed/returned/damaged history, and records `INVOICE_VOIDED`.
- `T25` is complete: `pdfService.renderInvoice` renders PDFKit invoices from stored item snapshots and document metadata, and authenticated `GET /api/invoices/:id/pdf` returns an `application/pdf` attachment named after the `INV-YYYY-0001` number. The PDF shows the invoice number, customer, status and dates, item snapshots, prices, and totals; generation failures are reported as `PDF_ERROR`, and no live product data is queried.
- `T26` is complete: the invoice list and detail pages are live against `/api/invoices`, with customer/status/shortage filters, 20-row pagination, an immutable read-only detail view, shortage warnings, reservation progress, confirm-before-approve, confirm-and-reason voiding, and PDF download. The detail API now also returns `canVoid` and `voidBlockers` so the UI can disable void and explain active-installation or unreconciled-released-stock blockers.
- `T27` is complete: the invoice slice was verified end to end against real PostgreSQL through a committed API workflow test and a headless-Brave run of the live UI. Quotation conversion, FIFO approval with partial reservations and shortages, stock receipt reallocation, idempotent manual allocation, voiding with preserved history, movement/activity evidence, yearly numbering, and PDF output all passed. Evidence is in `docs/verification/T27-invoices.md`.
- `T28` is complete: the installation module provides authenticated create/list/get/update, invoice-backed and standalone planned lines, forward-only status transitions, `INS-0001` numbering with an advisory lock, and `INSTALLATION_CREATED`/`INSTALLATION_STATUS_CHANGED` activity events. Unit and disposable-PostgreSQL E2E coverage pass.
- `T29` is complete: authenticated release/consume/return/damage endpoints implement the documented line-type effects, quantity guards, ledger movements, activity events, and post-return/damage reallocation. Invoice-backed release is audit-only; standalone release deducts `onHand`; consume records actuals; invoice-backed return releases the reservation and re-runs allocation; standalone return restores `onHand` and re-runs allocation; invoice-backed damage deducts `onHand`/`reserved` and requires a reason; standalone damage writes off already-released units without a second deduction. Unit and disposable-PostgreSQL E2E coverage pass.
- `T30` is complete: installation completion requires `IN_PROGRESS` and zero outstanding released stock, applies invoice-backed `CONSUME` deductions for actual installed quantities, sets `completedAt`, and creates one default-duration warranty per consumed line; cancellation deducts recorded consumption, returns usable released units, re-runs allocation, and records activity. Unit and disposable-PostgreSQL E2E coverage pass.
- `T32` is complete: the installation slice was verified end to end against real PostgreSQL through the committed `server/tests/installations.e2e.test.js` workflow and an 18-check headless-Chrome run of the live UI. Approved-invoice creation, status transitions, audit-only release, partial consumption, return with reallocation, reasoned damage, completion with consumption deductions and warranty creation, cancellation with usable-unit return, and the ledger/activity/counter evidence all passed. Evidence is in `docs/verification/T32-installations.md`.
- `T33` is complete: the warranty API provides authenticated list/get/patch plus `GET /api/alerts/warranties`. Lists support computed `ACTIVE`/`EXPIRING_SOON`/`EXPIRED` status filters, `productId`/`customerId` filters, and 20/100 pagination; detail includes product and installation/customer context; patches update start date, duration, serial number, and notes and recompute `expiresAt` with calendar-month clamping; alerts return only expiring/expired warranties, soonest expiry first. Status uses `WARRANTY_ALERT_DAYS` (default 30). Unit and disposable-PostgreSQL Supertest coverage pass.
- `T34` is complete: the warranty page is live against `/api/warranties` and `/api/alerts/warranties`, with status filtering, 20-row pagination, computed expiry/status badges, an edit modal for start date/duration/serial/notes, and loading/empty/error/success states. A topbar alert indicator loads the API alert total, shows a count badge, and links to `/warranties?alerts=1`. RTL tests cover filters, edit validation, alert mode, and the indicator; the headless-Chrome expiry-override check passed 16/16.
- `T35` is complete: the warranty slice was verified end to end against real PostgreSQL through the committed `server/tests/warranties.e2e.test.js` workflow and a 14-check headless-Chrome run of the live UI. Completion-generated warranties, per-line quantities and default durations, owner start/duration overrides with calendar-month clamping, expiring/expired status recomputation, and the alert list/topbar indicator all passed. Evidence is in `docs/verification/T35-warranties.md`.
- `T36` is complete: authenticated `GET /api/dashboard/summary` returns live `inventoryValue` (`unitCost * onHand`), `lowStockCount`, `activeInstallations`, `pendingQuotations`, `invoiceShortages`, `expiringWarranties`, and a newest-first `recentActivity` feed read from `Activity`. The feed excludes the reserved `PAYMENT_RECORDED` type. Unit and disposable-PostgreSQL Supertest coverage pass.
- `T37` is complete: the dashboard is live against `GET /api/dashboard/summary`, `GET /api/products`, `GET /api/inventory/alerts`, and `GET /api/alerts/warranties`. It renders six live summary cards, an inventory overview, low-stock alerts, warranty alerts, and a recent-activity feed, with links to inventory, quotations, invoices, installations, and warranties, plus loading, empty, error, and refresh states. RTL tests and a headless-Brave check pass.
- `T38` is complete: the dashboard and alert slice was verified end to end against real PostgreSQL through the committed `server/tests/dashboard.e2e.test.js` workflow and a 25-check headless-Brave run of the live UI. A real installation workflow produced low stock and both an expiring-soon and an expired warranty; the dashboard valuation and every count agreed with the inventory, installation, quotation, invoice, and warranty modules; the summary cards, alert panels, topbar badge, activity feed, and links all worked in the browser. Evidence is in `docs/verification/T38-dashboard-alerts.md`.
- `T39` is complete: the cross-module business workflow was verified end to end against real PostgreSQL through the committed `server/tests/workflow.e2e.test.js` suite and a 40-check headless-Brave run of the live UI. A single workflow created products and a customer, received stock, created/approved a quotation, converted and approved the invoice with FIFO reservation, ran an invoice-backed installation through release, partial consume, return, damage, and completion, generated and overrode warranties, and then verified low-stock and warranty alerts, the movement ledger, invoice history, dashboard counts, and the activity feed. Evidence is in `docs/verification/T39-cross-module-workflow.md`.
- `T40` is complete: the security, validation, and error audit verified all 47 protected routes against a 401 Supertest matrix, confirmed only login and the health probe are public, exercised server-side validation and the standard error shape across every module, scanned responses for password hashes and configuration secrets, and reviewed CORS, cookie, trust-proxy, and PostgreSQL session-store settings. Four hardening gaps were fixed: pagination overflow now returns `400`, oversized bodies map to `413 VALIDATION_ERROR`, `413`/`415` have documented error codes, and logout clears the production session cookie with matching `HttpOnly`/`SameSite`/`Secure` attributes. Evidence is in `docs/verification/T40-security-validation.md`.
- `T41` is complete: the data-integrity and performance review added indexes for every documented list filter/ordering, proved dashboard/list/PDF query counts stay constant as data grows (no N+1), re-audited transaction boundaries, and added stock/installation counter invariant tests plus a ledger replay. Evidence is in `docs/verification/T41-data-integrity-performance.md`.
- `T42` is complete: `render.yaml` defines the managed PostgreSQL database, the Express API web service, and the React static site; the API release sequence is install → Prisma generate → migrate deploy → idempotent seed → start (`npm run start:production`). `docs/DEPLOYMENT.md` documents every environment variable and secret, production CORS/secure-cookie/trust-proxy behavior, the smoke checklist, migration/seed repeatability, and application/database/secret rollback. Production now fails fast when `CLIENT_ORIGIN` is missing. A committed 11-check smoke script and production-mode integration tests passed against disposable PostgreSQL. Evidence is in `docs/verification/T42-deployment.md`.
- `T43` is complete: final acceptance verification re-ran the full server suite (42 files, 765 tests) and client suite (15 files, 91 tests), both lints, and the production build; repeated the 11-check production-mode deployment smoke test; and ran an 11-check headless-Chrome walkthrough of the live client against the real API and PostgreSQL. All 18 critical acceptance checks in `docs/06-testing-and-delivery.md` are covered, the production paths contain no mock/hardcoded business data, and the MVP is complete. Evidence is in `docs/verification/T43-final-acceptance.md`.
- Next ticket: none — the MVP implementation is complete (T01–T43). Payment activity remains out of scope (`BLK-01` resolved).

## Status legend

- `[ ]` pending
- `[~]` in progress
- `[x]` complete
- `[!]` blocked / decision needed

## Completed tickets

### T01 — Project scaffolding and tooling baseline

**Completed:** 2026-12-01

**Verification:**
- `client`: `npm run lint` passed; `npm test` passed (1 smoke test); `npm run build` passed.
- `server`: `npm run lint` passed; `npm test` passed (1 smoke test).
- A grep over `server` and `client` found no `Post`/`posts` references.
- `git ls-files` found no tracked `.env`, generated Prisma, `dist`, or `coverage` output.
- `git check-ignore` confirms `.env` and `server/generated/prisma` are ignored; both `.env.example` files are not ignored.
- Added `server/src/index.js`, removed `server/src/script.js`, added `.env.example` files, favicon, Vite `/api` proxy, Vitest configs/smoke tests, and the target folder skeleton.

**Notes / decisions:**
- Test runners: Vitest 5.1.2; client uses jsdom + React Testing Library, server uses Node + Supertest (installed for upcoming API tests).
- `eslint.config.js` now ignores generated Prisma and coverage output; this fixed the pre-existing server lint failure.
- Local `server/.env` now contains the documented development variables (ignored, not committed).
- The client smoke test rendered the mock `App.jsx`; it was replaced in `T06` with routed authentication tests.
- `npm audit --omit=dev` reports 3 high advisories in `prisma`/`@prisma/config`/`effect` (ReDoS); pre-existing, deferred to a dependency update.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T02 — Reset Prisma schema and initial migration

**Completed:** 2026-12-01

**Verification:**
- `npx prisma validate` passed before migration.
- `npx prisma migrate reset --force` applied `20261201113715_init` to a clean local development database; all 12 application tables, 5 enums, relations, indexes, and check constraints were created.
- `npx prisma generate` succeeded into `server/generated/prisma`; `server/lib/prisma.js` imports the generated client unchanged.
- `server`: `npm test` passed (13 tests), including the disposable-database migration smoke test and query coverage for every top-level model, `Activity`, and a standalone `InstallationItem`.
- `server`: `npm run lint` passed.
- A raw query confirmed `Product` has no stale `quantity` or `description` columns.
- Owner consented to the destructive reset of the local development database.

**Notes / decisions:**
- The target model from `docs/02-data-model.md` is implemented; `InstallationItem.productId` is required with a `Product` relation and `invoiceItemId` is optional.
- Added `ActivityType` and the append-only `Activity` model.
- Added database check constraints for documented numeric invariants: non-negative stock counters, `onHand >= reserved`, positive document/installation quantities, non-negative reconciliation counters, and `releasedQty >= consumedQty + returnedQty + damagedQty`.
- Append-only enforcement for `Activity` remains a service-layer responsibility (`T04A`); no database trigger was added so test cleanup and operational maintenance are not obstructed.
- `server/tests/schema.test.js` creates a uniquely named temporary PostgreSQL database, runs `prisma migrate deploy`, executes the model queries, and drops the database afterwards; it does not touch the development database.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T03 — Idempotent admin seed

**Completed:** 2026-12-01

**Verification:**
- Added `server/scripts/seed-admin.js` and the `npm run seed` script.
- `server`: `npm run lint` passed; `npm test` passed (25 tests), including new unit tests for validation, password hashing, idempotent skip, and concurrent duplicate handling, plus an integration test against a disposable PostgreSQL database.
- Manual CLI run against a throwaway database: the first run created exactly one admin; a second run with a different password skipped and left the original hash unchanged; the original password verified and the replacement did not.
- Missing `ADMIN_USERNAME` and a too-short `ADMIN_PASSWORD` both exited with status 1 and a clear `Admin seed failed: ...` message.
- The throwaway database was dropped after manual verification; the development database was not touched by tests.

**Notes / decisions:**
- Validation reuses `auth.service` rules: usernames are 3–30 characters from `[a-zA-Z0-9._-]`; passwords are 8–72 characters and not whitespace-only.
- Idempotency uses a username lookup before create; a concurrent `P2002` unique-constraint failure is treated as a successful skip, and the existing password is never rewritten.
- Seed output names the affected username but never the plaintext password.
- `server/.env.example` and `README.md` now document that the admin variables are seed-only and that the seed is safe to rerun.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T04 — Express application foundation

**Completed:** 2026-12-01

**Verification:**
- `server`: `npm run lint` passed; `npm test` passed (33 tests across 5 files).
- Added Supertest coverage for `GET /api/health` (`200` JSON), unknown routes (`404` standard error shape), malformed JSON (`400 VALIDATION_ERROR`), CORS allow/deny behavior, cookie attributes, production `Secure` cookies over HTTPS, and session persistence across two independent app instances.
- Session persistence is verified against a disposable PostgreSQL database: a login through one app instance is read through a second instance via `/api/auth/me`.
- Manual start/stop smoke test: `PORT=3100 node src/index.js` served `200 {"status":"ok"}` and the standard 404 body, then exited with status 0 on `SIGTERM`.
- Production error handling is covered by a Supertest case proving a thrown error returns `500 INTERNAL_ERROR` with a generic message and no stack/detail leak.

**Notes / decisions:**
- Added `cors` and `connect-pg-simple` dependencies.
- `src/config/env.js` centralizes environment parsing and fails fast when `DATABASE_URL` or `SESSION_SECRET` is missing.
- `createApp()` is exported alongside the default app so tests (and future workers) can build independent instances; the default app is created without listening.
- Sessions use the `session` table created automatically by `connect-pg-simple`; the cookie is named `solarflow.sid`, `httpOnly`, `sameSite=lax`, 7-day max age, and `secure` only in production. `trust proxy` is enabled for Render.
- `src/middlewares/asyncHandler.js` forwards rejected promises to the centralized error middleware. `src/middlewares/errorHandler.js` owns the documented `{ error: { code, message, details } }` shape, maps malformed JSON to `VALIDATION_ERROR`, and hides unexpected error messages in production.
- `src/server.js` closes the HTTP server, session store, and Prisma client on `SIGINT`/`SIGTERM`, with a 10-second forced-shutdown fallback.
- Auth routes are mounted at `/api/auth`; their success/error semantics are intentionally left for `T05`.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T04A — Activity event foundation

**Completed:** 2026-12-01

**Verification:**
- `server`: `npm run lint` passed; `npm test` passed (65 tests across 7 files), including 25 unit tests and 7 disposable-database integration tests for the activity module.
- Unit tests cover every documented `ActivityType`, unknown types, missing/blank summaries, optional-field normalisation, and rejection of non-JSON-safe metadata (Dates, functions, `BigInt`, `NaN`/`Infinity`, `undefined`, circular references).
- Integration tests prove `record(tx, event)` persists inside a caller transaction, a failed transaction leaves no row, earlier rows are unchanged, `list` orders by `createdAt` descending with `id` descending, and `before` paginates without duplicates or skips.
- A fake transaction client verifies validation happens before any `activity.create` call and that the module exports no update/delete operations.

**Notes / decisions:**
- Added `server/src/modules/activity/activity.service.js` and usage notes in `server/src/modules/activity/README.md`.
- Public interface is `record(tx, event)` and `list(limit, before?)`, plus `ACTIVITY_TYPES`, `DEFAULT_ACTIVITY_LIMIT`, and `MAX_ACTIVITY_LIMIT` constants.
- `record` requires a transaction-capable Prisma client; invalid events raise `HttpError` (`400 VALIDATION_ERROR`).
- `metadata` must be JSON-safe and is stored as supplied; `entityType` accepts the schema's documented values but is not restricted to them.
- `list` defaults to 20 rows and rejects limits above 100. `before` is the id of the last row seen; the service resolves its `(createdAt, id)` position so pagination stays deterministic even if ids and timestamps do not align.
- `PAYMENT_RECORDED` remains a valid reserved type but no module may emit it while `BLK-01` is open.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T05 — Complete authentication API

**Completed:** 2026-12-01

**Verification:**
- `server`: `npm run lint` passed; `npm test` passed (91 tests across 9 files).
- New `tests/auth.unit.test.js` covers username/password/login validation details, safe-user projection, bcrypt hash verification, and every `changeUserPassword` rejection path (wrong current password, reused password, invalid new password, missing current password).
- New `tests/auth.test.js` runs against a disposable PostgreSQL database and covers login success with a session cookie, trimmed usernames, bad credentials (`401`), malformed login input (`400`), unauthenticated `me`/`logout` (`401`), `me` without `passwordHash`, logout clearing the cookie and deleting the stored session row, wrong/reused password rejection, a successful password change that leaves a bcrypt-verifiable hash and invalidates the old password, and absence of a registration route (`404`).
- Existing `app.test.js` session-persistence, cookie, CORS, and error-middleware tests continue to pass.

**Notes / decisions:**
- `validateUsername` and `validatePassword` now throw `HttpError` (`400 VALIDATION_ERROR`) with `{ field, message }` details, so the auth module and the admin seed share one validation contract.
- Login validates a normalized username and requires a non-empty password before Passport runs; bad credentials return `401 UNAUTHORIZED` with the generic message `Invalid username or password`.
- `authenticateLocal` uses Passport's custom callback so `req.logIn` and failures flow through the centralized error handler instead of returning Passport's default text response.
- Logout calls `req.logout`, destroys the session, and clears the `solarflow.sid` cookie.
- `changeUserPassword` now verifies `currentPassword` against the stored hash first, then verifies that `newPassword` is not the same password before hashing and updating.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T06 — Client shell, routing, and auth state

**Completed:** 2026-12-01

**Verification:**
- `client`: `npm run lint` passed; `npm test` passed (6 React Testing Library tests in `client/src/app/App.test.jsx`); `npm run build` passed.
- The RTL suite covers the `/auth/me` session check on mount, redirect of unauthenticated visitors from a protected route to `/login`, successful sign-in and navigation to the dashboard, return to the originally requested page after sign-in, display of the API error message on a failed sign-in, and sign-out returning to `/login`.
- Manual responsive check rendered the login screen and shell at `1440×900`, `900×900`, and `600×900` in headless Firefox: the sidebar narrows at `≤950px`, becomes an icon rail with the login form stacked at `≤650px`/`≤860px`, and no horizontal overflow or clipped controls were observed.
- `npm audit --omit=dev` still reports `0` vulnerabilities in the client; `react-router-dom@7.18.7` is the only new runtime dependency.

**Notes / decisions:**
- Added `react-router-dom` and replaced the mock `App.jsx` with a routed application. `AppRoutes` is exported separately from the `BrowserRouter`/`AuthProvider` wrapper so tests can use `MemoryRouter`.
- `AuthProvider` lives in `client/src/app/AuthContext.jsx`; the context object and `useAuth` hook are split into `authContext.js` and `useAuth.js` to satisfy the React Fast Refresh lint rule. Context exposes `user`, `loading`, `login`, `logout`, and `changePassword`, and checks `/api/auth/me` once on mount.
- `ProtectedRoute` waits for the session check before redirecting, so a refresh does not flash the login page. The login page records the blocked location and returns to it after authentication.
- Routes exist for `/login`, the dashboard, and every documented inventory, customer, quotation, invoice, installation, and warranty path, including `/quotations/new`, each `/:id` detail route, and a protected `*` not-found page.
- The shell keeps the responsive green design and sidebar/topbar structure from the mock. The sidebar lists Dashboard, Inventory, Customers, Quotations, Installations, Invoices, and Warranties; the topbar shows the route breadcrumb, an alerts affordance, and a keyboard-operable user menu with sign-out.
- Styles now live in `client/src/styles/` (`base.css`, `layout.css`, `components.css`, imported by `index.css`). No inline `<style>` block remains in `App.jsx`.
- Added shared `LoadingState`, `ErrorState`, `EmptyState`, `PageHeader`, and `PlaceholderPage` components. All business pages use empty states; no hardcoded inventory, activity, metric, or customer data remains.
- `client/src/services/api.js` was introduced as the single fetch wrapper (`credentials: "include"`, JSON serialisation, normalized `ApiError`) with `auth.js` on top, because `AuthContext` needs it immediately. `T07` later completed production `VITE_API_URL` handling, proxy verification, and the dedicated API-client test suite.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T07 — API client and development integration

**Completed:** 2026-12-01

**Verification:**
- `client`: `npm test` passed (20 tests across 3 files), including 11 new `api.test.js` unit tests and 3 new `api.integration.test.js` checks.
- `client`: `npm run lint` passed; `npm run build` passed.
- Unit coverage proves credentialed JSON GET/POST requests, request-body serialisation, success parsing, validation details, unauthorized errors, network failures, non-JSON error bodies, status-based fallback messages, empty `204` responses, aborted requests, path normalization, and production `VITE_API_URL` base-URL handling.
- The integration suite starts a real local HTTP API and drives `loginUser`, `fetchCurrentUser`, and `logoutUser` through `auth.js` with a cookie jar. It verifies the session round trip, the `401` after logout, server validation details, and an unreachable-server `NETWORK_ERROR`.
- Manual development-proxy check: a local API stub on port `3000` plus the Vite dev server on `5173` successfully handled `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, and the post-logout `401` through `http://127.0.0.1:5173/api`, with cookies forwarded by the proxy.
- A grep over `client/src` found `fetch(` only in `services/api.js`; no component or page calls the API directly or contains a hardcoded API host.
- No PostgreSQL service was available in this execution environment, so the live client integration check used a contract-faithful local HTTP API rather than the Prisma-backed Express app. Server auth behavior remains covered by the disposable-PostgreSQL Supertest suite from `T05`.

**Notes / decisions:**
- `services/api.js` now normalizes the optional `VITE_API_URL` origin (trimming trailing slashes), defaults to same-origin for the Vite proxy, always sends `credentials: "include"`, and sets `Accept: application/json`.
- Responses are read as text before JSON parsing so empty bodies, HTML proxy errors, and malformed JSON cannot throw parser errors; `204`/`205` return `null`.
- Failures always become an `ApiError` with `status`, `code`, `message`, and `details`. Non-JSON bodies use status-based fallback codes/messages; aborted requests remain untouched so callers can cancel.
- `auth.js` remains the only auth-specific API surface, and `AuthContext`/`LoginPage`/`AppShell` consume `ApiError.message` through the existing shared error rendering.
- `client/.env.example` and `README.md` now state that `VITE_API_URL` is a production API origin only, with no `/api` suffix or trailing slash; development leaves it empty for the Vite proxy.
- Tooling note: the repository has no root `package.json`, while the shared root `eslint.config.js` imports its plugins. Lint therefore needs those packages resolvable from the repository root; this environment resolved them from the installed client dev dependencies. This is a pre-existing tooling gap, not introduced by `T07`.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T08 — Authentication end-to-end verification

**Completed:** 2026-12-01

**Verification:**
- `server`: `npm test` passed (9 files, 91 tests); `npm run lint` passed.
- `client`: `npm test` passed (3 files, 20 tests); `npm run lint` passed; `npm run build` passed.
- A disposable PostgreSQL 16 database was created from the committed `20261201113715_init` migration and seeded with `npm run seed`.
- Real browser smoke test: headless Chrome 158 was driven through the DevTools Protocol against the live Vite dev server (`http://127.0.0.1:5173`), the real Express API (`http://127.0.0.1:3000`), and PostgreSQL. All 17 checks passed:
  - unauthenticated `/inventory` redirects to `/login`;
  - the seeded admin signs in through the form and returns to `/inventory`;
  - the authenticated shell renders;
  - `document.cookie` does not expose `solarflow.sid` (HttpOnly);
  - `/api/auth/me` returns the safe user with no `passwordHash`;
  - password change rejects a wrong current password (`401`) and a reused password (`400`);
  - password change succeeds, returns no `passwordHash`, and the original password is restored;
  - a full page reload preserves the session;
  - account-menu sign-out returns to `/login`;
  - after logout, `/api/auth/me`, `/api/auth/logout`, and `/api/auth/password` all return `401`;
  - `/api/auth/register` returns `404 NOT_FOUND`;
  - a direct `/warranties` visit after logout redirects to `/login`.
- Session persistence across a real process restart: logged in through one server process, stopped it, started a second process against the same PostgreSQL database, and the original cookie still returned `200` from `/api/auth/me`; logout on the second process succeeded.
- The existing Supertest suite also proves cross-instance session persistence, cookie attributes, CORS, standard error shape, and the absence of registration.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T08-authentication.md`.
- No application code changes were required; no auth defects were found.

**Notes / decisions:**
- `/api/health` remains intentionally public as the liveness probe defined by T04. Every protected authentication route enforces the session; the acceptance check applies to those routes.
- The browser and process-restart checks used disposable infrastructure only; the Docker PostgreSQL container was removed after verification.
- The pre-existing root-lint tooling gap from T07 remains: the root `eslint.config.js` imports packages that are not installed at the repository root. Lint was run by temporarily exposing the client dev dependencies at the root; no source fix was needed. This is not introduced by `T08`.
- No specification files were modified, and no new blockers or ambiguities were introduced.

### T09 — Product CRUD backend

**Completed:** 2026-12-01 (recorded during the T10 ledger update)

**Verification:**
- The product module under `server/src/modules/products` implements create, list, get, update, and delete with the standard auth/error conventions.
- List responses include derived `available`, `isLowStock`, search by name/SKU, the `lowStock` filter, and pagination defaulting to 20 with a maximum of 100.
- Product updates reject direct `onHand`/`reserved` edits; referenced products return `409 CONFLICT` on delete.
- `server/tests/products.unit.test.js` and `server/tests/products.test.js` pass as part of the full 231-test server suite.

**Notes / decisions:**
- The ticket was already marked `[x]` and its code/tests were present when T10 began; this entry records that existing completion so the ledger is internally consistent.

### T10 — Inventory ledger and stock operations

**Completed:** 2026-12-01

**Verification:**
- Added `server/src/modules/inventory/` with `inventory.service.js`, `inventory.controller.js`, and `inventory.routes.js`, mounted at `/api/inventory`; every route requires a session.
- `inventoryService.applyMovement(tx, input)` implements all seven documented effects: `STOCK_IN` and `ADJUSTMENT` change `onHand`; `RESERVE`/`RETURN` change `reserved`; `CONSUME`/`DAMAGE` decrement both; `RELEASE` is audit-only. It validates the projected `onHand >= reserved >= 0` invariant before writing.
- `POST /api/inventory/stock-in` increases `onHand`, appends exactly one `STOCK_IN` movement, and writes an `INVENTORY_RECEIPT` activity row in the same transaction.
- `POST /api/inventory/adjustments` applies the signed delta, requires a reason, appends one `ADJUSTMENT` movement, and writes an `INVENTORY_ADJUSTMENT` activity row in the same transaction.
- Adjustments that would make `onHand < reserved` or `onHand < 0` return `409 INVALID_STATE`; validation failures return `400 VALIDATION_ERROR`; unknown products return `404 NOT_FOUND`. Rejected operations leave counters, movements, and activity unchanged.
- `GET /api/inventory/movements` returns `{ items, total }` newest-first with product context and supports `productId`, `type`, `from`, `to`, `page`, and `limit` (default 20, maximum 100). Date-only `to` values include the whole UTC day.
- No update or delete route or service operation exists for movement rows; a test asserts mutation routes return `404` and the service exposes no update/delete exports.
- `server`: `npm run lint` passed; `npm test` passed (13 files, 231 tests), including 49 inventory unit tests and 23 disposable-PostgreSQL Supertest tests.

**Notes / decisions:**
- Counter writes use an optimistic `updateMany` guarded by the counters that were read; a concurrent change returns `409 CONFLICT` instead of silently overwriting stock. This is covered by a unit test.
- The stock-in payload's `reference` and `notes` are combined into the ledger's free-text `reason` (the schema has no separate columns) and retained individually in the activity metadata.
- Stock-in and positive adjustments did **not** invoke the reservation allocator at T10 time. `T12` explicitly wires the allocator into those operations after `T11` defines it, so T10 keeps allocation out of scope; T12 completed that wiring.
- Extracted the shared pagination parser to `server/src/lib/pagination.js`; `products.service` re-exports it for compatibility, and the existing product suites still pass.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T11 — Reservation allocator deep module

**Completed:** 2026-12-02

**Verification:**
- Added `server/src/modules/inventory/reservationAllocator.js` exporting the transaction-safe `allocateReservations(tx, productIds?)` interface plus the pure helpers `computeDemand`, `planAllocations`, and `normalizeProductIds`.
- Allocation selects `APPROVED`, non-void invoice items ordered by `invoice.approvedAt ASC`, `invoice.id ASC`, `invoiceItem.id ASC`; demand is `max(0, quantity - consumedQty - reservedQty)`; each line reserves `min(demand, available)`.
- New reservations update `product.reserved` and `invoiceItem.reservedQty`, append one `RESERVE` movement per line with `referenceType: "INVOICE"` and the invoice id, and record an `INVENTORY_RESERVATION` activity event in the caller's transaction.
- The allocator returns `{ allocated, remainingShortages }`; `allocated` contains only new reservations, and `remainingShortages` reports partial and full unfilled demand with invoice, item, and product context.
- `productIds` accepts a single id or an array, removes duplicates, treats `undefined`/`null` as every product, and treats an empty array as a no-op.
- Idempotency is derived from the demand formula: an existing `reservedQty` reduces demand, so rerunning the allocator with unchanged stock writes nothing.
- Product-counter and invoice-item updates are guarded by the values that were read; concurrent changes return `409 CONFLICT`. A stale availability check inside `applyMovement` is also mapped to `409 CONFLICT` rather than leaking `INVALID_STATE`.
- `server`: `npm run lint` passed; `npm test` passed (15 files, 262 tests), including 23 unit tests and 8 disposable-PostgreSQL integration tests.
- Integration coverage proves FIFO ordering, partial reservations and shortages, idempotent reruns, new stock flowing to the oldest outstanding demand, pending/void exclusion, product filtering, approval-tie ordering, transaction rollback, and a concurrent-allocation smoke test.
- Unit coverage proves demand math, product-id normalization, planning across multiple products and partial stock, existing-reservation handling, ledger and activity writes, idempotency, conflict guards, and transaction-client enforcement.

**Notes / decisions:**
- `allocateReservations` requires a caller-provided Prisma transaction client and never opens its own transaction; a failed caller transaction leaves no product, invoice-item, movement, or activity writes.
- `planAllocations` is pure and assumes the query already applied FIFO ordering and the product filter; it is exported for focused unit testing.
- The allocator writes reservation ledger rows through `inventoryService.applyMovement`, keeping the seven documented movement effects in one place.
- `T12` will wire the allocator into stock-in, positive adjustments, and `POST /api/inventory/reservations/allocate`. Because the allocator imports `applyMovement` from `inventory.service`, adding the reverse import in T12 creates an ES-module cycle; function declarations make this safe in ESM, but T12 should keep the allocation call at the service boundary and verify the full suite. (Completed: T12 keeps the call at the service boundary and the full suite passes.)
- Lint was run with the pre-existing workaround of temporarily exposing `client/node_modules` at the repository root (removed afterwards); no source-level lint issue was found.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T12 — Inventory alerts and allocation API

**Completed:** 2026-12-02

**Verification:**
- Added `GET /api/inventory/alerts` returning `{ items, total }`. Alerts require `lowStockThreshold > 0` and `available = onHand - reserved <= lowStockThreshold`; a zero threshold disables alerts. Items use the product-list serializer, so they include `available`, `lowStockThreshold`, and `isLowStock`.
- Added `POST /api/inventory/reservations/allocate`, which runs `reservationAllocator.allocateReservations` in a transaction and returns `{ allocated, remainingShortages }`. The optional `{ productIds }` filter accepts a single id, a string id, or an array; duplicates are removed and an empty array is a no-op.
- Allocation payload validation rejects zero, negative, fractional, and non-numeric ids (including invalid entries inside an array) with `400 VALIDATION_ERROR`; a non-object payload is also rejected. Rejected requests write no reservations or movements.
- `stockIn` now invokes the allocator in the receipt transaction, and `adjustStock` invokes it only when `delta > 0`. Both responses include the allocation result and re-read the product so `product.onHand/reserved/available` reflect post-allocation counters.
- Manual allocation is idempotent: a second call without new stock returns `allocated: []`, keeps the same `remainingShortages`, and writes no additional movements or activity.
- `server/tests/inventory.test.js` now has 39 tests (16 new) covering alert boundaries (below, equal, above, threshold `0`, zero availability, availability vs. on-hand), FIFO manual allocation, shortages, idempotency, the product filter, empty-filter no-op, payload validation, auto-allocation after stock-in and positive adjustments, no allocation after a negative adjustment, and auth on both new routes.
- `server/tests/inventory.unit.test.js` now has 53 tests (4 new) covering the pure low-stock rule and allocation-payload normalization.
- Updated the existing allocator "new stock" test because stock-in now allocates automatically; the test asserts the receipt's allocation and verifies that a follow-up allocator run is a no-op with unchanged counters.
- `server`: `npm run lint` passed; `npm test` passed (15 files, 282 tests).

**Notes / decisions:**
- The allocator and `inventory.service` import each other. `inventory.service` imports `allocateReservations`/`normalizeProductIds`; the allocator imports `applyMovement`. The ESM function declarations are hoisted, so the cycle is safe, and the full suite covers the runtime path.
- The optional `productIds` filter is an additive convenience beyond the documented no-body allocation; the response contract remains `{ allocated, remainingShortages }`.
- Allocation runs after the receipt/adjustment activity event, so the feed shows the stock operation followed by any reservations it enabled.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T13 — Inventory frontend

**Completed:** 2026-12-02

**Verification:**
- Added `client/src/services/products.js`, `inventory.js`, and a shared `query.js` query-string helper. All inventory HTTP traffic goes through `services/api.js`; no component calls `fetch` directly or hardcodes an API host.
- Replaced the inventory placeholder with a live page: search by name/SKU, low-stock filter, 20-row server pagination, availability from the API, low-stock badges from `isLowStock`, product create/edit forms, stock-in and adjustment modals, and per-product movement history.
- Added shared `Modal`, `FormField`, and `StatusBadge` components. Modals close on Escape/overlay click, restore focus, and every input has a label; the product table scrolls horizontally rather than overflowing the page.
- Product edits never expose or submit `onHand`/`reserved`. Adjustment submission is blocked client-side until a non-zero delta and a reason are present, matching the server contract.
- Loading, empty, error-with-retry, and success states are implemented for the product list, forms, and movement history. Successful receipts include any units reserved for approved invoices.
- `client`: `npm test` passed (4 files, 27 tests), including 7 new RTL tests for list rendering, API availability/low-stock badges, search and low-stock filters, required product fields, adjustment reason validation, movement history, list error/retry, and product-create success.
- `client`: `npm run lint` passed; `npm run build` passed.
- Manual browser smoke test used a disposable local API stub (the environment still has no PostgreSQL service) behind the Vite dev server and headless Chrome. It passed: product rows render from the API; panel availability `8` and the Inverter `Low stock` badge match API data; receiving 3 units updated on-hand from 10 to 13 and showed success; an adjustment without a reason was blocked; a `-1` adjustment with a reason updated on-hand to 12; movement history showed the stock-in and adjustment reasons; and the layout had no page-level horizontal overflow at 1440, 900, and 600 px.
- `App.test.jsx` now supplies the inventory list response when the sign-in test lands on `/inventory`.

**Notes / decisions:**
- `product.isLowStock` and `available` are consumed directly from the product API response; the client does not recompute low-stock status with a different rule.
- The inventory page does not yet surface the `GET /api/inventory/alerts` list separately; row badges come from the same product serializer. The dashboard alert slice remains scheduled for `T37`.
- Movement history uses `GET /api/inventory/movements?productId=...` with 10-row pagination inside the modal rather than the product detail's recent-movement array, so history is not capped at the product detail limit.
- The browser smoke test used a contract-faithful stub because PostgreSQL is unavailable in this environment. Server-side product, ledger, allocation, and alert behavior remains covered by the existing Supertest suites.
- No server code, schema, migration, or specification file was modified; no new blockers or ambiguities were introduced.

### T14 — Inventory end-to-end verification

**Completed:** 2026-12-02

**Verification:**
- Added `server/tests/inventory.e2e.test.js`, which provisions a throwaway PostgreSQL database and drives the inventory slice through the real Express app: product creation, stock receipt, positive/negative adjustments, rejected invalid adjustments, low-stock alert boundaries (including the zero-threshold opt-out), FIFO manual allocation, partial reservation/shortage reporting, automatic allocation after stock-in, idempotent reruns, and newest-first movement history.
- The E2E test asserts `available = onHand - reserved` after every operation, verifies the stored product counters and invoice-item `reservedQty` values, and confirms rejected operations write no movement.
- `server`: `npm test` passed (16 files, 284 tests); `npm run lint` passed.
- `client`: `npm test` passed (4 files, 27 tests); `npm run lint` passed; `npm run build` passed.
- A headless-Chrome smoke test ran the live Vite client through the Vite `/api` proxy against the real Express API and PostgreSQL. All 12 checks passed: seeded login; product creation with the low-stock badge; receipt of 10 units triggering an 8-unit FIFO reservation with `onHand=10`, `reserved=8`, `available=2`; movement history showing the receipt and reserve; required adjustment reason and a successful `-1` adjustment; a second approved invoice, manual allocation of the last available unit, and an idempotent rerun with no extra movement; reload showing `onHand=9`, `reserved=9`, `available=0`; API availability invariant and alert inclusion; low-stock filtering; matching invoice-item reservations; and no horizontal overflow at 1440px/600px or browser runtime errors.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T14-inventory.md`.
- No application code changes were required; no inventory defects were found.

**Notes / decisions:**
- The invoice module is not implemented until T23, so the E2E test and browser smoke test create approved invoice fixtures directly through Prisma. These are verification fixtures only; no invoice endpoints or product behavior were added.
- The verification environment used a portable PostgreSQL 17.6 local cluster on `localhost:5432`; it was removed after verification. Server tests continue to use disposable databases and never touch development or production data.
- The committed E2E test complements the existing inventory integration tests by asserting the whole workflow and the availability invariant at each step, rather than individual endpoints in isolation.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T15 — Customer CRUD backend

**Completed:** 2026-12-02

**Verification:**
- Added `server/src/modules/customers/` (`customers.service.js`, `customers.controller.js`, `customers.routes.js`) and mounted it at `/api/customers`; every route requires a session.
- `GET /api/customers` supports case-insensitive `search` over name, email, and phone, returns `{ items, total }`, includes `quotationCount`/`invoiceCount`/`installationCount`, and paginates with the documented default 20 / maximum 100 via the shared parser.
- `POST /api/customers`, `GET /api/customers/:id`, `PATCH /api/customers/:id`, and `DELETE /api/customers/:id` implement the documented CRUD surface. Detail responses include newest-first quotation, invoice, and installation summaries in addition to the counts.
- Validation trims required name/address, treats optional email/phone as nullable, rejects invalid email formats and over-length values, and rejects empty updates. Invalid ids return `400 VALIDATION_ERROR`; unknown customers return `404 NOT_FOUND`.
- Deletion returns `409 CONFLICT` when the customer is referenced by any quotation, invoice, or installation (database `P2003` mapped to the standard error), and leaves the record intact. Unreferenced customers delete successfully.
- `server/tests/customers.unit.test.js` covers create/update validation, optional-field normalization, serialization counts, and id parsing. `server/tests/customers.test.js` provisions a disposable PostgreSQL database and covers auth on every route, create/trim/defaults, validation matrix, list counts, search by name/email/phone, pagination and the 100 limit, detail documents, update, missing/invalid ids, and reference-safe deletion for all three document types.
- `server`: `npm run lint` passed; `npm test` passed (18 files, 329 tests; 45 new customer tests).

**Notes / decisions:**
- The list response includes `invoiceCount` in addition to the spec's required quotation/installation counts, so the client can show all related-document totals consistently with the detail view.
- `GET /api/customers/:id` returns related document summaries (id, number, status, key dates) rather than only counts; no document module code was imported or duplicated.
- Search intentionally covers name, email, and phone; address is not searched. List ordering is `name ASC, id ASC` for stable pagination.
- `email` is optional but must be a valid address when supplied; `""`/whitespace normalizes to `null`. Name, phone, and address have documented service-level length limits.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T16 — Customer frontend

**Completed:** 2026-12-02

**Verification:**
- Added `client/src/services/customers.js` for list/get/create/update/delete. All customer HTTP traffic goes through `services/api.js`; no component calls `fetch` directly or hardcodes an API host.
- Replaced the customer placeholder with a live page: case-insensitive search across name/email/phone, 20-row server pagination, create/edit forms, and a delete confirmation dialog that surfaces the server's `409 CONFLICT` message for referenced customers.
- Added `client/src/lib/customerForm.js` with shared client-side validation for required name/address, optional valid email, and documented length limits. Optional email/phone fields are sent as `null` when cleared so edits can remove them.
- Added `client/src/components/customers/CustomerFormModal.jsx` and `CustomerDetailModal.jsx`, plus a reusable `ConfirmDialog`. The detail modal loads `GET /api/customers/:id` and shows contact details, created/updated dates, quotation/invoice/installation counts, and newest-first document summaries.
- Related document links are intentionally not rendered yet because the quotation, invoice, and installation modules are still placeholders; the detail modal states that links will appear when those modules are delivered.
- Loading, empty, error-with-retry, and success states are implemented for the list and detail views. All form controls have associated labels, and the table scrolls horizontally instead of overflowing the page.
- `client`: `npm test` passed (5 files, 37 tests), including 10 new RTL tests covering list counts, search, create validation/success, edit validation/success, clearing optional fields, detail documents, error/retry, and referenced/successful deletion.
- `client`: `npm run lint` passed; `npm run build` passed.
- Manual browser smoke test used a disposable PostgreSQL database, the real Express API, the Vite `/api` proxy, and headless Firefox 161. All 9 checks passed: seeded login; customer list rendered API data; related counts appeared; search narrowed the list to one matching customer and updated the result total; the detail modal showed contact information and all three document sections with zero counts; and the page had no horizontal overflow at 600 px.

**Notes / decisions:**
- The customer detail is a modal on `/customers` rather than a new route, matching the documented frontend route table, which lists only `/customers` for customer list/create/edit/related documents.
- The list includes invoice counts in addition to the specification's quotation/installation counts, consistent with the T15 API response.
- Related-document summaries are shown as text rather than links until their destination modules exist; this satisfies the ticket rule that links appear only when related modules exist.
- The browser check created two customers through the live API in a throwaway database, then dropped the database. No development data, server code, schema, migration, or specification file was modified.
- No new blockers or ambiguities were introduced.

### T17 — Customer end-to-end verification

**Completed:** 2026-12-02

**Verification:**
- Added `server/tests/customers.e2e.test.js`, which provisions a throwaway PostgreSQL database and drives the customer slice through the real Express app: create with trimmed input, list, case-insensitive search by name/email/phone, unmatched-search empty state, edit (including clearing the optional phone), and detail retrieval with updated contact data.
- The same E2E test creates quotation, invoice, and installation fixtures directly through Prisma (those modules are not implemented until T18/T23/T28), verifies list counts and newest-first detail summaries, and confirms deletion of the referenced customer returns `409 CONFLICT` without removing the record.
- Unreferenced customers delete successfully, unknown deletion returns `404 NOT_FOUND`, and the documented pagination default (20) and `limit > 100` rejection are covered.
- `server`: `npm test` passed (19 files, 332 tests); `npm run lint` passed.
- `client`: `npm test` passed (5 files, 37 tests); `npm run lint` passed; `npm run build` passed.
- A headless-Brave smoke test ran the live Vite client through the `/api` proxy against the real Express API and PostgreSQL. All 19 checks passed: unauthenticated redirect; seeded login; customer creation with three zero counts; case-insensitive search and empty state; edit with persisted nullable phone; detail contact information and empty document sections; a quotation fixture reflected as `QT-2026-0001`/`Draft` with a count of 1; referenced deletion showing the `409` message while the record survived; unreferenced deletion with success; no page-level horizontal overflow at 1440px/600px; no runtime or unexpected console errors; and the API still reporting the referenced customer with its quotation count.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T17-customers.md`.
- No application code changes were required; no customer defects were found.

**Notes / decisions:**
- Quotation, invoice, and installation fixtures are created directly through Prisma because their modules are still pending; they are verification fixtures only, and no document endpoints or customer behavior were added.
- The customer E2E test complements the T15 integration suite by asserting the whole workflow and reference protection end to end rather than individual routes in isolation.
- The smoke test used a disposable database, API process, and Vite process, all removed afterwards. No development data, schema, migration, or specification file was modified.
- No new blockers or ambiguities were introduced.

### T18 — Quotation backend core

**Completed:** 2026-12-02

**Verification:**
- Added `server/src/modules/quotations/` (`quotations.service.js`, `quotations.controller.js`, `quotations.routes.js`) and mounted it at `/api/quotations`; every route requires a session.
- `POST /api/quotations` creates a `DRAFT` with multiple items, snapshots each product's name and resolved unit price, computes line totals and the document total, and writes a `QUOTATION_CREATED` activity event in the same transaction.
- `GET /api/quotations` returns `{ items, total }`, supports `customerId`, `status`, and case-insensitive `search` over the quotation number and customer name, and paginates with the documented default 20 / maximum 100 via the shared parser.
- `GET /api/quotations/:id` returns the quotation with customer context, items, snapshots, and computed total. Unknown ids return `404 NOT_FOUND`; malformed ids return `400 VALIDATION_ERROR`.
- `PATCH /api/quotations/:id` is draft-only and can update the customer, `validUntil`, `notes`, and/or replace the complete item list. Non-draft quotations return `409 INVALID_STATE`; replacing items re-snapshots the current product name/price.
- Numbers use the UTC calendar year and the `QT-YYYY-0001` format. Generation runs inside the create transaction, takes a per-year `pg_advisory_xact_lock(1801, year)` so concurrent creates cannot reuse a sequence, and scans existing numbers for that year so the sequence resets on 1 January.
- Validation rejects missing/invalid customers and products (`404`), empty or duplicate item lists, zero/negative/fractional quantities, negative or over-precision prices, invalid `validUntil` dates, and empty updates. Missing products roll back the whole quotation and activity write.
- `server/tests/quotations.unit.test.js` covers totals (including decimal precision), item snapshots, yearly number formatting and reset, next-number selection, create/update validation, and id parsing.
- `server/tests/quotations.test.js` provisions a disposable PostgreSQL database and covers auth on every route, multi-item creation and totals, snapshot stability after product edits, unique sequential numbers, the activity event, transaction rollback, customer/product `404`s, the validation matrix, list ordering/filters/search/pagination, detail retrieval, draft item replacement, re-snapshotting, non-draft rejection, and missing/invalid ids.
- `server`: `npm run lint` passed; `npm test` passed (21 files, 403 tests; 71 new quotation tests).

**Notes / decisions:**
- `total` and each item's `unitPrice`/`lineTotal` are serialized as two-decimal strings, consistent with the project's `Decimal(12,2)` money convention; totals are calculated with `Prisma.Decimal` to avoid floating-point drift.
- An item's `unitPrice` is optional on create/update: an omitted or `null` value snapshots the product's current `unitPrice`, while an explicit value becomes the snapshot. Replacing a draft's item list intentionally takes fresh snapshots; editing only notes/validity/customer leaves existing snapshots untouched.
- Search covers the quotation number and customer name; address and product names are not searched. List ordering is newest-first (`createdAt DESC`, `id DESC`) for stable pagination.
- The per-year advisory lock returns PostgreSQL `void`, which Prisma cannot deserialize directly; the query selects a supported integer from a locking subquery instead.
- Approval, rejection, validity extension, conversion, and PDF output remain out of scope for T18 and are delivered by T19/T20.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T19 — Quotation approval and rejection

**Completed:** 2026-12-02

**Verification:**
- Added `POST /api/quotations/:id/approve`, `POST /api/quotations/:id/reject`, and `PATCH /api/quotations/:id/validity` to the quotation module; all three require a session.
- Approval accepts a required `customerApprovedAt` timestamp and, in one owner-confirmed transition, sets `status: APPROVED`, records the supplied `customerApprovedAt`, and records `approvedAt` at the moment of approval. It returns the serialized quotation with both timestamps.
- Approval is allowed only from `DRAFT`; expired quotations (`validUntil < now`) return `409 INVALID_STATE` with a `validUntil` detail and leave the quotation, timestamps, and activity unchanged. Quotations with no `validUntil` never expire.
- `PATCH /api/quotations/:id/validity` requires a valid `validUntil` and is allowed only for `DRAFT` or `APPROVED`; `REJECTED` and `CONVERTED` return `409 INVALID_STATE`. Extending an expired draft to a future date allows a subsequent approval.
- Rejection is terminal. It is allowed from `DRAFT` or `APPROVED`; rejected and converted quotations cannot be approved, rejected again, or renewed, and each returns `409 INVALID_STATE`.
- Approval writes one `QUOTATION_APPROVED` activity event in the same transaction with the quotation number, customer, item count, total, and ISO `customerApprovedAt`/`approvedAt` metadata. Rejection and validity changes add no new activity type because the schema defines none.
- Status changes use guarded `updateMany` writes (`status` must still be the expected value), so a concurrent second approval or rejection returns `409` instead of double-writing.
- `server/tests/quotations.unit.test.js` gained tests for approval/validity input validation, non-object payloads, and expiry boundaries (none, past, future, exact instant). `server/tests/quotations.test.js` gained Supertest coverage for approval timestamps and the activity event, missing/invalid `customerApprovedAt`, expiry blocking and recovery via validity extension, invalid approval transitions, terminal rejection from draft and approved states, converted rejection, validity extension for draft/approved, rejected/converted validity rejection, input validation, unknown ids, and authentication on all three new routes.
- `server`: `npm run lint` passed; `npm test` passed (21 files, 439 tests; 36 new quotation tests). Targeted quotation suites passed (2 files, 107 tests).

**Notes / decisions:**
- Approval is a single owner-confirmed action (`POST .../approve` with `customerApprovedAt`) rather than a two-step customer/owner flow, matching the API contract and the acceptance requirement to record both timestamps.
- `customerApprovedAt` is required and must be a valid date; the service does not invent a timestamp when it is missing. `approvedAt` is always server-generated.
- Rejection is allowed after approval but before conversion; `CONVERTED` is terminal alongside `REJECTED`.
- The validity endpoint accepts any valid date. Approval and future conversion still enforce the expiry rule at execution time, so an extension into the past cannot bypass the guard.
- `ASM-01` remains in force: renewal is modeled as extending `validUntil`; no new quotation is created.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T20 — Quotation PDF

**Completed:** 2026-12-02

**Verification:**
- Added `server/src/modules/pdf/pdfService.js` with `renderQuotation(quotation)` and `formatPdfDate(value)`. The service uses PDFKit to render a branded A4 quotation from already-loaded document data: quotation number, status, issue/validity dates, customer name/contact, item descriptions, quantities, unit prices, line amounts, total, notes, and page numbering.
- Added authenticated `GET /api/quotations/:id/pdf`. It loads the quotation through the existing quotation service (which includes stored `nameSnapshot`/`unitPrice` item rows) and returns `200` with `application/pdf`, `Content-Disposition: attachment; filename="<number>.pdf"`, and a content length.
- The PDF service never queries products, so product renames and price edits cannot alter an existing quotation PDF. It also contains no generation timestamp, so repeated downloads of an unchanged quotation have stable extracted text.
- Generation failures are wrapped in `HttpError(500, "PDF_ERROR", "Unable to generate quotation PDF")`; quotation lookup/validation failures still return their existing `404 NOT_FOUND` / `400 VALIDATION_ERROR` responses.
- Added `server/tests/pdf.unit.test.js`: renders a PDF and extracts text with `pdf-parse`, verifies document metadata/customer/item/price/total content, verifies PDF signature, covers `formatPdfDate` UTC and fallback behavior, and injects a failing document factory to prove the `PDF_ERROR` mapping.
- Added `server/tests/quotations.pdf.test.js`: provisions a disposable PostgreSQL database and verifies authentication, `application/pdf` content type, attachment filename, PDF signature, extracted number/customer/snapshot/prices/totals/notes, stable text before and after a product rename/price change, absence of the new product name/price, and standard `404`/`400` errors for missing/malformed ids.
- `server`: `npm run lint` passed; `npm test` passed (23 files, 446 tests, including 7 new PDF tests).
- No client files changed, so the client suite/build were not required for this backend-only ticket.

**Notes / decisions:**
- `pdfkit@^0.21.0` is now a server runtime dependency; `pdf-parse@^2.4.5` is a dev dependency used only to extract text in tests.
- The PDF route reuses `quotationService.getQuotation`, which loads stored quotation items and customer contact data but does not join live product records. No product name or price is re-read during rendering.
- Customer address is not included because the quotation serialization does not expose it; the PDF shows customer name, email, and phone, which satisfies the documented "customer" content requirement. Adding address would require expanding the quotation API response and was left out of this ticket's scope.
- The renderer supports multi-page item tables and draws page numbers via PDFKit's buffered pages. Long notes continue in normal PDFKit flow.
- `npm audit` still reports the pre-existing `cross-spawn` (via eslint/prisma) and Prisma `effect` advisories; the newly added PDF dependencies add no reported advisories.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T21 — Quotation frontend

**Completed:** 2026-12-02

**Verification:**
- Added `client/src/services/quotations.js` for list/get/create/update/approve/reject/validity/convert plus a `quotationPdfUrl` helper. Every request goes through `apiRequest`, so the session cookie, normalized errors, and `VITE_API_URL` handling stay centralized.
- Replaced the three quotation placeholders with live pages: `QuotationsPage` (case-insensitive search, status filter, 20-row pagination, status/expired badges, loading/empty/error states), `QuotationNewPage` (builder), and `QuotationDetailPage` (summary, snapshot items, notes, customer contact, actions).
- Added `client/src/lib/quotationForm.js` for money/date formatting, expiry detection, form/payload mapping, and validation mirroring the server: required customer, at least one line, unique products, positive integer quantities, optional non-negative prices with at most two decimals, and a 2000-character notes limit.
- The builder loads up to 100 customers and products, supports multiple product lines, quantity edits, optional unit-price overrides (blank snapshots the current product price), live line and quotation totals, add/remove lines, and both create and draft-edit flows. A date-only validity value is sent as the end of that UTC day.
- The detail page records `customerApprovedAt` in an approval modal, confirms terminal rejection with a reason-free confirmation, and extends validity for `DRAFT`/`APPROVED` quotations. While `validUntil < now`, Approve is disabled and Convert is hidden; a future validity re-enables approval and reappears conversion for approved quotations.
- PDF download is an authenticated link to `/api/quotations/:id/pdf` opened in a new tab, so the browser sends the session cookie and handles the attachment.
- Added 16 RTL tests across `QuotationsPage.test.jsx`, `QuotationNewPage.test.jsx`, and `QuotationDetailPage.test.jsx`, covering list filtering/pagination/expiry, builder totals and payloads, customer/product/duplicate validation, approval payload and success state, rejection, conversion navigation, expired gating and validity extension, draft editing, PDF link/target, and error retries.
- `client`: `npm run lint` passed; `npm test` passed (8 files, 53 tests; 16 new quotation tests); `npm run build` passed (`337.74 kB` JS, `18.90 kB` CSS).
- `npm.cmd run dev` under a headless-Chrome smoke run against a stub API through the Vite proxy passed 10 checks: list/expired badge, builder lookups, live totals, draft creation, PDF endpoint download, approval, expired approval blocking, validity renewal, and no page-level horizontal overflow at 1440 px and 600 px. PostgreSQL is not running locally, so the manual UI pass used a fetch-compatible stub rather than the live database; T22 will repeat the flow against real PostgreSQL.

**Notes / decisions:**
- `POST /api/quotations/:id/convert` is documented and required by T21's detail view, but its backend lands in T23. The button is shown for approved, unconverted, unexpired quotations and calls the documented service; while T23 is pending the route returns `404`, and the UI reports that conversion will be available once the invoice module is enabled instead of crashing. Approval, rejection, validity, and PDF are fully backed today.
- Convert visibility follows the acceptance wording exactly: only approved, unconverted, and unexpired quotations show the action. Approval remains visible but disabled for expired drafts so the blocked state is explicit; the expired banner and Extend validity action explain the remedy.
- The builder's lookup selectors load the first 100 customers/products using the documented maximum page size. A search picker was not added; this is sufficient for MVP-scale data and can be upgraded when customer/product volumes grow.
- Reject and convert use the shared `ConfirmDialog`; it gained a `confirmVariant` prop so conversion can use a primary confirmation while destructive rejection keeps the danger button. Existing customers callers are unchanged because the default stays `danger`.
- No hardcoded quotation figures remain, and no direct `fetch` calls or hardcoded API hosts were introduced in pages/components.
- No server files, schema changes, migrations, or specification files were modified. No new blockers or ambiguities were introduced.

### T22 — Quotation end-to-end verification

**Completed:** 2026-12-02

**Verification:**
- Added `server/tests/quotations.e2e.test.js`, which provisions a throwaway PostgreSQL database and drives the quotation slice through the real Express app: customer/product creation, multi-item draft creation, list/search/status filtering, draft editing with item replacement, approval with both timestamps, non-draft edit rejection, PDF download and text extraction, product rename/price change with snapshot stability, expired approval blocking and validity extension, terminal rejection, and list pagination.
- The E2E test verifies the yearly `QT-YYYY-0001` number, stored item snapshots, recomputed totals, both activity events (`QUOTATION_CREATED`, `QUOTATION_APPROVED`), the standard `409 INVALID_STATE` transitions, the `REJECTED` PDF status, and that the approved PDF text is identical before and after a source product rename/price change.
- `server`: `npm test` passed (24 files, 450 tests); `npm run lint` passed.
- `client`: `npm test` passed (8 files, 53 tests); `npm run lint` passed; `npm run build` passed (`337.74 kB` JS, `18.90 kB` CSS).
- A headless-Chrome smoke test ran the live Vite client through the `/api` proxy against the real Express API and PostgreSQL. All 16 checks passed: unauthenticated redirect; seeded login; live list with expired badge; builder lookups and live totals; draft creation; PDF link and snapshot content; draft editing; approval with customer timestamp; product-change snapshot stability and unchanged PDF; expired approval blocking; validity extension; terminal rejection; API state confirmation; no page-level horizontal overflow at 1440px/600px; and no browser runtime errors.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T22-quotations.md`.
- No application code changes were required; no quotation defects were found.

**Notes / decisions:**
- Invoice conversion remains out of scope for T22 and is delivered by T23; the verification covered the quotation lifecycle through approval, PDF output, and rejection.
- The verification environment used a disposable PostgreSQL 19 cluster on `127.0.0.1:55432`; it was removed after verification. Server tests continue to use disposable databases and never touch development or production data.
- The committed E2E test complements the existing quotation integration and PDF suites by asserting the whole workflow and snapshot/PDF stability across product changes rather than individual routes in isolation.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T23 — Invoice conversion and read API

**Completed:** 2026-12-03

**Verification:**
- Added `server/src/modules/invoices/` (`invoices.service.js`, `invoices.controller.js`, `invoices.routes.js`) and mounted authenticated reads at `/api/invoices`. `POST /api/quotations/:id/convert` is registered on the quotation router and delegates to the invoice service.
- Conversion accepts only an `APPROVED`, unconverted, unexpired quotation. It copies the customer and each stored quotation item snapshot (product, name, quantity, price), creates one `PENDING` invoice, marks the quotation `CONVERTED`, and records an `INVOICE_ISSUED` activity event in the same transaction. The status change is a guarded `updateMany`, so a duplicate or concurrent conversion returns `409 INVALID_STATE` and writes no second invoice.
- Invoice numbers use the UTC calendar year and `INV-YYYY-0001`, take a per-year `pg_advisory_xact_lock(1802, year)` on a separate namespace from quotations, and scan existing numbers for the year so the sequence resets on 1 January.
- `GET /api/invoices` returns `{ items, total }`, supports `customerId`, `status`, and `shortage` filters, and paginates with the shared default 20 / maximum 100. `GET /api/invoices/:id` returns items with `reservedQty`, `consumedQty`, `returnedQty`, `damagedQty`, `remainingDemand`, and `hasShortage`, plus invoice-level reservation aggregates and the computed total.
- `hasShortage` is `true` only for `APPROVED` invoices with at least one line whose `quantity - consumedQty - reservedQty > 0`. Pending invoices have not attempted reservation, and void invoices retain history but are no longer outstanding.
- No `PATCH` or `DELETE` route exists for invoices; both return `404 NOT_FOUND`, preserving invoice immutability.
- `server/tests/invoices.unit.test.js` covers snapshot copying, totals, remaining-demand and shortage computation across pending/approved/void states, serialization, yearly number formatting and reset, id validation, and shortage-filter validation.
- `server/tests/invoices.test.js` provisions a disposable PostgreSQL database and covers auth on every invoice endpoint, conversion with item snapshots and the activity event, duplicate/draft/rejected/expired conversion rejection, validity-extension recovery, snapshot stability after product changes, sequential yearly numbers, detail reads and reservation aggregates, shortage computation before/after approval, list ordering and filters, shortage filtering, pagination default/maximum, immutability, and filter/id validation.
- `server`: `npm run lint` passed; `npm test` passed (26 files, 485 tests; 35 new invoice tests).

**Notes / decisions:**
- Conversion returns the serialized invoice directly with `201`, consistent with other creation endpoints; the T21 client already accepts either a direct invoice or an `{ invoice }` wrapper.
- `hasShortage` is status-gated rather than a raw `reservedQty < quantity` comparison, so newly converted pending invoices are not falsely flagged and void invoices do not report outstanding demand.
- The `shortage` list filter is applied in memory after loading the filtered candidate set because the condition spans multiple counters; the unfiltered path keeps database-level pagination.
- Invoice listing intentionally supports only the documented `customerId`, `status`, and `shortage` filters; no search parameter was added.
- At `T23`, the invoice read API was live but the invoice page remained a placeholder; approval, reservation, and void were still `T24` scope. The page became live in `T26`.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T24 — Invoice approval, reservation, and void

**Completed:** 2026-12-03

**Verification:**
- Added authenticated `POST /api/invoices/:id/approve` and `POST /api/invoices/:id/void` with controller and router wiring. Approval accepts only `PENDING` invoices and returns `{ invoice, allocation }`; void returns the same shape and requires `{ reason }`.
- Approval claims the `PENDING → APPROVED` transition with a guarded `updateMany`, sets `approvedAt`, and runs `reservationAllocator.allocateReservations` inside the same transaction for the invoice's product ids. FIFO ordering still serves older approved demand first, and partial reservations leave the invoice with `hasShortage: true`.
- Void is terminal and allowed from `PENDING` or `APPROVED`. It requires a non-empty, trimmed reason of at most 500 characters and rejects missing/blank/non-string/over-long input with `400 VALIDATION_ERROR`.
- Void is blocked with `409 INVALID_STATE` while any linked installation is `PENDING`, `SCHEDULED`, or `IN_PROGRESS`, or while any linked installation item has `outstandingReleased = releasedQty - consumedQty - returnedQty - damagedQty > 0`. Rejected voids leave the invoice, reservations, ledger, and activity untouched.
- Void releases only each item's remaining `reservedQty` through `RETURN` movements (the only movement that reduces `reserved` without changing `onHand`), resets `invoiceItem.reservedQty` to `0` with guarded writes, and preserves `consumedQty`, `returnedQty`, and `damagedQty`. Freed availability is immediately reallocated to other outstanding approved invoices in FIFO order.
- Void records one `INVOICE_VOIDED` activity event with invoice number, customer, reason, total, released quantity, per-item release details, reallocated quantity, and `voidedAt`. Invoices remain immutable: no `PATCH` or `DELETE` route was added.
- `server/tests/invoices.unit.test.js` gained 7 tests for void payload validation, outstanding-released math, active-installation and unreconciled-release blockers, the allowed completed/cancelled case, and release-plan history retention.
- `server/tests/invoices.test.js` gained 10 disposable-PostgreSQL tests covering approval FIFO reservations and `approvedAt`, partial reservation/shortage then stock-in reallocation, non-pending approval rejection, void release with history retention and the activity event, pending-invoice void, required reason, active-installation blocking for all three statuses, unreconciled-release blocking and reconciliation recovery, reallocation of freed stock, invalid ids, and auth on both new routes.
- `server`: `npm run lint` passed; `npm test` passed (26 files, 502 tests). The suite ran against a throwaway PostgreSQL 17.6 cluster on `localhost:5432` that was removed after verification.

**Notes / decisions:**
- Voiding is permitted from `PENDING` as well as `APPROVED`; `VOID` is terminal. The API specification only mandates the installation/released-stock guards, and allowing a pending invoice to be voided avoids stranding an erroneously converted invoice that has no edit or delete endpoint.
- Reservation release uses `RETURN` movements rather than `RELEASE`, because `RELEASE` is audit-only per `AD-05` and does not change `reserved`. The `RETURN` entry carries `referenceType: "INVOICE"` and the invoice id, and the single `INVOICE_VOIDED` activity row summarises the release.
- Approval and void responses return `{ invoice, allocation }` so callers can show what was reserved or reallocated without a second request; reads continue to return the invoice directly.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T25 — Invoice PDF

**Completed:** 2026-12-03

**Verification:**
- Added `pdfService.renderInvoice(invoice, options?)` using the existing PDFKit helpers. It renders a branded A4 invoice from already-loaded document data: invoice number, status, issue/approved dates, customer name/contact, item descriptions, quantities, unit prices, line amounts, total, and page numbering. Void invoices also show the void date.
- Added authenticated `GET /api/invoices/:id/pdf`. It loads the invoice through `invoiceService.getInvoice` (including stored `nameSnapshot`/`unitPrice` item rows) and returns `200` with `application/pdf`, `Content-Disposition: attachment; filename="<number>.pdf"`, and a content length.
- The PDF service never queries products, so product renames and price edits cannot alter an existing invoice PDF. It contains no generation timestamp, so repeated downloads of an unchanged invoice have stable extracted text.
- Generation failures are wrapped in `HttpError(500, "PDF_ERROR", "Unable to generate invoice PDF")`; invoice lookup/validation failures still return their existing `404 NOT_FOUND` / `400 VALIDATION_ERROR` responses.
- Refactored the generic PDF helpers (page header, customer/details block, footer, document factory) so quotation and invoice templates share layout code without changing the quotation output.
- `server/tests/pdf.unit.test.js` gained 3 tests for invoice metadata/customer/snapshot/price/total/status rendering, void-date inclusion, and `PDF_ERROR` mapping.
- `server/tests/invoices.pdf.test.js` provisions a disposable PostgreSQL database and verifies authentication, `application/pdf` content type, attachment filename, PDF signature, extracted number/customer/snapshot/prices/totals/status, stable text before and after a product rename/price change, absence of the new product name/price, and standard `404`/`400` errors for missing/malformed ids.
- `server`: `npm run lint` passed; `npm test` passed (27 files, 509 tests, including 7 new invoice PDF tests). The suite ran against a disposable PostgreSQL 16 container on `localhost:5432` that was removed after verification.
- No client files changed, so the client suite/build were not required for this backend-only ticket.

**Notes / decisions:**
- Invoice PDFs intentionally show only immutable business fields and item snapshots. Reservation counters (`reservedQty`, `consumedQty`, `hasShortage`) are operational state, not part of the issued customer document, so they are not printed.
- The PDF status reflects the invoice at render time (`PENDING`, `APPROVED`, or `VOID`). This is the only field that can change after issuance, and product changes cannot affect either the snapshot content or the status.
- The existing `formatPdfDate` helper is reused for all invoice dates, keeping the UTC date formatting identical to quotations.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T26 — Invoice frontend

**Completed:** 2026-12-03

**Verification:**
- Added `client/src/services/invoices.js` for list/get/approve/void plus an `invoicePdfUrl` helper. All requests go through `apiRequest`, so the session cookie, normalized errors, and `VITE_API_URL` handling stay centralized.
- Replaced both invoice placeholders with live pages. `InvoicesPage` renders customer/status/shortage filters, 20-row pagination, status and shortage badges, reserved/ordered progress, and links to each invoice. `InvoiceDetailPage` renders an immutable read-only banner, summary, customer contact, shortage warning with per-item shortages, reservation progress, item-level reserved/consumed/returned/damaged/still-needed quantities, and PDF download.
- Approval uses the shared `ConfirmDialog`; voiding uses a dedicated `VoidInvoiceModal` that requires a non-empty reason of at most 500 characters and confirms the permanent action. Success messages, loading, empty, error-with-retry, and disabled-action states are implemented.
- Added `client/src/lib/invoiceForm.js` for status labels/tones, approval and void eligibility, blocker access, void-reason validation, reservation summaries/progress, and money/date formatting.
- Added `client/src/styles/invoices.css` and imported it from `styles/index.css`; table, summary, shortage, progress, and action layouts remain usable at 1440px and 600px.
- To satisfy the disable-void requirement before `T28` exists, the invoice detail API now returns additive `canVoid` and `voidBlockers` fields computed from linked installation statuses and `outstandingReleased`. `computeVoidBlockers` was extracted from `findVoidBlocker`; `getInvoice` and the approve/void responses load installations and serialize voidability, while list/conversion responses remain unchanged.
- `client/src/pages/InvoicesPage.test.jsx` (4 tests) and `client/src/pages/InvoiceDetailPage.test.jsx` (6 tests) cover list/filter/pagination data, shortage badges, immutable display, PDF link, approval confirmation and success, required void reason, void payload/success, disabled void with blocker explanation, and error retries.
- `server/tests/invoices.unit.test.js` gained 3 tests for conditional voidability serialization, multiple blockers, and void eligibility. `server/tests/invoices.test.js` gained assertions that detail responses expose `canVoid`/`voidBlockers` and that active installations and unreconciled released stock are reported.
- `client`: `npm run lint` passed; `npm test` passed (10 files, 63 tests; 10 new); `npm run build` passed (`356.70 kB` JS, `22.53 kB` CSS).
- `server`: `npm run lint` passed; `npm test` passed (27 files, 512 tests).
- A headless-Brave smoke test ran the live Vite client through the `/api` proxy against the real Express API and PostgreSQL. All 39 checks passed: unauthenticated redirect and login; live list with pending/approved/void data and shortage badges; customer/status/shortage filters; immutable detail with a PDF link and no edit control; approval confirmation reserving stock; empty-reason void rejection followed by a successful reasoned void; a shortage invoice with an active installation fixture showing a disabled void button and both blocker explanations; 40% reservation progress; and no page-level horizontal overflow at 1440px or 600px.
- The fixture installation was created directly through Prisma because installation endpoints are not implemented until `T28`; it is verification-only and no installation behavior was added.

**Notes / decisions:**
- The invoice list has no create action because invoices are issued only by converting an approved quotation; the empty state links to quotations instead.
- The detail API's `canVoid`/`voidBlockers` fields are additive read-only support required to disable void with an explanation before installation endpoints exist. The server still enforces the guards in `voidInvoice`, and no invoice update/delete route was added.
- The list response continues to omit voidability to avoid joining installations for every row; the detail page is the only place where void is offered.
- The browser smoke test used a disposable PostgreSQL database, API process, Vite process, and Brave profile, all removed afterwards. No development data, schema, migration, or specification file was modified.
- No new blockers or ambiguities were introduced.

### T27 — Invoice end-to-end verification

**Completed:** 2026-12-03

**Verification:**
- Added `server/tests/invoices.e2e.test.js`, which provisions a throwaway PostgreSQL database and drives the invoice slice through the real Express app: two approved quotations converted to invoices, FIFO approval with a one-unit partial reservation, a later invoice left fully short, a stock receipt allocating oldest-first and clearing the older shortage, an idempotent manual allocation, and a reasoned void that releases the older reservation and immediately reallocates a unit to the newer invoice.
- The E2E test verifies `INV-YYYY-0001`/`0002` yearly numbers, copied customer/item snapshots and totals, `reservedQty`, `remainingDemand`, and `hasShortage` before and after each step, the shortage list filter, product counters (`onHand = 3`, `reserved = 2`), per-invoice `RESERVE` totals, the void `RETURN` movement, the `INVOICE_ISSUED`/`INVOICE_VOIDED` activity events, the void activity metadata (`releasedQuantity: 2`, `reallocatedQuantity: 1`), and that the voided invoice remains readable with its original history.
- `server`: `npm test` passed (28 files, 513 tests); `npm run lint` passed.
- `client`: `npm test` passed (10 files, 63 tests); `npm run lint` passed; `npm run build` passed (`356.70 kB` JS, `22.53 kB` CSS).
- A headless-Brave smoke test ran the live Vite client through the `/api` proxy against the real Express API and PostgreSQL. All 24 checks passed: unauthenticated redirect and login; quotation conversion through the UI; immutable detail and PDF link; approval with a one-unit partial reservation and shortage banner; inventory receipt of two units with automatic reservation; shortage cleared on return; idempotent manual reallocation with no new movements; empty-reason void rejection; reasoned void with the permanent banner and retained history; product counters and ledger evidence; PDF still served for the voided record; empty shortage list; void status in the list; no page-level horizontal overflow at 1440px/600px; and no runtime exceptions.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T27-invoices.md`.
- No application code changes were required; no invoice defects were found.

**Notes / decisions:**
- The committed E2E test uses two invoices to prove FIFO ordering explicitly: the first-approved invoice receives the only available unit, and after the void its released stock is reallocated to the remaining outstanding invoice.
- The browser smoke test uses the UI for quotation conversion, invoice approval, inventory stock receipt, manual reallocation verification through the API, and voiding; customer, product, and approved-quotation setup use the real API so the check stays focused on the invoice workflow.
- The verification environment used a disposable PostgreSQL 18.6 database on `localhost:5432`; it was removed afterwards. Server tests continue to use disposable databases and never touch development or production data.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T28 — Installation creation and status API

**Completed:** 2026-12-03

**Verification:**
- The installation module (`server/src/modules/installations/`) already contained the T28 implementation from prior commits; no application code changes were required.
- Authenticated `GET /api/installations`, `POST /api/installations`, `GET /api/installations/:id`, and `PATCH /api/installations/:id` are mounted and require a session.
- Creation supports invoice-backed lines (`invoiceItemId`) and standalone lines (`productId`), rejects mixed line types, duplicate lines, missing customers/products/invoice items, void invoices, customer/invoice mismatches, and quantities above the invoice item quantity. One invoice item cannot be reused by another non-cancelled installation.
- `PATCH` allows only `PENDING → SCHEDULED → IN_PROGRESS`; terminal states are rejected and reserved for `/complete` and `/cancel`. `scheduledFor` and `notes` are validated and can be cleared.
- Numbers use the global `INS-0001` format, generated inside the create transaction under `pg_advisory_xact_lock(1803, 0)`.
- Creation writes `INSTALLATION_CREATED`; status changes write `INSTALLATION_STATUS_CHANGED`, both through `activityService` in the caller transaction.
- List supports `status` and `customerId` filters with the documented default 20 / maximum 100 pagination. Detail includes product and invoice references, `outstandingReleased`, `releasable`, and generated warranties.
- `server/tests/installations.unit.test.js` passed (38 tests) covering create/update validation, line mixing, quantity rules, transitions, numbering, serialization, and standalone movement effects.
- `server/tests/installations.e2e.test.js` passed (7 tests) against a disposable PostgreSQL 19 cluster on `127.0.0.1:55433`, covering both installation types, `INS` numbering, filters/pagination, auth, status transitions, activity events, and the downstream stock lifecycle.
- `server`: `npm run lint` passed; `npm test` passed 558 tests across 30 files, with one cleanup-hook timeout in `quotations.e2e.test.js` under full parallel load that passed when rerun alone.
- `client`: `npm run lint` passed; `npm test -- --maxWorkers=1` passed 74 tests across 12 files.
- The disposable PostgreSQL cluster was stopped and removed after verification; the development database was not touched.

**Notes / decisions:**
- T28 was implemented together with the downstream installation work in earlier commits; this entry records the verified T28 scope only. T31 and T32 were later verified and recorded in their own entries.
- Invoice-backed creation requires the invoice's customer to match and rejects `VOID` invoices; it does not require the invoice to be approved, matching the API contract's only stated status restriction.
- `PATCH` is the only status-mutating route up to `IN_PROGRESS`; completion and cancellation remain dedicated endpoints so inventory reconciliation cannot be bypassed.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T29 — Release, consume, return, and damage API

**Completed:** 2026-12-03

**Verification:**
- The installation action implementation (`server/src/modules/installations/`) already contained the T29 endpoints from prior commits; no application code changes were required. Authenticated `POST /api/installations/:id/release`, `/consume`, `/return`, and `/damage` are mounted on the installation router.
- Invoice-backed release is audit-only: `releasable = min(invoiceItem.reservedQty - outstandingReleased, quantity - releasedQty)`, and `onHand`/`reserved` are unchanged. Standalone release is capped by the planned quantity and requires `available >= quantity`; it deducts `onHand` through a standalone `RELEASE` movement.
- Consume records actual installed quantities without changing `onHand` or `reserved`, for either line type, and rejects quantities above `outstandingReleased`.
- Invoice-backed return reduces `reserved`, decrements `invoiceItem.reservedQty`, increments `returnedQty`, writes a `RETURN` movement, and re-runs FIFO allocation. Standalone return restores `onHand`, increments `returnedQty`, writes a `RETURN` movement, and re-runs allocation so the restored availability can satisfy outstanding invoices.
- Invoice-backed damage deducts `onHand` and `reserved`, decrements `invoiceItem.reservedQty`, increments `damagedQty`, writes a reasoned `DAMAGE` movement, and re-runs allocation. Standalone damage writes off already-released units without a second deduction. Every damage item requires a non-empty reason of at most 500 characters.
- All action batches run in one transaction and use optimistic guards on installation items, invoice items, and product counters. A valid first line followed by an over-quantity line rolls the whole batch back with no movements or counter changes.
- Added three focused E2E cases in `server/tests/installations.e2e.test.js`: invoice-backed return with reservation release and reallocation, standalone return with `onHand` restoration and reallocation to an outstanding invoice, and over-quantity/rollback plus damage-reason validation. Extended the auth test to cover all four action routes.
- `server/tests/installations.unit.test.js` already covers every movement effect, standalone counter effects, outstanding/releasable math, and action/damage validation.
- `server`: `npm run lint` passed; `npm test` passed (30 files, 561 tests). Targeted installation suites passed (2 files, 48 tests).
- The test suite ran against a disposable PostgreSQL 17.6 cluster on `127.0.0.1:55432`; the cluster was stopped and removed after verification. The development database was not touched.

**Notes / decisions:**
- The T29 implementation matches the explicit demand formula in `docs/03-business-rules.md` §2: `max(0, quantity - consumedQty - reservedQty)`. Because `returnedQty` is not subtracted from demand, an invoice-backed return releases the reservation and then the allocator may immediately re-reserve the freed unit for the same still-approved invoice. The net `reserved` counter can therefore remain unchanged while demand exists; the release and reallocation are still applied and observable in the ledger. This is recorded as an observation, not a new blocker, because the behavior follows the documented formula.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T30 — Installation completion and warranty creation

**Completed:** 2026-12-03

**Verification:**
- The completion/warranty implementation in `server/src/modules/installations/` and `server/src/modules/warranties/` was already present from prior commits; no application code changes were required.
- `POST /api/installations/:id/complete` requires `IN_PROGRESS` status and zero `outstandingReleased` on every line, returning `409 INVALID_STATE` otherwise and leaving the installation, stock, warranties, and activity untouched.
- Completion claims `COMPLETED` with a guarded `updateMany`, sets `completedAt`, applies `CONSUME` movements only for invoice-backed consumed quantities (`onHand -= q`, `reserved -= q`, `invoiceItem.reservedQty -= q`, `invoiceItem.consumedQty += q`), and leaves standalone lines untouched because their stock was already deducted at release. Zero-consumed lines are skipped.
- `warrantiesService.createForInstallation(tx, installation, completedAt)` creates exactly one warranty per consumed line using `product.defaultWarrantyMonths`, `startDate = completedAt`, and calendar-month expiry with month-end clamping. The completion response re-reads the installation with warranties, so the generated warranties are exposed.
- `POST /api/installations/:id/cancel` accepts an optional reason, claims `CANCELLED` from any active status, applies `CONSUME` for invoice-backed consumed quantities, returns the remaining `outstandingReleased` units through `RETURN`, leaves standalone consumption already deducted at release, re-runs allocation for restored availability, and records `INSTALLATION_CANCELLED` with the reason and reconciliation details.
- Completion and cancellation each run in one transaction with optimistic guards; a second completion or cancellation returns `409 INVALID_STATE` and cannot duplicate warranties or movements. Completion writes `INSTALLATION_COMPLETED` (plus an `INVENTORY_DEDUCTION` event when invoice-backed units are deducted); cancellation writes `INSTALLATION_CANCELLED`.
- Added two E2E cases to `server/tests/installations.e2e.test.js`: a two-line invoice-backed completion proving per-line deductions, two warranties with matching quantities and durations, invoice-item aggregates, two `CONSUME` movements, and the completion activity; and a guard case proving completion is blocked from `PENDING`/`SCHEDULED` and while released stock is outstanding, then succeeds after consumption.
- Extended the installation auth test to cover `/complete` and `/cancel`, so every installation route returns `401` unauthenticated.
- `server/tests/installations.unit.test.js` covers warranty date math (including month-end clamping), duration validation, and the completion warranty payload.
- `server`: `npm run lint` passed (using the pre-existing root ESLint resolution workaround); `npm test` passed (30 files, 563 tests). Targeted installation suites passed (2 files, 50 tests).
- The suite ran against a disposable embedded PostgreSQL 19.0 instance on `127.0.0.1:55432`; it was stopped and removed afterwards. The development database was not touched.
- No client files changed, so the client suite and build were not required for this backend-only ticket.

**Notes / decisions:**
- Completion is status-gated to `IN_PROGRESS` per the API contract, in addition to the `outstandingReleased = 0` guard. Repeating a terminal action returns `409 INVALID_STATE` rather than a success; this is treated as idempotent in effect because no second deduction, movement, or warranty is written.
- Invoice-backed completion deducts only `consumedQty`; standalone completion only finalizes consumption and creates warranties because `onHand` was already reduced at standalone release.
- Warranty start defaults to `completedAt`; owner start/duration overrides remain T33 scope.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T31 — Installation frontend

**Completed:** 2026-12-03

**Verification:**
- The installation UI present from prior commits was reviewed against the T31 acceptance criteria and the live API contract. `client/src/services/installations.js`, `client/src/lib/installationForm.js`, the list/detail pages, the create/edit/action/cancel modals, and `client/src/styles/installations.css` were already in place; this entry records their verified completion.
- The list page provides customer and status filters, 20-row server pagination, invoice-backed versus standalone source, status and outstanding badges, and the new-installation modal.
- The detail page shows planned/released/consumed/returned/damaged/outstanding/releasable/on-hand quantities, forward-only status control (`PENDING → SCHEDULED → IN_PROGRESS`), schedule and notes editing, release/consume/return/damage forms with per-line maxima and a required damage reason, complete/cancel actions with confirmation, and the generated warranty table.
- Fixed a latent defect in `InstallationEditModal`: it reused the full create-form validator, so editing schedule/notes always failed with invoice/product line errors. Extracted `validateInstallationSchedule` for the edit flow and kept `validateInstallationForm` for creation.
- Hardened `canCompleteInstallation` to derive outstanding released stock from item progress (falling back to the installation aggregate), so completion stays disabled whenever any line still has released stock outstanding.
- Added RTL coverage for invoice-backed creation, invoice-backed schedule/notes editing, the item-derived completion guard, status advance, release/consume/return/damage quantity validation and damage reason, completion with generated warranties, cancellation, and error retry.
- `client`: `npm test -- --maxWorkers=1` passed (12 files, 77 tests); `npm run lint` passed; `npm run build` passed (395.61 kB JS, 27.54 kB CSS).
- A headless Chrome 158 smoke test ran the live Vite client against a contract-faithful stub API (no local PostgreSQL service was available; `T32` covers the real database). All 23 checks passed: empty list; create validation and standalone creation; detail load; complete disabled before and while stock is outstanding; `Pending → Scheduled → In progress`; over-quantity release rejection; standalone release reducing on-hand from 10 to 6; partial consume; return; damage reason enforcement; completion confirmation; one 12-month warranty; standalone completion not deducting a second time (on-hand remains 7); no page-level horizontal overflow at 600 px; and no uncaught browser exceptions.

**Notes / decisions:**
- The UI consumes the server's item-level `outstandingReleased`, `releasable`, `isStandalone`, and product `onHand`/`available` fields directly; it does not recompute inventory effects.
- Release maxima use `releasable`; consume/return/damage maxima use `outstandingReleased`, matching the API contract. Completion is enabled only for `IN_PROGRESS` installations with zero outstanding released units.
- Invoice-backed creation uses each invoice item's quantity as the planned maximum; customer matching and non-void enforcement remain server-side.
- The browser smoke test used a stub API because no PostgreSQL service is available in this environment; the RTL suite and build cover the same UI paths. Real database verification was completed later in `T32`.
- No server code, schema, migration, or specification file was modified; no new blockers or ambiguities were introduced.

### T32 — Installation end-to-end verification

**Completed:** 2026-12-03

**Verification:**
- The committed `server/tests/installations.e2e.test.js` already contained the T32 acceptance workflow from prior commits; this entry records its verified completion. No application code changes were required.
- `npx vitest run tests/installations.e2e.test.js` passed 14 tests against a disposable embedded PostgreSQL 19 instance on `127.0.0.1:55432`.
- The T32 block creates and approves a quotation, converts and approves the invoice, creates an invoice-backed installation from it, advances `PENDING → SCHEDULED → IN_PROGRESS`, releases four units (audit-only), verifies completion is blocked with outstanding released stock, partially consumes two units without deducting stock, returns one unit with reservation release and reallocation, damages one unit with a reason, and completes with only the consumed quantities deducted plus a 12-month warranty for quantity `2`.
- The same block verifies the invoice retains `consumedQty=2`, `returnedQty=1`, `damagedQty=1`, and `remainingDemand=0`; the ledger records `RELEASE`, `RETURN`, `DAMAGE`, and completion `CONSUME`; and the counters, activity events, and warranty row match.
- A second workflow releases and partially consumes an installation, then cancels it; the test verifies `onHand` decreases only by the two consumed units, two usable units are returned through `RETURN`, allocation re-runs, no warranty is created, and the status/activity are recorded.
- `server`: `npm run lint` passed; `npm test` passed (30 files, 565 tests) against the disposable PostgreSQL instance.
- `client`: `npm run lint` passed; `npm test` passed (12 files, 77 tests); `npm run build` passed (`395.61 kB` JS, `27.54 kB` CSS).
- An 18-check headless-Chrome 158 smoke test ran the live Vite client through the `/api` proxy against the real Express API and PostgreSQL. It covered login, approved-invoice creation, detail rendering, the disabled completion guard, status transitions, audit-only release, the outstanding-stock guard, partial consume, return, damage, completion with deduction and warranty, invoice history, ledger evidence, cancellation with usable-unit return, responsive layout at 1440px/600px, and no runtime exceptions.
- The disposable database (`solarflow_t32_ui`), embedded PostgreSQL instance, API process, Vite process, and browser profile were stopped and removed after verification. Full evidence and the acceptance checklist mapping are in `docs/verification/T32-installations.md`.

**Notes / decisions:**
- The browser smoke test used the real UI for the installation workflow and the authenticated API only to seed the customer, product, approved quotation, and approved invoice.
- Invoice-backed return follows the documented demand formula: the reservation is released and then reallocated to the same still-approved invoice, so the net `reserved` counter can remain unchanged while the `RETURN` movement and returned quantity are still recorded. This matches the T29 observation.
- Embedded PostgreSQL was used because Docker Desktop and a native PostgreSQL service were unavailable in this environment; it was confined to `127.0.0.1:55432` and removed afterwards.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T33 — Warranty query, update, and status API

**Completed:** 2026-12-03

**Verification:**
- Added `server/src/modules/warranties/warranties.controller.js`, `warranties.routes.js`, and `alerts.routes.js`; mounted authenticated `/api/warranties` and `/api/alerts` in `app.js`.
- `GET /api/warranties` returns `{ items, total }`, supports `status`, `productId`, and `customerId` filters, orders soonest expiry first, and paginates with the documented default 20 / maximum 100. Items include the computed status, product, and installation/customer context.
- `GET /api/warranties/:id` returns the warranty with product and installation information; unknown ids return `404 NOT_FOUND` and malformed ids return `400 VALIDATION_ERROR`.
- `PATCH /api/warranties/:id` accepts `startDate`, `durationMonths`, `serialNumber`, and `notes`; it recomputes `expiresAt` when the start date or duration changes, using calendar-month math with month-end clamping, and leaves expiry untouched for metadata-only edits. Empty, malformed, and over-length payloads return `400`; unknown ids return `404`.
- `GET /api/alerts/warranties` returns only `EXPIRING_SOON` and `EXPIRED` warranties, soonest expiry first, with the same filters and pagination as the warranty list.
- Status is computed as `EXPIRED` when `expiresAt < now`, `EXPIRING_SOON` when `expiresAt` is within `WARRANTY_ALERT_DAYS` (default 30), and `ACTIVE` otherwise. The window is parsed from `WARRANTY_ALERT_DAYS` and injected into the pure status helper for boundary testing.
- `server/tests/warranties.unit.test.js` passed 28 tests covering status boundaries, custom/zero-day alert windows, leap and month-end date math, update validation, filter/id normalization, serialization with and without installation context, and alert-window configuration.
- `server/tests/warranties.test.js` passed 20 disposable-PostgreSQL tests covering auth on all four endpoints, list context and computed statuses, status/product/customer filters, pagination and the 100 limit, detail reads and errors, start/duration recomputation with month-end clamping, metadata-only updates, clearing optional fields, isolation between warranties, validation matrix, and alert filtering/pagination.
- `server`: `npm run lint` passed; `npm test` passed (32 files, 613 tests) against a disposable embedded PostgreSQL 19.0 instance on `127.0.0.1:55432`. `client`: `npm run lint` passed. No client source changed, so the client suite/build were not required for this backend-only ticket.

**Notes / decisions:**
- A warranty expiring exactly at `now` is `EXPIRING_SOON`, because the business rule marks `EXPIRED` only when `expiresAt < now`; the unit suite pins this boundary.
- The list's computed status filter is translated into database `expiresAt` ranges (`EXPIRED`, the alert window, and beyond it) so pagination and totals remain exact without loading every warranty.
- Warranties are ordered by `expiresAt ASC, id ASC` for deterministic pagination and soonest-first alerts.
- `serializeWarranty` now adds a computed `status`; installation warranties receive the same field, and warranty API reads add `customerId` plus installation/customer context when those relations are loaded.
- Alert-window parsing falls back to 30 for missing or invalid `WARRANTY_ALERT_DAYS` values instead of failing startup; `.env.example` already documents the variable.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced.

### T34 — Warranty frontend and alerts

**Completed:** 2026-12-04

**Verification:**
- Added `client/src/services/warranties.js` with `listWarranties`, `getWarranty`, `updateWarranty`, and `listWarrantyAlerts`, all built on `services/api.js` and the shared `buildQueryString` helper. No component calls `fetch` directly or hardcodes an API host.
- Added `client/src/lib/warrantyForm.js` with the `ACTIVE`/`EXPIRING_SOON`/`EXPIRED` labels and badge tones, UTC-safe date and date-time formatting, date-input conversion, the update-form validator (required valid start date, integer duration `0–1200`, serial `≤200`, notes `≤2000`), and the PATCH payload builder. Limits mirror the server contract.
- Replaced the `WarrantiesPage` placeholder with a live list: status filter, 20-row server pagination, product/customer/installation context, quantity, serial number, start date, duration, computed expiry, status badges, and edit actions. Loading, empty (unfiltered, filtered, and no-alert variants), error-with-retry, and success states are implemented.
- Added `WarrantyEditModal` for start date, duration, serial number, and notes. It is prefilled from the warranty, shows the product and current expiry, blocks invalid values before calling the API, surfaces server errors, and reports the recomputed expiry after saving.
- Editing a warranty updates the row in place when it still matches the active status or alert filter, and removes it from the current page (adjusting the total) when the recomputed status no longer matches.
- Added `WarrantyAlertsIndicator` to the topbar, replacing the inert alerts button. It loads `GET /api/alerts/warranties?limit=1`, shows the API total as a badge (capped at `99+`), links to `/warranties?alerts=1`, and degrades to a plain alerts link if the request fails.
- The warranty page honors `?alerts=1` through `useSearchParams`: it switches to the alerts endpoint, shows an alert banner, hides the status filter, and offers a link back to the full list.
- Added `client/src/styles/warranties.css` for the topbar badge, alert banner/chip, status filter, table, modal summary, and responsive behavior, imported from `styles/index.css`.
- `client/src/pages/WarrantiesPage.test.jsx` adds 7 RTL tests covering list context and computed badges, the status filter request, alert mode and return to the full list, expiry recomputation with success feedback, invalid-duration blocking, the empty state, and error retry. `client/src/components/WarrantyAlertsIndicator.test.jsx` adds 3 tests for the count/link, zero-count badge, and failure fallback.
- `client`: `npm test` passed (14 files, 87 tests); `npm run lint` passed; `npm run build` passed (`407.01 kB` JS, `29.18 kB` CSS).
- A 16-check headless-Chrome manual check ran the Vite dev server against a contract-faithful stub API: the seeded list rendered three warranties with `Active`/`Expiring soon`/`Expired` badges; the topbar badge showed the API total `2` and linked to `/warranties?alerts=1`; the status filter narrowed the list to `EXPIRED`; editing warranty 1 from start `2026-01-01`/24 months to `2026-11-01`/1 month updated the row and success message to `Dec 1, 2026`, recomputed the badge to `Expired`, and the alert view then listed all three alert warranties. No page-level horizontal overflow at 1440 px or 600 px, and no uncaught browser exceptions.

**Notes / decisions:**
- The API-computed `status`, `expiresAt`, and context fields are rendered directly; the client does not recompute alert status with a different rule. After a save, the row and success message use the PATCH response.
- The topbar indicator fetches once on mount rather than polling. The count reflects the alert state at page load; a full page reload picks up later changes. This keeps the shell lightweight and leaves live dashboard alerts to `T37`/`T38`.
- The list exposes the status filter required by the frontend spec. The API's `productId`/`customerId` filters are not surfaced yet; they remain available for dashboard drill-downs.
- Date-only warranty values are formatted in UTC so a start/expiry date does not shift for users west of UTC; the edit form submits the chosen calendar date as UTC midnight.
- Editing sends all four editable fields, matching the PATCH contract. Clearing serial number or notes sends `null`, which the server stores as `null`.
- The browser check used a contract-faithful stub because no PostgreSQL service is available in this environment; real-database verification of creation, overrides, and alerts is the explicit scope of `T35`.
- Lint used the pre-existing root ESLint resolution workaround (temporarily exposing `client/node_modules` at the repository root, then removing it). This is not introduced by `T34`.
- No server code, schema, migration, or specification file was modified; no new blockers or ambiguities were introduced.

### T35 — Warranty end-to-end verification

**Completed:** 2026-12-04

**Verification:**
- Added `server/tests/warranties.e2e.test.js`, which provisions a throwaway PostgreSQL database and drives the warranty slice through the real Express app and Prisma across three acceptance workflows.
- The first workflow completes a two-line invoice-backed installation and verifies one warranty per consumed line, including installation item and product links, quantities, default durations (`12` and `24` months), `startDate = completedAt`, calendar-correct `expiresAt`, `ACTIVE` status, list/detail context, and absence from the alert list.
- The second workflow overrides start date and duration through `PATCH /api/warranties/:id`, verifies month-end clamping (`2030-01-31` + 1 month → `2030-02-28`), trimmed serial/notes, persisted values, and list/detail recomputation. A duration-only update recomputes expiry from the stored start date.
- The third workflow forces a generated warranty into the 30-day alert window (`EXPIRING_SOON`), verifies the alert list, status filters, and the `limit=1` topbar alert contract, then forces it past expiry (`EXPIRED`) and confirms the untouched long-term warranty stays `ACTIVE` and excluded.
- `server`: `npm test` passed (33 files, 616 tests); `npm run lint` passed. The suite used a disposable PostgreSQL 19.0 cluster on `127.0.0.1:55435`.
- `client`: `npm test` passed (14 files, 87 tests); `npm run lint` passed; `npm run build` passed (`407.01 kB` JS, `29.18 kB` CSS).
- A 14-check headless-Chrome 158 smoke test ran the live Vite client through the `/api` proxy against the real Express API and PostgreSQL: login, two completion-generated warranties with product/customer/installation context and `Active` badges, no alert badge while active, edit-modal start/duration override with recomputed expiry and `Expiring soon` status, success feedback, live topbar alert count `1` after reload, alert-view navigation with only the expiring warranty, a second override to `Expired`, no horizontal overflow at 600px, and no runtime exceptions.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T35-warranties.md`.
- No application code changes were required; no warranty defects were found.

**Notes / decisions:**
- The E2E test uses the real installation completion path to generate warranties rather than creating warranty rows directly, so creation, date math, list/detail serialization, owner overrides, and alerts are exercised together.
- The browser smoke test used the real UI for login, warranty list rendering, editing, status/expiry display, the topbar indicator, the alert view, and responsive layout. Customer, product, quotation, invoice, installation, release, consume, and completion setup used the real authenticated API so the check stayed focused on the warranty workflow.
- The topbar alert indicator still fetches once on mount by design (T34); the smoke test reloads after the override to pick up the new count, matching the documented behavior. Live dashboard-style refresh remains T37/T38 scope.
- The execution environment had no `server/node_modules` or generated Prisma client; dependencies were installed and `npx prisma generate` was run (both outputs remain ignored). No tracked application files were affected.
- No schema changes, migrations, or specification files were modified; no new blockers or ambiguities were introduced. M7 is complete.

### T36 — Dashboard summary backend

**Completed:** 2026-12-04

**Verification:**
- Added `server/src/modules/dashboard/` (`dashboard.service.js`, `dashboard.controller.js`, `dashboard.routes.js`) and mounted the authenticated router at `/api/dashboard`; unauthenticated `GET /api/dashboard/summary` returns `401 UNAUTHORIZED`.
- `GET /api/dashboard/summary` returns `{ inventoryValue, lowStockCount, activeInstallations, pendingQuotations, invoiceShortages, expiringWarranties, recentActivity }` in one request.
- `inventoryValue` is `sum(unitCost * onHand)` computed with `Prisma.Decimal` and serialized as a two-decimal string (`ASM-04`). The integration test verifies `1262.50` across four products.
- `lowStockCount` counts products with an enabled (non-zero) threshold where `onHand - reserved <= lowStockThreshold`; the integration test covers at-threshold, below-threshold, above-threshold, and disabled-threshold products.
- `activeInstallations` counts `PENDING`, `SCHEDULED`, and `IN_PROGRESS` installations (the same active set used by the invoice void guard); completed and cancelled installations are excluded.
- `pendingQuotations` counts `DRAFT` and `APPROVED` quotations, because both still need owner action (approval or conversion); `REJECTED` and `CONVERTED` are excluded.
- `invoiceShortages` counts `APPROVED` invoices whose items still have remaining demand via the existing `computeInvoiceHasShortage` rule; pending and void invoices are excluded.
- `expiringWarranties` counts warranties at or before the `WARRANTY_ALERT_DAYS` horizon, matching `GET /api/alerts/warranties` (expired and expiring-soon). The integration test covers expired, expiring, and active warranties.
- `recentActivity` reads the append-only `Activity` feed through `activityService.list` newest-first. It accepts an optional `limit` query (default 10, maximum 100) and rejects `0`, `101`, malformed, and fractional values with `400 VALIDATION_ERROR`. Reserved `PAYMENT_RECORDED` rows are filtered out defensively.
- `server/tests/dashboard.unit.test.js` adds 18 unit tests covering limit validation, availability/low-stock rules, inventory valuation, shortage counting, pending quotation statuses, the warranty alert horizon, and payment filtering.
- `server/tests/dashboard.test.js` provisions a disposable PostgreSQL database and adds 5 tests covering auth, live counts/value, every non-payment activity type in newest-first order, payment exclusion, the default 10-row limit, and invalid limits.
- `server`: `npm run lint` passed; `npm test` passed (35 files, 639 tests). A first full run hit the known parallel teardown-hook timeout in `products.test.js`; the file passed alone and the final full run passed completely.

**Notes / decisions:**
- `pendingQuotations` means open quotations (`DRAFT` and `APPROVED`), not only drafts: an approved quotation remains actionable until it is converted or rejected. `REJECTED` and `CONVERTED` are terminal and excluded.
- `activeInstallations` reuses the documented active set (`PENDING`, `SCHEDULED`, `IN_PROGRESS`) rather than every non-terminal status; an installation cannot be in any other non-terminal state.
- `expiringWarranties` uses the same horizon as the warranty alert endpoint, so the dashboard count and topbar alert total agree. It therefore includes already-expired warranties as well as expiring-soon ones.
- Recent activity defaults to 10 rows for a dashboard-sized feed while still honoring the documented 1–100 limit; the endpoint is read-only and does not emit activity events.
- The service reads counts inside one `prisma.$transaction` and then reads the activity feed through `activityService`, keeping dashboard reads consistent without querying document tables for the feed.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced. M8 is in progress; T37 is next.

### T37 — Dashboard frontend

**Completed:** 2026-12-04

**Verification:**
- Added `client/src/services/dashboard.js` with `getDashboardSummary`, built on the shared `apiRequest` wrapper and `buildQueryString` helper, so the dashboard sends the session cookie and uses `VITE_API_URL` exactly like every other client service.
- Added `client/src/lib/dashboardForm.js` with the `ActivityType` labels/tones, entity-to-route mapping for activity links, and timestamp formatting. No activity figures or type names are hardcoded into the page.
- Replaced the `DashboardPage` placeholder with a live page. It loads `GET /api/dashboard/summary?limit=10`, `GET /api/products?page=1&limit=5`, `GET /api/inventory/alerts`, and `GET /api/alerts/warranties?page=1&limit=5` in parallel.
- The page renders six summary cards driven by the summary API: inventory value at unit cost, low-stock products, active installations, pending quotations, invoice shortages, and warranty alerts. Each card links to inventory, installations, quotations, invoices, or the warranty alert view.
- Added an inventory overview table (product/SKU, on hand, available, low-stock/in-stock badge), low-stock alerts with available/reorder quantities, warranty alerts with computed status badges and installation/customer context, and a newest-first recent-activity feed with type badges and entity links. Lists are capped at five preview rows and link to the full module when more records exist.
- The page exposes `Refresh` (with a disabled `Refreshing…` state while loading), initial loading, empty states for every section, a full error state with retry, and an inline refresh-failure banner that preserves the last successful data.
- Added `client/src/styles/dashboard.css` and imported it from `styles/index.css`; the summary grid, two-column panel layout, activity feed, and footer links collapse to one column under 1080px and remain usable at 600px.
- `client/src/pages/DashboardPage.test.jsx` adds 4 RTL tests covering live summary/inventory/alert/activity rendering, card and entity link targets, the API request contracts, all empty states, full error with retry of every request, and an on-demand refresh with updated figures.
- Updated `client/src/app/App.test.jsx` to mock the dashboard, product, inventory, and warranty services so the authentication flow tests stay focused on auth and do not depend on dashboard network traffic.
- `client`: `npm test -- --maxWorkers=1` passed (15 files, 91 tests); `npm run lint` passed; `npm run build` passed (`417.49 kB` JS, `32.96 kB` CSS).
- A headless-Brave CDP smoke check rendered the live Vite client through the `/api` proxy against a contract-faithful stub API. It confirmed the `Welcome back, owner` heading, all six card values, the product overview with low-stock badges, both low-stock alerts, both warranty alerts (`Expiring soon`/`Expired`), all three activity rows with entity links (`/invoices/9`, `/installations/4`, `/inventory`), summary-card links to `/inventory`, `/installations`, `/quotations`, `/invoices`, and `/warranties?alerts=1`, no page-level horizontal overflow at 1440px or 600px, and no page errors.

**Notes / decisions:**
- Summary cards use the `GET /api/dashboard/summary` values directly; the dashboard does not recompute counts or inventory value. Inventory overview and alert lists use the 5-row preview while the card totals remain the full summary counts.
- The dashboard requests the documented recent-activity default of 10 rows. Payment activity is excluded by the backend, so the page never has to filter it.
- Alert links point at the module pages. The inventory page does not yet read a low-stock query parameter, so the low-stock card and `View inventory` link open the inventory list rather than pre-filtering it; the warranty alert link uses the existing `/warranties?alerts=1` contract.
- The recent-activity entity links cover the documented entity types (`Quotation`, `Invoice`, `Installation`, `Product`). Unknown entity types render without a link instead of guessing a route.
- The browser smoke check used a contract-faithful stub API because no PostgreSQL service was available in this environment; the RTL suite covers the same rendering, empty, error, and refresh paths. Real-data dashboard verification is the explicit scope of `T38`.
- No server code, schema, migration, or specification file was modified; no new blockers or ambiguities were introduced. M8 is in progress; T38 is next.

### T38 — Dashboard and alerts end-to-end verification

**Completed:** 2026-12-04

**Verification:**
- Added `server/tests/dashboard.e2e.test.js`, which provisions a throwaway PostgreSQL database and drives the dashboard slice through the real Express app and Prisma. Unlike the T36 summary suite, it does not seed module rows directly: it creates three products, converts and approves invoices, completes invoice-backed panel and inverter installations to generate warranties, forces one warranty into the 30-day alert window and another past expiry through the warranty PATCH endpoint, approves an unfillable battery invoice to create a shortage, leaves a standalone installation pending, and opens one draft plus one approved quotation.
- The E2E workflow asserts `inventoryValue = "300.00"`, `lowStockCount = 2`, `activeInstallations = 1`, `pendingQuotations = 2`, `invoiceShortages = 1`, and `expiringWarranties = 2`. It independently recomputes the unit-cost valuation from `GET /api/products`, compares low-stock alerts with `GET /api/inventory/alerts`, active installations with the `PENDING`/`SCHEDULED`/`IN_PROGRESS` totals, pending quotations with the `DRAFT`/`APPROVED` totals, shortages with `GET /api/invoices?status=APPROVED&shortage=true`, and warranty alerts with `GET /api/alerts/warranties` plus the status filters.
- The E2E workflow also verifies the topbar-style `GET /api/alerts/warranties?limit=1` total/preview contract, the `available = onHand - reserved` invariant for every product, newest-first deterministic activity ordering, the presence of the workflow event types, the absence of `PAYMENT_RECORDED`, and the unauthenticated `401` on the summary route.
- `npx vitest run tests/dashboard.e2e.test.js` passed 2 tests against a disposable PostgreSQL database.
- `server`: `npx vitest run --maxWorkers=1` passed (36 files, 641 tests); `npm run lint` passed. One initial parallel run passed all 641 tests but hit the intermittent 10-second teardown-hook timeout in three files (including `quotations.e2e.test.js` and `warranties.test.js`); a subsequent parallel run and the single-worker run both passed completely.
- `client`: `npm test -- --maxWorkers=1` passed (15 files, 91 tests); `npm run lint` passed; `npm run build` passed (`417.49 kB` JS, `32.96 kB` CSS). No client source changed for this verification ticket.
- A 25-check headless-Brave run drove the live Vite client through the `/api` proxy against the real Express API and PostgreSQL. It verified the unauthenticated redirect, login, all six summary-card values and link targets, the low-stock panel (both alerts, correct exclusion, badges), the warranty alert panel (`Expiring soon` and `Expired`), the topbar badge (`2` → `/warranties?alerts=1`), the activity feed and entity links, no payment events, link navigation to inventory and the filtered warranty alert view with its banner, the `View alerts` link, no horizontal overflow at 1440px/600px, and no uncaught browser exceptions.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T38-dashboard-alerts.md`.
- No application code changes were required; no dashboard or alert defects were found.

**Notes / decisions:**
- The E2E test proves dashboard counts against the live module endpoints rather than asserting only the stored rows, so a drift between a summary query and a source module would fail the ticket.
- The live UI check used the real browser for the dashboard, alert panels, topbar badge, activity feed, links, and responsive layout; workflow setup used the real authenticated API so the check stayed focused on the dashboard.
- The verification environment used a disposable PostgreSQL database on `localhost:5432`; it and the API/Vite/browser processes were removed afterwards. The development database was not touched.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced. M8 is complete; M9 is in progress and T39 is next.

### T39 — Cross-module business workflow E2E

**Completed:** 2026-12-04

**Verification:**
- Added `server/tests/workflow.e2e.test.js`, which provisions a throwaway PostgreSQL database and drives one continuous workflow through the real Express app. Only the administrator fixture and read-only integrity assertions use Prisma; every product, customer, quotation, invoice, installation, inventory movement, warranty, alert, dashboard, and activity result is created or read through the public API.
- The workflow creates a panel (2 on hand, threshold 3, cost 100.00, price 250.00, 12-month warranty) and an inverter (2 on hand, threshold 0, cost 50.00, price 120.00, 24-month warranty), receives 6 panels, creates a two-line quotation, approves it, and converts it to a pending invoice.
- Invoice approval reserves both lines FIFO. The workflow then creates an invoice-backed installation from both lines, advances `PENDING → SCHEDULED → IN_PROGRESS`, releases all 8 units, and proves completion is rejected with `409 INVALID_STATE` while 8 units are outstanding.
- It consumes 4 panels and 2 inverters (stock unchanged), returns 1 panel (reservation released and reallocated), and damages 1 panel with a reason (on-hand and reservation deducted, then reallocated). Completion then deducts only the 4 installed panels and 2 installed inverters, leaving panel `onHand 3 / reserved 2 / available 1` (low stock) and inverter `0 / 0 / 0`, and creates two warranties (panel quantity 4 for 12 months, inverter quantity 2 for 24 months).
- It asserts the panel movement history exactly newest-first (`CONSUME 4`, `RESERVE 1`, `DAMAGE 1`, `RESERVE 1`, `RETURN 1`, `RELEASE 6`, `RESERVE 6`, `STOCK_IN 6`) and the inverter history (`CONSUME 2`, `RELEASE 2`, `RESERVE 2`), then replays the signed movements to reproduce both physical counters.
- It asserts the invoice retains `APPROVED`, no shortage or void blockers, panel `reservedQty 2 / consumedQty 4 / returnedQty 1 / damagedQty 1 / remainingDemand 0`, inverter `consumedQty 2 / remainingDemand 0`, immutable `PATCH`/`DELETE` responses, and a working PDF.
- It overrides the panel warranty to a start 15 days ago with a 1-month duration (`EXPIRING_SOON`) and the inverter to 60 days ago with 1 month (`EXPIRED`), then asserts the alert endpoint and status filters return exactly those two.
- It asserts the dashboard returns `inventoryValue "300.00"`, `lowStockCount 1`, `activeInstallations 0`, `pendingQuotations 0`, `invoiceShortages 0`, `expiringWarranties 2`, and a deterministic newest-first activity feed containing every documented workflow event and no `PAYMENT_RECORDED`.
- A final integrity snapshot asserts exactly 2 products, 1 customer, 1 quotation, 1 invoice, 1 installation, 2 warranties, and 11 movements. A second test asserts every workflow module returns `401 UNAUTHORIZED` without a session.
- `npx vitest run tests/workflow.e2e.test.js` passed 2 tests against a disposable PostgreSQL database.
- `server`: `npx vitest run --maxWorkers=1` passed (37 files, 643 tests); `npm run lint` passed.
- `client`: `npm test -- --maxWorkers=1` passed (15 files, 91 tests); `npm run lint` passed; `npm run build` passed (`417.49 kB` JS, `32.96 kB` CSS). No client source changed for this verification ticket.
- A 40-check headless-Brave run drove the live Vite client through the `/api` proxy against the real Express API and PostgreSQL. The browser approved the pending invoice (100% FIFO reservation), created the invoice-backed installation, advanced its status, released stock, consumed 4 panels + 2 inverters, returned 1 panel, damaged 1 panel with a reason, completed the installation, verified the two generated warranties, overrode both warranties into expiring/expired status, and checked the alert view, topbar badge, dashboard cards and panels, activity feed, inventory counters, eight-row panel movement history, quotation list, and read-only invoice history. It also confirmed no horizontal overflow at 1440px/600px and no uncaught browser exceptions.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T39-cross-module-workflow.md`.
- No application code changes were required; no cross-module defects were found.

**Notes / decisions:**
- The E2E workflow uses two products so the invoice can prove per-line reservation, installation consumption, and separate warranty durations in one flow.
- Movement assertions are ordered newest-first to match the API. Invoice-backed `RELEASE` is audit-only and `RETURN` releases the reservation without changing on-hand stock, so the ledger replay models those semantics separately from `STOCK_IN`/`CONSUME`/`DAMAGE`.
- The browser walkthrough used the real authenticated API for product, customer, quotation, and conversion setup so the browser checks stayed focused on the cross-module actions (invoice approval, installation lifecycle, warranty overrides, and the resulting alerts/dashboard); all other actions ran through the UI.
- The verification environment used a disposable PostgreSQL database on `localhost:5432`; it and the API/Vite/browser processes were removed afterwards. The development database was not touched.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced. M9 remains in progress and T40 is next.

### T40 — Security, validation, and error audit

**Completed:** 2026-12-04

**Verification:**
- Added `server/tests/security.audit.test.js` (98 tests), which provisions a throwaway PostgreSQL database and drives the real app. It sends an unauthenticated request to every one of the 47 protected routes and asserts `401 UNAUTHORIZED` with the standard error shape, then proves login is public, registration is absent (`404`), unknown `/api` routes return `404`, and `/api/health` remains `200`.
- The same suite recursively scans login and `/auth/me` responses for sensitive keys (`password`, `passwordHash`, `sessionSecret`, `databaseUrl`, `secret`, `stack`) and asserts the actual administrator hash, `SESSION_SECRET`, and `DATABASE_URL` never appear. It also proves a wrong current password returns `401` without leaking the hash.
- Error-contract coverage asserts malformed JSON (`400`), oversized bodies (`413`), unsupported media types (`415`), invalid ids (`400`), missing resources (`404`), referenced-product deletion (`409 CONFLICT`), and impossible stock adjustments (`409 INVALID_STATE`), all in the documented `{ error: { code, message, details } }` shape with a code from `ERROR_CODES`.
- Validation coverage sends 39 malformed requests across auth, products, customers, inventory, quotations, invoices, installations, warranties, alerts, and dashboard. Every case returns `400 VALIDATION_ERROR` (or the documented conflict status) without a `5xx`, including malformed pagination, status/type filters, dates, bodies, arrays, nested items, and action payloads.
- Added `server/tests/security.unit.test.js` (13 tests) for pagination boundaries, malformed and oversized body normalization, `415` mapping, `HttpError` passthrough, production `500` message hiding, unknown-route shape, and session-cookie options.
- Manual configuration review confirmed CORS reflects only `CLIENT_ORIGIN` with credentials, no-origin server-to-server calls are allowed, the session cookie is `HttpOnly`/`SameSite=Lax`/`Path=/` with a 7-day max age, `Secure` is added in production, logout clears the cookie with the same attributes, `trust proxy` is `1`, `x-powered-by` is disabled, and sessions always use `connect-pg-simple` with no `MemoryStore` fallback.
- Fixed pagination overflow in `server/src/lib/pagination.js`: `page` must be a safe integer and the computed `skip` must fit the PostgreSQL/Prisma 32-bit range, otherwise the request returns `400` with `details[0].field = "page"` instead of risking a driver `500`.
- Fixed body-parser error mapping in `server/src/middlewares/errorHandler.js`: `entity.too.large` now returns `413 VALIDATION_ERROR`, and `413`/`415` are mapped to `VALIDATION_ERROR` so they never fall through to `INTERNAL_ERROR`.
- Fixed logout cookie clearing in `server/src/middlewares/session.js` and `server/src/modules/auth/auth.controller.js`: `getSessionCookieOptions(config)` is shared by session creation and `res.clearCookie`, so production logout also sends `Secure` (previously a stale cookie could survive logout).
- `server`: `node node_modules/vitest/vitest.mjs run --maxWorkers=1` passed (39 files, 754 tests); the two new security suites passed independently (98 and 13 tests); `eslint .` passed.
- `client`: `node node_modules/vitest/vitest.mjs run --maxWorkers=1` passed (15 files, 91 tests); `eslint .` passed; the production build passed (`417.49 kB` JS, `32.96 kB` CSS). No client source changed for this ticket.
- Full evidence and the acceptance checklist mapping are in `docs/verification/T40-security-validation.md`.

**Notes / decisions:**
- `/api/health` remains public as the T04 liveness probe; it is the only non-login exception to the "every `/api` route requires a session" rule. All business and protected auth routes use `requireAuth`.
- `AMB-04` remains resolved: `connect-pg-simple` is the only session store in every environment, with `createTableIfMissing: true` so the deploy sequence stays migrate → seed → start.
- `trust proxy` stays fixed at `1` because the production deployment sits behind one Render proxy; the app does not expose rate limiting or IP-based authorization that could be spoofed through a forged `X-Forwarded-For`.
- CSRF is controlled by `SameSite=Lax`: the session cookie is not sent on cross-site `POST`/`PATCH`/`DELETE`, and all mutations are non-GET. The specification does not require a separate CSRF token.
- The production error handler logs unexpected `500` errors server-side but never returns their message, stack, or request body. No application log statement prints passwords, password hashes, session secrets, or database credentials.
- No schema changes or migrations were required. No specification files were modified, and no new blockers or ambiguities were introduced. M9 remains in progress and T41 is next.

### T41 — Data integrity and performance review

**Completed:** 2026-12-04

**Verification:**
- Added `server/prisma/migrations/20261204115822_t41_data_integrity_indexes` and matching `schema.prisma` indexes for every documented list filter and ordering: customer/status + `createdAt` composites on quotations, invoices, and installations; `createdAt` ordering indexes; `Invoice(quotationId)` and `Installation(invoiceId)`; product-name and low-stock-threshold indexes; product indexes on quotation/invoice/installation items; `InventoryMovement(type, createdAt)` and `(createdAt)`; `Warranty(productId, expiresAt)`, `(installationId)`, and `(installationItemId)`. `prisma validate` passes and `migrate deploy` applies the new migration on a fresh database.
- Added `server/tests/integrity.performance.test.js` (3 tests), which provisions a throwaway PostgreSQL database. It asserts every new index exists in `pg_indexes`; measures real Prisma query events for the dashboard, product/invoice/installation lists, and invoice PDF at 1 row and at 31 rows plus a 30-line invoice, proving the counts are identical and bounded; and drives a mixed API workflow (stock in, quotation, invoice approval, release, consume, return, damage, complete) before asserting stock, invoice-line, installation-line, and ledger-replay invariants directly against the database.
- N+1 review: the dashboard is a fixed five-query `$transaction` plus one activity query; all lists use count + page queries with batched `include` relations; PDF rendering uses already-loaded document data and `pdfService` has no Prisma access. No per-row queries remain.
- Pagination review: every list uses `parsePagination` (default 20, max 100, overflow `400`); `shortage` and `lowStock` are derived before slicing so `items` and `total` stay consistent.
- Transaction review: inventory receipt/adjustment/allocation, quotation create/update/approve/reject/convert, invoice approve/void/convert, installation create/patch/release/consume/return/damage/complete/cancel, and warranty creation/override all run in one Prisma transaction with their activity rows. `applyMovement` requires a transaction client and guards counters optimistically.
- `server`: `node node_modules/vitest/vitest.mjs run --maxWorkers=1` passed (40 files, 757 tests); `eslint .` passed.
- `client`: unchanged for this ticket; no client source, test, or build impact.
- Full review notes and the acceptance mapping are in `docs/verification/T41-data-integrity-performance.md`.

**Notes / decisions:**
- `shortage` and `lowStock` filters are derived from several counters, so Prisma cannot express them as a `where` clause; those two list variants filter in memory before pagination. This is a deliberate MVP trade-off, not an N+1, and is documented in the verification record.
- Prisma `contains` searches use `LIKE '%term%'`, which a B-tree index cannot serve; the new indexes support ordering and exact/range filters. Catalogue search remains a bounded scan at MVP volumes.
- `server/lib/prisma.js` enables Prisma `query` log events for the test suite. They are inert without a listener and never log SQL or parameters in the running application.
- No specification files were modified, and no new blockers or ambiguities were introduced. M9 remains in progress and T42 is next.

### T42 — Deployment configuration and runbook

**Completed:** 2026-12-04

**Verification:**
- Added `render.yaml` with three resources: managed PostgreSQL `solarflow-db`, Node web service `solarflow-api` (`rootDir: server`, health check `/api/health`), and static site `solarflow-client` (`rootDir: client`, SPA rewrite, `dist` publish path, security headers).
- Added the release scripts to `server/package.json`: `db:generate`, `db:migrate` (`prisma migrate deploy`), `db:seed`, `start:production` (migrate → seed → start), and `smoke:deployment`.
- Added `server/scripts/deployment-smoke.js`, which checks health, unauthenticated protection, login, session restore, a database read, customer create/read/update/delete with cleanup, logout, and post-logout rejection. It is safe to run against production and emits only pass/fail lines.
- Hardened `server/src/config/env.js`: production now requires an explicit `CLIENT_ORIGIN` and trims trailing slashes; development keeps the localhost fallback.
- Added `docs/DEPLOYMENT.md` covering the Render topology, every API/client environment variable and secret, first deploy, release sequence, production CORS/cookies/trust proxy, the smoke test, migration/seed repeatability, application/database/failed-migration rollback, secret rotation, troubleshooting, and monitoring.
- Updated `README.md` with the deployment link, release sequence, and smoke command.
- Added `server/tests/deployment.config.test.js` (6 tests) for the production origin requirement, the Render blueprint, release scripts, runbook content, and secret ignores.
- Added `server/tests/deployment.test.js` (2 tests) that create a disposable PostgreSQL database, run `prisma migrate deploy` twice, seed twice, and prove one admin row with an unchanged bcrypt hash. It then starts the real process with `NODE_ENV=production` and runs the smoke script.
- Manual production-like run: `npm run start:production` applied both migrations, created the admin, and listened on port 4300 in production mode. The smoke script passed all 11 checks, including `Secure`/`HttpOnly`/`SameSite=Lax` session cookies, CORS restricted to `CLIENT_ORIGIN`, customer CRUD, logout, and post-logout `401`.
- `server`: `node node_modules/vitest/vitest.mjs run --maxWorkers=1` passed (42 files, 765 tests; 8 new T42 tests); `npm run lint` passed.
- `client`: `npm test -- --maxWorkers=1` passed (15 files, 91 tests); `npm run lint` passed; `npm run build` passed (`417.49 kB` JS, `32.96 kB` CSS).
- Full evidence and the acceptance mapping are in `docs/verification/T42-deployment.md`.

**Notes / decisions:**
- Render's free web plan does not support `preDeployCommand`, so migrations and the idempotent seed run inside `start:production` before `npm start`. The runbook explains moving them to `preDeployCommand` for multi-instance paid deployments.
- Build commands use `npm ci --include=dev` because `NODE_ENV=production` would otherwise omit the Prisma CLI and Vite from build-time dev dependencies.
- The service names in `render.yaml` define the default onrender.com origins. Renaming a service or adding a custom domain requires updating both `CLIENT_ORIGIN` and `VITE_API_URL` and redeploying the static site so Vite embeds the new API origin.
- `ADMIN_PASSWORD` remains seed-only; changing it in Render does not rotate an existing admin password. The runbook directs password rotation through the authenticated password-change flow.
- The pre-existing root ESLint resolution gap was handled with the documented temporary `client/node_modules` junction at the repository root; it was removed afterwards.
- Verification used a disposable embedded PostgreSQL 19.0 cluster on localhost; it and the production-mode process were stopped and removed. The development database was not touched.
- No schema changes, migrations, or specification files were modified, and no new blockers or ambiguities were introduced. M9 remains in progress and T43 is next.

### T43 — Final acceptance verification

**Completed:** 2026-12-04

**Verification:**
- Re-ran the full server suite with `node node_modules/vitest/vitest.mjs run --maxWorkers=1`: **42 files, 765 tests passed** (130.20s), including the cross-module workflow, security audit, data-integrity/performance, and production-mode deployment suites.
- Re-ran the full client suite with `node node_modules/vitest/vitest.mjs run --maxWorkers=1`: **15 files, 91 tests passed** (23.28s).
- `eslint .` passed in both packages (using the documented temporary root `node_modules` junction for the pre-existing resolution gap); `vite build` passed (`417.49 kB` JS, `32.96 kB` CSS).
- Created a fresh disposable database, applied both committed migrations, seeded the admin, started the real entry point with `NODE_ENV=production`, and ran `scripts/deployment-smoke.js`: **11/11 checks passed** (health, unauthenticated rejection, login/session, database read, customer create/read/update/delete, logout, post-logout `401`).
- Seeded a disposable database through the public API (two products, customer, invoice-backed installation completed to generate a warranty, owner override into the 30-day window, an unfillable approved invoice, and an open draft quotation), then drove the live Vite client through the `/api` proxy in headless Chrome 158: **11/11 checks passed** — unauthenticated redirect, login returning to the requested page, live dashboard cards (`700.00`, low stock `1`, shortages `1`, pending quotations `1`, warranty alerts `1`), live low-stock/warranty/activity panels, inventory low-stock state, required-field validation, invoice shortage flag, warranty `Expiring soon` status, no horizontal overflow at 600px, and no browser runtime exceptions.
- Walked every item in `docs/06-testing-and-delivery.md` and mapped all 18 critical acceptance checks to passing automated or live evidence.
- Audited production paths for mock/hardcoded data: no `Lorem`/sample/dummy/`TODO`/`FIXME` markers in `client/src` or `server/src`; all pages use module services over `services/api.js`; test doubles exist only in `*.test.js(x)`.
- Recorded known issues: the pre-existing root ESLint resolution gap (temporary junction), and pre-existing server transitive dependency advisories (`cross-spawn`/`effect` via ESLint/Prisma; fixing requires a breaking Prisma downgrade). Client audit reports 0 vulnerabilities.
- Added `docs/verification/T43-final-acceptance.md` with the full command output, the acceptance matrix, and the known-issue list.
- No application code, schema, migration, or specification file was modified. No new blockers or ambiguities were introduced. The MVP is complete.

## In-progress tickets

None.

## Pending tickets

> A ticket that depends on a blocked ticket inherits that block until the dependency is resolved. The status column marks direct blockers only.

### M1 — Foundation & Authentication

| ID | Title | Status |
|---|---|---|
| T01 | Project scaffolding and tooling baseline | `[x]` |
| T02 | Reset Prisma schema and initial migration | `[x]` |
| T03 | Idempotent admin seed | `[x]` |
| T04 | Express application foundation | `[x]` |
| T04A | Activity event foundation | `[x]` |
| T05 | Complete authentication API | `[x]` |
| T06 | Client shell, routing, and auth state | `[x]` |
| T07 | API client and development integration | `[x]` |
| T08 | Authentication end-to-end verification | `[x]` |

### M2 — Products & Inventory

| ID | Title | Status |
|---|---|---|
| T09 | Product CRUD backend | `[x]` |
| T10 | Inventory ledger and stock operations | `[x]` |
| T11 | Reservation allocator deep module | `[x]` |
| T12 | Inventory alerts and allocation API | `[x]` |
| T13 | Inventory frontend | `[x]` |
| T14 | Inventory end-to-end verification | `[x]` |

### M3 — Customers

| ID | Title | Status |
|---|---|---|
| T15 | Customer CRUD backend | `[x]` |
| T16 | Customer frontend | `[x]` |
| T17 | Customer end-to-end verification | `[x]` |

### M4 — Quotations

| ID | Title | Status |
|---|---|---|
| T18 | Quotation backend core | `[x]` |
| T19 | Quotation approval and rejection | `[x]` |
| T20 | Quotation PDF | `[x]` |
| T21 | Quotation frontend | `[x]` |
| T22 | Quotation end-to-end verification | `[x]` |

### M5 — Invoices

| ID | Title | Status |
|---|---|---|
| T23 | Invoice conversion and read API | `[x]` |
| T24 | Invoice approval, reservation, and void | `[x]` |
| T25 | Invoice PDF | `[x]` |
| T26 | Invoice frontend | `[x]` |
| T27 | Invoice end-to-end verification | `[x]` |

### M6 — Installations

| ID | Title | Status |
|---|---|---|
| T28 | Installation creation and status API | `[x]` |
| T29 | Release, consume, return, and damage API | `[x]` |
| T30 | Installation completion and warranty creation | `[x]` |
| T31 | Installation frontend | `[x]` |
| T32 | Installation end-to-end verification | `[x]` |

### M7 — Warranties

| ID | Title | Status |
|---|---|---|
| T33 | Warranty query, update, and status API | `[x]` |
| T34 | Warranty frontend and alerts | `[x]` |
| T35 | Warranty end-to-end verification | `[x]` |

### M8 — Dashboard & Alerts

| ID | Title | Status |
|---|---|---|
| T36 | Dashboard summary backend | `[x]` payments remain out of scope (`BLK-01` resolved) |
| T37 | Dashboard frontend | `[x]` |
| T38 | Dashboard and alerts end-to-end verification | `[x]` |

### M9 — Hardening & Delivery

| ID | Title | Status |
|---|---|---|
| T39 | Cross-module business workflow E2E | `[x]` |
| T40 | Security, validation, and error audit | `[x]` |
| T41 | Data integrity and performance review | `[x]` |
| T42 | Deployment configuration and runbook | `[x]` |
| T43 | Final acceptance verification | `[x]` |

## Resolved decisions

Owner decisions recorded 2026-11-30. These are binding for implementation.

| ID | Resolution |
|---|---|
| `AMB-01` | `SPEC.md` is canonical; no `specs.md`. |
| `INC-01` | `InstallationItem` gains required `productId`/`product`; `invoiceItemId` is optional. Validate before migration. |
| `AMB-02` | Standalone installations are allowed. |
| `AMB-03` | Dashboard inventory value uses `unitCost`. |
| `AMB-04` | `express-session` + `connect-pg-simple`; no MemoryStore in production. |
| `AMB-05` | Expired quotations cannot be approved or converted until validity is extended. |
| `AMB-06` | Void is blocked while active installations or unreconciled released stock exist. |
| `AMB-07` | Yearly numbering: `QT-YYYY-0001`, `INV-YYYY-0001`. |
| `AMB-08` | PDFKit in a dedicated `pdfService`. |
| `AMB-09` | Append-only activity feed covering document, installation, and inventory events; payments reserved. |
| `AMB-10` | Pagination default 20, maximum 100. |
| `INC-02` | Plain CSS; no Tailwind. |
| `INC-03` | `bcryptjs` (bcrypt-compatible). |

## Resolved blockers and assumptions

Resolved 2026-12-03 (see `implementation-plan.md` §7):

| ID | Resolution |
|---|---|
| `BLK-01` | Payments stay outside the MVP. `PAYMENT_RECORDED` remains reserved but is never emitted; the activity feed excludes payments. |
| `BLK-02` | Standalone lines never reserve stock. Release deducts `onHand`, return restores it, consume records actuals, damage writes off released units, completion finalizes consumption, and cancellation returns unreconciled released units. |
| `ASM-01` | Renewal extends `validUntil`; no new quotation is created. |
| `ASM-02` | Cancellation deducts recorded consumption and returns remaining usable released quantities. |
| `ASM-03` | Quotations/invoices use yearly numbers; installation numbers remain `INS-0001`. |
| `ASM-04` | Inventory value is `unitCost * onHand`. |
| `ASM-05` | An append-only `Activity` table feeds recent activity; movements remain the stock source of truth. |

## Architectural decisions

### Confirmed by the specification suite and owner decisions

- **AD-01 — Canonical requirements:** `SPEC.md` + `docs/01`–`docs/06` + `PROJECT.md`; no `specs.md`.
- **AD-02 — Clean migration reset:** Replace the inconsistent migration history with one fresh initial migration.
- **AD-03 — Modular monolith:** React client, Express API, Prisma/PostgreSQL; feature modules with routes/controller/service.
- **AD-04 — Deep inventory module:** `reservationAllocator` owns FIFO allocation, partial reservations, and shortages.
- **AD-05 — Released stock is a subset of reserved:** `RELEASE` is audit-only. `CONSUME` records actual installed quantities without changing stock; completion/cancellation applies the physical deductions. `DAMAGE` deducts immediately.
- **AD-06 — Immutable invoices:** No edit/delete endpoints; only `PENDING → APPROVED → VOID`, with void blocked while installations or released stock are unreconciled.
- **AD-07 — Warranty creation:** Completion creates one warranty per consumed installation line; status is computed.
- **AD-08 — In-app alerts only:** No email/SMS in MVP.
- **AD-09 — MVP exclusions:** No payments, PWA/offline, photos, suppliers, customer portal, or RBAC. Payment activity stays reserved but is not emitted (`BLK-01` resolved).
- **AD-10 — Sessions:** `express-session` + `connect-pg-simple`; never MemoryStore in production.
- **AD-11 — Documents:** PDFKit in `pdfService`; yearly numbering `QT-YYYY-0001` / `INV-YYYY-0001`.
- **AD-12 — Activity:** Append-only `Activity` feed written through `activityService`; movements remain the stock source of truth.
- **AD-13 — Pagination:** default 20, maximum 100.
- **AD-14 — Styling and hashing:** Plain CSS; `bcryptjs` with 10 salt rounds.
- **AD-15 — Standalone installations:** Allowed with nullable `invoiceItemId` and required `productId`; their release/return/consume/damage behavior follows `BLK-02` as resolved.

## Important notes for the next agent

1. Read `state.md`, the effective specification set, and `implementation-plan.md` before touching code.
2. Do not create or reference `specs.md`; `SPEC.md` is canonical.
3. Do not mark a ticket complete without verifying every acceptance criterion and running the required tests.
4. Update this file after every ticket: status, verification notes, decisions, and blockers.
5. `T01`-`T43` are complete; M1–M9 are closed and the MVP is delivered. `T43` re-ran the full server (42 files, 765 tests) and client (15 files, 91 tests) suites, both lints, the production build, the 11-check production-mode deployment smoke test, and an 11-check live-browser acceptance walkthrough, and mapped all 18 critical acceptance checks in `docs/06-testing-and-delivery.md` to passing evidence. Evidence is in `docs/verification/T43-final-acceptance.md`. The dashboard is live at `/` against `GET /api/dashboard/summary`, `/api/products`, `/api/inventory/alerts`, and `/api/alerts/warranties` and was verified end to end in `T38`. The cross-module workflow was verified end to end in `T39`, the security/validation/error audit in `T40` verified every protected route, the error contract, and production configuration, `T41` added the list/query indexes plus N+1, pagination, transaction, and counter-invariant coverage, and `T42` added the Render blueprint, production release sequence, deployment smoke script, and runbook. The T33 API is live at `/api/warranties` and `/api/alerts/warranties`, and the T34/T35-verified client is live at `/warranties`. The schema and init migration already include the resolved `INC-01` change (`InstallationItem.productId` required, `invoiceItemId` optional).
6. The repository already had uncommitted changes before planning. Do not revert or delete them.
7. `server/.env` now contains the documented development variables; keep it ignored and never commit secrets.
8. Use a disposable PostgreSQL database for server tests; never test against production.
9. Keep `server/generated/prisma/` and `.env` out of git.
10. `client/src/app/App.jsx` is a routed shell. Auth, inventory, customers, quotations, invoices, installations, warranties, and the dashboard are live against the API; the dashboard renders summary cards, an inventory overview, low-stock alerts, warranty alerts, and recent activity from `T37`, verified end to end in `T38`. The installation pages are live and `T31` and `T32` are recorded as complete; the warranty page is live and `T34` and `T35` are recorded as complete. All MVP routes are live; do not reintroduce hardcoded mock figures. Quotation conversion creates a real `PENDING` invoice, and `T26`/`T27` provide and verify the live invoice list/detail flow end to end.
11. `BLK-01` and `BLK-02` are resolved: payments remain out of scope, and standalone installation inventory actions follow the documented release/return/consume/damage rules.
12. All client HTTP traffic must go through `client/src/services/api.js` (or a module service such as `auth.js` built on it). Do not call `fetch` directly in components or pages, and do not hardcode API hosts; development uses the Vite `/api` proxy and production uses `VITE_API_URL`.

## Change log

| Date | Change |
|---|---|
| 2026-11-29 | Created `implementation-plan.md` and `state.md`. No application functionality implemented. |
| 2026-11-30 | Recorded owner decisions `AMB-01`–`AMB-10`, `INC-01`–`INC-03`; updated specs, plan, README, and `PROJECT.md`. Added `T04A` and open blockers `BLK-01`, `BLK-02`, assumptions `ASM-01`–`ASM-05`. |
| 2026-12-01 | Completed `T01`: added the server entry, removed the stale Prisma demo, added test runners and smoke tests, environment templates, favicon/metadata, Vite `/api` proxy, lint/git ignores, and the target folder skeleton. Lint, tests, and client build pass. |
| 2026-12-01 | Completed `T03`: added the idempotent `npm run seed` admin script with validation, bcrypt hashing, safe reruns, unit tests, and disposable-database integration tests. Lint and server tests pass. |
| 2026-12-01 | Completed `T04`: added the configured Express app, PostgreSQL-backed sessions, Passport middleware, CORS, health route, centralized 404/error handling, async wrapper, graceful shutdown, and Supertest coverage including cross-instance session persistence. Lint and server tests pass. |
| 2026-12-01 | Completed `T04A`: added the append-only `activityService` (`record`/`list`), event validation with JSON-safe metadata, deterministic cursor pagination, module usage notes, and unit/integration tests including transaction rollback. Lint and server tests pass. |
| 2026-12-01 | Completed `T05`: fixed password-change verification and reuse rejection, added login validation and standard auth error responses, destroyed the session on logout, hardened `requireAuth`, and added unit plus disposable-database Supertest coverage for login, logout, `me`, password change, and the absence of registration. Lint and server tests pass. |
| 2026-12-01 | Completed `T06`: added `react-router-dom`, a session-aware `AuthProvider`/`useAuth`, protected routes, the login page, the responsive shell, shared loading/error/empty components, placeholder pages for every MVP route, a minimal fetch wrapper, and RTL auth tests. Moved all styles into `client/src/styles/`. Lint, client tests, build, and responsive rendering checks pass. |
| 2026-12-01 | Completed `T07`: hardened `services/api.js` with credentialed JSON requests, normalized `ApiError`s, non-JSON/empty-response safety, status fallbacks, and production `VITE_API_URL` handling; added 11 unit tests, a 3-check live HTTP integration suite, and verified the Vite `/api` proxy with login/me/logout cookies. Updated client environment documentation. Lint, tests, and build pass. |
| 2026-12-01 | Completed `T08`: verified the full authentication slice against a disposable PostgreSQL database with 91 server tests, 20 client tests, lint, and a production build; ran a 17-check headless-Chrome smoke test through the Vite proxy and real Express API; proved session persistence across a real server process restart. Added `docs/verification/T08-authentication.md` and closed M1. No application changes were required. |
| 2026-12-01 | Completed `T10`: added the append-only inventory ledger service covering all seven movement effects, stock-in and adjustment endpoints with transactional activity events, movement listing with product/type/date filters and pagination, invariant enforcement, and optimistic concurrency guards. Extracted shared pagination and added 49 unit plus 23 disposable-PostgreSQL tests. Server lint and all 231 tests pass. Also recorded the existing `T09` completion for ledger consistency. |
| 2026-12-02 | Completed `T11`: added the transaction-safe FIFO reservation allocator with partial reservations, shortage reporting, idempotency, and optimistic conflict guards, plus 23 unit and 8 disposable-PostgreSQL tests. Server lint and all 262 tests passed. |
| 2026-12-02 | Completed `T12`: added low-stock alerts and the idempotent manual allocation API, and wired the allocator into stock-in and positive adjustments. Added 16 Supertest and 4 unit tests, updated the allocator test for automatic allocation after stock-in, and confirmed server lint plus all 282 tests pass. |
| 2026-12-02 | Completed `T13`: replaced the inventory placeholder with the live product list, search/low-stock filters, pagination, create/edit, stock-in and adjustment modals, and per-product movement history. Added shared modal/form/badge components, 7 RTL tests, and a headless-Chrome UI smoke test. Client lint, all 27 tests, and the production build pass. |
| 2026-12-02 | Completed `T14`: added a committed inventory API E2E workflow test and verified the live UI through headless Chrome against real PostgreSQL. Product creation, receipts, adjustments, low-stock alerts, FIFO allocation, idempotency, movement history, and the availability invariant passed. Server lint and all 284 tests pass; client lint, all 27 tests, and the production build pass. Added `docs/verification/T14-inventory.md` and closed M2. |
| 2026-12-02 | Completed `T15`: added the customer module with authenticated CRUD, search, pagination, related-document counts and summaries, validation, and reference-safe deletion. Added 45 unit and disposable-PostgreSQL Supertest tests. Server lint and all 329 tests pass. M3 is in progress. |
| 2026-12-02 | Completed `T16`: replaced the customers placeholder with a live list, search, pagination, create/edit forms, reference-safe deletion with confirmation, and a detail modal with contact details and related-document summaries. Added a reusable `ConfirmDialog`, customer form helpers, 10 RTL tests, and a 9-check headless-Firefox smoke test against the real API and PostgreSQL. Client lint, all 37 tests, and the production build pass. |
| 2026-12-02 | Completed `T17`: added a committed customer API E2E workflow test and verified the live UI through headless Brave against real PostgreSQL. Creation, case-insensitive search, editing, detail counts/summaries, reference-safe `409` deletion, unreferenced deletion, and pagination all passed. Server lint and all 332 tests pass; client lint, all 37 tests, and the production build pass. Added `docs/verification/T17-customers.md` and closed M3. |
| 2026-12-02 | Completed `T18`: added the authenticated quotation backend core with draft creation, listing/filtering/search, detail retrieval, draft-only item replacement, product name/price snapshots, computed totals, transactional `QT-YYYY-0001` yearly numbering, and `QUOTATION_CREATED` activity events. Added 37 unit and 34 disposable-PostgreSQL Supertest tests. Server lint and all 403 tests pass. M4 is in progress. |
| 2026-12-02 | Completed `T19`: added owner-confirmed quotation approval (both `customerApprovedAt` and `approvedAt`), terminal rejection, and validity extension for draft/approved quotations, with expiry and transition guards plus a `QUOTATION_APPROVED` activity event. Added unit and disposable-PostgreSQL Supertest coverage. Server lint and all 439 tests pass. M4 is in progress; T20 is next. |
| 2026-12-02 | Completed `T20`: added the PDFKit `pdfService.renderQuotation` and authenticated `GET /api/quotations/:id/pdf`, rendering quotations from stored snapshots with `application/pdf` downloads and `PDF_ERROR` failure handling. Added text-extracted content, snapshot-stability, auth, and error tests using `pdf-parse`. Server lint and all 446 tests pass. M4 is in progress; T21 is next. |
| 2026-12-02 | Completed `T21`: replaced the quotation placeholders with live list, builder, and detail pages plus a quotation service and form helpers. Added search/status filters, pagination, customer/product selection, quantity and price overrides, live totals, draft editing, approval with `customerApprovedAt`, rejection, validity extension, expired gating, snapshot rendering, PDF download, and loading/empty/error/success states. Added 16 RTL tests and a 10-check headless-Chrome smoke test. Client lint, all 53 tests, and the production build pass. M4 remains in progress; T22 is next. |
| 2026-12-02 | Completed `T22`: added a committed quotation API E2E workflow test and verified the live UI through headless Chrome against real PostgreSQL. Draft creation/editing, approval with both timestamps, PDF content and snapshot stability, expiry blocking with validity extension, terminal rejection, yearly numbering, pagination, and activity events all passed. Server lint and all 450 tests pass; client lint, all 53 tests, and the production build pass. Added `docs/verification/T22-quotations.md` and closed M4. |
| 2026-12-03 | Completed `T23`: added authenticated invoice reads and approved-quotation conversion. Conversion copies customer/item snapshots into one `PENDING` invoice, marks the quotation `CONVERTED`, uses transactional `INV-YYYY-0001` yearly numbering, and writes `INVOICE_ISSUED`. Lists support customer/status/shortage filters and pagination; details expose item reservation counters, aggregates, and computed `hasShortage`; invoices have no update/delete routes. Added 20 unit and 15 disposable-PostgreSQL Supertest tests. Server lint and all 485 tests pass. M5 remains in progress; T24 is next. |
| 2026-12-03 | Completed `T24`: added authenticated invoice approval and void. Approval sets `approvedAt` and runs FIFO reservation in the same transaction; void requires a reason, blocks active installations and unreconciled released stock, releases only remaining reservations via `RETURN` movements, reallocates freed stock, retains consumption history, and records `INVOICE_VOIDED`. Added 7 unit and 10 disposable-PostgreSQL Supertest tests. Server lint and all 502 tests pass. M5 remains in progress; T25 is next. |
| 2026-12-03 | Completed `T25`: added PDFKit `pdfService.renderInvoice` and authenticated `GET /api/invoices/:id/pdf`, rendering invoices from stored snapshots with `application/pdf` downloads, status/date details, and `PDF_ERROR` failure handling. Refactored shared PDF helpers so quotation output is unchanged. Added 3 unit and 4 disposable-PostgreSQL invoice PDF tests covering content, status, void dates, snapshot stability, auth, and standard errors. Server lint and all 509 tests pass. M5 remains in progress; T26 is next. |
| 2026-12-03 | Completed `T26`: replaced the invoice placeholders with live list and detail pages, a credentialed invoice service, form helpers, shortage warnings, reservation progress, confirm-before-approve, confirm-and-reason voiding, PDF download, and responsive invoice styles. Added additive `canVoid`/`voidBlockers` detail fields computed from linked installations so the UI can disable void and explain blockers. Added 10 RTL tests, 3 server unit tests, and detail-contract assertions; server lint and all 512 tests pass, client lint and all 63 tests pass, and the production build succeeds. A 39-check headless-Brave smoke test against real PostgreSQL passed. M5 remains in progress; T27 is next. |
| 2026-12-03 | Completed `T27`: added a committed invoice API E2E workflow test covering conversion, FIFO approval with partial reservations and shortages, stock receipt reallocation, idempotent manual allocation, and voiding with retained history. Verified the live UI through headless Brave against real PostgreSQL with 24 checks covering conversion, approval, shortage display, inventory receipt, cleared shortage, manual reallocation, reasoned void, ledger/activity evidence, PDF output, list status, and responsive layout. Server lint and all 513 tests pass; client lint, all 63 tests, and the production build pass. Added `docs/verification/T27-invoices.md` and closed M5. |
| 2026-12-03 | Completed `T28`: verified the existing installation creation/status API implementation, including invoice-backed and standalone creation, forward-only status transitions, `INS-0001` numbering, list/detail/pagination/auth, and creation/status activity events. No application code changes were required because the implementation was already present. Server lint and 558 tests pass (one parallel cleanup-hook timeout passed on rerun); client lint and 74 tests pass with a single worker. M6 is in progress; T29 is next. |
| 2026-12-03 | Completed `T29`: verified the existing release/consume/return/damage API implementation for invoice-backed and standalone lines, including audit-only versus physical release, consume actuals, reservation release and reallocation, standalone `onHand` restoration, reasoned damage without double deduction, over-quantity `409` guards, transaction rollback, and activity/ledger evidence. Added three focused E2E cases and auth coverage for all four action routes; no application code changes were required. Server lint and all 561 tests pass. M6 is in progress; T30 is next. |
| 2026-12-03 | Completed `T30`: verified the existing completion/cancellation and warranty-creation implementation. Completion requires `IN_PROGRESS` and zero outstanding released stock, applies invoice-backed `CONSUME` deductions, sets `completedAt`, and creates one default-duration warranty per consumed line; cancellation deducts recorded consumption, returns usable released units, re-runs allocation, and records activity. Added two E2E cases (multi-line warranty creation and completion guards) plus auth coverage for complete/cancel; no application code changes were required. Server lint and all 563 tests pass. M6 is in progress; T31 is next. |
| 2026-12-03 | Completed `T31`: verified the installation frontend (list/detail, filters, creation, workflow controls, stock actions, completion/cancellation, warranties) against the acceptance criteria. Fixed the schedule/notes edit validator so it no longer reuses create-form item checks, and hardened the completion guard to derive outstanding stock from line progress. Added RTL coverage for invoice-backed creation and editing, the item-derived completion guard, and existing action flows. Client lint and all 77 tests pass and the production build succeeds; a 23-check headless-Chrome smoke test against a contract-faithful stub API passed. M6 is in progress; T32 is next. |
| 2026-12-03 | Completed `T32`: verified the existing installation E2E coverage (`server/tests/installations.e2e.test.js`, 14 tests) against a disposable embedded PostgreSQL 19 instance, covering approved-invoice creation, status transitions, audit-only release, partial consumption, return with reallocation, reasoned damage, completion with consumption deductions and warranty creation, cancellation with usable-unit return, and ledger/activity/counter evidence. An 18-check headless-Chrome smoke test ran the live UI against the real API and database. Server lint and all 565 tests pass; client lint, all 77 tests, and the production build pass. Added `docs/verification/T32-installations.md` and closed M6; T33 is next. |
| 2026-12-03 | Completed `T33`: added the authenticated warranty list/get/patch API and the `GET /api/alerts/warranties` alert endpoint. Lists support computed status, product, and customer filters with 20/100 pagination; details include product and installation/customer context; patches recompute `expiresAt` from start date and duration with calendar-month clamping; status is computed from `expiresAt` and `WARRANTY_ALERT_DAYS` (default 30). Added 28 unit and 20 disposable-PostgreSQL Supertest tests. Server lint and all 613 tests pass; client lint passes. M7 is in progress; T34 is next. |
| 2026-12-04 | Completed `T34`: replaced the warranty placeholder with a live list, status filter, 20-row pagination, computed expiry/status badges, and an edit modal for start date, duration, serial number, and notes. Added a topbar alert indicator with the API alert total linking to `/warranties?alerts=1`, plus loading/empty/error/success states and responsive styles. Added 10 RTL tests and ran a 16-check headless-Chrome expiry-override check. Client lint, all 87 tests, and the production build pass. M7 is in progress; T35 is next. |
| 2026-12-04 | Completed `T35`: added a committed warranty API E2E workflow test covering completion-generated warranties, owner start/duration overrides with month-end clamping, and forced expiring/expired alerts, then verified the live UI through headless Chrome against real PostgreSQL with 14 checks covering generated-warranty context, edit/expiry/status recomputation, the topbar alert count, the alert view, and responsive layout. Server lint and all 616 tests pass; client lint, all 87 tests, and the production build pass. Added `docs/verification/T35-warranties.md` and closed M7; T36 is next. |
| 2026-12-04 | Completed `T36`: added authenticated `GET /api/dashboard/summary` with unit-cost inventory valuation, low-stock count, active installation and pending quotation counts, approved-invoice shortages, warranty alert count, and a newest-first activity feed that excludes reserved payment events. Added 18 unit and 5 disposable-PostgreSQL Supertest tests. Server lint and all 639 tests pass (one earlier full run hit the known parallel teardown timeout; the final run passed completely). M8 is in progress; T37 is next. |
| 2026-12-04 | Completed `T37`: replaced the dashboard placeholder with live summary cards, an inventory overview, low-stock alerts, warranty alerts, and a recent-activity feed driven by `GET /api/dashboard/summary` plus the product, inventory-alert, and warranty-alert APIs. Added card/entity links, activity type mapping, refresh/loading/empty/error states, responsive dashboard styles, and 4 RTL tests. Client lint, all 91 tests, and the production build pass; a headless-Brave CDP check confirmed the live rendering, link targets, and no horizontal overflow at 1440px/600px. M8 is in progress; T38 is next. |
| 2026-12-04 | Completed `T38`: added a committed dashboard E2E workflow test that drives real invoices, installations, completion-generated warranties, owner expiry overrides, a shortage invoice, and open quotations, then proves the dashboard valuation and every count agree with the inventory, installation, quotation, invoice, and warranty modules. Verified the alert badge contract, activity ordering/payment exclusion, and auth. Server lint and all 641 tests pass (single-worker); client lint, all 91 tests, and the production build pass; a 25-check headless-Brave run verified the live cards, alert panels, topbar badge, activity feed, links, and responsive layout. Added `docs/verification/T38-dashboard-alerts.md` and closed M8; T39 is next. |
| 2026-12-04 | Completed `T39`: added a committed cross-module workflow E2E test that creates products/customer, receives stock, approves and converts a quotation, approves the invoice with FIFO reservation, runs an invoice-backed installation through release/partial consume/return/damage/completion, generates and overrides warranties, and verifies the movement ledger, invoice history, alerts, dashboard counts, and activity feed without manual database edits. Server lint and all 643 tests pass (single-worker); client lint, all 91 tests, and the production build pass; a 40-check headless-Brave run verified the same workflow through the live UI. Added `docs/verification/T39-cross-module-workflow.md`; T40 is next. |
| 2026-12-04 | Completed `T40`: audited every protected route with a 47-route unauthenticated Supertest matrix, confirmed only login and the health probe are public, exercised server-side validation and the standard error shape across every module, scanned responses for password hashes and configuration secrets, and reviewed CORS, cookie, trust-proxy, and PostgreSQL session-store settings. Fixed pagination overflow (`400` instead of a possible driver `500`), mapped oversized bodies to `413 VALIDATION_ERROR`, added documented `413`/`415` codes, and made logout clear the production cookie with matching `HttpOnly`/`SameSite`/`Secure` attributes. Added 111 security tests. Server lint and all 754 tests pass (single-worker); client lint, all 91 tests, and the production build pass. Added `docs/verification/T40-security-validation.md`; T41 is next. |
| 2026-12-04 | Completed `T41`: reviewed indexes, query patterns, transaction boundaries, pagination, and invariants. Added migration `20261204115822_t41_data_integrity_indexes` with 21 indexes for documented list filters/orderings (customer/status + `createdAt` composites, relation lookups, product-name/low-stock, movement type/date, warranty product/expiry) and updated `schema.prisma`. Added `server/tests/integrity.performance.test.js` (3 tests) proving dashboard/list/PDF query counts stay constant from 1 to 31 rows and a 30-line invoice, asserting every new index exists, and verifying stock/invoice/installation counter invariants plus ledger replay after a mixed release/consume/return/damage/completion workflow. Enabled inert Prisma query events for measurement. Server lint and all 757 tests pass (single-worker); client unchanged. Added `docs/verification/T41-data-integrity-performance.md`; T42 is next. |
| 2026-12-04 | Completed `T42`: added the Render Blueprint (managed PostgreSQL, Express API web service, React static site), release scripts (`db:generate`, `db:migrate`, `db:seed`, `start:production`, `smoke:deployment`), a production-safe 11-check deployment smoke script, production `CLIENT_ORIGIN` fail-fast validation, and `docs/DEPLOYMENT.md` with environment variables, release/rollback, secret rotation, and smoke-test checklists. Added 8 deployment tests proving the blueprint/config, double migration deploy, double seed idempotency, production-mode process start, secure cookies, CORS, and customer CRUD/logout. Server lint and all 765 tests pass (single-worker); client lint, all 91 tests, and the production build pass. Added `docs/verification/T42-deployment.md`; T43 is next. |
| 2026-12-04 | Completed `T43`: re-ran the full server (42 files, 765 tests) and client (15 files, 91 tests) suites, both lints, and the production build; repeated the 11-check production-mode deployment smoke test against a fresh migrated/seeded database; ran an 11-check headless-Chrome walkthrough of the live client against the real API and PostgreSQL covering redirect/login, live dashboard cards, low-stock/warranty/activity panels, required-field validation, shortage/expiry states, and responsive layout; mapped all 18 critical acceptance checks in `docs/06-testing-and-delivery.md` to passing evidence; audited production paths for mock data; and recorded the remaining known issues (root ESLint junction, pre-existing Prisma/ESLint transitive advisories). Added `docs/verification/T43-final-acceptance.md`. The MVP is complete and M9 is closed. |
