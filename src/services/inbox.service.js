import {badGateway, badRequest, conflict, notFound} from "../utils/httpError.js";
import {
    inboxMessageKey,
    marketplaceInboxMessages,
    retrieveMarketplaceMessages,
    sendMarketplaceMessageEvents,
    startMarketplaceMessagingSession
} from "./minecraft.service.js";
import {getInboxInvites} from "./inboxInvites.service.js";

const day = 86400000;
const pageLimit = 100;
const optionNames = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

function categoryKey(value) {
    if (typeof value !== "string" || !value.trim()) throw badGateway("Missing inbox category");
    return value.toLowerCase().replace(/\s/g, "");
}

function cursor(value) {
    if (value == null || value === "") return null;
    if (typeof value !== "string" || value.length > 65536) throw badGateway("Invalid inbox continuation token");
    return value;
}

function validateTotals(summary) {
    for (const count of [summary?.totalNumberOfMessages, summary?.totalNumberOfUnreadMessages]) {
        if (count != null && (!Number.isSafeInteger(count) || count < 0)) throw badGateway("Invalid inbox count");
    }
}

function categoryData(type, summary = {}) {
    validateTotals(summary);
    const info = summary.categoryInfo ?? {};
    const key = categoryKey(type);
    return {
        type: key,
        name: info.name || type,
        imageUrl: info.image?.url ?? null,
        canDeleteMessages: info.canDeleteMessages ?? key !== "gifts",
        totalNumberOfMessages: summary.totalNumberOfMessages,
        totalNumberOfUnreadMessages: summary.totalNumberOfUnreadMessages,
        continuationToken: cursor(summary.continuationToken),
        messages: []
    };
}

function timestamp(value) {
    if (typeof value === "number") return value < 1e12 ? value * 1000 : value;
    return Date.parse(value);
}

function inboxMessage(message, category, now) {
    const received = timestamp(message.dateReceived);
    const expires = timestamp(message.expirationDate);
    const days = Number.isFinite(expires) ? Math.max(0, (expires - now) / day) : null;
    const recent = Math.floor(now / day) - Math.floor(received / day) <= 7;
    const feedback = message.template === "SentimentQuestion";
    const options = feedback ? optionNames.map(name => "sentimentOption" + name)
        .map(id => ({id, text: message.messageText?.[id] ?? message[id]}))
        .filter(option => typeof option.text === "string" && option.text.trim()) : undefined;
    return {
        ...message,
        inboxCategory: message.inboxCategory || category.type,
        read: message.status !== "Unread",
        expired: days === 0,
        expiryDaysLeft: days >= 1 ? Math.floor(days) : days,
        section: feedback ? "sentiment" : recent ? "recent" : "history",
        canDelete: category.canDeleteMessages === true && category.type !== "invites",
        ...(feedback ? {options} : {})
    };
}

function addMessages(category, messages, seen, now) {
    for (const message of messages) {
        const key = inboxMessageKey(message);
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        category.messages.push(inboxMessage(message, category, now));
    }
}

async function loadCategory(mcToken, session, category, seen, now) {
    const visited = new Set();
    const missingPage = !category.messages.length && category.totalNumberOfMessages !== 0 && category.type !== "invites";
    while ((category.continuationToken || (missingPage && !visited.size)) && visited.size < pageLimit) {
        const token = category.continuationToken;
        if (visited.has(token)) break;
        visited.add(token);
        const page = await retrieveMarketplaceMessages(mcToken, {
            sessionId: session.sessionId,
            sessionHeaderId: session.sessionHeaderId,
            category: category.type,
            continuationToken: token
        });
        session.sessionHeaderId = page.sessionHeaderId;
        const result = page.data.result;
        const messages = marketplaceInboxMessages(result).filter(message =>
            !message.inboxCategory || categoryKey(message.inboxCategory) === category.type);
        addMessages(category, messages, seen, now);
        category.continuationToken = cursor(result.continuationToken);
    }
}

export async function getMarketplaceInbox(mcToken, options = {}, auth) {
    const filter = options.category && categoryKey(options.category);
    if (options.includeInvites && filter && filter !== "invites") throw badRequest("Invites excluded by category");
    const invitations = options.includeInvites ? await getInboxInvites(auth) : undefined;
    const session = await startMarketplaceMessagingSession(mcToken, options);
    const result = session.data.result;
    validateTotals(result.inboxSummary);
    if (!Array.isArray(result.inboxSummary?.categories) && !Array.isArray(result.messages) &&
        !Array.isArray(result.inbox?.messages) && !Array.isArray(result.messageList)) {
        throw badGateway("Missing inbox messages and categories");
    }
    const categories = new Map();
    const seen = new Set();
    const now = Date.now();
    for (const summary of result.inboxSummary?.categories ?? []) {
        const category = categoryData(summary.categoryInfo?.type || summary.category, summary);
        categories.set(category.type, category);
    }

    for (const message of marketplaceInboxMessages(result)) {
        if (!message.inboxCategory && message.surface && !["Inbox", "InboxMessage"].includes(message.surface)) continue;
        const key = categoryKey(message.inboxCategory || "news");
        if (!categories.has(key)) categories.set(key, categoryData(key));
        addMessages(categories.get(key), [message], seen, now);
    }

    if (filter && !categories.has(filter)) {
        if (!["news", "realms", "invites", "marketplacepass", "feedback", "gifts"].includes(filter)) {
            throw badRequest("Unknown inbox category");
        }
        categories.set(filter, categoryData(filter));
    }
    if (invitations) {
        const category = categories.get("invites") || categoryData("Invites");
        for (const invite of invitations.invites) {
            if (category.messages.some(message => message.invitationId === invite.invitationId)) continue;
            const invStatus = ["ACTIVE", "ACCEPTED", "REJECTED", "EXPIRED"].indexOf(invite.status);
            const dateReceived = typeof invite.date === "string" && /^\d+$/.test(invite.date) ? Number(invite.date) : invite.date;
            const message = inboxMessage({...invite, dateReceived, invType: 1, invStatus}, category, now);
            message.read = invStatus > 0;
            message.expired = invStatus === 3;
            message.canDelete = category.canDeleteMessages === true && invStatus > 0;
            category.messages.push(message);
        }
        categories.set(category.type, category);
    }

    const selected = filter ? [categories.get(filter)] : [...categories.values()];
    for (const category of selected) {
        if (options.allPages !== false) await loadCategory(mcToken, session, category, seen, now);
        category.complete = !category.continuationToken && category.messages.length >= (category.totalNumberOfMessages ?? 0) &&
            category.messages.length >= (category.totalNumberOfUnreadMessages ?? 0);
        category.totalNumberOfMessages = Math.max(category.totalNumberOfMessages ?? 0, category.messages.length);
        const unread = category.messages.filter(message => !message.read).length;
        category.totalNumberOfUnreadMessages = Math.max(category.totalNumberOfUnreadMessages ?? 0, unread);
    }
    const loaded = selected.reduce((total, category) => total + category.messages.filter(message => !message.invType).length, 0);
    const complete = selected.every(category => category.complete) &&
        (Boolean(filter) || loaded >= (result.inboxSummary?.totalNumberOfMessages ?? 0));
    return {
        sessionHeaderId: session.sessionHeaderId,
        data: {
            sessionId: session.sessionId,
            continuationToken: cursor(result.continuationToken),
            inboxVersion: result.inboxVersion,
            inboxSettings: {showInvitationBadges: true, showMessageBadges: true, ...result.inboxSettings},
            categories: selected,
            complete,
            ...invitations
        }
    };
}

export async function getInboxMessage(mcToken, options) {
    const {data, sessionHeaderId} = await getMarketplaceInbox(mcToken, options);
    const matches = data.categories.flatMap(category => category.messages)
        .filter(item => (!options.instanceId || item.instanceId === options.instanceId) && (!options.id || item.id === options.id));
    if (!matches.length) {
        if (!data.complete) throw badGateway("Incomplete inbox, cannot locate message");
        throw notFound("Inbox message not found");
    }
    if (options.instanceId && matches.length > 1) throw conflict("Ambiguous instanceId. Include the message id");
    const message = matches.sort((a, b) => timestamp(b.dateReceived) - timestamp(a.dateReceived))[0];
    return {sessionHeaderId, data: {sessionId: data.sessionId, continuationToken: data.continuationToken, message}};
}

function hasButton(message, buttonId) {
    const buttons = message.buttons ?? message.messageText?.buttons;
    if (Array.isArray(buttons) && buttons.some(button => button?.id === buttonId)) return true;
    if (buttons && typeof buttons === "object" && !Array.isArray(buttons) && Object.hasOwn(buttons, buttonId)) return true;
    return Array.isArray(message.messageItemList) && message.messageItemList.some(item => item?.button?.id === buttonId);
}

export async function updateInboxMessage(mcToken, options, action) {
    const {data, sessionHeaderId} = await getInboxMessage(mcToken, options);
    const {message, sessionId, continuationToken} = data;
    const {instanceId, reportId} = message;
    if (categoryKey(message.inboxCategory) === "invites") throw conflict("Use invitation actions for invites");
    if (action === "Delete" && (!message.canDelete || options.confirm !== true)) throw conflict("Cannot delete this message");
    if (action === "Read" && message.read) return {sessionHeaderId, data: {sessionId, message, changed: false}};
    if (!instanceId || !reportId) throw conflict("Missing messaging event identifiers");
    if (action === "Click" && !hasButton(message, options.buttonId)) {
        throw badRequest("Unknown message button");
    }
    if (action === "Submit" && (message.template !== "SentimentQuestion" ||
        !message.options?.some(option => option.id === options.sentimentSubmittedOption))) {
        throw badRequest("Unknown feedback option");
    }
    const eventType = action === "Read" ? (message.isControl ? "ControlImpression" : "Impression") : action;
    return sendMarketplaceMessageEvents(mcToken, {
        eventType, sessionId, sessionHeaderId, continuationToken, instanceId, reportId,
        buttonId: options.buttonId, sentimentSubmittedOption: options.sentimentSubmittedOption
    });
}
