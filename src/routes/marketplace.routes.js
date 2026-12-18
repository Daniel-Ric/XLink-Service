import express from "express";
import Joi from "joi";

import {jwtMiddleware} from "../utils/jwt.js";
import {asyncHandler, responseSignal} from "../utils/async.js";
import {assertTokenBinding} from "../utils/tokenBinding.js";
import {badRequest} from "../utils/httpError.js";
import {getItemRatings, submitCreatorFeedback, submitItemFeedback, submitItemRating} from "../services/marketplace.service.js";
import {getPlayFabItemRating} from "../services/playfab.service.js";

const router = express.Router();
const catalogId = Joi.string().length(36).guid({separator: "-"}).lowercase().invalid("00000000-0000-0000-0000-000000000000");
const itemId = catalogId.required();
const ratingsQuery = Joi.object({cursor: catalogId, limit: Joi.number().integer().min(1).max(50).default(25)});
const creatorId = Joi.string().pattern(/^master_player_account![A-F0-9]{1,16}$/).required();
const rating = Joi.number().integer().min(1).max(5).strict().required();
const feedback = Joi.string().trim().required();
const confirm = Joi.boolean().valid(true).strict().required();

router.use(jwtMiddleware);

function marketplaceToken(req, header, kind) {
    const token = req.headers[header];
    if (!token) throw badRequest(`Missing ${header} header`);
    assertTokenBinding(req.user, kind, token);
    return token;
}

function marketplaceHandler(action, fields) {
    const schema = Joi.object({...fields, confirm});
    return asyncHandler(async (req, res) => {
        const mcToken = marketplaceToken(req, "x-mc-token", "minecraft");

        const {value, error} = schema.validate(req.body ?? {});
        if (error) throw badRequest(error.message);
        res.json(await action(mcToken, value));
    });
}

function ratingHandler(action) {
    return asyncHandler(async (req, res) => {
        const master = marketplaceToken(req, "x-entity-token-master", "entityMaster");
        try {
            res.json(await action(req, master, responseSignal(res)));
        } catch (err) {
            const retryAfter = err.details?.retryAfter;
            if (err.status === 429 && Number.isFinite(retryAfter) && retryAfter > 0) {
                res.setHeader("Retry-After", Math.ceil(retryAfter));
            }
            throw err;
        }
    });
}

router.get("/rating/:itemId", ratingHandler((req, master, signal) => {
    const {value, error} = itemId.validate(req.params.itemId);
    if (error) throw badRequest(error.message);
    return getPlayFabItemRating(master, value, signal);
}));

router.get("/ratings", ratingHandler((req, master, signal) => {
    const mcToken = marketplaceToken(req, "x-mc-token", "minecraft");
    const {value, error} = ratingsQuery.validate(req.query);
    if (error) throw badRequest(error.message);
    return getItemRatings(mcToken, master, value, signal);
}));

router.post("/rating", marketplaceHandler(submitItemRating, {itemId, rating}));
router.post("/feedback", marketplaceHandler(submitItemFeedback, {itemId, feedbackText: feedback}));
router.post("/feedback/creator", marketplaceHandler(submitCreatorFeedback, {creatorId, feedback}));

export default router;
