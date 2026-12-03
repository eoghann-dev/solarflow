# API Specification

All routes are prefixed `/api`. All routes except `POST /auth/login` require the session. JSON only. Success bodies contain the resource (or `{ message, ... }` for actions); failures use the error shape in [01-architecture.md](01-architecture.md). Paginated endpoints default to `page=1&limit=20`; `limit` must not exceed `100`.

## Auth

| Method | Path | Body / result |
|---|---|---|
| POST | `/auth/login` | `{ username, password }` → `200 { message, user }`; `401` on bad credentials |
| POST | `/auth/logout` | `200 { message }` |
| GET | `/auth/me` | `200 { user }` (never includes `passwordHash`) |
| PATCH | `/auth/password` | `{ currentPassword, newPassword }` → `200 { message, user }` |

There is no registration endpoint.

## Products & inventory

| Method | Path | Notes |
|---|---|---|
| GET | `/products` | `?search&lowStock&page&limit` → `{ items, total }`; items include `available` |
| POST | `/products` | `{ name, sku, onHand, lowStockThreshold, unitCost, unitPrice, defaultWarrantyMonths }` |
| GET | `/products/:id` | Includes `available` and recent movements |
| PATCH | `/products/:id` | Edit details/threshold/prices; never `onHand` or `reserved` |
| DELETE | `/products/:id` | `409` if referenced by any document or movement |
| POST | `/inventory/stock-in` | `{ productId, quantity, reference?, notes? }`; writes `STOCK_IN`, then allocates |
| POST | `/inventory/adjustments` | `{ productId, delta, reason }`; writes `ADJUSTMENT`, then allocates if positive |
| GET | `/inventory/movements` | `?productId&type&from&to&page&limit` |
| POST | `/inventory/reservations/allocate` | Idempotent; returns `{ allocated, remainingShortages }` |
| GET | `/inventory/alerts` | Low-stock products |

## Customers

| Method | Path | Notes |
|---|---|---|
| GET | `/customers` | `?search&page&limit`; include counts of quotations/installations |
| POST | `/customers` | `{ name, email?, phone?, address }` |
| GET | `/customers/:id` | Include related documents |
| PATCH | `/customers/:id` | Edit contact/address |
| DELETE | `/customers/:id` | `409` if referenced |

## Quotations

| Method | Path | Notes |
|---|---|---|
| GET | `/quotations` | `?customerId&status&search` |
| POST | `/quotations` | `{ customerId, validUntil?, notes?, items: [{ productId, quantity, unitPrice? }] }` |
| GET | `/quotations/:id` | Include items and computed total |
| PATCH | `/quotations/:id` | Draft only; replace item list |
| POST | `/quotations/:id/approve` | `{ customerApprovedAt }`; owner confirmation sets `approvedAt`; `409` if expired |
| PATCH | `/quotations/:id/validity` | `{ validUntil }`; extend/renew validity for `DRAFT` or `APPROVED`; rejected/converted return `409` |
| POST | `/quotations/:id/reject` | Terminal `REJECTED` |
| POST | `/quotations/:id/convert` | Creates invoice `PENDING`; `409` if not approved, already converted, or expired |
| GET | `/quotations/:id/pdf` | `application/pdf`, snapshot content; yearly number `QT-YYYY-0001` |

An expired quotation (`validUntil < now`) cannot be approved or converted until `PATCH /quotations/:id/validity` sets a future date. Renewal is modeled as extending validity (`ASM-01`).

## Invoices

| Method | Path | Notes |
|---|---|---|
| GET | `/invoices` | `?customerId&status&shortage` |
| GET | `/invoices/:id` | Include items with `reservedQty`, `consumedQty`, `hasShortage` |
| POST | `/invoices/:id/approve` | Reserves stock; `409` unless `PENDING` |
| POST | `/invoices/:id/void` | `{ reason }`; `409` if active installations or unreconciled released stock exist; otherwise releases remaining reserved and preserves history |
| GET | `/invoices/:id/pdf` | `application/pdf`; yearly number `INV-YYYY-0001` |

No `PATCH` or `DELETE` for invoices. Active installations are `PENDING`, `SCHEDULED`, or `IN_PROGRESS`; unreconciled released stock means `releasedQty - consumedQty - returnedQty - damagedQty > 0` on any linked installation item.

## Installations

| Method | Path | Body / notes |
|---|---|---|
| GET | `/installations` | `?status&customerId&page&limit` |
| POST | `/installations` | `{ customerId, invoiceId?, scheduledFor?, notes?, items }`; use `{ invoiceItemId, quantity }` for invoice-backed lines or `{ productId, quantity }` for standalone lines; do not mix; invoice must belong to the customer and must not be `VOID`; quantities cannot exceed the invoice item quantity or planned line quantity; numbers are `INS-0001` |
| GET | `/installations/:id` | Include items with `outstandingReleased`/`releasable`, product/invoice references, and generated warranties |
| PATCH | `/installations/:id` | `{ status?, scheduledFor?, notes? }`; allows only `PENDING → SCHEDULED → IN_PROGRESS`; use the complete/cancel endpoints for terminal states |
| POST | `/installations/:id/release` | `{ items: [{ itemId, quantity }] }`; invoice-backed: audit-only release; standalone: deducts `onHand` |
| POST | `/installations/:id/consume` | `{ items: [{ itemId, quantity }] }`; records actual installed quantities; no stock deduction |
| POST | `/installations/:id/return` | `{ items: [{ itemId, quantity }] }`; invoice-backed: releases reservation; standalone: restores `onHand` |
| POST | `/installations/:id/damage` | `{ items: [{ itemId, quantity, reason }] }`; invoice-backed: deducts `onHand` and `reserved`; standalone: writes off released units without a second deduction |
| POST | `/installations/:id/complete` | Requires status `IN_PROGRESS` and zero outstanding released; deducts invoice-backed consumption and creates warranties |
| POST | `/installations/:id/cancel` | `{ reason? }`; applies invoice-backed consumption deductions and returns remaining usable released quantities |

Quantity exceeding an allowed amount returns `409 INVALID_STATE`; no partial clamping for these explicit actions. Standalone lines are supported and no longer blocked: they never reserve stock, release deducts `onHand` only when availability allows, return restores `onHand`, damage writes off already-released units, and completion finalizes consumption without a second deduction. Standalone actions still require `outstandingReleased >= quantity` for consume/return/damage.

## Warranties & dashboard

| Method | Path | Notes |
|---|---|---|
| GET | `/warranties` | `?status&productId&customerId`; status computed |
| GET | `/warranties/:id` | Includes installation/product info |
| PATCH | `/warranties/:id` | `{ startDate?, durationMonths?, serialNumber?, notes? }`; recomputes `expiresAt` |
| GET | `/alerts/warranties` | Expiring/expired warranties |
| GET | `/dashboard/summary` | `{ inventoryValue, lowStockCount, activeInstallations, pendingQuotations, invoiceShortages, expiringWarranties, recentActivity }` |

`inventoryValue = sum(unitCost * onHand)`. `recentActivity` reads the append-only `Activity` feed and includes quotation creation/approval, invoice issuance/voiding, installation creation/status changes/completion/cancellation, and inventory receipts/reservations/releases/deductions/returns/adjustments. `PAYMENT_RECORDED` remains reserved but is not emitted; payments are outside the MVP (`BLK-01` resolved).
