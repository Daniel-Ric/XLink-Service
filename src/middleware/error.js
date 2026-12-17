import {HttpError} from "../utils/httpError.js";

export function notFoundHandler(req, res, next) {
    next(new HttpError(404, `Route ${req.method} ${req.path} not found`, undefined, "HTTP_404"));
}

export function errorHandler(err, req, res, next) {
    if (err.type === "entity.parse.failed") err = new HttpError(400, "Invalid JSON body", undefined, "BAD_REQUEST");
    if (err.type === "entity.too.large") err = new HttpError(413, "Request body too large", undefined, "PAYLOAD_TOO_LARGE");
    if (err.type === "encoding.unsupported" || err.type === "charset.unsupported") {
        err = new HttpError(415, "Unsupported request encoding", undefined, "UNSUPPORTED_MEDIA_TYPE");
    }
    const status = err instanceof HttpError ? err.status : 500;
    const code = err.code || (err instanceof HttpError ? `HTTP_${status}` : "INTERNAL");
    const body = {error: {code, message: err.message || "Internal Server Error"}};
    if (err.exposeDetails && err.details) body.error.details = err.details;
    res.status(status).json(body);
}
