import {randomUUID} from "node:crypto";
import {LRUCache} from "lru-cache";

import {env} from "../config/env.js";
import {createHttp} from "../utils/http.js";
import {badGateway, conflict, HttpError} from "../utils/httpError.js";
import {buildMarketplaceMessagingPayload, ENTITLEMENTS_BASE, MESSAGING_BASE, STORE_BASE_V2} from "./minecraft.service.js";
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
        return response.data;
    } catch (err) {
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
    if (response?.result == null) throw badGateway("Missing gifting result");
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
    return gamertag ? {...result, gamertag, targetId} : result;
}

export async function getGiftBalance(tokens) {
    const result = await entitlements(tokens, "currencies/virtual/balances", {CurrencyTypes: ["Minecoin"]});
    const balances = result.virtualCurrencyBalances;
    const balance = Array.isArray(balances) && balances.find(entry => entry?.type === "Minecoin");
    if (!Number.isSafeInteger(balance?.amount) || balance.amount < 0) throw badGateway("Invalid Minecoin balance");
    return balance;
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
    const detail = page?.result?.layout?.[0]?.rows?.[1]?.components?.[0]?.item;
    if ((item?.ItemId != null && String(item.ItemId).toLowerCase() !== offerId) ||
        (detail?.itemId != null && String(detail.itemId).toLowerCase() !== offerId) ||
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
    for (const window of ["daily", "monthly"]) {
        const limit = sender.rateLimit?.[window];
        if (!limit) continue;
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
        if (!Array.isArray(transaction.transactionIds) || !transaction.transactionIds.length) {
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
    const {payload, sessionId} = buildMarketplaceMessagingPayload(options, true);
    const response = await request(`${MESSAGING_BASE}/session/refresh`, {
        Authorization: mcToken,
        "session-id": sessionId,
        "accept-language": env.ACCEPT_LANGUAGE
    }, payload);
    const result = response?.result;
    if (!result || typeof result !== "object") throw badGateway("Invalid gift inbox");
    const messages = result.messages ?? result.inbox?.messages ?? result.messageList;
    const gifts = Array.isArray(messages) ? messages.filter(message => message?.giftId) : undefined;
    return {sessionId, gifts, data: result};
}

export function getGiftStatus(tokens, {giftId}) {
    return entitlements(tokens, "gift/status", undefined, {giftId});
}

export async function acceptGift(tokens, {giftId}) {
    const result = await entitlements(tokens, "gift/accept", {giftId});
    if (typeof result.accepted !== "boolean") throw badGateway("Invalid gift acceptance result. Check gift status");
    return result;
}
