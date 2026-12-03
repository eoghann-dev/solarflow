# SolarFlow Implementation Plan

> Planning artifact only. This document does not implement application functionality.

## 1. Purpose and constraints

This plan converts `PROJECT.md` and the specification suite into executable milestones and tickets. Agents must not implement requirements that are not supported by the specifications. If a requirement is ambiguous, stop and record it in `state.md`; do not silently choose a behavior.

### Source-of-truth precedence

1. `PROJECT.md` — product requirements.
2. `SPEC.md` and `docs/01`–`docs/06` — implementation contracts.
3. `README.md` and `TODO.md` — secondary context only; where they conflict with 1–2, they are not authoritative.

### Canonical requirements file

The canonical requirements file is `SPEC.md`; there is no `specs.md`. The effective specification set is:

- `SPEC.md`
- `docs/01-architecture.md`
- `docs/02-data-model.md`
- `docs/03-business-rules.md`
- `docs/04-api-spec.md`
- `docs/05-frontend-spec.md`
- `docs/06-testing-and-delivery.md`
- `PROJECT.md`

Do not create or reference `specs.md`. If a file with that name appears later, treat it as non-canonical unless the user explicitly changes the requirements filename.

### Definition of Done for every ticket

- All acceptance criteria are verified, not assumed.
- Required tests are written and pass.
- Lint passes in the affected package(s).
- No hardcoded business data or mock API responses remain in the implemented path.
- Architectural decisions and any new ambiguity are recorded in `state.md`.
- `state.md` is updated: ticket moved to completed, verification notes added.
- No changes are made to the specification files.

## 2. Required reading sets

Every ticket names a reading set. An agent must read every file in that set before starting the ticket. `state.md` and `implementation-plan.md` are always included.

| Set | Files |
|---|---|
| `R0` | `state.md`, `SPEC.md`, `PROJECT.md`, `implementation-plan.md` |
| `R-F` | `R0`, `docs/01-architecture.md`, `docs/06-testing-and-delivery.md` |
| `R-DB` | `R-F`, `docs/02-data-model.md` |
| `R-BE` | `R-DB`, `docs/03-business-rules.md`, `docs/04-api-spec.md` |
| `R-FE` | `R-F`, `docs/04-api-spec.md`, `docs/05-frontend-spec.md` |
| `R-E2E` | `R0`, `docs/03-business-rules.md`, `docs/04-api-spec.md`, `docs/05-frontend-spec.md`, `docs/06-testing-and-delivery.md` |

## 3. Architecture and deep modules

The system remains a modular monolith: React client, Express API, Prisma/PostgreSQL. Controllers handle HTTP; services own business rules and transactions.

| Deep module | Small public interface | Owns | Used by |
|---|---|---|---|
| `reservationAllocator` | `allocateReservations(tx, productIds?)` | FIFO ordering, partial reservation, shortage calculation, idempotency | invoices, stock-in, returns, damage, void |
| `inventoryService` | `applyMovement(tx, input)`, `getAvailability(productId)` | Movement effects, stock invariants, append-only ledger | products, invoices, installations |
| `activityService` | `record(tx, event)`, `list(limit, before?)` | Append-only activity feed and event summaries | quotations, invoices, installations, inventory, dashboard |
| `documentService` | `createQuotation`, `approveQuotation`, `convertToInvoice`, `approveInvoice`, `voidInvoice` | Status transitions, snapshots, yearly numbering, invoice immutability | quotations, invoices |
| `installationService` | `create`, `transition`, `release`, `consume`, `returnItems`, `damage`, `complete`, `cancel` | Installation workflow, line quantities, completion guard | installations, warranties |
| `warrantyService` | `createForInstallation`, `computeStatus`, `recomputeExpiry` | Warranty date math, status, alert window | installations, warranties, dashboard |
| `pdfService` | `renderQuotation`, `renderInvoice` | PDF templates from immutable snapshots | quotations, invoices |
| `authService` | Existing auth functions plus safe-user mapping | Credentials, hashing, password change | auth routes |

### Vertical-slice strategy

Each milestone ends with an end-to-end verification ticket. Backend and frontend tickets are separate where useful, but no milestone is complete until the UI, API, database, and tests work together.

## 4. Milestones

| Milestone | Outcome | Tickets |
|---|---|---|
| M1 — Foundation & Authentication | Clean scaffold, database, seed, Express app, activity foundation, auth, client shell | T01–T08 plus T04A |
| M2 — Products & Inventory | Product CRUD, ledger, stock operations, FIFO allocator, inventory UI | T09–T14 |
| M3 — Customers | Customer CRUD and UI | T15–T17 |
| M4 — Quotations | Draft/approval/rejection, PDF, quotation UI | T18–T22 |
| M5 — Invoices | Conversion, immutable invoices, approval/reservation, void, PDF, UI | T23–T27 |
| M6 — Installations | Creation/status, release/consume/return/damage, completion, UI | T28–T32 |
| M7 — Warranties | Warranty queries/updates, status, alerts, UI | T33–T35 |
| M8 — Dashboard & Alerts | Live summary, low-stock and warranty alerts | T36–T38 |
| M9 — Hardening & Delivery | Cross-module E2E, security/data review, Render deployment, final acceptance | T39–T43 |

### Critical path

```text
T01 -> T02 -> T03 -> T05 -> T06 -> T07 -> T08
T02 -> T04 -> T04A -> T05
T05 -> T09 -> T10 -> T11 -> T12 -> T13 -> T14
T15 -> T18 -> T19 -> T23 -> T24 -> T28 -> T29 -> T30 -> T33 -> T36 -> T37 -> T38
T14 + T22 + T27 + T32 + T35 + T38 -> T39 -> T40 -> T41 -> T42 -> T43
```

## 5. Tickets

### M1 — Foundation & Authentication

#### T01 — Project scaffolding and tooling baseline

**Description:** Normalize the repository for implementation without adding business features. Establish scripts, test runners, environment template, favicon, Vite/API wiring, and clean module folders.

**Dependencies:** None.

**Blockers:** None.

**Required specification files:** `R-F`.

**Implementation tasks:**
- Add `server/src/index.js` as the thin entry that imports `./server.js`; keep `app.js` and `server.js` for T04.
- Remove or replace the stale `server/src/script.js` Prisma demo; create `server/scripts/` for the admin seed.
- Add `server/.env.example` with all variables from `docs/01-architecture.md` (no secrets).
- Add `test` scripts and Vitest configuration to `client/` and `server/`; add required dev dependencies.
- Add `client/public/favicon.svg`; update `client/index.html` metadata.
- Configure Vite dev proxy for `/api` and a production `VITE_API_URL` path.
- Ensure `.gitignore` excludes `.env`, generated Prisma, coverage, and build output.
- Create the target folder skeleton under `client/src` and `server/src`.

**Acceptance criteria:**
- `npm run lint` succeeds in both packages.
- Client `npm run build` succeeds.
- Test commands are configured and execute successfully with at least a smoke test.
- No references to the removed `Post` model remain.
- No secrets or generated client files are tracked.

**Testing requirements:**
- Run lint and build commands.
- Add one client smoke test and one server smoke test to prove the runners work.

**Expected deliverables:**
- Updated scripts/configs, `.env.example`, favicon, folder skeleton, smoke tests.

---

#### T02 — Reset Prisma schema and initial migration

**Description:** Replace the inconsistent migration history with one clean initial migration matching the target data model.

**Dependencies:** T01.

**Blockers:** None. `INC-01` is resolved by adding `InstallationItem.productId`/`product`; `invoiceItemId` is optional for standalone installations.

**Required specification files:** `R-DB`.

**Implementation tasks:**
- Rewrite `server/prisma/schema.prisma` from `docs/02-data-model.md`.
- Add required `InstallationItem.productId` with a `Product` relation; make `invoiceItemId` optional.
- Add the `ActivityType` enum and append-only `Activity` model.
- Delete the existing migrations and create a fresh `init` migration.
- Add indexes and, where practical, database check constraints for the documented invariants.
- Generate the Prisma client into `server/generated/prisma` and verify `server/lib/prisma.js` imports it.

**Acceptance criteria:**
- `npx prisma validate` passes before migration.
- `npx prisma migrate reset --force` creates every table, enum, relation, and index on a clean database.
- `npx prisma generate` succeeds.
- `InstallationItem` supports both invoice-backed and standalone rows.
- No stale `quantity` or `description` columns remain from the old schema.

**Testing requirements:**
- Schema validation before migration.
- Migration smoke test against a disposable PostgreSQL database.
- A minimal Prisma query test for each top-level model, including `Activity` and a standalone `InstallationItem`.

**Expected deliverables:**
- Final `schema.prisma`, clean initial migration, generated client.

---

#### T03 — Idempotent admin seed

**Description:** Create the initial administrator through a secure, repeatable seed process. No public registration endpoint.

**Dependencies:** T02.

**Blockers:** None.

**Required specification files:** `R-DB`.

**Implementation tasks:**
- Add `server/scripts/seed-admin.js`.
- Validate `ADMIN_USERNAME` and `ADMIN_PASSWORD`; fail clearly when missing or invalid.
- Hash with bcrypt-compatible hashing at 10 salt rounds.
- Skip creation when the username already exists; never log plaintext passwords.
- Add an `npm run seed` script.

**Acceptance criteria:**
- Seeding an empty database creates exactly one admin.
- Running the seed again does not create a duplicate or change the password.
- Stored password hash verifies with bcryptjs.
- Missing/invalid environment variables fail with a clear message.

**Testing requirements:**
- Integration test against the test database.
- Unit test for idempotency and validation.

**Expected deliverables:**
- Seed script, npm script, documented environment requirements.

---

#### T04 — Express application foundation

**Description:** Build the Express app shell: middleware, sessions, Passport initialization, CORS, health route, 404 handling, and centralized errors.

**Dependencies:** T01, T02.

**Blockers:** None. `AMB-04` is resolved: use `express-session` with `connect-pg-simple`; never use MemoryStore in production.

**Required specification files:** `R-F`, `docs/04-api-spec.md`.

**Implementation tasks:**
- Implement `server/src/app.js` exporting the configured app without listening.
- Implement `server/src/server.js` for listen and graceful shutdown; keep `index.js` as the entry.
- Mount JSON parsing, `express-session` backed by `connect-pg-simple`, Passport initialize/session, CORS with credentials, and trust proxy.
- Add `/api/health`, 404 handler, async wrapper, and centralized error middleware with the documented error shape.
- Export the app for Supertest.

**Acceptance criteria:**
- `GET /api/health` returns `200` JSON.
- Unknown routes return `404` with the standard error shape.
- Unexpected errors return `500` without leaking stack traces in production.
- Session data persists in PostgreSQL and survives server restarts.
- Session cookie is `httpOnly`, `sameSite=lax`, and `secure` in production.
- CORS allows only `CLIENT_ORIGIN` with credentials.

**Testing requirements:**
- Supertest tests for health, 404, error shape, CORS, and cookie attributes.
- Session persistence test across two app instances against the test database.

**Expected deliverables:**
- `app.js`, `server.js`, `index.js`, session store config, middleware, health route.

---

#### T04A — Activity event foundation

**Description:** Add the append-only activity service used by document, installation, inventory, and dashboard modules.

**Dependencies:** T02, T04.

**Blockers:** None.

**Required specification files:** `R-DB`.

**Implementation tasks:**
- Implement `activityService.record(tx, event)` for the documented `ActivityType` values.
- Implement `activityService.list(limit, before?)` with deterministic newest-first ordering.
- Validate required event fields and keep metadata JSON-safe.
- Never update or delete activity rows.
- Add unit tests for recording, ordering, and append-only behavior.

**Acceptance criteria:**
- Services can record an activity event inside an existing transaction.
- Activity rows are append-only and newest-first.
- The service rejects unknown types and missing summaries.
- The dashboard can consume the service without querying module tables directly.

**Testing requirements:**
- Unit tests for record/list/validation.
- Integration test that a failed transaction leaves no activity row.

**Expected deliverables:**
- `activityService`, tests, and usage notes for module tickets.

---

#### T05 — Complete authentication API

**Description:** Finish the existing auth module and fix the password-change defect.

**Dependencies:** T03, T04.

**Blockers:** None.

**Required specification files:** `R-F`, `docs/04-api-spec.md`.

**Implementation tasks:**
- Fix `changeUserPassword` to verify the current hash and reject a reused password.
- Implement/verify login, logout, `me`, and password-change endpoints.
- Add server-side validation for usernames and passwords.
- Ensure `getSafeUser` never returns `passwordHash`.
- Ensure no registration route exists.

**Acceptance criteria:**
- Login sets a session and returns the safe user.
- Logout clears the session.
- `/auth/me` returns the current user without `passwordHash`.
- Wrong current password and reused password are rejected.
- All auth failures use the standard error shape.

**Testing requirements:**
- Supertest auth suite covering success, failure, session persistence, logout, and password change.
- Unit test that the stored hash verifies with bcryptjs.

**Expected deliverables:**
- Updated auth service/controller/routes and tests.

---

#### T06 — Client shell, routing, and auth state

**Description:** Replace the mock dashboard shell with a routed React app and session-aware authentication UI.

**Dependencies:** T04, T05.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Add `react-router-dom`.
- Create `AuthContext` with `user`, `loading`, `login`, `logout`, `changePassword`; check `/auth/me` on mount.
- Add `/login` and protected-route redirect behavior.
- Build the sidebar/topbar shell and placeholder pages for all MVP routes.
- Move styles out of `App.jsx` into `src/styles/`; preserve the responsive green design.
- Add loading, error, and empty-state components.

**Acceptance criteria:**
- Unauthenticated users are redirected to `/login`.
- Successful login navigates to the dashboard.
- Session restoration works on refresh.
- Logout clears the session and returns to `/login`.
- No hardcoded business data remains in the shell.

**Testing requirements:**
- React Testing Library tests for login, redirect, session restore, and logout.
- Manual responsive check at the documented breakpoints.

**Expected deliverables:**
- Router, AuthContext, login page, shell, placeholder pages, styles.

---

#### T07 — API client and development integration

**Description:** Establish one client-side API layer with credentials, JSON handling, and normalized errors.

**Dependencies:** T04, T06.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Implement `client/src/services/api.js` with `credentials: "include"`.
- Normalize `{ error }` responses into a consistent client error type.
- Configure dev proxy and production `VITE_API_URL`.
- Replace ad-hoc fetches in auth pages with the API client.

**Acceptance criteria:**
- Login, logout, and `/auth/me` work through the wrapper in development.
- Errors from the API are displayed consistently.
- No hardcoded API host appears in components.
- The wrapper handles non-JSON error responses safely.

**Testing requirements:**
- Unit tests for success, validation error, unauthorized, and network failure.
- One integration check against the running dev API.

**Expected deliverables:**
- API service, environment config, tests.

---

#### T08 — Authentication end-to-end verification

**Description:** Verify the full auth slice from browser to session cookie to database.

**Dependencies:** T05, T06, T07.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Run the auth acceptance checks from `docs/06-testing-and-delivery.md`.
- Verify no registration endpoint exists.
- Verify session persistence, password change, and logout.
- Record verification evidence in `state.md`.

**Acceptance criteria:**
- All auth acceptance checks pass.
- No password hash is exposed by any endpoint.
- The client guard and server guard both work independently.
- `state.md` is updated.

**Testing requirements:**
- Supertest auth suite, RTL auth tests, and a manual browser smoke test.

**Expected deliverables:**
- Test report and updated state ledger.

---

### M2 — Products & Inventory

#### T09 — Product CRUD backend

**Description:** Implement product management with computed availability and reference-safe deletion.

**Dependencies:** T04, T05.

**Blockers:** None.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Add product module routes/controller/service.
- Implement list with search, low-stock filter, `available = onHand - reserved`, and pagination defaulting to 20 with a maximum of 100.
- Implement create, get, update, and delete.
- Prevent direct edits to `onHand` and `reserved` through the product update endpoint.
- Return `409 CONFLICT` when a product is referenced.

**Acceptance criteria:**
- Product list returns `{ items, total }` and correct availability.
- Validation rejects missing name/SKU, negative quantities, and invalid prices.
- Update cannot change stock counters.
- Referenced products cannot be deleted.
- All routes require authentication.

**Testing requirements:**
- Supertest CRUD, validation, auth, and conflict tests.
- Service unit tests for availability.

**Expected deliverables:**
- Product module and tests.

---

#### T10 — Inventory ledger and stock operations

**Description:** Implement the append-only movement ledger, stock receipts, and manual adjustments.

**Dependencies:** T09.

**Blockers:** None.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement `inventoryService.applyMovement` with the documented movement effects.
- Add stock-in and adjustment endpoints.
- Require a reason for adjustments; reject adjustments that make `onHand < reserved`.
- Add movement listing with product/type/date filters and pagination (default 20, max 100).
- Write `INVENTORY_RECEIPT` and `INVENTORY_ADJUSTMENT` activity events through `activityService`.
- Run all writes in transactions and never update/delete movement rows.

**Acceptance criteria:**
- Stock-in increases `onHand` and writes one `STOCK_IN` movement.
- Adjustment applies the signed delta and writes one `ADJUSTMENT` movement.
- Invalid adjustments are rejected with `409 INVALID_STATE`.
- Movement history is append-only and filterable.
- `available` remains correct after every operation.

**Testing requirements:**
- Unit tests for every movement effect.
- Supertest tests for stock-in, adjustment, invalid adjustment, filters, and auth.

**Expected deliverables:**
- Inventory service, routes, controller, tests.

---

#### T11 — Reservation allocator deep module

**Description:** Implement the core FIFO reservation allocator used by invoices, stock receipts, returns, damage, and voiding.

**Dependencies:** T02, T10.

**Blockers:** None.

**Required specification files:** `R-DB`, `docs/03-business-rules.md`.

**Implementation tasks:**
- Implement `allocateReservations(tx, productIds?)` with FIFO ordering by `invoice.approvedAt`, `invoice.id`, `invoiceItem.id`.
- Calculate demand as `max(0, quantity - consumedQty - reservedQty)`.
- Reserve `min(demand, available)`, update `product.reserved` and `invoiceItem.reservedQty`, and write `RESERVE` movements.
- Write `INVENTORY_RESERVATION` activity events for new reservations.
- Ensure idempotency: running allocation twice does not double-reserve.
- Return allocated quantities and remaining shortages.
- Expose a single transaction-safe interface for callers.

**Acceptance criteria:**
- Older approved invoices are reserved first.
- Partial reservations are allowed and shortages are reported.
- New stock is allocated to the oldest outstanding demand.
- Repeated allocation is idempotent.
- A failed allocation leaves no partial writes.

**Testing requirements:**
- Unit tests with multiple invoices, products, partial stock, and repeated runs.
- Transaction rollback test.
- Concurrency smoke test where practical.

**Expected deliverables:**
- `reservationAllocator` module and tests.

---

#### T12 — Inventory alerts and allocation API

**Description:** Expose low-stock alerts and the manual allocation trigger.

**Dependencies:** T09, T10, T11.

**Blockers:** None.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement `GET /api/inventory/alerts` for products where `available <= lowStockThreshold` and threshold is not zero.
- Implement idempotent `POST /api/inventory/reservations/allocate`.
- Ensure stock-in and positive adjustments invoke the allocator.
- Add auth and validation.

**Acceptance criteria:**
- Low-stock products appear only when the threshold is exceeded or met and threshold is nonzero.
- Manual allocation returns allocated quantities and remaining shortages.
- Repeated manual allocation does not double-reserve.
- All routes require authentication.

**Testing requirements:**
- Supertest tests for alerts, threshold edge cases, manual allocation, and auth.

**Expected deliverables:**
- Alert/allocation routes and tests.

---

#### T13 — Inventory frontend

**Description:** Build the inventory page against the real API.

**Dependencies:** T07, T09, T10, T12.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Build product list with search, pagination, availability, and low-stock badges.
- Add product create/edit forms.
- Add stock-in and adjustment modals; require a reason for adjustment.
- Add movement history per product.
- Add loading, empty, error, and success states.

**Acceptance criteria:**
- All data comes from the API; no hardcoded inventory remains.
- Available quantity is displayed from the API.
- Adjustment form cannot submit without a reason.
- Lists and forms handle loading/error/empty states.
- Layout remains usable at the documented breakpoints.

**Testing requirements:**
- RTL tests for list rendering, low-stock badge, form validation, and error state.
- Manual browser check of stock-in and adjustment.

**Expected deliverables:**
- Inventory pages/components and tests.

---

#### T14 — Inventory end-to-end verification

**Description:** Verify the inventory slice from UI to ledger to allocation.

**Dependencies:** T11, T13.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Create a product, receive stock, adjust stock, and view movement history.
- Verify low-stock alert behavior.
- Verify allocation is triggered and idempotent.
- Record evidence in `state.md`.

**Acceptance criteria:**
- `available = onHand - reserved` holds after every step.
- Movement history matches the operations performed.
- Low-stock and allocation acceptance checks from `docs/06` pass.
- `state.md` is updated.

**Testing requirements:**
- API E2E workflow plus a manual UI smoke test.

**Expected deliverables:**
- Test report and updated state ledger.

---

### M3 — Customers

#### T15 — Customer CRUD backend

**Description:** Implement customer records with search, related counts, and reference-safe deletion.

**Dependencies:** T04, T05.

**Blockers:** None.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Add customer module routes/controller/service.
- Implement list with search and quotation/installation counts; paginate with default 20 and maximum 100.
- Implement create, get, update, and delete.
- Return `409 CONFLICT` when referenced.

**Acceptance criteria:**
- Customer list returns counts and supports search.
- Required fields are validated.
- Referenced customers cannot be deleted.
- All routes require authentication.

**Testing requirements:**
- Supertest CRUD, validation, auth, and conflict tests.

**Expected deliverables:**
- Customer module and tests.

---

#### T16 — Customer frontend

**Description:** Build customer list, create/edit, and detail views.

**Dependencies:** T07, T15.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Build customer list with search and pagination.
- Add create/edit forms.
- Build detail view with related document counts/links where available.
- Add loading, empty, error, and success states.

**Acceptance criteria:**
- Customer CRUD works against the live API.
- Related document links appear only when the related modules exist.
- No hardcoded customer data remains.
- Responsive layout and accessible form labels.

**Testing requirements:**
- RTL tests for list, create/edit validation, and error state.
- Manual browser check of search and detail.

**Expected deliverables:**
- Customer pages/components and tests.

---

#### T17 — Customer end-to-end verification

**Description:** Verify customer CRUD and reference protection.

**Dependencies:** T15, T16.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Create, search, edit, and view a customer.
- Attempt deletion of a referenced customer and verify `409`.
- Record evidence in `state.md`.

**Acceptance criteria:**
- All customer acceptance checks pass.
- Reference protection works.
- `state.md` is updated.

**Testing requirements:**
- API E2E and manual UI smoke test.

**Expected deliverables:**
- Test report and updated state ledger.

---

### M4 — Quotations

#### T18 — Quotation backend core

**Description:** Implement draft quotation creation, editing, listing, and retrieval with snapshotted item data.

**Dependencies:** T09, T15.

**Blockers:** None. `AMB-07` is resolved: use yearly quotation numbers.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Add quotation module routes/controller/service.
- Implement create, list, get, and draft-only update with item replacement; paginate lists with default 20 and maximum 100.
- Snapshot product name and price on quotation items.
- Generate `QT-YYYY-0001` numbers transactionally, resetting the sequence each calendar year.
- Compute totals in the API response.
- Validate customer, items, quantities, and prices.
- Write a `QUOTATION_CREATED` activity event.

**Acceptance criteria:**
- Quotations include multiple items and correct totals.
- Product name/price snapshots do not change when the product changes.
- Only drafts can be edited.
- Numbers match `QT-YYYY-0001`, are unique, and reset at the year boundary.
- A creation activity event is recorded.
- All routes require authentication.

**Testing requirements:**
- Service unit tests for totals, snapshots, and yearly numbering.
- Supertest CRUD, pagination, validation, and auth tests.

**Expected deliverables:**
- Quotation module and tests.

---

#### T19 — Quotation approval and rejection

**Description:** Implement owner-confirmed customer approval and terminal rejection.

**Dependencies:** T18.

**Blockers:** None. `AMB-05` is resolved: expired quotations are blocked until validity is extended.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement approve with `customerApprovedAt` and owner `approvedAt`.
- Implement rejection as terminal.
- Enforce allowed status transitions.
- Block approval when `validUntil < now` with `409 INVALID_STATE`.
- Implement `PATCH /quotations/:id/validity` for `DRAFT` or `APPROVED` quotations; rejected/converted return `409`.
- Write a `QUOTATION_APPROVED` activity event.
- Prevent approval/rejection from invalid states.

**Acceptance criteria:**
- Approval records both customer and owner approval timestamps.
- Expired quotations cannot be approved; extending validity to a future date allows approval.
- Rejected quotations cannot be approved or converted.
- Invalid transitions return `409 INVALID_STATE`.
- An approval activity event is recorded.
- All routes require authentication.

**Testing requirements:**
- Supertest tests for approve, reject, expired quote, validity extension, invalid transitions, and auth.
- Service unit tests for status and expiry rules.

**Expected deliverables:**
- Approval/rejection logic and tests.

---

#### T20 — Quotation PDF

**Description:** Generate downloadable quotation PDFs from immutable snapshots.

**Dependencies:** T18, T19.

**Blockers:** None. `AMB-08` is resolved: use PDFKit in a separate `pdfService`.

**Required specification files:** `R-F`, `docs/03-business-rules.md`, `docs/04-api-spec.md`.

**Implementation tasks:**
- Implement `pdfService.renderQuotation` with PDFKit.
- Use stored item snapshots and document metadata; do not re-query live product names/prices.
- Add `GET /api/quotations/:id/pdf` with `application/pdf`.
- Handle PDF generation errors with `PDF_ERROR`.

**Acceptance criteria:**
- Endpoint returns `application/pdf`.
- PDF contains quotation number, customer, items, prices, and totals.
- Historical PDF content is stable after product changes.
- Unauthorized requests are rejected.

**Testing requirements:**
- Supertest content-type/status tests.
- Snapshot-content test using a PDF text extractor or generated buffer inspection.

**Expected deliverables:**
- PDF service, route, and tests.

---

#### T21 — Quotation frontend

**Description:** Build quotation list, builder, detail, approval, and PDF actions.

**Dependencies:** T07, T15, T18, T19, T20.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Build quotation list with filters.
- Build quotation builder: customer, product lines, quantity/price overrides, live totals.
- Build detail view with approve/reject/convert actions and PDF download.
- Show an expired badge and extend-validity action when `validUntil < now`; disable approval/conversion until renewed.
- Add loading, empty, error, and success states.

**Acceptance criteria:**
- Drafts can be created and edited.
- Approval captures `customerApprovedAt`.
- PDF download works from the detail page.
- Convert is visible only for approved, unconverted, unexpired quotations.
- Expired quotations show the renew action and block approval/conversion.
- No hardcoded quotation data remains.

**Testing requirements:**
- RTL tests for builder totals, validation, approve action, and PDF button.
- Manual browser check of the full quotation flow.

**Expected deliverables:**
- Quotation pages/components and tests.

---

#### T22 — Quotation end-to-end verification

**Description:** Verify quotation creation through approval and PDF generation.

**Dependencies:** T21.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Create a draft, approve it, download the PDF, and exercise the rejection path.
- Verify snapshots remain stable after product changes.
- Record evidence in `state.md`.

**Acceptance criteria:**
- Quotation acceptance checks pass.
- PDF content matches the snapshot.
- `state.md` is updated.

**Testing requirements:**
- API E2E and manual UI smoke test.

**Expected deliverables:**
- Test report and updated state ledger.

---

### M5 — Invoices

#### T23 — Invoice conversion and read API

**Description:** Convert approved quotations into immutable pending invoices and expose invoice reads.

**Dependencies:** T18, T19.

**Blockers:** None. `AMB-07` is resolved: use yearly invoice numbers.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement conversion from an approved, unconverted, unexpired quotation.
- Copy customer, item snapshots, quantities, and prices.
- Generate `INV-YYYY-0001` numbers transactionally, resetting the sequence each calendar year.
- Implement list/get with items, reservation aggregates, and computed `hasShortage`; paginate lists with default 20 and maximum 100.
- Write an `INVOICE_ISSUED` activity event.
- Do not expose `PATCH` or `DELETE` invoice endpoints.

**Acceptance criteria:**
- Conversion creates one `PENDING` invoice and marks the quotation converted.
- A quotation cannot be converted twice or after expiry.
- Invoice numbers match `INV-YYYY-0001`, are unique, and reset at the year boundary.
- Invoice business fields cannot be edited.
- `hasShortage` is computed correctly before and after approval.
- An issuance activity event is recorded.
- All routes require authentication.

**Testing requirements:**
- Supertest conversion, duplicate conversion, expiry, read, immutability, pagination, and auth tests.
- Service unit tests for snapshot copying, yearly numbering, and shortage computation.

**Expected deliverables:**
- Invoice conversion/read module and tests.

---

#### T24 — Invoice approval, reservation, and void

**Description:** Approve invoices, trigger FIFO reservation, flag shortages, and void without losing history.

**Dependencies:** T11, T23.

**Blockers:** None. `AMB-06` is resolved: block voiding until installations and released stock are reconciled.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement `POST /invoices/:id/approve` with `PENDING → APPROVED`.
- Invoke `reservationAllocator` in the same transaction.
- Implement `POST /invoices/:id/void` with a required reason.
- Block void with `409 INVALID_STATE` while any linked installation is `PENDING`, `SCHEDULED`, or `IN_PROGRESS`, or any linked installation item has `outstandingReleased > 0`.
- Release remaining `reservedQty`; retain consumed/returned/damaged history.
- Write an `INVOICE_VOIDED` activity event.

**Acceptance criteria:**
- Approval reserves stock FIFO and sets `approvedAt`.
- Partial reservations set `hasShortage`.
- Void is blocked while active installations or unreconciled released stock exist.
- Void releases only remaining reserved stock and preserves the invoice.
- Invalid transitions return `409`.
- A void activity event is recorded.
- All routes require authentication.

**Testing requirements:**
- Supertest approve/void/void-guard/shortage/transition tests.
- Service unit tests for reservation release and history retention.

**Expected deliverables:**
- Invoice approval/void logic and tests.

---

#### T25 — Invoice PDF

**Description:** Generate downloadable invoice PDFs from immutable snapshots.

**Dependencies:** T23, T24.

**Blockers:** None. `AMB-08` is resolved: use PDFKit in a separate `pdfService`.

**Required specification files:** `R-F`, `docs/03-business-rules.md`, `docs/04-api-spec.md`.

**Implementation tasks:**
- Implement `pdfService.renderInvoice` with PDFKit.
- Use stored invoice/item snapshots.
- Add `GET /api/invoices/:id/pdf` with `application/pdf`.
- Handle errors with `PDF_ERROR`.

**Acceptance criteria:**
- Endpoint returns `application/pdf`.
- PDF contains invoice number, customer, items, prices, totals, and status.
- Content is stable after product changes.
- Unauthorized requests are rejected.

**Testing requirements:**
- Supertest content-type/status tests.
- Snapshot-content test.

**Expected deliverables:**
- Invoice PDF service, route, and tests.

---

#### T26 — Invoice frontend

**Description:** Build invoice list/detail, approval, void, shortage, and PDF UI.

**Dependencies:** T07, T23, T24, T25.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Build invoice list with customer/status/shortage filters.
- Build read-only detail with an immutable banner.
- Add approve and void actions with confirmation.
- Show shortage warnings and reservation progress.
- Disable void and explain why when active installations or unreconciled released stock exist.
- Add PDF download.
- Add loading, empty, error, and success states.

**Acceptance criteria:**
- Invoice detail is read-only except approve/void.
- Shortage is clearly visible.
- Void requires confirmation and a reason, and is blocked when reconciliation is required.
- PDF download works.
- No hardcoded invoice data remains.

**Testing requirements:**
- RTL tests for immutable display, shortage flag, approve/void confirmation, and error state.
- Manual browser check of the flow.

**Expected deliverables:**
- Invoice pages/components and tests.

---

#### T27 — Invoice end-to-end verification

**Description:** Verify quote-to-invoice conversion, reservation, shortage, reallocation, and void.

**Dependencies:** T11, T26.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Convert an approved quote, approve the invoice, force a partial reservation, add stock, reallocate, and void.
- Verify history and shortage flags.
- Record evidence in `state.md`.

**Acceptance criteria:**
- Invoice acceptance checks pass.
- FIFO and partial reservation behavior are verified.
- Void preserves history.
- `state.md` is updated.

**Testing requirements:**
- API E2E and manual UI smoke test.

**Expected deliverables:**
- Test report and updated state ledger.

---

### M6 — Installations

#### T28 — Installation creation and status API

**Description:** Create installation records with planned lines and enforce the status workflow.

**Dependencies:** T23, T24.

**Blockers:** None. `AMB-02` is resolved: `invoiceItemId` is optional and standalone installations are supported. `BLK-02` is resolved: standalone release deducts `onHand` (see T29).

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement create/list/get/update for installations; paginate lists with default 20 and maximum 100.
- For invoice-backed installations, create planned lines from invoice items.
- For standalone installations, create lines with `productId` and `invoiceItemId = null`; disallow mixing line types in one installation.
- Enforce `PENDING → SCHEDULED → IN_PROGRESS → COMPLETED` and `CANCELLED` from non-completed states; `PATCH` only moves forward to `IN_PROGRESS`, while `/complete` and `/cancel` own the terminal states.
- Validate scheduled dates, notes, and line quantities; invoice-backed quantities cannot exceed the invoice item quantity, and one invoice item cannot be used by another non-cancelled installation.
- Generate global `INS-0001` numbers transactionally with an advisory lock.
- Write `INSTALLATION_CREATED` and `INSTALLATION_STATUS_CHANGED` activity events.

**Acceptance criteria:**
- Invoice-backed and standalone installations can be created.
- Status transitions follow the documented workflow.
- Invalid transitions return `409 INVALID_STATE`.
- Standalone lines have no invoice item and use the selected product.
- Creation and status-change activity events are recorded.
- All routes require authentication.

**Testing requirements:**
- Supertest create/read/update/transition/pagination/auth tests for both installation types.
- Service unit tests for transition rules and line validation.

**Expected deliverables:**
- Installation module and tests.

---

#### T29 — Release, consume, return, and damage API

**Description:** Implement installation stock actions with transaction-safe ledger updates.

**Dependencies:** T10, T11, T28.

**Blockers:** None. `BLK-02` is resolved: standalone lines release/deduct `onHand` and do not reserve.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement release, consume, return, and damage endpoints for both line types.
- Enforce `releasable` and `outstandingReleased` rules.
- Invoice-backed release is audit-only; standalone release deducts `onHand` and requires `available >= q`.
- Consume records actual installed quantities only; do not change `onHand` or `reserved`.
- Invoice-backed damage deducts `onHand` and `reserved`; standalone damage writes off already-released units without a second deduction.
- Invoice-backed return releases reservation; standalone return restores `onHand`.
- Update installation item aggregates, invoice item aggregates, product counters, and movements in one transaction.
- Require a reason for damage.
- Re-run allocation after return/damage.
- Write `INVENTORY_RELEASE`, `INVENTORY_DEDUCTION`, `INVENTORY_RETURN`, and `INVENTORY_DAMAGE` activity events.
- Reject over-quantity actions with `409`.

**Acceptance criteria:**
- Release is audit-only and does not change `onHand`/`reserved`.
- Consume records actual quantities without deducting stock.
- Return increases availability by reducing `reserved`.
- Damage deducts `onHand` and `reserved` and requires a reason.
- Over-quantity actions are rejected.
- Partial quantities are supported.
- Standalone release deducts `onHand`; return restores it; damage does not double-deduct; consume records actuals.

**Testing requirements:**
- Unit tests for each action and invariant, including standalone counter effects.
- Supertest tests for valid, over-quantity, standalone, and unauthorized actions.
- Transaction rollback test.

**Expected deliverables:**
- Installation action services, routes, and tests.

---

#### T30 — Installation completion and warranty creation

**Description:** Complete installations, apply physical stock deductions, handle cancellation, and create warranties.

**Dependencies:** T29.

**Blockers:** None. `BLK-02` is resolved: standalone completion finalizes consumption without a second deduction.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Block completion while `outstandingReleased > 0`.
- Apply `CONSUME` deductions for recorded consumed quantities: `onHand -= q`, `reserved -= q`, `invoiceItem.reservedQty -= q`, `invoiceItem.consumedQty += q`, and write `CONSUME` movements.
- Set `completedAt` and status `COMPLETED`.
- Create one warranty per consumed installation line using the product default duration.
- Implement cancellation: apply `CONSUME` for recorded consumed quantities on invoice-backed lines, return remaining usable quantities, keep standalone consumption already deducted at release, and set `CANCELLED`.
- Write `INSTALLATION_COMPLETED` and `INSTALLATION_CANCELLED` activity events.
- Make completion/cancellation idempotent and transactional.
- Expose the created warranties in the installation response.

**Acceptance criteria:**
- Completion fails with outstanding released stock.
- Completion deducts only actual installed quantities and sets `completedAt`.
- Completion creates the expected warranties; re-completing does not duplicate them.
- Cancellation deducts recorded consumed quantities and returns usable quantities.
- Completion/cancellation activity events are recorded.
- Consumed quantities and warranty quantities agree.

**Testing requirements:**
- Supertest completion/guard/idempotency/cancellation tests.
- Service unit tests for deduction timing and warranty generation inputs.

**Expected deliverables:**
- Completion/warranty creation logic and tests.

---

#### T31 — Installation frontend

**Description:** Build installation list/detail with status controls and stock actions.

**Dependencies:** T07, T28, T29, T30.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Build installation list with status/customer filters.
- Support invoice-backed and standalone installation creation with the same action forms.
- Build detail view with planned/released/consumed/returned/damaged quantities.
- Add status controls and schedule/notes editing.
- Add release, consume, return, and damage forms with client-side checks.
- Make clear that consume records actual quantities, invoice-backed completion applies stock deductions, and standalone release already deducted stock.
- Add complete/cancel actions with confirmation.
- Display generated warranties.

**Acceptance criteria:**
- Status controls enforce the documented workflow.
- Action forms prevent over-quantity submissions.
- Damage requires a reason.
- Complete is disabled with outstanding released stock.
- Standalone actions are fully enabled and show their `onHand` effects.
- No hardcoded installation data remains.

**Testing requirements:**
- RTL tests for status control, quantity validation, damage reason, and completion guard.
- Manual browser check of the full installation flow.

**Expected deliverables:**
- Installation pages/components and tests.

---

#### T32 — Installation end-to-end verification

**Description:** Verify release, partial consumption, return/damage, completion, and warranty creation.

**Dependencies:** T30, T31.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Create an installation from an approved invoice.
- Release, partially consume, return undamaged units, damage units, and complete.
- Verify that consume records quantities without deducting stock and completion applies the deductions.
- Exercise cancellation and verify usable quantities return.
- Verify ledger, counters, activity, and warranties.
- Record evidence in `state.md`.

**Acceptance criteria:**
- Installation acceptance checks pass.
- Completion is blocked until released stock is resolved.
- Stock is deducted at completion, not at consume.
- Cancellation returns usable quantities and deducts recorded consumption.
- Warranties are created correctly.
- `state.md` is updated.

**Testing requirements:**
- API E2E and manual UI smoke test.

**Expected deliverables:**
- Test report and updated state ledger.

---

### M7 — Warranties

#### T33 — Warranty query, update, and status API

**Description:** Expose warranty reads, owner overrides, computed status, and expiry alerts.

**Dependencies:** T30.

**Blockers:** None.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement list/get/patch for warranties.
- Compute `ACTIVE`, `EXPIRING_SOON`, and `EXPIRED` from `expiresAt` and `WARRANTY_ALERT_DAYS`.
- Recompute `expiresAt` when start date or duration changes.
- Add filters by status, product, and customer.
- Implement `GET /api/alerts/warranties`.

**Acceptance criteria:**
- Warranty status matches the documented boundaries.
- Start/duration overrides recompute expiry correctly, including month-end clamping.
- Alerts include expiring and expired warranties.
- All routes require authentication.

**Testing requirements:**
- Unit tests for date math and status boundaries.
- Supertest list/filter/patch/alerts/auth tests.

**Expected deliverables:**
- Warranty module and tests.

---

#### T34 — Warranty frontend and alerts

**Description:** Build warranty list, status filters, edit controls, and alert indicators.

**Dependencies:** T07, T33.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Build warranty list with status filters.
- Show computed expiry and status badges.
- Add edit modal for start date, duration, serial number, and notes.
- Show warranty alerts in the topbar or dashboard entry point.
- Add loading, empty, error, and success states.

**Acceptance criteria:**
- Warranty filters and badges match API data.
- Editing start/duration updates the displayed expiry.
- Alert indicators link to the relevant warranties.
- No hardcoded warranty data remains.

**Testing requirements:**
- RTL tests for filters, edit validation, and alert rendering.
- Manual browser check of expiry overrides.

**Expected deliverables:**
- Warranty pages/components and tests.

---

#### T35 — Warranty end-to-end verification

**Description:** Verify warranty creation from completion, overrides, and expiry alerts.

**Dependencies:** T34.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Complete an installation and verify generated warranties.
- Override start date and duration and verify expiry.
- Force an expiring warranty and verify the alert.
- Record evidence in `state.md`.

**Acceptance criteria:**
- Warranty acceptance checks pass.
- Expiry overrides and alerts work end to end.
- `state.md` is updated.

**Testing requirements:**
- API E2E and manual UI smoke test.

**Expected deliverables:**
- Test report and updated state ledger.

---

### M8 — Dashboard & Alerts

#### T36 — Dashboard summary backend

**Description:** Provide the live operational summary used by the dashboard.

**Dependencies:** T12, T19, T24, T33.

**Blockers:** None. `BLK-01` is resolved: payments stay out of the MVP, so the feed excludes payment events. `AMB-03` and `AMB-09` are resolved.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Implement `GET /api/dashboard/summary`.
- Return inventory value, low-stock count, active installations, pending quotations, invoice shortages, expiring warranties, and recent activity.
- Calculate inventory value as `sum(unitCost * onHand)`.
- Read recent activity from the append-only `Activity` feed, newest first.
- Include quotation creation/approval, invoice issuance/voiding, installation creation/status changes/completion/cancellation, and inventory receipts/reservations/releases/deductions/returns/adjustments.
- Do not emit `PAYMENT_RECORDED`; payments are outside the MVP.
- Require authentication.

**Acceptance criteria:**
- Summary counts match the underlying data.
- Inventory value uses `unitCost * onHand`.
- Recent activity reads from `Activity` and is ordered deterministically.
- All required non-payment event types appear.
- Unauthorized requests are rejected.

**Testing requirements:**
- Supertest summary tests with seeded data.
- Service unit tests for counts, value calculation, and activity ordering.

**Expected deliverables:**
- Dashboard summary module and tests.

---

#### T37 — Dashboard frontend

**Description:** Replace the mock dashboard with live summary data and alerts.

**Dependencies:** T07, T36.

**Blockers:** None.

**Required specification files:** `R-FE`.

**Implementation tasks:**
- Replace the hardcoded dashboard data in `App.jsx`.
- Render summary cards, inventory overview, low-stock alerts, expiring warranties, and recent activity from the API.
- Add links to inventory, quotations, invoices, installations, and warranties.
- Add loading, empty, error, and refresh states.

**Acceptance criteria:**
- No sample figures remain.
- Summary values match the API.
- Alert links navigate to the relevant pages.
- Responsive and accessible layout.

**Testing requirements:**
- RTL tests for summary rendering, empty state, and error state.
- Manual browser check of dashboard links.

**Expected deliverables:**
- Dashboard page/components and tests.

---

#### T38 — Dashboard and alerts end-to-end verification

**Description:** Verify operational alerts appear from real data and navigate correctly.

**Dependencies:** T37.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Trigger low stock and expiring warranties through the real workflow.
- Verify dashboard counts, alert badges, and links.
- Record evidence in `state.md`.

**Acceptance criteria:**
- Low-stock and warranty alerts appear from live data.
- Dashboard counts match the source modules.
- Links navigate correctly.
- `state.md` is updated.

**Testing requirements:**
- API E2E and manual UI smoke test.

**Expected deliverables:**
- Test report and updated state ledger.

---

### M9 — Hardening & Delivery

#### T39 — Cross-module business workflow E2E

**Description:** Verify the complete MVP workflow across products, customers, quotations, invoices, installations, warranties, and alerts.

**Dependencies:** T14, T22, T27, T32, T35, T38.

**Blockers:** None.

**Required specification files:** `R-E2E`.

**Implementation tasks:**
- Create a product and customer.
- Receive stock, create a quotation, approve it, convert to invoice, and approve the invoice.
- Create an installation, release, partially consume, return/damage, complete, and verify warranties.
- Verify low-stock and warranty alerts.
- Record evidence in `state.md`.

**Acceptance criteria:**
- The full workflow succeeds without manual database edits.
- Stock counters and movement history remain consistent.
- Invoice history is preserved.
- Warranties and alerts are correct.
- `state.md` is updated.

**Testing requirements:**
- Supertest end-to-end workflow test.
- Manual UI walkthrough.

**Expected deliverables:**
- E2E test and verification report.

---

#### T40 — Security, validation, and error audit

**Description:** Audit the implementation against the auth, validation, and error contracts.

**Dependencies:** T39.

**Blockers:** None.

**Required specification files:** `R-F`, `docs/04-api-spec.md`.

**Implementation tasks:**
- Verify every `/api` route except login requires a session.
- Verify all inputs are validated server-side.
- Verify no password hash or secret is exposed.
- Verify CORS, cookie, and trust-proxy settings.
- Verify the centralized error shape and status codes.
- Resolve the production session-store decision if still open.

**Acceptance criteria:**
- Auth and validation checks pass.
- No sensitive data appears in responses or logs.
- Error responses follow the documented contract.
- Production cookie/CORS settings are correct.

**Testing requirements:**
- Auth coverage test for every route.
- Validation/error contract tests.
- Manual configuration review.

**Expected deliverables:**
- Audit report, fixes, and tests.

---

#### T41 — Data integrity and performance review

**Description:** Review indexes, query patterns, transaction boundaries, and invariants.

**Dependencies:** T39.

**Blockers:** None.

**Required specification files:** `R-BE`.

**Implementation tasks:**
- Review indexes for list/filter/query paths.
- Check for N+1 queries in dashboard, lists, and PDFs.
- Verify all multi-step stock/document operations use transactions.
- Verify pagination on list endpoints.
- Add invariant checks/tests where practical.

**Acceptance criteria:**
- No critical N+1 query remains.
- Indexes support documented filters and ordering.
- Transactions cover all multi-step operations.
- Invariant tests pass.

**Testing requirements:**
- Query-count/performance smoke tests where practical.
- Invariant tests for stock and installation counters.

**Expected deliverables:**
- Review notes, fixes, and tests.

---

#### T42 — Deployment configuration and runbook

**Description:** Prepare Render deployment and document the release process.

**Dependencies:** T40, T41.

**Blockers:** None. `AMB-04` is resolved: configure `connect-pg-simple` in production.

**Required specification files:** `R-F`, `docs/06-testing-and-delivery.md`.

**Implementation tasks:**
- Configure the client static site and server web service for Render.
- Document all environment variables and secrets.
- Configure the start sequence: install, generate, migrate deploy, seed, start.
- Configure production CORS, secure cookies, and trust proxy.
- Write a deployment/rollback runbook and smoke-test checklist.

**Acceptance criteria:**
- A production-like deployment starts successfully.
- Migrations and seed run idempotently.
- Auth works with production cookies and CORS.
- The runbook is complete and reproducible.

**Testing requirements:**
- Production build.
- Deployment smoke test: health, login, one CRUD operation, logout.
- Migration/seed repeatability test.

**Expected deliverables:**
- Render configuration, environment documentation, deployment runbook.

---

#### T43 — Final acceptance verification

**Description:** Verify every MVP acceptance criterion and close the implementation.

**Dependencies:** T42.

**Blockers:** None.

**Required specification files:** `R0`, `docs/06-testing-and-delivery.md`.

**Implementation tasks:**
- Run the full server and client test suites.
- Walk through every item in `docs/06-testing-and-delivery.md`.
- Verify no mock data remains in production paths.
- Verify `state.md` reflects the final status.
- Record any remaining known issues.

**Acceptance criteria:**
- All critical acceptance tests pass.
- Lint and builds pass.
- The deployed smoke test passes.
- `state.md` is current and accurate.

**Testing requirements:**
- Full test suite, manual acceptance walkthrough, deployment smoke test.

**Expected deliverables:**
- Final acceptance report and completed state ledger.

## 6. Testing strategy summary

- **Unit:** service/domain rules, date math, movement effects, allocator ordering, status transitions.
- **API integration:** Supertest against the exported app with a disposable PostgreSQL test database.
- **Frontend:** Vitest + React Testing Library with the API layer mocked; real API in manual smoke tests.
- **E2E:** API-level business workflows plus manual UI walkthroughs at each milestone.
- **Regression:** run the full suite before every milestone close and before deployment.

Never test against production. Reset or truncate the test database between suites.

## 7. Resolved decisions and remaining blockers

The original ambiguities and inconsistencies were resolved by the owner on 2026-11-30. They are recorded below so no ticket re-opens them silently.

| ID | Resolution |
|---|---|
| `AMB-01` | `SPEC.md` is canonical; there is no `specs.md`. |
| `INC-01` | `InstallationItem` gains required `productId`/`product`; `invoiceItemId` is optional. Validate before migration. |
| `AMB-02` | Standalone installations are allowed; `invoiceItemId` is nullable. |
| `AMB-03` | Dashboard inventory value uses `unitCost`. |
| `AMB-04` | `express-session` with `connect-pg-simple`; no MemoryStore in production. |
| `AMB-05` | Expired quotations cannot be approved or converted until validity is extended. |
| `AMB-06` | Void is blocked while active installations or unreconciled released stock exist. |
| `AMB-07` | Yearly numbering: `QT-YYYY-0001`, `INV-YYYY-0001`. |
| `AMB-08` | PDFKit in a dedicated `pdfService`. |
| `AMB-09` | Append-only activity feed covering document, installation, and inventory events; payments reserved. |
| `AMB-10` | Pagination defaults to 20 and is capped at 100. |
| `INC-02` | Plain CSS; no Tailwind. |
| `INC-03` | `bcryptjs` (bcrypt-compatible). |

**Resolved blockers and confirmed assumptions (2026-12-03):**

| ID | Resolution |
|---|---|
| `BLK-01` | Payments stay outside the MVP. `PAYMENT_RECORDED` remains reserved but is never emitted; the activity feed excludes payments. |
| `BLK-02` | Standalone lines never reserve stock. Release deducts `onHand`, return restores it, consume records actuals, damage writes off released units, completion finalizes consumption, and cancellation returns unreconciled released units. |
| `ASM-01` | Renewal extends `validUntil`; no new quotation is created. |
| `ASM-02` | Cancellation deducts recorded consumption and returns remaining usable released quantities. |
| `ASM-03` | Quotations/invoices use yearly numbers; installation numbers remain `INS-0001`. |
| `ASM-04` | Inventory value is `unitCost * onHand`. |
| `ASM-05` | An append-only `Activity` table feeds recent activity; movements remain the stock source of truth. |

## 8. Ticket completion protocol

1. Read `state.md`, the required reading set, and this plan.
2. Check the ticket's blockers; stop if unresolved.
3. Implement only the ticket scope.
4. Add/execute the required tests.
5. Verify every acceptance criterion.
6. Update `state.md` with status, verification notes, decisions, and any new blockers.
7. Do not mark complete if tests or acceptance criteria are unverified.
