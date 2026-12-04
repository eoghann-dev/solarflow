# T41 — Data integrity and performance review

**Completed:** 2026-12-04

## Scope

Reviewed the server read paths (dashboard, list endpoints, PDFs), the schema and
migrations, transaction boundaries in every multi-step operation, pagination,
and the stock/installation counters. Added the missing indexes, a committed
integrity/performance suite, and this review record.

No specification file was modified.

## Index review

The initial migration already covered primary keys, unique document numbers,
relation foreign keys used by cascades, `Customer(name)`, `Activity(createdAt)`,
`Activity(entityType, entityId)`, `InventoryMovement(productId, createdAt)`,
`InventoryMovement(referenceType, referenceId)`, and `Warranty(expiresAt)`.

The new migration `20261204115822_t41_data_integrity_indexes` adds the indexes
needed by the documented list filters and orderings:

| Read path | Documented filter / order | Index |
|---|---|---|
| Products list | `orderBy name`, `id` | `Product(name)` |
| Low-stock alerts | `lowStockThreshold > 0`, `orderBy name` | `Product(lowStockThreshold, name)` |
| Quotations list | `customerId`, `status`, `orderBy createdAt desc` | `Quotation(customerId, createdAt)`, `Quotation(status, createdAt)`, `Quotation(createdAt)` |
| Quotation item → product | product reference / delete guard | `QuotationItem(productId)` |
| Invoices list | `customerId`, `status`, `orderBy createdAt desc` | `Invoice(customerId, createdAt)`, `Invoice(status, createdAt)`, `Invoice(createdAt)` |
| Invoice → quotation | quotation relation / conversion lookup | `Invoice(quotationId)` |
| Invoice item → product | product reference / delete guard | `InvoiceItem(productId)` |
| Installations list | `customerId`, `status`, `orderBy createdAt desc` | `Installation(customerId, createdAt)`, `Installation(status, createdAt)`, `Installation(createdAt)` |
| Installation → invoice | invoice relation lookup | `Installation(invoiceId)` |
| Installation item → product | product reference / delete guard | `InstallationItem(productId)` |
| Inventory movements | `type` + `createdAt` range, `orderBy createdAt desc` | `InventoryMovement(type, createdAt)`, `InventoryMovement(createdAt)` |
| Warranties list | `productId` + `orderBy expiresAt asc` | `Warranty(productId, expiresAt)` |
| Warranty → installation / item | relation lookups | `Warranty(installationId)`, `Warranty(installationItemId)` |

`Customer(name)` already supported the customers list ordering. Search filters
that use Prisma `contains` compile to `LIKE '%term%'`; a B-tree index cannot
serve a leading wildcard, so those searches remain bounded table scans. This is
unchanged and is the expected behaviour for the MVP's small catalogue.

## N+1 and pagination review

- **Dashboard** — one five-query `$transaction` (products, active installation
  count, pending quotation count, approved invoices with items, warranty count)
  plus one activity query. Products and approved invoices are loaded in bulk;
  no per-row queries are issued. The same fixed query count is measured with 1
  and with 31 products / 31 invoices / a 30-line invoice.
- **Lists** — products, customers, quotations, invoices, installations,
  warranties, inventory movements, and activity each use a count + page query
  inside a `$transaction`, with relation data loaded through Prisma `include`
  (batched, not per row). The query-count test grows invoices and installations
  from 1 to 31 rows and a PDF invoice from 1 to 30 lines without changing the
  number of SQL statements.
- **PDFs** — `invoices.controller.js` and `quotations.controller.js` load the
  document once through its service and pass the loaded snapshot to
  `pdfService.renderInvoice` / `renderQuotation`. `pdfService` contains no
  Prisma access, so PDF rendering adds no database queries and cannot be N+1.
- **Pagination** — all list endpoints use `parsePagination` (default 20, max
  100, overflow rejected with `400`). The derived filters (`shortage`,
  `lowStock`) are evaluated before slicing, so `total` and `items` stay
  consistent; they do load the filtered collection in memory because Prisma
  cannot compare the derived counters as a `where` clause. This is a deliberate
  MVP trade-off, not an N+1, and is the documented filter semantics.
- **Numbering** — quotation, invoice, and installation numbers are generated
  under PostgreSQL advisory locks inside the create transaction. The lookup is
  a single indexed prefix scan per create, not a per-row query.

## Transaction review

Every multi-step write runs inside a single Prisma transaction and records its
activity event with the same transaction client:

- Inventory: `stockIn`, `adjustStock`, and `allocateInventoryReservations`
  update counters, append the movement row, record activity, and re-run FIFO
  allocation atomically. `applyMovement` refuses a non-transaction client and
  uses an optimistic `onHand`/`reserved` guard.
- Quotations: create, update, approve, reject, and convert.
- Invoices: approve (reservation), void (release/reconcile), and convert from a
  quotation.
- Installations: create, status patch, release, consume, return, damage,
  complete (deduction + warranty generation), and cancel (reconciliation).
- Warranties: create-for-installation inside completion and the owner expiry
  override.

Single-row product, customer, and user writes are not multi-step and need no
transaction.

## Invariant tests

`server/tests/integrity.performance.test.js` provisions a throwaway PostgreSQL
database and runs three tests:

1. **Indexes** — asserts every index above exists in `pg_indexes`.
2. **Query counts** — counts real Prisma query events for the dashboard, the
   product/invoice/installation lists, and the invoice PDF at two data volumes
   (including a 30-line invoice) and asserts the counts are identical and small.
3. **Counter invariants** — drives a mixed workflow through the public API
   (stock in 10 + 10, quotation 4 + 3, invoice approval, installation release
   3 + 2, consume 2 + 1, return 1 panel, damage 1 inverter, complete) and then
   asserts, directly against the database:
   - every product satisfies `onHand >= reserved >= 0`;
   - every invoice line satisfies `reservedQty + consumedQty <= quantity` and
     all counters are non-negative;
   - every installation line satisfies
     `releasedQty >= consumedQty + returnedQty + damagedQty`,
     `releasedQty <= quantity`, and zero outstanding released stock after
     completion;
   - the append-only ledger replays each product's final counters
     (`onHand = STOCK_IN + ADJUSTMENT − CONSUME − DAMAGE`;
     `reserved = RESERVE − CONSUME − RETURN − DAMAGE` for the invoice-backed
     workflow).

`server/lib/prisma.js` now enables Prisma `query` log events. They are inert
unless a listener subscribes (only the test suite does), so the application
does not log SQL or parameters.

## Acceptance criteria

- **No critical N+1 query remains** — dashboard, every list, and both PDF
  endpoints issue a constant number of queries as row and line counts grow.
- **Indexes support documented filters and ordering** — the migration adds the
  indexes above; the schema test guards them.
- **Transactions cover all multi-step operations** — audited and listed above;
  every stock/document mutation commits counters, ledger rows, and activity
  together.
- **Invariant tests pass** — three new tests pass; the full server suite and
  lint pass.

## Verification commands

```text
server: node node_modules/vitest/vitest.mjs run --maxWorkers=1
server: eslint .
```

The suite uses a disposable PostgreSQL database; the development database was
not touched.
