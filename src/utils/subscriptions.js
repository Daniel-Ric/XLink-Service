import {badGateway} from "./httpError.js";

const names = new Map([
    ["csb", "Marketplace Pass"],
    ["marketplacepass", "Marketplace Pass"],
    ["MarketplacePass", "Marketplace Pass"],
    ["realms2Player", "Realms (2 players)"],
    ["Realms2Player", "Realms (2 players)"],
    ["realms10Player", "Realms (10 players)"],
    ["Realms10Player", "Realms (10 players)"]
]);
const fields = ["id", "sku", "expirationDate", "friendlyId", "marketplace"];

function subscriptionObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value) || value.error != null) {
        throw badGateway("Minecraft returned an invalid subscription response");
    }
    return value;
}

function subscriptionList(info, key, source) {
    if (info == null) return null;
    const entries = subscriptionObject(info)[key];
    if (entries == null) return null;
    if (!Array.isArray(entries)) throw badGateway("Minecraft returned an invalid subscription list");
    return entries.map(entry => {
        subscriptionObject(entry);
        const row = {sources: [source]};
        for (const field of fields) {
            if (entry[field] != null && typeof entry[field] !== "string") {
                throw badGateway("Minecraft returned an invalid subscription field");
            }
            row[field] = entry[field] ?? null;
        }
        return row;
    });
}

function activeSubscriptions(platform, global) {
    if (!platform && !global) return null;
    const active = [];
    const byId = new Map();
    for (const row of [...(platform || []), ...(global || [])]) {
        const previous = byId.get(row.id);
        if (!previous) {
            active.push(row);
            if (row.id?.trim()) byId.set(row.id, row);
            continue;
        }
        const [source] = row.sources;
        if (!previous.sources.includes(source)) previous.sources.push(source);
        for (const field of fields) previous[field] ??= row[field];
    }
    return active;
}

export function parseSubscriptionState(result) {
    subscriptionObject(result);
    const state = "statesWrapper" in result ? subscriptionObject(result.statesWrapper) : result;
    const overview = subscriptionObject(state.subscriptionOverviewMap);
    const products = Object.entries(overview).map(([type, product]) => {
        const {platformSubscriptionInfo, globalSubscriptionInfo} = subscriptionObject(product);
        const platform = subscriptionList(platformSubscriptionInfo, "currentlyActiveSubscriptions", "platform");
        const global = subscriptionList(globalSubscriptionInfo, "currentlyActiveSubscriptions", "global");
        const expired = subscriptionList(globalSubscriptionInfo, "expiredSubscriptions", "global");
        return {type, name: names.get(type) || type, active: activeSubscriptions(platform, global), expired};
    });
    return {products};
}
