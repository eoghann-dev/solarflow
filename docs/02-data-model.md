# Data Model

Target Prisma schema. Reset existing migrations and generate a fresh initial migration from this model. `available`, `hasShortage`, and warranty status are computed in services, not stored. Keep the existing `generator`/`datasource` blocks when applying this model; the excerpt below shows models and enums only.

```prisma
enum MovementType {
  STOCK_IN
  ADJUSTMENT
  RESERVE
  RELEASE
  CONSUME
  RETURN
  DAMAGE
}

enum QuotationStatus {
  DRAFT
  APPROVED
  REJECTED
  CONVERTED
}

enum InvoiceStatus {
  PENDING
  APPROVED
  VOID
}

enum InstallationStatus {
  PENDING
  SCHEDULED
  IN_PROGRESS
  COMPLETED
  CANCELLED
}

enum ActivityType {
  QUOTATION_CREATED
  QUOTATION_APPROVED
  INVOICE_ISSUED
  INVOICE_VOIDED
  PAYMENT_RECORDED
  INSTALLATION_CREATED
  INSTALLATION_STATUS_CHANGED
  INSTALLATION_COMPLETED
  INSTALLATION_CANCELLED
  INVENTORY_RECEIPT
  INVENTORY_RESERVATION
  INVENTORY_RELEASE
  INVENTORY_DEDUCTION
  INVENTORY_RETURN
  INVENTORY_ADJUSTMENT
  INVENTORY_DAMAGE
}

model User {
  id           Int      @id @default(autoincrement())
  username     String   @unique
  passwordHash String
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
}

model Customer {
  id           Int           @id @default(autoincrement())
  name         String
  email        String?
  phone        String?
  address      String
  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt
  quotations   Quotation[]
  invoices     Invoice[]
  installations Installation[]
  @@index([name])
}

model Product {
  id                  Int                  @id @default(autoincrement())
  name                String
  sku                 String               @unique
  onHand              Int                  @default(0) // replaces old `quantity`
  reserved            Int                  @default(0)
  lowStockThreshold   Int                  @default(0)
  unitCost            Decimal              @db.Decimal(12,2)
  unitPrice           Decimal              @db.Decimal(12,2)
  defaultWarrantyMonths Int                @default(12)
  createdAt           DateTime             @default(now())
  updatedAt           DateTime             @updatedAt
  movements           InventoryMovement[]
  quotationItems      QuotationItem[]
  invoiceItems        InvoiceItem[]
  installationItems   InstallationItem[]
  warranties          Warranty[]
}

model InventoryMovement {
  id            Int          @id @default(autoincrement())
  productId     Int
  product       Product      @relation(fields: [productId], references: [id], onDelete: Restrict)
  type          MovementType
  quantity      Int          // signed delta; `ADJUSTMENT` may be negative
  reason        String?
  referenceType String?      // "INVOICE" | "INSTALLATION" | "MANUAL"
  referenceId   Int?
  createdAt     DateTime     @default(now())
  @@index([productId, createdAt])
  @@index([referenceType, referenceId])
}

model Quotation {
  id                Int              @id @default(autoincrement())
  number            String           @unique       // QT-YYYY-0001
  customerId        Int
  customer          Customer         @relation(fields: [customerId], references: [id], onDelete: Restrict)
  status            QuotationStatus  @default(DRAFT)
  customerApprovedAt DateTime?
  approvedAt        DateTime?        // owner confirmation
  validUntil        DateTime?
  notes             String?
  createdAt         DateTime         @default(now())
  updatedAt         DateTime         @updatedAt
  items             QuotationItem[]
  invoices          Invoice[]
}

model QuotationItem {
  id           Int       @id @default(autoincrement())
  quotationId  Int
  quotation    Quotation @relation(fields: [quotationId], references: [id], onDelete: Cascade)
  productId    Int
  product      Product   @relation(fields: [productId], references: [id], onDelete: Restrict)
  nameSnapshot String
  quantity     Int
  unitPrice    Decimal   @db.Decimal(12,2)
  @@unique([quotationId, productId])
}

model Invoice {
  id         Int            @id @default(autoincrement())
  number     String         @unique         // INV-YYYY-0001
  customerId Int
  customer   Customer       @relation(fields: [customerId], references: [id], onDelete: Restrict)
  quotationId Int?
  quotation  Quotation?     @relation(fields: [quotationId], references: [id], onDelete: Restrict)
  status     InvoiceStatus  @default(PENDING)
  approvedAt DateTime?
  voidedAt   DateTime?
  voidReason String?
  createdAt  DateTime       @default(now())
  updatedAt  DateTime       @updatedAt     // status fields only
  items      InvoiceItem[]
  installations Installation[]
}

model InvoiceItem {
  id           Int       @id @default(autoincrement())
  invoiceId    Int
  invoice      Invoice   @relation(fields: [invoiceId], references: [id], onDelete: Restrict)
  productId    Int
  product      Product   @relation(fields: [productId], references: [id], onDelete: Restrict)
  nameSnapshot String
  quantity     Int
  unitPrice    Decimal   @db.Decimal(12,2)
  reservedQty  Int       @default(0)
  consumedQty  Int       @default(0)
  returnedQty  Int       @default(0)
  damagedQty   Int       @default(0)
  installationItems InstallationItem[]
  @@unique([invoiceId, productId])
}

model Installation {
  id           Int                @id @default(autoincrement())
  number       String             @unique        // INS-0001
  customerId   Int
  customer     Customer           @relation(fields: [customerId], references: [id], onDelete: Restrict)
  invoiceId    Int?
  invoice      Invoice?           @relation(fields: [invoiceId], references: [id], onDelete: Restrict)
  status       InstallationStatus @default(PENDING)
  scheduledFor DateTime?
  completedAt  DateTime?
  notes        String?
  createdAt    DateTime           @default(now())
  updatedAt    DateTime           @updatedAt
  items        InstallationItem[]
  warranties   Warranty[]
}

model InstallationItem {
  id             Int           @id @default(autoincrement())
  installationId Int
  installation   Installation  @relation(fields: [installationId], references: [id], onDelete: Cascade)
  productId      Int
  product        Product       @relation(fields: [productId], references: [id], onDelete: Restrict)
  invoiceItemId  Int?          // null for standalone installations
  invoiceItem    InvoiceItem?  @relation(fields: [invoiceItemId], references: [id], onDelete: Restrict)
  quantity       Int           // planned quantity
  releasedQty    Int           @default(0) // invoice-backed: subset of reserved; standalone: physically removed from onHand
  consumedQty    Int           @default(0) // actual installed; finalized on completion/cancellation
  returnedQty    Int           @default(0)
  damagedQty     Int           @default(0)
  warranties     Warranty[]
  @@unique([installationId, productId])
  @@index([invoiceItemId])
}

model Activity {
  id         Int          @id @default(autoincrement())
  type       ActivityType
  entityType String?      // "Quotation" | "Invoice" | "Installation" | "Product" | "Payment"
  entityId   Int?
  summary    String
  metadata   Json?
  createdAt  DateTime     @default(now())
  @@index([createdAt])
  @@index([entityType, entityId])
}

model Warranty {
  id                 Int              @id @default(autoincrement())
  installationId     Int
  installation       Installation     @relation(fields: [installationId], references: [id], onDelete: Restrict)
  installationItemId Int
  installationItem   InstallationItem @relation(fields: [installationItemId], references: [id], onDelete: Restrict)
  productId          Int
  product            Product          @relation(fields: [productId], references: [id], onDelete: Restrict)
  quantity           Int
  serialNumber       String?
  startDate          DateTime
  durationMonths     Int
  expiresAt          DateTime
  notes              String?
  createdAt          DateTime         @default(now())
  updatedAt          DateTime         @updatedAt
  @@index([expiresAt])
}
```

## Invariants

- `product.onHand >= product.reserved >= 0`; `available = onHand - reserved`.
- `installationItem.releasedQty >= consumedQty + returnedQty + damagedQty`.
- `invoiceItem.reservedQty` is the source of truth for current line reservation; aggregates on it update in the same transaction as installation items.
- `installationItem.invoiceItemId` is nullable for standalone installations; invoice-backed items must use the same product as their invoice item.
- Standalone installation lines have no invoice reservation. Their `RELEASE` deducts `onHand`, `RETURN` restores `onHand`, `DAMAGE` writes off already-released units without a second deduction, and completion does not deduct `onHand` again.
- `installationItem.consumedQty` records actual installed quantities. For invoice-backed lines, `invoiceItem.consumedQty` and physical stock deductions are finalized on completion/cancellation, not when consume is recorded. Standalone lines are deducted at release.
- `Activity` rows are append-only and are never updated or deleted.
- No hard delete of records referenced by documents or movements; return `409 CONFLICT` instead.
