# Changelog

## 4.5.4 (2026-12-15)

### Documentation

- Explain preview testing and stable promotion

### Build and maintenance

- Publish grouped release notes for preview and stable channels
- Bump the production-dependencies group with 5 updates

### Dependencies

| Package | Previous | Updated |
| --- | --- | --- |
| `express-rate-limit` | `8.7.5` | `8.7.6` |
| `helmet` | `8.3.0` | `9.0.0` |
| `inquirer` | `14.3.1` | `15.0.0` |
| `lru-cache` | `11.5.4` | `11.6.0` |
| `ws` | `8.23.1` | `8.23.2` |

[Full changelog](https://github.com/Daniel-Ric/XLink-Service/compare/v4.5.3...v4.5.4) · [API documentation](https://github.com/Daniel-Ric/XLink-Service/blob/v4.5.4/README.md) · [Postman collection](https://github.com/Daniel-Ric/XLink-Service/blob/v4.5.4/XLink-Service.postman_collection.json)

## 4.5.3 (2026-12-12)

### Summary

- Change type: CI and automation
- Main change: xLink - Prevent concurrent release changelog conflicts (8c8c99d)
- Impact: CI and automation with a small change footprint across CI and release automation, repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Changelog: 1 file: CHANGELOG.md
- GitHub automation scripts: 2 files: .github/scripts/create-version-release.js, .github/scripts/generate-changelog.js
- GitHub workflows: 1 file: .github/workflows/automated-version-tags.yml

### Release Metrics

- Version bump: patch
- Files changed: 4
- Line changes: +69 / -29

## 4.5.2 (2026-12-12)

### Summary

- Change type: Documentation
- Main change: xLink - Update gifting documentation and Postman collection (dadeb52)
- Impact: Documentation with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Postman collection: 1 file: XLink-Service.postman_collection.json
- README: 1 file: README.md
- Shared utilities: 1 file: src/utils/giftingOpenApi.js

### Release Metrics

- Version bump: patch
- Files changed: 3
- Line changes: +55 / -14

## 4.5.1 (2026-12-12)

### Summary

- Change type: Repository update
- Main change: xLink - Add Minecraft player ID lookup by gamertag (b05b75e)
- Impact: Repository update with a small change footprint across repository files, HTTP API routes, Xbox, Minecraft, and PlayFab integrations.
- Bump reason: patch-level repository update

### Changed Areas

- Application bootstrap: 1 file: src/app.js
- Shared utilities: 1 file: src/utils/cache.js
- Xbox and Minecraft API routes: 1 file: src/routes/lookup.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 2 files: src/services/playfab.service.js, src/services/xbox.service.js

### Release Metrics

- Version bump: patch
- Files changed: 5
- Line changes: +82 / -5
## 4.5.0 (2026-12-11)

### Summary

- Change type: Documentation
- Main change: xLink - Update Marketplace API documentation and Postman collection (6fc8332)
- Impact: Documentation with a medium change footprint across repository files, HTTP API routes.
- Bump reason: medium change footprint (6 files, 658 total line changes)

### Changed Areas

- Postman collection: 1 file: XLink-Service.postman_collection.json
- README: 1 file: README.md
- Shared utilities: 3 files: src/utils/giftingOpenApi.js, src/utils/openapiCompleteness.js, plus 1 more
- Xbox and Minecraft API routes: 1 file: src/routes/redeem.yaml

### Release Metrics

- Version bump: minor
- Files changed: 6
- Line changes: +637 / -21

## 4.4.1 (2026-12-11)

### Summary

- Change type: Repository update
- Main change: xLink - Extend Marketplace authentication and token bindings (cce2c29)
- Impact: Repository update with a small change footprint across repository files, HTTP API routes, Xbox, Minecraft, and PlayFab integrations.
- Bump reason: patch-level repository update

### Changed Areas

- Runtime configuration: 1 file: src/config/env.js
- Xbox and Minecraft API routes: 2 files: src/routes/auth.routes.js, src/routes/minecraft.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/auth.service.js

### Release Metrics

- Version bump: patch
- Files changed: 4
- Line changes: +10 / -5
## 4.2.0 (2026-08-11)

### Summary

- Change type: Test coverage
- Main change: xLink - Fix Microsoft OAuth refresh flow handling (d44ac20)
- Impact: Test coverage with a medium change footprint across HTTP API routes, Xbox, Minecraft, and PlayFab integrations, repository files.
- Bump reason: medium change footprint (6 files, 292 total line changes)

### Changed Areas

- Shared utilities: 1 file: src/utils/swagger.js
- Tests: 2 files: tests/healthReadiness.test.js, tests/microsoftRefresh.test.js
- Xbox and Minecraft API routes: 2 files: src/routes/auth.routes.js, src/routes/health.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/microsoft.service.js

### Release Metrics

- Version bump: minor
- Files changed: 6
- Line changes: +265 / -27

## 4.3.0 (2026-08-11)

### Summary

- Change type: Test coverage
- Main change: xLink - Rotate bound Minecraft session credentials (b08a75a)
- Impact: Test coverage with a medium change footprint across HTTP API routes, Xbox, Minecraft, and PlayFab integrations, repository files.
- Bump reason: medium change footprint (7 files, 323 total line changes)

### Changed Areas

- Shared utilities: 2 files: src/utils/http.js, src/utils/tokenBinding.js
- Tests: 2 files: tests/minecraftTokenRefresh.test.js, tests/tokenBinding.test.js
- Xbox and Minecraft API routes: 1 file: src/routes/minecraft.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 2 files: src/services/minecraft.service.js, src/services/playfab.service.js

### Release Metrics

- Version bump: minor
- Files changed: 7
- Line changes: +303 / -20

## 4.3.1 (2026-08-11)

### Summary

- Change type: Documentation
- Main change: xLink - Document authentication refresh contracts (c7fed7d)
- Impact: Documentation with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- README: 1 file: README.md

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +5 / -3

## 4.4.0 (2026-08-11)

### Summary

- Change type: Test coverage
- Main change: Merge (d1818cc)
- Impact: Test coverage with a medium change footprint across repository files, HTTP API routes, Xbox, Minecraft, and PlayFab integrations.
- Bump reason: medium change footprint (14 files, 623 total line changes)

### Changed Areas

- README: 1 file: README.md
- Shared utilities: 3 files: src/utils/http.js, src/utils/swagger.js, plus 1 more
- Tests: 4 files: tests/healthReadiness.test.js, tests/microsoftRefresh.test.js, plus 2 more
- Xbox and Minecraft API routes: 3 files: src/routes/auth.routes.js, src/routes/health.routes.js, plus 1 more
- Xbox, Microsoft, and PlayFab service integrations: 3 files: src/services/microsoft.service.js, src/services/minecraft.service.js, plus 1 more

### Notable Changes

- Harden OAuth and Minecraft session refresh

### Release Metrics

- Version bump: minor
- Files changed: 14
- Line changes: +573 / -50
## 4.1.1 (2026-08-09)

### Summary

- Change type: Maintenance
- Main change: xLink - Fix missing CI test script (6e235ef)
- Impact: Maintenance with a small change footprint across project dependencies.
- Bump reason: patch-level repository update

### Changed Areas

- Dependencies: 1 file: package.json

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +3 / -0
## 4.1.0 (2026-07-31)

### Summary

- Change type: Test coverage
- Main change: xLink - Add support for optional successPath in browser sessions (0e876a2)
- Impact: Test coverage with a medium change footprint across repository files, HTTP API routes, Xbox, Minecraft, and PlayFab integrations.
- Bump reason: medium change footprint (6 files, 83 total line changes)

### Changed Areas

- README: 1 file: README.md
- Shared utilities: 1 file: src/utils/swagger.js
- Tests: 2 files: tests/browserAuthRoutes.test.js, tests/microsoftAuth.test.js
- Xbox and Minecraft API routes: 1 file: src/routes/auth.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/oauthSession.service.js

### Release Metrics

- Version bump: minor
- Files changed: 6
- Line changes: +73 / -10
## 4.0.0 (2026-07-31)

### Summary

- Change type: Repository update
- Main change: xLink - Update .gitignore (f3bd6fa)
- Impact: Repository update with a large change footprint across repository files.
- Bump reason: large change footprint (1 files, 4492 total line changes)

### Changed Areas

- Repository files: 1 file: .gitignore

### Release Metrics

- Version bump: major
- Files changed: 1
- Line changes: +1 / -4491
## 3.6.2 (2026-07-30)

### Summary

- Change type: Repository update
- Main change: xLink - Add repository community files (85d778b)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Repository files: 2 files: CODE_OF_CONDUCT.md, CONTRIBUTING.md
- Security documentation: 1 file: SECURITY.md

### Release Metrics

- Version bump: patch
- Files changed: 3
- Line changes: +169 / -1
## 3.6.1 (2026-07-30)

### Summary

- Change type: Documentation
- Main change: xLink - Fix README disclaimer formatting (bdd6f04)
- Impact: Documentation with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- README: 1 file: README.md

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +1 / -1
## 3.6.0 (2026-07-30)

### Summary

- Change type: CI and automation
- Main change: xLink - Standardize GitHub workflows (fc192a3)
- Impact: CI and automation with a medium change footprint across CI and release automation.
- Bump reason: medium change footprint (4 files, 207 total line changes)

### Changed Areas

- GitHub configuration: 1 file: .github/dependabot.yml
- GitHub workflows: 3 files: .github/workflows/automated-version-tags.yml, .github/workflows/ci.yml, plus 1 more

### Release Metrics

- Version bump: minor
- Files changed: 4
- Line changes: +87 / -120
## 3.4.0 (2026-07-24)

### Summary

- Change type: Test coverage
- Main change: xLink - Add Microsoft auth pipeline tests and service implementation (276f2a7)
- Impact: Test coverage with a medium change footprint across Xbox, Minecraft, and PlayFab integrations, test coverage.
- Bump reason: medium change footprint (2 files, 359 total line changes)

### Changed Areas

- Tests: 1 file: tests/microsoftAuth.test.js
- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/auth.service.js

### Release Metrics

- Version bump: minor
- Files changed: 2
- Line changes: +359 / -0

## 3.4.1 (2026-07-24)

### Summary

- Change type: Repository update
- Main change: xLink - Implement OAuth session store and Microsoft callback helper (db4c705)
- Impact: Repository update with a small change footprint across Xbox, Minecraft, and PlayFab integrations.
- Bump reason: patch-level repository update

### Changed Areas

- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/oauthSession.service.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +97 / -0

## 3.5.0 (2026-07-24)

### Summary

- Change type: Test coverage
- Main change: xLink - Add browser OAuth routes and end-to-end tests (009c168)
- Impact: Test coverage with a medium change footprint across HTTP API routes, test coverage.
- Bump reason: medium change footprint (2 files, 241 total line changes)

### Changed Areas

- Tests: 1 file: tests/browserAuthRoutes.test.js
- Xbox and Minecraft API routes: 1 file: src/routes/auth.routes.js

### Release Metrics

- Version bump: minor
- Files changed: 2
- Line changes: +142 / -99

## 3.5.1 (2026-07-24)

### Summary

- Change type: Repository update
- Main change: xLink - Add modern Microsoft OAuth support and refactor service (d8c6b53)
- Impact: Repository update with a small change footprint across Xbox, Minecraft, and PlayFab integrations.
- Bump reason: patch-level repository update

### Changed Areas

- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/microsoft.service.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +143 / -18

## 3.5.2 (2026-07-24)

### Summary

- Change type: Repository update
- Main change: xLink - Expand environment config for Entra OAuth integration (8681c62)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Deployment configuration: 1 file: production.env.example
- Repository files: 1 file: .env
- Runtime configuration: 1 file: src/config/env.js

### Release Metrics

- Version bump: patch
- Files changed: 3
- Line changes: +18 / -0

## 3.5.3 (2026-07-24)

### Summary

- Change type: Documentation
- Main change: xLink - Expand README with Entra OAuth flows, config, and usage (eb036cd)
- Impact: Documentation with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- README: 1 file: README.md

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +52 / -5

## 3.5.4 (2026-07-24)

### Summary

- Change type: Repository update
- Main change: xLink - Add browser OAuth routes to Swagger documentation (df7062a)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Shared utilities: 1 file: src/utils/swagger.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +80 / -1

## 3.5.5 (2026-07-24)

### Summary

- Change type: Repository update
- Main change: xLink - Adjust browser callback and expand OAuth path sorting (36b1792)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Application bootstrap: 1 file: src/app.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +3 / -2
## 3.1.0 (2026-07-05)

### Summary

- Change type: Repository update
- Main change: xLink - Expand PeopleHub API integration with new endpoints and methods (3a48196)
- Impact: Repository update with a medium change footprint across HTTP API routes, Xbox, Minecraft, and PlayFab integrations.
- Bump reason: medium change footprint (2 files, 263 total line changes)

### Changed Areas

- Xbox and Minecraft API routes: 1 file: src/routes/people.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/xbox.service.js

### Release Metrics

- Version bump: minor
- Files changed: 2
- Line changes: +251 / -12

## 3.2.0 (2026-07-05)

### Summary

- Change type: Repository update
- Main change: xLink - Add MPSD session services and route handlers (6fd768d)
- Impact: Repository update with a medium change footprint across HTTP API routes, Xbox, Minecraft, and PlayFab integrations.
- Bump reason: medium change footprint (2 files, 511 total line changes)

### Changed Areas

- Xbox and Minecraft API routes: 1 file: src/routes/mpsd.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/mpsd.service.js

### Release Metrics

- Version bump: minor
- Files changed: 2
- Line changes: +511 / -0

## 3.3.0 (2026-07-05)

### Summary

- Change type: Repository update
- Main change: xLink - Add RTA service and route handlers (eade709)
- Impact: Repository update with a medium change footprint across HTTP API routes, Xbox, Minecraft, and PlayFab integrations.
- Bump reason: medium change footprint (2 files, 351 total line changes)

### Changed Areas

- Xbox and Minecraft API routes: 1 file: src/routes/rta.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/rta.service.js

### Release Metrics

- Version bump: minor
- Files changed: 2
- Line changes: +351 / -0

## 3.3.1 (2026-07-05)

### Summary

- Change type: Repository update
- Main change: xLink - Add presence title update and removal endpoints (2625886)
- Impact: Repository update with a small change footprint across HTTP API routes, Xbox, Minecraft, and PlayFab integrations.
- Bump reason: patch-level repository update

### Changed Areas

- Xbox and Minecraft API routes: 1 file: src/routes/presence.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/xbox.service.js

### Release Metrics

- Version bump: patch
- Files changed: 2
- Line changes: +112 / -8

## 3.3.2 (2026-07-05)

### Summary

- Change type: Repository update
- Main change: xLink - Expand environment config with XSAPI/XAL support variables (9352765)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Deployment configuration: 1 file: production.env.example
- Runtime configuration: 1 file: src/config/env.js

### Release Metrics

- Version bump: patch
- Files changed: 2
- Line changes: +17 / -0

## 3.3.3 (2026-07-05)

### Summary

- Change type: Repository update
- Main change: xLink - Integrate XSAPI, RTA, and MPSD routes and services (21ac4be)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Application bootstrap: 1 file: src/app.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +18 / -1

## 3.3.4 (2026-07-05)

### Summary

- Change type: Repository update
- Main change: xLink - Add XSAPI, RTA, and MPSD to Swagger docs (d29b074)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Shared utilities: 1 file: src/utils/swagger.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +6 / -0

## 3.3.5 (2026-07-05)

### Summary

- Change type: Repository update
- Main change: Merge remote-tracking branch 'origin/master' (ecdb4c4)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Changelog: 1 file: CHANGELOG.md

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +22 / -0
## 3.0.0 (2026-07-05)

### Summary

- Change type: Test coverage
- Main change: xLink - Implement XSAPI services with authentication and request handling (af5319f)
- Impact: Test coverage with a large change footprint across HTTP API routes, Xbox, Minecraft, and PlayFab integrations, repository files.
- Bump reason: large change footprint (7 files, 1001 total line changes)

### Changed Areas

- Shared utilities: 1 file: src/utils/xsapiContext.js
- Tests: 1 file: tests/xsapi.test.js
- Xbox and Minecraft API routes: 1 file: src/routes/xsapi.routes.js
- Xbox, Microsoft, and PlayFab service integrations: 4 files: src/services/xsapiAuth.service.js, src/services/xsapiCrypto.service.js, plus 2 more

### Release Metrics

- Version bump: major
- Files changed: 7
- Line changes: +1001 / -0
## 2.0.0 (2026-06-23)

### Summary

- Change type: Repository update
- Main change: xLink - Add gitignore (d05be9d)
- Impact: Repository update with a large change footprint across repository files.
- Bump reason: large change footprint (1 files, 4491 total line changes)

### Changed Areas

- Repository files: 1 file: .gitignore

### Release Metrics

- Version bump: major
- Files changed: 1
- Line changes: +4491 / -0
## 1.0.7 (2026-06-01)

### Summary

- Change type: Repository update
- Main change: xLink - Add proxy support to HTTP client configuration (61effce)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Shared utilities: 1 file: src/utils/http.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +1 / -0

## 1.0.8 (2026-06-01)

### Summary

- Change type: Repository update
- Main change: Merge remote-tracking branch 'origin/master' (12e63da)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Changelog: 1 file: CHANGELOG.md

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +38 / -0
## 1.0.4 (2026-06-01)

### Summary

- Change type: Repository update
- Main change: xLink - Refactor redeem service: centralize body validation and streamline flow initialization (8ddf53c)
- Impact: Repository update with a small change footprint across HTTP API routes.
- Bump reason: patch-level repository update

### Changed Areas

- Xbox and Minecraft API routes: 1 file: src/routes/redeem.routes.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +36 / -16

## 1.0.5 (2026-06-01)

### Summary

- Change type: Repository update
- Main change: Merge remote-tracking branch 'origin/master' (b7494d7)
- Impact: Repository update with a small change footprint across repository files.
- Bump reason: patch-level repository update

### Changed Areas

- Changelog: 1 file: CHANGELOG.md

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +19 / -0
## 1.0.2 (2026-06-01)

### Summary

- Change type: Repository update
- Main change: xLink - Enhance redeem service with input normalization (e9b657f)
- Impact: Repository update with a small change footprint across Xbox, Minecraft, and PlayFab integrations.
- Bump reason: patch-level repository update

### Changed Areas

- Xbox, Microsoft, and PlayFab service integrations: 1 file: src/services/redeem.service.js

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +76 / -28
## 1.0.1 (2026-05-25)

### Summary

- Change type: CI and automation
- Main change: xLink - Add validation for Discord webhook and improve error handling (f17385c)
- Impact: CI and automation with a small change footprint across CI and release automation.
- Bump reason: patch-level repository update

### Changed Areas

- GitHub workflows: 1 file: .github/workflows/discord-notifications.yml

### Release Metrics

- Version bump: patch
- Files changed: 1
- Line changes: +9 / -1
