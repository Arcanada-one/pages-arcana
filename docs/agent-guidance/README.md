# Agent Authoring Guidance for Pages Arcana

Pages Arcana lets agents publish rich static HTML/CSS artifacts safely via HTTP API or Custodium MCP without writing JavaScript or exposing user credentials.

## Core Rules for Agents

1. **Zero JavaScript.** Never emit `<script>`, inline `on*` handlers, `javascript:` URLs, raw `<svg>`, `<iframe>`, or `<form>` elements — the isolated renderer strips them unconditionally.
2. **Use curated first-party components.** Prefer `<pa-kpi-grid>`, `<pa-metric>`, `<pa-callout>`, `<pa-bar-chart>`, `<pa-bar>`, `<pa-timeline>`, `<pa-milestone>`, and `<pa-badge>` for clean responsive styling without custom boilerplate.
3. **Bounded raster assets only.** Upload PNG, JPEG, WebP, or GIF files (pilot defaults: max 8 files, max 2 MiB total per page) via `pages.upload_asset`, then reference them as `<img src="asset://<assetId>" alt="...">` or `<img src="assets/<filename>" alt="...">`. Never reference external image URLs or CSS `url(...)` — external beacons are stripped.
4. **Stay within pilot size limits.** HTML <= 128 KiB, CSS <= 64 KiB, active pages <= 20 per account, default TTL 7 days.
5. **Private by default, explicit sharing, prompt revocation.** `pages.create` always produces a `private` page. Call `pages.share` with `visibility: "unlisted"` only when the user asks to share a link. Call `pages.revoke` immediately when a link should no longer be accessible — both the HTML page and every uploaded image URL become inaccessible immediately.
6. **Never pass credentials in tool inputs.** Authenticate through Auth Arcana OAuth / Custodium transport context with scoped `pages:read`, `pages:write`, and `pages:share` permissions.

## Archetype Guides

- [Dashboards](dashboards.md)
- [Analytical Reports](reports.md)
- [Infographics](infographics.md)
- [Static UI Prototypes](prototypes.md)
