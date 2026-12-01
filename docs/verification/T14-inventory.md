# T14 — Inventory end-to-end verification

**Verified:** 2026-12-02

**Scope:** Verify the inventory slice from the browser, through the Vite proxy and Express API, to the PostgreSQL ledger and reservation allocator. This ticket adds no product features; it records evidence for the M2 inventory acceptance checks.

## Environment

| Item | Value |
|---|---|
| Platform | Windows (PowerShell) |
| Node.js | 26.14.0 |
| PostgreSQL | 17.6 (portable local cluster on `localhost:5432`) |
| Browser | Headless Chrome 158 driven through the DevTools Protocol |
| API | `http://127.0.0.1:3000` (real Express app + PostgreSQL) |
| Client | `http://127.0.0.1:5173` (Vite dev server with the `/api` proxy) |

The development database was created from the committed `20261201113715_init` migration and seeded with `npm run seed`. Verification used disposable infrastructure only; no production data was touched.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: npm test` | 16 files, **284 tests passed** |
| Inventory API E2E workflow | `server: npx vitest run tests/inventory.e2e.test.js` | 2 tests passed |
| Client Vitest + React Testing Library | `client: npm test` | 4 files, **27 tests passed** |
| Server lint | `server: npm run lint` | passed |
| Client lint | `client: npm run lint` | passed |
| Client production build | `client: npm run build` | passed |

`server/tests/inventory.e2e.test.js` provisions its own throwaway database, then exercises the workflow through the real Express app and Prisma:

1. Create a product with an opening on-hand count, a non-zero threshold, and a zero-threshold product.
2. Verify the low-stock alert and `lowStock=true` product filter.
3. Receive stock; verify `STOCK_IN` movement, counters, and the alert clearing.
4. Apply positive and negative adjustments; verify `ADJUSTMENT` movements and required reasons.
5. Reject an adjustment that would make on-hand negative or lower than reserved with `409 INVALID_STATE`, without writing a movement.
6. Create two approved invoice fixtures directly through Prisma (the invoice module lands in T23), with the older approval first.
7. Run manual allocation; verify FIFO reservation, partial reservation, and the reported shortage.
8. Re-run allocation; verify no double reservation and no additional movements.
9. Receive stock; verify the allocator runs in the receipt transaction and fills the oldest outstanding demand.
10. Verify the newest-first movement history matches every operation, including type, signed quantity, reason, and invoice reference.
11. Verify `available = onHand - reserved` after every step and against the stored counters.

The client suite continues to cover the inventory page list, availability/low-stock badges, search and filter, form validation, movement history, and error/retry states.

## Real browser smoke test

A headless Chrome session was driven against the real Vite dev server, real Express API, and real PostgreSQL database. The following checks passed:

1. The seeded admin signs in through the login form.
2. A product is created through the UI; the row shows the API counters and the `Low stock` badge.
3. Receiving 10 units triggers FIFO allocation to an approved invoice; the UI shows `onHand=10`, `reserved=8`, `available=2` and a success message reporting the reserved units.
4. The movement-history modal shows the `Stock in` receipt with `PO-T14` and the matching `Reserve` movement with its invoice reference.
5. An adjustment without a reason is blocked client-side; supplying a reason saves the adjustment and updates the row to `onHand=9`, `reserved=8`, `available=1`.
6. A second approved invoice is created; manual allocation reserves the last available unit and reports the remaining shortage.
7. Running manual allocation a second time reserves nothing and writes no extra movement.
8. After reloading, the row shows fully reserved stock (`onHand=9`, `reserved=9`, `available=0`) and the low-stock state.
9. The product API satisfies `available = onHand - reserved`, and `GET /api/inventory/alerts` includes the product.
10. The low-stock filter keeps the alerted product visible.
11. The stored invoice-item `reservedQty` values match the allocated quantities (`8` and `1`).
12. The layout has no page-level horizontal overflow at 1440px and 600px, and the browser reported no runtime errors.

## Acceptance checklist from `docs/06-testing-and-delivery.md`

| Check | Evidence | Result |
|---|---|---|
| Stock-in and adjustment append movements; `available = onHand - reserved`; adjustment cannot make `onHand < reserved` | API E2E steps 3–6 and 11; server inventory suites; browser checks 2–5 | Pass |
| Low-stock alert appears when `available <= threshold` | API E2E boundary test; browser checks 2 and 8–10 | Pass |
| Invoice approval reserves FIFO; partial reservation sets shortage; new stock allocates to the oldest approved invoice first | API E2E steps 6–9; allocator and inventory suites | Pass |
| Paginated endpoints default to 20 and reject `limit > 100` | Existing inventory suites; E2E history uses `limit=100` | Pass |
| Frontend renders live inventory states and validates required form fields | Client RTL suite; browser checks 2–10 | Pass |

## Result

**T14 passes.** No inventory defects were found and no application changes were required. The ledger in `state.md` records this ticket as complete and closes M2.

## Reproduction outline

```text
1. Start a disposable PostgreSQL instance on localhost:5432.
2. In server/: npx prisma generate && npx prisma migrate deploy && npm run seed
3. In server/: npm test && npm run lint
4. In client/: npm test && npm run lint && npm run build
5. Start the API (server: npm start) and Vite (client: npm run dev).
6. Open http://127.0.0.1:5173/inventory, sign in, create a product, receive stock, adjust stock, and review movement history.
7. Seed an approved invoice fixture for the product and repeat a receipt/manual allocation to confirm FIFO and idempotency.
```
