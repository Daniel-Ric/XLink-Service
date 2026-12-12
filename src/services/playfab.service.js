import {env} from "../config/env.js";
import {badGateway, badRequest, forbidden, internal, notFound, tooManyRequests, unauthorized} from "../utils/httpError.js";
import {createHttp, UPSTREAM_INVALID_SUCCESS} from "../utils/http.js";
import {cached} from "../utils/cache.js";
import {tokenFingerprint} from "../utils/tokenBinding.js";
import {getXuidByGamertag} from "./xbox.service.js";

const http = createHttp(env.HTTP_TIMEOUT_MS);

async function lookupTitlePlayer(xuid, entityToken, titleId) {
    const base = `https://${titleId}.playfabapi.com`;
    const config = {headers: {"X-EntityToken": entityToken}, maxRedirects: 0};
    try {
        const {data} = await http.post(`${base}/Client/GetPlayFabIDsFromXboxLiveIDs`, {
            XboxLiveAccountIDs: [xuid], Sandbox: "RETAIL"
        }, config);
        const entries = data?.data?.Data;
        if (Array.isArray(entries) && entries.length === 1) {
            const entry = entries[0];
            const account = entry?.XboxLiveAccountID ?? entry?.XboxLiveAccountId;
            if (account == null || account === xuid) {
                const id = entry?.TitlePlayerAccount?.Id;
                if (id != null) return id;
            }
        }
    } catch (err) {
        if (![400, 401, 403, 404].includes(err.response?.status)) throw err;
    }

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
    const resolvedTitleId = resolvePlayFabTitleId(titleId);
    const baseUrl = `https://${resolvedTitleId}.playfabapi.com/Client/LoginWithXbox`;
    try {
        const {data} = await http.post(baseUrl, {
            TitleId: titleId,
            XboxToken: xstsToken,
            CreateAccount: true,
            InfoRequestParameters: {GetUserAccountInfo: true}
        }, {headers: {"Content-Type": "application/json", Accept: "application/json"}});
        return data.data;
    } catch (err) {
        if (err.code === UPSTREAM_INVALID_SUCCESS) {
            throw badGateway("PlayFab returned an invalid login response", err.message);
        }
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to login with Xbox (PlayFab)", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to login with Xbox (PlayFab)", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to login with Xbox (PlayFab)", detail);
        }
        throw internal("Failed to login with Xbox (PlayFab)", detail);
    }
}

export async function getEntityToken(sessionTicket, entity, titleId = env.PLAYFAB_TITLE_ID) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const resolvedTitleId = resolvePlayFabTitleId(titleId);
    const url = `https://${resolvedTitleId}.playfabapi.com/Authentication/GetEntityToken`;
    try {
        const {data} = await http.post(url, entity ? {Entity: entity} : {}, {
            headers: {
                "Content-Type": "application/json", "X-Authorization": sessionTicket, Accept: "application/json"
            }
        });
        return data.data;
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to get PlayFab EntityToken", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get PlayFab EntityToken", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to get PlayFab EntityToken", detail);
        }
        throw internal("Failed to get PlayFab EntityToken", detail);
    }
}

export async function getPlayFabInventory(entityToken, entityId, entityType = "title_player_account", collectionId = "default", count = 50, titleId = env.PLAYFAB_TITLE_ID) {
    if (!entityToken || !entityId) throw badRequest("entityToken and entityId are required");
    const resolvedTitleId = resolvePlayFabTitleId(titleId);
    const url = `https://${resolvedTitleId}.playfabapi.com/Inventory/GetInventoryItems`;
    try {
        const {data} = await http.post(url, {
            Entity: {Type: entityType, Id: entityId}, CollectionId: collectionId, Count: count
        }, {headers: {"Content-Type": "application/json", "X-EntityToken": entityToken, Accept: "application/json"}});
        return data.data;
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to get PlayFab inventory", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get PlayFab inventory", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to get PlayFab inventory", detail);
        }
        throw internal("Failed to get PlayFab inventory", detail);
    }
}

export async function getPlayFabAccountInfo(sessionTicket) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const url = `https://${env.PLAYFAB_TITLE_ID}.playfabapi.com/Client/GetAccountInfo`;
    try {
        const {data} = await http.post(url, {}, {
            headers: {
                "Content-Type": "application/json", "X-Authorization": sessionTicket, Accept: "application/json"
            }
        });
        return data.data;
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to get PlayFab account info", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get PlayFab account info", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to get PlayFab account info", detail);
        }
        throw internal("Failed to get PlayFab account info", detail);
    }
}

export async function getPlayFabPlayerProfile(sessionTicket, playFabId) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const url = `https://${env.PLAYFAB_TITLE_ID}.playfabapi.com/Client/GetPlayerProfile`;
    try {
        const body = playFabId ? {PlayFabId: playFabId} : {};
        const {data} = await http.post(url, body, {
            headers: {
                "Content-Type": "application/json", "X-Authorization": sessionTicket, Accept: "application/json"
            }
        });
        return data.data;
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to get PlayFab player profile", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get PlayFab player profile", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to get PlayFab player profile", detail);
        }
        throw internal("Failed to get PlayFab player profile", detail);
    }
}

export async function getPlayFabCatalog(sessionTicket, catalogVersion) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const url = `https://${env.PLAYFAB_TITLE_ID}.playfabapi.com/Client/GetCatalogItems`;
    try {
        const {data} = await http.post(url, catalogVersion ? {CatalogVersion: catalogVersion} : {}, {
            headers: {
                "Content-Type": "application/json", "X-Authorization": sessionTicket, Accept: "application/json"
            }
        });
        return data.data;
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to get PlayFab catalog", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get PlayFab catalog", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to get PlayFab catalog", detail);
        }
        throw internal("Failed to get PlayFab catalog", detail);
    }
}

export async function getPlayFabTitleData(sessionTicket, keys) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const url = `https://${env.PLAYFAB_TITLE_ID}.playfabapi.com/Client/GetTitleData`;
    try {
        const {data} = await http.post(url, keys?.length ? {Keys: keys} : {}, {
            headers: {
                "Content-Type": "application/json", "X-Authorization": sessionTicket, Accept: "application/json"
            }
        });
        return data.data;
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to get PlayFab title data", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get PlayFab title data", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to get PlayFab title data", detail);
        }
        throw internal("Failed to get PlayFab title data", detail);
    }
}

export async function getPlayFabUserData(sessionTicket, keys, playFabId) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const url = `https://${env.PLAYFAB_TITLE_ID}.playfabapi.com/Client/GetUserData`;
    try {
        const body = {};
        if (Array.isArray(keys) && keys.length) body.Keys = keys;
        if (playFabId) body.PlayFabId = playFabId;
        const {data} = await http.post(url, body, {
            headers: {
                "Content-Type": "application/json", "X-Authorization": sessionTicket, Accept: "application/json"
            }
        });
        return data.data;
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to get PlayFab user data", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get PlayFab user data", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to get PlayFab user data", detail);
        }
        throw internal("Failed to get PlayFab user data", detail);
    }
}

export async function getPlayFabUserReadOnlyData(sessionTicket, keys, playFabId) {
    if (!sessionTicket) throw badRequest("sessionTicket is required");
    const url = `https://${env.PLAYFAB_TITLE_ID}.playfabapi.com/Client/GetUserReadOnlyData`;
    try {
        const body = {};
        if (Array.isArray(keys) && keys.length) body.Keys = keys;
        if (playFabId) body.PlayFabId = playFabId;
        const {data} = await http.post(url, body, {
            headers: {
                "Content-Type": "application/json", "X-Authorization": sessionTicket, Accept: "application/json"
            }
        });
        return data.data;
    } catch (err) {
        const status = err.response?.status;
        const detail = err.response?.data || err.message;
        if (status === 401) {
            throw unauthorized("Failed to get PlayFab read-only user data", detail);
        }
        if (status === 403) {
            throw forbidden("Failed to get PlayFab read-only user data", detail);
        }
        if (status && status >= 400 && status < 500) {
            throw badRequest("Failed to get PlayFab read-only user data", detail);
        }
        throw internal("Failed to get PlayFab read-only user data", detail);
    }
}
