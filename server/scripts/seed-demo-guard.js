/**
 * Safety guard for the demo-data seed.
 *
 * The demo seed creates realistic business records and must never run against
 * production by accident. It requires an explicit `SEED_DEMO=1` opt-in and a
 * target that can be verified as local or clearly named as demo/test data.
 */

const LOCAL_DATABASE_HOSTS = new Set([
    "localhost",
    "127.0.0.1",
    "::1",
    "0.0.0.0",
    "host.docker.internal",
]);

const DEMO_DATABASE_PATTERN = /(^|[_-])(demo|test|local)([_-]|$)/i;
const POSTGRES_PROTOCOLS = new Set(["postgresql:", "postgres:"]);

export const DEMO_SEED_OPT_IN = "SEED_DEMO";

/**
 * Parse and describe the configured database without exposing credentials.
 */
export function parseDatabaseTarget(databaseUrl) {
    if (typeof databaseUrl !== "string" || databaseUrl.trim() === "") {
        throw new Error("DATABASE_URL is required to run the demo seed.");
    }

    let url;

    try {
        url = new URL(databaseUrl);
    } catch {
        throw new Error(
            "DATABASE_URL is not a valid connection URL; refusing to run the demo seed.",
        );
    }

    if (!POSTGRES_PROTOCOLS.has(url.protocol)) {
        throw new Error(
            `The demo seed requires a PostgreSQL DATABASE_URL; received ${url.protocol}`,
        );
    }

    const database = decodeURIComponent(
        url.pathname.replace(/^\/+/, ""),
    );

    if (!database) {
        throw new Error(
            "DATABASE_URL does not name a database; refusing to run the demo seed.",
        );
    }

    const hostname = url.hostname;
    const isLocal =
        hostname === "" || LOCAL_DATABASE_HOSTS.has(hostname.toLowerCase());

    return {
        hostname,
        database,
        isLocal,
        isDemoDatabase: DEMO_DATABASE_PATTERN.test(database),
    };
}

/**
 * Fail fast unless the caller explicitly opted in and the target is safe.
 *
 * A target is accepted when it is local, or when the database name itself
 * clearly indicates demo/test/local data. This keeps disposable CI databases
 * usable while refusing a typical production host/database pair.
 */
export function assertDemoSeedAllowed(env = process.env) {
    const optIn = env[DEMO_SEED_OPT_IN];

    if (optIn !== "1" && optIn !== "true") {
        throw new Error(
            `Refusing to seed demo data without explicit opt-in. Set ${DEMO_SEED_OPT_IN}=1 and target a local or demo database.`,
        );
    }

    if (String(env.NODE_ENV ?? "").toLowerCase() === "production") {
        throw new Error(
            "Refusing to run the demo seed while NODE_ENV=production. Demo data is for local development only.",
        );
    }

    const target = parseDatabaseTarget(env.DATABASE_URL);

    if (!target.isLocal && !target.isDemoDatabase) {
        throw new Error(
            `Refusing to seed demo data: database "${target.database}" on host "${target.hostname}" is neither local nor clearly named as demo/test data. Point DATABASE_URL at a local database or include demo, test, or local as a separate part of the database name (for example solarflow_demo).`,
        );
    }

    return target;
}
