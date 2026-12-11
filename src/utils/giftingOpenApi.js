const uuid = {type: "string", format: "uuid"};
const offerId = {...uuid, description: "Published catalog ItemId"};
const targetId = {type: "string", pattern: "^[A-F0-9]{16}$", description: "Recipient Xbox Player ID"};
const entityToken = {type: "string", writeOnly: true, description: "PlayFab entityToken from the same login"};
const purchase = {offerId, targetId, entityToken};
const confirmation = {
    ...purchase,
    quoteId: uuid,
    amount: {type: "integer", minimum: 1, description: "Exact quoted Minecoin price"},
    confirm: {type: "boolean", enum: [true]}
};

function operation(method, summary, fields, sender, description, optional = false) {
    const headers = sender ? ["x-mc-token", "x-xbl-token"] : ["x-mc-token"];
    const parameters = headers.map(name => ({in: "header", name, required: true, schema: {type: "string"}}));
    const operation = {
        summary,
        tags: ["Gifting"],
        parameters,
        responses: {
            200: {description},
            400: {description: "Invalid input or Marketplace rejection"},
            401: {description: "Missing or expired credentials"},
            403: {description: "Unbound credentials or access denied"},
            409: {description: "Quote unavailable, mismatched or stale"},
            429: {description: "Rate limit exceeded"},
            502: {description: "Upstream failure. Never retry a purchase automatically."}
        }
    };
    if (method === "get") {
        for (const [name, schema] of Object.entries(fields)) {
            parameters.push({in: "query", name, required: true, schema});
        }
    } else {
        const schema = {type: "object", properties: fields, additionalProperties: false};
        if (!optional) schema.required = Object.keys(fields);
        operation.requestBody = {required: !optional, content: {"application/json": {schema}}};
    }
    return {[method]: operation};
}

export const giftingPaths = {
    "/gifting/eligibility/sender": operation("get", "Check sender and quota", {offerId}, true, "Eligibility and rateLimit"),
    "/gifting/eligibility/receiver": operation("get", "Check recipient", {offerId, targetId}, true, "Eligibility and optional displayString"),
    "/gifting/balance": operation("get", "Read Minecoin balance", {}, true, "Minecoin type and amount"),
    "/gifting/offer": operation("post", "Inspect gift offer", {offerId, entityToken}, false, "Price, purchasable and isGiftable"),
    "/gifting/prepare": operation("post", "Check gift without spending Minecoins", purchase, true,
        "Eligibility, reasons, offer, balance and both checks. Eligible gifts include a single-use quoteId valid for 60 seconds."),
    "/gifting/send": operation("post", "Confirm a final Minecoin gift purchase", confirmation, true,
        "Transaction IDs and gift status. Only the recipient can retrieve the giftId."),
    "/gifting/inbox": operation("post", "Refresh gift inbox", {sessionId: uuid, continuationToken: {type: "string"}}, false,
        "Session ID, gift messages and original inbox data with continuationToken", true),
    "/gifting/status": operation("get", "Read received gift status", {giftId: uuid}, false, "Current gift status"),
    "/gifting/accept": operation("post", "Accept a received gift", {giftId: uuid}, false, "Acceptance and itemsAccepted count")
};
