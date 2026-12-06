# Existing vs Proposed System Workflow

## 1. Purpose and scope

This document compares the solar business's current manual, disconnected way of working with the centralized workflow implemented by SolarFlow. It is intended for a project or academic report and focuses on what can be supported by the repository: `PROJECT.md`, `SPEC.md`, the numbered documents in `docs/`, the Prisma schema, and the Express/React implementation.

The comparison is deliberately conservative:

- The **existing system** is described only in terms of the tools and problems documented in `PROJECT.md`: Notepad for inventory, Messenger for customer communication, and occasional Excel use.
- The **proposed system** describes the implemented MVP. Features classified in `SPEC.md` as future work are listed separately and are not presented as available functionality.
- The comparison explains differences in record keeping and operational visibility. It does not claim measured productivity gains, cost savings, or business outcomes that the repository does not demonstrate.

`SPEC.md` is the canonical requirements document. Where an older document conflicts with the implementation, the implementation is treated as the source of truth and the discrepancy is noted in [§8](#8-documentation-notes-and-discrepancies).

## 2. Existing system: manual and disconnected process

The project materials describe a small solar installation business whose records are spread across general-purpose tools rather than a business system.

| Area | Current practice described by the project materials |
|---|---|
| Inventory records | Inventory is tracked in Notepad. |
| Customer communication | Messenger is used to communicate with customers. |
| General record keeping | Excel is used occasionally to organize business information. |
| Overall record location | Business records and operational data are scattered across different platforms. |

The documented problems are difficulty organizing, retrieving, and maintaining information; inconsistent records; missed updates; and repetitive manual work. The materials do not describe a single authoritative record for quotations, invoices, installations, or warranties, so this document does not invent specific manual steps for those areas. It treats them as part of the same disconnected record-keeping problem.

### 2.1 Characteristics of the existing workflow

- **Tool-driven rather than process-driven.** Notepad, Messenger, and Excel are general-purpose tools; they do not enforce the solar business's stock or document rules.
- **No single operational record.** A customer conversation, an inventory note, and a spreadsheet row can describe the same job without being linked.
- **Manual retrieval and reconciliation.** Finding a record or checking whether stock is committed depends on the owner remembering where information was stored.
- **No system-enforced stock distinction.** The materials describe inventory tracking in Notepad, but not a system that separates physical on-hand stock from stock reserved for approved invoices.
- **Customer approval is conversational.** Messenger is the documented customer channel; approval is not captured in a structured business workflow.

These are descriptions of the documented situation, not additional business rules.

## 3. Proposed system: implemented SolarFlow MVP

SolarFlow is an admin-only web application for one solar installer. The React client calls an Express REST API; the API uses Prisma to read and write PostgreSQL; PDFKit generates quotation and invoice PDFs. Authentication uses Passport local sessions, with a seeded administrator and no public registration.

### 3.1 Implemented functionality

The following capabilities are present in the current code and are supported by tests and verification records.

| Capability | Implemented behaviour |
|---|---|
| Authentication | Username/password login, logout, session restore, and password change. Admin-only; no registration route. |
| Products and inventory | Product create/edit/list, on-hand and reserved counters, derived availability, stock receipts, signed adjustments with a reason, movement history, low-stock alerts. |
| Reservation | Invoice approval reserves available stock first-approved-first-reserved; partial reservations are allowed and the remainder is reported as a shortage. |
| Customers | Customer create/edit/list/search and related-document summaries. |
| Quotations | Draft creation and editing, product/price snapshots, owner-confirmed customer approval, rejection, validity extension, conversion to an invoice, and PDF output. |
| Invoices | Immutable invoice records created from approved quotations, approval with stock reservation, shortage visibility, voiding with a reason, and PDF output. |
| Installations | Invoice-backed or standalone installations, forward status transitions, release/consume/return/damage actions, completion, cancellation, and inventory reconciliation. |
| Warranties | Creation on installation completion, computed expiry, owner overrides for start date and duration, status filters, and in-app expiry alerts. |
| Dashboard and activity | Live inventory value, low-stock count, active installations, pending quotations, invoice shortages, expiring warranties, and an append-only recent-activity feed. |
| API conventions | Session-protected routes, server-side validation, transaction-scoped stock/document operations, standard error responses, and pagination with a default of 20 and a maximum of 100. |

### 3.2 Inventory semantics used by the implementation

The following rules are central to the workflow and are applied by the Prisma schema, services, and tests:

- `available = onHand - reserved`.
- `onHand` is physical stock in the warehouse. `reserved` is stock committed to approved invoices. Availability must never be negative.
- Invoice approval runs the reservation allocator. Demand for an approved invoice item is `max(0, quantity - consumedQty - reservedQty)`. The allocator reserves `min(demand, available)` in first-approved order; if demand cannot be fully met, the invoice is flagged with a shortage.
- An invoice-backed installation release marks reserved stock as released to the job. The release is audit-only for the `onHand` and `reserved` counters: it records `releasedQty`, but physical stock is not deducted yet and the reservation is not reduced merely by releasing.
- A standalone installation has no invoice reservation. Its release deducts `onHand`, guarded by availability; its undamaged return restores `onHand`; and completion does not deduct stock a second time.
- Consume records the actual quantity installed. It does not itself change stock counters for either line type.
- Return undamaged and damage have different effects for invoice-backed and standalone lines. Completion applies physical deductions only for invoice-backed consumed quantities.
- `outstandingReleased = releasedQty - consumedQty - returnedQty - damagedQty`. Completion requires `outstandingReleased = 0` on every line.
- Low-stock alerts use `available <= lowStockThreshold`, with a threshold of `0` disabling the alert for that product.
- Payments are **not** part of the MVP. There is no payment model, payment endpoint, payment UI, or emitted `PAYMENT_RECORDED` activity, even though the enum value remains reserved in the schema.

The detailed line-type effects are summarized in [§6.2](#62-installation-line-type-effects) and are reflected in the activity diagram in [§7.2](#72-activity-diagram).

### 3.3 Future or out-of-scope ideas (not available)

The repository mentions several ideas that are not implemented. They must not be read as current SolarFlow functionality:

| Idea | Status |
|---|---|
| Customer portal or customer login | Out of scope for the MVP. Customers do not have accounts and do not interact with the system. |
| Public signup | Not implemented. The only user is the seeded administrator. |
| Employee accounts and role-based access control | Future work. The MVP has one admin role. |
| Payment collection, payment tracking, balances, or receipts | Outside the MVP. The reserved `PAYMENT_RECORDED` enum value is not emitted. |
| Supplier management or purchase orders | Future work. Stock receipts are recorded manually; no supplier module exists. |
| Barcode scanning | Future work. |
| Photo attachments for installations | Future work. |
| Automated email or SMS notifications | Future work. Alerts are in-app only. |
| Advanced scheduling, reporting, PWA/offline support | Future work. |

## 4. Side-by-side workflow comparison

The table below compares the documented manual situation with the implemented SolarFlow workflow. "Existing" statements are limited to what the project materials actually describe.

| Concern | Existing manual process | Proposed SolarFlow (implemented MVP) |
|---|---|---|
| Record keeping | Records are scattered across Notepad, Messenger, and occasional Excel files. There is no single business record linking customer, stock, documents, and installation. | Customer, product, quotation, invoice, installation, warranty, movement, and activity records are stored in PostgreSQL through Prisma. Records are linked by relations and document numbers. |
| Inventory visibility | Inventory is tracked in Notepad. The materials do not describe a system-enforced reserved-versus-available split or an auditable movement ledger. | Each product has `onHand`, `reserved`, and derived `available`. Every stock effect is recorded as an append-only inventory movement. Low-stock alerts use availability. |
| Stock commitment | No documented reservation workflow. | Invoice approval reserves available stock. Reservation is first-approved-first-reserved; partial reservation and shortage flags are supported. Installation release/consume/return/damage reconcile the commitment. |
| Quotations | No integrated quotation workflow is described in the materials. Customer communication happens in Messenger. | Quotations are structured records with item snapshots and a `DRAFT → APPROVED → CONVERTED` lifecycle, plus rejection and validity extension. The owner records the customer's approval and can generate a PDF. |
| Invoices | No integrated invoice workflow is described in the materials. | An approved, unexpired quotation converts once into an immutable invoice. Approval reserves stock. Invoices can be voided with a reason only when no active installation or unreconciled released stock blocks it. PDFs use stored snapshots. |
| Installation tracking | No centralized installation record is described in the materials. | Installations are invoice-backed or standalone, move through `PENDING → SCHEDULED → IN_PROGRESS → COMPLETED`, and can be cancelled from an active state. Release, consume, return, damage, completion, and cancellation are explicit operations. |
| Warranty tracking | No centralized warranty record is described in the materials. | Completion creates one warranty per consumed line, with a default start at completion and the product's default duration. Expiry is computed; the owner can override dates; in-app alerts show active, expiring-soon, and expired warranties. |
| Approval trail | Customer approval is conversational; there is no documented structured approval timestamp. | A quotation stores `customerApprovedAt` and the owner's `approvedAt`. Quotation creation/approval, invoice issuance/voiding, installation creation/status changes/completion/cancellation, and inventory events are written to the append-only activity feed. |
| Document retrieval | Records must be found manually across tools. | Lists support search, filters, and pagination. Quotations and invoices have detail views and authenticated PDF endpoints. |
| Error prevention | General-purpose tools do not enforce solar-specific rules. | The API validates inputs and state transitions, rejects invalid stock operations with `409`, and performs multi-step stock/document changes in Prisma transactions. |

### 4.1 What the comparison does and does not establish

The repository supports the claim that SolarFlow centralizes records and makes stock/document/installation state explicit. It does **not** provide before-and-after timing studies, error-rate measurements, or customer-satisfaction data. For that reason, this document does not claim quantified improvements. It also does not claim that SolarFlow eliminates manual work: customer delivery of PDFs, customer approval relay, physical installation work, and physical stock handling remain outside the application.

## 5. Workflow boundaries

Two boundaries matter when reading the diagrams:

1. **System boundary.** The React client, Express API, PDF service, and PostgreSQL database are inside SolarFlow. The business owner is the only authenticated actor.
2. **Manual boundary.** The customer is not a SolarFlow user. Quotation and invoice PDFs are downloaded by the owner and delivered through the business's existing channel. Customer approval is relayed to the owner, who records it in the system as `customerApprovedAt`. There is no automatic customer notification or customer portal.

## 6. Key business rules reflected in the diagrams

### 6.1 Quotation and invoice rules

- A quotation starts as `DRAFT`; only drafts are editable.
- Approval requires a `customerApprovedAt` value and moves the quotation to `APPROVED`, recording the owner's `approvedAt`.
- If `validUntil < now`, approval and conversion return `409 INVALID_STATE`. The owner must extend validity first. Extension is allowed for `DRAFT` or `APPROVED` quotations; rejected and converted quotations are terminal.
- Only an approved, unexpired quotation can convert, and it can convert only once.
- Quotation and invoice numbers use yearly sequences: `QT-YYYY-0001` and `INV-YYYY-0001`. Installation numbers use `INS-0001`.
- An invoice is created as `PENDING`. Its business fields are immutable. Approval reserves stock and changes the status to `APPROVED`; voiding is terminal and requires a reason.
- Voiding is blocked while a linked installation is `PENDING`, `SCHEDULED`, or `IN_PROGRESS`, or while a linked installation line has `outstandingReleased > 0`.
- Voiding releases only the remaining `reservedQty`; consumed, returned, and damaged history is preserved.

### 6.2 Installation line-type effects

| Operation | Invoice-backed line | Standalone line |
|---|---|---|
| Release | `RELEASE` is audit-only: `onHand` and `reserved` do not change; `releasedQty` increases. Quantity is limited by the reservation and the planned line quantity. | `RELEASE` deducts `onHand`; requires availability; `reserved` does not change; `releasedQty` increases. |
| Consume | Records actual installed quantity in `consumedQty`. No stock counter changes. | Records actual installed quantity in `consumedQty`. No stock counter changes; the units were already deducted at release. |
| Return undamaged | `reserved` and `invoiceItem.reservedQty` decrease; `returnedQty` increases; the allocator runs again. | `onHand` increases; `returnedQty` increases; the allocator runs again. |
| Damage | `onHand` and `reserved` decrease; `invoiceItem.reservedQty` decreases; `damagedQty` increases; a reason is required; the allocator runs again. | The units were already removed at release, so there is no second deduction; `damagedQty` increases and a reason is required. |
| Complete | Requires `IN_PROGRESS` and zero outstanding released stock. Applies `onHand -= consumedQty` and `reserved -= consumedQty` for actual installed quantities, updates invoice-item counters, and creates warranties. | Requires `IN_PROGRESS` and zero outstanding released stock. Finalizes consumption without another `onHand` deduction and creates warranties. |
| Cancel | Applies consumption deductions for recorded consumed quantities, returns remaining usable released units, and sets `CANCELLED`. | Returns remaining unreconciled released units to `onHand`; consumed quantities remain installed; sets `CANCELLED`. |

Completion creates no warranty for a line with zero consumed quantity. Cancellation creates no warranties at all; warranty creation happens on completion, not on cancellation.

## 7. Diagrams

The diagrams use Mermaid flowcharts and sequence syntax. Mermaid has no native UML use-case or activity syntax, so the use-case and activity views use flowcharts with conventional shapes and labelled decisions. All diagrams are conceptual views of implemented behaviour rather than endpoint-by-endpoint traces.

### 7.1 Use case diagram

**Scope and assumptions.** The diagram shows the single MVP actor, the business owner/admin, and the use cases that the implemented client and API support. The customer is intentionally not an actor: there is no customer login or portal. The owner records customer approval manually. Administrative details such as direct API-only reservations are omitted from the actor view.

```mermaid
flowchart LR
    Actor["Business Owner / Admin<br/>(only MVP actor)"]:::actor

    subgraph Boundary["SolarFlow system boundary"]
        direction TB
        U1(["Sign in, sign out, and change password"]):::usecase
        U2(["Manage product records"]):::usecase
        U3(["Receive stock and record adjustments"]):::usecase
        U4(["View stock, movement history, and low-stock alerts"]):::usecase
        U5(["Manage customer records"]):::usecase
        U6(["Create and edit draft quotations"]):::usecase
        U7(["Record customer approval, approve or reject quotation"]):::usecase
        U8(["Extend or renew quotation validity"]):::usecase
        U9(["Convert approved quotation to invoice"]):::usecase
        U10(["Approve invoice and reserve stock"]):::usecase
        U11(["Void invoice with a reason"]):::usecase
        U12(["Download quotation or invoice PDF"]):::usecase
        U13(["Create and schedule installation"]):::usecase
        U14(["Release, consume, return, or damage installation stock"]):::usecase
        U15(["Complete or cancel installation"]):::usecase
        U16(["View and edit warranty records"]):::usecase
        U17(["View dashboard, alerts, and activity feed"]):::usecase
    end

    Actor --- U1
    Actor --- U2
    Actor --- U3
    Actor --- U4
    Actor --- U5
    Actor --- U6
    Actor --- U7
    Actor --- U8
    Actor --- U9
    Actor --- U10
    Actor --- U11
    Actor --- U12
    Actor --- U13
    Actor --- U14
    Actor --- U15
    Actor --- U16
    Actor --- U17

    classDef actor fill:#fff7ed,stroke:#c2410c,stroke-width:2px,color:#7c2d12
    classDef usecase fill:#ecfdf5,stroke:#047857,stroke-width:1.5px,color:#064e3b
```

**What the diagram shows.** The owner is the only human actor inside the system boundary. The use cases cover authentication, records, sales documents, fulfilment, after-sales warranty work, and operational visibility. Customer communication and physical installation work are outside this boundary.

### 7.2 Activity diagram

**Scope and assumptions.** The diagram follows an invoice-backed workflow from customer/product selection through completion and warranty creation. It also shows the standalone-line differences at the inventory operations and the cancellation branch. It is not a screen-by-screen UI flow: it reflects the service-level rules that the API enforces. The customer approval and PDF delivery steps are manual from the system's perspective.

```mermaid
flowchart TD
    Start((Start)) --> A1["Owner selects or creates<br/>the customer and products"]
    A1 --> A2["Create quotation in DRAFT<br/>QT-YYYY-0001<br/>snapshot names and prices"]
    A2 --> A3["Generate quotation PDF<br/>and deliver it manually to the customer"]
    A3 --> Q1{"Customer approves<br/>the quotation?"}

    Q1 -->|"No"| A4["Record rejection<br/>status REJECTED<br/>terminal"] --> End1((End))
    Q1 -->|"Yes"| Q2{"validUntil earlier<br/>than now?"}
    Q2 -->|"Yes"| A6["Extend or renew validUntil<br/>DRAFT or APPROVED only"] --> Q2
    Q2 -->|"No"| A5["Record customerApprovedAt<br/>and owner approval<br/>status APPROVED"]
    A5 --> A7["Convert quotation once<br/>INV-YYYY-0001<br/>invoice status PENDING"]

    A7 --> A8["Approve invoice<br/>PENDING to APPROVED<br/>approvedAt recorded"]
    A8 --> A9["Run FIFO reservation allocator<br/>approvedAt, invoice id, item id"]
    A9 --> Q3{"All invoice demand<br/>reserved?"}
    Q3 -->|"No"| A10["Keep partial reservation<br/>set hasShortage = true"] --> A11["Receive stock or make a<br/>positive adjustment; allocator reruns"]
    A11 --> A9
    Q3 -->|"Yes"| A12["Create installation<br/>invoice-backed or standalone lines"]
    A10 --> A12

    A12 --> A13["Schedule and start installation<br/>PENDING to SCHEDULED to IN_PROGRESS"]
    A13 --> A14["Release planned stock<br/>invoice-backed: audit-only RELEASE<br/>standalone: onHand decreases"]
    A14 --> Q4{"Release within releasable<br/>and, for standalone,<br/>within available stock?"}
    Q4 -->|"No"| A15["409 INVALID_STATE<br/>stock unchanged"] --> A14
    Q4 -->|"Yes"| A16["Record actual installed quantities<br/>consume does not change stock counters"]

    A16 --> Q5{"Returned undamaged or<br/>damaged stock reported?"}
    Q5 -->|"No"| A19["Proceed to reconciliation check"]
    Q5 -->|"Return undamaged"| A17["Apply RETURN<br/>invoice-backed: reserved decreases<br/>standalone: onHand increases<br/>then reallocate"]
    Q5 -->|"Damage"| A18["Apply DAMAGE with reason<br/>invoice-backed: onHand and reserved decrease<br/>standalone: write off released units only"]
    A17 --> A19
    A18 --> A19

    A19 --> Q6{"Cancel the installation<br/>instead of completing it?"}
    Q6 -->|"Yes"| A20["Cancel installation<br/>invoice-backed: consume recorded quantities<br/>and return usable outstanding stock<br/>standalone: return unreconciled released stock<br/>status CANCELLED"] --> End2((End))
    Q6 -->|"No"| Q7{"Status IN_PROGRESS and<br/>outstandingReleased = 0<br/>on every line?"}
    Q7 -->|"No"| A21["409 INVALID_STATE<br/>consume, return, or damage<br/>remaining released units"] --> A19
    Q7 -->|"Yes"| A22["Complete installation<br/>invoice-backed: deduct consumed stock<br/>standalone: finalize only<br/>status COMPLETED"]

    A22 --> A23["Create one warranty per consumed line<br/>start = completedAt<br/>duration = product default"]
    A23 --> A24["Owner may override start or duration<br/>recompute expiresAt<br/>in-app expiry alerts"]
    A24 --> End3((End))

    classDef process fill:#ecfdf5,stroke:#047857,color:#064e3b
    classDef decision fill:#fef9c3,stroke:#a16207,color:#713f12
    classDef terminal fill:#f1f5f9,stroke:#334155,color:#0f172a
    class A1,A2,A3,A4,A5,A6,A7,A8,A9,A10,A11,A12,A13,A14,A15,A16,A17,A18,A19,A20,A21,A22,A23,A24 process
    class Q1,Q2,Q3,Q4,Q5,Q6,Q7 decision
    class Start,End1,End2,End3 terminal
```

**What the diagram shows.** The main path creates a quotation, records owner-confirmed customer approval, converts it to an invoice, reserves stock, creates an installation, reconciles stock, completes the job, and creates warranties. The diagram includes the documented exception paths: expired quotation, partial reservation/shortage, invalid release, returned or damaged stock, blocked completion, and cancellation. It also makes clear that customer delivery and approval are manual steps outside SolarFlow.

### 7.3 Sequence diagram

**Scope and assumptions.** This is a representative successful end-to-end flow for an invoice-backed installation, with the main validation branches. It does not attempt to show every endpoint. The React client is the only client; the Express API owns validation and business logic; Prisma/PostgreSQL owns persistence; PDFKit renders from snapshots supplied by the API. All JSON routes except login require the session cookie. The diagram assumes the owner is already authenticated before the business workflow begins.

```mermaid
sequenceDiagram
    autonumber
    actor O as Business Owner / Admin
    participant C as React Client
    participant A as Express API
    participant DB as PostgreSQL via Prisma
    participant P as PDF Service (PDFKit)

    O->>C: Sign in
    C->>A: POST /api/auth/login
    A->>DB: Verify user and create session
    DB-->>A: User and session record
    A-->>C: 200 { user } with session cookie
    Note over C,A: Later requests send the session cookie.<br/>Unauthenticated calls return 401.

    O->>C: Create quotation with customer, products,<br/>quantities, prices, and validUntil
    C->>A: POST /api/quotations
    A->>DB: Read customer and products, generate QT-YYYY-0001,<br/>create quotation, item snapshots, and activity
    DB-->>A: Stored quotation
    A-->>C: 201 quotation in DRAFT

    O->>C: Open quotation PDF
    C->>A: GET /api/quotations/:id/pdf
    A->>DB: Load quotation and stored item snapshots
    DB-->>A: Snapshot data
    A->>P: renderQuotation(snapshot)
    alt PDF rendering succeeds
        P-->>A: PDF buffer
        A-->>C: 200 application/pdf
        C-->>O: Open or download the PDF
        Note over O: Owner delivers the PDF manually.<br/>Customer is not a SolarFlow user.
    else PDF rendering fails
        P-->>A: PDF_ERROR
        A-->>C: 500 PDF_ERROR
    end

    O->>C: Record customer approval
    C->>A: POST /api/quotations/:id/approve<br/>{ customerApprovedAt }
    A->>DB: Load quotation and validate state
    alt quotation is expired or not DRAFT
        A-->>C: 409 INVALID_STATE<br/>extend validity or correct the state
    else valid DRAFT
        A->>DB: Set APPROVED, customerApprovedAt, approvedAt,<br/>append activity
        DB-->>A: Updated quotation
        A-->>C: 200 APPROVED quotation
    end

    O->>C: Convert the approved quotation
    C->>A: POST /api/quotations/:id/convert
    A->>DB: Validate APPROVED, not CONVERTED, not expired,<br/>generate INV-YYYY-0001, create PENDING invoice<br/>and item snapshots, append activity
    DB-->>A: Stored invoice
    A-->>C: 201 invoice in PENDING

    O->>C: Open invoice PDF
    C->>A: GET /api/invoices/:id/pdf
    A->>DB: Load invoice and stored item snapshots
    DB-->>A: Snapshot data
    A->>P: renderInvoice(snapshot)
    P-->>A: PDF buffer
    A-->>C: 200 application/pdf

    O->>C: Approve invoice
    C->>A: POST /api/invoices/:id/approve
    A->>DB: Claim PENDING to APPROVED, set approvedAt
    A->>DB: Query approved invoice items in FIFO order<br/>and read product counters
    DB-->>A: Demand and availability
    alt enough available stock
        A->>DB: Write RESERVE movements, update product.reserved<br/>and invoiceItem.reservedQty, append activity
        DB-->>A: Full reservation
        A-->>C: 200 invoice with full reservation
    else shortage
        A->>DB: Reserve the available portion, keep the remainder<br/>as shortage, append activity
        DB-->>A: Partial reservation and remaining shortages
        A-->>C: 200 invoice with hasShortage = true
    end

    O->>C: Create an invoice-backed installation
    C->>A: POST /api/installations<br/>{ customerId, invoiceId, items: [{ invoiceItemId, quantity }] }
    A->>DB: Validate customer, invoice status, item ownership,<br/>unused line and quantity, create INS-0001<br/>and PENDING installation, append activity
    DB-->>A: Stored installation
    A-->>C: 201 installation in PENDING

    O->>C: Schedule and start the installation
    C->>A: PATCH /api/installations/:id<br/>{ status: "SCHEDULED" } then { status: "IN_PROGRESS" }
    A->>DB: Validate forward transitions, update status,<br/>append activity
    DB-->>A: Updated installation
    A-->>C: 200 installation in IN_PROGRESS

    O->>C: Release planned stock to the job
    C->>A: POST /api/installations/:id/release<br/>{ items: [{ itemId, quantity }] }
    A->>DB: Load line, compute releasable, validate quantity
    alt quantity exceeds releasable
        A-->>C: 409 INVALID_STATE, no stock change
    else allowed
        A->>DB: Write RELEASE movement, for invoice-backed<br/>release this is audit-only, increment releasedQty,<br/>append activity
        DB-->>A: Updated installation
        A-->>C: 200 installation
    end

    O->>C: Record actual installed quantity
    C->>A: POST /api/installations/:id/consume<br/>{ items: [{ itemId, quantity }] }
    A->>DB: Validate against outstandingReleased,<br/>increment consumedQty, append activity
    Note over A,DB: No stock counter changes at consume.
    DB-->>A: Updated installation
    A-->>C: 200 installation

    opt Returned or damaged stock is reported
        alt Undamaged return
            O->>C: Return stock
            C->>A: POST /api/installations/:id/return
            A->>DB: Write RETURN, invoice-backed releases reservation,<br/>standalone restores onHand, reallocate
        else Damage
            O->>C: Report damaged stock
            C->>A: POST /api/installations/:id/damage<br/>{ items: [{ itemId, quantity, reason }] }
            A->>DB: Write DAMAGE with reason, invoice-backed deducts<br/>onHand and reserved, standalone writes off released units
        end
        DB-->>A: Reconciled installation
        A-->>C: 200 installation
    end

    O->>C: Complete the installation
    C->>A: POST /api/installations/:id/complete
    A->>DB: Validate IN_PROGRESS and outstandingReleased = 0
    alt released stock is still outstanding
        A-->>C: 409 INVALID_STATE
    else reconciled
        A->>DB: Apply CONSUME deductions for invoice-backed<br/>consumed quantities, set completedAt, create one<br/>warranty per consumed line, append activity
        DB-->>A: COMPLETED installation and warranties
        A-->>C: 200 installation with warranties
    end
```

**What the diagram shows.** The successful path includes quotation PDF generation, owner-recorded approval, conversion, invoice PDF generation, reservation, installation creation, release, consumption, optional return/damage, completion, and warranty creation. Failure branches cover expired/invalid quotations, PDF errors, partial reservations, invalid releases, and completion with unreconciled stock. The standalone variant follows the same sequence but release deducts `onHand`, return restores it, damage does not deduct a second time, and completion does not deduct again.

### 7.4 Dataflow diagrams

The DFDs use the following conventions:

- **External entity:** a person or organisation outside SolarFlow. Only the owner/admin exchanges data with the system directly; the customer is shown as a manual channel.
- **Process:** a logical group of implemented API/service behaviour. Process numbers are for diagram readability, not a strict deployment architecture.
- **Data store:** a persisted PostgreSQL/Prisma record set. Data stores are drawn as cylinders.
- **Named flow:** the business data that moves between an entity, process, or store. The diagrams do not imply that every flow is a single HTTP request.

#### 7.4.1 Level 0 context diagram

**Scope and assumptions.** The context diagram treats SolarFlow as one process and shows the two external parties relevant to the business workflow. The customer is not a system user; the dashed flows represent manual document delivery and approval relay through the owner. D0 is shown to make the system's persistence explicit.

```mermaid
flowchart LR
    Owner["Business Owner / Admin<br/>MVP actor"]:::external
    Customer["Customer<br/>manual channel only<br/>no SolarFlow login"]:::external

    subgraph SystemBoundary["SolarFlow system boundary"]
        P0["0<br/>SolarFlow centralized<br/>business workflow"]:::process
        D0[("D0<br/>PostgreSQL operational<br/>database")]:::store
    end

    Owner -->|"credentials; customer, product,<br/>quotation, invoice, installation,<br/>warranty, and stock actions"| P0
    P0 -->|"session; live records; stock availability;<br/>dashboard and alerts; quotation and<br/>invoice PDFs"| Owner
    P0 -->|"read and write business records,<br/>movement ledger, and activity"| D0
    D0 -->|"stored records and derived state"| P0

    Owner -.->|"manual delivery of quotation<br/>and invoice PDFs"| Customer
    Customer -.->|"approval and requirements relayed<br/>to the owner outside SolarFlow"| Owner

    subgraph Legend["Legend"]
        direction LR
        LExt["External entity"]:::external
        LProc["Process"]:::process
        LStore[("Data store")]:::store
    end

    classDef external fill:#fff7ed,stroke:#c2410c,stroke-width:2px,color:#7c2d12
    classDef process fill:#ecfdf5,stroke:#047857,stroke-width:2px,color:#064e3b
    classDef store fill:#eff6ff,stroke:#1d4ed8,stroke-width:2px,color:#1e3a8a
```

**What the diagram shows.** SolarFlow is the single system of record. The owner supplies business data and receives operational state and PDFs. Customer interaction remains outside the system. No payment processor, supplier system, or customer portal appears because none is implemented.

#### 7.4.2 Level 1 DFD

**Scope and assumptions.** This view decomposes the implemented modules into logical processes and named PostgreSQL stores. It reflects the current API/service behaviour, including derived availability, FIFO reservation, append-only movements/activity, PDF generation from stored snapshots, and the warranty rule that records are created on completion. Flows are named at the business-data level rather than at the level of individual REST parameters.

```mermaid
flowchart LR
    Owner["Business Owner / Admin<br/>MVP actor"]:::external
    Customer["Customer<br/>manual channel only"]:::external

    P1["P1<br/>Authenticate and<br/>manage session"]:::process
    P2["P2<br/>Manage products<br/>and stock"]:::process
    P3["P3<br/>Manage customers"]:::process
    P4["P4<br/>Manage quotations"]:::process
    P5["P5<br/>Manage invoices and<br/>stock reservations"]:::process
    P6["P6<br/>Manage installations and<br/>stock reconciliation"]:::process
    P7["P7<br/>Generate PDFs<br/>(PDFKit)"]:::process
    P8["P8<br/>Manage warranties<br/>and expiry alerts"]:::process
    P9["P9<br/>Dashboard and<br/>activity feed"]:::process

    D1[("D1<br/>Users")]:::store
    D2[("D2<br/>Products<br/>onHand, reserved,<br/>prices, thresholds")]:::store
    D3[("D3<br/>Inventory movements<br/>append-only ledger")]:::store
    D4[("D4<br/>Customers")]:::store
    D5[("D5<br/>Quotations and<br/>quotation items")]:::store
    D6[("D6<br/>Invoices and<br/>invoice items")]:::store
    D7[("D7<br/>Installations and<br/>installation items")]:::store
    D8[("D8<br/>Warranties")]:::store
    D9[("D9<br/>Activity<br/>append-only feed")]:::store
    D10[("D10<br/>Sessions")]:::store

    Owner -->|"login credentials; password change"| P1
    P1 -->|"session; user identity; errors"| Owner
    P1 -->|"verify user"| D1
    D1 -->|"user record"| P1
    P1 -->|"create, read, delete session"| D10
    D10 -->|"session state"| P1

    Owner -->|"product details; stock receipt;<br/>adjustment with reason; movement filters"| P2
    P2 -->|"product list; availability; low-stock<br/>alerts; movement history"| Owner
    P2 -->|"create, read, update product"| D2
    D2 -->|"product counters and prices"| P2
    P2 -->|"append STOCK_IN, ADJUSTMENT,<br/>manual movement records"| D3
    D3 -->|"movement history"| P2
    P2 -->|"receipt or positive adjustment<br/>triggers allocation"| P5
    P2 -->|"inventory activity events"| D9

    Owner -->|"customer details; search; edit"| P3
    P3 -->|"customer records; related documents"| Owner
    P3 -->|"create, read, update customer"| D4
    D4 -->|"customer record"| P3

    Owner -->|"quotation items, prices, validUntil,<br/>approval, rejection, validity"| P4
    P4 -->|"quotation state; calculated totals;<br/>expired-state feedback"| Owner
    P4 -->|"create, read, update quotation<br/>and item snapshots"| D5
    D5 -->|"quotation and item data"| P4
    P4 -->|"quotation snapshot for rendering"| P7
    P7 -->|"quotation PDF"| Owner
    P4 -->|"quotation activity events"| D9
    P4 -->|"approved quotation ready<br/>for conversion"| P5

    Owner -->|"invoice approval or void request"| P5
    P5 -->|"invoice state; reservation and<br/>shortage result; void blockers"| Owner
    P5 -->|"create PENDING invoice from quotation;<br/>update status and void metadata"| D6
    D6 -->|"invoice, item, and reservation data"| P5
    P5 -->|"mark quotation CONVERTED"| D5
    P5 -->|"read product availability and<br/>update reserved counter"| D2
    P5 -->|"append RESERVE and RETURN<br/>movements for reservation"| D3
    P5 -->|"read linked installations for<br/>void blockers"| D7
    P5 -->|"invoice snapshot for rendering"| P7
    P7 -->|"invoice PDF"| Owner
    P5 -->|"invoice and reservation activity"| D9

    Owner -->|"installation creation, status,<br/>release, consume, return, damage,<br/>complete, cancel"| P6
    P6 -->|"installation status; reconcilable<br/>quantities; generated warranties"| Owner
    P6 -->|"create, read, update installation<br/>and installation items"| D7
    D7 -->|"installation and line data"| P6
    P6 -->|"read and update onHand/reserved<br/>for stock actions"| D2
    P6 -->|"append RELEASE, CONSUME, RETURN,<br/>and DAMAGE movements"| D3
    P6 -->|"completion data for one warranty<br/>per consumed line"| P8
    P6 -->|"installation and inventory activity"| D9

    Owner -->|"warranty start/duration overrides;<br/>serial number and notes"| P8
    P8 -->|"warranty list; computed status;<br/>expiring/expired alerts"| Owner
    P8 -->|"create, read, update warranty"| D8
    D8 -->|"warranty and computed expiry"| P8

    Owner -->|"dashboard and activity request"| P9
    P9 -->|"summary counts, inventory value,<br/>alerts, and recent activity"| Owner
    D2 -->|"product counters and unit cost"| P9
    D5 -->|"pending quotation count"| P9
    D6 -->|"approved invoice shortage data"| P9
    D7 -->|"active installation count"| P9
    D8 -->|"expiring and expired warranty count"| P9
    D9 -->|"newest-first activity feed"| P9

    Owner -.->|"manual delivery of PDFs<br/>and collection of approval"| Customer
    Customer -.->|"requirements and approval relayed<br/>to the owner"| Owner

    subgraph Legend["Legend"]
        direction LR
        LExt["External entity"]:::external
        LProc["Process"]:::process
        LStore[("Data store")]:::store
    end

    classDef external fill:#fff7ed,stroke:#c2410c,stroke-width:2px,color:#7c2d12
    classDef process fill:#ecfdf5,stroke:#047857,stroke-width:1.5px,color:#064e3b
    classDef store fill:#eff6ff,stroke:#1d4ed8,stroke-width:1.5px,color:#1e3a8a
```

**What the diagram shows.** The owner interacts with nine logical process groups. P2 manages product and stock records, P4 manages quotations, P5 owns invoice conversion and reservation, P6 owns installation reconciliation, P8 owns warranty records, and P9 reads live state for the dashboard. D3 and D9 are append-only ledgers: movements are the stock source of truth, and the activity feed is the user-facing event history. P7 is an internal rendering service; it receives stored document snapshots and does not replace the data stores.

The diagram deliberately omits payment, supplier, customer-account, and automated-messaging processes because the MVP does not implement them.

## 8. Documentation notes and discrepancies

The implementation was checked against the Prisma schema, services, routes, controllers, and client routes. The following documentation differences are worth recording:

1. **`docs/01-architecture.md` still has a "Current scaffold gaps to resolve" section.** It describes empty `app.js`/`server.js`, an unmounted session, a stale Prisma demo script, and a mock dashboard. Those statements describe the earlier scaffold; the current repository has a configured Express app and server, session middleware, an idempotent admin seed, and live business pages. The implementation and `state.md`/T43 verification are the current source of truth.
2. **`README.md` and `TODO.md` contain older planned features.** `README.md` mentions payment monitoring, business automation, and installation features; `TODO.md` retains unchecked roadmap items and future ideas such as partial payments, photos, PWA/offline support, and payment reminders. `SPEC.md` explicitly classifies payments, customer portals, employee accounts, suppliers, barcode scanning, photo attachments, advanced scheduling, and automated email/SMS as outside the MVP or future work. The code contains no modules or routes for those features.
3. **`docs/02-data-model.md` describes the schema as a "target".** The actual `server/prisma/schema.prisma` implements the documented models and enums. The initial migration also adds database-level numeric check constraints and indexes; those are implementation hardening, not a change to the business rules.
4. **The customer is not a system actor.** The API stores customer contact details and quotation approval timestamps, but it has no customer authentication, portal, messaging integration, or automated notification. Any apparent "customer workflow" in the diagrams is a manual business step performed by the owner.
5. **Payments are not part of the workflow.** `PAYMENT_RECORDED` exists only as a reserved enum value. No service emits it, no dashboard feed includes it, and there is no payment model, endpoint, or UI.

## 9. Scope, limitations, and validation

This document is a comparison and workflow explanation, not a new requirements specification. It describes the implemented MVP at the repository's current state and intentionally avoids claiming behaviour that is only aspirational in older notes.

Limitations:

- The existing-system description is necessarily high-level because `PROJECT.md` documents the tools and problems, not a detailed step-by-step manual procedure.
- The diagrams are conceptual. They show the main business rules and representative interactions, not every validation branch, endpoint, database transaction, or UI state.
- The sequence diagram shows an invoice-backed installation. Standalone installations use the same high-level flow but differ at release, return, damage, and completion as described in [§6.2](#62-installation-line-type-effects).
- PDF delivery and customer approval remain manual. SolarFlow generates documents but does not send them or collect approval directly.
- No quantitative benefit is claimed. The repository contains implementation and acceptance evidence, but no measured before-and-after business study.
- The document does not amend application code or any existing documentation.

**Diagram syntax note.** The Mermaid source is fenced for Markdown rendering. Validation performed for this document is recorded in the task report; the repository does not contain a dedicated Mermaid validation script.
