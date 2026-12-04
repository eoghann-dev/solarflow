import connectPgSimple from "connect-pg-simple";
import session from "express-session";

const PgSession = connectPgSimple(session);

export const SESSION_COOKIE_NAME = "solarflow.sid";
export const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;

/**
 * Create a PostgreSQL-backed session store.
 *
 * `connect-pg-simple` creates the session table on first use, which keeps the
 * deployment path to "migrate, seed, start" without a separate session table
 * migration.
 */
export function createSessionStore({ config, pool } = {}) {
    const options = {
        tableName: "session",
        createTableIfMissing: true,
    };

    if (pool) {
        options.pool = pool;
    } else {
        options.conString = config.databaseUrl;
    }

    return new PgSession(options);
}

/**
 * Cookie attributes shared by session creation and logout clearing. Clearing a
 * cookie must use the same name/path/security attributes it was created with,
 * otherwise a production browser can keep the stale session cookie.
 */
export function getSessionCookieOptions(config = {}) {
    return {
        httpOnly: true,
        sameSite: "lax",
        secure: Boolean(config.isProduction),
        path: "/",
    };
}

/**
 * Build the session middleware shared by the app and its tests.
 */
export function createSessionMiddleware({ config, store } = {}) {
    const sessionStore = store ?? createSessionStore({ config });

    const middleware = session({
        store: sessionStore,
        name: SESSION_COOKIE_NAME,
        secret: config.sessionSecret,
        resave: false,
        saveUninitialized: false,
        cookie: {
            ...getSessionCookieOptions(config),
            maxAge: SESSION_MAX_AGE_MS,
        },
    });

    return { middleware, store: sessionStore };
}
