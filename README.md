# XLink Service (Xbox + Minecraft REST API)

[![License](https://img.shields.io/github/license/Daniel-Ric/XLink-Service)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/Daniel-Ric/XLink-Service?style=social)](https://github.com/Daniel-Ric/XLink-Service)
[![GitHub Issues](https://img.shields.io/github/issues/Daniel-Ric/XLink-Service)](https://github.com/Daniel-Ric/XLink-Service/issues)

> A standalone Node.js/Express service for Microsoft/Xbox Live auth, Xbox Profile/Presence/Captures/Stats, PlayFab client read APIs, and Minecraft (multiplayer token + entitlements) — protected by JWT and shipped with Swagger/OpenAPI docs.

> [!IMPORTANT]
> **Project Disclaimer**  
> "XLink Service" by SpindexGFX is an independent project. It is not affiliated with, endorsed by, sponsored by, or otherwise connected to Mojang AB, Microsoft Corporation, or any of their subsidiaries or affiliates. No partnership, approval, or official relationship with Mojang AB or Microsoft is implied.  
> All names, logos, brands, trademarks, service marks, and registered trademarks are the property of their respective owners and are used strictly for identification and reference purposes only. This project does not claim ownership of third-party intellectual property and does not grant any license to use it.

---

## 📚 Table of Contents

* [✨ Highlights](#-highlights)
* [🚀 Quick Start](#-quick-start)
* [🔧 Configuration](#-configuration)
  * [Microsoft/Xbox Client IDs](#microsoftxbox-client-ids)
* [📂 Project Structure](#-project-structure)
* [💻 Usage Examples](#-usage-examples)
* [📖 API Reference](#-api-reference)
* [⛔ Rate Limiting](#-rate-limiting)
* [📊 Logging & Docs](#-logging--docs)
* [🛡 Middleware Stack](#-middleware-stack)
* [🐳 Docker Support](#-docker-support)
* [🧪 Scripts](#-scripts)
* [🤝 Contributing](#-contributing)
* [❓ FAQ](#-faq)
* [📄 License](#-license)

---

## ✨ Highlights

* **Microsoft/Xbox Auth Flows**: Legacy and Entra Device Code plus Entra browser login → Tokens (XBL, XSTS for multiple relying parties) → PlayFab login → Minecraft multiplayer token.
* **Comprehensive Xbox Endpoints**: Profile, Titles (TitleHub), Presence (including batch), People, Captures (clips/screenshots), Stats, Achievements.
* **PlayFab Client Read**: Account, PlayerProfile, Catalog, TitleData, UserData/ReadOnlyData via SessionTicket/EntityToken.
* **Minecraft Services**: Generate MCToken, fetch entitlements/balances, and access Marketplace wishlist + inbox messaging.
* **Marketplace Redeem**: Prepare and claim Minecraft Bedrock Marketplace codes, sync Store receipts, and check Redeem availability.
* **JWT-Secured**: First-party JWTs guard the API; includes a refresh endpoint.
* **OpenAPI/Swagger**: Live docs at `/api-docs` and `GET /openapi.json`.
* **Solid Express Base**: Helmet, CORS, compression, Joi validation, centralized error handling.
* **Targeted Rate Limiting**: Auth endpoints protected out of the box.
* **Fast & Clean Logs**: Colorized request logs with badges and request IDs; Swagger/health noise muted.

---

## 🚀 Quick Start

1. **Clone & Install**
   ```bash
   git clone https://github.com/Daniel-Ric/XLink-Service.git
   cd XLink-Service
   npm install
   ```

2. **Configure**
   Create a `.env` file with the variables below (see [🔧 Configuration](#-configuration)).

3. **Run**
   ```bash
   node src/server.js
   # Or: NODE_ENV=production PORT=3000 node src/server.js
   # Dev hot reload (if you use nodemon):
   npx nodemon src/server.js
   ```

4. **Explore**
    * Swagger UI: `http://localhost:3000/api-docs`
    * OpenAPI JSON: `http://localhost:3000/openapi.json`
    * Health: `GET /healthz`, `GET /readyz`

---

## 🔧 Configuration

Validated via Joi (`src/config/env.js`).

| Key                | Default       | Description                                                              |
|--------------------|---------------|--------------------------------------------------------------------------|
| `PORT`             | `3000`        | Service port                                                             |
| `NODE_ENV`         | `development` | `development` \| `production` \| `test`                                |
| `CORS_ORIGIN`      | `*`           | CORS origin(s), comma-separated (e.g., `http://localhost:5173`)          |
| `JWT_SECRET`       | — **required**| At least 16 chars, used to sign API JWTs                                 |
| `JWT_EXPIRES_IN`   | `1h`          | JWT expiry (e.g., `1h`, `30m`, `2d`)                                      |
| `JWT_ISSUER`       | `xlink-service` | Required issuer claim for API JWTs                                      |
| `JWT_AUDIENCE`     | `xlink-api`   | Required audience claim for API JWTs                                      |
| `CLIENT_ID`        | — **required**| Microsoft/Xbox OAuth client ID. Its format selects the legacy or Entra device flow. See [Microsoft/Xbox client IDs](#microsoftxbox-client-ids). |
| `MICROSOFT_AUTH_MODE` | `auto` | OAuth flow selection: `auto`, `legacy`, or `modern` |
| `MICROSOFT_OAUTH_REDIRECT_URI` | — | Exact HTTPS Entra Web redirect URI for `/auth/browser/callback` |
| `MICROSOFT_OAUTH_FRONTEND_REDIRECT_URI` | — | Optional fixed HTTPS frontend target that receives only a short-lived result code |
| `MICROSOFT_OAUTH_CLIENT_SECRET` | — | Entra Web application secret used by the server-side browser code exchange and modern refresh grant |
| `MICROSOFT_OAUTH_TTL_MS` | `300000` | Lifetime of one-time OAuth states and browser result codes (60-900 seconds) |
| `HTTP_TIMEOUT_MS`  | `15000`       | Timeout for outgoing HTTP calls (ms)                                     |
| `LOG_LEVEL`        | `info`        | General log level                                                        |
| `LOG_PRETTY`       | `true` (dev)  | Pretty logs (`true`/`false`), defaults to `false` in production           |
| `MC_GAME_VERSION`  | `1.26.71`     | Minecraft game version for token generation                              |
| `MC_NETWORK_PROTOCOL_VERSION` | `2259` | Bedrock network protocol for Realms invitation requests |
| `MC_PLATFORM`      | `Windows10`   | Platform identifier for Minecraft                                        |
| `PLAYFAB_TITLE_ID` | `20ca2`       | PlayFab Title ID                                                         |
| `ACCEPT_LANGUAGE`  | `en-US`       | Default `Accept-Language` for TitleHub                                   |
| `MC_REDEEM_PURCHASE_RELYING_PARTY` | — | Verified Xbox purchase XSTS relying party required for code preparation and claim |
| `MC_REDEEM_CLIENT_BRANCH` | — | Bedrock Windows client branch for the configured Minecraft build |
| `MC_REDEEM_CLIENT_REF` | — | Bedrock Windows build reference for the configured Minecraft build |
| `SWAGGER_ENABLED`  | `true`        | Enable Swagger UI and OpenAPI endpoints                                  |
| `SWAGGER_SERVER_URL` | —           | Override OpenAPI server URL (defaults to `http://localhost:${PORT}`)      |
| `TRUST_PROXY`      | `loopback`    | Express `trust proxy` setting (`false`, `loopback`, subnet, or hop count like `1`) |

> **CORS**: In production, set `CORS_ORIGIN` to explicit origins (no `*`).

### Microsoft/Xbox Client IDs

`CLIENT_ID` controls both the Microsoft OAuth protocol and the title identity used for Xbox Live/XSTS token exchange:

* GUID client IDs such as `3a6cd51c-9323-4ee2-be08-1f0d96aba816` use the Microsoft identity platform v2 endpoints under `login.microsoftonline.com/consumers` with `XboxLive.signin XboxLive.offline_access`.
* All other IDs keep the legacy `login.live.com` endpoints and `service::user.auth.xboxlive.com::MBI_SSL`.
* `0000000048183522` therefore remains on the original legacy device-code flow without any configuration change.
* `MICROSOFT_AUTH_MODE=legacy` or `MICROSOFT_AUTH_MODE=modern` overrides format detection for client IDs that do not follow the usual format. Browser login still requires an Entra GUID in modern mode.
* When `CLIENT_ID` is changed to an Entra GUID, set `XAL_CLIENT_ID=0000000048183522` explicitly if the existing XAL/SISU title identity must remain unchanged.

For this service, the most practical default is the Minecraft: Bedrock Android client ID because it is commonly used with the Xbox Live SISU/device-code flow and is also used by `go-xsapi`'s `MinecraftAndroid` example configuration.

| Target client | Client ID | Notes |
|---------------|-----------|-------|
| Minecraft: Java / Win32 | `00000000402b5328` | Java Edition title client ID. |
| Minecraft: Bedrock Windows / Win32 | `0000000040159362` | Bedrock Windows title client ID. |
| Minecraft: Bedrock Android | `0000000048183522` | Recommended default for this service. Used by the current `.env` and by `go-xsapi`'s Minecraft Android SISU example. |
| Minecraft: Bedrock iOS | `000000004c17c01a` | Bedrock iOS title client ID. |
| Minecraft: Bedrock Nintendo | `00000000441cc96b` | Bedrock Nintendo title client ID. |
| Minecraft: Bedrock PlayStation | `000000004827c78e` | Bedrock PlayStation title client ID. |
| Minecraft Education | `b36b1432-1a1c-4c82-9b76-24de1cab42f2` | Minecraft Education client ID. |

Example:

```env
CLIENT_ID=0000000048183522
```

Changing `CLIENT_ID` invalidates assumptions made by previously issued Microsoft refresh tokens. After changing it, start a new `/auth/device` login instead of reusing old `msRefreshToken` values.

The source project does not own or verify these Microsoft/Mojang/Xbox identifiers. They are listed as interoperability references for users who already understand the target title and platform they want to authenticate as.

### Device Code vs. browser login

`GET /auth/device` is available for both client-ID formats. Legacy clients receive the existing Live device-code request including `response_type=device_code`; Entra GUID clients use the v2 device endpoint without that parameter. `POST /auth/callback` and `POST /auth/refresh` keep their existing request and response contracts and automatically use the matching token endpoint and scope.

`GET /auth/browser` is an additional interactive authorization-code flow. It redirects directly to Microsoft sign-in and consent, so no device code is entered. Browser login is supported only with an Entra app registration that you own and whose application ID is configured as the GUID `CLIENT_ID`. A normal legacy Minecraft/Xbox client ID does not give this service permission to register or use its own redirect URI.

Configure the Entra application as follows:

1. Under **Supported account types**, select an option that includes personal Microsoft accounts. For Xbox-only sign-in, **Personal Microsoft accounts only** is the narrowest choice.
2. Under **Authentication**, add `MICROSOFT_OAUTH_REDIRECT_URI` as an exact redirect URI on the **Web** platform. Production callback URLs must use HTTPS and must match path and case exactly.
3. Create a client secret under **Certificates & secrets** and store only its value in the server environment as `MICROSOFT_OAUTH_CLIENT_SECRET`. The server-side Web code exchange and its later refresh grants require this secret. It is never sent to the browser. PKCE S256 is used in addition to the secret.
4. Optionally set `MICROSOFT_OAUTH_FRONTEND_REDIRECT_URI` to one fixed HTTPS frontend callback. The service redirects there with only a short-lived one-time `code`; the frontend redeems it once at `POST /auth/browser/token`. No Microsoft, Xbox, XSTS, PlayFab, Minecraft or refresh token is placed in a URL.

The OAuth `state`, PKCE verifier and optional frontend result are held in process memory. They are single-use, capacity-bounded and expire after `MICROSOFT_OAUTH_TTL_MS`; deployments with multiple service instances need sticky routing or a shared transient store before enabling browser login.

Authentication responses include `microsoftAuthFlow` (`browser` or `device`). Clients must persist it and return it with `msRefreshToken` to `POST /auth/refresh`, so confidential browser refreshes use the client secret while device-code refreshes remain public-client requests. For backwards compatibility, a missing value is treated as `browser`.

Client handoff sessions created by `POST /auth/browser/session` use a private, one-time polling token. First-time clients may create a session without a JWT. During re-authentication, clients should include their valid XLink bearer JWT; the Microsoft account completing the browser flow must then have the same XUID, and mismatched logins are discarded.

API JWTs contain fingerprints of the Xbox, redeem, PlayFab and Minecraft credentials issued with them. Use credentials from the same login. Keep the replacement `jwt` and `mcToken` returned by `POST /minecraft/token` together. `POST /minecraft/token/refresh` also rotates the `sessionTicket`. Existing clients must update the JWT when they replace a Minecraft token. Inventory, wishlist, messaging, gifting and profile reads validate the session binding.

If PlayFab returns a different player ID from the `playFabId` in the JWT, `POST /minecraft/token/refresh` returns HTTP 502 without issuing new credentials. Sign in again to switch accounts.

Microsoft references used for this implementation:

* [Xbox services sign-in for title websites](https://learn.microsoft.com/en-us/xbox/gdk/docs/services/fundamentals/s2s-auth-calls/service-authentication/live-website-authentication): Entra website registration, personal Microsoft accounts, Xbox scopes, Web client secret and the downstream Xbox user-token exchange.
* [OAuth 2.0 authorization code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow): authorization/token parameters, state validation, PKCE S256 and confidential Web client requirements.
* [OAuth 2.0 device authorization grant](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-device-code): v2 device/token endpoints and device-code grant request shape.
* [Redirect URI best practices](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url): exact redirect matching, HTTPS requirements and the Web platform for server-side Node applications.

---

## 📂 Project Structure

```
XLink-Service/
├── src/
│   ├── app.js                 # Express app, Swagger setup, route mounting, colorful request logger
│   ├── server.js              # Bootstrap (port, startup logs, graceful shutdown)
│   ├── config/
│   │   └── env.js             # .env validation + export (Joi)
│   ├── middleware/
│   │   ├── error.js           # 404 + centralized error handler
│   │   └── rateLimit.js       # Auth-specific rate limiter
│   ├── routes/                # Feature routes (Swagger via JSDoc)
│   │   ├── auth.routes.js
│   │   ├── profile.routes.js
│   │   ├── titles.routes.js
│   │   ├── presence.routes.js
│   │   ├── people.routes.js
│   │   ├── captures.routes.js
│   │   ├── achievements.routes.js
│   │   ├── stats.routes.js
│   │   ├── inventory.routes.js
│   │   ├── playfab.routes.js
│   │   ├── minecraft.routes.js
│   │   ├── lookup.routes.js
│   │   ├── redeem.routes.js
│   │   ├── wishlist.routes.js
│   │   ├── messaging.routes.js
│   │   ├── health.routes.js
│   │   └── debug.routes.js    # only mounted in non-production
│   ├── services/              # Integrations (Microsoft, Xbox, PlayFab, Minecraft)
│   │   ├── microsoft.service.js
│   │   ├── xbox.service.js    # LRU cache for hot endpoints
│   │   ├── playfab.service.js
│   │   ├── minecraft.service.js
│   │   └── redeem.service.js
│   ├── utils/
│   │   ├── async.js           # asyncHandler
│   │   ├── http.js            # Axios instance with keep-alive agents
│   │   ├── cache.js           # LRU cache helper
│   │   ├── httpError.js       # HttpError + helpers
│   │   ├── jwt.js             # sign/verify + middleware
│   │   ├── logger.js          # tiny console logger (optional)
│   │   └── swagger.js         # OpenAPI definition (3.0.3)
│   └── ...
└── (LICENSE, README.md, package.json, etc.)
```

---

## 💻 Usage Examples

> Most endpoints require **`Authorization: Bearer <JWT>`** (from `/auth/callback`). Many Xbox calls also require **`x-xbl-token: XBL3.0 x={uhs};{xstsToken}`**. Minecraft inventory endpoints use **`x-mc-token`**.

### 1) Request device code → `/auth/device`
```bash
curl -X GET http://localhost:3000/auth/device
```

### 2) Redeem device code → receive tokens/JWT → `/auth/callback`
```bash
curl -X POST http://localhost:3000/auth/callback   -H "Content-Type: application/json"   -d '{"device_code":"<DEVICE_CODE_FROM_STEP_1>"}'
```

### 3) Start browser login → `/auth/browser`
```text
Open https://api.example.com/auth/browser in a browser.
```

For the website flow, open `/auth/browser?source=website` and redeem the one-time frontend code with the matching source:

```bash
curl -X POST https://api.example.com/auth/browser/token -H "Content-Type: application/json" -d '{"code":"<ONE_TIME_RESULT_CODE>","source":"website"}'
```

Non-browser clients first create a handoff with `POST /auth/browser/session`, open the returned session through `/auth/browser?source=client&session=...`, and poll `POST /auth/browser/session/token` with the private `pollToken`. The polling token is never placed in the browser URL. A client may include an optional same-origin path such as `{"successPath":"/auth/client/success"}` when creating the session. xLink redirects there on completion using the configured frontend origin; without it, xLink returns its neutral completion page.

### 4) Who am I? → `/auth/whoami`
```bash
curl -H "Authorization: Bearer <JWT>" http://localhost:3000/auth/whoami
```

### 5) Xbox profile (settings) → `/profile/me`
```bash
curl "http://localhost:3000/profile/me?settings=GameDisplayPicRaw,Gamerscore,Gamertag"   -H "Authorization: Bearer <JWT>"   -H "x-xbl-token: XBL3.0 x=<uhs>;<xstsToken>"
```

### 5) Recently played titles → `/titles/recent`
```bash
curl "http://localhost:3000/titles/recent?limit=20"   -H "Authorization: Bearer <JWT>"   -H "x-xbl-token: XBL3.0 x=<uhs>;<xstsToken>"   -H "Accept-Language: en-US,en;q=0.9"
```

### 6) Presence batch → `/presence/batch`
```bash
curl -X POST http://localhost:3000/presence/batch   -H "Authorization: Bearer <JWT>"   -H "x-xbl-token: XBL3.0 x=<uhs>;<xstsToken>"   -H "Content-Type: application/json"   -d '{"xuids":["2533274...","2814650..."]}'
```

### 7) Minecraft entitlements → `/inventory/minecraft`
```bash
curl "http://localhost:3000/inventory/minecraft?includeReceipt=false"   -H "Authorization: Bearer <JWT>"   -H "x-mc-token: MCToken eyJ..."
```

### 8) PlayFab inventory → `/inventory/playfab`
```bash
curl -X POST http://localhost:3000/inventory/playfab   -H "Authorization: Bearer <JWT>"   -H "Content-Type: application/json"   -d '{"sessionTicket":"<PLAYFAB_SESSION_TICKET>","count":50}'
```

`/inventory/playfab` and `/profile/overview` now default to the signed-in master account. Use `"entityType":"title_player_account"` for the previous inventory scope. A supplied `playFabId` must match the session owner. Both inventory routes, including the test route, accept a [page size of 1–50](https://learn.microsoft.com/en-us/rest/api/playfab/economy/inventory/get-inventory-items?view=playfab-rest). Pass the returned `continuationToken` back to the same route with unchanged parameters. Inventory includes entitlements such as subscriptions and wallets. Item counts alone cannot establish a purchase total.

### 9) PlayFab inventory test (title id e9d1) → `/inventory/playfab/test`
```bash
curl -X POST http://localhost:3000/inventory/playfab/test   -H "Authorization: Bearer <JWT>"   -H "Content-Type: application/json"   -d '{"playfabToken":"XBL3.0 x=<uhs>;<xstsToken>","entityType":"title_player_account","count":50}'
```
* `playfabToken` comes from `POST /auth/callback` in this API (response field `playfabToken`).
* Use `entityType=master_player_account` to target the master entity. If you want a specific entity id, pass `entityId`. Otherwise the service uses the PlayFabId returned by LoginWithXbox.

### 10) Captures (screenshots) → `/captures/screenshots`
```bash
curl "http://localhost:3000/captures/screenshots?max=24"   -H "Authorization: Bearer <JWT>"   -H "x-xbl-token: XBL3.0 x=<uhs>;<xstsToken>"
```

### 11) Debug: decode token → `/debug/decode-token` (non-production)
```bash
curl -X POST http://localhost:3000/debug/decode-token   -H "Authorization: Bearer <JWT>"   -H "Content-Type: application/json"   -d '{"token":"XBL3.0 x=<uhs>;<xstsToken>","type":"xsts"}'
```

> **More examples & schemas:** See Swagger UI at `http://localhost:3000/api-docs`.

---

## 📖 API Reference

### Auth
| Method | Endpoint             | Description                                      |
|-------:|----------------------|--------------------------------------------------|
| GET    | `/auth/device`       | Request Microsoft device code                    |
| POST   | `/auth/callback`     | Redeem device code → JWT, XBL/XSTS, PlayFab, MC |
| GET    | `/auth/browser`      | Start Entra browser authorization-code login     |
| POST   | `/auth/browser/session` | Create a source-bound client browser handoff |
| GET    | `/auth/browser/callback` | Entra OAuth callback; JSON result or one-time frontend redirect |
| POST   | `/auth/browser/token` | Redeem a short-lived browser result code        |
| POST   | `/auth/browser/session/token` | Poll and consume a client browser handoff |
| POST   | `/auth/refresh`      | Refresh tokens via Microsoft refresh_token       |
| GET    | `/auth/whoami`       | Decoded JWT user info                            |
| POST   | `/auth/jwt/refresh`  | Refresh your API JWT                             |

### Lookup
| Method | Endpoint            | Description                        | Headers        |
|-------:|---------------------|------------------------------------|----------------|
| GET    | `/lookup/xuid`      | Resolve XUID from Gamertag         | `x-xbl-token`  |
| GET    | `/lookup/gamertag`  | Resolve Gamertag from XUID         | `x-xbl-token`  |

### Profile & Titles
| Method | Endpoint           | Description                                | Headers       |
|-------:|--------------------|--------------------------------------------|---------------|
| GET    | `/profile/me`      | Profile settings (selectable fields)       | `x-xbl-token` |
| GET    | `/profile/titles`  | User's TitleHub list                       | `x-xbl-token` |
| POST   | `/profile/overview`| Profile, Xbox stats and optional account details | `x-xbl-token` |
| GET    | `/titles/recent`   | Recently played (sorted)                   | `x-xbl-token` |

#### Optional profile details

Each flag defaults to `false`. Send only the flags you need with your bearer JWT and matching `x-xbl-token`. The two Minecraft options accept either the matching `x-mc-token` header or a bound `sessionTicket` in the JSON body. All PlayFab options require the bound `sessionTicket`.

| Request flag | Response field | Contents |
|---|---|---|
| `includeSubscriptions` | `minecraft.subscriptions` | Active and expired subscriptions from Minecraft Entitlements only, grouped by product |
| `includeReportStatus` | `minecraft.reportStatus` | Report warning threshold |
| `includeProfileVersion` | `playfab.profileVersion` | Title profile version, identified by `playfab.profileVersionEntity` |
| `includeStatistics` | `playfab.statistics`, `playfab.loginCount` | Player statistics and an optional login count |
| `includeTransactions` | `playfab.transactionHistory`, `playfab.transactionCount` | All available transactions and the number of unique transaction IDs in the default collection |

```bash
curl -X POST http://localhost:3000/profile/overview \
  -H "Authorization: Bearer <JWT>" \
  -H "x-xbl-token: <XBOX_LIVE_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"sessionTicket":"<PLAYFAB_SESSION_TICKET>","includeSubscriptions":true,"includeReportStatus":true,"includeProfileVersion":true,"includeStatistics":true,"includeTransactions":true}'
```

Omit `playFabId` when requesting the profile version or transactions. These calls use the signed-in player. For any of these options, a supplied `x-mc-token` must match the bearer session. If an optional upstream call fails, that section is `null` and the top-level `errors` object records its HTTP status under the request flag, for example `{"errors":{"includeStatistics":403}}`. Other successful sections remain available.

`topCreators` ranks up to five creators using IDs from receipts or inventory entries. The overview prefers Minecraft entitlements when PlayFab has more inventory pages or yields no creator IDs. The ranking reflects the available items and may be incomplete.

### Presence & People
| Method | Endpoint                   | Description                         | Headers       |
|-------:|----------------------------|-------------------------------------|---------------|
| GET    | `/presence/me`             | Presence for the authenticated user | `x-xbl-token` |
| POST   | `/presence/batch`          | Presence for 1–1,100 unique XUIDs         | `x-xbl-token` |
| GET    | `/people/friends`          | Mutual friends                      | `x-xbl-token` |
| GET    | `/people/followers`        | Followers                           | `x-xbl-token` |
| GET    | `/people/friends/presence` | Presence for first N friends        | `x-xbl-token` |

### Captures
| Method | Endpoint                | Description            | Headers       |
|-------:|-------------------------|------------------------|---------------|
| GET    | `/captures/clips`       | User's game clips      | `x-xbl-token` |
| GET    | `/captures/screenshots` | User's screenshots     | `x-xbl-token` |

### Achievements & Stats
| Method | Endpoint                 | Description                                   | Headers       |
|-------:|--------------------------|-----------------------------------------------|---------------|
| GET    | `/achievements/me`       | Achievement page with optional `titleId` and `continuationToken`             | `x-xbl-token` |
| GET    | `/achievements/summary`  | Earned and total counts across pages for one title           | `x-xbl-token` |
| GET    | `/stats/xbox/me`         | Xbox stats (Minecraft SCIDs) + aggregates     | `x-xbl-token` |

### Inventory & Minecraft
| Method | Endpoint                           | Description                                           | Headers      |
|-------:|------------------------------------|-------------------------------------------------------|--------------|
| POST   | `/inventory/playfab`               | PlayFab inventory via SessionTicket/EntityToken       | —            |
| POST   | `/inventory/playfab/transactions`  | PlayFab transaction history for one collection       | —            |
| POST   | `/inventory/playfab/test`          | PlayFab inventory test via XSTS (title id e9d1)       | —            |
| GET    | `/inventory/minecraft`             | Minecraft entitlements (optional `includeReceipt`)    | `x-mc-token` |
| GET    | `/inventory/minecraft/subscriptions` | Active and expired subscriptions by product        | `x-mc-token` |
| GET    | `/inventory/minecraft/balances`    | Minecraft Marketplace currency balances               | `x-mc-token` |
| POST   | `/inventory/minecraft/capes`       | Minecraft Dressing Room capes layout page (body optional) | `x-mc-token` |
| GET    | `/inventory/minecraft/creators/top`| Top creators from entitlements (by item count)        | `x-mc-token` |
| GET    | `/inventory/minecraft/search`      | Search entitlements (`productId`, `q`, `limit`)       | `x-mc-token` |
| POST   | `/wishlist/list`                   | Marketplace wishlist page                             | `x-mc-token` |
| POST   | `/wishlist/item`                   | Add/remove Marketplace wishlist item                  | `x-mc-token` |
| POST   | `/messaging/inbox`                 | Minecraft Inbox with category history and optional Realms invitations | `x-mc-token` |
| POST   | `/messaging/inbox/start`           | Marketplace inbox session (start/resume)              | `x-mc-token` |
| POST   | `/messaging/session/start`         | Alias of inbox start                                  | `x-mc-token` |
| POST   | `/messaging/inbox/event`           | Message events, badge settings and bulk actions       | `x-mc-token` |
| POST   | `/minecraft/token`                 | Issue Minecraft token and matching JWT from SessionTicket | —            |
| POST   | `/minecraft/token/refresh`         | Rotate SessionTicket + Minecraft token + bound API JWT | —            |
| GET    | `/minecraft/report/counter`        | Report warning threshold status                      | `x-mc-token` |

### Minecraft Inbox

Use `POST /messaging/inbox` with a bearer JWT and the matching `x-mc-token`. An empty JSON object loads the categories advertised by Minecraft and follows each category's pages. Pass `{"category":"news"}` to limit the result or `{"allPages":false}` to load only the session snapshot. Category types include `news`, `realms`, `invites`, `marketplacepass`, `feedback` and `gifts`. Availability depends on the account and service. Minecraft filters inbox content by the exact spelling of `device.playFabTitleId` when issuing the Minecraft token. xLink sends that field in uppercase (`20CA2` for Bedrock) even when `PLAYFAB_TITLE_ID` is configured as `20ca2`. After upgrading, sign in again or call `POST /minecraft/token` with the current bound `sessionTicket` and use the new `jwt` and `mcToken` together. Refreshing only the messaging session keeps the old Minecraft token.

Each category has display metadata, total and unread counts, a deletion flag, a continuation token and a `messages` list. Messages keep Minecraft's fields, including template data and button IDs. xLink adds `read`, `canDelete`, `expired`, `expiryDaysLeft` and `section`. Feedback uses the `sentiment` section and exposes option IDs. Other messages use `recent` through seven UTC calendar days after receipt, then `history`. Check `complete` before treating an empty result as final. xLink stops at a repeated token or 100 pages per category and flags incomplete counts.

All paths below are POST requests relative to `/messaging/inbox`.

| Path | Input and behavior |
|------|--------------------|
| `/start` | Start a session or supply `previousSessionId` and the previous global `continuationToken`. The alias `/messaging/session/start` remains available. |
| `/refresh` | Pass the current `sessionId` and global `continuationToken` for updates. |
| `/retrieve` | Pass `category`, the current `sessionId` and that category's `continuationToken` for one page. |
| `/message` | Fetch by `instanceId` or `id` without changing read status. With only `id`, selects the newest match. |
| `/read` | Send the appropriate impression for an unread `instanceId`. A message already read returns `changed: false`. |
| `/delete` | Permanently delete an eligible `instanceId` with `confirm: true`. |
| `/read-all`, `/delete-all-read` | Send the global action with `confirm: true`. Deletion is permanent and applies to eligible read messages. |
| `/click` | Pass `instanceId` and `buttonId` to report a click. The caller handles navigation. |
| `/submit` | Pass `instanceId` and `sentimentSubmittedOption` using an ID from the feedback options. |
| `/settings` | Supply `inboxSettings` with both booleans `showMessageBadges` and `showInvitationBadges`. The friends-only invite filter belongs to the game client. |
| `/player-safety` | Read incoming safety messages. This endpoint provides no report history. |
| `/event` | Send a single event or a nonempty `events` array. Use the event rules below. |

Session routes preserve the original Minecraft envelope. Use `result.id` for the body session ID and send the returned `Session-Id` header as `Session-Id` or `x-mc-session-id`. Refresh and event requests use the global cursor. A retrieve response's `result.continuationToken` only advances its category. Single-message actions also accept `category` and `id` to narrow the lookup.

The dedicated settings and bulk routes start a session if no session ID is supplied. The low-level event route preserves direct single-message deletes for existing integrations. Confirm the selected message in your UI before submitting a delete event.

In `/event`, `Impression`, `ControlImpression`, `Dismiss`, `Delete`, `Click` and `Submit` require `instanceId` and `reportId`. Clicks also require `buttonId` and submissions require `sentimentSubmittedOption`. `SettingsUpdate` takes the two badge flags inside `inboxSettings`. `ReadAll` and `DeleteAllRead` each require `confirm: true`, including in a batch. xLink supplies a UTC timestamp if omitted. Include a time zone with explicit `eventDateTime` values.

**Realms invitations** use a bearer JWT and `x-xbl-user-token` containing the `xblToken` from the same login. Sign in again if the JWT predates this binding. `POST /messaging/inbox/invites` returns the Realms list and accepts `{"pendingOnly":true}`. To include the list and its normalized messages in the main Inbox, send `{"includeInvites":true}` with both token headers. Game invitations delivered via live multiplayer events are outside the Realms list. Use `/invites/accept`, `/invites/reject` or `/invites/delete` with `invitationId` and `confirm: true`. Deletion is restricted to accepted, rejected or expired invitations.

In Postman, set the collection variable `inbox_action` to the exact path of the intended write request for a single execution. Review the selected IDs and explicitly set `confirm` where required. The collection skips these writes by default.

**Subscriptions and report status** require a bearer JWT and its matching `x-mc-token`. The subscription route reads `/api/v1.0/subscriptions/client/state` from Minecraft Entitlements. Each entry in `products` has the upstream product key in `type`, a readable `name` that falls back to the key, and separate `active` and `expired` lists. A missing list is `null`. An empty list means the service returned no entries for that status. The service may omit older subscriptions.

Subscription entries contain `id`, `sku`, `expirationDate`, `friendlyId`, `marketplace` and `sources`. Missing text fields are `null`. xLink merges active entries with the same nonempty ID within a product. The `sources` array identifies the `platform` view, the `global` view or both. Expired entries come from the global view.

Minecraft Safety's `/api/v1.0/report/counter` supplies the boolean `hasReachedWarningThreshold`. xLink exposes only that flag. Report totals and submission dates are unavailable.

**Transaction history** · Send a bearer JWT and the matching `sessionTicket` to `POST /inventory/playfab/transactions`. This request reads all available transactions for the signed-in master account in the `default` collection.

```json
{"sessionTicket":"<PLAYFAB_SESSION_TICKET>"}
```

xLink reads the creation date from [PlayFab GetAccountInfo](https://learn.microsoft.com/en-us/rest/api/playfab/client/account-management/get-account-info?view=playfab-rest). It uses the first valid timestamp in this order — `AccountInfo.Created`, `AccountInfo.TitleInfo.Created`, then `AccountInfo.TitleInfo.FirstLogin`. The latter two dates can be later than account creation. The response identifies the chosen field in `startSource` and the scanned range in `since` and `until`.

xLink fixes the end time at the start of the scan, reads every page in each [six-month window](https://learn.microsoft.com/en-us/xbox/playfab/economy-monetization/economy-v2/inventory/transaction-history) and counts each `TransactionId` once. Adjacent windows share an inclusive boundary. Each entry in `windows` reports `since`, `until`, `pagesFetched` and `uniqueCount` for newly encountered IDs. Their counts add up to `totalCount`. The response also reports the overall `pagesFetched` and `duplicatesRemoved`, with `continuationToken` set to `null`.

`totalCount` includes purchases, redemptions and inventory updates visible to the selected entity and collection. PlayFab can omit older events, so the count may fall short of the lifetime total. With `includeTransactions: true`, `POST /profile/overview` returns the same scan for the default collection and copies `totalCount` to `playfab.transactionCount`. If the scan fails, both `playfab.transactionHistory` and `playfab.transactionCount` are `null` and `errors.includeTransactions` contains the HTTP status.

**Choosing a mode** · Omit all paging and date fields for an automatic scan or explicitly set `all` to `true`. For one page, set `all` to `false` or supply `count`, `since` or `continuationToken`. Combining `all: true` with `count`, `since`, `until` or `continuationToken` returns HTTP 400.

| Field | Meaning |
|---|---|
| `entityType` | `master_player_account` (default) or `title_player_account`, which can have a separate, empty history |
| `collectionId` | Inventory collection, defaults to `"default"` |
| `all` | `true` for an automatic scan or `false` for one page |
| `count` | Single-page size from 1 to 50, defaults to 50 in single-page mode |
| `since` | Inclusive start time in ISO 8601 format with a time zone, e.g. `2025-01-01T00:00:00Z` |
| `until` | Inclusive end time with a time zone. Requires `since` and a window of at most six months. |
| `continuationToken` | Token from the previous page. Omit for the first page. |

```json
{"sessionTicket":"<PLAYFAB_SESSION_TICKET>","since":"2025-01-01T00:00:00Z","until":"2025-06-30T23:59:59.999Z","count":50}
```

In single-page mode, [PlayFab Inventory/GetTransactionHistory](https://learn.microsoft.com/en-us/rest/api/playfab/economy/inventory/get-transaction-history?view=playfab-rest) defaults to the past six months. Keep the entity, collection, page size and time window unchanged when following a `continuationToken`. Stop when it is `null`. Both modes return `entity`, `collectionId`, `transactions`, `pageCount` and `continuationToken`. In either mode, `pageCount` equals the length of the returned `transactions` array. The scan metadata and `totalCount` appear only in automatic mode.

### PlayFab
| Method | Endpoint                    | Description                                      |
|-------:|-----------------------------|--------------------------------------------------|
| POST   | `/playfab/account`          | PlayFab account info via SessionTicket           |
| POST   | `/playfab/profile`          | Player profile via SessionTicket/PlayFabId       |
| POST   | `/playfab/profile/version`  | Current profile version for the default entity  |
| POST   | `/playfab/statistics`       | Available player statistics and login count     |
| POST   | `/playfab/catalog`          | Catalog items (optional catalog version)         |
| POST   | `/playfab/titledata`        | TitleData values (optional keys)                 |
| POST   | `/playfab/userdata`         | UserData (optional keys or PlayFabId)            |
| POST   | `/playfab/userdata/readonly`| UserReadOnlyData (optional keys or PlayFabId)    |

For `/playfab/profile/version` and `/playfab/statistics`, send the bearer JWT and `{"sessionTicket":"<PLAYFAB_SESSION_TICKET>"}` from the same session.

* The version response includes `entity` (`Type`, `Id`) and `profileVersion` from PlayFab's `/Profile/GetProfile` field `data.Profile.VersionNumber`.
* The statistics response includes `statistics` from `/Client/GetPlayerStatistics` and `loginCount`. The count is `null` unless PlayFab returns an explicit, valid `LoginCount` statistic. Availability depends on the title.

### Redeem

These routes use the Bedrock Windows Marketplace. Each call requires a bearer JWT and the matching `x-mc-token`. Code preparation and claim also require the matching `x-redeem-token` issued by xLink for the configured purchase relying party. Set `MC_GAME_VERSION`, `MC_REDEEM_CLIENT_BRANCH`, and `MC_REDEEM_CLIENT_REF` from the same Windows build, then sign in again after changing the relying party. The source reference does not identify that relying party, so xLink requires an explicit value before sending a code. `GET /redeem/availability` is supported for production title `20CA2`.

| Method | Endpoint | Request and result |
|-------:|----------|--------------------|
| POST | `/redeem/lookup` | Send `{ "code": "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX", "confirm": true }`. Returns an xLink `redemptionId` and `expiresAt`. Prepare may consume the code. |
| POST | `/redeem/redeem` | Send the confirmed code directly for Prepare and Claim, or send `{ "redemptionId": "…" }` after Lookup. |
| PUT | `/redeem/receipt` | Submit an existing Microsoft Store receipt in `purchaseInfo` to synchronize it with the Marketplace. |
| GET | `/redeem/availability` | Returns `visible`, `flagEnabled`, and `layoutVisible` from the Minecraft token and production store layout. |

The previous Store RedeemNow contract accepted `market`, `locale`, and browser overrides. The new code routes accept the confirmed 5×5 Marketplace code or the prepared handle. A handle lasts two minutes and can be claimed once with the same account and token pair. Handles and the account transaction lock are local to the xLink process. Prefer the single request with a confirmed code in deployments that route requests across instances.

Claim returns `result.succeeded` and `result.failed` with `codeOutcome: "unverified"`. The upstream response can contain earlier purchases and does not reliably identify the entry for the submitted code. xLink sends each transaction once and reports a timeout or ambiguous upstream response as `MARKETPLACE_OUTCOME_UNKNOWN`. Check the account's inventory before resubmitting a code after an ambiguous response. Receipt sync is an explicit call using the original receipt.

### Debug & Health

Production omits both debug routes from Express and OpenAPI. The debug token decoder accepts either one token or a nonempty token map.

| Method | Endpoint              | Description                          |
|-------:|-----------------------|--------------------------------------|
| POST   | `/debug/decode-token` | Decode JWT, XSTS (XBL3.0), MCToken, and PlayFab sessionTicket token (no verify) |
| POST   | `/debug/decode-callback` | Extract + decode tokens from /auth/callback payload |
| GET    | `/healthz`            | Liveness                             |
| GET    | `/readyz`             | Readiness                            |

> **Security & Headers**: Global `BearerAuth` (JWT) via Swagger; individual endpoints may require Xbox or MC headers as `apiKey` schemes.

---

### Minecraft Marketplace ratings and feedback

#### Read your ratings

Use `Authorization: Bearer <jwt>` and `x-entity-token-master: <entityTokenMaster>` from the same login. Sending the title player's regular `entityToken` in this header returns HTTP 403. For sessions created before master token binding was added, sign in again or call `POST /auth/refresh` to obtain a new bundle. Refreshing only the JWT preserves the old bindings.

| Method | Path | Additional header | Result |
|---|---|---|---|
| GET | `/marketplace/rating/{itemId}` | None | Current rating for one catalog UUID. An empty review returns HTTP 200 with `rating`, `reviewId` and `submitted` set to `null`. |
| GET | `/marketplace/ratings` | `x-mc-token` | Current ratings for a page of distinct purchased item IDs from your Minecraft inventory. |

Use `GET /marketplace/ratings?limit=25` to start. The limit controls how many item IDs to check per page (1–50, default 25). IDs come from `offerIds` on purchased `Item` entitlements with a positive amount. The service sorts normalized UUIDs and checks up to three in parallel. The first page refreshes the inventory. Later pages can reuse the same session's IDs for up to 60 seconds.

```json
{
  "ratings": [
    {"itemId":"623a4603-adeb-4403-aa60-53e790e1ecdf","rating":5,"reviewId":"example","submitted":"2026-01-03T11:00:00Z"}
  ],
  "count": 1,
  "checked": 25,
  "unavailableItemIds": [],
  "failedItemIds": [],
  "totalItems": 80,
  "nextCursor": "7452a94f-a827-4b19-aee7-1593ac8ebc94",
  "retryAfter": null
}
```

Pass `nextCursor` as `cursor` until it is `null`, even when `ratings` is empty. A page may end early. `checked` includes successful lookups with no rating. `totalItems` counts eligible inventory IDs. Count distinct `itemId` values in `ratings` across all pages and retry `failedItemIds` individually. Each rating has the same shape as the single-item response. `submitted` is the timestamp supplied by PlayFab when available.

PlayFab can return `ItemNotFound` for IDs still present in the inventory. The single-item route returns HTTP 404 in this case. The list includes those IDs in `unavailableItemIds`. Ratings for unavailable or failed IDs remain unknown. A page where all lookups fail with service errors returns an error.

Run one scan at a time per session. If a partial page includes `retryAfter`, wait that many seconds before continuing. On HTTP 429, honor `Retry-After` when present and retry the same page. This inventory scan cannot recover removed items, previous star values or private feedback messages.

#### Submit ratings and feedback

Use `Authorization: Bearer <jwt>` and the matching `x-mc-token` from the same login. Each submission requires explicit approval and the JSON boolean `confirm: true`. Ratings accept whole numbers from 1 to 5. For ratings and item feedback, use a catalog UUID from `entitlements[].offerIds` in `GET /inventory/minecraft`. xLink verifies that the account owns the item before submitting. For general creator feedback, supply the creator's ID as a string.

| Method | Path | JSON body | Successful response |
|---|---|---|---|
| POST | `/marketplace/rating` | `{"itemId":"<uuid>","rating":4,"confirm":true}` | `{"itemId":"<uuid>","rating":4,"submitted":true}` |
| POST | `/marketplace/feedback` | `{"itemId":"<uuid>","feedbackText":"<item feedback>","confirm":true}` | `{"itemId":"<uuid>","submitted":true}` |
| POST | `/marketplace/feedback/creator` | `{"creatorId":"master_player_account!<entity ID>","feedback":"<creator feedback>","confirm":true}` | `{"creatorId":"master_player_account!<entity ID>","submitted":true}` |

Use the creator page linked from the item's Store layout. For `CreatorPage_master_player_account!<entity ID>`, remove only `CreatorPage_`. The same identifier can be built from the published catalog item's `CreatorEntity.Type` and `CreatorEntity.Id` joined by `!`. The numeric `DisplayProperties.originalCreatorId` is a different identifier.

Both feedback routes send private messages to the creator. The text stays off the public Marketplace. xLink submits feedback only after the text passes the content check. The Store sets the character limit in `feedbackCharacterLimit`. If the field is missing, xLink uses 500 characters.

A `422` response can mean the text was rejected or the account does not own the item. A `429` response indicates rate limiting. Never retry a submission automatically.

In Postman, fill in the target ID and rating or feedback, then review the request. Set `confirm` to `true` in the body and set the collection variable `marketplace_action` to the exact path, for example `/marketplace/feedback`. Send that request individually. The collection skips these requests by default and clears the permission before sending.

### Minecraft Marketplace gifting

The [unofficial Bedrock gifting reference](https://github.com/TBQ4416/std/blob/main/GIFTING_API.en2.md) describes the Marketplace protocol. Purchases spend real Minecoins and are final. Only send with explicit user approval.

Sign in again after upgrading to obtain the new token bindings. All routes need `Authorization: Bearer <jwt>`. Routes under `/gifting` also need the matching `x-mc-token`. Sender checks, balance, prepare and send also require `x-xbl-token` from `xboxliveToken`. Use the same login's `entityToken` for catalog reads. To refresh the session, `POST /minecraft/token/refresh` accepts `playfabToken` and optionally the real 32-hex `deviceId` and actual account `ageRange`. Use the returned JWT and Minecraft token together. Marketplace controls account eligibility and feature availability.

| Method | Path | Query for GET or JSON body for POST |
|---|---|---|
| GET | /gifting/eligibility/sender | offerId |
| GET | /lookup/player-id | gamertag (requires x-xbl-token and x-entity-token, no Minecraft token needed) |
| GET | /gifting/eligibility/receiver | offerId and either gamertag with x-entity-token or targetId |
| GET | /gifting/balance | None |
| POST | /gifting/offer | offerId, entityToken |
| POST | /gifting/prepare | offerId, entityToken and either gamertag or targetId |
| POST | /gifting/send | Same as prepare plus quoteId, integer amount and confirm set to true |
| POST | /gifting/inbox | Optional sessionId and continuationToken |
| GET | /gifting/status | giftId |
| POST | /gifting/accept | giftId |
| POST | /gifting/decline | giftId and confirm set to true |

1. Use the catalog ItemId as `offerId` and supply the recipient's `gamertag` (for example `Silver Howie`) or a 16-character uppercase hexadecimal `targetId`. For GET requests with a gamertag, URL-encode the name and pass the PlayFab entity token in the `x-entity-token` header. Prepare returns both eligibility results, quota, balance, offer and rejection reasons. Only eligible requests receive a quote.
2. For gamertag purchases, `/gifting/send` refreshes the name mapping and checks both the XUID and player ID against the quote. Show the recipient and `offer.price` to the sender. After confirmation, send the same fields with that exact amount and the single-use quote ID within 60 seconds. Quotes are session-bound and held in a bounded process-local cache. Use sticky routing across replicas. A restart or eviction requires a new quote.
3. Send rechecks the conditions and consumes the quote even if the upstream request fails. Save the transaction IDs. If the outcome is uncertain, check the balance and recipient inbox before attempting another purchase. Never automatically repeat a purchase.
4. With the recipient's credentials, refresh the inbox and read the message-level `giftId`. Reuse `sessionId` and `data.continuationToken` for subsequent refreshes. Check the gift status before accepting or declining a pending gift. The sender receives no gift ID or acceptance notification.

## ⛔ Rate Limiting

* **Global limiter**: 600 requests/minute/IP (all routes).
* **`/auth/*`**: 30 requests/minute/IP (see `src/middleware/rateLimit.js`).

---

## 📊 Logging & Docs

* **Request logging**: Custom colorful logger (badges: OK/WARN/ERR), request duration, status code, method, URL, request ID. Swagger assets and health probes are muted to avoid log spam.
* **Errors**: Consistent JSON format; stack traces only in non-production.
* **Swagger/OpenAPI**: Generated from route JSDoc in `src/utils/swagger.js`.
    * UI: `GET /api-docs`
    * JSON: `GET /openapi.json`

---

## 🛡 Middleware Stack

1. `helmet` (security headers)
2. `cors` (configurable via `CORS_ORIGIN`)
3. `express.json({ limit: "1mb" })`
4. `compression` (gzip)
5. **Global rate limiter** (600 req/min)
6. **Custom logger** (color badges, muted noise)
7. **Route-specific**:
    * `jwtMiddleware` (JWT validation)
    * `authLimiter` (only for `/auth/*`)
8. `notFoundHandler` → `errorHandler` (uniform JSON errors)

---

## 🐳 Docker Support

> Example Dockerfile to containerize quickly:

```Dockerfile
# Dockerfile (example)
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "src/server.js"]
```

**Build & Run**
```bash
docker build -t xlink-service .
docker run -d --name xlink -p 3000:3000   -e PORT=3000   -e JWT_SECRET="change-me-please-change-me"   -e CLIENT_ID="<MS_APP_CLIENT_ID>"   -e PLAYFAB_TITLE_ID="20ca2"   xlink-service
```

---

## 🧪 Scripts

Add or adapt in your `package.json`:

```json
{
  "scripts": {
    "start": "node src/server.js",
    "dev": "nodemon src/server.js",
    "lint": "eslint .",
    "test": "jest"
  }
}
```

---

## 🤝 Contributing

1. Fork the repo 🔀
2. Create a branch: `git checkout -b feat/your-feature`
3. Commit: `git commit -m "feat: description"`
4. Push: `git push origin feat/your-feature`
5. Open a Pull Request 📝

Please follow the code style and provide clear descriptions to ease reviews.

---

## ❓ FAQ

* **Why am I getting 401/403?**  
  Ensure `Authorization: Bearer <JWT>` is present and, for Xbox calls, also `x-xbl-token`.

* **How do I obtain `x-xbl-token`?**  
  From `/auth/callback` — it returns JWT, XBL/XSTS, PlayFab, and MC tokens.

* **Missing `x-mc-token`?**
  Use the `mcToken` and matching JWT from `/auth/callback` or `/minecraft/token/refresh`.

* **Title localization & images?**  
  Send `Accept-Language` (e.g., `en-US,en;q=0.9`) with TitleHub endpoints.

* **Upstream timeouts**  
  Tune `HTTP_TIMEOUT_MS` (default 15000 ms).

* **Rate limits**  
  Global limit is 600 req/min/IP; `/auth/*` is limited to 30 req/min/IP.

---

## Release channels

| Branch | Channel | Publication |
| --- | --- | --- |
| [`preview`](https://github.com/Daniel-Ric/XLink-Service/tree/preview) | Preview | GitHub prerelease `vX.Y.Z-preview.N` |
| [`master`](https://github.com/Daniel-Ric/XLink-Service/tree/master) | Stable | [Latest release](https://github.com/Daniel-Ric/XLink-Service/releases/latest) and [changelog](CHANGELOG.md) |

Target feature PRs at `preview`. After testing, promote the reviewed changes to `master` by PR or merge. Sync Stable back into Preview after promotion. Pull requests and other branches run validation only. Preview never updates Latest or the stable changelog.

CI checks Node.js 22 and 24 and compares the published OpenAPI contract with the new one. Release notes group Conventional Commits and legacy `xLink - ...` subjects, list endpoint and dependency changes, and link to the full diff. Mark incompatible changes with `!` and a `BREAKING CHANGE:` footer that explains the migration. New functionality increments minor, fixes increment patch, and breaking changes increment major. Documentation, tests and CI-only commits wait for the next Stable release.

Use **Actions → CI → Run workflow** on either channel with **Publish** off to review the generated notes. Enable it for an approved manual release. An optional `X.Y.Z` may increase the calculated version. CI owns the tags.

## 📄 License

This project uses the license in **LICENSE**. See [LICENSE](LICENSE) for details.
