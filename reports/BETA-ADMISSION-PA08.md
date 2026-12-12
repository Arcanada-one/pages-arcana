# Pages Arcana — External Free Beta Admission Assessment

- **Evaluated at:** 2026-12-12T11:30:13.751Z
- **Deployed commit:** `cfc08f01fe58ee25c6634f695dbfa1cfd0811fe5`
- **Admission verdict:** **ADMITTED**
- **Public external user uploads admitted:** `true` (`PUBLIC_BETA_UPLOADS_ENABLED` remains `false` until explicit rollout flip)
- **Gate summary:** 7/7 PASS, 0 NOT_MEASURED, 0 FAIL

## Admission Criteria Evaluation

| Check | Category | Verdict | Evidence |
|---|---|---|---|
| `internal_pilot_synthetic_scenarios` | pilot_evidence | **PASS** | Observed 12/12 synthetic pilot scenarios PASS (p95 render latency 8.567 ms); live production dual-origin pilot 6/6 PASS |
| `default_off_public_beta_gate` | application | **PASS** | PUBLIC_BETA_UPLOADS_ENABLED observed as false (fail-closed default) |
| `auth_arcana_jwks_format_compatibility` | application | **PASS** | Live Auth Arcana JWKS probe: REACHABLE_COMPATIBLE (alg: EdDSA) |
| `ecosystem_card_and_landing_stub` | public_surface | **PASS** | Live https://arcanada.ai/en/ecosystem/pages-arcana returned HTTP 200 (In development, no premature CTA); Control API GET / landing stub verified |
| `production_dual_origin_dns_and_tls` | production_infrastructure | **PASS** | Live dual-origin HTTPS verified: https://pages.arcanada.ai/health (200, role=api, HSTS) and https://pages-render.arcanada.ai/health (200, role=renderer, sandbox CSP) |
| `production_auth_arcana_client_enrollment` | production_infrastructure | **PASS** | Live https://auth.arcanada.ai advertises all 4 scopes (pages:read, pages:write, pages:share, pages:ops.read); live EdDSA JWT issuance and staff/ops privilege denial verified |
| `production_compose_broker_and_edge_purge` | production_infrastructure | **PASS** | Production compose-broker deployment live at commit cfc08f01fe58, /ready=ready, cachePurgeHookConfigured=true, and live Cloudflare edge cache purge verified on revocation |
