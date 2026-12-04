# T38 — Dashboard and alerts end-to-end verification

**Verified:** 2026-12-04

**Scope:** Verify the dashboard and in-app alerts end to end from the browser, through the Vite proxy and Express API, to PostgreSQL. This ticket adds no dashboard features; it records evidence for the M8 acceptance checks: low-stock and expiring-warranty alerts appear from live data, the dashboard counts agree with their source modules, alert badges render, and the card/alert links navigate correctly.

## Environment

| Item | Value |
|---|---|
| Platform | Linux |
| Node.js | 24.22.1 |
| PostgreSQL | PostgreSQL on `localhost:5432` (disposable database `solarflow_t38_ui_1796347802770`) |
| Browser | Brave Browser 158.1.100.59, headless, driven with the Chrome DevTools Protocol |
| API | `http://localhost:3000` (real Express app + PostgreSQL) |
| Client | `http://localhost:5173` (Vite dev server with the `/api` proxy) |

A throwaway database was created from the committed `20261201113715_init` migration and seeded with a temporary administrator (`owner`). The database, API process, Vite process, and browser profile were removed after verification. No development or production data was touched.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: npx vitest run --maxWorkers=1` | 36 files, **641 tests passed** |
| Dashboard E2E workflow | `server: npx vitest run tests/dashboard.e2e.test.js` | 2 tests passed |
| Client Vitest + React Testing Library | `client: npm test -- --maxWorkers=1` | 15 files, **91 tests passed** |
| Server lint | `server: npm run lint` | passed |
| Client lint | `client: npm run lint` | passed |
| Client production build | `client: npm run build` | passed (`417.49 kB` JS, `32.96 kB` CSS) |

> One initial parallel server run passed all 641 tests but three files hit the pre-existing 10-second `afterAll` teardown-hook timeout under parallel database churn (`quotations.e2e.test.js`, `warranties.test.js`, and a third file). A subsequent parallel run and the single-worker run both passed all 36 files and 641 tests. This is the known intermittent T28/T36 tooling artifact, not a dashboard defect.

### `server/tests/dashboard.e2e.test.js`

The committed E2E suite provisions a throwaway PostgreSQL database and drives the dashboard slice through the real Express app and Prisma. Unlike the T36 summary suite, which seeds module rows directly, it exercises the real workflow:

1. **Real operations create the alerts.** Create three products (Panel: 6 on hand, threshold 2, unit cost 100.00; Inverter: 4 on hand, threshold 0, unit cost 50.00; Battery: 0 on hand, threshold 1, unit cost 75.00). Create and approve an invoice, then complete an invoice-backed panel installation of four units and an inverter installation of two units, generating two warranties. Force one warranty into the alert window and the other past expiry through `PATCH /api/warranties/:id`. Approve an unfillable battery invoice to create a real shortage. Leave one standalone installation pending and two quotations open (one draft, one approved).
2. **Dashboard counts agree with the source modules.** Assert `inventoryValue = "300.00"`, `lowStockCount = 2`, `activeInstallations = 1`, `pendingQuotations = 2`, `invoiceShortages = 1`, and `expiringWarranties = 2`. Independently recompute the unit-cost valuation from `GET /api/products`; compare the low-stock count and product ids with `GET /api/inventory/alerts`; compare active installations with the `PENDING`/`SCHEDULED`/`IN_PROGRESS` list totals; compare pending quotations with the `DRAFT`/`APPROVED` totals; compare shortages with `GET /api/invoices?status=APPROVED&shortage=true`; compare warranty alerts with `GET /api/alerts/warranties` and the `EXPIRING_SOON`/`EXPIRED` filters.
3. **Alert payloads match the badge contract.** Assert the topbar-style `GET /api/alerts/warranties?limit=1` returns a total of `2` with a single preview row, and that the inventory availability invariant (`available = onHand - reserved`) holds for every product.
4. **Activity feed.** Assert the feed contains the workflow event types (`QUOTATION_CREATED`, `QUOTATION_APPROVED`, `INVOICE_ISSUED`, `INSTALLATION_CREATED`, `INSTALLATION_STATUS_CHANGED`, `INSTALLATION_COMPLETED`, `INVENTORY_RESERVATION`, `INVENTORY_RELEASE`, `INVENTORY_DEDUCTION`), is ordered newest-first deterministically, and never emits `PAYMENT_RECORDED`.
5. **Auth.** Assert the unauthenticated summary request returns `401 UNAUTHORIZED`.

The broader dashboard suite still covers the count/value helpers, activity-limit validation, every non-payment activity type, payment exclusion, and the default ten-row feed.

## Real browser smoke test

A headless Brave session was driven through the real Vite dev server, Express API, and PostgreSQL. All 25 checks passed:

1. An unauthenticated dashboard visit redirects to `/login`.
2. The seeded administrator signs in and lands on the dashboard.
3. The Inventory value card shows `300.00`.
4. The Inventory value card links to `/inventory`.
5. The Low-stock products card shows `2`.
6. The Low-stock card links to `/inventory`.
7. The Active installations card shows `1` and links to `/installations`.
8. The Pending quotations card shows `2` and links to `/quotations`.
9. The Invoice shortages card shows `1` and links to `/invoices`.
10. The Warranty alerts card shows `2` and links to `/warranties?alerts=1`.
11. The low-stock panel lists the Panel and Battery.
12. The low-stock panel excludes the zero-threshold Inverter.
13. The low-stock panel shows both `Low stock` badges.
14. The warranty alert panel lists both alerting products.
15. The warranty alert panel shows `Expiring soon` and `Expired`.
16. The topbar badge shows `2` with `Warranty alerts: 2` and links to `/warranties?alerts=1`.
17. Recent activity renders live events.
18. Recent activity excludes payment events.
19. Recent activity renders invoice and installation entity links.
20. No page-level horizontal overflow at 1440px or 600px.
21. The inventory summary card navigates to `/inventory`.
22. The warranty alert card navigates to `/warranties?alerts=1`.
23. The warranty alert view renders its alert banner.
24. The warranty panel exposes its `View alerts` link.
25. The browser reports no uncaught runtime exceptions.

The browser smoke test used the real UI for login, the dashboard cards, the inventory overview, both alert panels, the topbar badge, the activity feed, link navigation, and responsive layout. Workflow setup used the real authenticated API so the check stayed focused on the dashboard.

## Acceptance checklist

### Ticket acceptance criteria

| Check | Evidence | Result |
|---|---|---|
| Trigger low stock and expiring warranties through the real workflow | API E2E workflow steps 1–3; browser checks 3–16 | Pass |
| Verify dashboard counts, alert badges, and links | API E2E workflow steps 2–3; browser checks 3–19 and 21–24 | Pass |
| Low-stock and warranty alerts appear from live data | API E2E workflow step 2; browser checks 11–16 | Pass |
| Dashboard counts match the source modules | API E2E workflow step 2 | Pass |
| Links navigate correctly | Browser checks 4, 6, 22, 23, and 24 | Pass |
| `state.md` is updated | This ledger update | Pass |

### Relevant checks from `docs/06-testing-and-delivery.md`

| Check | Evidence | Result |
|---|---|---|
| Stock-in and adjustment append movements; `available = onHand - reserved` | API E2E workflow step 3; existing inventory suites | Pass (existing + E2E) |
| Low-stock alert appears when `available <= threshold` | API E2E workflow steps 1–2; browser checks 5, 11–13 | Pass |
| Completion applies consumption deductions and creates warranties | API E2E workflow step 1; existing installation/warranty suites | Pass (existing + E2E) |
| Expiring alert uses the 30-day default and includes expired warranties | API E2E workflow steps 1–3; browser checks 14–16 | Pass |
| Recent activity records documented events; `PAYMENT_RECORDED` never emitted | API E2E workflow step 4; browser checks 17–19 | Pass |
| Frontend redirects unauthenticated users and renders live low-stock/expiry states | Browser checks 1–2 and 11–16 | Pass |
| Paginated endpoints default to 20 and reject `limit > 100` | Existing dashboard, inventory, invoice, and warranty suites | Pass (existing) |
| All dashboard routes require authentication | API E2E workflow step 5; existing `dashboard.test.js` | Pass |

## Result

**T38 passes.** No dashboard or alert defects were found and no application changes were required. Low stock and both warranty alert states were produced by real workflow operations; the dashboard valuation and every count agreed with their source modules; the low-stock and warranty alert panels, topbar badge, and links worked in the live UI; and the activity feed carried the documented non-payment events. M8 is complete.

## Reproduction outline

```text
1. Start PostgreSQL and create a throwaway database from the committed migration.
2. In server/: set DATABASE_URL/ADMIN_* and run `npm run seed`.
3. In server/: `npx vitest run tests/dashboard.e2e.test.js`.
4. In server/: `npx vitest run --maxWorkers=1 && npm run lint`.
5. In client/: `npm test -- --maxWorkers=1 && npm run lint && npm run build`.
6. Start the API (server: `npm start`) and Vite (client: `npm run dev -- --host localhost --port 5173`).
7. Use the authenticated API to create the three products, complete the panel and inverter installations, force one warranty expiring and one expired, approve the unfillable battery invoice, leave a standalone installation pending, and open a draft plus an approved quotation.
8. Open http://localhost:5173/, sign in, and verify the six summary cards, both alert panels, the topbar badge, the activity feed, and the card/alert links.
9. Confirm no horizontal overflow at 1440px and 600px.
10. Drop the throwaway database and stop the processes.
```
