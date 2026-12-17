import express from "express";
import Joi from "joi";

import {jwtMiddleware} from "../utils/jwt.js";
import {asyncHandler} from "../utils/async.js";
import {assertTokenBinding, tokenFingerprint} from "../utils/tokenBinding.js";
import {badRequest} from "../utils/httpError.js";
import {
    acceptGift,
    declineGift,
    getGiftBalance,
    getGiftEligibility,
    getGiftOffer,
    getGiftStatus,
    prepareGift,
    refreshGiftInbox,
    sendGift
} from "../services/gifting.service.js";

const router = express.Router();
const uuid = Joi.string().length(36).guid({separator: "-"}).lowercase().required();
const offerId = uuid;
const targetId = Joi.string().pattern(/^[A-F0-9]{16}$/);
const gamertag = Joi.string().trim().max(64);
const entityToken = Joi.string().max(16384).required();
const recipient = Joi.object({offerId, gamertag, targetId}).xor("gamertag", "targetId");
const purchase = recipient.keys({entityToken});
const confirm = Joi.boolean().valid(true).strict().required();

router.use(jwtMiddleware);

function giftingHandler(action, fields, sender = false) {
    const schema = Joi.isSchema(fields) ? fields : Joi.object(fields);
    return asyncHandler(async (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        const mcToken = req.headers["x-mc-token"];
        const xboxliveToken = sender ? req.headers["x-xbl-token"] : undefined;
        if (!mcToken) throw badRequest("Missing x-mc-token header");
        if (sender && !xboxliveToken) throw badRequest("Missing x-xbl-token header");
        assertTokenBinding(req.user, "minecraft", mcToken);

        const {value, error} = schema.validate(req.method === "GET" ? req.query : req.body ?? {});
        if (error) throw badRequest(error.message);
        if (value.gamertag && req.method === "GET") {
            value.entityToken = req.headers["x-entity-token"];
            if (!value.entityToken) throw badRequest("Missing x-entity-token header");
        }
        if (value.entityToken) assertTokenBinding(req.user, "entity", value.entityToken);

        const tokens = {mcToken, xboxliveToken, owner: tokenFingerprint(req.headers.authorization)};
        if (action === refreshGiftInbox) {
            value.sessionHeaderId = req.headers["x-mc-session-id"] || req.headers["session-id"];
            const {sessionHeaderId, ...inbox} = await action(tokens, value);
            if (sessionHeaderId) res.setHeader("Session-Id", sessionHeaderId);
            return res.json(inbox);
        }
        res.json(await action(tokens, value));
    });
}

router.get("/eligibility/sender", giftingHandler(getGiftEligibility, {offerId}, true));
router.get("/eligibility/receiver", giftingHandler(getGiftEligibility, recipient, true));
router.get("/balance", giftingHandler(getGiftBalance, {}, true));
router.post("/offer", giftingHandler(getGiftOffer, {offerId, entityToken}));
router.post("/prepare", giftingHandler(prepareGift, purchase, true));
router.post("/send", giftingHandler(sendGift, purchase.keys({
    quoteId: uuid,
    amount: Joi.number().integer().positive().strict().required(),
    confirm
}), true));

router.post("/inbox", giftingHandler(refreshGiftInbox, {
    sessionId: uuid.optional(),
    continuationToken: Joi.string().max(65536)
}));
router.get("/status", giftingHandler(getGiftStatus, {giftId: uuid}));
router.post("/accept", giftingHandler(acceptGift, {giftId: uuid}));
router.post("/decline", giftingHandler(declineGift, {giftId: uuid, confirm}));

export default router;
