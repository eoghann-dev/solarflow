# SolarFlow Implementation Specification

`PROJECT.md` is the product source of truth. `SPEC.md` is the canonical requirements filename; there is no `specs.md`. These specs turn the requirements into implementation contracts for the AI agent. Where `README.md` / `TODO.md` mention payments, PWA/offline, photos, suppliers, or a customer portal, treat those as **future work**, not MVP. Payments remain outside the MVP; the activity taxonomy reserves a payment event pending `BLK-01`.

## MVP definition

Admin-only web app for one solar installer: manage customers and products/stock, issue quotations and immutable invoices, reserve stock on invoice approval, track installations with actual consumption/returns/damage, and track warranties with expiry alerts.

## In scope

- Admin authentication with Passport local sessions; no public registration; seeded initial admin.
- Products, on-hand/reserved/available stock, movement ledger, low-stock alerts.
- Customers, quotations, owner-confirmed approval, PDF, conversion to invoice.
- Immutable invoices; voiding preserves history; approval reserves stock; shortage flag.
- Installations with status workflow, stock release, consumption, returns, damage; installations may be invoice-backed or standalone. Standalone inventory actions remain pending `BLK-02`.
- Warranties with computed expiry and in-app alerts.
- Dashboard with low-stock and expiring-warranty summaries, valued at unit cost.
- Append-only recent-activity feed covering document, installation, and inventory events.

## Explicitly out of scope for MVP

- Public signup, customer portal, employee accounts / RBAC.
- Payment collection or balance tracking (the activity taxonomy reserves `PAYMENT_RECORDED`, but no payment model or endpoints are in MVP; see `BLK-01`).
- Supplier/purchase-order management, barcode scanning, photo attachments.
- Advanced scheduling, reporting, PWA/offline, automated email/SMS delivery.

## Spec index

| File | Covers |
|---|---|
| [docs/01-architecture.md](docs/01-architecture.md) | Stack, layout, conventions, current scaffold gaps |
| [docs/02-data-model.md](docs/02-data-model.md) | Target Prisma schema, relations, invariants |
| [docs/03-business-rules.md](docs/03-business-rules.md) | Stock math, reservation, workflow rules, alerts |
| [docs/04-api-spec.md](docs/04-api-spec.md) | REST endpoints, payloads, errors, status codes |
| [docs/05-frontend-spec.md](docs/05-frontend-spec.md) | Routes, pages, components, client state |
| [docs/06-testing-and-delivery.md](docs/06-testing-and-delivery.md) | Tests, acceptance criteria, Render deployment |

## Implementation order

1. Reset Prisma migrations and apply the target data model; add an idempotent admin seed.
2. Wire the Express app (session, passport, routes, centralized errors) and finish auth.
3. Build products/inventory services and routes with movement ledger + allocation.
4. Build customers, quotations, invoice conversion/approval/void, PDF generation.
5. Build installations with release/consume/return/damage and warranty creation.
6. Build the React pages against the real API, replacing the current mock dashboard.
7. Add tests from [docs/06-testing-and-delivery.md](docs/06-testing-and-delivery.md), then deploy.

## Resolved implementation decisions (2026-11-30)

- **Requirements filename:** `SPEC.md` is canonical; do not use `specs.md`.
- **Schema relation:** `InstallationItem` gains a required `productId`/`product` relation for `Product.installationItems`; `invoiceItemId` becomes optional for standalone installations. Validate the schema before migration.
- **Inventory valuation:** dashboard inventory value uses `unitCost`.
- **Quotation expiry:** expired quotations (`validUntil < now`) cannot be approved or converted. Validity must be extended/renewed first.
- **Invoice voiding:** block voiding while active installations or unreconciled released stock exist. Require reconciliation first.
- **Document numbering:** yearly sequences: `QT-YYYY-0001` and `INV-YYYY-0001`.
- **Recent activity:** append-only activity feed covering quotation creation/approval, invoice issuance/voiding, payment events when available, installation creation/status changes/completion/cancellation, and inventory receipts/reservations/releases/deductions/returns/adjustments.
- **Pagination:** default 20 records, maximum 100.
- **Sessions:** `express-session` with `connect-pg-simple`; no MemoryStore in production.
- **PDF:** PDFKit in a separate `pdfService`.
- **Styling:** plain CSS; no Tailwind.
- **Password hashing:** `bcryptjs` (bcrypt-compatible).
- **Installation inventory timing:** physical stock is deducted when installation completion is recorded. Partial completion deducts only actual installed quantities. Cancellation returns usable quantities to available stock. Damage is a separate inventory adjustment.
- **Partial reservations:** invoice demand above available stock reserves what is available and flags the remainder as a shortage.

## Open blockers and assumptions

- **`BLK-01` — Payments activity:** payments are outside the MVP and have no model/endpoints, but recent activity is required to track payments. The activity type is reserved; confirm whether payments are in scope before implementing payment events.
- **`BLK-02` — Standalone installation inventory:** installations may exist without invoices, but reservation/release/consume semantics for invoice-less lines are not defined.
- **`ASM-01` — Renewal:** renewing an expired quotation is modeled as extending `validUntil`; no new quotation is created.
- **`ASM-02` — Cancellation:** cancellation applies consumption deductions for recorded consumed quantities and returns remaining usable quantities.
- **`ASM-03` — Installation numbers:** yearly numbering applies to quotations and invoices only; installation numbers remain `INS-0001` unless specified otherwise.
- **`ASM-04` — Inventory value quantity:** inventory value is `unitCost * onHand`; confirm if a different quantity basis is intended.
- **`ASM-05` — Activity storage:** an append-only `Activity` table feeds recent activity; inventory movements remain the stock source of truth.
