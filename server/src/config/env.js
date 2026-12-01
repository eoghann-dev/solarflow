import "dotenv/config";

const DEFAULT_PORT = 3000;
const DEFAULT_CLIENT_ORIGIN = "http://localhost:5173";

/**
 * Read runtime configuration from the environment.
 *
 * The values are returned as-is so callers can validate or override them
 * (for example in tests) before creating the Express application.
 */
export function getConfig(env = process.env) {
    const nodeEnv = env.NODE_ENV || "development";

    return {
        nodeEnv,
        isProduction: nodeEnv === "production",
        port: Number.parseInt(env.PORT ?? "", 10) || DEFAULT_PORT,
        databaseUrl: env.DATABASE_URL,
        sessionSecret: env.SESSION_SECRET,
        clientOrigin: env.CLIENT_ORIGIN || DEFAULT_CLIENT_ORIGIN,
    };
}

/**
 * Fail fast when a required variable is missing instead of starting a
 * half-configured server.
 */
export function assertConfig(config) {
    const missing = [];

    if (!config.databaseUrl) {
        missing.push("DATABASE_URL");
    }

    if (!config.sessionSecret) {
        missing.push("SESSION_SECRET");
    }

    if (missing.length > 0) {
        throw new Error(
            `Missing required environment variables: ${missing.join(", ")}`,
        );
    }

    return config;
}
