import { pathToFileURL } from "node:url";

import { prisma } from "../lib/prisma.js";
import { createCustomer } from "../src/modules/customers/customers.service.js";
import { stockIn } from "../src/modules/inventory/inventory.service.js";
import {
    approveInvoice,
    convertQuotation,
    voidInvoice,
} from "../src/modules/invoices/invoices.service.js";
import {
    cancelInstallation,
    completeInstallation,
    consumeInstallation,
    createInstallation,
    damageInstallation,
    getInstallation,
    releaseInstallation,
    returnInstallation,
    updateInstallation,
} from "../src/modules/installations/installations.service.js";
import { createProduct } from "../src/modules/products/products.service.js";
import {
    approveQuotation,
    createQuotation,
    rejectQuotation,
} from "../src/modules/quotations/quotations.service.js";
import {
    computeWarrantyStatus,
    getWarrantyAlertDays,
    updateWarranty,
} from "../src/modules/warranties/warranties.service.js";
import { assertDemoSeedAllowed } from "./seed-demo-guard.js";

/**
 * Repeatable demo-data seed for local development.
 *
 * Records are identified by stable SKUs, customer emails, and a marker stored in
 * document notes. Lifecycle changes go through the normal services so stock
 * movements, reservations, activity rows, and warranties stay consistent.
 * Existing records are reused and never deleted or reset.
 */

export const DEMO_MARKER = "[solarflow-demo-seed:v1]";

const DAY_MS = 24 * 60 * 60 * 1000;
const CUSTOMER_DOMAIN = "solarflow-demo.invalid";

const PRODUCT_SPECS = [
    {
        sku: "DEMO-PANEL-450",
        name: "Demo 450W Monocrystalline Solar Panel",
        receiptQuantity: 60,
        lowStockThreshold: 10,
        unitCost: "120.00",
        unitPrice: "210.00",
        defaultWarrantyMonths: 120,
    },
    {
        sku: "DEMO-INVERTER-5K",
        name: "Demo 5kW Hybrid Inverter",
        receiptQuantity: 12,
        lowStockThreshold: 3,
        unitCost: "520.00",
        unitPrice: "900.00",
        defaultWarrantyMonths: 60,
    },
    {
        sku: "DEMO-INVERTER-3K",
        name: "Demo 3kW String Inverter",
        receiptQuantity: 3,
        lowStockThreshold: 2,
        unitCost: "350.00",
        unitPrice: "620.00",
        defaultWarrantyMonths: 60,
    },
    {
        sku: "DEMO-BATTERY-10KWH",
        name: "Demo 10kWh LiFePO4 Battery",
        receiptQuantity: 6,
        lowStockThreshold: 4,
        unitCost: "2200.00",
        unitPrice: "3600.00",
        defaultWarrantyMonths: 120,
    },
    {
        sku: "DEMO-METER-BIDIR",
        name: "Demo Bi-directional Smart Meter",
        receiptQuantity: 10,
        lowStockThreshold: 4,
        unitCost: "90.00",
        unitPrice: "160.00",
        defaultWarrantyMonths: 24,
    },
    {
        sku: "DEMO-MOUNT-RAIL",
        name: "Demo Roof Mount Rail Kit",
        receiptQuantity: 30,
        lowStockThreshold: 10,
        unitCost: "30.00",
        unitPrice: "60.00",
        defaultWarrantyMonths: 12,
    },
    {
        sku: "DEMO-CABLE-6MM",
        name: "Demo 6mm² Solar Cable (100 m)",
        receiptQuantity: 20,
        lowStockThreshold: 5,
        unitCost: "45.00",
        unitPrice: "85.00",
        defaultWarrantyMonths: 12,
    },
];

const CUSTOMER_SPECS = [
    {
        key: "reyes",
        name: "Demo — Marisol Reyes",
        email: `marisol.reyes@${CUSTOMER_DOMAIN}`,
        phone: "+63 917 555 0101",
        address: "12 Sunrise Lane, Quezon City",
    },
    {
        key: "northwind",
        name: "Demo — Northwind Builders",
        email: `projects@northwind.${CUSTOMER_DOMAIN}`,
        phone: "+63 917 555 0102",
        address: "88 Commerce Avenue, Makati",
    },
    {
        key: "harbor",
        name: "Demo — Harbor Café",
        email: `owner@harbor.${CUSTOMER_DOMAIN}`,
        phone: "+63 917 555 0103",
        address: "5 Pier Road, Pasay",
    },
    {
        key: "santos",
        name: "Demo — Elena Santos",
        email: `elena.santos@${CUSTOMER_DOMAIN}`,
        phone: "+63 917 555 0104",
        address: "41 Garden Court, Mandaluyong",
    },
    {
        key: "garcia",
        name: "Demo — Garcia Residence",
        email: `garcia.home@${CUSTOMER_DOMAIN}`,
        phone: "+63 917 555 0105",
        address: "17 Acacia Street, Las Piñas",
    },
    {
        key: "villanueva",
        name: "Demo — Villanueva Guesthouse",
        email: `stay@villanueva.${CUSTOMER_DOMAIN}`,
        phone: "+63 917 555 0106",
        address: "3 Hillcrest Drive, Tagaytay",
    },
    {
        key: "mercado",
        name: "Demo — Mercado Residence",
        email: `mercado.home@${CUSTOMER_DOMAIN}`,
        phone: "+63 917 555 0107",
        address: "29 Riverside Walk, Marikina",
    },
    {
        key: "delacruz",
        name: "Demo — Dela Cruz Residence",
        email: `delacruz.home@${CUSTOMER_DOMAIN}`,
        phone: "+63 917 555 0108",
        address: "64 Orchard Lane, Antipolo",
    },
];

function daysFromNow(days, now = new Date()) {
    return new Date(now.getTime() + days * DAY_MS);
}

function isDemoNamed(record) {
    return typeof record?.name === "string" && record.name.startsWith("Demo ");
}

function createSummary() {
    return {
        customersCreated: 0,
        productsCreated: 0,
        receiptsCreated: 0,
        quotationsCreated: 0,
        quotationsApproved: 0,
        quotationsRejected: 0,
        invoicesCreated: 0,
        invoicesApproved: 0,
        invoicesVoided: 0,
        installationsCreated: 0,
        releases: 0,
        consumes: 0,
        returns: 0,
        damages: 0,
        completions: 0,
        cancellations: 0,
        warrantiesUpdated: 0,
    };
}

async function withScenario(label, fn) {
    try {
        return await fn();
    } catch (error) {
        throw new Error(
            `Demo seed scenario "${label}" failed: ${error.message}`,
            { cause: error },
        );
    }
}

async function ensureProduct(spec, summary) {
    let product = await prisma.product.findUnique({
        where: { sku: spec.sku },
    });

    if (!product) {
        const created = await createProduct({
            name: spec.name,
            sku: spec.sku,
            onHand: 0,
            lowStockThreshold: spec.lowStockThreshold,
            unitCost: spec.unitCost,
            unitPrice: spec.unitPrice,
            defaultWarrantyMonths: spec.defaultWarrantyMonths,
        });

        summary.productsCreated += 1;
        product = await prisma.product.findUniqueOrThrow({
            where: { id: created.id },
        });
    } else if (!isDemoNamed(product)) {
        throw new Error(
            `Refusing to reuse product ${spec.sku}: its name does not look like demo data.`,
        );
    }

    const reference = `DEMO-SEED-RECEIPT-${spec.sku}`;
    const receipt = await prisma.inventoryMovement.findFirst({
        where: {
            productId: product.id,
            type: "STOCK_IN",
            referenceType: "MANUAL",
            reason: { contains: reference },
        },
    });

    if (!receipt) {
        await stockIn({
            productId: product.id,
            quantity: spec.receiptQuantity,
            reference,
            notes: "Demo seed opening stock",
        });

        summary.receiptsCreated += 1;
        product = await prisma.product.findUniqueOrThrow({
            where: { id: product.id },
        });
    }

    return product;
}

async function ensureCustomer(spec, summary) {
    let customer = await prisma.customer.findFirst({
        where: { email: spec.email },
    });

    if (!customer) {
        const created = await createCustomer({
            name: spec.name,
            email: spec.email,
            phone: spec.phone,
            address: spec.address,
        });

        summary.customersCreated += 1;
        customer = await prisma.customer.findUniqueOrThrow({
            where: { id: created.id },
        });
    } else if (!isDemoNamed(customer)) {
        throw new Error(
            `Refusing to reuse customer ${spec.email}: its name does not look like demo data.`,
        );
    }

    return customer;
}

async function ensureQuotation({
    customer,
    items,
    token,
    note,
    targetStatus,
    products,
    now,
    summary,
}) {
    const notes = `${DEMO_MARKER} ${token}${note ? ` ${note}` : ""}`;

    let quotation = await prisma.quotation.findFirst({
        where: { notes: { contains: token } },
    });

    if (!quotation) {
        const created = await createQuotation({
            customerId: customer.id,
            validUntil: daysFromNow(90, now).toISOString(),
            notes,
            items: items.map((item) => ({
                productId: products.get(item.sku).id,
                quantity: item.quantity,
                ...(item.unitPrice ? { unitPrice: item.unitPrice } : {}),
            })),
        });

        summary.quotationsCreated += 1;
        quotation = await prisma.quotation.findUniqueOrThrow({
            where: { id: created.id },
        });
    }

    if (targetStatus === "DRAFT") {
        return { quotation, invoice: null };
    }

    if (targetStatus === "REJECTED") {
        if (quotation.status === "DRAFT" || quotation.status === "APPROVED") {
            await rejectQuotation(quotation.id);
            summary.quotationsRejected += 1;
        }

        quotation = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });

        return { quotation, invoice: null };
    }

    if (quotation.status === "DRAFT") {
        await approveQuotation(quotation.id, {
            customerApprovedAt: daysFromNow(-2, now).toISOString(),
        });

        summary.quotationsApproved += 1;
        quotation = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
    }

    if (targetStatus === "APPROVED") {
        return { quotation, invoice: null };
    }

    if (targetStatus !== "CONVERTED") {
        throw new Error(
            `Unsupported demo quotation target status: ${targetStatus}`,
        );
    }

    if (quotation.status === "REJECTED") {
        throw new Error(
            `Demo quotation ${quotation.number} was rejected and cannot be converted.`,
        );
    }

    if (quotation.status === "APPROVED") {
        await convertQuotation(quotation.id);
        summary.invoicesCreated += 1;
        quotation = await prisma.quotation.findUniqueOrThrow({
            where: { id: quotation.id },
        });
    }

    const invoice = await prisma.invoice.findFirst({
        where: { quotationId: quotation.id },
        include: { items: { orderBy: { id: "asc" } } },
    });

    if (!invoice) {
        throw new Error(
            `Converted demo quotation ${quotation.number} has no invoice.`,
        );
    }

    return { quotation, invoice };
}

async function ensureInvoiceStatus(invoice, targetStatus, summary) {
    let current = invoice;

    if (targetStatus === "PENDING") {
        return current;
    }

    if (
        current.status === "PENDING" &&
        (targetStatus === "APPROVED" || targetStatus === "VOID")
    ) {
        await approveInvoice(current.id);
        summary.invoicesApproved += 1;
        current = await prisma.invoice.findUniqueOrThrow({
            where: { id: current.id },
            include: { items: { orderBy: { id: "asc" } } },
        });
    }

    if (targetStatus === "VOID") {
        if (current.status === "APPROVED") {
            await voidInvoice(current.id, {
                reason: "Demo seed: customer cancelled before installation",
            });
            summary.invoicesVoided += 1;
            current = await prisma.invoice.findUniqueOrThrow({
                where: { id: current.id },
                include: { items: { orderBy: { id: "asc" } } },
            });
        } else if (current.status !== "VOID") {
            throw new Error(
                `Demo invoice ${current.number} cannot be voided from ${current.status}.`,
            );
        }
    }

    return current;
}

function buildDesiredCounters(items, products) {
    const desired = new Map();

    for (const item of items) {
        const product = products.get(item.sku);

        if (!product) {
            throw new Error(`Unknown demo product SKU: ${item.sku}`);
        }

        desired.set(product.id, {
            released: item.released ?? item.quantity,
            consumed: item.consumed ?? 0,
            returned: item.returned ?? 0,
            damaged: item.damaged ?? 0,
            damageReason: item.damageReason ?? "Demo seed damage",
        });
    }

    return desired;
}

function buildDeltaItems(installation, desired, counterKey, counterField) {
    return installation.items.flatMap((item) => {
        const target = desired.get(item.productId);

        if (!target) return [];

        const delta = target[counterKey] - Number(item[counterField] ?? 0);

        return delta > 0 ? [{ itemId: item.id, quantity: delta }] : [];
    });
}

function buildDamageItems(installation, desired) {
    return installation.items.flatMap((item) => {
        const target = desired.get(item.productId);

        if (!target) return [];

        const delta = target.damaged - Number(item.damagedQty ?? 0);

        return delta > 0
            ? [
                  {
                      itemId: item.id,
                      quantity: delta,
                      reason: target.damageReason,
                  },
              ]
            : [];
    });
}

async function advanceToInProgress(installation) {
    let current = installation;

    if (current.status === "PENDING") {
        current = await updateInstallation(current.id, {
            status: "SCHEDULED",
        });
    }

    if (current.status === "SCHEDULED") {
        current = await updateInstallation(current.id, {
            status: "IN_PROGRESS",
        });
    }

    return current;
}

async function driveCompleted(installation, desired, summary) {
    if (
        installation.status === "COMPLETED" ||
        installation.status === "CANCELLED"
    ) {
        return installation;
    }

    let current = await advanceToInProgress(installation);

    const release = buildDeltaItems(
        current,
        desired,
        "released",
        "releasedQty",
    );

    if (release.length > 0) {
        current = await releaseInstallation(current.id, { items: release });
        summary.releases += 1;
    }

    const consume = buildDeltaItems(
        current,
        desired,
        "consumed",
        "consumedQty",
    );

    if (consume.length > 0) {
        current = await consumeInstallation(current.id, { items: consume });
        summary.consumes += 1;
    }

    const returned = buildDeltaItems(
        current,
        desired,
        "returned",
        "returnedQty",
    );

    if (returned.length > 0) {
        current = await returnInstallation(current.id, { items: returned });
        summary.returns += 1;
    }

    const damaged = buildDamageItems(current, desired);

    if (damaged.length > 0) {
        current = await damageInstallation(current.id, { items: damaged });
        summary.damages += 1;
    }

    if (current.status === "IN_PROGRESS") {
        current = await completeInstallation(current.id);
        summary.completions += 1;
    }

    return current;
}

async function driveInProgress(installation, desired, summary) {
    if (
        installation.status === "COMPLETED" ||
        installation.status === "CANCELLED"
    ) {
        return installation;
    }

    let current = await advanceToInProgress(installation);

    const release = buildDeltaItems(
        current,
        desired,
        "released",
        "releasedQty",
    );

    if (release.length > 0) {
        current = await releaseInstallation(current.id, { items: release });
        summary.releases += 1;
    }

    return current;
}

async function driveScheduled(installation) {
    if (installation.status === "PENDING") {
        return updateInstallation(installation.id, { status: "SCHEDULED" });
    }

    return installation;
}

async function driveCancelled(installation, desired, summary) {
    if (installation.status === "CANCELLED") {
        return installation;
    }

    if (installation.status === "COMPLETED") {
        throw new Error(
            `Demo installation ${installation.number} is already completed and cannot be cancelled.`,
        );
    }

    let current = await advanceToInProgress(installation);

    const release = buildDeltaItems(
        current,
        desired,
        "released",
        "releasedQty",
    );

    if (release.length > 0) {
        current = await releaseInstallation(current.id, { items: release });
        summary.releases += 1;
    }

    const consume = buildDeltaItems(
        current,
        desired,
        "consumed",
        "consumedQty",
    );

    if (consume.length > 0) {
        current = await consumeInstallation(current.id, { items: consume });
        summary.consumes += 1;
    }

    current = await cancelInstallation(current.id, {
        reason: "Demo seed: customer postponed the installation",
    });

    summary.cancellations += 1;

    return current;
}

async function ensureInstallation({
    customer,
    invoice,
    token,
    note,
    kind,
    items,
    scheduledInDays,
    products,
    now,
    summary,
}) {
    const notes = `${DEMO_MARKER} ${token}${note ? ` ${note}` : ""}`;

    let installation = await prisma.installation.findFirst({
        where: { notes: { contains: token } },
    });

    if (!installation) {
        const createItems = items.map((item) => {
            const product = products.get(item.sku);

            if (!product) {
                throw new Error(`Unknown demo product SKU: ${item.sku}`);
            }

            if (invoice) {
                const invoiceItem = invoice.items.find(
                    (entry) => entry.productId === product.id,
                );

                if (!invoiceItem) {
                    throw new Error(
                        `Invoice ${invoice.number} has no line for demo product ${item.sku}.`,
                    );
                }

                return {
                    invoiceItemId: invoiceItem.id,
                    quantity: item.quantity,
                };
            }

            return { productId: product.id, quantity: item.quantity };
        });

        const created = await createInstallation({
            customerId: customer.id,
            invoiceId: invoice?.id ?? null,
            scheduledFor:
                scheduledInDays === undefined
                    ? null
                    : daysFromNow(scheduledInDays, now).toISOString(),
            notes,
            items: createItems,
        });

        summary.installationsCreated += 1;
        installation = await getInstallation(created.id);
    } else {
        installation = await getInstallation(installation.id);
    }

    const desired = buildDesiredCounters(items, products);

    switch (kind) {
        case "pending":
            return installation;
        case "scheduled":
            return driveScheduled(installation);
        case "in-progress":
            return driveInProgress(installation, desired, summary);
        case "completed":
            return driveCompleted(installation, desired, summary);
        case "cancelled":
            return driveCancelled(installation, desired, summary);
        default:
            throw new Error(`Unsupported demo installation target: ${kind}`);
    }
}

async function ensureExpiringWarranty({
    installation,
    productSku,
    products,
    now,
    summary,
}) {
    const product = products.get(productSku);
    const item = installation.items.find(
        (entry) => entry.productId === product.id,
    );

    if (!item) {
        throw new Error(
            `Installation ${installation.number} has no item for ${productSku}.`,
        );
    }

    const warranty = await prisma.warranty.findFirst({
        where: {
            installationId: installation.id,
            installationItemId: item.id,
            productId: product.id,
        },
    });

    if (!warranty) {
        throw new Error(
            `Installation ${installation.number} has no warranty for ${productSku}.`,
        );
    }

    const status = computeWarrantyStatus(warranty.expiresAt, {
        now,
        alertDays: getWarrantyAlertDays(),
    });

    if (status === "EXPIRING_SOON") {
        return warranty;
    }

    const updated = await updateWarranty(warranty.id, {
        startDate: new Date(now.getTime() - 345 * DAY_MS).toISOString(),
        durationMonths: 12,
        notes: "Demo seed: service visit due before warranty expiry",
    });

    summary.warrantiesUpdated += 1;

    return updated;
}

/**
 * Create or refresh the demo dataset. Safe to run repeatedly.
 */
export async function seedDemo({
    env = process.env,
    log = (message) => console.log(message),
    now = new Date(),
} = {}) {
    const target = assertDemoSeedAllowed(env);
    const summary = createSummary();

    log(
        `Seeding demo data into database "${target.database}" on host "${
            target.hostname || "local socket"
        }"...`,
    );

    const products = new Map();

    for (const spec of PRODUCT_SPECS) {
        products.set(spec.sku, await ensureProduct(spec, summary));
    }

    const customers = new Map();

    for (const spec of CUSTOMER_SPECS) {
        customers.set(spec.key, await ensureCustomer(spec, summary));
    }

    await withScenario("Reyes completed installation", async () => {
        const { invoice } = await ensureQuotation({
            customer: customers.get("reyes"),
            token: "demo:v1:quotation:reyes",
            note: "Rooftop solar plus battery backup",
            targetStatus: "CONVERTED",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 8 },
                { sku: "DEMO-INVERTER-5K", quantity: 1 },
                { sku: "DEMO-BATTERY-10KWH", quantity: 1 },
                { sku: "DEMO-METER-BIDIR", quantity: 1 },
            ],
            products,
            now,
            summary,
        });

        await ensureInvoiceStatus(invoice, "APPROVED", summary);

        const installation = await ensureInstallation({
            customer: customers.get("reyes"),
            invoice,
            token: "demo:v1:installation:reyes",
            note: "Completed installation with one damaged panel and one spare returned",
            kind: "completed",
            scheduledInDays: -45,
            items: [
                {
                    sku: "DEMO-PANEL-450",
                    quantity: 8,
                    released: 8,
                    consumed: 6,
                    returned: 1,
                    damaged: 1,
                    damageReason: "Panel cracked in transit",
                },
                {
                    sku: "DEMO-INVERTER-5K",
                    quantity: 1,
                    released: 1,
                    consumed: 1,
                },
                {
                    sku: "DEMO-BATTERY-10KWH",
                    quantity: 1,
                    released: 1,
                    consumed: 1,
                },
                {
                    sku: "DEMO-METER-BIDIR",
                    quantity: 1,
                    released: 1,
                    consumed: 1,
                },
            ],
            products,
            now,
            summary,
        });

        await ensureExpiringWarranty({
            installation,
            productSku: "DEMO-PANEL-450",
            products,
            now,
            summary,
        });
    });

    await withScenario("Northwind scheduled installation", async () => {
        const { invoice } = await ensureQuotation({
            customer: customers.get("northwind"),
            token: "demo:v1:quotation:northwind",
            note: "Commercial rooftop expansion",
            targetStatus: "CONVERTED",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 6 },
                { sku: "DEMO-INVERTER-3K", quantity: 2 },
                { sku: "DEMO-METER-BIDIR", quantity: 1 },
            ],
            products,
            now,
            summary,
        });

        await ensureInvoiceStatus(invoice, "APPROVED", summary);

        await ensureInstallation({
            customer: customers.get("northwind"),
            invoice,
            token: "demo:v1:installation:northwind",
            note: "Scheduled for next week; stock reserved",
            kind: "scheduled",
            scheduledInDays: 7,
            items: [
                { sku: "DEMO-PANEL-450", quantity: 6 },
                { sku: "DEMO-INVERTER-3K", quantity: 2 },
                { sku: "DEMO-METER-BIDIR", quantity: 1 },
            ],
            products,
            now,
            summary,
        });
    });

    await withScenario("Harbor pending invoice and installation", async () => {
        const { invoice } = await ensureQuotation({
            customer: customers.get("harbor"),
            token: "demo:v1:quotation:harbor",
            note: "Café morning-shift solar upgrade",
            targetStatus: "CONVERTED",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 4 },
                { sku: "DEMO-INVERTER-5K", quantity: 1 },
                { sku: "DEMO-CABLE-6MM", quantity: 2 },
            ],
            products,
            now,
            summary,
        });

        await ensureInvoiceStatus(invoice, "PENDING", summary);

        await ensureInstallation({
            customer: customers.get("harbor"),
            invoice,
            token: "demo:v1:installation:harbor",
            note: "Awaiting invoice approval and scheduling",
            kind: "pending",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 4 },
                { sku: "DEMO-INVERTER-5K", quantity: 1 },
                { sku: "DEMO-CABLE-6MM", quantity: 2 },
            ],
            products,
            now,
            summary,
        });
    });

    await withScenario("Santos approved quotation", async () => {
        await ensureQuotation({
            customer: customers.get("santos"),
            token: "demo:v1:quotation:santos",
            note: "Residential solar and two batteries, awaiting conversion",
            targetStatus: "APPROVED",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 10 },
                { sku: "DEMO-INVERTER-5K", quantity: 1 },
                { sku: "DEMO-BATTERY-10KWH", quantity: 2 },
            ],
            products,
            now,
            summary,
        });
    });

    await withScenario("Garcia draft quotation", async () => {
        await ensureQuotation({
            customer: customers.get("garcia"),
            token: "demo:v1:quotation:garcia",
            note: "Draft proposal for a family home",
            targetStatus: "DRAFT",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 4 },
                { sku: "DEMO-INVERTER-5K", quantity: 1 },
                { sku: "DEMO-MOUNT-RAIL", quantity: 8 },
                { sku: "DEMO-CABLE-6MM", quantity: 4 },
            ],
            products,
            now,
            summary,
        });
    });

    await withScenario("Harbor rejected quotation", async () => {
        await ensureQuotation({
            customer: customers.get("harbor"),
            token: "demo:v1:quotation:harbor-rejected",
            note: "Smaller backup proposal rejected in favour of the larger quote",
            targetStatus: "REJECTED",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 3 },
                { sku: "DEMO-INVERTER-3K", quantity: 1 },
            ],
            products,
            now,
            summary,
        });
    });

    await withScenario("Garcia void invoice", async () => {
        const { invoice } = await ensureQuotation({
            customer: customers.get("garcia"),
            token: "demo:v1:quotation:garcia-void",
            note: "Cancelled add-on order",
            targetStatus: "CONVERTED",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 2 },
                { sku: "DEMO-METER-BIDIR", quantity: 1 },
            ],
            products,
            now,
            summary,
        });

        await ensureInvoiceStatus(invoice, "VOID", summary);
    });

    await withScenario(
        "Villanueva standalone completed installation",
        async () => {
            await ensureInstallation({
                customer: customers.get("villanueva"),
                invoice: null,
                token: "demo:v1:installation:villanueva",
                note: "Standalone service upgrade billed outside the invoice flow",
                kind: "completed",
                scheduledInDays: -20,
                items: [
                    {
                        sku: "DEMO-PANEL-450",
                        quantity: 2,
                        released: 2,
                        consumed: 2,
                    },
                    {
                        sku: "DEMO-INVERTER-5K",
                        quantity: 1,
                        released: 1,
                        consumed: 1,
                    },
                ],
                products,
                now,
                summary,
            });
        },
    );

    await withScenario("Mercado in-progress installation", async () => {
        const { invoice } = await ensureQuotation({
            customer: customers.get("mercado"),
            token: "demo:v1:quotation:mercado",
            note: "Installation under way with stock released",
            targetStatus: "CONVERTED",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 6 },
                { sku: "DEMO-INVERTER-5K", quantity: 1 },
                { sku: "DEMO-BATTERY-10KWH", quantity: 1 },
            ],
            products,
            now,
            summary,
        });

        await ensureInvoiceStatus(invoice, "APPROVED", summary);

        await ensureInstallation({
            customer: customers.get("mercado"),
            invoice,
            token: "demo:v1:installation:mercado",
            note: "Crew on site; stock released but not yet reconciled",
            kind: "in-progress",
            scheduledInDays: -1,
            items: [
                { sku: "DEMO-PANEL-450", quantity: 6, released: 6 },
                { sku: "DEMO-INVERTER-5K", quantity: 1, released: 1 },
                { sku: "DEMO-BATTERY-10KWH", quantity: 1, released: 1 },
            ],
            products,
            now,
            summary,
        });
    });

    await withScenario("Dela Cruz cancelled installation", async () => {
        const { invoice } = await ensureQuotation({
            customer: customers.get("delacruz"),
            token: "demo:v1:quotation:delacruz",
            note: "Partially installed then postponed by the customer",
            targetStatus: "CONVERTED",
            items: [
                { sku: "DEMO-PANEL-450", quantity: 4 },
                { sku: "DEMO-INVERTER-5K", quantity: 1 },
                { sku: "DEMO-METER-BIDIR", quantity: 1 },
            ],
            products,
            now,
            summary,
        });

        await ensureInvoiceStatus(invoice, "APPROVED", summary);

        await ensureInstallation({
            customer: customers.get("delacruz"),
            invoice,
            token: "demo:v1:installation:delacruz",
            note: "Two panels and the inverter installed before cancellation",
            kind: "cancelled",
            scheduledInDays: -10,
            items: [
                {
                    sku: "DEMO-PANEL-450",
                    quantity: 4,
                    released: 4,
                    consumed: 2,
                },
                {
                    sku: "DEMO-INVERTER-5K",
                    quantity: 1,
                    released: 1,
                    consumed: 1,
                },
                {
                    sku: "DEMO-METER-BIDIR",
                    quantity: 1,
                    released: 1,
                    consumed: 0,
                },
            ],
            products,
            now,
            summary,
        });
    });

    log(
        `Demo seed complete: ${summary.customersCreated} customer(s), ${summary.productsCreated} product(s), ${summary.quotationsCreated} quotation(s), ${summary.invoicesCreated} invoice(s), and ${summary.installationsCreated} installation(s) created.`,
    );

    return { target, ...summary };
}

async function main() {
    try {
        await seedDemo();
    } finally {
        await prisma.$disconnect();
    }
}

const isDirectRun =
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
    main().catch((error) => {
        console.error(`Demo seed failed: ${error.message}`);
        process.exitCode = 1;
    });
}
