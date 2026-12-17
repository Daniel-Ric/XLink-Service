import {randomUUID} from "node:crypto";
import express from "express";
import Joi from "joi";
import {LRUCache} from "lru-cache";
import {env} from "../config/env.js";
import {asyncHandler} from "../utils/async.js";
import {badRequest, conflict, forbidden, HttpError, notFound} from "../utils/httpError.js";
import {jwtMiddleware} from "../utils/jwt.js";
import {assertTokenBinding} from "../utils/tokenBinding.js";
import {
    claimRedeem,
    createMarketplaceSession,
    getRedeemAvailability,
    prepareRedeem,
    syncRedeemReceipt
} from "../services/redeem.service.js";

const router = express.Router();
const preparedTtlMs = 120_000;
const maxPrepared = 1000;
const prepared = new LRUCache({max: maxPrepared, ttl: preparedTtlMs, ttlAutopurge: true, updateAgeOnGet: false});
const activeAccounts = new Set();
let preparingCount = 0;
const code = Joi.string().trim().pattern(/^(?:[A-Za-z0-9]{5}-){4}[A-Za-z0-9]{5}$/);
const confirmedCode = Joi.object({code: code.required(), confirm: Joi.valid(true).required()}).required();
const claimBody = Joi.object({redemptionId: Joi.string().uuid({version: "uuidv4"}).required()}).required();
const receiptBody = Joi.object({
    purchaseInfo: Joi.object({
        active: Joi.boolean().required(),
        correlationId: Joi.string().uuid().required(),
        passSubscription: Joi.boolean().required(),
        renewal: Joi.boolean().optional(),
        platformPurchaseId: Joi.string().trim().max(128).required(),
        productSku: Joi.string().trim().max(256).required(),
        purchasePath: Joi.number().integer().required(),
        receipt: Joi.string().max(65536).required()
    }).required()
}).required();

function readBody(schema, req) {
    const {value, error} = schema.validate(req.body, {convert: false});
    if (error) throw badRequest(error.message);
    return value;
}

function readMarketplaceCredentials(req, requirePurchaseToken) {
    const mcToken = req.get("x-mc-token");
    if (!mcToken) throw badRequest("Missing x-mc-token header");
    assertTokenBinding(req.user, "minecraft", mcToken);

    let purchaseToken;
    if (requirePurchaseToken) {
        const relyingParty = env.MC_REDEEM_PURCHASE_RELYING_PARTY;
        if (!relyingParty) {
            throw new HttpError(503, "Marketplace purchase-token relying party is not configured",
                undefined, "MARKETPLACE_NOT_CONFIGURED");
        }
        purchaseToken = req.get("x-redeem-token");
        if (!purchaseToken || !/^XBL3\.0 x=[^;\s]+;[^\s,]+$/.test(purchaseToken)) {
            throw badRequest("Missing or invalid x-redeem-token header");
        }
        if (req.user.redeemRelyingParty !== relyingParty) {
            throw forbidden("Sign in again to obtain the Marketplace purchase token");
        }
    }

    return {mcToken, purchaseToken, session: createMarketplaceSession(mcToken, req.user.xuid)};
}

async function withAccountTransaction(xuid, operation) {
    if (activeAccounts.has(xuid)) throw conflict("A Marketplace transaction is already running for this account");
    activeAccounts.add(xuid);
    try {
        return await operation();
    } finally {
        activeAccounts.delete(xuid);
    }
}

function requireNoPreparedCode(xuid) {
    if (prepared.has(xuid)) throw conflict("A code is already prepared for this account");
}

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

router.post("/lookup", jwtMiddleware, asyncHandler(async (req, res) => {
    const {code} = readBody(confirmedCode, req);
    const {mcToken, session} = readMarketplaceCredentials(req, true);
    await withAccountTransaction(session.xuid, async () => {
        requireNoPreparedCode(session.xuid);
        if (prepared.size + preparingCount >= maxPrepared) {
            throw new HttpError(503, "Marketplace prepare capacity is temporarily full", undefined, "MARKETPLACE_PREPARE_BUSY");
        }
        const redemptionId = randomUUID();
        preparingCount++;
        try {
            await prepareRedeem(session, mcToken, code.toUpperCase());
            prepared.set(session.xuid, {
                redemptionId,
                session,
                minecraftBinding: req.user.tokenBindings.minecraft,
                purchaseBinding: req.user.tokenBindings.redeem
            });
        } finally {
            preparingCount--;
        }
        res.json({redemptionId, expiresAt: new Date(Date.now() + preparedTtlMs).toISOString()});
    });
}));

router.post("/redeem", jwtMiddleware, asyncHandler(async (req, res) => {
    const input = readBody(Object.hasOwn(req.body || {}, "redemptionId") ? claimBody : confirmedCode, req);
    const {mcToken, purchaseToken, session} = readMarketplaceCredentials(req, true);
    await withAccountTransaction(session.xuid, async () => {
        let claimSession = session;
        if (input.redemptionId) {
            const entry = prepared.get(session.xuid);
            if (entry?.redemptionId !== input.redemptionId
                || entry.minecraftBinding !== req.user.tokenBindings.minecraft
                || entry.purchaseBinding !== req.user.tokenBindings.redeem) {
                throw notFound("Prepared redemption is expired or unavailable");
            }
            prepared.delete(session.xuid);
            claimSession = entry.session;
        } else {
            requireNoPreparedCode(session.xuid);
            await prepareRedeem(session, mcToken, input.code.toUpperCase());
        }
        const result = await claimRedeem(claimSession, mcToken, purchaseToken);
        res.json({codeOutcome: "unverified", result});
    });
}));

router.put("/receipt", jwtMiddleware, asyncHandler(async (req, res) => {
    const {purchaseInfo} = readBody(receiptBody, req);
    const {mcToken, session} = readMarketplaceCredentials(req, false);
    await withAccountTransaction(session.xuid, async () => {
        requireNoPreparedCode(session.xuid);
        const result = await syncRedeemReceipt(session, mcToken, purchaseInfo);
        res.json({result});
    });
}));

router.get("/availability", jwtMiddleware, asyncHandler(async (req, res) => {
    const {mcToken, session} = readMarketplaceCredentials(req, false);
    res.json(await getRedeemAvailability(session, mcToken));
}));

export default router;
