import {badGateway, badRequest, conflict, forbidden, HttpError, notFound, tooManyRequests, unauthorized} from "./httpError.js";

export function throwXsapiError(err, message) {
    if (err instanceof HttpError) throw err;
    const status = err.response?.status;
    if (status === 401) throw unauthorized(message);
    if (status === 403) throw forbidden(message);
    if (status === 404) throw notFound(message);
    if (status === 409) throw conflict(message);
    if (status === 412) throw new HttpError(412, message, undefined, "PRECONDITION_FAILED");
    if (status === 429) throw tooManyRequests(message);
    if (status >= 400 && status < 500) throw badRequest(message);
    throw badGateway(message);
}
