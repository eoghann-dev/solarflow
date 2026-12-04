import cors from "cors";
import express from "express";
import passport from "passport";

import { assertConfig, getConfig } from "./config/env.js";
import { configurePassport } from "./modules/auth/passport.js";
import authRoutes from "./modules/auth/auth.routes.js";
import customerRoutes from "./modules/customers/customers.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import installationRoutes from "./modules/installations/installations.routes.js";
import inventoryRoutes from "./modules/inventory/inventory.routes.js";
import invoiceRoutes from "./modules/invoices/invoices.routes.js";
import productRoutes from "./modules/products/products.routes.js";
import quotationRoutes from "./modules/quotations/quotations.routes.js";
import alertRoutes from "./modules/warranties/alerts.routes.js";
import warrantyRoutes from "./modules/warranties/warranties.routes.js";
import {
    createErrorHandler,
    notFoundHandler,
} from "./middlewares/errorHandler.js";
import { createSessionMiddleware } from "./middlewares/session.js";

function createCorsOptions(clientOrigin) {
    return {
        origin(origin, callback) {
            // Allow same-origin/server-to-server requests without an Origin
            // header, and only the configured client in the browser.
            callback(null, !origin || origin === clientOrigin);
        },
        credentials: true,
    };
}

/**
 * Build the configured Express application without starting a listener.
 *
 * Exported separately from the default app so tests can create independent
 * instances (for example to prove sessions survive a restart).
 */
export function createApp({ config = getConfig(), store } = {}) {
    assertConfig(config);

    const app = express();

    app.disable("x-powered-by");
    app.set("trust proxy", 1);

    app.use(cors(createCorsOptions(config.clientOrigin)));
    app.use(express.json({ limit: "1mb" }));

    const session = createSessionMiddleware({ config, store });
    app.locals.config = config;
    app.locals.sessionStore = session.store;
    app.use(session.middleware);

    configurePassport();
    app.use(passport.initialize());
    app.use(passport.session());

    app.get("/api/health", (req, res) => {
        res.status(200).json({ status: "ok" });
    });

    app.use("/api/auth", authRoutes);
    app.use("/api/products", productRoutes);
    app.use("/api/customers", customerRoutes);
    app.use("/api/inventory", inventoryRoutes);
    app.use("/api/quotations", quotationRoutes);
    app.use("/api/invoices", invoiceRoutes);
    app.use("/api/installations", installationRoutes);
    app.use("/api/warranties", warrantyRoutes);
    app.use("/api/alerts", alertRoutes);
    app.use("/api/dashboard", dashboardRoutes);

    app.use(notFoundHandler);
    app.use(createErrorHandler({ isProduction: config.isProduction }));

    return app;
}

export const app = createApp();

export default app;
