import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const connectionString = `${process.env.DATABASE_URL}`;

const adapter = new PrismaPg({ connectionString });

// Query events are inert unless a listener subscribes. The T41 integrity suite
// uses them to prove dashboard/list/PDF paths issue a constant number of
// queries; the application itself never subscribes, so nothing is logged.
const prisma = new PrismaClient({
    adapter,
    log: [{ emit: "event", level: "query" }],
});

export { prisma };