import {badGateway, badRequest, HttpError, tooManyRequests} from "../utils/httpError.js";
import {cached} from "../utils/cache.js";
import {tokenFingerprint} from "../utils/tokenBinding.js";
import {requestMarketplace, SAFETY_BASE, STORE_BASE} from "../utils/marketplaceHttp.js";
import {ENTITLEMENTS_BASE, getMCInventory} from "./minecraft.service.js";
import {getPlayFabItemRating} from "./playfab.service.js";

const RATING_CONCURRENCY = 3;
const activeScans = new Set();
const offerId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function isOwnedItem(item) {
    return item?.type === "Item" && item.ownership === "Purchased" &&
        Number.isSafeInteger(item.amount) && item.amount > 0 && Array.isArray(item.offerIds);
}

async function requireOwnedItem(mcToken, itemId) {
    const inventory = await getMCInventory(mcToken);
    const owned = inventory.some(item => isOwnedItem(item) &&
        item.offerIds.some(id => typeof id === "string" && id.toLowerCase() === itemId));
    if (!owned) throw new HttpError(422, "Marketplace item is not owned", undefined, "ITEM_NOT_OWNED");
}

async function ownedItemIds(mcToken) {
    const inventory = await getMCInventory(mcToken);
    const ids = new Set();
    for (const item of inventory) {
        if (!isOwnedItem(item)) continue;
        for (const id of item.offerIds) {
            if (typeof id === "string" && offerId.test(id) && id !== "00000000-0000-0000-0000-000000000000") {
                ids.add(id.toLowerCase());
            }
        }
    }
    return [...ids].sort();
}

async function readRatingPage(master, ids, {cursor, limit}, signal) {
    const remaining = cursor ? ids.filter(id => id > cursor) : ids;
    const page = remaining.slice(0, limit);
    const ratings = [];
    const unavailableItemIds = [];
    const failedItemIds = [];
    let firstError;
    let checked = 0;
    let processed = 0;
    let retryAfter = null;
    const deadline = Date.now() + 15000;
    while (processed < page.length) {
        signal?.throwIfAborted();
        const batch = page.slice(processed, processed + RATING_CONCURRENCY);
        const results = await Promise.allSettled(batch.map(id => getPlayFabItemRating(master, id, signal)));
        signal?.throwIfAborted();
        for (const result of results) {
            const id = page[processed];
            if (result.status === "fulfilled") {
                if (result.value.rating !== null) ratings.push(result.value);
                checked++;
            } else {
                const err = result.reason;
                if (err.status === 429 && processed) {
                    const seconds = err.details?.retryAfter;
                    retryAfter = Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60;
                    break;
                }
                if (err.status === 404) {
                    unavailableItemIds.push(id);
                } else {
                    if (err.status !== 400 && err.status !== 502) throw err;
                    firstError ??= err;
                    failedItemIds.push(id);
                }
            }
            processed++;
        }
        if (retryAfter || Date.now() >= deadline) break;
    }
    if (firstError && failedItemIds.length === processed && !retryAfter) throw firstError;
    const nextCursor = processed < remaining.length ? page[processed - 1] : null;
    return {
        ratings, count: ratings.length, checked, unavailableItemIds, failedItemIds,
        totalItems: ids.length, nextCursor, retryAfter
    };
}

export async function getItemRatings(mcToken, master, options, signal) {
    const key = tokenFingerprint(master);
    if (activeScans.has(key)) throw tooManyRequests("Marketplace rating scan already in progress");
    activeScans.add(key);
    try {
        const ids = await cached(["ratingItems", tokenFingerprint(mcToken)], () => ownedItemIds(mcToken), 60000, {
            refresh: !options.cursor
        });
        return await readRatingPage(master, ids, options, signal);
    } finally {
        activeScans.delete(key);
    }
}

async function validateFeedback(mcToken, text) {
    if (!text.isWellFormed()) throw badRequest("Invalid feedback text");
    const headers = {Authorization: mcToken};
    const config = await requestMarketplace(`${STORE_BASE}/session/config`, undefined, headers, "Failed to get Marketplace configuration");
    const result = config.data?.result;
    if (!result || typeof result !== "object" || Array.isArray(result)) throw badGateway("Invalid Marketplace configuration");
    const limit = result.feedbackCharacterLimit === undefined ? 500 : result.feedbackCharacterLimit;
    if (!Number.isSafeInteger(limit) || limit < 1) throw badGateway("Invalid feedback character limit");
    if (Array.from(text).length > limit) throw badRequest(`Feedback must not exceed ${limit} characters`);

    const response = await requestMarketplace(`${SAFETY_BASE}/scan/text/client`, {
        text, textType: "marketplacefeedback"
    }, headers, "Failed to validate Marketplace feedback");
    const valid = response.data?.result?.isValidText;
    if (typeof valid !== "boolean") throw badGateway("Invalid Marketplace text validation response");
    if (!valid) throw new HttpError(422, "Marketplace feedback rejected", undefined, "FEEDBACK_REJECTED");
}

async function submit(mcToken, path, body) {
    const response = await requestMarketplace(`${ENTITLEMENTS_BASE}/${path}`, body, {
        Authorization: mcToken
    }, "Marketplace submission failed", {allowEmptyResponse: true});
    if (response.status !== 200) throw badGateway("Unexpected Marketplace submission status");
}

export async function submitItemRating(mcToken, {itemId, rating}) {
    await requireOwnedItem(mcToken, itemId);
    await submit(mcToken, "catalog/reviewitem", {ItemId: itemId, Rating: rating});
    return {itemId, rating, submitted: true};
}

export async function submitItemFeedback(mcToken, {itemId, feedbackText}) {
    await requireOwnedItem(mcToken, itemId);
    await validateFeedback(mcToken, feedbackText);
    await submit(mcToken, "feedback", {itemId, feedbackText});
    return {itemId, submitted: true};
}

export async function submitCreatorFeedback(mcToken, {creatorId, feedback}) {
    await validateFeedback(mcToken, feedback);
    await submit(mcToken, `feedback/creator/${encodeURIComponent(creatorId)}/feedback`, {feedback});
    return {creatorId, submitted: true};
}
