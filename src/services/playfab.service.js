import {env} from "../config/env.js";
import {badGateway, badRequest, forbidden, notFound, tooManyRequests, unauthorized} from "../utils/httpError.js";
import {createHttp} from "../utils/http.js";
import {cached} from "../utils/cache.js";
import {tokenFingerprint} from "../utils/tokenBinding.js";
import {getXuidByGamertag} from "./xbox.service.js";

const http = createHttp(env.HTTP_TIMEOUT_MS);

async function lookupTitlePlayer(xuid, entityToken, titleId) {
    const base = `https://${titleId}.playfabapi.com`;
    const config = {headers: {"X-EntityToken": entityToken}, maxRedirects: 0};
    const {data} = await http.post(`${base}/Profile/GetTitlePlayersFromXboxLiveIDs`, {
        XboxLiveIds: [xuid], Sandbox: "RETAIL"
    }, config);
    const accounts = data?.data?.TitlePlayerAccounts;
    if (!accounts || typeof accounts !== "object" || Array.isArray(accounts)) {
        throw badGateway("Invalid PlayFab player mapping");
    }
    return accounts[xuid]?.TitlePlayerAccountId;
}

export async function resolvePlayerId(gamertag, xboxliveToken, entityToken, {refresh = false} = {}) {
    if (!xboxliveToken) throw badRequest("Missing x-xbl-token header");
    if (!entityToken) throw badRequest("Missing PlayFab entity token");
    const xuid = await getXuidByGamertag(gamertag, xboxliveToken, {refresh});
    if (!xuid) throw notFound("Gamertag not found");
    if (typeof xuid !== "string" || !/^\d{1,20}$/.test(xuid)) throw badGateway("Invalid Xbox account ID");
    const titleId = resolvePlayFabTitleId();
    const key = ["titlePlayer", titleId, tokenFingerprint(entityToken), xuid];
    const lookup = async () => {
        let id;
        try {
            id = await lookupTitlePlayer(xuid, entityToken, titleId);
        } catch (err) {
            const status = err.response?.status;
            if (status === 401) throw unauthorized("Invalid PlayFab entity token");
            if (status === 403) throw forbidden("PlayFab player lookup denied");
            if (status === 429) throw tooManyRequests("PlayFab player lookup rate limit exceeded");
            throw badGateway("Failed to resolve PlayFab player");
        }
        if (id == null) throw notFound("No Minecraft player linked to this Xbox account");
        if (typeof id !== "string" || !/^[a-f0-9]{16}$/i.test(id)) throw badGateway("Invalid Minecraft player ID");
        return id.toUpperCase();
    };
    const targetId = await cached(key, lookup, 30000, {refresh});
    return {gamertag, xuid, targetId};
}

export function resolvePlayFabTitleId(titleId = env.PLAYFAB_TITLE_ID) {
    if (!titleId) throw badRequest("PLAYFAB_TITLE_ID missing. Set it in .env");
    return titleId;
}

export async function loginWithXbox(xstsToken, titleId = env.PLAYFAB_TITLE_ID) {
    const data = await readPlayFab("Client/LoginWithXbox", {
        TitleId: resolvePlayFabTitleId(titleId),
        XboxToken: xstsToken,
        CreateAccount: true,
        InfoRequestParameters: {GetUserAccountInfo: true}
    }, {}, "login", titleId);
    if (typeof data?.SessionTicket !== "string" || !data.SessionTicket.trim() ||
        typeof data.PlayFabId !== "string" || !data.PlayFabId.trim()) {
        throw badGateway("PlayFab returned an invalid login response");
    }
    return data;
}

async function readPlayFab(path, body, headers, resource, titleId = env.PLAYFAB_TITLE_ID) {
    const url = `https://${resolvePlayFabTitleId(titleId)}.playfabapi.com/${path}`;
    try {
        const {data} = await http.post(url, body, {
            headers: {"Content-Type": "application/json", Accept: "application/json", ...headers},
            maxRedirects: 0
        });
        return data?.data;
    } catch (err) {
        const status = err.response?.status;
        const message = `Failed to get PlayFab ${resource}`;
        if (status === 401) throw unauthorized(message);
        if (status === 403) throw forbidden(message);
        if (status === 429) {
            const retryAfter = Number(err.response.headers?.["retry-after"] ?? err.response.data?.retryAfterSeconds);
            throw tooManyRequests(message, {retryAfter});
        }
        if (status >= 400 && status < 500) throw badRequest(message);
        throw badGateway(message);
    }
}

export async function getEntityToken(sessionTicket, entity, titleId = env.PLAYFAB_TITLE_ID) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const data = await readPlayFab("Authentication/GetEntityToken", entity ? {Entity: entity} : {}, {
        "X-Authorization": sessionTicket
    }, "EntityToken", titleId);
    const player = playerEntity(data);
    if (player.Type !== (entity?.Type || "title_player_account") ||
        (entity && player.Id.toUpperCase() !== entity.Id.toUpperCase())) {
        throw badGateway("PlayFab returned a different player entity");
    }
    return data;
}

export async function getInventoryEntity(sessionTicket, sessionPlayerId, {entityType = "master_player_account", playFabId} = {}) {
    if (entityType === "title_player_account") {
        if (playFabId) throw badRequest("playFabId requires master_player_account");
        return getEntityToken(sessionTicket);
    }
    const id = sessionPlayerId || (await getPlayFabAccountInfo(sessionTicket)).AccountInfo.PlayFabId;
    if (typeof id !== "string" || !id.trim()) throw badGateway("PlayFab account ID missing");
    if (playFabId && id.toUpperCase() !== playFabId.toUpperCase()) {
        throw forbidden("playFabId does not match the authenticated account");
    }
    return getEntityToken(sessionTicket, {Type: "master_player_account", Id: id});
}

function isRecord(item) {
    return item != null && typeof item === "object" && !Array.isArray(item);
}

function playerEntity(entityData) {
    const {Type, Id} = entityData?.Entity || {};
    if (!["title_player_account", "master_player_account"].includes(Type) || typeof Id !== "string" || !Id.trim() ||
        typeof entityData?.EntityToken !== "string" || !entityData.EntityToken.trim()) {
        throw badGateway("Invalid PlayFab player entity");
    }
    return {Type, Id};
}

export async function getPlayFabInventory(entityData, {collectionId = "default", count = 50, continuationToken} = {}, titleId = env.PLAYFAB_TITLE_ID) {
    const body = {Entity: playerEntity(entityData), CollectionId: collectionId, Count: count};
    if (continuationToken) body.ContinuationToken = continuationToken;
    const data = await readPlayFab("Inventory/GetInventoryItems", body, {
        "X-EntityToken": entityData.EntityToken
    }, "inventory", titleId);
    if (!Array.isArray(data?.Items) || !data.Items.every(isRecord) ||
        (data.ContinuationToken != null && typeof data.ContinuationToken !== "string")) {
        throw badGateway("Invalid PlayFab inventory");
    }
    return data;
}

export async function getPlayFabAccountInfo(sessionTicket) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const data = await readPlayFab("Client/GetAccountInfo", {}, {"X-Authorization": sessionTicket}, "account info");
    if (!isRecord(data?.AccountInfo)) throw badGateway("Invalid PlayFab account info");
    return data;
}

export async function getPlayFabPlayerProfile(sessionTicket, playFabId) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const body = playFabId ? {PlayFabId: playFabId} : {};
    const data = await readPlayFab("Client/GetPlayerProfile", body, {"X-Authorization": sessionTicket}, "player profile");
    if (!isRecord(data?.PlayerProfile)) throw badGateway("Invalid PlayFab player profile");
    return data;
}

export async function getPlayFabCatalog(sessionTicket, catalogVersion) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const body = catalogVersion ? {CatalogVersion: catalogVersion} : {};
    const data = await readPlayFab("Client/GetCatalogItems", body, {"X-Authorization": sessionTicket}, "catalog");
    if (!Array.isArray(data?.Catalog) || !data.Catalog.every(isRecord)) throw badGateway("Invalid PlayFab catalog");
    return data;
}

async function getPlayerData(path, sessionTicket, keys, playFabId) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const body = keys?.length ? {Keys: keys} : {};
    if (playFabId) body.PlayFabId = playFabId;
    const data = await readPlayFab(path, body, {"X-Authorization": sessionTicket}, "data");
    if (!isRecord(data?.Data)) throw badGateway("Invalid PlayFab data");
    return data;
}

export async function getPlayFabTitleData(sessionTicket, keys) {
    return getPlayerData("Client/GetTitleData", sessionTicket, keys);
}

export async function getPlayFabUserData(sessionTicket, keys, playFabId) {
    return getPlayerData("Client/GetUserData", sessionTicket, keys, playFabId);
}

export async function getPlayFabUserReadOnlyData(sessionTicket, keys, playFabId) {
    return getPlayerData("Client/GetUserReadOnlyData", sessionTicket, keys, playFabId);
}
