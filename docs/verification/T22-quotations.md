# T22 — Quotation end-to-end verification

**Verified:** 2026-12-02

**Scope:** Verify the quotation slice from the browser, through the Vite proxy and Express API, to PostgreSQL. This ticket adds no quotation features; it records evidence for the M4 quotation acceptance checks, including draft creation, editing, approval, rejection, expiry handling, PDF output, and snapshot stability.

## Environment

| Item | Value |
|---|---|
| Platform | Windows |
| Node.js | 26.14.0 |
| PostgreSQL | 19.0 on `127.0.0.1:55432` (disposable local cluster) |
| Browser | Headless Google Chrome 158.0.8127.91 driven with the DevTools Protocol |
| API | `http://127.0.0.1:3000` (real Express app + PostgreSQL) |
| Client | `http://127.0.0.1:5174` (Vite dev server with the `/api` proxy) |

A throwaway database was created from the committed migration and seeded with a temporary administrator through the seed script (`scripts/seed-admin.js`). The database, API process, Vite process, and browser profile were removed after verification. No development or production data was touched.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: npm test` | 24 files, **450 tests passed** |
| Quotation API E2E workflow | `server: npx vitest run tests/quotations.e2e.test.js` | 4 tests passed |
| Client Vitest + React Testing Library | `client: npm test` | 8 files, **53 tests passed** |
| Server lint | `server: npm run lint` | passed |
| Client lint | `client: npm run lint` | passed |
| Client production build | `client: npm run build` | passed (`337.74 kB` JS, `18.90 kB` CSS) |

`server/tests/quotations.e2e.test.js` provisions its own throwaway database, then exercises the workflow through the real Express app and Prisma:

1. Create a customer and two products through the API.
2. Create a multi-item draft quotation; verify the yearly `QT-YYYY-0001` number, `DRAFT` status, customer context, snapshots, line totals, and document total.
3. List quotations and verify the document is returned; search by customer name; filter by `DRAFT` and `APPROVED`.
4. Edit the draft, replacing its item list and notes; verify the new snapshot and recomputed total.
5. Approve the quotation with `customerApprovedAt`; verify both approval timestamps, the stored status, and the `QUOTATION_CREATED`/`QUOTATION_APPROVED` activity events.
6. Verify a non-draft edit is rejected with `409 INVALID_STATE`.
7. Download the PDF; verify `application/pdf`, the attachment filename, the `%PDF-` signature, and extracted text containing the quotation number, status, customer, snapshot product, snapshot price, total, and notes.
8. Rename the source product and change its price; verify the API detail still returns the original name/price snapshot and the stored quotation item is unchanged.
9. Download the PDF again and verify the extracted text is byte-for-byte identical to the pre-change text, with no renamed product or new price present.
10. Verify an expired quotation cannot be approved (`409 INVALID_STATE`, `validUntil` detail) and that extending validity to a future date allows approval.
11. Reject a draft quotation; verify rejection is terminal, approval/rejection/validity changes return `409`, the record remains, and the PDF still renders with the `REJECTED` status.
12. Approve another quotation and reject it after approval; verify the transition succeeds.
13. Create 25 quotation rows directly through Prisma; verify the list defaults to 20 rows, supports `page=2&limit=10`, and rejects `limit=101` with `VALIDATION_ERROR`.

The existing quotation suites continue to cover authentication on every route, the validation matrix, yearly numbering and reset behavior, search/filter/pagination, draft replacement, approval transitions, expiry boundaries, PDF snapshot stability, and standard error responses.

## Real browser smoke test

A headless Chrome session was driven against the real Vite dev server, Express API, and PostgreSQL. All 16 checks passed:

1. Unauthenticated `/quotations` redirects to `/login`.
2. The seeded administrator signs in and reaches `/quotations`.
3. The list renders live API data and shows an `Expired` badge on the past-due quotation.
4. `New quotation` renders the builder with live customer and product lookups.
5. Selecting a customer and product, then overriding quantity and price, updates the line and quotation totals live.
6. `Create quotation` saves the draft and navigates to the saved quotation with its items and total.
7. The `Download PDF` link points at the authenticated quotation PDF endpoint, opens in a new tab, and the fetched PDF contains the snapshot content.
8. `Edit draft` replaces the item quantity, saves, and recalculates the total.
9. `Approve` records the customer approval timestamp, records the owner confirmation, and reveals the conversion action.
10. Renaming the source product and changing its price leaves the quotation detail and approved PDF unchanged.
11. The past-due quotation shows `Expired`, disables `Approve`, and offers `Extend validity`.
12. Extending validity clears the expired state and re-enables approval.
13. `Reject` requires confirmation, records the terminal `REJECTED` state, and removes further actions.
14. The API reports the rejected quotation as `REJECTED` and the approved quotation as `APPROVED` with the original `Solar Panel` / `200.00` / `600.00` snapshot.
15. The detail page has no page-level horizontal overflow at 1440px or 600px.
16. The browser reports no runtime errors.

## Acceptance checklist from `docs/06-testing-and-delivery.md`

| Check | Evidence | Result |
|---|---|---|
| Unauthenticated `/api` requests return `401`; no registration route exists | Existing quotation route-auth suite; browser check 1 | Pass |
| Expired quotations cannot be approved or converted; extending `validUntil` allows the action | API E2E steps 10–11; browser checks 11–12 | Pass |
| Quotation and invoice numbers use yearly sequences and remain unique | API E2E step 2 (`QT-YYYY-0001`); existing quotation suites | Pass (quotation side) |
| Paginated endpoints default to 20 records and reject `limit > 100` | API E2E step 13; existing quotation suites | Pass |
| PDF endpoints return `application/pdf` with snapshot product names/prices generated by PDFKit | API E2E steps 7–9; browser checks 7 and 10 | Pass |
| Frontend redirects unauthenticated users, renders live expiry states, and validates required form fields | Client RTL suite; browser checks 1–6 and 11–12 | Pass |
| Create a draft, approve it, download the PDF, and exercise the rejection path | API E2E steps 1–11; browser checks 4–13 | Pass |
| PDF content matches the snapshot after product changes | API E2E steps 8–9; browser check 10 | Pass |

Invoice numbering and conversion are not part of T22; `POST /api/quotations/:id/convert` remains pending T23, as recorded in T21.

## Result

**T22 passes.** No quotation defects were found and no application changes were required. The quotation slice is verified from the browser through the API to PostgreSQL, and M4 is complete.

## Reproduction outline

```text
1. Start PostgreSQL and create a throwaway database.
2. In server/: npx prisma migrate deploy && ADMIN_USERNAME=... ADMIN_PASSWORD=... npm run seed
3. In server/: npm test && npm run lint
4. In client/: npm test && npm run lint && npm run build
5. Start the API (server: npm start) and Vite (client: npm run dev -- --host 127.0.0.1 --port 5174).
6. Open http://127.0.0.1:5174/quotations, sign in, create a draft, edit it, approve it, download the PDF, and change the source product to confirm snapshot stability.
7. Open a past-due quotation, confirm approval is blocked, extend validity, then reject it.
8. Drop the throwaway database and stop the processes.
```
