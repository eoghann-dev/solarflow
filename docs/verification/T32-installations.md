# T32 — Installation end-to-end verification

**Verified:** 2026-12-03

**Scope:** Verify the installation slice from the browser, through the Vite proxy and Express API, to PostgreSQL. This ticket adds no installation features; it records evidence for the M6 installation acceptance checks, including creation from an approved invoice, forward-only status transitions, release, partial consumption, return, damage, completion with stock deduction and warranty creation, cancellation with consumption deduction and usable-stock return, the inventory ledger, counters, and activity history.

## Environment

| Item | Value |
|---|---|
| Platform | Windows (win32) |
| Node.js | 26.14.0 |
| PostgreSQL | Embedded PostgreSQL 19.0.0-beta.20 on `127.0.0.1:55432` (disposable database `solarflow_t32_ui`) |
| Browser | Headless Chrome 158.0.8127.91 driven with the Chrome DevTools Protocol |
| API | `http://127.0.0.1:3000` (real Express app + PostgreSQL) |
| Client | `http://127.0.0.1:5173` (Vite dev server with the `/api` proxy) |

A throwaway database (`solarflow_t32_ui`) was created from the committed `20261201113715_init` migration and seeded with a temporary administrator (`t32admin`) through `npm run seed`. The database, API process, Vite process, and browser profile were removed after verification. No development or production data was touched.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: npm test` | 30 files, **565 tests passed** |
| Installation API E2E workflow | `server: npx vitest run tests/installations.e2e.test.js` | 14 tests passed |
| Client Vitest + React Testing Library | `client: npm test` | 12 files, **77 tests passed** |
| Server lint | `server: npm run lint` | passed |
| Client lint | `client: npm run lint` | passed |
| Client production build | `client: npm run build` | passed (`395.61 kB` JS, `27.54 kB` CSS) |

### `server/tests/installations.e2e.test.js`

The committed E2E suite passes against a disposable PostgreSQL instance. The T32 acceptance block (`T32 installation end-to-end acceptance workflow`) exercises the complete workflow through the real Express app and Prisma:

1. Create and approve a quotation, convert it to an invoice, approve the invoice, and confirm the invoice reservation.
2. Create an invoice-backed installation from the approved invoice; verify the `INS-0001` number, planned line, and `PENDING` status.
3. Advance `PENDING → SCHEDULED → IN_PROGRESS` and reject backward or terminal transitions.
4. Release the planned units; verify invoice-backed release is audit-only and leaves `onHand`/`reserved` unchanged.
5. Confirm completion is rejected while released stock is outstanding.
6. Partially consume the planned units; verify consumption is recorded without deducting stock.
7. Return one undamaged unit; verify the reservation is released and reallocation runs.
8. Damage one unit with a reason; verify `onHand` and `reserved` both decrease and a reasoned `DAMAGE` movement is written.
9. Complete the installation; verify only the consumed quantities are deducted, `completedAt` is set, and one default-duration warranty is created for the consumed quantity.
10. Verify the invoice retains the consumed, returned, and damaged history with zero remaining demand.
11. Verify the ledger records `RELEASE`, `RETURN`, `DAMAGE`, and `CONSUME`, and that the counters, activity events, and warranty row match.
12. Separately release and partially consume a second installation, then cancel it; verify consumption is deducted, usable released units are returned, allocation re-runs, no warranty is created, and the cancelled status/activity are recorded.

The broader installation suite also covers both installation types, invoice/customer/line validation, duplicate invoice items, auth on every route, `INS` numbering, filters/pagination, standalone release/return/consume/damage behavior, over-quantity rollback, completion guards, and multi-line warranty creation.

## Real browser smoke test

A headless Chrome session was driven against the real Vite dev server, Express API, and PostgreSQL. All 18 checks passed:

1. Chrome DevTools is ready.
2. The seeded administrator signs in through the real form and reaches `/installations`.
3. Approving the invoice reserves four units (`onHand=5`, `reserved=4`, `available=1`).
4. The new-installation modal creates `INS-0001` from the approved invoice through the UI.
5. The detail page shows the invoice-backed source, planned line, and stock progress.
6. `Complete installation` is disabled before release reconciliation.
7. Status advances `Pending → Scheduled → In progress` through the UI.
8. Invoice-backed release is audit-only (`onHand=5`, `reserved=4`, outstanding `4`).
9. Completion remains blocked with the guard message while four released units are unresolved.
10. Partially consuming two units records `consumed=2` without deducting stock (`onHand=5`, `reserved=4`, outstanding `2`).
11. Returning one undamaged unit records `returned=1`, releases the reservation, and reallocates it (outstanding `1`).
12. Damaging the final unit deducts on-hand and the reservation (`onHand=4`, `reserved=4`, `damaged=1`, outstanding `0`).
13. Completion deducts only the two installed units (`onHand=2`, `reserved=2`) and creates a 12-month warranty for quantity `2`.
14. The invoice retains `consumed=2`, `returned=1`, `damaged=1`, and `remainingDemand=0`.
15. The inventory ledger records `RELEASE`, `RETURN`, `DAMAGE`, and completion `CONSUME`.
16. A second installation is released, partially consumed, and cancelled: two consumed units are deducted, two usable units are returned (`onHand=3`, `reserved=2`), no warranty is created, and the status is `CANCELLED`.
17. The layout has no page-level horizontal overflow at 1440px or 600px.
18. The browser reports no runtime exceptions or error logs.

The workflow used the UI for installation creation, status changes, release, consume, return, damage, completion, and cancellation. Customer, product, quotation, invoice, and approval setup used the real authenticated API so the smoke test stayed focused on the installation workflow. The database was inspected afterwards to confirm the persisted item aggregates, warranty row, activity counts, and movement reasons.

## Acceptance checklist

### Ticket acceptance criteria

| Check | Evidence | Result |
|---|---|---|
| Installation can be created from an approved invoice | API E2E steps 1–2; browser checks 3–4 | Pass |
| Release, partial consume, return, damage, and complete work end to end | API E2E steps 4–9; browser checks 6–13 | Pass |
| Consume records quantities without deducting stock | API E2E step 6; browser check 10 | Pass |
| Completion applies deductions and creates warranties | API E2E steps 9–11; browser checks 13–15; DB inspection | Pass |
| Cancellation returns usable units and deducts consumption | API E2E step 12; browser check 16; DB inspection | Pass |
| Ledger, counters, activity, and warranties are consistent | API E2E steps 10–12; browser checks 14–16; DB inspection | Pass |
| Completion is blocked with outstanding released stock | API E2E step 5; browser checks 6 and 9 | Pass |
| `state.md` is updated | This ledger update | Pass |

### Relevant checks from `docs/06-testing-and-delivery.md`

| Check | Evidence | Result |
|---|---|---|
| Invoice-backed release does not change `onHand`/`reserved` | API E2E step 4; browser check 8 | Pass |
| Consume records actual quantities without deducting stock | API E2E step 6; browser check 10 | Pass |
| Return increases available stock and re-runs allocation | API E2E step 7; browser check 11 | Pass |
| Damage deducts both counters and requires a reason | API E2E step 8; browser check 12; existing damage-reason suites | Pass |
| Completion is blocked with outstanding released stock | API E2E step 5; browser checks 6 and 9; existing completion-guard suite | Pass |
| Completion applies consumption deductions, sets `completedAt`, and creates default-duration warranties | API E2E steps 9–11; browser check 13; DB inspection | Pass |
| Cancellation applies consumption deductions and returns usable quantities | API E2E step 12; browser check 16; DB inspection | Pass |
| Recent activity records the documented installation and inventory events, and never emits `PAYMENT_RECORDED` | API E2E steps 10–12; DB activity counts; existing activity suites | Pass |
| Standalone installations can be created without an invoice and release/return/consume/damage/completion follow the standalone rules | Existing T28–T31 unit/E2E suites | Pass (existing) |
| Paginated endpoints default to 20 records and reject `limit > 100` | Existing installation list suite | Pass (existing) |
| Frontend redirects unauthenticated users, renders live stock states, and validates required form fields | Browser checks 1–2, 6–12, 17–18; client RTL suite | Pass |

## Result

**T32 passes.** No installation defects were found and no application changes were required. The installation slice is verified from approved-invoice creation through release, partial consumption, return, damage, completion with deductions and warranty creation, cancellation with usable-stock return, and consistent ledger/counter/activity evidence. M6 is complete.

## Reproduction outline

```text
1. Start an embedded/disposable PostgreSQL instance and create a throwaway database.
2. In server/: DATABASE_URL=... npx prisma migrate deploy && ADMIN_USERNAME=... ADMIN_PASSWORD=... npm run seed
3. In server/: npm test && npx vitest run tests/installations.e2e.test.js && npm run lint
4. In client/: npm test && npm run lint && npm run build
5. Start the API (server: npm start) and Vite (client: npm run dev -- --host 127.0.0.1 --port 5173).
6. Open http://127.0.0.1:5173/installations, sign in, and create an approved quotation/invoice through the API.
7. Create an installation from the approved invoice, advance it to In progress, release stock, partially consume it, return one unit, and damage one unit.
8. Confirm completion stays blocked until all released stock is resolved, then complete and verify the deduction and warranty row.
9. Create a second installation, release and partially consume it, then cancel and verify the consumption deduction and usable-unit return.
10. Drop the throwaway database and stop the processes.
```
