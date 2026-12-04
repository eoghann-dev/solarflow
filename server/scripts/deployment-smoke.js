import { pathToFileURL } from "node:url";

const DEFAULT_TIMEOUT_MS = 15_000;
const SESSION_COOKIE_NAME = "solarflow.sid";

export class DeploymentSmokeError extends Error {
    constructor(message) {
        super(message);
        this.name = "DeploymentSmokeError";
    }
}

function normalizeBaseUrl(baseUrl) {
    if (!baseUrl || typeof baseUrl !== "string") {
        throw new DeploymentSmokeError(
            "SMOKE_BASE_URL (or the first CLI argument) is required",
        );
    }

    return baseUrl.trim().replace(/\/+$/, "");
}

function getSetCookies(response) {
    if (typeof response.headers.getSetCookie === "function") {
        return response.headers.getSetCookie();
    }

    const single = response.headers.get("set-cookie");
    return single ? [single] : [];
}

function findSessionCookie(response) {
    return getSetCookies(response).find((value) =>
        value.startsWith(`${SESSION_COOKIE_NAME}=`),
    );
}

async function readPayload(response) {
    const text = await response.text();

    if (!text) {
        return null;
    }

    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}

function expectStatus(response, status, label) {
    if (response.status !== status) {
        throw new DeploymentSmokeError(
            `${label}: expected HTTP ${status}, received ${response.status}`,
        );
    }
}

/**
 * Exercise a deployed SolarFlow API without importing application code.
 *
 * Checks the health probe, server-side auth protection, login, session
 * restore, a customer create/read/update/delete round trip, and logout. The
 * customer is deleted even when a later step fails, so the check is safe to
 * run against production.
 */
export async function runDeploymentSmoke({
    baseUrl,
    username,
    password,
    fetchImpl = fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    forwardedProto,
    log = () => {},
} = {}) {
    const origin = normalizeBaseUrl(baseUrl);

    if (!username || !password) {
        throw new DeploymentSmokeError(
            "ADMIN_USERNAME and ADMIN_PASSWORD are required",
        );
    }

    const checks = [];

    function pass(label) {
        checks.push(label);
        log(`PASS ${label}`);
    }

    async function request(
        path,
        { method = "GET", body, cookie, headers = {} } = {},
    ) {
        const requestHeaders = {
            Accept: "application/json",
            ...headers,
        };

        if (body !== undefined) {
            requestHeaders["Content-Type"] = "application/json";
        }

        if (cookie) {
            requestHeaders.Cookie = cookie;
        }

        if (forwardedProto) {
            requestHeaders["X-Forwarded-Proto"] = forwardedProto;
        }

        const response = await fetchImpl(`${origin}${path}`, {
            method,
            headers: requestHeaders,
            body: body === undefined ? undefined : JSON.stringify(body),
            redirect: "manual",
            signal:
                typeof AbortSignal.timeout === "function"
                    ? AbortSignal.timeout(timeoutMs)
                    : undefined,
        });

        return {
            response,
            payload: await readPayload(response),
        };
    }

    const health = await request("/api/health");
    expectStatus(health.response, 200, "Health check");
    if (health.payload?.status !== "ok") {
        throw new DeploymentSmokeError(
            "Health check: response did not contain { status: 'ok' }",
        );
    }
    pass("GET /api/health returns 200");

    const unauthenticated = await request("/api/customers?limit=1");
    expectStatus(
        unauthenticated.response,
        401,
        "Unauthenticated protection",
    );
    pass("Protected route rejects requests without a session");

    const login = await request("/api/auth/login", {
        method: "POST",
        body: { username, password },
    });
    expectStatus(login.response, 200, "Login");
    if (!login.payload?.user?.id) {
        throw new DeploymentSmokeError("Login: safe user was not returned");
    }
    if ("passwordHash" in login.payload.user) {
        throw new DeploymentSmokeError(
            "Login: response exposed a password hash",
        );
    }

    const sessionCookie = findSessionCookie(login.response);
    if (!sessionCookie) {
        throw new DeploymentSmokeError(
            "Login: the session cookie was not set",
        );
    }

    const cookie = sessionCookie.split(";")[0];
    pass(`POST /api/auth/login returns a ${SESSION_COOKIE_NAME} session`);

    const me = await request("/api/auth/me", { cookie });
    expectStatus(me.response, 200, "Session restore");
    if (me.payload?.user?.username !== username) {
        throw new DeploymentSmokeError(
            "Session restore: the authenticated user did not match",
        );
    }
    pass("GET /api/auth/me restores the session");

    const products = await request("/api/products?limit=1", { cookie });
    expectStatus(products.response, 200, "Product list");
    if (!Array.isArray(products.payload?.items)) {
        throw new DeploymentSmokeError(
            "Product list: response did not contain an items array",
        );
    }
    pass("GET /api/products reads the database");

    const stamp = new Date().toISOString();
    let createdCustomerId;

    try {
        const created = await request("/api/customers", {
            method: "POST",
            cookie,
            body: {
                name: `Deployment smoke ${stamp}`,
                phone: "+63 900 000 0000",
                address: "Render deployment smoke check",
            },
        });
        expectStatus(created.response, 201, "Customer create");
        createdCustomerId = created.payload?.id;

        if (!createdCustomerId) {
            throw new DeploymentSmokeError(
                "Customer create: response did not include an id",
            );
        }
        pass("POST /api/customers creates a record");

        const detail = await request(
            `/api/customers/${createdCustomerId}`,
            { cookie },
        );
        expectStatus(detail.response, 200, "Customer read");
        pass("GET /api/customers/:id reads the created record");

        const updated = await request(
            `/api/customers/${createdCustomerId}`,
            {
                method: "PATCH",
                cookie,
                body: { phone: "+63 900 000 0001" },
            },
        );
        expectStatus(updated.response, 200, "Customer update");
        if (updated.payload?.phone !== "+63 900 000 0001") {
            throw new DeploymentSmokeError(
                "Customer update: the new phone number was not persisted",
            );
        }
        pass("PATCH /api/customers/:id updates the record");

        const removed = await request(
            `/api/customers/${createdCustomerId}`,
            { method: "DELETE", cookie },
        );
        expectStatus(removed.response, 200, "Customer delete");
        createdCustomerId = undefined;
        pass("DELETE /api/customers/:id removes the record");
    } finally {
        if (createdCustomerId) {
            try {
                await request(`/api/customers/${createdCustomerId}`, {
                    method: "DELETE",
                    cookie,
                });
            } catch {
                // Preserve the original failure; the record name identifies
                // the smoke fixture if manual cleanup is needed.
            }
        }
    }

    const logout = await request("/api/auth/logout", {
        method: "POST",
        cookie,
    });
    expectStatus(logout.response, 200, "Logout");
    const clearedCookie = findSessionCookie(logout.response);
    if (!clearedCookie) {
        throw new DeploymentSmokeError(
            "Logout: the session cookie was not cleared",
        );
    }
    pass("POST /api/auth/logout clears the session cookie");

    const afterLogout = await request("/api/auth/me", { cookie });
    expectStatus(afterLogout.response, 401, "Post-logout protection");
    pass("The old session is rejected after logout");

    return { checks, loginSetCookie: sessionCookie, logoutSetCookie: clearedCookie };
}

function environmentOrArgument(name, argumentIndex) {
    return process.env[name] || process.argv[argumentIndex];
}

const isDirectRun =
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
    runDeploymentSmoke({
        baseUrl: environmentOrArgument("SMOKE_BASE_URL", 2),
        username: process.env.ADMIN_USERNAME,
        password: process.env.ADMIN_PASSWORD,
        forwardedProto: process.env.SMOKE_FORWARDED_PROTO,
        log: (message) => console.log(message),
    })
        .then(({ checks }) => {
            console.log(`\nDeployment smoke passed (${checks.length} checks).`);
        })
        .catch((error) => {
            console.error(`Deployment smoke failed: ${error.message}`);
            process.exitCode = 1;
        });
}
