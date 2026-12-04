import { HttpError } from "../../errors.js";
import {
    SESSION_COOKIE_NAME,
    getSessionCookieOptions,
} from "../../middlewares/session.js";
import {
    changeUserPassword,
    getSafeUser,
    validateLoginCredentials,
} from "./auth.service.js";
import { passport } from "./passport.js";

export function validateLogin(req, res, next) {
    try {
        const credentials = validateLoginCredentials(
            req.body?.username,
            req.body?.password,
        );

        req.body = { ...(req.body ?? {}), ...credentials };
        return next();
    } catch (error) {
        return next(error);
    }
}

export function authenticateLocal(req, res, next) {
    return passport.authenticate("local", (error, user) => {
        if (error) {
            return next(error);
        }

        if (!user) {
            return next(
                new HttpError(
                    401,
                    "UNAUTHORIZED",
                    "Invalid username or password",
                ),
            );
        }

        return req.logIn(user, (loginError) => {
            if (loginError) {
                return next(loginError);
            }

            return loginUser(req, res, next);
        });
    })(req, res, next);
}

export function loginUser(req, res) {
    return res.status(200).json({
        message: "Login successful",
        user: getSafeUser(req.user),
    });
}

export function logoutUser(req, res, next) {
    return req.logout((logoutError) => {
        if (logoutError) {
            return next(logoutError);
        }

        return req.session.destroy((destroyError) => {
            if (destroyError) {
                return next(destroyError);
            }

            res.clearCookie(
                SESSION_COOKIE_NAME,
                getSessionCookieOptions(req.app.locals.config),
            );

            return res.status(200).json({ message: "Logout successful" });
        });
    });
}

export function getCurrentUser(req, res) {
    return res.status(200).json({ user: getSafeUser(req.user) });
}

export async function changePassword(req, res, next) {
    try {
        const result = await changeUserPassword(
            req.user.id,
            req.body?.currentPassword,
            req.body?.newPassword,
        );

        return res.status(200).json({
            message: "Password changed successfully",
            user: result,
        });
    } catch (error) {
        return next(error);
    }
}

export function requireAuth(req, res, next) {
    if (!req.user) {
        return next(
            new HttpError(401, "UNAUTHORIZED", "Authentication required"),
        );
    }

    return next();
}
