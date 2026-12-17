const text = {type: "string"};
const sessionTicket = {...text, minLength: 1, writeOnly: true, description: "PlayFab SessionTicket bound to the bearer session."};
function record(properties) {
    return {type: "object", required: Object.keys(properties), properties};
}

const flag = {type: "boolean", default: false};
export const profileOverviewRequest = {
    type: "object",
    properties: {
        sessionTicket,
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
    const token = spec.paths["/minecraft/token"].post;
    token.responses = responses("Keep the replacement JWT and Minecraft token together.", record({mcToken: text, jwt: text, expiresIn: text}));
}
