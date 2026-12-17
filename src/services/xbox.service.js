import crypto from "node:crypto";
import {env} from "../config/env.js";
import {badGateway, badRequest, conflict, forbidden, HttpError, internal, notFound, tooManyRequests, unauthorized} from "../utils/httpError.js";
import {createHttp} from "../utils/http.js";
import {cached} from "../utils/cache.js";
import {xsapiRequest} from "./xsapiHttp.service.js";

const http = createHttp(env.HTTP_TIMEOUT_MS);
http.defaults.maxRedirects = 0;
http.defaults.headers.common.Accept = "application/json";

function xboxError(err, message) {
    if (err instanceof HttpError) return err;
    const status = err.response?.status;
    if (status === 401) return unauthorized(message);
    if (status === 403) return forbidden(message);
    if (status === 404) return notFound(message);
    if (status === 409) return conflict(message);
    if (status === 429) return tooManyRequests(message);
    if (status >= 400 && status < 500) return badRequest(message);
    return badGateway(message);
}

export function isXuid(value) {
    return typeof value === "string" && /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n;
}

export function isTitleId(value) {
    return /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 4294967295;
}

function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function records(value, name) {
    if (!Array.isArray(value) || !value.every(isRecord)) throw badGateway(`Invalid Xbox ${name} response`);
    return value;
}

function validateXboxUser(value, requested) {
    const id = Number.isSafeInteger(value) ? String(value) : value;
    if (!isXuid(id) || (requested && !requested.includes(id))) throw badGateway("Invalid Xbox account ID");
    return id;
}

function tokenFingerprint(token) {
    return crypto.createHash("sha256").update(String(token || "")).digest("hex").slice(0, 16);
}

export async function getXBLToken(msAccessToken) {
    if (typeof msAccessToken !== "string" || !msAccessToken.trim()) throw badRequest("Missing Microsoft access token");
    try {
        const {data} = await http.post("https://user.auth.xboxlive.com/user/authenticate", {
            Properties: {
                AuthMethod: "RPS", SiteName: "user.auth.xboxlive.com", RpsTicket: msAccessToken
            }, RelyingParty: "http://auth.xboxlive.com", TokenType: "JWT"
        });
        if (typeof data?.Token !== "string" || !data.Token.trim()) throw badGateway("Invalid XBL token response");
        return data.Token;
    } catch (err) {
        throw xboxError(err, "Failed to get XBL token");
    }
}

export async function getXSTSToken(xblToken, relyingParty) {
    if (typeof xblToken !== "string" || !xblToken.trim()) throw badRequest("Missing xblToken");
    if (typeof relyingParty !== "string" || !relyingParty.trim()) throw badRequest("Missing relyingParty");
    try {
        const {data} = await http.post("https://xsts.auth.xboxlive.com/xsts/authorize", {
            Properties: {SandboxId: "RETAIL", UserTokens: [xblToken]}, RelyingParty: relyingParty, TokenType: "JWT"
        });
        if (typeof data?.Token !== "string" || !data.Token.trim()) throw badGateway("Invalid XSTS token response");
        return data;
    } catch (err) {
        throw xboxError(err, "Failed to get XSTS token");
    }
}

async function readProfile(user, xboxliveToken, settings, expectedXuid) {
    const url = `https://profile.xboxlive.com/users/${user}/profile/settings?settings=${encodeURIComponent(settings)}`;
    const call = ver => http.get(url, {
        headers: {"x-xbl-contract-version": ver, Authorization: xboxliveToken}
    });
    try {
        const {data, status} = await call(3).catch(err => {
            if (![400, 406].includes(err.response?.status)) throw err;
            return call(2);
        });
        if (status === 204) return {profileUsers: []};
        const users = records(data?.profileUsers, "profile");
        if (users.length > 1) throw badGateway("Unexpected number of Xbox profiles");
        if (users.length) {
            validateXboxUser(users[0].id, expectedXuid ? [expectedXuid] : undefined);
            if (users[0].settings != null) records(users[0].settings, "profile settings");
        }
        return data;
    } catch (err) {
        throw xboxError(err, "Failed to get profile settings");
    }
}

export async function getProfileSettings(xuid, xboxliveToken, settings) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    if (typeof settings !== "string" || !settings.trim()) throw badRequest("Invalid profile settings");
    return cached(["profile", tokenFingerprint(xboxliveToken), xuid, settings],
        () => readProfile(`xuid(${xuid})`, xboxliveToken, settings, xuid), 30000);
}

export async function getAchievements(xuid, xboxliveToken, {titleId, continuationToken} = {}) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    const params = new URLSearchParams();
    if (titleId) params.set("titleId", titleId);
    if (continuationToken) params.set("continuationToken", continuationToken);
    const url = `https://achievements.xboxlive.com/users/xuid(${xuid})/achievements`;
    try {
        const {data} = await http.get(params.size ? `${url}?${params}` : url, {
            headers: {"x-xbl-contract-version": 2, Authorization: xboxliveToken}
        });
        records(data?.achievements ?? data?.titles, "achievements");
        const next = data.pagingInfo?.continuationToken;
        if ((data.pagingInfo != null && !isRecord(data.pagingInfo)) || (next != null && typeof next !== "string")) {
            throw badGateway("Invalid Xbox achievements paging information");
        }
        return data;
    } catch (err) {
        throw xboxError(err, "Failed to get achievements");
    }
}

export async function getPresence(xuid, xboxliveToken) {
    return cached(["presence", tokenFingerprint(xboxliveToken), xuid], async () => {
        try {
            const {data} = await http.get(`https://userpresence.xboxlive.com/users/xuid(${xuid})`, {
                headers: {
                    "x-xbl-contract-version": 3,
                    Authorization: xboxliveToken
                }
            });
            return data;
        } catch (err) {
            throw internal("Failed to get presence", err.response?.data || err.message);
        }
    }, 15000);
}

export async function getPresenceBatch(xuids = [], xboxliveToken, {level = "all", onlineOnly = false, locale} = {}) {
    const users = (xuids || [])
        .filter(Boolean)
        .map(x => String(x))
        .slice(0, 1100);
    if (!users.length) return {people: []};

    const url = "https://userpresence.xboxlive.com/users/batch";
    const body = {users, level, onlineOnly};

    try {
        const {data} = await http.post(url, body, {
            headers: {
                Authorization: xboxliveToken,
                "x-xbl-contract-version": 3,
                Accept: "application/json",
                "Accept-Language": locale || env.ACCEPT_LANGUAGE || "en-US",
                "Content-Type": "application/json; charset=utf-8"
            }
        });
        return data;
    } catch (err) {
        throw internal("Failed to get batch presence", err.response?.data || err.message);
    }
}

export async function getTitleHub(xuid, xboxliveToken, {
    fields = ["detail", "image", "scid", "achievement"],
    maxItems = 100,
    locale
} = {}) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    if (!xboxliveToken) throw badRequest("xboxliveToken is required");
    const fieldsStr = Array.isArray(fields) ? fields.join(",") : String(fields || "detail");
    const url = `https://titlehub.xboxlive.com/users/xuid(${xuid})/titles/titlehistory/decoration/${encodeURIComponent(fieldsStr)}?maxItems=${encodeURIComponent(maxItems)}`;
    const key = ["titlehub", tokenFingerprint(xboxliveToken), xuid, fieldsStr, maxItems, locale || env.ACCEPT_LANGUAGE || "en-US"];
    return cached(key, async () => {
        try {
            const {data} = await http.get(url, {
                headers: {
                    "x-xbl-contract-version": 2,
                    Accept: "application/json",
                    "Accept-Language": locale || env.ACCEPT_LANGUAGE || "en-US",
                    Authorization: xboxliveToken
                }
            });
            records(data?.titles, "titles");
            return data;
        } catch (err) {
            const status = err.response?.status;
            if (status === 404) {
                return {
                    titles: [], totalCount: 0, note: "No titles found (TitleHub returned 404)"
                };
            }
            throw xboxError(err, "Failed to get titles (titlehub)");
        }
    }, 30000);
}

export async function getXboxStats(xuid, xboxliveToken) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    const url = "https://userstats.xboxlive.com/batch?operation=read";
    const body = {
        requestedusers: [xuid], requestedscids: [{
            scid: "00000000-0000-0000-0000-000073e3c5ef",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }, {
            scid: "00000000-0000-0000-0000-000067b57dac",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }, {
            scid: "00000000-0000-0000-0000-0000717d695f",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }, {
            scid: "00000000-0000-0000-0000-00006bf082d7",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }, {
            scid: "00000000-0000-0000-0000-0000639aa8dd",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }, {
            scid: "00000000-0000-0000-0000-00006cfa0c1e",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }, {
            scid: "4fc10100-5f7a-4470-899b-280835760c07",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }, {
            scid: "00000000-0000-0000-0000-00007a079e33",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }, {
            scid: "00000000-0000-0000-0000-000079dbee96",
            requestedstats: ["MinutesPlayed", "BlockBrokenTotal", "MobKilled.IsMonster.1", "DistanceTravelled"]
        }]
    };
    try {
        const {data} = await http.post(url, body, {
            headers: {
                Authorization: xboxliveToken,
                "Content-Type": "application/json; charset=utf-8",
                "x-xbl-contract-version": "1"
            }
        });
        const users = records(data?.users, "statistics");
        if (users.length > 1) throw badGateway("Unexpected number of Xbox statistics users");
        if (users[0]?.xuid != null) validateXboxUser(users[0].xuid, [xuid]);
        return data;
    } catch (err) {
        throw xboxError(err, "Failed to get xbox stats");
    }
}

export function aggregateXboxStats(raw) {
    const aggregated = {MinutesPlayed: 0, BlockBrokenTotal: 0, "MobKilled.IsMonster.1": 0, DistanceTravelled: 0};
    for (const scid of records(raw.users[0]?.scids ?? [], "statistics SCIDs")) {
        for (const stat of records(scid.stats ?? [], "statistics")) {
            if (typeof stat.statname !== "string" || !Object.hasOwn(aggregated, stat.statname)) continue;
            const value = typeof stat.value === "string" ? Number(stat.value) : stat.value;
            if (Number.isFinite(value)) aggregated[stat.statname] += value;
        }
    }
    return aggregated;
}

export async function resolveXuidByGamertag(gamertag, xboxliveToken) {
    return getXuidByGamertag(gamertag, xboxliveToken);
}

export async function resolveGamertagByXuid(xuid, xboxliveToken) {
    return getGamertagByXuid(xuid, xboxliveToken);
}

export async function getGamertagsBatch(xuids = [], xboxliveToken, locale) {
    const allXuids = (xuids || []).filter(Boolean).map(x => String(x));
    if (!allXuids.length) return {};

    const urlBase = "https://profile.xboxlive.com/users/batch/profile/settings";
    const makeHeaders = (ver) => ({
        "x-xbl-contract-version": ver,
        Accept: "application/json",
        "Accept-Language": locale || env.ACCEPT_LANGUAGE || "en-US",
        Authorization: xboxliveToken,
        "Content-Type": "application/json; charset=utf-8"
    });

    const out = {};
    const MAX_BATCH = 100;

    const mergeUsers = (data) => {
        const users = data?.profileUsers || data?.ProfileUsers || [];
        for (const u of users) {
            const xuid = u?.id;
            const gt = (u?.settings || []).find(s => s.id === "Gamertag")?.value ?? null;
            if (xuid) out[xuid] = gt;
        }
    };

    try {
        for (let i = 0; i < allXuids.length; i += MAX_BATCH) {
            const slice = allXuids.slice(i, i + MAX_BATCH);
            const userIds = slice.map(x => `xuid(${x})`);
            const body = {userIds, settings: ["Gamertag"]};

            let data;
            try {
                const r3 = await http.post(urlBase, body, {headers: makeHeaders(3)});
                data = r3.data;
            } catch (errV3) {
                const s = errV3.response?.status;
                if (s === 400 || s === 401 || s === 403) {
                    try {
                        const r2 = await http.post(urlBase, body, {headers: makeHeaders(2)});
                        data = r2.data;
                    } catch {
                        const rQ = await http.post(`${urlBase}?settings=Gamertag`, {userIds}, {headers: makeHeaders(2)});
                        data = rQ.data;
                    }
                } else {
                    throw errV3;
                }
            }

            mergeUsers(data);
        }

        if (Object.keys(out).length === allXuids.length) return out;
    } catch {
    }

    const CONCURRENCY = 8;
    const queue = [...allXuids];

    const worker = async () => {
        while (queue.length) {
            const x = queue.shift();
            try {
                const url = `https://profile.xboxlive.com/users/xuid(${x})/profile/settings?settings=Gamertag`;
                const {data} = await http.get(url, {headers: makeHeaders(2)});
                const u = data?.profileUsers?.[0];
                const gt = (u?.settings || []).find(s => s.id === "Gamertag")?.value ?? null;
                if (u?.id) out[u.id] = gt;
            } catch {
                try {
                    const url = `https://profile.xboxlive.com/users/xuid(${x})/profile/settings?settings=Gamertag`;
                    const {data} = await http.get(url, {headers: makeHeaders(3)});
                    const u = data?.profileUsers?.[0];
                    const gt = (u?.settings || []).find(s => s.id === "Gamertag")?.value ?? null;
                    if (u?.id) out[u.id] = gt;
                } catch {
                    out[x] ??= null;
                }
            }
        }
    };

    await Promise.all(Array.from({length: 8}, () => worker()));
    return out;
}

function validatePeople(data, requested) {
    const people = records(data?.people ?? data?.People, "people");
    for (const person of people) validateXboxUser(person.xuid, requested);
    return data;
}

async function readPeople(owner, group, xboxliveToken, maxItems, locale) {
    if (!xboxliveToken) throw badRequest("xboxliveToken is required");
    const url = `https://peoplehub.xboxlive.com/users/${owner}/people${group}?maxItems=${encodeURIComponent(maxItems)}`;
    const call = version => http.get(url, {
        headers: {
            "x-xbl-contract-version": version,
            "Accept-Language": locale || env.ACCEPT_LANGUAGE || "en-US",
            Authorization: xboxliveToken
        }
    });
    try {
        const {data} = await call(4).catch(err => {
            if (![400, 406].includes(err.response?.status)) throw err;
            return call(3);
        });
        return validatePeople(data);
    } catch (err) {
        throw xboxError(err, "Failed to get people");
    }
}

export async function getPeople(xboxliveToken, maxItems = 200, locale) {
    return readPeople("me", "", xboxliveToken, maxItems, locale);
}

export async function getPeopleSocial(xuid, xboxliveToken, maxItems = 200, locale) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    return readPeople(`xuid(${xuid})`, "/social", xboxliveToken, maxItems, locale);
}

export async function getPeopleFollowers(xuid, xboxliveToken, maxItems = 200, locale) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    return readPeople(`xuid(${xuid})`, "/followers", xboxliveToken, maxItems, locale);
}

export async function getGameClips(xuid, xboxliveToken, {titleId, max = 24, since, continuationToken} = {}) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    const params = new URLSearchParams();
    params.set("maxItems", String(max));
    if (titleId) params.set("titleId", String(titleId));
    if (since) params.set("startDate", new Date(since).toISOString());
    if (continuationToken) params.set("continuationToken", continuationToken);
    const url = `https://gameclipsmetadata.xboxlive.com/users/xuid(${xuid})/clips?${params.toString()}`;
    try {
        const {data} = await http.get(url, {
            headers: {"x-xbl-contract-version": 2, Authorization: xboxliveToken}
        });
        return data;
    } catch (err) {
        throw xboxError(err, "Failed to get game clips");
    }
}

export async function getXuidByGamertag(gamertag, xboxliveToken, {refresh = false} = {}) {
    if (!gamertag) throw badRequest("gamertag is required");
    const key = ["xuidByGamertag", tokenFingerprint(xboxliveToken), gamertag.toLowerCase()];
    return cached(key, async () => {
        try {
            const data = await readProfile(`gt(${encodeURIComponent(gamertag)})`, xboxliveToken, "Gamertag");
            const user = data.profileUsers[0];
            return user ? String(user.id) : null;
        } catch (err) {
            if (err.status === 404) return null;
            throw err;
        }
    }, 30000, {refresh});
}

export async function getGamertagByXuid(xuid, xboxliveToken) {
    const key = ["gamertagByXuid", tokenFingerprint(xboxliveToken), xuid];
    return cached(key, async () => {
        const data = await getProfileSettings(xuid, xboxliveToken, "Gamertag");
        const settings = data?.profileUsers?.[0]?.settings || [];
        const gt = settings.find(s => s.id === "Gamertag")?.value;
        if (gt != null && typeof gt !== "string") throw badGateway("Invalid Xbox gamertag");
        return gt || null;
    }, 30000);
}

export async function getScreenshots(xuid, xboxliveToken, {titleId, max = 24, since, continuationToken} = {}) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    const params = new URLSearchParams();
    params.set("maxItems", String(max));
    if (titleId) params.set("titleId", String(titleId));
    if (since) params.set("startDate", new Date(since).toISOString());
    if (continuationToken) params.set("continuationToken", continuationToken);
    const url = `https://screenshotsmetadata.xboxlive.com/users/xuid(${xuid})/screenshots?${params.toString()}`;
    try {
        const {data} = await http.get(url, {
            headers: {"x-xbl-contract-version": 2, Authorization: xboxliveToken}
        });
        return data;
    } catch (err) {
        throw xboxError(err, "Failed to get screenshots");
    }
}

export async function searchPeopleHub(query, xboxliveToken, {locale, maxItems = 20} = {}) {
    if (!query) throw badRequest("query is required");
    const params = new URLSearchParams();
    params.set("q", query);
    if (maxItems) params.set("maxItems", String(Math.min(Number(maxItems) || 20, 100)));
    const url = `https://peoplehub.xboxlive.com/users/me/people/search/decoration/detail,preferredColor?${params.toString()}`;
    try {
        const {data} = await http.get(url, {
            headers: {
                Authorization: xboxliveToken,
                Accept: "application/json",
                "Accept-Language": locale || env.ACCEPT_LANGUAGE || "en-US",
                "x-xbl-contract-version": 7
            }
        });
        return validatePeople(data);
    } catch (err) {
        throw xboxError(err, "Failed to search people");
    }
}

export async function getPeopleHubGroup(selector, xboxliveToken, {xuid = "me", locale, maxItems = 200} = {}) {
    if (!selector) throw badRequest("selector is required");
    const owner = xuid === "me" ? "me" : `xuid(${xuid})`;
    const url = `https://peoplehub.xboxlive.com/users/${owner}/people/${selector}/decoration/bio,detail,multiplayerSummary,preferredColor,presenceDetail?maxItems=${encodeURIComponent(maxItems)}`;
    try {
        const {data} = await http.get(url, {
            headers: {
                Authorization: xboxliveToken,
                Accept: "application/json",
                "Accept-Language": locale || env.ACCEPT_LANGUAGE || "en-US",
                "x-xbl-contract-version": 7
            }
        });
        return validatePeople(data);
    } catch (err) {
        throw xboxError(err, `Failed to get people group ${selector}`);
    }
}

export async function getPeopleHubBatch(xuids = [], xboxliveToken, {locale} = {}) {
    if (!Array.isArray(xuids) || xuids.length > 100 || !xuids.every(isXuid)) throw badRequest("Invalid XUID list");
    if (!xuids.length) return {people: []};
    const url = "https://peoplehub.xboxlive.com/users/me/people/batch/decoration/bio,detail,multiplayerSummary,preferredColor,presenceDetail";
    try {
        const {data} = await http.post(url, {xuids}, {
            headers: {
                Authorization: xboxliveToken,
                Accept: "application/json",
                "Accept-Language": locale || env.ACCEPT_LANGUAGE || "en-US",
                "Content-Type": "application/json; charset=utf-8",
                "x-xbl-contract-version": 7
            }
        });
        return validatePeople(data, xuids);
    } catch (err) {
        throw xboxError(err, "Failed to get people batch");
    }
}

export async function getPeopleHubUserByXuid(xuid, xboxliveToken, {locale} = {}) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    const data = await getPeopleHubBatch([xuid], xboxliveToken, {locale});
    const people = data?.people || data?.People || [];
    return people[0] || null;
}

export async function mutateSocialRelationship(xuid, xboxliveToken, action, {locale} = {}) {
    if (!isXuid(xuid)) throw badRequest("Invalid XUID");
    const headers = {
        Authorization: xboxliveToken,
        Accept: "application/json",
        "Accept-Language": locale || env.ACCEPT_LANGUAGE || "en-US",
        "Cache-Control": "no-cache",
        "x-xbl-contract-version": 3
    };

    let method;
    let url;
    if (action === "follow") {
        method = "PUT";
        url = `https://social.xboxlive.com/users/me/people/xuid(${encodeURIComponent(xuid)})`;
    } else if (action === "unfollow") {
        method = "DELETE";
        url = `https://social.xboxlive.com/users/me/people/friends/v2/xuid(${encodeURIComponent(xuid)})?deleteRelationships=follows`;
    } else if (action === "friend") {
        method = "PUT";
        url = `https://social.xboxlive.com/users/me/people/friends/v2/xuid(${encodeURIComponent(xuid)})`;
    } else if (action === "unfriend") {
        method = "DELETE";
        url = `https://social.xboxlive.com/users/me/people/friends/v2/xuid(${encodeURIComponent(xuid)})?deleteRelationships=friends`;
    } else {
        throw badRequest("Unsupported social action");
    }

    try {
        const {data, status} = await http.request({
            method,
            url,
            headers,
            allowEmptyResponse: true,
            validateStatus: s => s === 200 || s === 201 || s === 204
        });
        return {ok: true, status, data: data || null};
    } catch (err) {
        throw xboxError(err, `Failed to ${action} user`);
    }
}

export async function updatePresenceTitle(xuid, xboxliveToken, body = {}, authContext = {}) {
    if (!xuid) throw badRequest("xuid is required");
    const url = `https://userpresence.xboxlive.com/users/xuid(${xuid})/devices/current/titles/current`;
    const {data, status, headers} = await xsapiRequest({
        method: "POST",
        url,
        body,
        contractVersion: 3,
        authContext: {...authContext, xboxliveToken},
        sign: !!authContext.proofKeyJwk,
        validateStatus: s => s === 200 || s === 201
    });
    return {
        ok: true,
        status,
        heartbeatAfter: headers?.["x-heartbeat-after"] ? Number(headers["x-heartbeat-after"]) : undefined,
        data: data || null
    };
}

export async function removePresenceTitle(xuid, xboxliveToken, authContext = {}) {
    if (!xuid) throw badRequest("xuid is required");
    const url = `https://userpresence.xboxlive.com/users/xuid(${xuid})/devices/current/titles/current`;
    const {data, status} = await xsapiRequest({
        method: "DELETE",
        url,
        contractVersion: 3,
        authContext: {...authContext, xboxliveToken},
        sign: !!authContext.proofKeyJwk,
        validateStatus: s => s === 200 || s === 204
    });
    return {ok: true, status, data: data || null};
}
