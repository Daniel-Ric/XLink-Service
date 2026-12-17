import crypto from "node:crypto";
import {badGateway, badRequest, conflict, HttpError, internal, notFound} from "../utils/httpError.js";
import {env} from "../config/env.js";
import {resolveNsal} from "./xsapiNsal.service.js";
import {signXboxRequest} from "./xsapiCrypto.service.js";
import WebSocket from "ws";

const CONNECT_HTTP_URL = "https://rta.xboxlive.com/connect";
const CONNECT_WS_URL = "wss://rta.xboxlive.com/connect";
const SUBPROTOCOL = "rta.xboxlive.com.V2";
const TYPE_SUBSCRIBE = 1;
const TYPE_UNSUBSCRIBE = 2;
const TYPE_EVENT = 3;
const TYPE_RESYNC = 4;
const STATUS_OK = 0;
const ttlMs = Number(env.XSAPI_SESSION_TTL_MS || 10 * 60 * 1000);
const connections = new Map();
const MAX_CONNECTIONS_GLOBAL = 100;
const MAX_CONNECTIONS_PER_OWNER = 5;
const MAX_SUBSCRIPTIONS_PER_CONNECTION = 100;

function normalizeMessage(data) {
    if (typeof data === "string") return data;
    if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
    if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
    return String(data || "");
}

function isUint32(value) {
    return Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

export class RtaConnection {
    constructor(id, ownerId, authContext = {}, WebSocketImpl = WebSocket) {
        this.id = id;
        this.ownerId = ownerId;
        this.WebSocketImpl = WebSocketImpl;
        this.authContext = authContext;
        this.createdAt = Date.now();
        this.touchedAt = this.createdAt;
        this.expiresAt = this.createdAt + ttlMs;
        this.state = "created";
        this.sequence = 0;
        this.expected = new Map();
        this.subscriptions = new Map();
        this.events = [];
        this.eventSeq = 0;
    }

    touch() {
        this.touchedAt = Date.now();
        this.expiresAt = this.touchedAt + ttlMs;
    }

    async connect() {
        const WebSocketClient = this.WebSocketImpl;
        if (typeof WebSocketClient !== "function") {
            throw internal("RTA requires a runtime with WebSocket support");
        }
        if (!this.authContext.xboxliveToken) throw badRequest("Missing x-xbl-token header");
        this.touch();
        const headers = {
            Authorization: this.authContext.xboxliveToken
        };
        if (this.authContext.proofKeyJwk) {
            const nsal = await resolveNsal(CONNECT_HTTP_URL, {
                xboxliveToken: this.authContext.xboxliveToken,
                proofKeyJwk: this.authContext.proofKeyJwk,
                titleIds: ["default"]
            });
            headers.Signature = signXboxRequest({
                method: "GET",
                url: CONNECT_HTTP_URL,
                authorization: headers.Authorization,
                headers,
                proofKeyJwk: this.authContext.proofKeyJwk,
                policy: nsal.policy
            });
        }

        this.state = "connecting";
        await new Promise((resolve, reject) => {
            const ws = new WebSocketClient(CONNECT_WS_URL, SUBPROTOCOL, {headers});
            this.ws = ws;
            const timeout = setTimeout(() => {
                reject(badGateway("RTA connect timeout"));
                this.close();
            }, 15000);
            ws.addEventListener("open", () => {
                clearTimeout(timeout);
                if (this.state !== "connecting") return;
                this.state = "open";
                resolve();
            }, {once: true});
            ws.addEventListener("error", () => {
                clearTimeout(timeout);
                if (this.state === "connecting") reject(badGateway("RTA websocket error"));
                this.pushEvent("error", {message: "RTA websocket error"});
            });
            ws.addEventListener("close", (event) => {
                clearTimeout(timeout);
                reject(badGateway("RTA connection closed before opening"));
                this.markClosed();
                this.pushEvent("close", {code: event.code, reason: event.reason});
            });
            ws.addEventListener("message", (event) => this.handleMessage(event.data));
        });
        return this;
    }

    handleMessage(data) {
        this.touch();
        let message;
        try {
            message = JSON.parse(normalizeMessage(data));
        } catch {
            this.pushEvent("decode_error", {message: "Invalid RTA JSON"});
            return;
        }
        if (!Array.isArray(message) || !isUint32(message[0])) {
            this.pushEvent("decode_error", {message: "Invalid RTA message"});
            return;
        }
        const type = message[0];
        if (type === TYPE_SUBSCRIBE || type === TYPE_UNSUBSCRIBE) {
            const sequence = message[1];
            const status = message[2];
            if (!isUint32(sequence)) {
                this.pushEvent("decode_error", {message: "Invalid RTA sequence"});
                return;
            }
            const key = `${type}:${sequence}`;
            const pending = this.expected.get(key);
            if (!pending) return;
            clearTimeout(pending.timer);
            this.expected.delete(key);
            if (!isUint32(status) || (type === TYPE_SUBSCRIBE && status === STATUS_OK && !isUint32(message[3]))) {
                pending.reject(badGateway("Invalid RTA response"));
                return;
            }
            if (status !== STATUS_OK) {
                pending.reject(badGateway(`RTA status ${status}`));
                return;
            }
            if (type === TYPE_SUBSCRIBE) {
                const subscription = {subscriptionId: message[3], resourceUri: pending.value, custom: message[4]};
                this.subscriptions.set(subscription.subscriptionId, {sequence, subscription});
                pending.resolve(subscription);
            } else {
                this.subscriptions.delete(pending.value);
                pending.resolve({ok: true, subscriptionId: pending.value});
            }
            return;
        }
        if (type === TYPE_EVENT) {
            if (!this.subscriptions.has(message[1])) return;
            this.pushEvent("event", {
                subscriptionId: message[1],
                custom: message[2]
            });
            return;
        }
        if (type === TYPE_RESYNC) {
            this.pushEvent("resync", {payload: message.slice(1)});
            return;
        }
        this.pushEvent("unknown", {message});
    }

    pushEvent(type, payload) {
        const event = {
            seq: ++this.eventSeq,
            type,
            payload,
            at: new Date().toISOString()
        };
        this.events.push(event);
        if (this.events.length > 500) this.events.splice(0, this.events.length - 500);
    }

    call(type, sequence, value) {
        if (this.state !== "open" || this.ws?.readyState !== this.WebSocketImpl.OPEN) {
            throw badRequest("RTA connection is not open");
        }
        this.touch();
        const key = `${type}:${sequence}`;
        if (this.expected.has(key)) throw conflict("RTA request already pending");
        const message = [type, sequence, value];
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.expected.delete(key);
                reject(badGateway("RTA call timeout"));
            }, 15000);
            this.expected.set(key, {type, value, resolve, reject, timer});
            try {
                this.ws.send(JSON.stringify(message));
            } catch {
                clearTimeout(timer);
                this.expected.delete(key);
                reject(badGateway("RTA request failed"));
            }
        });
    }

    async subscribe(resourceUri) {
        if (!resourceUri) throw badRequest("resourceUri is required");
        const pending = Array.from(this.expected.values()).filter(item => item.type === TYPE_SUBSCRIBE).length;
        if (this.subscriptions.size + pending >= MAX_SUBSCRIPTIONS_PER_CONNECTION) {
            throw badRequest("RTA subscription limit reached");
        }
        return this.call(TYPE_SUBSCRIBE, ++this.sequence, resourceUri);
    }

    async unsubscribe(subscriptionId) {
        if (!isUint32(subscriptionId)) throw badRequest("Invalid subscriptionId");
        const current = this.subscriptions.get(subscriptionId);
        if (!current) throw notFound("RTA subscription not found");
        return this.call(TYPE_UNSUBSCRIBE, current.sequence, subscriptionId);
    }

    eventSlice(since = 0) {
        this.touch();
        return this.events.filter(event => event.seq > Number(since || 0));
    }

    snapshot() {
        return {
            id: this.id,
            state: this.state,
            createdAt: this.createdAt,
            touchedAt: this.touchedAt,
            expiresAt: this.expiresAt,
            subscriptions: Array.from(this.subscriptions.values(), item => item.subscription),
            eventSeq: this.eventSeq
        };
    }

    markClosed() {
        this.state = "closed";
        for (const {reject, timer} of this.expected.values()) {
            clearTimeout(timer);
            reject(badGateway("RTA connection closed"));
        }
        this.expected.clear();
        this.subscriptions.clear();
    }

    close() {
        this.markClosed();
        try {
            this.ws?.close();
        } catch {
        }
    }
}

export function cleanupRtaConnections(now = Date.now()) {
    let removed = 0;
    for (const [id, connection] of connections) {
        if (connection.expiresAt <= now) {
            connection.close();
            connections.delete(id);
            removed += 1;
        }
    }
    return removed;
}

export async function createRtaConnection(authContext, ownerId, WebSocketImpl = WebSocket) {
    cleanupRtaConnections();
    if (!ownerId) throw badRequest("Authenticated user has no XUID");
    if (connections.size >= MAX_CONNECTIONS_GLOBAL) throw badRequest("RTA connection limit reached");
    const ownerConnections = Array.from(connections.values()).filter(connection => connection.ownerId === ownerId);
    if (ownerConnections.length >= MAX_CONNECTIONS_PER_OWNER) {
        throw badRequest("RTA connection limit reached for this user");
    }
    const id = crypto.randomUUID();
    const connection = new RtaConnection(id, ownerId, authContext, WebSocketImpl);
    connections.set(id, connection);
    try {
        await connection.connect();
        return connection.snapshot();
    } catch (err) {
        connections.delete(id);
        connection.close();
        if (err instanceof HttpError) throw err;
        throw badGateway("Failed to connect RTA");
    }
}

export function getRtaConnection(id, ownerId) {
    cleanupRtaConnections();
    const connection = connections.get(id);
    if (!connection || !ownerId || connection.ownerId !== ownerId) throw notFound("RTA connection not found");
    connection.touch();
    return connection;
}

export function listRtaConnections(ownerId) {
    cleanupRtaConnections();
    if (!ownerId) return [];
    return Array.from(connections.values())
        .filter(connection => connection.ownerId === ownerId)
        .map(connection => connection.snapshot());
}

export function closeRtaConnection(id, ownerId) {
    const connection = getRtaConnection(id, ownerId);
    connection.close();
    connections.delete(id);
    return {ok: true};
}
