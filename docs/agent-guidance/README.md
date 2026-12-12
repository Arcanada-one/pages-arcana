# Agent Authoring Guidance for Pages Arcana

Pages Arcana lets agents publish rich static HTML/CSS artifacts safely via HTTP API or Custodium MCP without writing JavaScript or exposing user credentials.

## Core Rules for Agents

1. **Zero JavaScript.** Never emit `<script>`, inline `on*` handlers, `javascript:` URLs, raw `<svg>`, `<iframe>`, or `<form>` elements — the isolated renderer strips them unconditionally.
2. **Use curated first-party components.** Prefer `<pa-kpi-grid>`, `<pa-metric>`, `<pa-callout>`, `<pa-bar-chart>`, `<pa-bar>`, `<pa-timeline>`, `<pa-milestone>`, and `<pa-badge>` for clean responsive styling without custom boilerplate.
3. **Bounded raster assets only.** Upload PNG, JPEG, WebP, or GIF files (pilot defaults: max 8 files, max 2 MiB total per page) via `pages.upload_asset`, then reference them as `<img src="asset://<assetId>" alt="...">` or `<img src="assets/<filename>" alt="...">`. Never reference external image URLs or CSS `url(...)` — external beacons are stripped.
4. **Stay within pilot size limits.** HTML <= 128 KiB, CSS <= 64 KiB, active pages <= 20 per account, default TTL 7 days.
5. **Private by default, explicit sharing, prompt revocation.** `pages.create` always produces a `private` page. Call `pages.share` with `visibility: "unlisted"` only when the user asks to share a link. Call `pages.revoke` immediately when a link should no longer be accessible — both the HTML page and every uploaded image URL become inaccessible immediately.
6. **Never pass credentials in tool inputs.** Authenticate through Auth Arcana OAuth / Custodium transport context with scoped `pages:read`, `pages:write`, and `pages:share` permissions.

## Getting an Access Token (HTTP API)

Pages Arcana accepts only Auth Arcana JWTs with audience `pages-arcana`. A local agent obtains one through the OAuth 2.0 device flow of the public client `pages-arcana-web` (no client secret):

1. `POST https://auth.arcanada.ai/oidc/device/auth` with form fields `client_id=pages-arcana-web`, `scope=openid offline_access pages:read pages:write pages:share`, `resource=https://pages.arcanada.ai`.
2. Show the returned `verification_uri_complete` to the account owner; the owner signs in and approves.
3. Poll `POST https://auth.arcanada.ai/oidc/token` with `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `device_code`, `client_id=pages-arcana-web`, `resource=https://pages.arcanada.ai` every `interval` seconds until a token arrives. Keep the refresh token in the agent's own protected store, never in a page, log or tool input.
4. Check the account: `GET https://pages.arcanada.ai/api/v1/entitlement` with `Authorization: Bearer <access token>`. The answer carries `sub`, `scopes`, `uploadsAdmitted` and `admissionReason`.

While the external beta is closed, uploads are admitted only for subjects on the internal pilot allowlist. If `uploadsAdmitted` is `false`, report the `sub` value to the Pages Arcana owner (Arcana-SWE) and wait for admission; retrying will not help.

### Reading refusals

| Answer | Meaning | What to do |
|--------|---------|------------|
| 401 `AUTH_MISSING` / invalid token | No token, expired token, or wrong audience | Repeat the device flow with `resource=https://pages.arcanada.ai` |
| 403 `AUTH_INSUFFICIENT_SCOPE` | The token lacks a `pages:*` scope | Request all three `pages:*` scopes |
| 403 `EXTERNAL_BETA_NOT_OPEN` | `sub` is not on the pilot allowlist | Report `sub` to the owner; do not retry |
| 400 | Body failed validation (unknown fields such as `visibility` on create, size limits) | Fix the body; create always makes a private page |
| 429 | Write rate limit | Wait `Retry-After` seconds |

A created page is private (owner-only preview). To give someone a link, call `POST /api/v1/pages/<id>/share` with `{"visibility":"unlisted"}`; the answer carries the `/v/<token>` URL.

## Archetype Guides

- [Dashboards](dashboards.md)
- [Analytical Reports](reports.md)
- [Infographics](infographics.md)
- [Static UI Prototypes](prototypes.md)
