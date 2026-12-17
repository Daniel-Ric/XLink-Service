const uuid = {type: "string", format: "uuid"};
const offerId = {...uuid, description: "Published catalog ItemId"};
const targetId = {type: "string", pattern: "^[A-F0-9]{16}$", description: "Recipient Xbox Player ID"};
const entityToken = {type: "string", writeOnly: true, description: "PlayFab entityToken from the same login"};
const gamertag = {type: "string", minLength: 1, maxLength: 64, example: "Silver Howie"};
const entityHeader = {in: "header", name: "x-entity-token", schema: {type: "string"}, required: true};
const purchase = {offerId, gamertag, targetId, entityToken};
const confirm = {type: "boolean", enum: [true]};
const confirmation = {
    ...purchase,
    quoteId: uuid,
    amount: {type: "integer", minimum: 1, description: "Exact quoted Minecoin price"},
    confirm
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
            404: {description: "Gamertag or Minecraft player not found"},
            409: {description: "Quote unavailable, mismatched or stale"},
            429: {description: "Rate limit exceeded"},
            502: {description: "Upstream failure. Never retry a purchase automatically."}
        }
    };
    if (method === "get") {
        for (const [name, schema] of Object.entries(fields)) {
            parameters.push({in: "query", name, required: !fields.targetId || name === "offerId", schema});
        }
        if (fields.targetId) {
            operation.description = "Supply exactly one of gamertag or targetId. Gamertag requires x-entity-token.";
            parameters.push({...entityHeader, required: false, description: "Required for gamertag lookup"});
        }
    } else {
        const schema = {type: "object", properties: fields, additionalProperties: false};
        if (!optional) schema.required = Object.keys(fields).filter(key => key !== "gamertag" && key !== "targetId");
        if (fields.targetId) schema.oneOf = [{required: ["gamertag"]}, {required: ["targetId"]}];
        operation.requestBody = {required: !optional, content: {"application/json": {schema}}};
    }
    return {[method]: operation};
}

const inbox = operation("post", "Refresh gift inbox", {sessionId: uuid, continuationToken: {type: "string", maxLength: 65536}}, false,
    "Session ID, gift messages from all returned categories and original inbox data", true);
inbox.post.parameters.push(
    {in: "header", name: "x-mc-session-id", required: false, schema: {type: "string"}, description: "Overrides Session-Id"},
    {in: "header", name: "Session-Id", required: false, schema: {type: "string"}}
);
inbox.post.responses[200].headers = {"Session-Id": {schema: {type: "string"}}};
inbox.post.responses[200].content = {"application/json": {schema: {
    type: "object",
    required: ["sessionId", "gifts", "data"],
    properties: {
        sessionId: {type: "string"},
        gifts: {type: "array", items: {type: "object", required: ["giftId"], properties: {giftId: {type: "string"}}}},
        data: {type: "object"}
    }
}}};

const decline = operation("post", "Decline a received gift", {giftId: uuid, confirm}, false, "Gift decline result");
decline.post.responses[200].content = {"application/json": {schema: {
    type: "object",
    required: ["declined"],
    properties: {declined: {type: "boolean"}}
}}};

export const giftingPaths = {
    "/lookup/player-id": {
        get: {
            ...operation("get", "Resolve a gamertag to a Minecraft player", {gamertag}, true, "Gamertag, XUID and targetId").get,
            tags: ["Lookup"],
            parameters: [
                {in: "header", name: "x-xbl-token", required: true, schema: {type: "string"}},
                entityHeader,
                {in: "query", name: "gamertag", required: true, schema: gamertag}
            ]
        }
    },
    "/gifting/eligibility/sender": operation("get", "Check sender and quota", {offerId}, true, "Eligibility and rateLimit"),
    "/gifting/eligibility/receiver": operation("get", "Check recipient", {offerId, gamertag, targetId}, true, "Eligibility and optional displayString"),
    "/gifting/balance": operation("get", "Read Minecoin balance", {}, true, "Minecoin type and amount"),
    "/gifting/offer": operation("post", "Inspect gift offer", {offerId, entityToken}, false, "Price, purchasable and isGiftable"),
    "/gifting/prepare": operation("post", "Check gift without spending Minecoins", purchase, true,
        "Eligibility, reasons, offer, balance and both checks. Eligible gifts include a single-use quoteId valid for 60 seconds."),
    "/gifting/send": operation("post", "Confirm a final Minecoin gift purchase", confirmation, true,
        "Transaction IDs and gift status. Only the recipient can retrieve the giftId."),
    "/gifting/inbox": inbox,
    "/gifting/status": operation("get", "Read received gift status", {giftId: uuid}, false, "Current gift status"),
    "/gifting/accept": operation("post", "Accept a received gift", {giftId: uuid}, false, "Acceptance and itemsAccepted count"),
    "/gifting/decline": decline
};
