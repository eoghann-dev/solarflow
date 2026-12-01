# SolarFlow

## 1. Project Overview

SolarFlow is a business automation system designed for a solar installation business. It centralizes business operations, including inventory management, quotation and invoice generation, installation tracking, and warranty management.

The system aims to replace disconnected manual processes with a centralized platform where the business owner can manage products, customers, sales documents, installations, and warranties.

## 2. Problem Statement

The solar business currently relies on multiple tools to manage its daily operations.

- Notepad is used to track inventory.
- Messenger is used to communicate with customers.
- Excel is occasionally used to organize business information.
- Business records and operational data are scattered across different platforms.

This makes information difficult to organize, retrieve, and maintain. It also increases the risk of inconsistent records, missed updates, and repetitive manual work.

SolarFlow aims to address these problems by consolidating essential business operations into one system.

## 3. Project Goals

- Centralize business information and operational records.
- Reduce repetitive manual tasks.
- Improve inventory visibility and stock tracking.
- Simplify quotation and invoice generation.
- Provide visibility into installation progress.
- Track product warranties and expiration dates.
- Improve the accuracy and consistency of business records.

## 4. Target Users

### Primary User: Business Owner

The solar business owner is the primary user and administrator of SolarFlow.

The owner is responsible for:
- Managing products and inventory.
- Managing customer records.
- Creating quotations and invoices.
- Confirming customer quotation approvals.
- Monitoring inventory reservations and stock availability.
- Tracking installation progress.
- Managing warranty records.

The MVP is designed for an admin-only environment.

## 5. Core Features

### 5.1 Authentication and Authorization

- Admin-only authentication.
- No public registration.
- Initial administrator account is created through a secure setup or database seed process.
- Passwords are hashed using bcryptjs (bcrypt-compatible).
- Passport.js handles authentication.

### 5.2 Inventory Management

- Create and manage product records.
- Track product quantities.
- Record incoming stock from received purchases.
- Allow manual stock adjustments with a recorded reason.
- Reserve available inventory when invoices are approved.
- Allocate inventory using a first-approved, first-reserved policy.
- Allow partial reservations when inventory is insufficient.
- Flag invoices with outstanding stock shortages.
- Record products released from the warehouse.
- Record actual quantities consumed during installations.
- Record returned and damaged products.
- Maintain inventory movement history.
- Notify the owner when products reach their low-stock thresholds.

**Inventory principles:**
- Available stock is calculated as on-hand stock minus reserved stock.
- Physical stock is deducted when installation completion is recorded.
- Partial installations deduct only the actual quantities installed.
- Returned undamaged products are added back to available stock.
- Damaged products require a separate inventory adjustment.

### 5.3 Quotation and Invoice Management

- Create quotations for customers.
- Include multiple products in a quotation.
- Generate quotations as PDF documents.
- Track customer approval of quotations.
- The owner confirms customer approval.
- An owner-confirmed quotation can be converted into an invoice.
- Expired quotations cannot be approved or converted until their validity is extended or renewed.
- Generate invoices as PDF documents.
- Quotations and invoices use yearly document numbers (`QT-YYYY-0001`, `INV-YYYY-0001`).
- Customers may have multiple quotations and invoices.
- Invoices cannot be edited after creation.
- The owner can void an incorrect invoice while preserving its historical record.
- Invoices with active installations or unreconciled released stock cannot be voided until reconciliation is complete.
- Invoice approval triggers inventory reservation.

### 5.4 Installation Tracking

- Track customer installation records.
- Installations may be created from an invoice or directly for a customer.
- Monitor installation progress through the following statuses:
  - Pending
  - Scheduled
  - In Progress
  - Completed
  - Cancelled
- Record installation details and progress.
- Record actual quantities of products installed.
- Support partial installation and consumption records.
- Track products released to installations and returned to inventory.

### 5.5 Warranty Management

- Create warranty records for installed products.
- Allow the owner to specify warranty start dates and durations.
- Use installation completion as the default warranty start date.
- Allow date overrides when warranty terms require them.
- Calculate warranty expiration dates.
- Monitor active and expiring warranties.
- Alert the owner when warranties are approaching expiration.

## 6. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React, plain CSS |
| Backend | Node.js, Express |
| Database | PostgreSQL |
| ORM | Prisma |
| Authentication | Passport.js, bcryptjs |
| Frontend Testing | Vitest |
| API Testing | Supertest |
| Deployment | Render |

## 7. Project Scope

### MVP

The initial release will include:

1. Admin authentication.
2. Product and inventory management.
3. Quotation and invoice generation.
4. Inventory reservation and movement tracking.
5. Installation tracking.
6. Warranty management.

### Future Improvements

Features that may be considered after the MVP:

- Barcode scanning for warehouse product handling.
- Employee accounts and role-based access control.
- Customer-facing portal.
- Automated customer notifications.
- Advanced sales and inventory reports.
- Supplier and purchase order management.
- More detailed installation scheduling and resource management.

These features are not part of the initial MVP and will be evaluated based on business needs.
