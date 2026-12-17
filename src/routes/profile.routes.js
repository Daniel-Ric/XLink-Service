import express from "express";
import Joi from "joi";
import {jwtMiddleware} from "../utils/jwt.js";
import {asyncHandler} from "../utils/async.js";
import {getProfileSettings, getTitleHub, getXboxStats} from "../services/xbox.service.js";
import {getInventoryEntity, getPlayFabInventory} from "../services/playfab.service.js";
import {getMCInventory, getMCToken, getTopCreators} from "../services/minecraft.service.js";
import {badGateway, badRequest} from "../utils/httpError.js";
import {assertTokenBinding} from "../utils/tokenBinding.js";

const router = express.Router();

function inventoryItems(items, includeReceipt, service) {
    if (!Array.isArray(items) || items.some(item => !item || typeof item !== "object" || Array.isArray(item))) {
        throw badGateway(`${service} returned an invalid inventory response`);
    }
    if (includeReceipt) return items;
    return items.map(({Receipt, receipt, ...rest}) => rest);
}

/**
 * @swagger
 * /profile/me:
 *   get:
 *     summary: Get basic Xbox profile settings for the current user
 *     description: >
 *       Reads selected profile settings for the authenticated user from Xbox Live,
 *       such as display picture URL, Gamerscore and Gamertag. The list of settings
 *       can be customized via the `settings` query parameter.
 *     tags: [Profile]
 *     security:
 *       - BearerAuth: []
 *       - XBLToken: []
 *     parameters:
 *       - in: header
 *         name: x-xbl-token
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: settings
 *         schema:
 *           type: string
 *           default: GameDisplayPicRaw,Gamerscore,Gamertag
 *         description: Comma-separated list of profile setting IDs to request
 *     responses:
 *       200:
 *         description: Profile settings for the current user
 */
router.get("/me", jwtMiddleware, asyncHandler(async (req, res) => {
    const {xuid} = req.user;
    const xboxliveToken = req.headers["x-xbl-token"];
    if (!xboxliveToken) throw badRequest("Missing x-xbl-token header");
    const {value: settings, error} = Joi.string().trim().default("GameDisplayPicRaw,Gamerscore,Gamertag").validate(req.query.settings);
    if (error) throw badRequest(error.message);
    const profile = await getProfileSettings(xuid, xboxliveToken, settings);
    res.json(profile);
}));

/**
 * @swagger
 * /profile/titles:
 *   get:
 *     summary: Get TitleHub entries for the current user
 *     description: >
 *       Uses the TitleHub service to fetch titles associated with the current user.
 *       This includes metadata such as title images, SCIDs and achievement info.
 *     tags: [Profile]
 *     security:
 *       - BearerAuth: []
 *       - XBLToken: []
 *     parameters:
 *       - in: header
 *         name: x-xbl-token
 *         required: true
 *         schema: { type: string }
 *       - in: header
 *         name: Accept-Language
 *         required: false
 *         schema: { type: string, example: "en-US,en;q=0.9" }
 *         description: Preferred language for localized title metadata
 *     responses:
 *       200:
 *         description: TitleHub response for the user
 */
router.get("/titles", jwtMiddleware, asyncHandler(async (req, res) => {
    const {xuid} = req.user;
    const xboxliveToken = req.headers["x-xbl-token"];
    if (!xboxliveToken) throw badRequest("Missing x-xbl-token header");
    const locale = req.headers["accept-language"];
    const titles = await getTitleHub(xuid, xboxliveToken, {locale});
    res.json(titles);
}));

/**
 * @swagger
 * /profile/overview:
 *   post:
 *     summary: Combined overview (profile, Xbox stats and optional PlayFab & Minecraft inventory)
 *     description: >
 *       High-level “dashboard” endpoint that combines multiple services:
 *       - Xbox profile settings (Gamertag, Gamerscore, display picture)
 *       - Aggregated Xbox stats for several Minecraft SCIDs (minutes played, blocks broken, etc.)
 *       - Optional PlayFab inventory (if a SessionTicket is provided)
 *       - Optional Minecraft entitlements (using either `x-mc-token` or a Minecraft token created from SessionTicket)
 *
 *       This is intended for building rich player overview screens with a single call.
 *     tags: [Profile]
 *     security:
 *       - BearerAuth: []
 *       - XBLToken: []
 *     parameters:
 *       - in: header
 *         name: x-xbl-token
 *         required: true
 *         schema: { type: string }
 *       - in: header
 *         name: x-mc-token
 *         required: false
 *         schema: { type: string }
 *         description: Optional Minecraft token; if omitted and a SessionTicket is given, the service will try to obtain one
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ProfileOverviewRequest'
 *     responses:
 *       200:
 *         description: Aggregated overview for the current user
 */
router.post("/overview", jwtMiddleware, asyncHandler(async (req, res) => {
    const {xuid, gamertag} = req.user;
    const xboxliveToken = req.headers["x-xbl-token"];
    if (!xboxliveToken) throw badRequest("Missing x-xbl-token header");

    const bodySchema = Joi.object({
        sessionTicket: Joi.string().optional(),
        playFabId: Joi.string().trim().optional(),
        entityType: Joi.string().valid("title_player_account", "master_player_account"),
        includeReceipt: Joi.boolean().default(false)
    });

    if (Array.isArray(req.body)) throw badRequest("Expected a JSON object");
    const {IncludeReceipt, ...rawBody} = req.body || {};
    const normalizedBody = {
        ...rawBody,
        includeReceipt: typeof rawBody.includeReceipt !== "undefined" ? rawBody.includeReceipt : IncludeReceipt
    };

    const {value, error} = bodySchema.validate(normalizedBody);
    if (error) throw badRequest(error.message);

    let mcToken = req.headers["x-mc-token"] || null;
    assertTokenBinding(req.user, "minecraft", mcToken);
    if ((value.entityType || value.playFabId) && !value.sessionTicket) {
        throw badRequest("sessionTicket is required for PlayFab activity");
    }
    res.setHeader("Cache-Control", "no-store");

    const profile = await getProfileSettings(xuid, xboxliveToken, "GameDisplayPicRaw,Gamerscore,Gamertag");

    const statsRaw = await getXboxStats(xuid, xboxliveToken);
    const aggregated = {MinutesPlayed: 0, BlockBrokenTotal: 0, "MobKilled.IsMonster.1": 0, DistanceTravelled: 0};
    const user = statsRaw?.users?.[0];
    if (user?.scids) {
        for (const scid of user.scids) {
            for (const stat of (scid.stats || [])) {
                const v = parseFloat(stat.value);
                if (!Number.isNaN(v)) aggregated[stat.statname] = (aggregated[stat.statname] || 0) + v;
            }
        }
    }

    let playfab = null;
    let entityData;
    let hasMoreItems = false;
    let mcInventory = null;
    let topCreators = [];

    if (value.sessionTicket) {
        entityData = await getInventoryEntity(value.sessionTicket, req.user.playFabId, value);
        const pfInv = await getPlayFabInventory(entityData);
        const pfItems = inventoryItems(pfInv?.Items, value.includeReceipt, "PlayFab");
        playfab = {entity: entityData.Entity, itemsCount: pfItems.length, items: pfItems, continuationToken: pfInv.ContinuationToken || null};

        hasMoreItems = Boolean(pfInv.ContinuationToken);
        topCreators = getTopCreators(pfInv.Items).top;

        if (!mcToken) {
            mcToken = await getMCToken(value.sessionTicket);
        }
    }

    if (mcToken) {
        const entitlements = await getMCInventory(mcToken, value.includeReceipt);
        mcInventory = inventoryItems(entitlements, value.includeReceipt, "Minecraft");
        if (hasMoreItems || !topCreators.length) {
            const {top} = getTopCreators(entitlements);
            if (top.length) topCreators = top;
        }
    }

    res.json({
        user: {xuid, gamertag},
        profile,
        stats: {aggregated, raw: statsRaw},
        playfab,
        minecraft: {
            requested: Boolean(mcToken || value.sessionTicket),
            mcToken: Boolean(mcToken),
            entitlementsCount: mcInventory?.length || 0,
            entitlements: mcInventory || []
        },
        topCreators
    });
}));

export default router;
