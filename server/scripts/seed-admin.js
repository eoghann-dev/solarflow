import { pathToFileURL } from "node:url";

import { prisma } from "../lib/prisma.js";
import {
    getSafeUser,
    hashPassword,
    validatePassword,
    validateUsername,
} from "../src/modules/auth/auth.service.js";

const DUPLICATE_KEY_ERROR = "P2002";

/**
 * Read and validate the admin credentials from the environment.
 * Throws a clear error when either variable is missing or invalid.
 */
export function resolveAdminCredentials(env = process.env) {
    const username = env.ADMIN_USERNAME;
    const password = env.ADMIN_PASSWORD;

    if (!username) {
        throw new Error("ADMIN_USERNAME is required");
    }

    if (!password) {
        throw new Error("ADMIN_PASSWORD is required");
    }

    return {
        username: validateUsername(username),
        password: validatePassword(password),
    };
}

/**
 * Create the initial admin unless the username already exists.
 *
 * The password is never rewritten on an existing account, which keeps the
 * seed safe to run on every deployment.
 */
export async function seedAdmin({
    username,
    password,
    client = prisma,
    log = (message) => console.log(message),
} = {}) {
    const validatedUsername = validateUsername(username);
    const validatedPassword = validatePassword(password);

    const existingUser = await client.user.findUnique({
        where: { username: validatedUsername },
    });

    if (existingUser) {
        log(`Admin user "${validatedUsername}" already exists; skipping seed.`);
        return { status: "skipped", user: getSafeUser(existingUser) };
    }

    const passwordHash = await hashPassword(validatedPassword);

    try {
        const user = await client.user.create({
            data: {
                username: validatedUsername,
                passwordHash,
            },
        });

        log(`Admin user "${validatedUsername}" created.`);
        return { status: "created", user: getSafeUser(user) };
    } catch (error) {
        // Another process may have inserted the same username between the
        // lookup and the create; treat that as a successful idempotent run.
        if (error?.code === DUPLICATE_KEY_ERROR) {
            const user = await client.user.findUnique({
                where: { username: validatedUsername },
            });

            log(`Admin user "${validatedUsername}" already exists; skipping seed.`);
            return { status: "skipped", user: getSafeUser(user) };
        }

        throw error;
    }
}

async function main() {
    const credentials = resolveAdminCredentials(process.env);

    try {
        await seedAdmin(credentials);
    } finally {
        await prisma.$disconnect();
    }
}

const isDirectRun =
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
    main().catch((error) => {
        console.error(`Admin seed failed: ${error.message}`);
        process.exitCode = 1;
    });
}
