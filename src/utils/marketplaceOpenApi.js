const itemId = {type: "string", format: "uuid", description: "Owned Marketplace catalog item ID"};
const creatorId = {
    type: "string",
    pattern: "^master_player_account![A-F0-9]{1,16}$",
    description: "Store creator page identifier with the CreatorPage_ prefix removed. Keep master_player_account! and the PlayFab entity ID."
};
const rating = {type: "integer", minimum: 1, maximum: 5};
const text = {type: "string", minLength: 1, writeOnly: true, description: "Private feedback subject to the Store character limit and Minecraft text validation."};

function schema(properties) {
    return {type: "object", properties, additionalProperties: false, required: Object.keys(properties)};
}

const catalogId = {type: "string", format: "uuid"};
const review = {
    itemId: catalogId, rating,
    reviewId: {type: "string", nullable: true},
    submitted: {type: "string", format: "date-time", nullable: true}
};
const page = schema({
    ratings: {type: "array", items: schema(review)},
    count: {type: "integer", minimum: 0, description: "Rated items on this page"},
    checked: {type: "integer", minimum: 0, description: "Successful lookups including unrated items"},
    unavailableItemIds: {type: "array", items: catalogId, description: "Owned IDs that PlayFab could not find in the catalog"},
    failedItemIds: {type: "array", items: catalogId, description: "Retry these items individually"},
    totalItems: {type: "integer", minimum: 0, description: "Distinct eligible inventory IDs across all pages"},
    nextCursor: {...catalogId, nullable: true, description: "Continue even on empty pages until null"},
    retryAfter: {type: "integer", minimum: 1, nullable: true, description: "Seconds to wait before continuing after throttling"}
});

function readOperation(summary, parameters, response, errors = {}) {
    return {
        get: {
            summary,
            tags: ["Marketplace"],
            parameters: [
                {in: "header", name: "x-entity-token-master", required: true, schema: {type: "string"}},
                ...parameters
            ],
            responses: {
                200: {description: summary, content: {"application/json": {schema: response}}},
                400: {description: "Missing header or invalid request"},
                401: {description: "Missing or expired credentials"},
                403: {description: "Unbound token or access denied"},
                ...errors,
                429: {description: "Rate limit exceeded or scan already running", headers: {
                    "Retry-After": {description: "Seconds to wait if provided by PlayFab", schema: {type: "integer"}}
                }},
                502: {description: "Invalid upstream response or service unavailable"}
            }
        }
    };
}

function operation(summary, fields, result) {
    const request = schema({...fields, confirm: {type: "boolean", enum: [true]}});
    const response = schema({...result, submitted: {type: "boolean", enum: [true]}});
    return {
        post: {
            summary,
            tags: ["Marketplace"],
            parameters: [{in: "header", name: "x-mc-token", required: true, schema: {type: "string"}}],
            requestBody: {required: true, content: {"application/json": {schema: request}}},
            responses: {
                200: {description: "Submission accepted", content: {"application/json": {schema: response}}},
                400: {description: "Invalid fields, missing confirmation or text too long"},
                401: {description: "Missing or expired credentials"},
                403: {description: "Unbound token or access denied"},
                404: {description: "Item or creator not found"},
                409: {description: "Marketplace conflict"},
                422: {description: "Item not owned or feedback rejected"},
                429: {description: "Rate limit exceeded"},
                502: {description: "Upstream failure. Do not retry submissions automatically."}
            }
        }
    };
}

export const marketplacePaths = {
    "/marketplace/rating/{itemId}": readOperation("Get your current rating for one Marketplace item", [
        {in: "path", name: "itemId", required: true, schema: catalogId}
    ], schema({...review, rating: {...rating, nullable: true, description: "Null when PlayFab returns no review"}}), {
        404: {description: "Marketplace item not found in the PlayFab catalog"}
    }),
    "/marketplace/ratings": readOperation("List your ratings for a page of owned Marketplace items", [
        {in: "header", name: "x-mc-token", required: true, schema: {type: "string"}},
        {in: "query", name: "cursor", schema: catalogId, description: "Use nextCursor from the previous page"},
        {in: "query", name: "limit", schema: {type: "integer", minimum: 1, maximum: 50, default: 25}, description: "Maximum IDs to check"}
    ], page),
    "/marketplace/rating": operation("Set a star rating for an owned item", {itemId, rating}, {itemId, rating}),
    "/marketplace/feedback": operation("Send private feedback about an owned item", {itemId, feedbackText: text}, {itemId}),
    "/marketplace/feedback/creator": operation("Send private feedback to a creator", {creatorId, feedback: text}, {creatorId})
};
