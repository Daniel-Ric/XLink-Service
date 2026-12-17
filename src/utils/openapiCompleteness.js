const operations = [
    ["post", "/mpsd/activities", "MPSD", "Query multiplayer activities", 200],
    ["post", "/mpsd/join", "MPSD", "Join a multiplayer session", 200],
    ["get", "/mpsd/sessions", "MPSD", "List cached sessions owned by the authenticated user", 200],
    ["post", "/mpsd/sessions", "MPSD", "Create and publish a multiplayer session", 201],
    ["delete", "/mpsd/sessions/{scid}/{templateName}/{name}", "MPSD", "Leave a multiplayer session", 200],
    ["get", "/mpsd/sessions/{scid}/{templateName}/{name}", "MPSD", "Get a multiplayer session", 200],
    ["post", "/mpsd/sessions/{scid}/{templateName}/{name}/activity", "MPSD", "Publish session activity", 200],
    ["post", "/mpsd/sessions/{scid}/{templateName}/{name}/invite", "MPSD", "Invite a user to a session", 200],
    ["patch", "/mpsd/sessions/{scid}/{templateName}/{name}/members/{label}/properties", "MPSD", "Update member custom properties", 200],
    ["patch", "/mpsd/sessions/{scid}/{templateName}/{name}/properties", "MPSD", "Update session custom properties", 200],
    ["get", "/openapi.json", "Health", "Download the runtime OpenAPI document", 200, false],
    ["delete", "/people/{xuid}/follow", "People", "Unfollow a user", 200],
    ["put", "/people/{xuid}/follow", "People", "Follow a user", 200],
    ["delete", "/people/{xuid}/friend", "People", "Remove a friend", 200],
    ["put", "/people/{xuid}/friend", "People", "Add a friend", 200],
    ["post", "/people/batch", "People", "Get people in a batch", 200],
    ["get", "/people/following", "People", "List followed users", 200],
    ["get", "/people/recommendations", "People", "List people recommendations", 200],
    ["get", "/people/requests/incoming", "People", "List incoming friend requests", 200],
    ["get", "/people/requests/outgoing", "People", "List outgoing friend requests", 200],
    ["get", "/people/xuid/{xuid}", "People", "Get a person by XUID", 200],
    ["delete", "/presence/title", "Presence", "Remove the current title presence", 200],
    ["post", "/presence/title", "Presence", "Update current title presence", 200],
    ["get", "/presence/xuid/{xuid}", "Presence", "Get presence by XUID", 200],
    ["get", "/rta", "RTA", "List RTA connections owned by the authenticated user", 200],
    ["delete", "/rta/{id}", "RTA", "Close an RTA connection", 200],
    ["get", "/rta/{id}", "RTA", "Get an owned RTA connection", 200],
    ["get", "/rta/{id}/events", "RTA", "Read buffered RTA events", 200],
    ["post", "/rta/{id}/subscribe", "RTA", "Create an RTA subscription", 201],
    ["post", "/rta/{id}/unsubscribe", "RTA", "Remove an RTA subscription", 200],
    ["post", "/rta/connect", "RTA", "Open an authenticated RTA connection", 201],
    ["post", "/xsapi/device-token", "XSAPI", "Create an XAL device token", 200],
    ["post", "/xsapi/nsal/resolve", "XSAPI", "Resolve NSAL policy for an Xbox URL", 200],
    ["post", "/xsapi/proof-key", "XSAPI", "Create an Xbox proof key", 200],
    ["post", "/xsapi/request", "XSAPI", "Send a signed request to an allowed Xbox service host", 200],
    ["post", "/xsapi/session", "XSAPI", "Create a SISU/XAL token session", 200],
    ["post", "/xsapi/signature", "XSAPI", "Sign an Xbox service request", 200],
    ["post", "/xsapi/xsts", "XSAPI", "Authorize a signed XSTS token", 200]
];

function pathParameters(operationPath) {
    return [...operationPath.matchAll(/\{([^}]+)}/g)].map(match => ({
        in: "path",
        name: match[1],
        required: true,
        schema: {type: "string", minLength: 1}
    }));
}

const xboxHeader = {in: "header", name: "x-xbl-token", required: true, schema: {type: "string"}, description: "Xbox XSTS authorization token bound to the bearer session."};
const requestContracts = {
    "POST /mpsd/activities": {
        required: ["scid"],
        properties: {
            scid: {type: "string", format: "uuid"},
            xuids: {
                type: "array", maxItems: 100, description: "A nonempty list takes precedence over socialGroup.",
                items: {type: "string", pattern: "^[1-9][0-9]{0,19}$", description: "Positive unsigned 64-bit Xbox user ID."}
            },
            socialGroup: {type: "string", enum: ["people", "favorites"], default: "people"},
            include: {type: "string", pattern: "^[a-zA-Z]+(,[a-zA-Z]+)*$", default: "relatedInfo,customProperties"},
            proofKeyJwk: {type: "object", writeOnly: true}
        }
    },
    "POST /mpsd/join": {
        required: ["handleId"],
        properties: {
            handleId: {type: "string", format: "uuid"}, connectionId: {type: "string", format: "uuid"},
            subscriptionId: {type: "string", format: "uuid"}, customMemberProperties: {}, customMemberConstants: {},
            proofKeyJwk: {type: "object", writeOnly: true}
        }
    },
    "POST /mpsd/sessions": {
        required: ["scid", "templateName"],
        properties: {
            scid: {type: "string", format: "uuid"}, templateName: {type: "string", minLength: 1}, name: {type: "string"},
            customProperties: {}, customConstants: {}, customMemberProperties: {}, customMemberConstants: {},
            joinRestriction: {type: "string", default: "followed"}, readRestriction: {type: "string", default: "followed"},
            connectionId: {type: "string", format: "uuid"}, subscriptionId: {type: "string", format: "uuid"},
            writeActivity: {type: "boolean", default: true}, proofKeyJwk: {type: "object", writeOnly: true}
        }
    },
    "POST /mpsd/sessions/{scid}/{templateName}/{name}/invite": {
        required: ["xuid", "titleId"],
        properties: {
            xuid: {type: "string", pattern: "^[1-9][0-9]{0,19}$", description: "Positive unsigned 64-bit Xbox user ID."},
            titleId: {type: "string", pattern: "^[1-9][0-9]{0,9}$", description: "Positive unsigned 32-bit title ID."},
            contextString: {type: "string"}, context: {type: "string", maxLength: 256, description: "At most 256 characters after URI encoding."},
            proofKeyJwk: {type: "object", writeOnly: true}
        }
    },
    "PATCH /mpsd/sessions/{scid}/{templateName}/{name}/properties": {required: ["customProperties"], properties: {customProperties: {}}},
    "PATCH /mpsd/sessions/{scid}/{templateName}/{name}/members/{label}/properties": {required: ["customProperties"], properties: {customProperties: {}}},
    "POST /people/batch": {
        required: ["xuids"], additionalProperties: false,
        properties: {
            xuids: {
                type: "array", minItems: 1, maxItems: 100, uniqueItems: true,
                items: {type: "string", pattern: "^[1-9][0-9]{0,19}$", description: "Positive unsigned 64-bit Xbox user ID."}
            }
        }
    },
    "POST /presence/title": {
        anyOf: ["id", "titleId", "state", "placement", "activity"].map(key => ({required: [key]})),
        not: {required: ["id", "titleId"]},
        properties: {
            id: {type: "integer", minimum: 1, maximum: 4294967295},
            titleId: {type: "string", pattern: "^[1-9][0-9]{0,9}$", description: "Decimal alias for id. Supply only one."},
            state: {type: "string", enum: ["active", "inactive", "Active", "Inactive"], default: "active"},
            placement: {type: "string", enum: ["full", "snapped", "fill", "background"]},
            activity: {type: "object"},
            proofKeyJwk: {type: "object", writeOnly: true}
        }
    },
    "POST /rta/connect": {properties: {proofKeyJwk: {type: "object", writeOnly: true}}},
    "POST /rta/{id}/subscribe": {required: ["resourceUri"], properties: {resourceUri: {type: "string", format: "uri", pattern: "^https://", maxLength: 2048}}},
    "POST /rta/{id}/unsubscribe": {required: ["subscriptionId"], properties: {subscriptionId: {type: "integer", minimum: 0, maximum: 4294967295}}},
    "POST /xsapi/device-token": {
        properties: {
            proofKeyJwk: {type: "object", writeOnly: true}, deviceId: {type: "string"}, deviceType: {type: "string"},
            deviceVersion: {type: "string"}, userAgent: {type: "string"}, clientId: {type: "string"},
            titleId: {oneOf: [{type: "number"}, {type: "string"}]}, sandbox: {type: "string"}
        }
    },
    "POST /xsapi/session": {
        required: ["msAccessToken"],
        properties: {
            msAccessToken: {type: "string", writeOnly: true}, proofKeyJwk: {type: "object", writeOnly: true}, deviceToken: {type: "object", writeOnly: true},
            xstsRelyingParties: {type: "array", maxItems: 16, uniqueItems: true, items: {type: "string", format: "uri", maxLength: 512}},
            deviceType: {type: "string"}, deviceVersion: {type: "string"}, userAgent: {type: "string"},
            clientId: {type: "string"}, titleId: {oneOf: [{type: "number"}, {type: "string"}]}, sandbox: {type: "string"}
        }
    },
    "POST /xsapi/xsts": {
        required: ["proofKeyJwk", "relyingParty"],
        anyOf: [{required: ["deviceToken"]}, {required: ["titleToken"]}, {required: ["userToken"]}],
        properties: {
            proofKeyJwk: {type: "object", writeOnly: true}, relyingParty: {type: "string"},
            deviceToken: {type: "object", writeOnly: true}, titleToken: {type: "object", writeOnly: true}, userToken: {type: "object", writeOnly: true},
            optionalDisplayClaims: {type: "array", maxItems: 32, uniqueItems: true, items: {type: "string", maxLength: 128}},
            deviceType: {type: "string"}, deviceVersion: {type: "string"}, userAgent: {type: "string"},
            clientId: {type: "string"}, titleId: {oneOf: [{type: "number"}, {type: "string"}]}, sandbox: {type: "string"}
        }
    },
    "POST /xsapi/nsal/resolve": {
        required: ["url"],
        properties: {
            url: {type: "string", format: "uri"}, proofKeyJwk: {type: "object", writeOnly: true}, xboxliveToken: {type: "string", writeOnly: true},
            titleIds: {type: "array", maxItems: 16, uniqueItems: true, items: {type: "string", maxLength: 64}},
            titleData: {
                description: "Each title must have an EndPoints array and may include a SignaturePolicies array.",
                oneOf: [{type: "object", required: ["EndPoints"]}, {type: "array", items: {type: "object", required: ["EndPoints"]}}]
            }
        }
    },
    "POST /xsapi/signature": {
        required: ["url", "proofKeyJwk"],
        properties: {
            method: {type: "string", default: "GET"}, url: {type: "string", format: "uri"}, authorization: {type: "string", writeOnly: true},
            headers: {type: "object"}, body: {}, proofKeyJwk: {type: "object", writeOnly: true}, policy: {type: "object"}
        }
    },
    "POST /xsapi/request": {
        required: ["url"],
        properties: {
            method: {type: "string", enum: ["GET", "POST", "PUT", "PATCH", "DELETE"], default: "GET"},
            url: {type: "string", format: "uri", pattern: "^https://"}, headers: {type: "object"}, body: {},
            sign: {type: "boolean", default: true}, proofKeyJwk: {type: "object", writeOnly: true},
            contractVersion: {oneOf: [{type: "number"}, {type: "string"}]}, relyingParty: {type: "string"},
            deviceToken: {type: "object", writeOnly: true}, titleToken: {type: "object", writeOnly: true}, userToken: {type: "object", writeOnly: true},
            authorizationToken: {oneOf: [{type: "string"}, {type: "object"}], writeOnly: true}, xstsTokens: {type: "object", writeOnly: true}
        }
    }
};

function responseSchema(tag) {
    const names = {MPSD: "session", People: "people", Presence: "presence", RTA: "connection", XSAPI: "data", Health: "openapi"};
    return {type: "object", description: `Structured ${tag} response.`, additionalProperties: true, properties: {[names[tag] || "result"]: {description: "Primary operation result."}}};
}

export function addMissingOpenApiOperations(spec) {
    for (const [method, operationPath, tag, summary, successStatus, authenticated = true] of operations) {
        spec.paths[operationPath] ||= {};
        if (spec.paths[operationPath][method]) continue;
        const key = `${method.toUpperCase()} ${operationPath}`;
        const parameters = pathParameters(operationPath);
        const needsXbox = (operationPath.startsWith("/mpsd/") && key !== "GET /mpsd/sessions") ||
            operationPath.startsWith("/people/") || operationPath.startsWith("/presence/") || operationPath === "/rta/connect";
        if (needsXbox) parameters.push(xboxHeader);
        const contract = requestContracts[key];
        const acceptsBody = Boolean(contract) || (!['get', 'delete'].includes(method) && !operationPath.match(/^\/people\/\{xuid\}\/(follow|friend)$/));
        spec.paths[operationPath][method] = {
            summary,
            tags: [tag],
            security: authenticated ? [{BearerAuth: []}] : [],
            ...(parameters.length ? {parameters} : {}),
            ...(acceptsBody ? {
                requestBody: {
                    required: Boolean(contract?.required?.length || contract?.anyOf?.length),
                    content: {"application/json": {schema: {type: "object", additionalProperties: true, ...(contract || {})}}}
                }
            } : {}),
            responses: {
                [successStatus]: {
                    description: "Successful operation",
                    content: {"application/json": {schema: responseSchema(tag)}}
                },
                ...(authenticated ? {
                    401: {description: "Missing or invalid XLink bearer JWT", content: {"application/json": {schema: {$ref: "#/components/schemas/ErrorResponse"}}}},
                    403: {description: "Credential or resource is not bound to this XLink session", content: {"application/json": {schema: {$ref: "#/components/schemas/ErrorResponse"}}}}
                } : {}),
                400: {description: "Invalid request", content: {"application/json": {schema: {$ref: "#/components/schemas/ErrorResponse"}}}},
                502: {description: "Invalid or failed upstream response", content: {"application/json": {schema: {$ref: "#/components/schemas/ErrorResponse"}}}}
            }
        };
    }
    spec.paths["/auth/device"].get.security = [];
    spec.paths["/auth/callback"].post.security = [];
    spec.paths["/auth/refresh"].post.security = [];
    spec.paths["/mpsd/sessions"].post.responses[204] = {description: "No session document was created. No activity was published."};
    const achievements = spec.paths["/achievements/me"].get;
    achievements.description = "Read a page of achievements. Preserve filters when requesting the next page.";
    achievements.parameters.find(p => p.name === "titleId").description = "One or more comma-separated decimal title IDs.";
    achievements.parameters.push({name: "continuationToken", in: "query", schema: {type: "string", maxLength: 65536}});
    spec.paths["/achievements/summary"].get.description = "Aggregate progress for one Xbox title across all returned pages.";
    const presence = spec.paths["/presence/batch"].post.requestBody.content["application/json"].schema;
    Object.assign(presence.properties.xuids, {minItems: 1, maxItems: 1100, uniqueItems: true});
    const refresh = spec.paths?.["/minecraft/token/refresh"]?.post?.requestBody?.content?.["application/json"]?.schema;
    if (refresh?.properties) {
        refresh.properties.deviceId = {type: "string", pattern: "^[A-Fa-f0-9]{32}$"};
        refresh.properties.ageRange = {type: "string", enum: ["Unknown", "Child", "Teen", "Adult"], description: "Actual account age group"};
    }
    return spec;
}
