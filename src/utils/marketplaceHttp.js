import {env} from "../config/env.js";
import {HttpError, badGateway, badRequest, conflict, forbidden, tooManyRequests, unauthorized} from "./httpError.js";
import {createHttp} from "./http.js";

export const SAFETY_BASE = "https://safety-secondary.franchise.minecraft-services.net/api/v1.0";
export const STORE_BASE = "https://store.mktpl.minecraft-services.net/api/v1.0";

const http = createHttp(env.HTTP_TIMEOUT_MS);

export async function requestMarketplace(url, payload, headers, message, {allowEmptyResponse = false} = {}) {
    try {
        const response = await http.request({
            method: payload === undefined ? "GET" : "POST",
            url,
            data: payload,
            headers: {Accept: "application/json", "content-type": "application/json", ...headers},
            allowEmptyResponse,
            maxRedirects: 0
        });
        const {data} = response;
        if (Array.isArray(data) || data?.result?.error != null || data?.result?.errorMessage != null ||
            data?.result === false || data?.result?.success === false || data?.success === false) {
            throw badGateway(message);
        }
        return response;
    } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        if (status === 400) throw badRequest(message, err.response.data);
        if (status === 401) throw unauthorized(message);
        if (status === 403) throw forbidden(message);
        if (status === 409) throw conflict(message, err.response.data);
        if (status === 429) throw tooManyRequests(message);
        if (status >= 400 && status < 500) throw new HttpError(status, message);
        throw badGateway(message);
    }
}
