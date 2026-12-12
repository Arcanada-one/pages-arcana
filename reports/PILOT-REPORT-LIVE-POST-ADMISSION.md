# Pages Arcana — Live Production Dual-Origin Pilot Report

- **Executed at:** 2026-12-12T11:32:33.990Z to 2026-12-12T11:32:36.215Z
- **Deployed commit:** `09922b9f0442fcef0ef0e2f28a6973796182c371`
- **Control API origin:** `https://pages.arcanada.ai`
- **Isolated Renderer origin:** `https://pages-render.arcanada.ai`
- **Auth Arcana issuer:** `https://auth.arcanada.ai` (JWKS: `REACHABLE_COMPATIBLE`, alg: `EdDSA`)
- **Overall verdict:** **PASS** (6/6 live scenarios passed)

## Live Scenario Results

| Scenario | Verdict | Duration (ms) | Observed Result |
|---|---|---|---|
| `L01_live_dual_origin_tls_and_health` | **PASS** | 198.84 | commit=09922b9f0442, api=200, renderer=200, hsts=present, purgeHook=true, publicBeta=true |
| `L02_live_auth_arcana_entitlement_and_staff_denial` | **PASS** | 419.46 | discovery_scopes=4/4, pilot_entitlement=200(staff=false), pilot_metrics=403, ops_metrics=200, ops_write=403 |
| `L03_live_dashboard_asset_and_dual_origin_render` | **PASS** | 447.84 | page=pg_wh7_R57qpY77XVnb69N5EKFY, unlisted=200, asset=200, xss_stripped=true, set_cookie=null |
| `L04_live_revocation_and_edge_cache_purge` | **PASS** | 342.72 | post_revoke_html=404, post_revoke_asset=404, cf_edge_purge_ok=0->1 |
| `L05_live_svg_refusal_and_deferred_guards` | **PASS** | 101.64 | svg_spoof=415, password_deferred=400 |
| `L06_live_custodium_mcp_roundtrip` | **PASS** | 400.69 | custodium_ops=10, page=pg_ilisYtPEA7jEEpEoqlQJWEFc, live_render_revoke_delete=verified |
