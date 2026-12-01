/**
 * Wrap an async route handler so rejected promises reach the centralized
 * error middleware instead of becoming unhandled rejections.
 */
export function asyncHandler(handler) {
    return function wrappedHandler(req, res, next) {
        return Promise.resolve(handler(req, res, next)).catch(next);
    };
}
