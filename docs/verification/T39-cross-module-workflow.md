# T39 — Cross-module business workflow end-to-end verification

**Verified:** 2026-12-04

**Scope:** Verify the complete MVP workflow across products, customers, quotations, invoices, installations, warranties, and alerts. This ticket adds no application features; it records evidence that the modules work together from the API through to the live browser UI. Every business mutation is made through the public API or the real UI, without manual database edits.

## Environment

| Item | Value |
|---|---|
| Platform | Linux |
| Node.js | 24.22.1 |
| PostgreSQL | PostgreSQL on `localhost:5432` (disposable database `solarflow_t39_ui`) |
| Browser | Brave Browser 158.1.100.59, headless, driven with the Chrome DevTools Protocol |
| API | `http://localhost:3000` (real Express app + PostgreSQL) |
| Client | `http://localhost:5173` (Vite dev server with the `/api` proxy) |

A throwaway database was created from the committed `20261201113715_init` migration and seeded with a temporary administrator (`owner`). The database, API process, Vite process, and browser profile were removed after verification. No development or production data was touched.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: npx vitest run --maxWorkers=1` | 37 files, **643 tests passed** |
| Cross-module workflow E2E | `server: npx vitest run tests/workflow.e2e.test.js` | **2 tests passed** |
| Server lint | `server: npm run lint` | passed |
| Client Vitest + React Testing Library | `client: npm test -- --maxWorkers=1` | 15 files, **91 tests passed** |
| Client lint | `client: npm run lint` | passed |
| Client production build | `client: npm run build` | passed (`417.49 kB` JS, `32.96 kB` CSS) |

No client source changed for this ticket; the client suite, lint, and production build were rerun to confirm the repository remains healthy.

### `server/tests/workflow.e2e.test.js`

The committed suite provisions a throwaway PostgreSQL database and drives one continuous workflow through the real Express app and Prisma. Only the administrator fixture is created directly through Prisma; every product, customer, document, installation, inventory, warranty, and alert row is created or changed through the public API.

1. **Products and customer.** Create a panel (2 on hand, low-stock threshold 3, unit cost 100.00, unit price 250.00, 12-month warranty), an inverter (2 on hand, threshold 0, unit cost 50.00, unit price 120.00, 24-month warranty), and a customer. Assert the panel is initially a low-stock alert and the zero-threshold inverter is not.
2. **Stock receipt.** Receive 6 panels through `POST /api/inventory/stock-in`. Assert one `STOCK_IN` movement, a cleared low-stock alert, and `onHand = 8`, `reserved = 0`, `available = 8`.
3. **Quotation → invoice.** Create a two-line quotation (6 panels + 2 inverters, total `1740.00`), assert `QT-YYYY-0001`, approve it with `customerApprovedAt`/`approvedAt`, and convert it to a `PENDING` invoice numbered `INV-YYYY-0001` with copied item snapshots.
4. **Invoice approval and FIFO reservation.** Approve the invoice through `POST /api/invoices/:id/approve`. Assert both lines reserve, `hasShortage = false`, no remaining shortages, panel counters `8/6/2` with a low-stock alert, and inverter counters `2/2/0`.
5. **Installation creation and status.** Create an invoice-backed installation from both invoice lines and assert `INS-0001`, `PENDING`, and the linked invoice. Advance `PENDING → SCHEDULED → IN_PROGRESS` through `PATCH`.
6. **Release and completion guard.** Release all 8 units. Assert the release is audit-only for stock counters and that completion returns `409 INVALID_STATE` while 8 units are outstanding, with no warranty written.
7. **Partial consume, return, and damage.** Consume 4 panels and 2 inverters (actual installed quantities; stock unchanged). Return 1 panel (reservation released and immediately reallocated to the same invoice's remaining demand). Damage 1 panel with a trimmed reason (invoice-backed damage deducts `onHand` and `reserved`, then reallocates). Assert `onHand = 7`, `reserved = 6`, `outstandingReleased = 0`.
8. **Completion and warranties.** Complete the installation. Assert only the 4 installed panel units are deducted (`onHand = 3`, `reserved = 2`, `available = 1`, low stock), inverter stock reaches `0/0/0`, and two warranties are created: panel quantity 4 for 12 months and inverter quantity 2 for 24 months, both starting at `completedAt` and `ACTIVE`.
9. **Invoice history.** Read the invoice again and assert `APPROVED`, `hasShortage = false`, `canVoid = true`, no void blockers, panel `reservedQty = 2`, `consumedQty = 4`, `returnedQty = 1`, `damagedQty = 1`, `remainingDemand = 0`, and inverter `consumedQty = 2`, `remainingDemand = 0`. Assert `PATCH`/`DELETE` remain `404` and the PDF still returns `application/pdf`.
10. **Movement ledger.** Assert the panel history is exactly `CONSUME 4`, `RESERVE 1`, `DAMAGE 1`, `RESERVE 1`, `RETURN 1`, `RELEASE 6`, `RESERVE 6`, `STOCK_IN 6` newest-first; assert the inverter history is `CONSUME 2`, `RELEASE 2`, `RESERVE 2`. Replay the signed movements to reproduce both physical counters (`onHand` and `reserved`).
11. **Alerts.** Assert the panel is the only low-stock product. Override the panel warranty to a start 15 days ago with a 1-month duration (`EXPIRING_SOON`) and the inverter warranty to 60 days ago with 1 month (`EXPIRED`). Assert the alert endpoint returns exactly those two statuses and the status filters agree.
12. **Dashboard and activity.** Assert `inventoryValue = "300.00"` (3 × 100.00 + 0 × 50.00), `lowStockCount = 1`, `activeInstallations = 0`, `pendingQuotations = 0`, `invoiceShortages = 0`, `expiringWarranties = 2`, and that the activity feed contains every documented event produced by the workflow (`QUOTATION_CREATED`, `QUOTATION_APPROVED`, `INVOICE_ISSUED`, `INSTALLATION_CREATED`, `INSTALLATION_STATUS_CHANGED`, `INSTALLATION_COMPLETED`, `INVENTORY_RECEIPT`, `INVENTORY_RESERVATION`, `INVENTORY_RELEASE`, `INVENTORY_RETURN`, `INVENTORY_DAMAGE`, `INVENTORY_DEDUCTION`). Assert the feed is newest-first deterministic and never emits `PAYMENT_RECORDED`.
13. **Final integrity snapshot.** Assert exactly 2 products, 1 customer, 1 quotation, 1 invoice, 1 installation, 2 warranties, and 11 movements. A second test asserts every workflow module returns `401 UNAUTHORIZED` without a session.

## Real browser walkthrough

A headless Brave session drove the real Vite client through the `/api` proxy against the real Express API and PostgreSQL. The authenticated API seeded the products, customer, stock receipt, approved quotation, and pending invoice; the browser then performed the critical workflow actions itself. All **40 checks** passed:

1. The seeded administrator signs in and lands on the dashboard.
2. The invoice detail renders the immutable read-only banner and the `Pending` status.
3. The invoice PDF link points at `/api/invoices/1/pdf`.
4. Approval is confirmed in the dialog and completes in the UI.
5. Approval reserves all 8 ordered units (`Reservation progress = 100`), showing `Approved` and `Fully reserved`.
6. The installation form loads both invoice lines, selected, with quantities 6 and 2.
7. Creating the installation assigns `INS-0001` and shows the creation success message.
8. The installation detail opens and shows the stock-progress sections.
9. `Mark as scheduled` moves the status to `Scheduled`.
10. `Start installation` moves the status to `In progress`.
11. Releasing stock records all 8 planned units as outstanding.
12. `Complete installation` remains disabled while stock is outstanding.
13. Recording `4` panel and `2` inverter installed units succeeds without deducting stock.
14. Returning `1` panel succeeds.
15. Damaging `1` panel with a reason succeeds.
16. Progress shows `Consumed 6` (4 + 2), `Returned 1`, `Damaged 1`, and `Outstanding 0`.
17. Completion becomes enabled after reconciliation.
18. Completion succeeds with two warranty records.
19. The generated warranty table shows panel quantity 4 / 12 months and inverter quantity 2 / 24 months.
20. The inventory row shows panel on-hand 3, reserved 2, available 1, and `Low stock`.
21. Panel movement history contains exactly 8 rows newest-first: Consume, Reserve, Damage, Reserve, Return, Release, Reserve, Stock in.
22. The movement history records the damage reason.
23. The warranty edit form recomputes the panel warranty to `Expiring soon`.
24. The warranty edit form recomputes the inverter warranty to `Expired`.
25. The alert view lists exactly those two warranties with the correct statuses.
26. The topbar alert badge shows the live total `2`.
27. The dashboard shows `Inventory value = 300.00`, `Low-stock products = 1`, `Active installations = 0`, `Pending quotations = 0`, `Invoice shortages = 0`, and `Warranty alerts = 2`.
28. The dashboard low-stock panel lists only the panel, not the zero-threshold inverter.
29. The dashboard warranty panel lists both alerting warranties with `Expiring soon` and `Expired`.
30. The dashboard recent-activity feed renders live cross-module events and excludes payments.
31. The quotation list shows the converted `QT-2026-0001` quotation.
32. The invoice detail retains consumed 6, returned 1, damaged 1, and still-needed 0 after completion.
33. The invoice detail remains read-only with no approve action.
34. No page-level horizontal overflow at 1440px.
35. No page-level horizontal overflow at 600px.
36. The browser reports no uncaught runtime exceptions.

The walkthrough used the real UI for invoice approval, installation creation, status transitions, release, partial consume, return, damage, completion, warranty overrides, alerts, inventory counters, movement history, the dashboard, and invoice history. Product/customer/quotation/conversion setup used the real authenticated API so the browser check stayed focused on the cross-module actions that join the slices.

## Acceptance checklist

### Ticket acceptance criteria

| Check | Evidence | Result |
|---|---|---|
| The full workflow succeeds without manual database edits | API E2E steps 1–13; browser checks 1–33 | Pass |
| Stock counters and movement history remain consistent | API E2E steps 2, 4, 6–8, and 10; browser checks 13–16, 20–22 | Pass |
| Invoice history is preserved | API E2E step 9; browser checks 31–33 | Pass |
| Warranties and alerts are correct | API E2E steps 8 and 11; browser checks 18–19 and 23–29 | Pass |
| `state.md` is updated | This ledger update | Pass |

### Relevant checks from `docs/06-testing-and-delivery.md`

| Check | Evidence | Result |
|---|---|---|
| Stock-in appends movements; `available = onHand - reserved` | API E2E steps 2–8 and 10 | Pass |
| Low-stock alert appears when `available <= threshold` | API E2E steps 1, 2, 4, and 11; browser checks 20 and 28 | Pass |
| Invoice approval reserves FIFO; partial reservations set `hasShortage` | API E2E step 4; existing invoice suites cover partial/shortage paths | Pass (existing + E2E) |
| Invoice fields cannot be edited; history survives | API E2E step 9; browser check 33 | Pass |
| Expired quotations cannot be approved or converted | Existing quotation suites | Pass (existing) |
| Quotation/invoice yearly numbers remain unique | API E2E step 3 | Pass |
| Invoice-backed release is audit-only, consume records actuals, return increases availability, damage deducts and requires a reason, completion is blocked with outstanding stock | API E2E steps 6–8; browser checks 11–18 | Pass |
| Completion applies consumption deductions and creates warranties; alerts use the 30-day default | API E2E steps 8 and 11; browser checks 18–19 and 23–26 | Pass |
| Recent activity records documented non-payment events | API E2E step 12; browser check 30 | Pass |
| PDF endpoints return `application/pdf` from snapshots | API E2E step 9; browser check 3 | Pass |
| Frontend redirects unauthenticated users and renders live states | API E2E step 13; existing client suites; browser check 1 | Pass |
| Paginated endpoints default to 20 and reject `limit > 100` | Existing module suites | Pass (existing) |

## Result

**T39 passes.** The complete MVP workflow ran through the real API and database and then through the live browser UI without any manual database edits. Product and customer creation, stock receipt, quotation approval/conversion, invoice approval and FIFO reservation, installation release/partial consume/return/damage/completion, warranty generation and overrides, low-stock and warranty alerts, the dashboard, and the activity feed all stayed consistent. The invoice retained its immutable snapshot and complete history, the movement ledger reproduced the physical counters exactly, and no defects were found. M9 remains in progress; T40 is next.

## Reproduction outline

```text
1. Start PostgreSQL and create a throwaway database from the committed migration.
2. In server/: set DATABASE_URL/ADMIN_* and run `npm run seed`.
3. In server/: `npx vitest run tests/workflow.e2e.test.js`.
4. In server/: `npx vitest run --maxWorkers=1 && npm run lint`.
5. In client/: `npm test -- --maxWorkers=1 && npm run lint && npm run build`.
6. Start the API (server: `npm start`) and Vite (client: `npm run dev -- --host 127.0.0.1 --port 5173`).
7. Through the authenticated API, create the two products and customer, receive panel stock, create/approve a two-line quotation, and convert it to a pending invoice.
8. Open http://localhost:5173/, sign in, approve the invoice, create the invoice-backed installation, advance it to in-progress, release stock, consume 4 panels + 2 inverters, return 1 panel, damage 1 panel with a reason, and complete it.
9. Edit both generated warranties to expiring/expired, open `/warranties?alerts=1`, then verify the dashboard, inventory counters, movement history, quotation list, and invoice history.
10. Confirm no horizontal overflow at 1440px and 600px.
11. Drop the throwaway database and stop the processes.
```
