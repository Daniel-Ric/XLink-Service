import {randomUUID} from "node:crypto";
import {LRUCache} from "lru-cache";

import {env} from "../config/env.js";
import {createHttp} from "../utils/http.js";
import {badGateway, conflict, HttpError} from "../utils/httpError.js";
import {
    ENTITLEMENTS_BASE,
    marketplaceInboxMessages,
    refreshMarketplaceMessagingSession,
    STORE_BASE_V2
} from "./minecraft.service.js";
import {resolvePlayFabTitleId, resolvePlayerId} from "./playfab.service.js";

const http = createHttp(env.HTTP_TIMEOUT_MS);
const quoteTtl = 60000;
const quotes = new LRUCache({max: 1000, ttl: quoteTtl});

async function request(url, headers, data, params) {
    try {
        const response = await http.request({
            method: data === undefined ? "GET" : "POST",
            url,
            headers: {Accept: "application/json", ...headers},
            maxRedirects: 0,
            params,
            data
        });
        const {result} = response.data ?? {};
        if (result?.error != null || result?.errorMessage != null || result?.success === false || response.data?.success === false) {
            throw badGateway("Invalid gifting response");
        }
        return response.data;
    } catch (err) {
        if (err instanceof HttpError) throw err;
        const status = err.response?.status;
        if (status >= 400 && status < 500) {
            const code = err.response.data?.code;
            const reason = typeof code === "string" && /^[A-Za-z0-9_]{1,64}$/.test(code) ? code : "GIFTING_REJECTED";
            throw new HttpError(status, "Marketplace gifting request rejected", undefined, reason);
        }
        throw badGateway("Marketplace gifting request failed");
    }
}

async function entitlements({mcToken, xboxliveToken}, path, data, params) {
    const headers = {Authorization: mcToken};
    if (xboxliveToken) headers["x-xbl-token"] = xboxliveToken;
    const response = await request(`${ENTITLEMENTS_BASE}/${path}`, headers, data, params);
    if (!response?.result || typeof response.result !== "object" || Array.isArray(response.result)) {
        throw badGateway("Missing gifting result");
    }
    return response.result;
}

async function resolveRecipient(tokens, options, refresh = false) {
    if (!options.gamertag) return options;
    const player = await resolvePlayerId(options.gamertag, tokens.xboxliveToken, options.entityToken, {refresh});
    return {...options, ...player};
}

export async function getGiftEligibility(tokens, options) {
    const {offerId, targetId, gamertag} = await resolveRecipient(tokens, options);
    const role = targetId ? "receiver" : "sender";
    const params = targetId ? {offerId, targetId} : {offerId};
    const result = await entitlements(tokens, `gift/eligibility/${role}`, undefined, params);
    if (typeof result.eligible !== "boolean") throw badGateway("Invalid gift eligibility");
    const limit = result.rateLimit;
    if (limit != null && (typeof limit !== "object" || Array.isArray(limit) ||
        (limit.isLimitExceeded != null && typeof limit.isLimitExceeded !== "boolean"))) {
        throw badGateway("Invalid gift quota");
    }
    return gamertag ? {...result, gamertag, targetId} : result;
}

export async function getGiftBalance(tokens) {
    const result = await entitlements(tokens, "currencies/virtual/balances", {CurrencyTypes: ["Minecoin"]});
    const balances = result.virtualCurrencyBalances;
    const balance = Array.isArray(balances) && balances.find(entry => entry?.type === "Minecoin");
    if (!Number.isSafeInteger(balance?.amount) || balance.amount < 0) throw badGateway("Invalid Minecoin balance");
    return balance;
}

function findOfferDetail(layout, offerId) {
    if (!Array.isArray(layout)) return;
    for (const section of layout) {
        if (!Array.isArray(section?.rows)) continue;
        for (const row of section.rows) {
            if (!Array.isArray(row?.components)) continue;
            for (const component of row.components) {
                const item = component?.item;
                const itemId = item?.itemId ?? item?.id;
                if (typeof itemId === "string" && itemId.toLowerCase() === offerId && typeof item.isGiftable === "boolean") {
                    return item;
                }
            }
        }
    }
    const detail = layout[0]?.rows?.[1]?.components?.[0]?.item;
    if (detail?.itemId == null && detail?.id == null) return detail;
}

export async function getGiftOffer({mcToken}, {offerId, entityToken}) {
    const [catalog, page] = await Promise.all([
        request(`https://${resolvePlayFabTitleId()}.playfabapi.com/Catalog/GetPublishedItem`, {
            "X-EntityToken": entityToken
        }, {ETag: "", ItemId: offerId}),
        request(`${STORE_BASE_V2}/layout/pages/ItemDetail_${offerId}`, {
            Authorization: mcToken,
            "accept-language": env.ACCEPT_LANGUAGE
        }, {entitlements: []})
    ]);

    const item = catalog?.data?.Item;
    const properties = item?.DisplayProperties;
    const detail = findOfferDetail(page?.result?.layout, offerId);
    const catalogId = item?.ItemId ?? item?.Id;
    if ((catalogId != null && (typeof catalogId !== "string" || catalogId.toLowerCase() !== offerId)) ||
        (catalogId == null && detail?.itemId == null && detail?.id == null) ||
        typeof properties?.purchasable !== "boolean" || typeof detail?.isGiftable !== "boolean") {
        throw badGateway("Invalid gift offer details");
    }

    const price = typeof properties.price === "string" && /^\d+$/.test(properties.price)
        ? Number(properties.price) : properties.price;
    if (!Number.isSafeInteger(price) || price < 0) throw badGateway("Invalid gift price");
    return {offerId, price, currency: "Minecoin", purchasable: properties.purchasable, isGiftable: detail.isGiftable};
}

async function checkGift(tokens, options) {
    const {offerId, targetId} = options;
    const [sender, receiver, offer, balance] = await Promise.all([
        getGiftEligibility(tokens, {offerId}),
        getGiftEligibility(tokens, {offerId, targetId}),
        getGiftOffer(tokens, options),
        getGiftBalance(tokens)
    ]);

    const reasons = [];
    if (!sender.eligible) reasons.push("SENDER_INELIGIBLE");
    if (!receiver.eligible) reasons.push("RECEIVER_INELIGIBLE");
    if (sender.rateLimit?.isLimitExceeded) reasons.push("RATE_LIMIT_EXCEEDED");
    for (const window of ["daily", "monthly"]) {
        const limit = sender.rateLimit?.[window];
        if (limit == null) continue;
        if (!Number.isSafeInteger(limit.currentCount) || limit.currentCount < 0 ||
            !Number.isSafeInteger(limit.maxLimit) || limit.maxLimit < 0) throw badGateway("Invalid gift quota");
        if (limit.currentCount >= limit.maxLimit) reasons.push(`${window.toUpperCase()}_LIMIT`);
    }
    if (!offer.purchasable || !offer.isGiftable || !offer.price) reasons.push("NOT_GIFTABLE");
    if (balance.amount < offer.price) reasons.push("INSUFFICIENT_FUNDS");
    return {eligible: !reasons.length, reasons, targetId, sender, receiver, offer, balance};
}

export async function prepareGift(tokens, options) {
    const recipient = await resolveRecipient(tokens, options);
    const result = await checkGift(tokens, recipient);
    if (recipient.gamertag) result.gamertag = recipient.gamertag;
    if (!result.eligible) return result;

    const quoteId = randomUUID();
    const expiresAt = Date.now() + quoteTtl;
    quotes.set(quoteId, {
        owner: tokens.owner,
        offerId: options.offerId,
        targetId: recipient.targetId,
        gamertag: recipient.gamertag,
        xuid: recipient.xuid,
        amount: result.offer.price,
        expiresAt
    });
    return {...result, quoteId, expiresAt: new Date(expiresAt).toISOString()};
}

export async function sendGift(tokens, options) {
    const {quoteId, offerId, amount} = options;
    const quote = quotes.get(quoteId);
    if (!quote || quote.owner !== tokens.owner || quote.offerId !== offerId ||
        quote.gamertag !== options.gamertag || (!quote.gamertag && quote.targetId !== options.targetId) ||
        quote.amount !== amount) {
        throw conflict("Gift quote expired, already used or does not match the purchase");
    }
    quotes.delete(quoteId);

    const recipient = await resolveRecipient(tokens, options, true);
    const {targetId, xuid} = recipient;
    if (quote.targetId !== targetId || quote.xuid !== xuid) throw conflict("Gift recipient changed. Request a new quote");
    const result = await checkGift(tokens, recipient);
    if (!result.eligible || result.offer.price !== amount || quote.expiresAt <= Date.now()) {
        throw conflict("Gift conditions changed or quote expired. Request a new quote");
    }

    try {
        const transaction = await entitlements(tokens, "transaction/virtual", {
            OfferId: offerId,
            ReceivingEntity: {PlayerId: targetId},
            TransactionType: 0,
            UseTitlePlayerId: false,
            VirtualCurrency: {Amount: String(amount), Type: "Minecoin"}
        });
        if (!Array.isArray(transaction.transactionIds) || !transaction.transactionIds.length ||
            transaction.transactionIds.some(id => typeof id !== "string" || !id.trim())) {
            throw badGateway("Missing gift transaction IDs");
        }
        return transaction;
    } catch (err) {
        if (err.status < 500) throw err;
        throw new HttpError(502, "Gift purchase outcome unknown. Check balance and recipient inbox before retrying",
            undefined, "GIFT_OUTCOME_UNKNOWN");
    }
}

export async function refreshGiftInbox({mcToken}, options) {
    const {data, sessionId, headers, sessionHeaderId} = await refreshMarketplaceMessagingSession(mcToken, options);
    const messages = marketplaceInboxMessages(data.result);
    const gifts = messages.filter(message => typeof message?.giftId === "string" && message.giftId.trim());
    return {sessionId, sessionHeaderId: headers?.["session-id"] || sessionHeaderId, gifts, data: data.result};
}

export async function getGiftStatus(tokens, {giftId}) {
    const result = await entitlements(tokens, "gift/status", undefined, {giftId});
    if (typeof result.status !== "string" || !result.status.trim() ||
        (result.giftId != null && (typeof result.giftId !== "string" || result.giftId.toLowerCase() !== giftId))) {
        throw badGateway("Invalid gift status");
    }
    return result;
}

export async function acceptGift(tokens, {giftId}) {
    const result = await entitlements(tokens, "gift/accept", {giftId});
    if (typeof result.accepted !== "boolean") throw badGateway("Invalid gift acceptance result. Check gift status");
    return result;
}

export async function declineGift(tokens, {giftId}) {
    const result = await entitlements(tokens, "gift/decline", {giftId});
    if (typeof result.declined !== "boolean") throw badGateway("Invalid gift decline result. Check gift status");
    return result;
}
