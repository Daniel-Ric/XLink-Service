const text = {type: "string"};
const optionalText = {...text, nullable: true};
const records = {type: "array", items: {type: "object", additionalProperties: true}};
const sessionTicket = {...text, minLength: 1, writeOnly: true, description: "PlayFab SessionTicket bound to the bearer session."};
function record(properties) {
    return {type: "object", required: Object.keys(properties), properties};
}

const entity = record({Type: text, Id: text});
const entityType = {...text, enum: ["master_player_account", "title_player_account"], default: "master_player_account"};

const flag = {type: "boolean", default: false};
export const profileOverviewRequest = {
    type: "object",
    properties: {
        sessionTicket,
        entityType,
        playFabId: text,
        includeReceipt: flag
    }
};

function responses(description, schema) {
    return {
        200: {description, content: {"application/json": {schema}}},
        400: {description: "Missing credentials or invalid request fields"},
        401: {description: "Missing or invalid bearer JWT"},
        403: {description: "Credentials do not belong to this session or access was denied"},
        429: {description: "Upstream rate limit exceeded"},
        502: {description: "Invalid or failed upstream response"}
    };
}

export const profileActivityPaths = {};

export function applyInventoryContracts(spec) {
    for (const path of ["/inventory/playfab", "/inventory/playfab/test"]) {
        const operation = spec.paths[path].post;
        const fields = operation.requestBody.content["application/json"].schema.properties;
        fields.count.maximum = 50;
        fields.continuationToken = {...text, maxLength: 65536};
        if (path === "/inventory/playfab") {
            operation.description = "Reads the signed-in player's inventory. Defaults to the master account. Reuse the same collection and entity when paging.";
            fields.entityType = entityType;
            fields.playFabId.description = "Optional ID of the signed-in master account. Omit for title_player_account.";
        }
        operation.responses = responses("Inventory page", record({entity, items: records, continuationToken: optionalText}));
    }
    const token = spec.paths["/minecraft/token"].post;
    token.responses = responses("Keep the replacement JWT and Minecraft token together.", record({mcToken: text, jwt: text, expiresIn: text}));
}
