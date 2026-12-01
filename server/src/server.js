import http from "node:http";

import { prisma } from "../lib/prisma.js";
import { app } from "./app.js";

const config = app.locals.config;
const server = http.createServer(app);

let shuttingDown = false;

async function closeResources() {
    await app.locals.sessionStore?.close?.();
    await prisma.$disconnect();
}

export async function shutdown(signal = "SIGTERM") {
    if (shuttingDown) {
        return;
    }

    shuttingDown = true;
    console.log(`Received ${signal}; shutting down SolarFlow API.`);

    const forceExit = setTimeout(() => {
        console.error("Graceful shutdown timed out; forcing connection close.");
        server.closeAllConnections?.();
    }, 10_000);
    forceExit.unref();

    try {
        await new Promise((resolve, reject) => {
            server.close((error) => {
                if (error) {
                    reject(error);
                    return;
                }

                resolve();
            });
        });

        await closeResources();
        clearTimeout(forceExit);
        process.exit(0);
    } catch (error) {
        clearTimeout(forceExit);
        console.error("Graceful shutdown failed:", error);
        process.exit(1);
    }
}

server.listen(config.port, () => {
    console.log(
        `SolarFlow API listening on port ${config.port} (${config.nodeEnv}).`,
    );
});

process.on("SIGINT", () => {
    void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
});

export { server };
