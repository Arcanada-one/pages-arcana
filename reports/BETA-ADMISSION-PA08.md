# Pages Arcana — External Free Beta Admission Assessment

- **Evaluated at:** 2026-12-06T05:43:12.075Z
- **Deployed commit:** `82ee7fd7dffd77b6b25c943eab00234a4db8a22c`
- **Admission verdict:** **PAUSED_SAFE**
- **Public external user uploads admitted:** `false` (`PUBLIC_BETA_UPLOADS_ENABLED` remains `false` until explicit rollout flip)
- **Gate summary:** 5/7 PASS, 2 NOT_MEASURED, 0 FAIL

## Admission Criteria Evaluation

| Check | Category | Verdict | Evidence |
|---|---|---|---|
| `internal_pilot_synthetic_scenarios` | pilot_evidence | **PASS** | Observed 12/12 synthetic pilot scenarios PASS (p95 render latency 8.567 ms) |
| `default_off_public_beta_gate` | application | **PASS** | PUBLIC_BETA_UPLOADS_ENABLED observed as false (fail-closed default) |
| `auth_arcana_jwks_format_compatibility` | application | **PASS** | Live Auth Arcana JWKS probe: REACHABLE_COMPATIBLE (alg: EdDSA) |
| `ecosystem_card_and_landing_stub` | public_surface | **PASS** | Live https://arcanada.ai/en/ecosystem/pages-arcana returned HTTP 200 (In development, no premature CTA); Control API GET / landing stub verified |
| `production_dual_origin_dns_and_tls` | production_infrastructure | **PASS** | Live dual-origin HTTPS verified: https://pages.arcanada.ai/health (200, role=api, HSTS) and https://pages-render.arcanada.ai/health (200, role=renderer, sandbox CSP) |
| `production_auth_arcana_client_enrollment` | production_infrastructure | **NOT_MEASURED** | Live Auth Arcana client/scope enrollment incomplete (scopesAdvertised=false, liveAuthVerdict=NOT_MEASURED) |
| `production_compose_broker_and_edge_purge` | production_infrastructure | **NOT_MEASURED** | Production compose-broker or edge purge not yet verified (readyStatus=200, commitHex=true, purgeConfigured=true, liveEdgePurge=false) |

## Remaining Prerequisites

1. `production_auth_arcana_client_enrollment` (NOT_MEASURED): Live Auth Arcana client/scope enrollment incomplete (scopesAdvertised=false, liveAuthVerdict=NOT_MEASURED)
2. `production_compose_broker_and_edge_purge` (NOT_MEASURED): Production compose-broker or edge purge not yet verified (readyStatus=200, commitHex=true, purgeConfigured=true, liveEdgePurge=false)
