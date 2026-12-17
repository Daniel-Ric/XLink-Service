import express from "express";
import Joi from "joi";
import {jwtMiddleware} from "../utils/jwt.js";
import {asyncHandler} from "../utils/async.js";
import {
    getGamertagsBatch,
    getPeopleFollowers,
    getPeopleHubBatch,
    getPeopleHubGroup,
    getPeopleHubUserByXuid,
    getPeopleSocial,
    getPresenceBatch,
    isXuid,
    mutateSocialRelationship,
    searchPeopleHub
} from "../services/xbox.service.js";
import {badRequest} from "../utils/httpError.js";

const router = express.Router();

function requireXblToken(req) {
    const xboxliveToken = req.headers["x-xbl-token"];
    if (!xboxliveToken) throw badRequest("Missing x-xbl-token header");
    return xboxliveToken;
}

/**
 * @swagger
 * tags:
 *   - name: People
 *     description: Xbox friends, followers and mutuals based on PeopleHub social APIs.
 */

/**
 * @swagger
 * /people/search:
 *   get:
 *     summary: Search Xbox users through PeopleHub
 *     tags: [People]
 *     parameters:
 *       - in: header
 *         name: x-xbl-token
 *         schema: { type: string }
 *         required: true
 *       - in: query
 *         name: q
 *         required: true
 *         schema: { type: string }
 *         description: Search query.
 *     responses:
 *       200:
 *         description: Search results
 */
router.get("/search", jwtMiddleware, asyncHandler(async (req, res) => {
    const schema = Joi.object({
        q: Joi.string().trim().min(1).required(),
        maxItems: Joi.number().integer().min(1).max(100).default(20)
    });
    const {value, error} = schema.validate(req.query);
    if (error) throw badRequest(error.message);

    const data = await searchPeopleHub(value.q, requireXblToken(req), {
        maxItems: value.maxItems,
        locale: req.headers["accept-language"]
    });
    const people = data?.people || data?.People || [];
    res.json({count: people.length, people, raw: data});
}));

router.post("/batch", jwtMiddleware, asyncHandler(async (req, res) => {
    const schema = Joi.object({
        xuids: Joi.array().items(Joi.string().max(20)).min(1).max(100).unique().required()
    }).required();
    const {value, error} = schema.validate(req.body);
    if (error) throw badRequest(error.message);

    if (!value.xuids.every(isXuid)) throw badRequest("Invalid XUID list");
    const data = await getPeopleHubBatch(value.xuids, requireXblToken(req), {
        locale: req.headers["accept-language"]
    });
    const people = data?.people || data?.People || [];
    res.json({count: people.length, people, raw: data});
}));

router.get("/following", jwtMiddleware, asyncHandler(async (req, res) => {
    const schema = Joi.object({
        maxItems: Joi.number().integer().min(1).max(2000).default(200)
    });
    const {value, error} = schema.validate(req.query);
    if (error) throw badRequest(error.message);

    const data = await getPeopleHubGroup("social", requireXblToken(req), {
        maxItems: value.maxItems,
        locale: req.headers["accept-language"]
    });
    const people = data?.people || data?.People || [];
    res.json({count: people.length, people, raw: data});
}));

router.get("/requests/incoming", jwtMiddleware, asyncHandler(async (req, res) => {
    const data = await getPeopleHubGroup("friendRequests(received)", requireXblToken(req), {
        locale: req.headers["accept-language"]
    });
    const people = data?.people || data?.People || [];
    res.json({count: people.length, people, raw: data});
}));

router.get("/requests/outgoing", jwtMiddleware, asyncHandler(async (req, res) => {
    const data = await getPeopleHubGroup("friendRequests(sent)", requireXblToken(req), {
        locale: req.headers["accept-language"]
    });
    const people = data?.people || data?.People || [];
    res.json({count: people.length, people, raw: data});
}));

router.get("/recommendations", jwtMiddleware, asyncHandler(async (req, res) => {
    const data = await getPeopleHubGroup("recommendations", requireXblToken(req), {
        locale: req.headers["accept-language"]
    });
    const people = data?.people || data?.People || [];
    res.json({count: people.length, people, raw: data});
}));

router.get("/xuid/:xuid", jwtMiddleware, asyncHandler(async (req, res) => {
    const data = await getPeopleHubUserByXuid(req.params.xuid, requireXblToken(req), {
        locale: req.headers["accept-language"]
    });
    res.json({person: data});
}));

router.put("/:xuid/follow", jwtMiddleware, asyncHandler(async (req, res) => {
    const result = await mutateSocialRelationship(req.params.xuid, requireXblToken(req), "follow", {
        locale: req.headers["accept-language"]
    });
    res.json(result);
}));

router.delete("/:xuid/follow", jwtMiddleware, asyncHandler(async (req, res) => {
    const result = await mutateSocialRelationship(req.params.xuid, requireXblToken(req), "unfollow", {
        locale: req.headers["accept-language"]
    });
    res.json(result);
}));

router.put("/:xuid/friend", jwtMiddleware, asyncHandler(async (req, res) => {
    const result = await mutateSocialRelationship(req.params.xuid, requireXblToken(req), "friend", {
        locale: req.headers["accept-language"]
    });
    res.json(result);
}));

router.delete("/:xuid/friend", jwtMiddleware, asyncHandler(async (req, res) => {
    const result = await mutateSocialRelationship(req.params.xuid, requireXblToken(req), "unfriend", {
        locale: req.headers["accept-language"]
    });
    res.json(result);
}));

/**
 * @swagger
 * /people/friends:
 *   get:
 *     summary: List mutual friends
 *     tags: [People]
 *     parameters:
 *       - in: header
 *         name: x-xbl-token
 *         schema: { type: string }
 *         required: true
 *       - in: query
 *         name: maxItems
 *         schema: { type: integer, default: 200 }
 *     responses:
 *       200:
 *         description: List of mutual friends
 */
router.get("/friends", jwtMiddleware, asyncHandler(async (req, res) => {
    const {xuid} = req.user;
    const xboxliveToken = requireXblToken(req);
    const schema = Joi.object({
        maxItems: Joi.number().integer().min(1).max(2000).default(200)
    });
    const {value, error} = schema.validate(req.query);
    if (error) throw badRequest(error.message);

    const locale = req.headers["accept-language"];
    const data = await getPeopleSocial(xuid, xboxliveToken, value.maxItems, locale);

    const list = (data?.people || data?.People || []);
    const people = list.filter(p => (p?.isFollowingCaller === true) && (p?.isFollowedByCaller === true));

    res.json({count: people.length, people});
}));

/**
 * @swagger
 * /people/followers:
 *   get:
 *     summary: List followers (they follow you)
 *     description: >
 *       Returns all users that follow the caller, regardless of whether you follow them back.
 *       This is a straight wrapper around the PeopleHub followers endpoint.
 *     tags: [People]
 *     security:
 *       - BearerAuth: []
 *       - XBLToken: []
 *     parameters:
 *       - in: header
 *         name: x-xbl-token
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: maxItems
 *         schema: { type: integer, default: 200 }
 *         description: Maximum number of followers to fetch (1–2000)
 *     responses:
 *       200:
 *         description: List of followers for the caller
 */
router.get("/followers", jwtMiddleware, asyncHandler(async (req, res) => {
    const {xuid} = req.user;
    const xboxliveToken = req.headers["x-xbl-token"];
    if (!xboxliveToken) throw badRequest("Missing x-xbl-token header");
    const schema = Joi.object({
        maxItems: Joi.number().integer().min(1).max(2000).default(200)
    });
    const {value, error} = schema.validate(req.query);
    if (error) throw badRequest(error.message);

    const locale = req.headers["accept-language"];
    const data = await getPeopleFollowers(xuid, xboxliveToken, value.maxItems, locale);
    const people = (data?.people || data?.People || []);
    res.json({count: people.length, people});
}));

/**
 * @swagger
 * /people/friends/presence:
 *   get:
 *     summary: Presence for the first N mutual friends
 *     description: >
 *       Combines PeopleHub and presence APIs to return presence information for up to N mutual
 *       friends. Shell titles and generic "Online" entries are normalized into `isPseudoOnline`
 *       to make it easier to distinguish real game sessions from dashboard-only presence.
 *     tags: [People]
 *     security:
 *       - BearerAuth: []
 *       - XBLToken: []
 *     parameters:
 *       - in: header
 *         name: x-xbl-token
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 50, minimum: 1, maximum: 200 }
 *         description: Maximum number of mutual friends to include in the presence batch
 *     responses:
 *       200:
 *         description: Presence information for mutual friends
 */
const SHELL_TITLE_IDS = new Set([704208617, 1022622766, 1794566092]);

router.get("/friends/presence", jwtMiddleware, asyncHandler(async (req, res) => {
    const {xuid} = req.user;
    const xboxliveToken = req.headers["x-xbl-token"];
    if (!xboxliveToken) throw badRequest("Missing x-xbl-token header");

    const schema = Joi.object({
        limit: Joi.number().integer().min(1).max(200).default(50)
    });
    const {value, error} = schema.validate(req.query);
    if (error) throw badRequest(error.message);

    const locale = req.headers["accept-language"];
    const limit = value.limit;

    const data = await getPeopleSocial(xuid, xboxliveToken, limit, locale);

    const friends = (data?.people || data?.People || [])
        .filter(p => p?.isFollowingCaller === true && p?.isFollowedByCaller === true)
        .slice(0, limit);

    const xuids = friends.map(f => String(f.xuid));
    const known = new Map(friends.filter(f => f.gamertag).map(f => [String(f.xuid), f.gamertag]));
    const missing = xuids.filter(id => !known.has(id));
    const [presenceRaw, gtMap] = xuids.length ? await Promise.all([
        getPresenceBatch(xuids, xboxliveToken, {level: "all", locale}),
        getGamertagsBatch(missing, xboxliveToken, locale).catch(err => {
            if (err.status === 403 || err.status === 404 || err.status === 502) return {};
            throw err;
        })
    ]) : [[], {}];

    const presenceArray = Array.isArray(presenceRaw) ? presenceRaw : presenceRaw.people ?? presenceRaw.People ?? [presenceRaw];

    const presence = presenceArray.map(p => {
        const ls = p?.lastSeen || null;
        const titleIdNum = ls?.titleId != null ? Number(ls.titleId) : null;
        const titleName = typeof ls?.titleName === "string" ? ls.titleName.trim() : "";

        const isPseudoOnline = !!ls && (titleName.toLowerCase() === "online" || (titleIdNum != null && SHELL_TITLE_IDS.has(titleIdNum)));

        return {
            ...p, gamertag: known.get(String(p.xuid)) ?? gtMap[p.xuid] ?? null,
            lastSeen: isPseudoOnline ? undefined : ls, isPseudoOnline
        };
    });

    res.json({friends: friends.length, xuids, presence});
}));

export default router;
