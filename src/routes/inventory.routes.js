import express from "express";
import Joi from "joi";
import {jwtMiddleware} from "../utils/jwt.js";
import {asyncHandler, responseSignal} from "../utils/async.js";
import {
    getEntityToken, getInventoryEntity, getPlayFabInventory, getPlayFabTransactionHistory, getPlayFabTransactions,
    loginWithXbox, sixMonthsLater
} from "../services/playfab.service.js";
import {extractReceiptEntitlements, getMCBalances, getMCCapesPage, getMCInventory, getMCSubscriptions} from "../services/minecraft.service.js";
import {badRequest} from "../utils/httpError.js";
import {assertTokenBinding} from "../utils/tokenBinding.js";

const router = express.Router();
const PLAYFAB_TEST_TITLE_ID = "e9d1";

/**
 * @swagger
 * /inventory/playfab:
 *   post:
 *     summary: Get PlayFab inventory using a SessionTicket
 *     tags: [Inventory]
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sessionTicket]
 *             properties:
 *               sessionTicket:
 *                 type: string
 *                 description: PlayFab SessionTicket (X-Authorization)
 *               playFabId:
 *                 type: string
 *               collectionId:
 *                 type: string
 *                 default: "default"
 *               count:
 *                 type: integer
 *                 default: 50
 *                 minimum: 1
 *     responses:
 *       200:
 *         description: PlayFab inventory items for the chosen entity
 */
router.post("/playfab", jwtMiddleware, asyncHandler(async (req, res) => {
    const schema = Joi.object({
        sessionTicket: Joi.string().required(),
        playFabId: Joi.string().trim().optional(),
        entityType: Joi.string().valid("title_player_account", "master_player_account").default("master_player_account"),
        collectionId: Joi.string().default("default"),
        count: Joi.number().integer().min(1).max(50).default(50),
        continuationToken: Joi.string().max(65536).optional()
    });
    const {value, error} = schema.validate(req.body ?? {});
    if (error) throw badRequest(error.message);

    const entityData = await getInventoryEntity(value.sessionTicket, req.user.playFabId, value);
    const inv = await getPlayFabInventory(entityData, value);
    res.json({entity: entityData.Entity, items: inv.Items, continuationToken: inv.ContinuationToken || null});
}));

/**
 * @swagger
 * /inventory/playfab/test:
 *   post:
 *     summary: Test PlayFab inventory for title id e9d1
 *     description: >
 *       Logs in with a PlayFab XSTS token, exchanges for an EntityToken, and returns inventory
 *       items for the selected entity type using title id e9d1.
 *     tags: [Inventory]
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [playfabToken]
 *             properties:
 *               playfabToken:
 *                 type: string
 *                 description: PlayFab XSTS token in the form XBL3.0 x={uhs};{token}
 *                 example: "XBL3.0 x=<uhs>;<xstsToken>"
 *               entityType:
 *                 type: string
 *                 enum: [title_player_account, master_player_account]
 *                 default: title_player_account
 *                 example: "title_player_account"
 *               entityId:
 *                 type: string
 *                 description: Optional entity id override for the chosen entity type
 *               collectionId:
 *                 type: string
 *                 default: "default"
 *                 example: "default"
 *               count:
 *                 type: integer
 *                 default: 50
 *                 minimum: 1
 *     responses:
 *       200:
 *         description: PlayFab inventory items for the chosen entity
 */
router.post("/playfab/test", jwtMiddleware, asyncHandler(async (req, res) => {
    const schema = Joi.object({
        playfabToken: Joi.string().required(),
        entityType: Joi.string().valid("title_player_account", "master_player_account").default("title_player_account"),
        entityId: Joi.string().optional(),
        collectionId: Joi.string().default("default"),
        count: Joi.number().integer().min(1).max(50).default(50),
        continuationToken: Joi.string().max(65536).optional()
    });
    const {value, error} = schema.validate(req.body ?? {});
    if (error) throw badRequest(error.message);

    const loginData = await loginWithXbox(value.playfabToken, PLAYFAB_TEST_TITLE_ID);
    const sessionTicket = loginData.SessionTicket;
    const playFabId = loginData.PlayFabId;
    if (value.entityType === "master_player_account" && !value.entityId && !playFabId) {
        throw badRequest("PlayFabId is required for master_player_account");
    }

    const entityOverride = value.entityId ? {
        Type: value.entityType, Id: value.entityId
    } : value.entityType === "master_player_account" ? {
        Type: value.entityType, Id: playFabId
    } : null;

    const entityData = await getEntityToken(sessionTicket, entityOverride || undefined, PLAYFAB_TEST_TITLE_ID);
    const inv = await getPlayFabInventory(entityData, value, PLAYFAB_TEST_TITLE_ID);

    res.json({entity: entityData.Entity, items: inv.Items, continuationToken: inv.ContinuationToken || null});
}));

/**
 * @swagger
 * /inventory/minecraft:
 *   get:
 *     summary: List Minecraft Marketplace entitlements
 *     description: >
 *       Returns Minecraft Marketplace entitlements for the calling account using an MCToken.
 *       You can optionally include the raw receipts for deeper analysis or PlayFab correlation.
 *     tags: [Inventory]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: header
 *         name: x-mc-token
 *         required: true
 *         schema: { type: string }
 *         description: Minecraft Authorization header (MCToken …) as obtained from /minecraft/token or /auth/callback
 *       - in: query
 *         name: includeReceipt
 *         schema: { type: boolean, default: false }
 *         description: Whether to include full receipts for each entitlement
 *     responses:
 *       200:
 *         description: List of Minecraft entitlements for the account
 */
router.get("/minecraft", jwtMiddleware, asyncHandler(async (req, res) => {
    const mcToken = req.headers["x-mc-token"];
    if (!mcToken) throw badRequest("Missing x-mc-token header");
    assertTokenBinding(req.user, "minecraft", mcToken);
    const rawInclude = req.query.includeReceipt ?? req.query.IncludeReceipt ?? (req.body && (req.body.includeReceipt ?? req.body.IncludeReceipt));
    const includeReceipt = String(rawInclude ?? "false").toLowerCase() === "true";
    const entitlements = await getMCInventory(mcToken, includeReceipt);
    res.json({count: entitlements.length, entitlements});
}));

/**
 * @swagger
 * /inventory/minecraft/balances:
 *   get:
 *     summary: Get Minecraft virtual currency balances
 *     description: >
 *       Returns the current virtual currency balances from the Minecraft Marketplace
 *       entitlements service using an MCToken.
 *     tags: [Inventory]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: header
 *         name: x-mc-token
 *         required: true
 *         schema: { type: string }
 *         description: Minecraft Authorization header (MCToken …) as obtained from /minecraft/token or /auth/callback
 *     responses:
 *       200:
 *         description: Minecraft virtual currency balances
 */
router.get("/minecraft/balances", jwtMiddleware, asyncHandler(async (req, res) => {
    const mcToken = req.headers["x-mc-token"];
    if (!mcToken) throw badRequest("Missing x-mc-token header");
    assertTokenBinding(req.user, "minecraft", mcToken);
    const balances = await getMCBalances(mcToken);
    res.json(balances);
}));

/**
 * @swagger
 * /inventory/minecraft/capes:
 *   post:
 *     summary: Get Minecraft Dressing Room capes
 *     description: >
 *       Returns the raw Minecraft Marketplace DressingRoom_Capes layout page for the calling
 *       account using an MCToken. Marketplace version fields are resolved automatically when
 *       no body is provided.
 *     tags: [Inventory]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: header
 *         name: x-mc-token
 *         required: true
 *         schema: { type: string }
 *         description: Minecraft Authorization header (MCToken ...) as obtained from /minecraft/token or /auth/callback
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               entitlements:
 *                 type: array
 *                 default: []
 *                 items:
 *                   type: object
 *               inventoryVersion:
 *                 type: string
 *                 example: "1/MTQ2Nw=="
 *               listVersion:
 *                 type: string
 *                 example: "5d2713ce-f8f8-45f1-8f8e-ae3532e9f23b"
 *     responses:
 *       200:
 *         description: Minecraft DressingRoom_Capes layout page JSON (raw)
 */
router.post("/minecraft/capes", jwtMiddleware, asyncHandler(async (req, res) => {
    const mcToken = req.headers["x-mc-token"];
    if (!mcToken) throw badRequest("Missing x-mc-token header");
    assertTokenBinding(req.user, "minecraft", mcToken);

    const schema = Joi.object({
        entitlements: Joi.array().items(Joi.any()).default([]),
        inventoryVersion: Joi.string().optional(),
        listVersion: Joi.string().optional()
    }).unknown(true);

    const {value, error} = schema.validate(req.body || {});
    if (error) throw badRequest(error.message);

    const result = await getMCCapesPage(mcToken, value);

    if (result?.meta?.inventoryVersion) res.setHeader("InventoryETag", result.meta.inventoryVersion);
    if (result?.meta?.userListsVersion) res.setHeader("X-UserLists-Version", result.meta.userListsVersion);

    res.json(result.data);
}));

/**
 * @swagger
 * /inventory/minecraft/creators/top:
 *   get:
 *     summary: Compute top creators from Minecraft entitlements
 *     description: >
 *       Aggregates Minecraft Marketplace entitlements by creator and returns the creators
 *       with the highest number of owned items. This is useful for quick “favorite creator”
 *       statistics.
 *     tags: [Inventory]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: header
 *         name: x-mc-token
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 5, minimum: 1, maximum: 50 }
 *         description: Maximum number of creators to return
 *     responses:
 *       200:
 *         description: Top creators sorted by number of entitlements
 */
router.get("/minecraft/creators/top", jwtMiddleware, asyncHandler(async (req, res) => {
    const mcToken = req.headers["x-mc-token"];
    if (!mcToken) throw badRequest("Missing x-mc-token header");
    assertTokenBinding(req.user, "minecraft", mcToken);
    const schema = Joi.object({
        limit: Joi.number().integer().min(1).max(50).default(5)
    });
    const {value, error} = schema.validate(req.query);
    if (error) throw badRequest(error.message);

    const limit = value.limit;
    const ents = await getMCInventory(mcToken, true);

    const counts = {};
    for (const e of (ents || [])) {
        const directCreator = e?.creatorId ?? e?.CreatorId ?? e?.creatorID ?? null;
        if (directCreator) {
            counts[directCreator] = (counts[directCreator] || 0) + 1;
            continue;
        }
        const rawReceipt = e?.Receipt ?? e?.receipt ?? null;
        const recEnts = extractReceiptEntitlements(rawReceipt);
        if (!Array.isArray(recEnts)) continue;

        for (const re of recEnts) {
            const cid = re?.CreatorId ?? re?.creatorId ?? re?.creatorID ?? null;
            if (!cid) continue;
            counts[cid] = (counts[cid] || 0) + 1;
        }
    }

    const top = Object.entries(counts)
        .map(([creatorId, count]) => ({creatorId, count}))
        .sort((a, b) => b.count - a.count)
        .slice(0, limit);

    res.json({totalCreators: Object.keys(counts).length, top});
}));

/**
 * @swagger
 * /inventory/minecraft/search:
 *   get:
 *     summary: Search Minecraft entitlements by productId or free-text
 *     description: >
 *       Performs a simple in-memory search across all Minecraft entitlements. You can
 *       filter by a concrete `productId` and/or perform a case-insensitive substring search
 *       (`q`) over the serialized entitlement object.
 *     tags: [Inventory]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: header
 *         name: x-mc-token
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: productId
 *         schema: { type: string }
 *         description: Exact product or entitlement identifier to match
 *       - in: query
 *         name: q
 *         description: Case-insensitive free-text search across the JSON representation of each entitlement
 *         schema: { type: string }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 50, minimum: 1, maximum: 200 }
 *         description: Maximum number of matching entitlements to return
 *     responses:
 *       200:
 *         description: Filtered entitlement list matching the query
 */
router.get("/minecraft/search", jwtMiddleware, asyncHandler(async (req, res) => {
    const mcToken = req.headers["x-mc-token"];
    if (!mcToken) throw badRequest("Missing x-mc-token header");
    assertTokenBinding(req.user, "minecraft", mcToken);

    const schema = Joi.object({
        limit: Joi.number().integer().min(1).max(200).default(50),
        productId: Joi.string().allow("").default(""),
        q: Joi.string().allow("").default("")
    });
    const {value, error} = schema.validate(req.query);
    if (error) throw badRequest(error.message);

    const limit = value.limit;
    const productId = value.productId.trim();
    const q = value.q.toLowerCase();

    const ents = await getMCInventory(mcToken, true);
    let filtered = ents;

    if (productId) {
        filtered = filtered.filter(e => e?.productId === productId || e?.id === productId || e?.skuId === productId || e?.entitlementId === productId);
    }
    if (q) {
        filtered = filtered.filter(e => JSON.stringify(e).toLowerCase().includes(q));
    }

    res.json({total: filtered.length, items: filtered.slice(0, limit)});
}));

router.get("/minecraft/subscriptions", jwtMiddleware, asyncHandler(async (req, res) => {
    const mcToken = req.headers["x-mc-token"];
    if (!mcToken) throw badRequest("Missing x-mc-token header");
    assertTokenBinding(req.user, "minecraft", mcToken);
    res.setHeader("Cache-Control", "no-store");
    res.json(await getMCSubscriptions(mcToken));
}));

const timestamp = Joi.string().isoDate().strict().custom((value, helpers) => {
    const date = value.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ||
        !Number.isFinite(Date.parse(value)) || !new Date(date).toISOString().startsWith(date)) {
        return helpers.error("string.isoDate");
    }
    return value;
});

router.post("/playfab/transactions", jwtMiddleware, asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const schema = Joi.object({
        sessionTicket: Joi.string().trim().strict().required(),
        collectionId: Joi.string().trim().default("default"),
        all: Joi.boolean(),
        count: Joi.number().integer().min(1).max(50),
        continuationToken: Joi.string().max(65536).optional(),
        entityType: Joi.string().valid("title_player_account", "master_player_account").default("master_player_account"),
        since: timestamp,
        until: timestamp
    }).with("until", "since").required();
    const {value, error} = schema.validate(req.body);
    if (error) throw badRequest(error.message);
    const pageRequested = Boolean(value.count || value.since || value.continuationToken);
    if (value.all && pageRequested) throw badRequest("all cannot be combined with count, since, until or continuationToken");
    if (value.until) {
        const start = new Date(value.since);
        const end = new Date(value.until);
        if (end < start || end > sixMonthsLater(start)) throw badRequest("Transaction window must be ordered and at most six months");
    }
    const entityData = await getInventoryEntity(value.sessionTicket, req.user.playFabId, value);
    const signal = responseSignal(res);
    const history = (value.all ?? !pageRequested)
        ? await getPlayFabTransactionHistory(entityData, value.sessionTicket, value.collectionId, signal)
        : await getPlayFabTransactions(entityData, value, signal);
    res.json(history);
}));

export default router;
