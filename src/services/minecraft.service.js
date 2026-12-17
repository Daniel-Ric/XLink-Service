import {randomUUID} from "crypto";
import jwtLib from "jsonwebtoken";

import {env} from "../config/env.js";
import {HttpError, badGateway, badRequest, conflict, forbidden, internal, tooManyRequests, unauthorized} from "../utils/httpError.js";
import {createHttp} from "../utils/http.js";
import {parseSubscriptionState} from "../utils/subscriptions.js";

const AUTH_BASE = "https://authorization.franchise.minecraft-services.net/api/v1.0/session/start";
const SAFETY_BASE = "https://safety-secondary.franchise.minecraft-services.net/api/v1.0";
export const ENTITLEMENTS_BASE = "https://entitlements.mktpl.minecraft-services.net/api/v1.0";
const STORE_BASE = "https://store.mktpl.minecraft-services.net/api/v1.0";
export const STORE_BASE_V2 = "https://store.mktpl.minecraft-services.net/api/v2.0";
export const MESSAGING_BASE = "https://messaging.mktpl.minecraft-services.net/api/v1.0";

const http = createHttp(env.HTTP_TIMEOUT_MS);

function getHeader(headers, names) {
    for (const name of names) {
        const value = headers?.[name];
        if (value) return value;
    }
    return undefined;
}

function normalizeMarketplaceVersion(value) {
    if (typeof value !== "string") return value;
    let normalized = value.trim();
    if (normalized.startsWith("W/")) normalized = normalized.slice(2).trim();
    if ((normalized.startsWith("\"") && normalized.endsWith("\"")) || (normalized.startsWith("'") && normalized.endsWith("'"))) {
        normalized = normalized.slice(1, -1);
    }
    return normalized || undefined;
}

function extractMarketplaceVersions(res) {
    const inventoryVersion = normalizeMarketplaceVersion(
        getHeader(res.headers, ["inventoryetag", "inventoryversion"]) ||
        res.data?.result?.inventoryVersion ||
        res.data?.inventoryVersion
    );
    const userListsVersion = normalizeMarketplaceVersion(
        getHeader(res.headers, ["x-userlists-version", "userlistsversion", "etag"]) ||
        res.data?.result?.userListsVersion ||
        res.data?.userListsVersion
    );

    return {inventoryVersion, userListsVersion};
}

function marketplaceInventoryHeaders(inventoryVersion) {
    return {
        ...(inventoryVersion ? {
            inventoryetag: inventoryVersion,
            inventoryversion: inventoryVersion
        } : {})
    };
}

export function buildMCWishlistPagePayload(options = {}) {
    const payload = {
        ...options,
        entitlements: Array.isArray(options.entitlements) ? options.entitlements : []
    };
    if (Array.isArray(options.recentlyViewed)) payload.recentlyViewed = options.recentlyViewed;
    return payload;
}

export function buildMCWishlistUpdatePayload(options = {}) {
    return {
        itemId: options.itemId,
        listVersion: options.listVersion,
        operation: options.operation
    };
}

export async function getMCToken(sessionTicket, {deviceId, ageRange} = {}) {
    try {
        if (!sessionTicket || typeof sessionTicket !== "string") {
            throw badRequest("SessionTicket missing/invalid");
        }

        const gameVersion = env.MC_GAME_VERSION;
        const platform = env.MC_PLATFORM;
        const playFabTitleId = env.PLAYFAB_TITLE_ID || "20ca2";
        const payload = {
            user: {language: "en", languageCode: "en-US", regionCode: "US", token: sessionTicket, tokentype: "playfab"},
            device: {
                applicationType: "MinecraftPE",
                memory: Math.floor(Math.random() * 1000000000000) + 1,
                id: deviceId || randomUUID(),
                gameVersion,
                platform,
                playFabTitleId,
                storePlatform: "uwp.store",
                treatmentOverrides: null,
                type: platform
            }
        };
        if (ageRange) payload.user.ageRange = ageRange;
        const res = await http.post(AUTH_BASE, payload, {
            maxRedirects: 0,
            headers: {
                Accept: "application/json",
                charset: "utf-8",
                "content-type": "application/json",
                "user-agent": "MCPE/UWP"
            }
        });
        const authorizationHeader = res.data?.result?.authorizationHeader;
        if (typeof authorizationHeader === "string" && authorizationHeader.trim()) {
            return authorizationHeader;
        }

        throw badGateway("Failed to get Minecraft token");
    } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        if (status === 401) throw unauthorized("Failed to get Minecraft token");
        if (status === 403) throw forbidden("Failed to get Minecraft token");
        if (status === 429) throw tooManyRequests("Minecraft token rate limit exceeded");
        if (status >= 400 && status < 500) throw badRequest("Failed to get Minecraft token");
        throw badGateway("Failed to get Minecraft token");
    }
}

export async function getMCInventory(mcToken, includeReceipt = false) {
    const url = `${ENTITLEMENTS_BASE}/player/inventory?includeReceipt=${includeReceipt ? "true" : "false"}`;
    const result = await getMCStatus(mcToken, url, "inventory");
    const entitlements = result?.inventory?.entitlements;
    if (!Array.isArray(entitlements) || entitlements.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
        throw badGateway("Invalid Minecraft inventory");
    }
    return entitlements;
}

async function getMCStatus(mcToken, url, label) {
    if (!mcToken) throw badRequest("mcToken missing");
    try {
        const {data} = await http.get(url, {
            headers: {Authorization: mcToken, Accept: "application/json"}, maxRedirects: 0
        });
        return data?.result;
    } catch (err) {
        const status = err.response?.status;
        if (status === 401) throw unauthorized("Invalid Minecraft token");
        if (status === 403) throw forbidden(`Minecraft ${label} access denied`);
        if (status === 429) throw tooManyRequests(`Minecraft ${label} rate limit exceeded`);
        throw badGateway(`Failed to get Minecraft ${label}`);
    }
}

export async function getMCSubscriptions(mcToken) {
    const result = await getMCStatus(mcToken, `${ENTITLEMENTS_BASE}/subscriptions/client/state`, "subscriptions");
    return parseSubscriptionState(result);
}

export async function getMCReportCounter(mcToken) {
    const result = await getMCStatus(mcToken, `${SAFETY_BASE}/report/counter`, "report status");
    if (result?.error != null || typeof result?.hasReachedWarningThreshold !== "boolean") {
        throw badGateway("Minecraft returned an invalid report status");
    }
    return {hasReachedWarningThreshold: result.hasReachedWarningThreshold};
}

export function extractReceiptEntitlements(rawReceipt) {
    if (!rawReceipt) return null;
    if (typeof rawReceipt === "string") {
        const trimmed = rawReceipt.trim();
        if (!trimmed) return null;
        const normalized = trimmed.replace(/^(bearer|jwt)\s+/i, "");
        if (!normalized) return null;
        if (normalized.startsWith("{") || normalized.startsWith("[")) {
            try {
                const parsed = JSON.parse(normalized);
                return parsed?.Receipt?.Entitlements || parsed?.receipt?.entitlements || parsed?.entitlements || null;
            } catch {
                return null;
            }
        }
        const decoded = jwtLib.decode(normalized, {complete: true, json: true});
        const payload = decoded?.payload || decoded;
        const decodedEnts = payload?.Receipt?.Entitlements || payload?.Receipt?.entitlements || payload?.receipt?.entitlements || payload?.Entitlements || payload?.entitlements || null;
        if (Array.isArray(decodedEnts)) return decodedEnts;
        const receiptValue = payload?.Receipt ?? payload?.receipt ?? null;
        if (typeof receiptValue === "string") {
            try {
                const parsed = JSON.parse(receiptValue);
                return parsed?.Receipt?.Entitlements || parsed?.Receipt?.entitlements || parsed?.receipt?.entitlements || parsed?.Entitlements || parsed?.entitlements || null;
            } catch {
                return null;
            }
        }
        if (typeof payload === "string") {
            try {
                const parsed = JSON.parse(payload);
                return parsed?.Receipt?.Entitlements || parsed?.Receipt?.entitlements || parsed?.receipt?.entitlements || parsed?.Entitlements || parsed?.entitlements || null;
            } catch {
                return null;
            }
        }
        const parts = normalized.split(".");
        if (parts.length >= 2) {
            const payloadPart = parts[1];
            const base64Payload = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
            const padLength = base64Payload.length % 4;
            const padded = padLength ? base64Payload.padEnd(base64Payload.length + (4 - padLength), "=") : base64Payload;
            try {
                const parsed = JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
                return parsed?.Receipt?.Entitlements || parsed?.Receipt?.entitlements || parsed?.receipt?.entitlements || parsed?.Entitlements || parsed?.entitlements || null;
            } catch {
                return null;
            }
        }
        if (!normalized.includes(".")) {
            try {
                const parsed = JSON.parse(Buffer.from(normalized, "base64").toString("utf8"));
                return parsed?.Receipt?.Entitlements || parsed?.Receipt?.entitlements || parsed?.receipt?.entitlements || parsed?.Entitlements || parsed?.entitlements || null;
            } catch {
                return null;
            }
        }
        return null;
    }
    if (typeof rawReceipt === "object") {
        const direct = rawReceipt?.Receipt?.Entitlements || rawReceipt?.Receipt?.entitlements || rawReceipt?.receipt?.entitlements || rawReceipt?.Entitlements || rawReceipt?.entitlements || null;
        if (Array.isArray(direct)) return direct;
        const nested = rawReceipt?.Receipt ?? rawReceipt?.receipt ?? null;
        if (nested && nested !== rawReceipt) {
            return extractReceiptEntitlements(nested);
        }
        return null;
    }
    return null;
}

export async function getMCBalances(mcToken) {
    if (!mcToken) throw badRequest("mcToken missing");
    try {
        const url = `${ENTITLEMENTS_BASE}/currencies/virtual/balances`;
        const {data} = await http.post(url, {}, {
            headers: {Authorization: mcToken, Accept: "application/json"}, maxRedirects: 0
        });
        const balances = data?.result?.virtualCurrencyBalances;
        if (!balances || typeof balances !== "object") throw badGateway("Invalid Minecraft balances");
        return data;
    } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        if (status === 401) throw unauthorized("Invalid Minecraft token");
        if (status === 403) throw forbidden("Minecraft balances access denied");
        if (status === 429) throw tooManyRequests("Minecraft balances rate limit exceeded");
        throw badGateway("Failed to get Minecraft balances");
    }
}

export async function getMCWishlistPage(mcToken, body = {}) {
    if (!mcToken) throw badRequest("mcToken missing");
    try {
        const url = `${STORE_BASE_V2}/layout/pages/PagedList_Wishlist`;
        const payload = buildMCWishlistPagePayload(body);
        const inventoryVersion = payload?.inventoryVersion;
        const res = await http.post(url, payload, {
            headers: {
                Authorization: mcToken,
                Accept: "application/json",
                "content-type": "application/json",
                ...marketplaceInventoryHeaders(inventoryVersion)
            }
        });

        const versions = extractMarketplaceVersions(res);

        return {
            data: res.data,
            meta: versions
        };
    } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        const detail = err.response?.data || err.message || err;
        if (status === 401) {
            throw unauthorized("Failed to get MC wishlist", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get MC wishlist", detail);
        }
        if (status === 409) {
            throw conflict("Failed to get MC wishlist", detail);
        }
        if (status === 400) {
            throw badRequest("Failed to get MC wishlist", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw unauthorized("Failed to get MC wishlist", detail);
        }
        throw internal("Failed to get MC wishlist", detail);
    }
}

export function buildMCCapesPagePayload(options = {}) {
    return {
        ...options,
        entitlements: Array.isArray(options.entitlements) ? options.entitlements : []
    };
}

export async function getMCCapesPage(mcToken, body = {}) {
    if (!mcToken) throw badRequest("mcToken missing");
    try {
        const url = `${STORE_BASE_V2}/layout/pages/DressingRoom_Capes`;
        const payload = buildMCCapesPagePayload(body);
        if (!payload.inventoryVersion || !payload.listVersion) {
            const versionSource = await getMCWishlistPage(mcToken, {
                entitlements: []
            });
            payload.inventoryVersion = payload.inventoryVersion || versionSource?.meta?.inventoryVersion;
            payload.listVersion = payload.listVersion || versionSource?.meta?.userListsVersion;
        }
        const inventoryVersion = payload?.inventoryVersion;
        const res = await http.post(url, payload, {
            headers: {
                Authorization: mcToken,
                Accept: "application/json",
                "content-type": "application/json",
                ...marketplaceInventoryHeaders(inventoryVersion)
            }
        });

        const versions = extractMarketplaceVersions(res);

        return {
            data: res.data,
            meta: versions
        };
    } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        const detail = err.response?.data || err.message || err;
        if (status === 401) {
            throw unauthorized("Failed to get MC capes", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get MC capes", detail);
        }
        if (status === 409) {
            throw conflict("Failed to get MC capes", detail);
        }
        if (status === 400) {
            throw badRequest("Failed to get MC capes", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw unauthorized("Failed to get MC capes", detail);
        }
        throw internal("Failed to get MC capes", detail);
    }
}

export async function updateMCWishlist(mcToken, body = {}) {
    if (!mcToken) throw badRequest("mcToken missing");
    try {
        const url = `${STORE_BASE}/player/list_wishlist`;
        const inventoryVersion = body?.inventoryVersion;
        const payload = buildMCWishlistUpdatePayload(body);

        const res = await http.post(url, payload, {
            headers: {
                Authorization: mcToken,
                Accept: "application/json",
                "content-type": "application/json",
                ...marketplaceInventoryHeaders(inventoryVersion)
            }
        });

        const versions = extractMarketplaceVersions(res);

        return {
            ok: true,
            userListsVersion: versions.userListsVersion,
            inventoryVersion: versions.inventoryVersion,
            data: res.data
        };
    } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        const detail = err.response?.data || err.message || err;
        if (status === 401) {
            throw unauthorized("Failed to update MC wishlist", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to update MC wishlist", detail);
        }
        if (status === 409) {
            throw conflict("Failed to update MC wishlist", detail);
        }
        if (status === 400) {
            throw badRequest("Failed to update MC wishlist", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw unauthorized("Failed to update MC wishlist", detail);
        }
        throw internal("Failed to update MC wishlist", detail);
    }
}

export function buildMarketplaceMessagingPayload(options = {}) {
    const sessionId = options.sessionId || randomUUID();
    const sessionContext = typeof options.sessionContext === "string" ? options.sessionContext : "";
    const payload = {sessionId, sessionContext};

    if (options.previousSessionId) payload.previousSessionId = options.previousSessionId;
    if (options.continuationToken) payload.continuationToken = options.continuationToken;

    return {payload, sessionId};
}

export async function startMarketplaceMessagingSession(mcToken, options = {}) {
    if (!mcToken) throw badRequest("mcToken missing");
    try {
        const {payload, sessionId} = buildMarketplaceMessagingPayload(options);
        const sessionHeaderId = options.sessionHeaderId || sessionId;
        const url = `${MESSAGING_BASE}/session/start`;
        const res = await http.post(url, payload, {
            headers: {
                Authorization: mcToken,
                Accept: "application/json",
                "accept-language": env.ACCEPT_LANGUAGE,
                "content-type": "application/json",
                "session-id": sessionHeaderId
            }
        });

        return {
            data: res.data,
            headers: res.headers,
            sessionId,
            sessionHeaderId
        };
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message || err;
        if (status === 401) {
            throw unauthorized("Failed to start marketplace messaging session", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to start marketplace messaging session", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw unauthorized("Failed to start marketplace messaging session", detail);
        }
        throw internal("Failed to start marketplace messaging session", detail);
    }
}

export function buildMarketplaceMessageEventsPayload(options = {}) {
    const sessionId = options.sessionId || randomUUID();
    const sessionContext = typeof options.sessionContext === "string" ? options.sessionContext : "";
    const payload = {SessionId: sessionId, SessionContext: sessionContext};

    if (options.continuationToken) payload.continuationToken = options.continuationToken;

    const events = Array.isArray(options.events) ? options.events : null;
    if (events && events.length > 0) {
        payload.events = events.map(event => {
            const eventPayload = {
                eventType: event.eventType,
                instanceId: event.instanceId,
                reportId: event.reportId,
                sessionId: event.sessionId || sessionId
            };
            if (event.eventDateTime) eventPayload.eventDateTime = event.eventDateTime;
            return eventPayload;
        });
        return {payload, sessionId};
    }

    if (!options.eventType || !options.instanceId || !options.reportId) {
        throw badRequest("Missing messaging event data");
    }

    const eventPayload = {
        eventType: options.eventType,
        instanceId: options.instanceId,
        reportId: options.reportId,
        sessionId
    };
    if (options.eventDateTime) eventPayload.eventDateTime = options.eventDateTime;

    payload.events = [eventPayload];

    return {payload, sessionId};
}

export async function sendMarketplaceMessageEvents(mcToken, options = {}) {
    if (!mcToken) throw badRequest("mcToken missing");
    try {
        const {payload, sessionId} = buildMarketplaceMessageEventsPayload(options);
        const sessionHeaderId = options.sessionHeaderId || sessionId;
        const url = `${MESSAGING_BASE}/messages/event`;
        const res = await http.post(url, payload, {
            headers: {
                Authorization: mcToken,
                Accept: "application/json",
                "accept-language": env.ACCEPT_LANGUAGE,
                "content-type": "application/json",
                "session-id": sessionHeaderId
            }
        });

        return {
            data: res.data,
            headers: res.headers,
            sessionId,
            sessionHeaderId
        };
    } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        const detail = err.response?.data || err.message || err;
        if (status === 401) {
            throw unauthorized("Failed to send marketplace messaging event", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to send marketplace messaging event", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw unauthorized("Failed to send marketplace messaging event", detail);
        }
        throw internal("Failed to send marketplace messaging event", detail);
    }
}
