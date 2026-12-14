# Pages Arcana

**Standalone HTML/CSS artifact publishing and isolated rendering service for the Arcanada ecosystem.**

## Project canon

Read [PROJECT-CANON.md](PROJECT-CANON.md) for the authoritative mission, goals, autonomy status, delivery path, and reporting contract. Latest status report: [reports/SELF-REPORT.md](reports/SELF-REPORT.md).

## Overview

Pages Arcana lets authorized users and their delegated agents publish static HTML/CSS dashboards, analytical reports, infographics, and interface prototypes with bounded raster images through an HTTP API and Custodium MCP capabilities.

Key architectural boundaries:

- **Standalone product.** Pages Arcana is not Control Arcana Content, Publisher (external social publishing), or a dashboard-only application. It is the single HTML/CSS safe publishing and artifact-rendering block in the ecosystem.
- **No user JavaScript.** User-supplied markup is strictly sanitized and combined only with curated first-party declarative components.
- **Origin-isolated viewer.** Control API & landing live at `https://arcanada.page` (legacy alias `https://pages.arcanada.ai`), while rendered pages and uploaded media are served from the dedicated renderer origin `https://render.arcanada.page` (`RENDERER_ORIGIN`, legacy 301 alias `https://pages-render.arcanada.ai`) isolated from identity (`auth.arcanada.ai`) and administrative sessions, with zero cookies and strict `Content-Security-Policy` headers.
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
| Active pages per account | 20 |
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

## License

MIT — see [LICENSE](LICENSE).
