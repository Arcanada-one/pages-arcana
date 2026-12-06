# Pages Arcana — External Free Beta Admission Assessment

- **Evaluated at:** 2026-12-06T04:39:24.179Z
- **Admission verdict:** **PAUSED_SAFE**
- **Public external user uploads admitted:** `false` (`PUBLIC_BETA_UPLOADS_ENABLED` remains `false`)
- **Gate summary:** 4/7 PASS, 3 NOT_MEASURED (production infrastructure prerequisites), 0 FAIL

## Admission Criteria Evaluation

| Check | Category | Verdict | Evidence |
|---|---|---|---|
| `internal_pilot_synthetic_scenarios` | pilot_evidence | **PASS** | Observed 12/12 synthetic pilot scenarios PASS (p95 render latency 8.567 ms) |
| `default_off_public_beta_gate` | application | **PASS** | PUBLIC_BETA_UPLOADS_ENABLED observed as false (fail-closed default) |
| `auth_arcana_jwks_format_compatibility` | application | **PASS** | Live Auth Arcana JWKS probe: REACHABLE_COMPATIBLE (alg: EdDSA) |
| `ecosystem_card_and_landing_stub` | public_surface | **PASS** | arcanada.ai ecosystem card (In development, actual AAL NOT_MEASURED, no premature CTA) landed on arcanada-landing main; Control API GET / landing stub verified |
| `production_dual_origin_dns_and_tls` | production_infrastructure | **NOT_MEASURED** | Separate production subdomains (e.g., pages.arcanada.ai and pages-render.arcanada.ai) DNS records and TLS reverse-proxy vhosts are not yet provisioned |
| `production_auth_arcana_client_enrollment` | production_infrastructure | **NOT_MEASURED** | Live Auth Arcana OAuth client and pages:read/pages:write/pages:share/pages:ops.read scopes are not yet enrolled on auth.arcanada.ai |
| `production_compose_broker_and_edge_purge` | production_infrastructure | **NOT_MEASURED** | Self-hosted production compose-broker allowlist, container activation, and edge cache purge webhook are not yet provisioned |

## Required Before Enabling External Free Beta Uploads

External user uploads remain strictly blocked (`PUBLIC_BETA_UPLOADS_ENABLED=false`) until the three `NOT_MEASURED` production prerequisites above are provisioned and re-verified on the live staging origins:

1. Provision DNS and TLS reverse-proxy vhosts for two strictly separate origins (`pages.arcanada.ai` for API/landing and a dedicated renderer origin such as `pages-render.arcanada.ai`).
2. Enroll the `pages-arcana` resource/audience and scoped free publishing scopes (`pages:read`, `pages:write`, `pages:share`, and M2M-only `pages:ops.read`) in Auth Arcana.
3. Enroll `pages-arcana` in the production self-hosted compose broker, configure `CACHE_PURGE_HOOK_URL`, verify live `/health` + `/ready`, and re-run the synthetic pilot against the live staging origins before flipping `PUBLIC_BETA_UPLOADS_ENABLED=true`.
