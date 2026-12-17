import {env} from "../config/env.js";
import {createHttp} from "../utils/http.js";
import {badGateway, badRequest, conflict, forbidden, notFound, tooManyRequests, unauthorized} from "../utils/httpError.js";
import {assertTokenBinding} from "../utils/tokenBinding.js";
import {getXSTSToken} from "./xbox.service.js";

const REALMS_RELYING_PARTY = "https://pocket.realms.minecraft.net/";
const REALMS_BASE = "https://bedrock.frontendlegacy.realms.minecraft-services.net";
const http = createHttp(env.HTTP_TIMEOUT_MS);

async function realmsAuthorization({xblToken, user}) {
    if (!xblToken) throw badRequest("Missing x-xbl-user-token header");
    assertTokenBinding(user, "xblUser", xblToken);
    const token = await getXSTSToken(xblToken, REALMS_RELYING_PARTY);
    const identity = token.DisplayClaims?.xui?.[0];
    if (identity?.xid != null && identity.xid !== user.xuid) throw forbidden("Realms account mismatch");
    const uhs = identity?.uhs ?? user.uhs;
    if (typeof uhs !== "string" || !/^\d+$/.test(uhs) || !/^[\x21-\x7e]+$/.test(token.Token) ||
        !(Date.parse(token.NotAfter) > Date.now())) {
        throw badGateway("Invalid Realms XSTS response");
    }
    return `XBL3.0 x=${uhs};${token.Token}`;
}

async function requestInvites(authorization, method, path) {
    try {
        return await http.request({
            method,
            url: `${REALMS_BASE}/invites/${path}`,
            maxRedirects: 0,
            allowEmptyResponse: method !== "GET",
            headers: {
                Authorization: authorization,
                Accept: "application/json",
                Charset: "utf-8",
                "Client-Version": env.MC_GAME_VERSION,
                "X-ClientPlatform": "Windows",
                "X-NetworkProtocolVersion": env.MC_NETWORK_PROTOCOL_VERSION,
                "Content-Type": method === "GET" ? "application/json" : false
            }
        });
    } catch (err) {
        const status = err.response?.status;
        if (status === 401) throw unauthorized("Invalid Realms token");
        if (status === 403) throw forbidden("Realms invitation access denied");
        if (status === 404) throw notFound("Realms invitation not found");
        if (status === 409) throw conflict("Realms invitation state changed");
        if (status === 429) throw tooManyRequests("Realms invitation rate limit exceeded");
        if (status >= 400 && status < 500) throw badRequest("Realms invitation request rejected");
        throw badGateway("Realms invitation request failed");
    }
}

async function listInvites(authorization, pendingOnly) {
    const {data} = await requestInvites(authorization, "GET", pendingOnly ? "pending" : "all");
    if (!Array.isArray(data?.invites) || data.invites.some(invite =>
        typeof invite?.invitationId !== "string" || !invite.invitationId.trim())) {
        throw badGateway("Invalid Realms invitation response");
    }
    return {invites: data.invites};
}

export async function getInboxInvites(auth, {pendingOnly = false} = {}) {
    return listInvites(await realmsAuthorization(auth), pendingOnly);
}

export async function updateInboxInvite(auth, action, {invitationId, confirm}) {
    if (confirm !== true) throw badRequest("Realms invitation action requires confirm: true");
    if (!["accept", "reject", "delete"].includes(action)) throw badRequest("Invalid Realms invitation action");
    if (typeof invitationId !== "string" || !/^[a-zA-Z0-9_-]{1,256}$/.test(invitationId)) {
        throw badRequest("Invalid invitationId");
    }
    const authorization = await realmsAuthorization(auth);
    const deleting = action === "delete";
    if (deleting) {
        const {invites} = await listInvites(authorization, false);
        const invite = invites.find(item => item.invitationId === invitationId);
        if (!invite) throw notFound("Realms invitation not found");
        if (!["ACCEPTED", "REJECTED", "EXPIRED"].includes(invite.status)) {
            throw conflict("Only completed Realms invitations can be deleted");
        }
    }
    const {status} = await requestInvites(authorization, deleting ? "DELETE" : "PUT", `${deleting ? "invite" : action}/${invitationId}`);
    return {invitationId, action, status};
}
