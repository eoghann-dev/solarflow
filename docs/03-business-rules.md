# Business Rules

## 1. Stock buckets and movements

- `onHand` = physical units in the warehouse (includes reserved and released-but-not-consumed units).
- `reserved` = units committed to approved invoices. `available = onHand - reserved` and must never be negative.
- `releasedQty` on an installation item is a **subset of reserved**, not a reduction of it.
- **Physical stock is deducted when installation completion is recorded.** The consume action records actual installed quantities but does not change `onHand` or `reserved`. Completion writes `CONSUME` movements for the recorded consumed quantities. Partial completion deducts only the actual quantities installed.
- Damage is a separate inventory adjustment recorded when damaged stock is reported; it deducts `onHand` and releases the corresponding reservation immediately.
- Cancellation applies `CONSUME` deductions for recorded consumed quantities, returns remaining usable released/reserved quantities to available stock, and marks the installation `CANCELLED` (see `ASM-02`).
- Movements are append-only. `quantity` is the signed delta; `type` decides which bucket it affects:

| Type | onHand | reserved | Rule |
|---|---:|---:|---|
| `STOCK_IN` | `+q` | 0 | `q > 0`; received purchase |
| `ADJUSTMENT` | `±q` | 0 | `q` signed; `reason` required; result must keep `onHand >= reserved` |
| `RESERVE` | 0 | `+q` | `q > 0`; allocation to an invoice line |
| `RELEASE` | 0 | 0 | `q > 0`; audit-only transfer of reserved units to an installation |
| `CONSUME` | `-q` | `-q` | `q > 0`; written at installation completion/cancellation for actual installed units |
| `RETURN` | 0 | `-q` | `q > 0`; undamaged units returned to available stock |
| `DAMAGE` | `-q` | `-q` | `q > 0`; `reason` required; separate adjustment when damage is reported |

- Low stock alert when `available <= product.lowStockThreshold` (threshold `0` disables it).

## 2. Reservation allocation

- Triggered on invoice approval, stock receipt, positive adjustment, return, damage, void, and via idempotent `POST /api/inventory/reservations/allocate`.
- Demand for an approved, non-void invoice item: `max(0, quantity - consumedQty - reservedQty)`. `invoiceItem.consumedQty` is updated at installation completion/cancellation, not when consume is recorded.
- Order: `invoice.approvedAt ASC`, `invoice.id ASC`, `invoiceItem.id ASC` (first-approved, first-reserved).
- Reserve `min(demand, available)`; partial reservations are allowed. The remainder is the invoice shortage (`hasShortage = true`).
- Void releases only the remaining `reservedQty`; consumed/returned/damaged history stays intact.

## 3. Quotations and invoices

- Quotation items snapshot product name and price at creation. Drafts are editable.
- Approval requires `customerApprovedAt`; the owner then confirms via `approvedAt`. Only an `APPROVED` quotation can convert, once.
- **Expired quotations cannot be approved or converted.** If `validUntil < now`, approval and conversion return `409 INVALID_STATE`. The owner must extend `validUntil` (renewal) to a future date first. Renewal is modeled as extending validity, not creating a new quotation (`ASM-01`).
- **Document numbers are yearly:** `QT-YYYY-0001` and `INV-YYYY-0001`. Sequences reset each calendar year and must be generated transactionally. Installation numbers remain `INS-0001` (`ASM-03`).
- Invoice is created from the approved quotation with `PENDING` status. Business fields are immutable; only `PENDING → APPROVED → VOID` is allowed.
- Invoice approval calls the allocator. PDFs use the immutable snapshot and the yearly document number.
- **Invoice voiding is blocked** while any linked installation is `PENDING`, `SCHEDULED`, or `IN_PROGRESS`, or while any linked installation item has `outstandingReleased > 0`. The owner must reconcile inventory and resolve installations first. Void returns `409 INVALID_STATE` in those cases.
- Void keeps the historical record and reason, releases uncommitted reservations, and cannot be undone.

## 4. Installations

- Installations may be invoice-backed or standalone. Standalone items have `invoiceItemId = null` and a required `productId`. Standalone inventory reservation/release/consume semantics remain pending `BLK-02`; do not implement those actions until defined.
- Status workflow: `PENDING → SCHEDULED → IN_PROGRESS → COMPLETED`; `CANCELLED` allowed from any non-completed state; `COMPLETED` is terminal.
- For invoice-backed items, `releasable = invoiceItem.reservedQty - (releasedQty - consumedQty - returnedQty - damagedQty)`. Release must be `<= releasable` and writes audit-only `RELEASE`; it does not change `onHand` or `reserved`.
- `outstandingReleased = releasedQty - consumedQty - returnedQty - damagedQty`. Consume, return, and damage must each be `<= outstandingReleased`.
- **Consume records actual installed quantities** on the installation item; it does not change stock counters. Partial installation records only actual quantities.
- Return undamaged: `reserved -= q`, `invoiceItem.reservedQty -= q`, `returnedQty += q`, movement `RETURN`; then re-run allocation.
- Damage: `onHand -= q`, `reserved -= q`, `invoiceItem.reservedQty -= q`, `damagedQty += q`, movement `DAMAGE` with reason; then re-run allocation. This is the separate damage adjustment.
- **Completion applies the physical deductions.** It requires `outstandingReleased = 0`; for each consumed quantity it applies `onHand -= q`, `reserved -= q`, `invoiceItem.reservedQty -= q`, `invoiceItem.consumedQty += q`, writes `CONSUME`, sets `completedAt`, and creates one warranty per consumed line. Partial completion deducts only actual installed quantities.
- **Cancellation** applies `CONSUME` deductions for recorded consumed quantities, returns remaining usable released/reserved quantities via `RETURN`, and sets `CANCELLED`. Consumed quantities are not returned; usable quantities increase availability (`ASM-02`).

## 5. Warranties and alerts

- Default warranty start is `installation.completedAt`; owner may override `startDate` and `durationMonths`. Default duration is `product.defaultWarrantyMonths`.
- `expiresAt = addCalendarMonths(startDate, durationMonths)` (clamp end-of-month). Editing start/duration recomputes it.
- Status: `EXPIRED` if `expiresAt < now`; `EXPIRING_SOON` if within `WARRANTY_ALERT_DAYS` (default 30); otherwise `ACTIVE`.
- Alerts are in-app only: dashboard/summary endpoints list low-stock products and expiring/expired warranties. No email/SMS in MVP.

## 6. Dashboard, activity, and pagination

- Dashboard inventory value uses `unitCost`: `sum(unitCost * onHand)` (`ASM-04`).
- Recent activity is an append-only `Activity` feed. It covers quotation creation/approval, invoice issuance/voiding, payment events when available, installation creation/status changes/completion/cancellation, and inventory receipts/reservations/releases/deductions/returns/adjustments.
- Inventory movements remain the stock source of truth; activity rows are the user-facing feed and may summarize a movement.
- `PAYMENT_RECORDED` is reserved because payments are outside the MVP (`BLK-01`). Do not add payment endpoints without a scope decision.
- Paginated endpoints default to `page=1&limit=20`; `limit` must not exceed `100`.
