# Activity module — usage notes

`activityService` owns the append-only recent-activity feed. It is the only
module that should write to the `Activity` table, and it exposes no update or
delete operations.

Import it from `server/src/modules/activity/activity.service.js`:

```js
import { list, record } from "../activity/activity.service.js";
```

## Writing an event

Always record the event with the same transaction client that changes the
document, installation, or inventory records:

```js
await prisma.$transaction(async (tx) => {
    const quotation = await tx.quotation.create({ data });

    await record(tx, {
        type: "QUOTATION_CREATED",
        entityType: "Quotation",
        entityId: quotation.id,
        summary: `Quotation ${quotation.number} created`,
        metadata: { number: quotation.number, customerId: quotation.customerId },
    });

    return quotation;
});
```

If the surrounding transaction rolls back, the activity row rolls back too.

### Event fields

| Field | Required | Rules |
|---|---|---|
| `type` | yes | One of the documented `ActivityType` values (`ACTIVITY_TYPES`). |
| `summary` | yes | Non-empty string; surrounding whitespace is trimmed. |
| `entityType` | no | Non-empty string. Use the schema's documented values: `Quotation`, `Invoice`, `Installation`, `Product`, `Payment`. |
| `entityId` | no | Positive integer id of the related record. |
| `metadata` | no | JSON-safe value (plain objects, arrays, strings, finite numbers, booleans, `null`). Dates, functions, `undefined`, `BigInt`, `NaN`/`Infinity`, class instances, and circular structures are rejected. |

Invalid events reject with `HttpError` (`400 VALIDATION_ERROR`), so they travel
through the standard API error shape if a caller exposes them.

`PAYMENT_RECORDED` is a valid reserved type, but payments are outside the MVP
(`BLK-01` resolved), so no module may emit payment events.

## Reading the feed

```js
const page = await list(20);
const nextPage = await list(20, page.at(-1)?.id);
```

- `list(limit, before?)` defaults `limit` to 20 and rejects values above 100.
- `before` is the id of the last row already seen; it returns older rows only.
- Rows are ordered `createdAt` descending with `id` descending as a stable
  tie-breaker, so pagination is deterministic even for equal timestamps.
- The dashboard reads this service directly; it must not query module tables
  for activity.

## Events by module

| Module | Events |
|---|---|
| Quotations | `QUOTATION_CREATED`, `QUOTATION_APPROVED` |
| Invoices | `INVOICE_ISSUED`, `INVOICE_VOIDED` |
| Installations | `INSTALLATION_CREATED`, `INSTALLATION_STATUS_CHANGED`, `INSTALLATION_COMPLETED`, `INSTALLATION_CANCELLED` |
| Inventory | `INVENTORY_RECEIPT`, `INVENTORY_RESERVATION`, `INVENTORY_RELEASE`, `INVENTORY_DEDUCTION`, `INVENTORY_RETURN`, `INVENTORY_ADJUSTMENT`, `INVENTORY_DAMAGE` |
| Payments (reserved) | `PAYMENT_RECORDED` — reserved; do not emit (payments are out of MVP) |

Inventory movements remain the stock source of truth; activity rows are the
user-facing summary feed.

## Tests

- `server/tests/activity.unit.test.js` covers validation and the append-only
  public interface with a fake transaction client.
- `server/tests/activity.test.js` covers recording, ordering, pagination, and
  rollback against a disposable PostgreSQL database.
