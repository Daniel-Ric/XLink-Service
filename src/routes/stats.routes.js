import express from "express";
import {jwtMiddleware} from "../utils/jwt.js";
import {asyncHandler} from "../utils/async.js";
import {aggregateXboxStats, getXboxStats} from "../services/xbox.service.js";
import {badRequest} from "../utils/httpError.js";

const router = express.Router();

/**
 * @swagger
 * /stats/xbox/me:
 *   get:
 *     summary: Get Minecraft-related Xbox stats for the current user
 *     description: >
 *       Reads Xbox user statistics for multiple Minecraft SCIDs and aggregates a few key metrics
 *       across them (e.g. MinutesPlayed, BlockBrokenTotal, MobKilled.IsMonster.1, DistanceTravelled).
 *       The raw userstats response is also included for advanced scenarios.
 *     tags: [Stats]
 *     security:
 *       - BearerAuth: []
 *       - XBLToken: []
 *     parameters:
 *       - in: header
 *         name: x-xbl-token
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Aggregated and raw Xbox stats
 */
router.get("/xbox/me", jwtMiddleware, asyncHandler(async (req, res) => {
    const xboxliveToken = req.headers["x-xbl-token"];
    if (!xboxliveToken) throw badRequest("Missing x-xbl-token header");
    const {xuid} = req.user;
    const raw = await getXboxStats(xuid, xboxliveToken);
    res.json({aggregated: aggregateXboxStats(raw), raw});
}));

export default router;
