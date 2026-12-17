export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function responseSignal(res) {
    const controller = new AbortController();
    if (res.destroyed) controller.abort();
    else res.once("close", () => controller.abort());
    return controller.signal;
}
