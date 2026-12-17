const text = {type: "string"};
const id = {...text, minLength: 1};
const identifier = {...id, maxLength: 4096, pattern: "\\S"};
const flag = {type: "boolean"};
const confirm = {...flag, enum: [true]};
const count = {type: "integer", minimum: 0};
const sessionId = {...id, maxLength: 256, pattern: "^[!-~]+$"};
const continuationToken = {...text, maxLength: 65536, description: "Global token from the messaging session or the last event response."};
const pageToken = {...text, maxLength: 65536, description: "Continuation token for this category only."};
const session = {sessionId, continuationToken, sessionContext: text};
const start = {...session, previousSessionId: id};
const category = {
    ...id, maxLength: 64, pattern: "^[A-Za-z0-9][A-Za-z0-9_ -]*$",
    description: "Category type from categoryInfo.type, such as news, realms, invites, marketplacepass, feedback or gifts."
};
const buttonId = {...identifier, description: "ID of a button on the selected message."};
const sentimentSubmittedOption = {...identifier, description: "Option ID from the selected feedback message.", example: "sentimentOptionOne"};
const invitationId = {...id, maxLength: 256, pattern: "^[a-zA-Z0-9_-]+$"};
const userToken = {
    in: "header", name: "x-xbl-user-token", required: true, schema: id,
    description: "Xbox user token (xblToken) from the same login."
};
const headers = [
    {in: "header", name: "x-mc-token", required: true, schema: id, description: "Full MCToken value from the same login."},
    {in: "header", name: "x-mc-session-id", required: false, schema: sessionId, description: "Overrides the Session-Id header."},
    {in: "header", name: "Session-Id", required: false, schema: sessionId}
];

function record(properties, required = []) {
    return {type: "object", properties, ...(required.length ? {required} : {})};
}

function body(properties, required) {
    return {...record(properties, required), additionalProperties: false};
}

function list(items) {
    return {type: "array", items};
}

const settings = {showMessageBadges: flag, showInvitationBadges: flag};
const inboxSettings = body(settings, Object.keys(settings));
const invites = list(record({invitationId: id, status: text}, ["invitationId"]));
const date = {oneOf: [text, {type: "number"}]};
const messageFields = {
    id, instanceId: id, reportId: text, inboxCategory: text, template: text, status: text, isControl: flag,
    sender: text, senderId: text, dateReceived: date, expirationDate: {oneOf: [{...text, nullable: true}, {type: "number"}]},
    messageText: record({header: text, body: text}), giftId: text,
    buttons: {oneOf: [list(record({id})), {type: "object", additionalProperties: record({text})}]},
    messageItemList: list(record({button: record({id})})), invitationId, invType: count, invStatus: {type: "integer"}
};
const message = record({
    ...messageFields,
    read: flag, expired: flag, expiryDaysLeft: {type: "number", minimum: 0, nullable: true},
    section: {...text, enum: ["recent", "history", "sentiment"]}, canDelete: flag,
    options: list(record({id, text}, ["id", "text"]))
}, ["inboxCategory", "read", "expired", "expiryDaysLeft", "section", "canDelete"]);
const counts = {totalNumberOfMessages: count, totalNumberOfUnreadMessages: count};
const rawMessages = list(record(messageFields));
const inboxVersion = {type: "integer"};
const rawInbox = record({
    result: record({
        id: sessionId, continuationToken: {...continuationToken, nullable: true}, inboxVersion,
        inboxSettings: record(settings), messages: rawMessages,
        inboxSummary: record({
            ...counts, categories: list(record({
                ...counts, categoryInfo: record({type: category, name: text, image: record({url: text}), canDeleteMessages: flag}),
                continuationToken: {...pageToken, nullable: true}, messages: rawMessages
            }))
        })
    })
}, ["result"]);
const inbox = record({
    sessionId, continuationToken: {...continuationToken, nullable: true}, inboxVersion,
    inboxSettings: record(settings, Object.keys(settings)), complete: flag, invites,
    categories: list(record({
        type: category, name: text, imageUrl: {...text, nullable: true}, canDeleteMessages: flag, ...counts,
        continuationToken: {...pageToken, nullable: true}, complete: flag, messages: list(message)
    }, ["type", "name", "imageUrl", "messages", "complete", "canDeleteMessages", "continuationToken", ...Object.keys(counts)]))
}, ["sessionId", "continuationToken", "inboxSettings", "categories", "complete"]);
const eventResult = record({result: record({continuationToken: {...continuationToken, nullable: true}})});
const target = {id: identifier, instanceId: identifier, category};
const eventTarget = {instanceId: identifier, reportId: identifier};

function eventSchemas(context) {
    const common = {...context, eventDateTime: {...text, format: "date-time"}};
    function variant(types, fields) {
        return body({...common, eventType: {...text, enum: types}, ...fields}, ["eventType", ...Object.keys(fields)]);
    }
    return [
        variant(["Impression", "ControlImpression", "Dismiss", "Delete"], eventTarget),
        variant(["Click"], {...eventTarget, buttonId}),
        variant(["Submit"], {...eventTarget, sentimentSubmittedOption}),
        variant(["SettingsUpdate"], {inboxSettings}),
        variant(["ReadAll", "DeleteAllRead"], {confirm})
    ];
}

const event = {
    oneOf: [
        ...eventSchemas(session),
        body({...session, events: {...list({oneOf: eventSchemas({sessionId})}), minItems: 1}}, ["events"])
    ]
};

function operation(summary, schema, response = eventResult, description, parameters = headers) {
    const content = schema => ({"application/json": {schema}});
    const error = description => ({description, content: content({$ref: "#/components/schemas/ErrorResponse"})});
    const success = {description: "Successful operation", content: content(response)};
    if (parameters.some(header => header.name === "x-mc-token")) success.headers = {"Session-Id": {schema: sessionId}};
    return {post: {
        tags: ["Messaging"],
        summary,
        ...(description ? {description} : {}),
        parameters,
        requestBody: {required: Boolean(schema.required || schema.oneOf || schema.anyOf), content: content(schema)},
        responses: {
            200: success,
            400: error("Invalid request or missing credentials"),
            401: error("Missing or invalid bearer JWT or expired credentials"),
            403: error("Credentials do not match the session or access was denied"),
            404: error("Message or invitation not found"),
            409: error("Action unavailable in the current state"),
            429: error("Rate limit exceeded"),
            502: error("Invalid or failed upstream response")
        }
    }};
}

function inviteAction(summary, action, description) {
    const result = record({invitationId, action: {...text, enum: [action]}, status: {type: "integer"}}, ["invitationId", "action", "status"]);
    return operation(summary, body({invitationId, confirm}, ["invitationId", "confirm"]), result, description, [userToken]);
}

export const messagingPaths = {
    "/messaging/inbox": operation("Get the Minecraft inbox", body({
        ...start, category, allPages: {...flag, default: true}, includeInvites: {...flag, default: false}
    }), inbox, "Check complete and each category's continuationToken for remaining pages. To include Realms invitations, omit category or select invites.",
        [...headers, {...userToken, required: false, description: "Required when includeInvites is true. Supply xblToken from the same login."}]),
    "/messaging/inbox/start": operation("Start or resume a Marketplace inbox session", body(start), rawInbox,
        "Reuse result.id as the sessionId and result.continuationToken as the global token for refresh and events."),
    "/messaging/session/start": operation("Start messaging session (alias)", body(start), rawInbox),
    "/messaging/inbox/refresh": operation("Refresh a Minecraft messaging session", body(session), rawInbox),
    "/messaging/inbox/retrieve": operation("Get a page of messages in a category",
        body({category, sessionId, continuationToken: pageToken}, ["category"]),
        record({result: record({continuationToken: {...pageToken, nullable: true}, messages: rawMessages})}, ["result"]),
        "Use result.continuationToken only for the next page of the requested category."),
    "/messaging/inbox/player-safety": operation("Get incoming player safety messages", body({sessionId}), rawInbox),
    "/messaging/inbox/message": operation("Get a message without marking it as read",
        {...body(target), anyOf: [{required: ["instanceId"]}, {required: ["id"]}]},
        record({sessionId, continuationToken: {...continuationToken, nullable: true}, message}, ["sessionId", "continuationToken", "message"]),
        "Provide id, instanceId or both. Returns the newest matching message."),
    "/messaging/inbox/read": operation("Mark one message as read", body(target, ["instanceId"]), {
        anyOf: [eventResult, record({sessionId, message, changed: {...flag, enum: [false]}}, ["sessionId", "message", "changed"])]
    }, "Returns changed set to false if the message was already read."),
    "/messaging/inbox/delete": operation("Delete one message", body({...target, confirm}, ["instanceId", "confirm"])),
    "/messaging/inbox/click": operation("Report a message button click", body({...target, buttonId}, ["instanceId", "buttonId"])),
    "/messaging/inbox/submit": operation("Submit a feedback option",
        body({...target, sentimentSubmittedOption}, ["instanceId", "sentimentSubmittedOption"])),
    "/messaging/inbox/settings": operation("Change inbox badge settings", body({...session, inboxSettings}, ["inboxSettings"])),
    "/messaging/inbox/read-all": operation("Mark all messages as read", body({...session, confirm}, ["confirm"])),
    "/messaging/inbox/delete-all-read": operation("Delete all eligible read messages", body({...session, confirm}, ["confirm"])),
    "/messaging/inbox/event": operation("Send a messaging event or batch", event, eventResult,
        "Provide a single event or an events array. ReadAll and DeleteAllRead require confirm set to true on each event."),
    "/messaging/inbox/invites": operation("List Realms invitations", body({pendingOnly: {...flag, default: false}}),
        record({invites}, ["invites"]), "Returns all invitations by default.", [userToken]),
    "/messaging/inbox/invites/accept": inviteAction("Accept a Realms invitation", "accept"),
    "/messaging/inbox/invites/reject": inviteAction("Reject a Realms invitation", "reject"),
    "/messaging/inbox/invites/delete": inviteAction("Delete a Realms invitation", "delete",
        "Only accepted, rejected and expired invitations can be deleted.")
};
