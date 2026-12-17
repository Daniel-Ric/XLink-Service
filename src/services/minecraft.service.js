import {randomUUID} from "crypto";
import {totalmem} from "node:os";
import jwtLib from "jsonwebtoken";

import {env} from "../config/env.js";
import {HttpError, badGateway, badRequest, conflict, forbidden, tooManyRequests, unauthorized} from "../utils/httpError.js";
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
        const value = headers?.get?.(name) ?? headers?.[name];
        if (value) return value;
    }
    return undefined;
}

function normalizeMarketplaceVersion(value) {
    if (Number.isSafeInteger(value) && value >= 0) return String(value);
    if (typeof value !== "string") return undefined;
    let normalized = value.trim();
    if (normalized.startsWith("W/")) normalized = normalized.slice(2).trim();
    if ((normalized.startsWith("\"") && normalized.endsWith("\"")) || (normalized.startsWith("'") && normalized.endsWith("'"))) {
        normalized = normalized.slice(1, -1);
    }
    return /^[\x20-\x7e]+$/.test(normalized) ? normalized : undefined;
}

function extractMarketplaceVersions(res, mutation = false) {
    const inventoryVersion = normalizeMarketplaceVersion(
        getHeader(res.headers, ["inventoryetag", "inventoryversion"]) ??
        res.data?.result?.inventoryVersion ??
        res.data?.inventoryVersion
    );
    const userListsVersion = normalizeMarketplaceVersion(
        getHeader(res.headers, mutation ? ["etag", "x-userlists-version", "userlistsversion"] : ["x-userlists-version", "userlistsversion"]) ??
        res.data?.result?.userListsVersion ??
        res.data?.result?.listVersion ??
        res.data?.userListsVersion
    );

    return {inventoryVersion, userListsVersion};
}

function marketplaceInventoryHeaders(inventoryVersion) {
    if (inventoryVersion && !/^[\x20-\x7e]+$/.test(inventoryVersion)) throw badRequest("Invalid inventoryVersion");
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
        const playFabTitleId = (env.PLAYFAB_TITLE_ID || "20CA2").toUpperCase();
        const payload = {
            user: {language: "en", languageCode: "en-US", regionCode: "US", token: sessionTicket, tokenType: "PlayFab"},
            device: {
                applicationType: "MinecraftPE",
                memory: String(totalmem()),
                networkProtocolVersion: env.MC_NETWORK_PROTOCOL_VERSION,
                isPreview: false,
                id: deviceId || randomUUID(),
                gameVersion,
                platform,
                playFabTitleId,
                storePlatform: "uwp.store",
                treatmentOverrides: null,
                type: platform
            }
        };
        payload.user.ageRange = ageRange ?? "Unknown";
        const res = await http.post(AUTH_BASE, payload, {
            maxRedirects: 0,
            headers: {
                Accept: "application/json",
                charset: "utf-8",
                "Session-Id": randomUUID(),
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

function decodeReceipt(value) {
    const normalized = value.trim().replace(/^(bearer|jwt)\s+/i, "");
    if (!normalized) return null;
    try {
        if (normalized.startsWith("{") || normalized.startsWith("[")) return JSON.parse(normalized);
        const decoded = jwtLib.decode(normalized, {json: true});
        if (decoded) return decoded;
        const payload = normalized.includes(".") ? normalized.split(".")[1] : normalized;
        return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch {
        return null;
    }
}

export function extractReceiptEntitlements(rawReceipt) {
    let receipt = rawReceipt;
    while (receipt) {
        if (typeof receipt === "string") {
            receipt = decodeReceipt(receipt);
            continue;
        }
        const nested = receipt.Receipt ?? receipt.receipt;
        const entries = nested?.Entitlements ?? nested?.entitlements ?? receipt.Entitlements ?? receipt.entitlements;
        if (Array.isArray(entries)) return entries;
        if (nested === receipt) break;
        receipt = nested;
    }
    return null;
}

export function getTopCreators(items, limit = 5) {
    const counts = new Map();
    function creatorId(item) {
        const id = item?.creatorId ?? item?.CreatorId ?? item?.creatorID;
        if (typeof id === "string" && id.trim()) return id;
        if (typeof id === "number" && id) return String(id);
    }
    for (const item of items) {
        const entitlements = creatorId(item) ? [item] : extractReceiptEntitlements(item?.Receipt ?? item?.receipt);
        if (!Array.isArray(entitlements)) continue;
        for (const entitlement of entitlements) {
            const id = creatorId(entitlement);
            if (id) counts.set(id, (counts.get(id) || 0) + 1);
        }
    }
    const top = Array.from(counts, ([creatorId, count]) => ({creatorId, count}))
        .sort((a, b) => b.count - a.count)
        .slice(0, limit);
    return {totalCreators: counts.size, top};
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

async function requestMarketplace(url, payload, headers, message) {
    try {
        const response = await http.request({
            method: payload === undefined ? "GET" : "POST",
            url,
            data: payload,
            headers: {Accept: "application/json", "content-type": "application/json", ...headers},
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

async function getMarketplacePage(mcToken, page, payload, message) {
    const res = await requestMarketplace(`${STORE_BASE_V2}/layout/pages/${page}`, payload, {
        Authorization: mcToken,
        ...marketplaceInventoryHeaders(payload.inventoryVersion)
    }, message);
    const result = res.data?.result;
    if (!result || typeof result !== "object" || Array.isArray(result) ||
        (result.layout != null && !Array.isArray(result.layout))) throw badGateway(message);
    return {data: res.data, meta: extractMarketplaceVersions(res)};
}

export async function getMCWishlistPage(mcToken, body = {}) {
    if (!mcToken) throw badRequest("mcToken missing");
    return getMarketplacePage(mcToken, "PagedList_Wishlist", buildMCWishlistPagePayload(body), "Failed to get MC wishlist");
}

export function buildMCCapesPagePayload(options = {}) {
    return {
        ...options,
        entitlements: Array.isArray(options.entitlements) ? options.entitlements : []
    };
}

export async function getMCCapesPage(mcToken, body = {}) {
    if (!mcToken) throw badRequest("mcToken missing");
    const payload = buildMCCapesPagePayload(body);
    if (!payload.inventoryVersion || !payload.listVersion) {
        const {meta} = await getMCWishlistPage(mcToken);
        payload.inventoryVersion ||= meta.inventoryVersion;
        payload.listVersion ||= meta.userListsVersion;
    }
    return getMarketplacePage(mcToken, "DressingRoom_Capes", payload, "Failed to get MC capes");
}

export async function updateMCWishlist(mcToken, body = {}) {
    if (!mcToken) throw badRequest("mcToken missing");
    const res = await requestMarketplace(`${STORE_BASE}/player/list_wishlist`, buildMCWishlistUpdatePayload(body), {
        Authorization: mcToken,
        ...marketplaceInventoryHeaders(body.inventoryVersion)
    }, "Failed to update MC wishlist");
    return {ok: true, ...extractMarketplaceVersions(res, true), data: res.data};
}

function validSessionId(value) {
    return typeof value === "string" && /^[\x21-\x7e]{1,256}$/.test(value);
}

function messagingSessionId(options) {
    const id = options.sessionId || options.sessionHeaderId || randomUUID();
    if (!validSessionId(id) || (options.sessionHeaderId && !validSessionId(options.sessionHeaderId))) {
        throw badRequest("Invalid messaging session ID");
    }
    return id;
}

export function buildMarketplaceMessagingPayload(options = {}, refresh = false) {
    const sessionId = messagingSessionId(options);
    const payload = {sessionId, continuationToken: options.continuationToken ?? ""};
    if (!refresh) payload.previousSessionId = options.previousSessionId ?? "";
    if (options.sessionContext) payload.sessionContext = options.sessionContext;
    return {payload, sessionId};
}

function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function inboxMessageKey(message) {
    if (message.id || message.instanceId) return JSON.stringify([message.id ?? "", message.instanceId ?? ""]);
    return message.giftId ? "gift:" + message.giftId : null;
}

export function marketplaceInboxMessages(result) {
    if (!isRecord(result) || (result.inboxSummary != null && !isRecord(result.inboxSummary))) {
        throw badGateway("Invalid marketplace inbox");
    }
    const settings = result.inboxSettings;
    if (settings != null && (!isRecord(settings) ||
        [settings.showInvitationBadges, settings.showMessageBadges].some(value => value != null && typeof value !== "boolean"))) {
        throw badGateway("Invalid inbox settings");
    }
    const categories = result.inboxSummary?.categories ?? [];
    if (!Array.isArray(categories) || !categories.every(isRecord)) throw badGateway("Invalid inbox categories");

    const messages = [];
    const seen = new Set();
    function collect(items, category) {
        if (items == null) return;
        if (!Array.isArray(items) || !items.every(isRecord)) throw badGateway("Invalid inbox messages");
        for (const item of items) {
            const key = inboxMessageKey(item);
            if (key && seen.has(key)) continue;
            if (key) seen.add(key);
            messages.push(category && !item.inboxCategory ? {...item, inboxCategory: category} : item);
        }
    }

    for (const category of categories) {
        const canDelete = category.categoryInfo?.canDeleteMessages;
        if (canDelete != null && typeof canDelete !== "boolean") throw badGateway("Invalid inbox deletion flag");
        collect(category.messages, category.categoryInfo?.type || category.category);
    }
    collect(result.messages);
    collect(result.inbox?.messages);
    collect(result.messageList);
    return messages;
}

async function marketplaceMessage(mcToken, path, {payload, sessionId}, headerId, message) {
    if (!mcToken) throw badRequest("mcToken missing");
    const headers = {
        Authorization: mcToken,
        "accept-language": env.ACCEPT_LANGUAGE,
        "session-id": headerId || sessionId
    };
    const res = await requestMarketplace(`${MESSAGING_BASE}/${path}`, payload, headers, message);
    const result = res.data?.result;
    if (path !== "messages/event") {
        marketplaceInboxMessages(result);
        if (path.startsWith("session/") && result.id != null && result.id !== "" && !validSessionId(result.id)) {
            throw badGateway("Invalid messaging session ID");
        }
    }
    const sessionHeaderId = getHeader(res.headers, ["session-id"]) || headers["session-id"];
    if (!validSessionId(sessionHeaderId)) throw badGateway("Invalid upstream Session-Id");
    const currentId = path.startsWith("session/") && result?.id ? result.id : sessionId;
    return {data: res.data, headers: res.headers, sessionId: currentId, sessionHeaderId};
}

export async function startMarketplaceMessagingSession(mcToken, options = {}) {
    return marketplaceMessage(mcToken, "session/start", buildMarketplaceMessagingPayload(options),
        options.sessionHeaderId, "Failed to start marketplace messaging session");
}

export async function refreshMarketplaceMessagingSession(mcToken, options = {}) {
    return marketplaceMessage(mcToken, "session/refresh", buildMarketplaceMessagingPayload(options, true),
        options.sessionHeaderId, "Failed to refresh marketplace messaging session");
}

export async function retrieveMarketplaceMessages(mcToken, options) {
    const sessionId = messagingSessionId(options);
    const payload = {
        SessionId: sessionId,
        Category: options.category.toLowerCase().replace(/\s/g, ""),
        ContinuationToken: options.continuationToken ?? ""
    };
    return marketplaceMessage(mcToken, "messages/retrieve", {payload, sessionId},
        options.sessionHeaderId, "Failed to retrieve marketplace inbox messages");
}

export async function getPlayerSafetyMessages(mcToken, options = {}) {
    return marketplaceMessage(mcToken, "messages/playersafety", {sessionId: messagingSessionId(options)},
        options.sessionHeaderId, "Failed to retrieve player safety messages");
}

export const messageEvents = ["Click", "Dismiss", "Delete", "Impression", "ControlImpression", "Submit"];
export const bulkEvents = ["ReadAll", "DeleteAllRead"];

export function buildMarketplaceMessageEventsPayload(options = {}) {
    const sessionId = messagingSessionId(options);
    const payload = {SessionId: sessionId, continuationToken: options.continuationToken ?? ""};
    if (options.sessionContext) payload.SessionContext = options.sessionContext;

    payload.events = (options.events ?? [options]).map(event => {
        const {eventType, instanceId, reportId} = event;
        const item = {
            eventDateTime: event.eventDateTime || new Date().toISOString(),
            eventType,
            sessionId: event.sessionId || sessionId
        };
        if (messageEvents.includes(eventType)) {
            if (!instanceId || !reportId) throw badRequest("Missing messaging event data");
            Object.assign(item, {instanceId, reportId});
            if (eventType === "Click") item.buttonId = event.buttonId;
            if (eventType === "Submit") item.sentimentSubmittedOption = event.sentimentSubmittedOption;
        } else if (eventType === "SettingsUpdate") {
            item.inboxSettings = event.inboxSettings;
        } else if (!bulkEvents.includes(eventType) || event.confirm !== true) {
            throw badRequest("Invalid or unconfirmed messaging event");
        }
        return item;
    });
    if (!payload.events.length) throw badRequest("Missing messaging events");
    return {payload, sessionId};
}

export async function sendMarketplaceMessageEvents(mcToken, options = {}) {
    return marketplaceMessage(mcToken, "messages/event", buildMarketplaceMessageEventsPayload(options),
        options.sessionHeaderId, "Failed to send marketplace messaging event");
}
