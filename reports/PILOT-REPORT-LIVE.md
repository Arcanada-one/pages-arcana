# Pages Arcana — Live Production Dual-Origin Pilot Report

- **Executed at:** 2026-12-12T11:30:08.073Z to 2026-12-12T11:30:10.211Z
- **Deployed commit:** `cfc08f01fe58ee25c6634f695dbfa1cfd0811fe5`
- **Control API origin:** `https://pages.arcanada.ai`
- **Isolated Renderer origin:** `https://pages-render.arcanada.ai`
- **Auth Arcana issuer:** `https://auth.arcanada.ai` (JWKS: `REACHABLE_COMPATIBLE`, alg: `EdDSA`)
- **Overall verdict:** **PASS** (6/6 live scenarios passed)

## Live Scenario Results

| Scenario | Verdict | Duration (ms) | Observed Result |
|---|---|---|---|
| `L01_live_dual_origin_tls_and_health` | **PASS** | 230.23 | commit=cfc08f01fe58, api=200, renderer=200, hsts=present, purgeHook=true, publicBeta=false |
| `L02_live_auth_arcana_entitlement_and_staff_denial` | **PASS** | 388.44 | discovery_scopes=4/4, pilot_entitlement=200(staff=false), pilot_metrics=403, ops_metrics=200, ops_write=403 |
| `L03_live_dashboard_asset_and_dual_origin_render` | **PASS** | 392.7 | page=pg_02qzZuPJ-SRNAB4Vl3WyiSl-, unlisted=200, asset=200, xss_stripped=true, set_cookie=null |
| `L04_live_revocation_and_edge_cache_purge` | **PASS** | 360.5 | post_revoke_html=404, post_revoke_asset=404, cf_edge_purge_ok=0->1 |
| `L05_live_svg_refusal_and_deferred_guards` | **PASS** | 104.14 | svg_spoof=415, password_deferred=400 |
| `L06_live_custodium_mcp_roundtrip` | **PASS** | 377.85 | custodium_ops=10, page=pg_kIokG1y7u8CTn0PN50bsXLd_, live_render_revoke_delete=verified |
