const text = {type: "string"};
const optionalText = {...text, nullable: true};
const records = {type: "array", items: {type: "object", additionalProperties: true}};
const sessionTicket = {...text, minLength: 1, writeOnly: true, description: "PlayFab SessionTicket bound to the bearer session."};
const mcToken = {
    in: "header", name: "x-mc-token", required: true, schema: text,
    description: "Minecraft token bound to the bearer session."
};

function record(properties) {
    return {type: "object", required: Object.keys(properties), properties};
}

const subscription = record({
    id: optionalText, sku: optionalText, expirationDate: optionalText, friendlyId: optionalText, marketplace: optionalText,
    sources: {type: "array", items: {...text, enum: ["platform", "global"]}, minItems: 1, uniqueItems: true}
});
const subscriptionList = {
    type: "array", items: subscription, nullable: true,
    description: "Null when the service omitted this list. An empty array means it returned no entries."
};
const subscriptions = record({
    products: {
        type: "array", items: record({
            type: {...text, description: "Original Minecraft product key."},
            name: {...text, description: "Display name or original key for unknown products."},
            active: subscriptionList, expired: subscriptionList
        })
    }
});
const reportStatus = record({hasReachedWarningThreshold: {type: "boolean"}});
const entity = record({Type: text, Id: text});
const entityType = {...text, enum: ["master_player_account", "title_player_account"], default: "master_player_account"};
const profileVersion = {type: "integer", description: "VersionNumber of the default PlayFab entity profile."};
const loginCount = {
    type: "integer", minimum: 0, nullable: true,
    description: "Null unless PlayFab returns an explicit, valid LoginCount statistic."
};
const transactionPage = {
    entity, collectionId: text, transactions: records,
    pageCount: {type: "integer", minimum: 0, description: "Length of the returned transactions array in either mode."},
    continuationToken: {...optionalText, description: "Token for the next page. Null after a scan or on the last page."}
};
const transactionCount = {
    type: "integer", minimum: 0,
    description: "Unique transaction IDs visible to this entity and collection across all windows. PlayFab may omit older events."
};
const dateTime = {...text, format: "date-time"};
const pagesFetched = {type: "integer", minimum: 1};
const transactionHistory = record({
    ...transactionPage,
    totalCount: transactionCount,
    since: dateTime, until: dateTime,
    startSource: {
        ...text, enum: ["AccountInfo.Created", "AccountInfo.TitleInfo.Created", "AccountInfo.TitleInfo.FirstLogin"],
        description: "First valid date in the listed order. Title dates can be later than account creation."
    },
    pagesFetched, duplicatesRemoved: {type: "integer", minimum: 0},
    windows: {
        type: "array", minItems: 1, items: record({
            since: dateTime, until: dateTime, pagesFetched,
            uniqueCount: {type: "integer", minimum: 0, description: "Transaction IDs first encountered in this window."}
        })
    }
});

const flag = {type: "boolean", default: false};
export const profileOverviewRequest = {
    type: "object",
    description: "Subscriptions and report status require a bound x-mc-token or sessionTicket. Profile version, statistics and transactions require a bound sessionTicket. When requesting activity, any supplied Minecraft token must match the session.",
    properties: {
        sessionTicket,
        entityType,
        playFabId: {...text, description: "Omit when requesting profile version or transactions."},
        includeReceipt: flag,
        includeSubscriptions: {...flag, description: "Include minecraft.subscriptions exclusively from Minecraft Entitlements."},
        includeReportStatus: {...flag, description: "Include minecraft.reportStatus."},
        includeProfileVersion: {...flag, description: "Include the title profile version and its entity."},
        includeStatistics: {...flag, description: "Include playfab.statistics and playfab.loginCount."},
        includeTransactions: {...flag, description: "Scan all available history for the default collection. Include playfab.transactionHistory and playfab.transactionCount."}
    }
};

const overview = {
    type: "object",
    description: "Requested activity fields are null on upstream failure. The errors object maps each failed request flag to its HTTP status.",
    properties: {
        user: {type: "object"}, profile: {type: "object"}, stats: {type: "object"}, topCreators: records,
        minecraft: {
            type: "object", properties: {
                requested: {type: "boolean"}, mcToken: {type: "boolean"}, entitlementsCount: {type: "integer"},
                entitlements: records, subscriptions: {...subscriptions, nullable: true}, reportStatus: {...reportStatus, nullable: true}
            }
        },
        playfab: {
            type: "object", nullable: true, properties: {
                entity, itemsCount: {type: "integer"}, items: records, continuationToken: optionalText,
                profileVersionEntity: {...entity, nullable: true},
                profileVersion: {...profileVersion, nullable: true}, statistics: {...records, nullable: true},
                loginCount, transactionCount: {...transactionCount, nullable: true},
                transactionHistory: {...transactionHistory, nullable: true}
            }
        },
        errors: {type: "object", additionalProperties: {type: "integer"}, example: {includeStatistics: 502}}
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

function playFabRequest(fields = {}, constraints = {}) {
    const schema = {type: "object", required: ["sessionTicket"], properties: {sessionTicket, ...fields}, additionalProperties: false, ...constraints};
    return {required: true, content: {"application/json": {schema}}};
}

export const profileActivityPaths = {
    "/inventory/minecraft/subscriptions": {
        get: {
            summary: "List active and expired Minecraft subscriptions", tags: ["Inventory"], parameters: [mcToken],
            responses: responses("Entitlements subscription state by product. The available history may be incomplete.", subscriptions)
        }
    },
    "/minecraft/report/counter": {
        get: {
            summary: "Read the Minecraft reporting warning status", tags: ["Minecraft"], parameters: [mcToken],
            responses: responses("Minecraft Safety returns a warning flag. This endpoint exposes no report totals or dates.", reportStatus)
        }
    },
    "/playfab/profile/version": {
        post: {
            summary: "Read the default PlayFab entity profile version", tags: ["PlayFab"], security: [{BearerAuth: []}],
            requestBody: playFabRequest(),
            responses: responses("Entity and profile version from Profile/GetProfile.", record({entity, profileVersion}))
        }
    },
    "/playfab/statistics": {
        post: {
            summary: "Read the signed-in player's PlayFab statistics", tags: ["PlayFab"], security: [{BearerAuth: []}],
            requestBody: playFabRequest(),
            responses: responses("Statistics from Client/GetPlayerStatistics.", record({statistics: records, loginCount}))
        }
    },
    "/inventory/playfab/transactions": {
        post: {
            summary: "Read all available PlayFab inventory transactions or one page", tags: ["Inventory"], security: [{BearerAuth: []}],
            description: "By default xLink scans six-month windows from account creation to a fixed cutoff and deduplicates TransactionId across pages and windows. Use all=false or supply count, since or continuationToken for a single page.",
            requestBody: playFabRequest({
                entityType, collectionId: {...text, default: "default"},
                all: {type: "boolean", description: "True for an automatic scan. Incompatible with count, since, until and continuationToken. False requests a single page."},
                count: {type: "integer", minimum: 1, maximum: 50, description: "Page size, defaults to 50 in single-page mode."},
                since: {...dateTime, description: "Inclusive ISO 8601 start time with time zone."},
                until: {...dateTime, description: "Inclusive end time with time zone. Requires since and a window of at most six months."},
                continuationToken: {...text, maxLength: 65536, description: "Token from the previous page. Keep entityType, collectionId, count and the window unchanged."}
            }, {
                example: {sessionTicket: "<PLAYFAB_SESSION_TICKET>", all: true},
                allOf: [
                    {not: {required: ["until"], not: {required: ["since"]}}},
                    {not: {
                        required: ["all"], properties: {all: {type: "boolean", enum: [true]}},
                        anyOf: ["count", "since", "until", "continuationToken"].map(key => ({required: [key]}))
                    }}
                ]
            }),
            responses: responses("An automatic scan includes totalCount and window metadata. A single page includes only the common fields and defaults to the last six months.", {
                ...transactionHistory, required: Object.keys(transactionPage)
            })
        }
    },
    "/profile/overview": {post: {responses: responses("Aggregated overview for the current user", overview)}}
};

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
