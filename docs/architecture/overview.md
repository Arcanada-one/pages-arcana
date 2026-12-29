# Pages Arcana — Architecture & Canon Ownership Boundary

## 1. Ownership Boundary

Pages Arcana is the **single standalone HTML/CSS publishing and artifact-rendering service** of Arcanada, the Laboratory of Autonomous Systems and Technologies (LAST).

| Concern | Owner | Notes |
|---|---|---|
| Static HTML/CSS publishing, safe preview sanitization, bounded raster uploads, isolated rendering, revocable unlisted sharing | **Pages Arcana** | Absorbs general safe HTML/CSS preview into one standalone block |
| User & agent authentication, OIDC/JWKS issuance, PAT/API key introspection, entitlement issuance | **Auth Arcana** | Pages Arcana holds no local user table; keyed exclusively by Auth Arcana `sub` UUID |
| Capability discovery, scoped agent execution, secret brokering | **Custodium Arcana** | External agents discover and invoke Pages Arcana capabilities without raw credentials |
| Outbound social media / third-party publishing | **Publisher** | Separate system; Pages Arcana never posts to external networks |
| Internal operational dashboards & admin content | **Control Arcana** | Separate system; Pages Arcana has no staff/admin session sharing |
| Public project catalogue of the laboratory & brand surface | **arcanada.ai** | Displays Pages Arcana card with actual autonomy status and no premature beta CTA |

## 2. Two-Origin Runtime Architecture

Pages Arcana runs as two strictly isolated HTTP origins backed by a shared storage layer:

1. **Control & Publishing API (`API_ORIGIN`, default loopback `127.0.0.1:3810`, production `https://arcanada.page`, legacy alias `https://pages.arcanada.ai`)**
   - Authenticates callers via Auth Arcana JWKS (`EdDSA` / `RS256`) or PAT/API-key introspection.
   - Resolves scoped free-tier entitlements (`pages:read`, `pages:write`, `pages:share`); denies any staff privilege escalation.
   - Validates HTML/CSS size limits, active page quotas, rate limits, and raster image magic bytes/dimensions.
   - Issues opaque page IDs (`pg_*`) and independent opaque share tokens (`sh_*`).
   - Enforces `private` visibility by default; supports revocable `unlisted` sharing.
   - Emits revocation events and cache-purge notifications synchronously on revoke/delete/update.

2. **Isolated Renderer & Viewer (`RENDERER_ORIGIN`, default loopback `127.0.0.1:3811`, production `https://render.arcanada.page`, legacy 301 alias `https://pages-render.arcanada.ai`)**
   - Separate origin from `auth.arcanada.ai`, `arcanada.page`, and any admin/control origin.
   - Never sets or reads session cookies (`Set-Cookie` never emitted; incoming `Cookie` ignored).
   - Serves sanitized HTML expanded with curated first-party declarative components (`<pa-*>`) and zero user JavaScript.
   - Answers a shared page as two documents. `/<code>` is the viewer shell: platform markup only, one storage key (`pages_arcana_theme`, the words `light` and `dark`), and from the author only the escaped title, description and preview image address. `/<code>?frame=1` is the author's document, which the shell shows in an iframe. Any other query answers `302` to `/<code>`. The private preview `/p/<id>` stays one document.
   - Emits strict security headers on every response: `Content-Security-Policy` (`default-src 'none'`, `script-src` with the SHA-256 hash of the one platform script, `frame-ancestors 'none'`, `sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy`. Two answers differ, and only with status 200:
     - the frame: `frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN`, with the same sandbox; the iframe attribute repeats the sandbox;
     - the shell: no sandbox, because it holds no author markup; `default-src 'none'`, one script hash, one style hash, `frame-src 'self'`, everything else `'none'`, `X-Frame-Options: DENY`.
   - Passes the light/dark word between the two documents: the first word in the frame's name, later words as messages. The shell listens only to the window of its frame, the frame only to its parent on this origin, and both take only the two words.
   - Prints from the frame address: the page offers a Print link, and the printed shell names the address.
   - Binds every media asset URL to `(opaqueToken, revocationEpoch, assetId)`. Revoking a page increments `revocationEpoch`, purges the in-memory render cache (and calls `CACHE_PURGE_HOOK_URL` with both page addresses and every image address when configured), and causes both HTML and media routes to immediately return `404`/`410` with `Cache-Control: no-store`.

## 3. Pilot Defaults (To Validate, Not Measured Capacity)

- HTML document limit: `128 KiB` (`131072` bytes)
- CSS stylesheet limit: `64 KiB` (`65536` bytes)
- Raster images per page: `8`
- Total raster image bytes per page: `2 MiB` (`2097152` bytes)
- Active pages per account: `20`; `500` for Arcanada internal and paid accounts (`MAX_ACTIVE_PAGES_EXTENDED`)
- Default page expiry: `7 days` (pilot ceiling `30 days`)
- Public external beta uploads: disabled by default (`PUBLIC_BETA_UPLOADS_ENABLED=false`)
- Deferred features: password-protected pages and discoverable public directory listings.
