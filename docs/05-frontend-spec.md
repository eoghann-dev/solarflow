# Frontend Specification

## Routes

| Route | Access | Purpose |
|---|---|---|
| `/login` | public | Username/password form |
| `/` | protected | Dashboard: summary cards, inventory overview, alerts, recent activity |
| `/inventory` | protected | Product table, stock-in/adjustment forms, movement history |
| `/customers` | protected | Customer list, create/edit, related documents |
| `/quotations` , `/quotations/new` , `/quotations/:id` | protected | Build, approve, convert, download PDF |
| `/invoices` , `/invoices/:id` | protected | Read-only detail, approve/void, shortage flag, PDF |
| `/installations` , `/installations/:id` | protected | Status workflow, release/consume/return/damage, complete/cancel |
| `/warranties` | protected | Filter by status, edit start/duration |

Use React Router (add dependency). Unauthenticated visits to protected routes redirect to `/login`. List screens use server pagination with a default of 20 records and a maximum page size of 100.

## Shell & components

- Keep the existing sidebar/topbar layout, and responsive breakpoints, but move styles from `App.jsx` into `src/styles/`.
- Sidebar items: Dashboard, Inventory, Customers, Quotations, Installations, Invoices, Warranties. Topbar shows user menu and alert badge.
- Shared components: `DataTable`, `StatusBadge`, `Modal`, `ConfirmDialog`, `FormField`, `EmptyState`, `LoadingState`, `ErrorState`, `ErrorBoundary`.
- One primary action style; destructive actions (void, cancel, damage) require confirmation.

## Client state & data

- `AuthContext`: `user`, `loading`, `login()`, `logout()`, `changePassword()`; checks `/auth/me` on mount.
- `services/api.js`: single fetch wrapper with `credentials: "include"`, JSON handling, and normalized errors from `{ error }`.
- No hardcoded business data. Every list/form uses live API data with loading, empty, and error states.
- Display `available = onHand - reserved` in inventory; low-stock badges come from the API.
- PDF buttons open the PDF endpoint in a new tab (session cookie is sent); if a blob fetch is used, set `Content-Disposition: inline`.

## Key interactions

- **Inventory:** search/filter, stock-in and adjustment modals (reason required for adjustment), movement history per product.
- **Quotation builder:** select customer, add products with quantity/price overrides, live totals, save draft, capture `customerApprovedAt` on approval, convert to invoice once. Show an expired badge and an extend-validity action when `validUntil < now`; disable approval/conversion until renewed.
- **Invoice detail:** immutable banner, shortage warning, approve/void actions, PDF download. Disable void and explain why when active installations or unreconciled released stock exist.
- **Installation detail:** create invoice-backed or standalone installations; status control; per-line release/consume/return/damage forms with client-side checks matching server rules; completion applies invoice-backed stock deductions and finalizes standalone consumption; cancel returns usable quantities; generated warranty list. Standalone release deducts `onHand` and return restores it, so the UI shows the same action forms for both line types without a blocked state.
- **Warranties:** ACTIVE / EXPIRING_SOON / EXPIRED filters; edit start date and duration, see computed expiry.
- **Dashboard:** real counts and alerts, unit-cost inventory value, and the recent-activity feed; never show invented sample figures.

## Accessibility

Labels for all inputs, keyboard-operable modals/tables, visible focus states, `aria-live` for alerts/errors, and semantic headings. Tables remain horizontally scrollable on small screens.
