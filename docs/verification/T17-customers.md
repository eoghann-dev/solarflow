# T17 — Customer end-to-end verification

**Verified:** 2026-12-02

**Scope:** Verify the customer slice from the browser, through the Vite proxy and Express API, to PostgreSQL. This ticket adds no customer features; it records evidence for the M3 customer acceptance checks.

## Environment

| Item | Value |
|---|---|
| Platform | Linux |
| Node.js | 24.22.1 |
| PostgreSQL | 18.6 on `localhost:5432` |
| Browser | Headless Brave 158.1.100.59 (Chromium engine) driven with Puppeteer Core |
| API | `http://127.0.0.1:3000` (real Express app + PostgreSQL) |
| Client | `http://127.0.0.1:5173` (Vite dev server with the `/api` proxy) |

A throwaway `solarflow_t17_ui` database was created from the committed migration and seeded with a temporary administrator. The database, API process, and Vite process were removed after verification. No development or production data was touched.

## Automated suites

| Suite | Command | Result |
|---|---|---|
| Server unit + disposable-PostgreSQL Supertest | `server: npm test` | 19 files, **332 tests passed** |
| Customer API E2E workflow | `server: npx vitest run tests/customers.e2e.test.js` | 3 tests passed |
| Client Vitest + React Testing Library | `client: npm test` | 5 files, **37 tests passed** |
| Server lint | `server: npm run lint` | passed |
| Client lint | `client: npm run lint` | passed |
| Client production build | `client: npm run build` | passed |

`server/tests/customers.e2e.test.js` provisions its own throwaway database, then exercises the workflow through the real Express app and Prisma:

1. Create a customer with padded input; verify trimming and zero related-document counts.
2. List customers and confirm the new record, counts, and optional fields.
3. Search case-insensitively by name, email, and phone; verify an unmatched search returns an empty result.
4. Edit name, email, phone, and address; verify the response and stored row, including clearing the optional phone.
5. Fetch the detail view; verify updated contact data, zero counts, and empty document arrays.
6. Create quotation, invoice, and installation fixtures for a referenced customer (those modules land in T18/T23/T28).
7. Verify list counts and detail summaries, including newest-first ordering and status/date fields.
8. Attempt to delete the referenced customer; verify `409 CONFLICT`, the standard error message, and that the record remains.
9. Delete an unreferenced customer; verify `200`, the confirmation message, and removal from the store.
10. Verify an unknown delete returns `404 NOT_FOUND`.
11. Verify list pagination defaults to 20 rows and rejects `limit=101` with `VALIDATION_ERROR`.

The existing customer suites continue to cover authentication on every route, the validation matrix, search, counts, summaries, pagination, and reference-safe deletion for each document type. The client suite covers list rendering, search, create/edit validation and success, clearing optional fields, detail documents, error/retry, and referenced/successful deletion.

## Real browser smoke test

A headless Brave session was driven against the real Vite dev server, Express API, and PostgreSQL. All 19 checks passed:

1. Unauthenticated `/customers` redirects to `/login`.
2. The seeded administrator signs in and reaches `/customers`.
3. The create form has an associated label for every field.
4. A customer is created through the modal; the success banner and new row appear.
5. The new row shows the contact details and three zero related-document counts.
6. A case-insensitive email search narrows the list to that customer.
7. An unmatched search shows the empty state.
8. Editing the customer updates the list row.
9. Edited values persist, including a cleared optional phone (`NULL` in PostgreSQL).
10. The detail modal shows contact information and zero counts.
11. The detail modal shows empty quotations, invoices, and installations sections.
12. After attaching a quotation fixture, the detail modal reports `QT-2026-0001` with a `Draft` badge and a quotation count of 1.
13. Deleting the referenced customer displays the server's `409 CONFLICT` message in the confirmation dialog.
14. The referenced customer still exists after the blocked delete.
15. An unreferenced customer is created and deleted through the confirmation dialog with a success message.
16. The table has no page-level horizontal overflow at 1440px or 600px.
17. The browser reports no runtime errors.
18. The browser reports no unexpected console errors (the initial unauthenticated `401` and the deliberate `409` resource responses are expected).
19. `GET /api/customers?search=Ada%20Renewable` still returns the referenced customer with `quotationCount: 1`.

## Acceptance checklist from `docs/06-testing-and-delivery.md`

| Check | Evidence | Result |
|---|---|---|
| Unauthenticated `/api` requests return `401`; no registration route exists | Customer route-auth test; browser check 1 | Pass |
| Paginated endpoints default to 20 records and reject `limit > 100` | API E2E step 11; customer suites | Pass |
| Frontend redirects unauthenticated users, renders live states, and validates required form fields | Client RTL suite; browser checks 1–15 | Pass |
| Create, search, edit, and view a customer | API E2E steps 1–5; browser checks 3–12 | Pass |
| Reference protection works (`409` while referenced) | API E2E steps 6–10; browser checks 13–15 and 19 | Pass |

## Result

**T17 passes.** No customer defects were found and no application changes were required. The ledger in `state.md` records this ticket as complete and closes M3.

## Reproduction outline

```text
1. Start PostgreSQL on localhost:5432.
2. Create a throwaway database and set DATABASE_URL to it.
3. In server/: npx prisma migrate deploy && ADMIN_USERNAME=... ADMIN_PASSWORD=... npm run seed
4. In server/: npm test && npm run lint
5. In client/: npm test && npm run lint && npm run build
6. Start the API (server: npm start) and Vite (client: npm run dev -- --host 127.0.0.1).
7. Open http://127.0.0.1:5173/customers, sign in, create a customer, search, edit, and view the detail modal.
8. Insert a quotation row for the customer, refresh the detail count, and attempt deletion to see the 409 conflict.
9. Create and delete an unreferenced customer to confirm reference-safe deletion.
10. Drop the throwaway database and stop the processes.
```
