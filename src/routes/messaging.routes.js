import express from "express";
import Joi from "joi";

import {jwtMiddleware} from "../utils/jwt.js";
import {assertTokenBinding} from "../utils/tokenBinding.js";
import {asyncHandler} from "../utils/async.js";
import {badRequest} from "../utils/httpError.js";
import {
    bulkEvents,
    getPlayerSafetyMessages,
    messageEvents,
    refreshMarketplaceMessagingSession,
    retrieveMarketplaceMessages,
    sendMarketplaceMessageEvents,
    startMarketplaceMessagingSession
} from "../services/minecraft.service.js";
import {getInboxMessage, getMarketplaceInbox, updateInboxMessage} from "../services/inbox.service.js";
import inboxInvitesRoutes from "./inboxInvites.routes.js";

const router = express.Router();
const sessionId = Joi.string().pattern(/^[\x21-\x7e]{1,256}$/);
const eventDateTime = Joi.string().isoDate().strict().pattern(/T.*(?:Z|[+-]\d\d:\d\d)$/i);
const continuationToken = Joi.string().max(65536).allow("");
const category = Joi.string().trim().pattern(/^[A-Za-z0-9][A-Za-z0-9_ -]{0,63}$/);
const identifier = Joi.string().trim().max(4096);
const confirm = Joi.boolean().valid(true).strict().required();
const inboxSettings = Joi.object({
    showInvitationBadges: Joi.boolean().strict().required(),
    showMessageBadges: Joi.boolean().strict().required()
});
const session = {sessionId, continuationToken, sessionContext: Joi.string().allow("")};
const start = {...session, previousSessionId: Joi.string()};
const target = {id: identifier, instanceId: identifier.required(), category};
const eventFields = {
    sessionId,
    eventDateTime,
    eventType: Joi.string().valid(...messageEvents, ...bulkEvents, "SettingsUpdate").required(),
    instanceId: eventField(messageEvents, identifier),
    reportId: eventField(messageEvents, identifier),
    buttonId: eventField(["Click"], identifier),
    sentimentSubmittedOption: eventField(["Submit"], identifier),
    inboxSettings: eventField(["SettingsUpdate"], inboxSettings),
    confirm: eventField(bulkEvents, confirm)
};
const events = Joi.alternatives().try(
    Joi.object({...session, ...eventFields}),
    Joi.object({...session, events: Joi.array().items(Joi.object(eventFields)).min(1).required()})
);

function eventField(types, schema) {
    return Joi.when("eventType", {
        is: Joi.valid(...types).required(), then: schema.required(), otherwise: Joi.forbidden()
    });
}

function messagingHandler(action, fields) {
    const schema = Joi.isSchema(fields) ? fields : Joi.object(fields);
    return asyncHandler(async (req, res) => {
        const mcToken = req.headers["x-mc-token"];
        if (!mcToken) throw badRequest("Missing x-mc-token header");
        assertTokenBinding(req.user, "minecraft", mcToken);
        const {value, error} = schema.validate(req.body ?? {});
        if (error) throw badRequest(error.message);
        value.sessionHeaderId = req.headers["x-mc-session-id"] || req.headers["session-id"];
        const auth = {xblToken: req.headers["x-xbl-user-token"], user: req.user};
        const result = await action(mcToken, value, auth);
        if (result.sessionHeaderId) res.setHeader("Session-Id", result.sessionHeaderId);
        res.json(result.data);
    });
}

function messageAction(action, extra = {}) {
    return messagingHandler((token, options) => updateInboxMessage(token, options, action), {...target, ...extra});
}

function inboxEvent(eventType, fields) {
    return messagingHandler(async (token, options) => {
        if (!options.sessionId && !options.sessionHeaderId) {
            const started = await startMarketplaceMessagingSession(token, options);
            options.sessionId = started.sessionId;
            options.sessionHeaderId = started.sessionHeaderId;
            options.continuationToken = started.data.result.continuationToken;
        }
        return sendMarketplaceMessageEvents(token, {...options, eventType});
    }, {...session, ...fields});
}

router.use("/inbox", inboxInvitesRoutes);
router.use(jwtMiddleware);

router.post(["/inbox/start", "/session/start"], messagingHandler(startMarketplaceMessagingSession, start));
router.post("/inbox/refresh", messagingHandler(refreshMarketplaceMessagingSession, session));
router.post("/inbox/retrieve", messagingHandler(retrieveMarketplaceMessages, {
    sessionId, continuationToken, category: category.required()
}));
router.post("/inbox/player-safety", messagingHandler(getPlayerSafetyMessages, {sessionId}));
router.post("/inbox", messagingHandler(getMarketplaceInbox, {
    ...start,
    category,
    includeInvites: Joi.boolean().strict().default(false),
    allPages: Joi.boolean().strict().default(true)
}));
router.post("/inbox/message", messagingHandler(getInboxMessage, Joi.object({
    id: identifier, instanceId: identifier, category
}).or("id", "instanceId")));
router.post("/inbox/read", messageAction("Read"));
router.post("/inbox/delete", messageAction("Delete", {confirm}));
router.post("/inbox/click", messageAction("Click", {buttonId: identifier.required()}));
router.post("/inbox/submit", messageAction("Submit", {sentimentSubmittedOption: identifier.required()}));
router.post("/inbox/read-all", inboxEvent("ReadAll", {confirm}));
router.post("/inbox/delete-all-read", inboxEvent("DeleteAllRead", {confirm}));
router.post("/inbox/settings", inboxEvent("SettingsUpdate", {inboxSettings: inboxSettings.required()}));
router.post("/inbox/event", messagingHandler(sendMarketplaceMessageEvents, events));

export default router;
