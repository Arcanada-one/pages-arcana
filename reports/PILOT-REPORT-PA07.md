# Pages Arcana — Internal Pilot Report

- **Executed at:** 2026-12-06T04:37:24.016Z to 2026-12-06T04:37:25.210Z
- **Environment:** Two separate loopback HTTP origins (`127.0.0.1:38410` API, `127.0.0.1:38411` Isolated Renderer)
- **Public external beta uploads:** `false` (disabled during pilot)
- **Live Auth Arcana JWKS format probe:** `REACHABLE_COMPATIBLE` (alg: `EdDSA`, keys: 1)
- **Overall verdict:** **PASS** (12/12 synthetic scenarios passed)

## Synthetic Scenario Results

| Scenario | Verdict | Duration (ms) | Observed Result |
|---|---|---|---|
| `S01_synthetic_dashboard` | **PASS** | 54.62 | page=pg_4tYY7VAgISpiijIbRXDIqp7i, origin=http://127.0.0.1:38411, status=200 |
| `S02_synthetic_report` | **PASS** | 16.01 | page=pg_6PhsfwH_rPEM9jyetJMIIBoC, rendered_bytes=4992 |
| `S03_synthetic_infographic` | **PASS** | 36.27 | page=pg_5Rl916Q70O_PS4Mcsa2lDh5s, assets=2, media_status=200 |
| `S04_synthetic_prototype` | **PASS** | 18.44 | page=pg_UuY5i3ggIjG1S4yNSB8heXRt, zero_js_prototype=ok |
| `S05_xss_and_css_exfiltration` | **PASS** | 18.38 | all 8 adversarial vectors neutralized; strict CSP+sandbox+CORP+COOP verified |
| `S06_revocation_html_media_cache` | **PASS** | 45.84 | revocation_enforcement_rate=100% (HTML=404/no-store, media=404/no-store, cache=purged, stale_epoch=404) |
| `S07_scope_and_staff_isolation` | **PASS** | 17.41 | forged_staff=403, cross_account=403, missing_scope=403 |
| `S08_external_beta_gate` | **PASS** | 2.8 | unallowlisted_external_user=403 EXTERNAL_BETA_NOT_OPEN |
| `S09_quota_html_css_limits` | **PASS** | 7.73 | html_128KiB+1=413, css_64KiB+1=413 |
| `S10_quota_asset_count_bytes_and_format` | **PASS** | 132.22 | svg_disguised=415, 9th_image=413, >2MiB_total=413 |
| `S11_quota_active_pages_and_rate_limit` | **PASS** | 494.03 | 21st_active_page=429, rate_limit_429_triggered=true, retry_after=60s |
| `S12_custodium_mcp_roundtrip` | **PASS** | 21.05 | custodium_ops=10, page=pg_I2iP-knqVKWRDNbMpv5OBWEH, live_render_and_revoke=verified |

## Observed Resource & Runtime Metrics

- **Render latency:** p50 = 0.92 ms, p95 = 8.567 ms, p99 = 8.567 ms (samples: 8)
- **Process memory:** RSS = 178.96 MiB, heapUsed = 47.30 MiB
- **Storage footprint:** activePages = 29, totalAssets = 14, totalAssetBytes = 1536816 B, sqliteFileBytes = 4096 B, revocationEvents = 37
- **Counters:** {"pages_created":64,"assets_uploaded":14,"cache_purges":51,"pages_shared_unlisted":8,"render_cache_misses":6,"render_cache_hits":1,"pages_revoked":2,"render_not_found_or_revoked":2,"media_revoked_or_not_found":2,"auth_denied_403":4,"quota_rejected":5,"asset_validation_rejected":1,"pages_deleted":35,"rate_limit_denied":1}

## Explicitly NOT_MEASURED (Remaining Production Prerequisites)

- `production_subdomain_dns_and_tls`: NOT_MEASURED in local synthetic pilot
- `production_auth_arcana_client_enrollment`: NOT_MEASURED in local synthetic pilot
- `production_edge_cdn_purge_latency`: NOT_MEASURED in local synthetic pilot
- `multi_day_production_availability_slo`: NOT_MEASURED in local synthetic pilot
- `independent_aal_assessment_certificate`: NOT_MEASURED in local synthetic pilot
