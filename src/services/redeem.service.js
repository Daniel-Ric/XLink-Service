import {randomBytes, randomUUID} from "node:crypto";
import jwt from "jsonwebtoken";
import {env} from "../config/env.js";
import {createHttp} from "../utils/http.js";
import {badGateway, forbidden, HttpError, unauthorized} from "../utils/httpError.js";

const entitlementHosts = {
    "20CA2": "https://entitlements.mktpl.minecraft-services.net",
    E9D1: "https://entitlements.dev-593aa568.mktpl.minecraft-services.net"
};
const storeRoot = "https://store.mktpl.minecraft-services.net/api/v2.0/layout/pages/MultiItemPage_StoreRoot";
const http = createHttp(env.HTTP_TIMEOUT_MS);
const marketplaceCodes = new Set([
    "AlreadyRedeemed", "NotEligibleForRedemption", "RedeemConflict", "InvalidToken", "TokenNotFound", "RateLimited"
]);

export function createMarketplaceSession(mcToken, xuid) {
    const raw = /^MCToken ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(mcToken)?.[1];
    let claims;
    try {
        claims = raw && jwt.decode(raw);
    } catch {
        throw unauthorized("Missing, invalid or expired Minecraft token");
    }
    if (!claims || !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) {
        throw unauthorized("Missing, invalid or expired Minecraft token");
    }
    if (claims.xid !== xuid) throw forbidden("Minecraft token belongs to a different account");

    let properties = claims.prop;
    if (typeof properties === "string") {
        try {
            properties = JSON.parse(properties);
        } catch {
            throw unauthorized("Invalid Minecraft token properties");
        }
    }
    const titleId = typeof properties?.tid === "string" ? properties.tid.toUpperCase() : "";
    if (!Object.hasOwn(entitlementHosts, titleId) || titleId !== env.PLAYFAB_TITLE_ID.toUpperCase()) {
        throw forbidden("Minecraft token title does not match the configured Marketplace");
    }
    if (claims.plat !== "Windows10" || claims.dtyp !== "win10"
        || typeof claims.did !== "string" || !/^[a-f0-9-]{32,36}$/i.test(claims.did)
        || typeof claims.ver !== "string" || !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(claims.ver)) {
        throw forbidden("Minecraft token is missing the supported Windows Marketplace context");
    }

    if (!env.MC_REDEEM_CLIENT_BRANCH || !env.MC_REDEEM_CLIENT_REF) {
        throw new HttpError(503, "Marketplace client build is not configured", undefined, "MARKETPLACE_NOT_CONFIGURED");
    }
    return {
        titleId,
        xuid,
        clientId: claims.did,
        version: claims.ver,
        flags: typeof claims.qfl === "string" ? claims.qfl.split(",").map(flag => flag.trim()) : [],
        deviceSessionId: randomUUID(),
        correlationId: randomBytes(12).toString("base64"),
        sequence: 0
    };
}

function requestContext(session, mcToken, purchaseToken) {
    const seq = ++session.sequence;
    const headers = {
        Authorization: mcToken,
        Accept: "application/json",
        "User-Agent": "libhttpclient/1.0.0.0",
        "client-version": session.version,
        "client-branch": env.MC_REDEEM_CLIENT_BRANCH,
        "client-ref": env.MC_REDEEM_CLIENT_REF,
        "session-id": session.deviceSessionId,
        "x-authorization-muid": session.clientId.toUpperCase(),
        "x-clientplatform": "Windows",
        "ms-cv": `${session.correlationId}.${seq}`
    };
    if (purchaseToken) headers.microsoftpurchasingtoken = purchaseToken;
    const customTags = {
        BuildPlat: 8,
        ClientId: session.clientId,
        DeviceSessionId: session.deviceSessionId,
        DnAPlat: "Win,D,,GC",
        TitleId: session.titleId,
        Xuid: session.xuid,
        editionType: "win10",
        Seq: seq
    };
    return {headers, customTags};
}

function unknownOutcome(stage, timeout = false) {
    const error = new HttpError(timeout ? 504 : 502, "Marketplace transaction outcome is unknown", {stage}, "MARKETPLACE_OUTCOME_UNKNOWN");
    error.exposeDetails = true;
    return error;
}

async function marketplaceRequest({method, url, data, headers, stage}) {
    try {
        const response = await http.request({
            method, url, data, maxRedirects: 0,
            headers: data ? {...headers, "Content-Type": "application/json"} : headers
        });
        const result = response.data?.result;
        if (!result || typeof result !== "object" || Array.isArray(result) ||
            result.error != null || result.errorMessage != null || result.success === false || response.data.success === false) {
            if (stage === "layout") throw badGateway("Invalid Marketplace store layout");
            throw unknownOutcome(stage);
        }
        if (stage === "prepare" && (response.status !== 200 ||
            (result.tokenType == null && !Array.isArray(result.products)) ||
            (result.products != null && !Array.isArray(result.products)))) throw unknownOutcome(stage);
        return response.data;
    } catch (error) {
        if (error instanceof HttpError) throw error;
        const status = error.response?.status;
        if (status >= 400 && status < 500) {
            const upstream = error.response.data;
            const code = marketplaceCodes.has(upstream?.code) ? upstream.code : `UPSTREAM_${status}`;
            const locKey = upstream?.customData?.locKey;
            const retryAfter = error.response.headers?.["retry-after"];
            const details = {
                stage,
                ...(typeof locKey === "string" && /^Marketplace\.Redeem\.Error\.[A-Za-z0-9_.-]{1,120}$/.test(locKey) && {locKey}),
                ...(status === 429 && /^\d{1,8}$/.test(retryAfter) && {retryAfter: Number(retryAfter)})
            };
            const mapped = new HttpError(status, "Marketplace rejected the request", details, code);
            mapped.exposeDetails = true;
            throw mapped;
        }
        if (method === "get") throw badGateway("Failed to load the Marketplace store layout");
        throw unknownOutcome(stage, error.code === "ECONNABORTED" || error.code === "ETIMEDOUT");
    }
}

function transactionUrl(session, path) {
    return `${entitlementHosts[session.titleId]}/api/v1.0/transaction/${path}`;
}

function transactionResult(data, stage) {
    const {failed, succeeded} = data?.result || {};
    if (!Array.isArray(failed) || !Array.isArray(succeeded)) throw unknownOutcome(stage);
    return {failed, succeeded};
}

export async function prepareRedeem(session, mcToken, code) {
    const {headers} = requestContext(session, mcToken);
    await marketplaceRequest({
        method: "post", url: transactionUrl(session, "prepare-redeem"),
        data: {tokenIdentifierValue: code}, headers, stage: "prepare"
    });
}

export async function claimRedeem(session, mcToken, purchaseToken) {
    const {headers, customTags} = requestContext(session, mcToken, purchaseToken);
    const data = await marketplaceRequest({
        method: "post", url: transactionUrl(session, "redeem/xbox"), headers, stage: "claim",
        data: {
            CustomTags: customTags,
            Redemption: {
                MarketplaceData: {
                    userId: session.xuid,
                    xboxAuthentication: {XboxToken: purchaseToken}
                }
            }
        }
    });
    return transactionResult(data, "claim");
}

export async function syncRedeemReceipt(session, mcToken, purchaseInfo) {
    const {headers, customTags} = requestContext(session, mcToken);
    customTags.CorrelationId = purchaseInfo.correlationId;
    const data = await marketplaceRequest({
        method: "put", url: transactionUrl(session, "redeem"), headers, stage: "receipt",
        data: {customTags, purchaseInfo}
    });
    return transactionResult(data, "receipt");
}

export async function getRedeemAvailability(session, mcToken) {
    if (session.titleId !== "20CA2") {
        throw forbidden("Store layout is only available for the configured production Marketplace");
    }
    const {headers} = requestContext(session, mcToken);
    const data = await marketplaceRequest({method: "get", url: storeRoot, headers, stage: "layout"});
    if (!Array.isArray(data?.result?.layout)) throw badGateway("Invalid Marketplace store layout");
    const flagEnabled = session.flags.includes("mc-show-redeem-button");
    const layoutVisible = data.result.layout.some(section =>
        Array.isArray(section?.rows) && section.rows.some(row =>
            Array.isArray(row?.components) && row.components.some(component =>
                (component?.$type === "TopBarRedeemComponent" || component?.type === "topBarRedeemComp")
                && component.isVisible === true
            )
        )
    );
    return {visible: flagEnabled && layoutVisible, flagEnabled, layoutVisible};
}
