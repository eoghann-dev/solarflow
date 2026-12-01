import { describe, expect, it, vi } from "vitest";

import * as activityService from "../src/modules/activity/activity.service.js";
import {
    ACTIVITY_TYPES,
    DEFAULT_ACTIVITY_LIMIT,
    MAX_ACTIVITY_LIMIT,
    list,
    record,
} from "../src/modules/activity/activity.service.js";

function createFakeTransaction() {
    const create = vi.fn(async ({ data }) => ({
        id: 1,
        createdAt: new Date("2026-12-01T00:00:00Z"),
        ...data,
    }));

    return { activity: { create }, create };
}

const baseEvent = {
    type: "QUOTATION_CREATED",
    entityType: "Quotation",
    entityId: 12,
    summary: "Quotation QT-2026-0001 created",
    metadata: { number: "QT-2026-0001", total: "1250.00" },
};

describe("activityService.record", () => {
    it("records a documented event inside the supplied transaction", async () => {
        const tx = createFakeTransaction();

        const activity = await record(tx, baseEvent);

        expect(tx.create).toHaveBeenCalledTimes(1);
        expect(tx.create).toHaveBeenCalledWith({
            data: {
                type: "QUOTATION_CREATED",
                entityType: "Quotation",
                entityId: 12,
                summary: "Quotation QT-2026-0001 created",
                metadata: { number: "QT-2026-0001", total: "1250.00" },
            },
        });
        expect(activity).toMatchObject(baseEvent);
    });

    it("normalises optional fields and trims the summary", async () => {
        const tx = createFakeTransaction();

        await record(tx, {
            type: "INVENTORY_RECEIPT",
            summary: "  Received 10 panels  ",
        });

        expect(tx.create).toHaveBeenCalledWith({
            data: {
                type: "INVENTORY_RECEIPT",
                entityType: null,
                entityId: null,
                summary: "Received 10 panels",
                metadata: null,
            },
        });
    });

    it("accepts every documented activity type", async () => {
        for (const type of ACTIVITY_TYPES) {
            const tx = createFakeTransaction();
            await expect(
                record(tx, { type, summary: `Event ${type}` }),
            ).resolves.toBeDefined();
            expect(tx.create).toHaveBeenCalledTimes(1);
        }
    });

    it("rejects unknown activity types", async () => {
        const tx = createFakeTransaction();

        await expect(
            record(tx, { type: "NOT_A_REAL_TYPE", summary: "Nope" }),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Unknown activity type: NOT_A_REAL_TYPE",
        });
        expect(tx.create).not.toHaveBeenCalled();
    });

    it.each([
        ["missing", undefined],
        ["null", null],
        ["empty", ""],
        ["whitespace", "   "],
        ["non-string", 42],
    ])("rejects a %s summary", async (_label, summary) => {
        const tx = createFakeTransaction();

        await expect(
            record(tx, { type: "INVOICE_ISSUED", summary }),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Activity summary is required",
        });
        expect(tx.create).not.toHaveBeenCalled();
    });

    it("rejects an invalid entity id", async () => {
        const tx = createFakeTransaction();

        await expect(
            record(tx, { ...baseEvent, entityId: 0 }),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: "Activity entityId must be a positive integer",
        });
        expect(tx.create).not.toHaveBeenCalled();
    });

    it("rejects a blank entity type", async () => {
        const tx = createFakeTransaction();

        await expect(
            record(tx, { ...baseEvent, entityType: "   " }),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
        expect(tx.create).not.toHaveBeenCalled();
    });

    it.each([
        ["a Date", new Date("2026-12-01T00:00:00Z")],
        ["NaN", Number.NaN],
        ["Infinity", Number.POSITIVE_INFINITY],
        ["a function", () => {}],
        ["a bigint", 1n],
        ["an undefined value", { nested: undefined }],
    ])("rejects %s inside metadata", async (_label, metadata) => {
        const tx = createFakeTransaction();

        await expect(
            record(tx, { ...baseEvent, metadata }),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
        expect(tx.create).not.toHaveBeenCalled();
    });

    it("rejects circular metadata", async () => {
        const metadata = { label: "loop" };
        metadata.self = metadata;
        const tx = createFakeTransaction();

        await expect(
            record(tx, { ...baseEvent, metadata }),
        ).rejects.toThrow("is circular");
        expect(tx.create).not.toHaveBeenCalled();
    });

    it("accepts nested arrays and plain objects as metadata", async () => {
        const tx = createFakeTransaction();
        const metadata = {
            ids: [1, 2, 3],
            nested: { ok: true, note: null },
        };

        await record(tx, { ...baseEvent, metadata });

        expect(tx.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ metadata }),
        });
    });

    it("requires a transaction client", async () => {
        await expect(record(null, baseEvent)).rejects.toThrow(
            "activityService.record requires a Prisma transaction client",
        );
        await expect(record({}, baseEvent)).rejects.toThrow(
            "activityService.record requires a Prisma transaction client",
        );
    });
});

describe("activityService.list validation", () => {
    it("rejects a non-positive limit", async () => {
        await expect(list(0)).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
        await expect(list(-5)).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });

    it("rejects a non-integer limit", async () => {
        await expect(list(1.5)).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });

    it("rejects a limit above the maximum", async () => {
        await expect(list(MAX_ACTIVITY_LIMIT + 1)).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            message: `Activity limit must not exceed ${MAX_ACTIVITY_LIMIT}`,
        });
    });

    it("rejects an invalid before cursor", async () => {
        await expect(list(DEFAULT_ACTIVITY_LIMIT, 0)).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
        await expect(list(DEFAULT_ACTIVITY_LIMIT, "12")).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
        });
    });
});

describe("append-only interface", () => {
    it("does not expose update or delete operations", () => {
        expect(activityService).not.toHaveProperty("update");
        expect(activityService).not.toHaveProperty("delete");
        expect(activityService).not.toHaveProperty("deleteMany");
        expect(typeof activityService.record).toBe("function");
        expect(typeof activityService.list).toBe("function");
    });
});
