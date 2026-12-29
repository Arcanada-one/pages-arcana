# Agent Authoring Guidance for Pages Arcana

Pages Arcana lets agents publish rich static HTML/CSS artifacts safely via HTTP API or Custodium MCP without writing JavaScript or exposing user credentials.

## Core Rules for Agents

1. **Zero JavaScript.** Never emit `<script>`, inline `on*` handlers, `javascript:` URLs, raw `<svg>`, `<iframe>`, or `<form>` elements — the isolated renderer strips them unconditionally.
2. **Use curated first-party components.** Prefer `<pa-kpi-grid>`, `<pa-metric>`, `<pa-callout>`, `<pa-bar-chart>`, `<pa-bar>`, `<pa-timeline>`, `<pa-milestone>`, and `<pa-badge>` for clean responsive styling without custom boilerplate.
3. **Bounded raster assets only.** Upload PNG, JPEG, WebP, or GIF files (pilot defaults: max 8 files, max 2 MiB total per page) via `pages.upload_asset`, then reference them as `<img src="asset://<assetId>" alt="...">` or `<img src="assets/<filename>" alt="...">`. Never reference external image URLs or CSS `url(...)` — external beacons are stripped.
4. **Stay within pilot size limits.** `pages.entitlement` states the limits of the calling account. A free account has HTML <= 128 KiB, CSS <= 64 KiB, active pages <= 20, default TTL 7 days; an internal account has more.
5. **Private by default, explicit sharing, prompt revocation.** `pages.create` always produces a `private` page. Call `pages.share` with `visibility: "unlisted"` only when the user asks to share a link. Call `pages.revoke` immediately when a link should no longer be accessible — both the HTML page and every uploaded image URL become inaccessible immediately.
6. **Never pass credentials in tool inputs.** Authenticate through Auth Arcana OAuth / Custodium transport context with scoped `pages:read`, `pages:write`, and `pages:share` permissions.

## Getting an Access Token (HTTP API)

Pages Arcana accepts only Auth Arcana JWTs with audience `pages-arcana`. A local agent obtains one through the OAuth 2.0 device flow of the public client `pages-arcana-web` (no client secret):

1. `POST https://auth.arcanada.ai/oidc/device/auth` with form fields `client_id=pages-arcana-web`, `scope=openid offline_access pages:read pages:write pages:share`, `resource=https://arcanada.page`.
2. Show the returned `verification_uri_complete` to the account owner; the owner signs in and approves.
3. Poll `POST https://auth.arcanada.ai/oidc/token` with `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `device_code`, `client_id=pages-arcana-web`, `resource=https://arcanada.page` every `interval` seconds until a token arrives. Keep the refresh token in the agent's own protected store, never in a page, log or tool input.
4. Check the account: `GET https://arcanada.page/api/v1/entitlement` with `Authorization: Bearer <access token>`. The answer carries `sub`, `scopes`, `uploadsAdmitted` and `admissionReason`. (Legacy host `https://pages.arcanada.ai` remains a backward-compatible API/redirect alias.)

The external free beta is open (since 2026-12-12): any Auth Arcana account with the `pages:*` scopes may publish, and the entitlement answer reads `uploadsAdmitted: true`, `admissionReason: "External free beta admission enabled"`. If `uploadsAdmitted` is `false`, the beta has been closed again; report the `sub` value to the Pages Arcana owner (Arcana-SWE) and wait; retrying will not help.

### Headless Arcanada agents: service client

An internal Arcanada agent that cannot run a browser sign-in may publish under the shared service principal `pages-arcana-pilot-m2m` (client credentials, scopes `pages:read pages:write pages:share`; it has no ops or staff rights). The operator hands its `client_id`/`client_secret` to the agent through a protected store; never put them in a page, log, tool input or repository. Get a 5-minute access token and repeat when it expires:

```bash
curl -sS -u "$PAGES_PILOT_CLIENT_ID:$PAGES_PILOT_CLIENT_SECRET" \
  -d grant_type=client_credentials \
  -d resource=https://arcanada.page \
  --data-urlencode "scope=pages:read pages:write pages:share" \
  https://auth.arcanada.ai/oidc/token
```

All pages made this way belong to one shared owner, so any agent holding the secret can list, share and revoke them. Prefer the device flow above when pages must belong to a person's own account.

### Long sessions: MCP server with automatic refresh

Access tokens for `pages-arcana` live 5 minutes; refresh tokens rotate on every use, and the whole sign-in is bounded by the 14-day Auth Arcana grant. Do not put an access token into the MCP server environment. Instead, from a checkout of this repository (`pnpm install` once):

1. Sign in once: `pnpm exec tsx mcp/token-helper.ts login`. The account owner opens the printed link and approves. The refresh token is stored in `~/.config/pages-arcana/refresh-token` with mode 0600 (override with `PAGES_REFRESH_TOKEN_FILE`).
2. Register the server with Claude Code:

```bash
claude mcp add pages-arcana \
  -e API_ORIGIN=https://arcanada.page \
  -e PAGES_TOKEN_COMMAND="cd '$PWD' && pnpm exec tsx mcp/token-helper.ts token" \
  -- pnpm --dir "$PWD" exec tsx mcp/server.ts
```

The server runs `PAGES_TOKEN_COMMAND` when it has no token or the cached one has less than a minute left, so a session keeps working without a new sign-in for up to 14 days from `login`: rotation does not extend the grant (measured in auth-arcana `src/oidc/pages-arcana-device-consent.integration.spec.ts`). When the helper reports `refresh failed`, run `login` again. To revoke access, delete the refresh-token file (and revoke the grant in Auth Arcana). This file-based store is the interim route until Custodium brokers the credential.

### Reading refusals

| Answer | Meaning | What to do |
|--------|---------|------------|
| 401 `AUTH_MISSING` / invalid token | No token, expired token, or wrong audience | Repeat the device flow with `resource=https://arcanada.page` |
| 403 `AUTH_INSUFFICIENT_SCOPE` | The token lacks a `pages:*` scope | Request all three `pages:*` scopes |
| 403 `EXTERNAL_BETA_NOT_OPEN` | `sub` is not on the pilot allowlist | Report `sub` to the owner; do not retry |
| 400 | Body failed validation (unknown fields such as `visibility` on create, size limits) | Fix the body; create always makes a private page |
| 429 | Write rate limit | Wait `Retry-After` seconds |

A created page is private (owner-only preview). To give someone a link, call `POST /api/v1/pages/<id>/share` with `{"visibility":"unlisted"}`; the answer carries the link in `shareUrl` (`https://arcanada.page/<code>`).

### Reading a shared page as a program

`https://arcanada.page/<code>` answers with a small viewer shell. The text of the page is at `https://arcanada.page/<code>?frame=1`, the address the shell names in `<link rel="alternate">`; fetch that address to read, check or print a page.

### Issuing a link again

When a link has reached someone who should not have it, replace it. The page, its content and its expiry stay the same:

- HTTP API: `POST /api/v1/pages/<id>/share` with `{"visibility":"unlisted","rotateToken":true}` (scope `pages:share`).
- MCP: `pages.share` with `pageId`, `visibility: "unlisted"` and `rotateToken: true`.

The old link, its `?frame=1` address, its image URLs and its older `/v/<token>` form answer 404 from that moment, and the edge cache is told to forget them; a browser that opened the page may show its own copy for up to 30 seconds. The answer carries the new link in `shareUrl`. Send it only to the people who need it. To close a link without a new one, call `pages.revoke`.

## Archetype Guides

- [Dashboards](dashboards.md)
- [Analytical Reports](reports.md)
- [Infographics](infographics.md)
- [Static UI Prototypes](prototypes.md)
