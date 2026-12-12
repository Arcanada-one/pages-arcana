# Security Policy

## Supported Scope

Pages Arcana is in external free beta. External user uploads are disabled by default in code (`PUBLIC_BETA_UPLOADS_ENABLED=false`); production enabled them on 2026-12-12 after the external beta admission gate passed 7/7 (`reports/BETA-ADMISSION-PA08.md`).

## Reporting a Vulnerability

Send a confidential report to **security@arcanada.ai**. Do not publish credential values, private endpoints, affected user data, or active exploit details in a public issue. Provide a minimal synthetic reproducer, the affected commit, expected and observed behavior, and a way to contact you.

Target response windows:

- Acknowledgement within 72 hours; triage within 7 days.
- Remediation targets: 90 days for high/critical, 180 days for medium, best effort for low.
- Coordinated disclosure within 14 days after a fix or 120 days after report, whichever comes first.

## Security Invariants

1. **No user JavaScript.** User-supplied HTML and CSS are parsed and sanitized; scripts, inline event handlers, raw SVG, frames, forms, and dangerous URL schemes (`javascript:`, `vbscript:`, `data:`) are stripped.
2. **Origin isolation.** Rendered pages and uploaded raster assets are served exclusively from a dedicated renderer origin (`RENDERER_ORIGIN`) separate from identity (`auth.arcanada.ai`), API control endpoints, and administrative sessions, with zero cookies and strict `Content-Security-Policy` headers.
3. **Auth Arcana identity without staff privileges.** All write and private-read endpoints require valid Auth Arcana tokens or introspected keys with scoped `pages:*` permissions. Ordinary users never receive staff or cross-tenant privileges.
4. **Bounded raster media.** Only verified raster formats (PNG, JPEG, WebP, GIF validated by binary magic bytes and header dimensions) are accepted within strict per-page count and byte quotas.
5. **Immediate revocation across HTML, media, and cache.** Revoking or deleting a page increments its revocation epoch, purges renderer cache entries, and immediately returns `404`/`410` with `Cache-Control: no-store` for both the document and every asset URL.
