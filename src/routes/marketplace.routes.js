import express from "express";
import Joi from "joi";

import {jwtMiddleware} from "../utils/jwt.js";
import {asyncHandler, responseSignal} from "../utils/async.js";
import {assertTokenBinding} from "../utils/tokenBinding.js";
import {badRequest} from "../utils/httpError.js";
import {getItemRatings} from "../services/marketplace.service.js";
import {getPlayFabItemRating} from "../services/playfab.service.js";

const router = express.Router();
const catalogId = Joi.string().length(36).guid({separator: "-"}).lowercase().invalid("00000000-0000-0000-0000-000000000000");
const itemId = catalogId.required();
const ratingsQuery = Joi.object({cursor: catalogId, limit: Joi.number().integer().min(1).max(50).default(25)});

router.use(jwtMiddleware);

function marketplaceToken(req, header, kind) {
    const token = req.headers[header];
    if (!token) throw badRequest(`Missing ${header} header`);
    assertTokenBinding(req.user, kind, token);
    return token;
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

export default router;
