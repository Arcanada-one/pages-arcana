# Pages Arcana

**Standalone HTML/CSS artifact publishing and isolated rendering service for the Arcanada Laboratory (LAST).**

## Project canon

Read [PROJECT-CANON.md](PROJECT-CANON.md) for the authoritative mission, goals, autonomy status, delivery path, and reporting contract. Latest status report: [reports/SELF-REPORT.md](reports/SELF-REPORT.md).

## Overview

Pages Arcana lets authorized users and their delegated agents publish static HTML/CSS dashboards, analytical reports, infographics, and interface prototypes with bounded raster images through an HTTP API and Custodium MCP capabilities.

Key architectural boundaries:

- **Standalone product.** Pages Arcana is not Control Arcana Content, Publisher (external social publishing), or a dashboard-only application. It is the single HTML/CSS safe publishing and artifact-rendering block in the laboratory.
- **No user JavaScript.** User-supplied markup is strictly sanitized and combined only with curated first-party declarative components.
- **Opaque-origin sandboxed viewer.** Control API, landing pages, and canonical user pages live on `https://arcanada.page` (canonical user page URL: `https://arcanada.page/<8-char-base62>`, assets: `https://arcanada.page/a/<shortCode>/<epoch>/<assetId>`; legacy `/v/sh_...` links on `arcanada.page`, `render.arcanada.page`, and `pages-render.arcanada.ai` return a single-hop 301). A user page is two documents: a small platform viewer shell at `/<code>`, which keeps the light/dark choice, and the author's document in a frame at `/<code>?frame=1`. Both are served by the isolated renderer process with Cookie stripped and Set-Cookie hidden; the author's document has a strict `Content-Security-Policy` opaque-origin sandbox (`sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox`, no `allow-same-origin`, hash-pinned `script-src 'sha256-...'` for the single first-party theme toggle script, zero user JS), fully isolated from identity (`auth.arcanada.ai`) and administrative sessions.
- **Private by default, revocable unlisted sharing.** Every created page defaults to `private`. Unlisted sharing uses opaque, high-entropy links; revoking a page immediately invalidates both HTML responses and media asset URLs across caches.
- **Auth Arcana identity, zero staff privileges.** Publishing requires an Auth Arcana identity with scoped `pages:*` free-tier entitlements. Ordinary users never receive staff privileges.
- **Internal pilot first.** Public external user uploads were gated off (`PUBLIC_BETA_UPLOADS_ENABLED=false`, still the code default) until internal pilot and external beta admission evidence was complete. Admission passed 7/7 on 2026-12-12 (`reports/BETA-ADMISSION-PA08.md`); production runs with the free beta open.

## Pilot Default Limits

The values below are initial **pilot defaults to validate**, not measured production capacity:

| Limit | Pilot Default |
|---|---|
| HTML document size | 128 KiB |
| CSS stylesheet size | 64 KiB |
| Raster images per page | 8 |
| Total raster asset size per page | 2 MiB |
| Active pages per account | 20 (Arcanada internal and paid accounts: 500) |
| Default page expiry | 7 days |

## Documentation

- [Project Canon](PROJECT-CANON.md)
- [Architecture & Ownership Boundary](docs/architecture/overview.md)
- [Release Route & Main-Only Delivery](docs/release-route.md)
- [Security Policy](SECURITY.md)
- [Auth Dependencies Manifest](auth.dependencies.yaml)
- [Latest Self-Report](reports/SELF-REPORT.md)

## Quick Start (Development)

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm dev:api       # Control & Publishing API on 127.0.0.1:3810
pnpm dev:renderer  # Isolated Renderer & Viewer on 127.0.0.1:3811
```

## About

Laboratory website: <https://arcanada.ai/en/>. Contact: mail@arcanada.ai.

## License

MIT — see [LICENSE](LICENSE).
