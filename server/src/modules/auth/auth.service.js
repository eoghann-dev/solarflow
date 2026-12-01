import { prisma } from "../../../lib/prisma.js";
import { HttpError } from "../../errors.js";
import bcrypt from "bcryptjs";

function validationError(message, field) {
    return new HttpError(400, "VALIDATION_ERROR", message, [
        { field, message },
    ]);
}

export async function findUserByUsername(username) {
    if (!username) return null;

    const user = await prisma.user.findUnique({
        where: { username: username },
    });

    return user;
}

export async function findUserById(id) {
    if (!id) return null;

    const user = await prisma.user.findUnique({
        where: { id: id },
    });

    return user;
}

export async function verifyPassword(plainPassword, passwordHash) {
    if (!plainPassword || !passwordHash) return false;

    const isMatch = await bcrypt.compare(plainPassword, passwordHash);
    return isMatch;
}

export function validateLoginCredentials(username, password) {
    const normalizedUsername = validateUsername(username, "username");

    if (typeof password !== "string" || password.length === 0) {
        throw validationError("Password is required", "password");
    }

    return { username: normalizedUsername, password };
}

export async function changeUserPassword(
    userId,
    currentPassword,
    newPassword,
) {
    if (typeof currentPassword !== "string" || currentPassword.length === 0) {
        throw validationError(
            "Current password is required",
            "currentPassword",
        );
    }

    const validatedPassword = validatePassword(newPassword, "newPassword");

    const user = await findUserById(userId);
    if (!user) throw new HttpError(404, "NOT_FOUND", "User not found");

    const currentPasswordMatches = await verifyPassword(
        currentPassword,
        user.passwordHash,
    );

    if (!currentPasswordMatches) {
        throw new HttpError(
            401,
            "UNAUTHORIZED",
            "Current password is incorrect",
        );
    }

    const isReusedPassword = await verifyPassword(
        validatedPassword,
        user.passwordHash,
    );

    if (isReusedPassword) {
        throw validationError(
            "New password must differ from the current password",
            "newPassword",
        );
    }

    const newPasswordHash = await hashPassword(validatedPassword);
    const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: { passwordHash: newPasswordHash },
    });

    return getSafeUser(updatedUser);
}

export async function hashPassword(plainPassword) {
    if (!plainPassword) return null;

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(plainPassword, saltRounds);

    return passwordHash;
}

export async function createInitialAdmin(username, password) {
    const validatedUsername = validateUsername(username);
    const validatedPassword = validatePassword(password);

    const passwordHash = await hashPassword(validatedPassword);

    const user = await prisma.user.create({
        data: {
            username: validatedUsername,
            passwordHash,
        },
    });

    return getSafeUser(user);
}

export function getSafeUser(user) {
    if (!user) return null;

    return {
        id: user.id,
        username: user.username,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
    };
}

export function validateUsername(username, field = "username") {
    if (typeof username !== "string") {
        throw validationError("Invalid username", field);
    }

    const normalizedUsername = username.trim();

    if (normalizedUsername.length < 3) {
        throw validationError(
            "Username must be at least 3 characters",
            field,
        );
    }

    if (normalizedUsername.length > 30) {
        throw validationError(
            "Username must be 30 characters or fewer",
            field,
        );
    }

    if (!/^[a-zA-Z0-9._-]+$/.test(normalizedUsername)) {
        throw validationError(
            "Username may contain only letters, numbers, dots, underscores, and hyphens",
            field,
        );
    }

    return normalizedUsername;
}

export function validatePassword(password, field = "password") {
    if (typeof password !== "string") {
        throw validationError("Invalid password", field);
    }

    if (password.length < 8) {
        throw validationError("Password must be at least 8 characters", field);
    }

    if (password.length > 72) {
        throw validationError(
            "Password must be 72 characters or fewer",
            field,
        );
    }

    if (password.trim().length === 0) {
        throw validationError(
            "Password cannot contain only whitespace",
            field,
        );
    }

    return password;
}
