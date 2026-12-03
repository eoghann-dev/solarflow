# T27 — Invoice end-to-end verification

**Verified:** 2026-12-03

**Scope:** Verify the invoice slice from the browser, through the Vite proxy and Express API, to PostgreSQL. This ticket adds no invoice features; it records evidence for the M5 invoice acceptance checks, including quotation conversion, approval with FIFO reservation, partial reservations and shortages, reallocation after a stock receipt, idempotent manual allocation, voiding with retained history, and PDF output.

## Environment

| Item | Value |
|---|---|
| Platform | Linux |
| Node.js | 24.22.1 |
| PostgreSQL | 18.6 on `localhost:5432` (disposable database) |
| Browser | Headless Brave 158.1.100.59 driven with the Chrome DevTools Protocol |
| API | `http://127.0.0.1:3000` (real Express app + PostgreSQL) |
| Client | `http://127.0.0.1:5174` (Vite dev server with the `/api` proxy) |

A throwaway database (`solarflow_t27_verify`) was created from the committed migration and seeded with a temporary administrator through `scripts/seed-admin.js`. The database, API process, Vite process, and browser profile were removed after verification. No development or production data was touched.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: npm test` | 28 files, **513 tests passed** |
| Invoice API E2E workflow | `server: npx vitest run tests/invoices.e2e.test.js` | 1 test passed |
| Client Vitest + React Testing Library | `client: npm test` | 10 files, **63 tests passed** |
| Server lint | `server: npm run lint` | passed |
| Client lint | `client: npm run lint` | passed |
| Client production build | `client: npm run build` | passed (`356.70 kB` JS, `22.53 kB` CSS) |

### `server/tests/invoices.e2e.test.js`

The committed E2E test provisions its own throwaway database, then exercises the workflow through the real Express app and Prisma:

1. Create a customer and a product with one unit on hand, then create and approve two quotations for two units each.
2. Convert both quotations; verify `PENDING` status, `INV-YYYY-0001`/`INV-YYYY-0002` yearly numbers, copied customer and item snapshots, and computed totals.
3. Approve the older invoice first; verify one unit is reserved, one remains short, and the allocation ledger/activity records the reservation.
4. Approve the newer invoice; verify it starts fully short because the older invoice was served first (FIFO), and that the response reports both outstanding shortages.
5. Confirm the shortage list filter returns both approved invoices.
6. Receive two units through `/api/inventory/stock-in`; verify stock is allocated oldest-first, completing the older invoice and giving one unit to the newer one, and that only the newer invoice still reports a shortage.
7. Run manual allocation; verify it is idempotent (`allocated: []`), reports the same shortage, and writes no additional movement or reservation activity.
8. Void the older invoice with a trimmed reason; verify it becomes `VOID`, its reservation is released through a `RETURN` movement, the freed unit is immediately reallocated to the newer invoice, and the newer invoice becomes fully reserved.
9. Verify the voided invoice remains readable with its original number, total, item snapshot, and void reason, while consumed/returned/damaged history stays unchanged.
10. Verify product counters (`onHand = 3`, `reserved = 2`), the `RETURN` and `RESERVE` ledger totals per invoice, and the `INVOICE_VOIDED` activity metadata (`releasedQuantity: 2`, `reallocatedQuantity: 1`, retained total).
11. Verify two `INVOICE_ISSUED` events and one `INVOICE_VOIDED` event, that listing still returns both invoices with their final statuses, and that the shortage filter is now empty.

The existing invoice suites continue to cover route authentication, conversion guards and immutability, the approval/void transition matrix, active-installation and unreconciled-released-stock void blockers, reservation release with retained consumption history, list filters/pagination, PDF snapshot stability, and standard error responses.

## Real browser smoke test

A headless Brave session was driven against the real Vite dev server, Express API, and PostgreSQL. All 24 checks passed:

1. Unauthenticated `/invoices` redirects to `/login`.
2. The seeded administrator signs in through the form and reaches `/invoices`.
3. The API seeds a customer, a one-unit product, and an approved quotation for two units.
4. The quotation detail page converts the approved quotation to an invoice through the confirmation dialog.
5. The converted invoice is `PENDING` with the copied snapshot name, quantity, and total.
6. The invoice detail renders the immutable banner and the PDF link.
7. Approving the invoice partially reserves the only unit and reports a shortage.
8. The detail shows the shortage banner, “are not reserved yet”, “1 of 2 unit(s) still needed”, and the per-line shortage badge.
9. The inventory page shows on-hand `1`, reserved `1`, and available `0` before the receipt.
10. Receiving two units through the inventory modal updates the row to on-hand `3`, reserved `2`, and available `1`, and reports the automatic reservation.
11. Returning to the invoice shows that the receipt reallocated stock and cleared the shortage.
12. The detail now shows `Fully reserved` with no shortage banner.
13. Manual reallocation is idempotent and writes no new movements.
14. The void modal rejects an empty reason.
15. Voiding preserves the invoice record and releases its reservation.
16. The detail shows the permanent void banner and the retained reason.
17. Voiding leaves on-hand at `3` and returns the reservation to available stock (`reserved = 0`, `available = 3`).
18. The movement ledger retains the reservation movements and the void `RETURN` of `2`.
19. The invoice PDF still returns `application/pdf` with the `%PDF-` signature for the voided record.
20. The invoice list has no outstanding shortage after voiding.
21. The invoice list renders the voided invoice status.
22. The invoice list has no horizontal overflow at 1440px.
23. The invoice list has no page-level horizontal overflow at 600px.
24. The browser reports no runtime exceptions.

## Acceptance checklist

### Ticket acceptance criteria

| Check | Evidence | Result |
|---|---|---|
| Invoice acceptance checks pass | API E2E steps 1–11; browser checks 1–24; existing invoice suites | Pass |
| FIFO and partial reservation behavior are verified | API E2E steps 3–6; browser checks 7–12 | Pass |
| Void preserves history | API E2E steps 8–11; browser checks 15–18 | Pass |
| `state.md` is updated | This ledger update | Pass |

### Relevant checks from `docs/06-testing-and-delivery.md`

| Check | Evidence | Result |
|---|---|---|
| Invoice approval reserves FIFO by `approvedAt`; partial reservation sets `hasShortage`; new stock allocates to the oldest approved invoice first | API E2E steps 3–6; browser checks 7–12 | Pass |
| Invoice fields cannot be edited; void preserves the record, releases remaining reserved stock, and keeps consumption history | API E2E steps 8–10; existing invoice immutability and void-history suites | Pass |
| Invoice void returns `409` while active installations or unreconciled released stock exist | Existing T24 Supertest suite; unrelated to this workflow | Pass (existing) |
| Quotation and invoice numbers use yearly sequences and remain unique | API E2E step 2 (`INV-YYYY-0001`/`0002`) | Pass |
| Paginated endpoints default to 20 records and reject `limit > 100` | Existing invoice list suite | Pass (existing) |
| PDF endpoints return `application/pdf` with snapshot product names/prices generated by PDFKit | Browser check 19; existing invoice PDF suite | Pass |
| Frontend redirects unauthenticated users, renders live shortage states, and validates required form fields | Browser checks 1, 7–8, 14, 22–24; client RTL suite | Pass |

## Result

**T27 passes.** No invoice defects were found and no application changes were required. The invoice slice is verified from quotation conversion and partial reservation through a stock receipt, idempotent reallocation, voiding with preserved history, and PDF output. M5 is complete.

## Reproduction outline

```text
1. Start PostgreSQL and create a throwaway database.
2. In server/: DATABASE_URL=... npx prisma migrate deploy && ADMIN_USERNAME=... ADMIN_PASSWORD=... npm run seed
3. In server/: npm test && npm run lint
4. In client/: npm test && npm run lint && npm run build
5. Start the API (server: npm start) and Vite (client: npm run dev -- --host 127.0.0.1 --port 5174).
6. Open http://127.0.0.1:5174/invoices, sign in, and seed an approved quotation through the API.
7. Convert it from the quotation detail page, approve the invoice, confirm the shortage, receive stock in Inventory, and confirm the shortage clears.
8. Void the invoice with a reason, confirm the VOID banner, retained history, and PDF download.
9. Drop the throwaway database and stop the processes.
```
