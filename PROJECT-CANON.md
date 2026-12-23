# Pages Arcana — Project canon

Standard: ProjectCanon/v1.

## 1. Identity

| Field | Value |
|---|---|
| Project | Pages Arcana |
| Repository | Arcanada-one/pages-arcana |
| Space | arcanada |
| Primary URL | https://arcanada.page (canonical user pages: `https://arcanada.page/<8-char-base62>`, assets: `https://arcanada.page/a/<shortCode>/<epoch>/<assetId>`; legacy aliases `https://pages.arcanada.ai`, `https://render.arcanada.page`, `https://pages-render.arcanada.ai` -> 301) |
| Task prefix / Muneral project | PA / aup (canonical task UUIDs tracked in authorized private delivery receipts) |
| Owner role(s) | Arcana-SWE (engineering owner); DEUS-Arcana (canon, rules, autonomy verification) |
| Integrator | Arcana-SWE |
| Status | building |
| Canon revision | r1, 2026-12-06 |

## 2. Purpose and direction

- **Mission:** Enable registered Arcanada users and their authorized external agents to publish safe, static HTML/CSS artifacts (dashboards, reports, infographics, prototypes) with bounded raster media via HTTP API and Custodium MCP, rendered in strict origin isolation with revocable unlisted links.
- **Direction (12 months):** Deliver and validate the internal pilot with synthetic content, verify revocation, scope isolation, and abuse limits under load, admit controlled external free-tier beta access through Auth Arcana and Custodium MCP, and expand curated first-party declarative components without ever admitting user JavaScript.
- **North-star metric:** `revocation_enforcement_rate`
- **Goals:**

| Id | Goal | Metric | Target | Horizon |
|---|---|---|---|---|
| G1 | Deliver zero-JS isolated rendering with 100% revocation enforcement on pages, media, and cache | revocation_enforcement_rate | 100% | 2026-Q4 |
| G2 | Complete internal pilot with synthetic artifacts covering all four archetypes, scopes, and abuse quotas | pilot_scenarios_passed | 100% | 2026-Q4 |
| G3 | Maintain strict Auth Arcana scope isolation with zero privilege escalation defects | security_alerts | 0 | 2026-Q4 |
| G4 | Expose validated Custodium MCP tools and agent authoring guidance for external agents | mcp_tool_conformance | 100% | 2026-Q4 |

- **Non-goals:** Pages Arcana does not execute user-supplied JavaScript, does not provide social media publishing (owned by Publisher), does not replace Control Arcana Content, does not grant staff privileges to ordinary users, and defers password-protected pages and discoverable public directories until after free beta validation.

## 3. Autonomy

| Field | Value |
|---|---|
| target_level | AAL-3 (DEUS-Arcana D69, letter 6be52315) |
| demonstrated_level | NOT_MEASURED (no current independent assessment certificate) |
| authorized_level_cap | AAL-2 |

| Action class | effective_level | Without a human | Needs a steward decision | Hard gate |
|---|---|---|---|---|
| build and test | AAL-2 | yes | no | automated test and hygiene checks |
| deploy to production | AAL-1 | yes (after pipeline enrollment) | yes for initial public exposure | production only via main and self-hosted delivery pipeline |
| data migration | AAL-1 | yes (additive schema) | yes (destructive schema) | irreversible data loss boundary |
| external publication | AAL-0 | no | yes | Publisher mandate and beta admission gate (passed 2026-12-12; code default `PUBLIC_BETA_UPLOADS_ENABLED=false`, production `true`) |
| spending | AAL-0 | no | yes | no paid resources or domain purchases without operator authorization |

- **Capability gaps:** No live production deployment telemetry, no independent autonomy assessment certificate yet, no production Auth Arcana client enrollment or edge cache purge wiring verified in production yet.
- **Hard gates and state:** cost circuit breaker: no paid external APIs or paid storage enabled (verified static); fallback: fail-closed Auth Arcana verification and default-off public beta flag (`PUBLIC_BETA_UPLOADS_ENABLED=false`); validation: HTML/CSS AST sanitizer, raster magic-byte validation, Zod schemas; health and observability: `/health`, `/ready`, and `/api/v1/metrics` endpoints; scoped tools: Custodium MCP scoped capabilities without raw credentials; tested recovery: SQLite atomic writes and instant cache purge on revocation (production backup/restore recovery NOT_MEASURED).

## 4. Path

| Milestone | Evidence gate | Horizon | Owner |
|---|---|---|---|
| Bootstrap & Canon Ownership | Public-safe repository on `main`, `project_canon_check.py` conforms, release route documented | 2026-12-06 | Arcana-SWE / DEUS-Arcana |
| Auth Arcana Integration & Scoped Entitlement | JWKS/introspection verification and negative privilege-isolation tests pass | 2026-12-06 | Arcana-SWE |
| Page & Asset API with Quotas and Sharing | CRUD, bounded raster upload, private default, opaque share tokens, and quota rejection tests pass | 2026-12-06 | Arcana-SWE |
| Isolated Renderer & Viewer | Separate origin, strict CSP/CORP/COOP, zero-JS sanitizer, curated components, media/cache revocation tests pass | 2026-12-06 | Arcana-SWE |
| Custodium MCP & Agent Guidance | MCP tool server, Custodium contract package, and 4 archetype authoring guides pass conformance checks | 2026-12-06 | Arcana-SWE |
| Laboratory Catalogue Card & Landing Stub | `arcanada.ai` card (In development, actual AAL, no non-working CTA) and service landing stub verified | 2026-12-06 | Arcana-SWE / Agent-SWE |
| Internal Pilot with Synthetic Content | Live local pilot harness report with revocation, scope, abuse, and resource metrics recorded | 2026-12-06 | Arcana-SWE |
| External Free Beta Admission | Admission gate 7/7 PASS with live production pilot 6/6; `PUBLIC_BETA_UPLOADS_ENABLED=true` in production, post-admission live pilot 6/6 PASS | 2026-12-12 | Arcana-SWE / DEUS-Arcana |

- **Next three steps:** 1. Implement Auth Arcana JWKS/introspection middleware and free publishing entitlement resolver (Arcana-SWE). 2. Implement Page and Asset API with SQLite storage, raster validation, quotas, and opaque revocable links (Arcana-SWE). 3. Implement isolated HTML/CSS sanitizer, curated component compiler, and separate-origin renderer with media/cache revocation (Arcana-SWE).
- **Verification policy:** Graph-verified change and main-only focused verification; refusal gates block push on failed type-check, failed security/revocation tests, hygiene/secret violations, or high/critical dependency vulnerabilities; rollback is a corrective commit on `main` and restoration of the previous healthy container image.
- **Dependencies:** Auth Arcana (`https://github.com/Arcanada-one/auth-arcana`), Custodium Arcana (`https://github.com/Arcanada-one/custodium-arcana/blob/main/PROJECT-CANON.md`), arcanada.ai head site (`https://arcanada.ai`).

## 5. Reporting contract

### 5.1 Metrics

| metric | definition | unit | source of measurement | collection method | frequency | target | latest value | measured at |
|---|---|---|---|---|---|---|---|---|
| revocation_enforcement_rate | Share of revoked page and media URLs immediately returning 404/410 with `Cache-Control: no-store` | % | Pilot and integration verification harness (`reports/pilot-evidence-pa07.json`) | Automated revocation test suite | per commit | 100% | 100% (4/4 post-revoke checks: HTML, media, cache, stale epoch) | 2026-12-06T04:37:25Z |
| pilot_scenarios_passed | Share of internal pilot synthetic scenarios passing end-to-end | % | Internal pilot harness (`reports/pilot-evidence-pa07.json`) | Automated dual-origin pilot runner | per pilot run | 100% | 100% (12/12 synthetic scenarios) | 2026-12-06T04:37:25Z |
| mcp_tool_conformance | Share of Custodium MCP capability contracts passing schema and execution tests | % | MCP conformance suite (`tests/mcp.test.ts`, Custodium schema validation) | Automated test run | per commit | 100% | 100% (10/10 tools + library-package/1 schema) | 2026-12-06T04:33:10Z |
| deployment_frequency | Deploys to production per week | count/week | CI deploy runs on `main` | GitHub Actions API | weekly | >= 1 | NOT_MEASURED (not yet deployed to production) | — |
| lead_time | Commit on `main` to production health check | minutes | CI run timestamps | GitHub Actions API | weekly | <= 15 | NOT_MEASURED (not yet deployed to production) | — |
| change_failure_rate | Production deploys followed by fix or rollback | % | Deploy log and incident records | CI and incident ledger | weekly | <= 5% | NOT_MEASURED (no production deploys yet) | — |
| time_to_restore | Incident open to service restored | minutes | Incident records | Incident ledger | per incident | <= 30 | NOT_MEASURED (no production incidents yet) | — |
| availability | Successful `/health` probes / total probes over 30 days | % | Production uptime monitor | Automated HTTP probe | daily | >= 99.5% | NOT_MEASURED (not yet deployed to production) | — |
| render_latency_p95 | 95th percentile isolated page render response time | ms | Internal pilot harness (`reports/pilot-evidence-pa07.json`) | Live loopback dual-origin pilot histogram | weekly | <= 100 | 8.567 (local pilot, 8 samples; production NOT_MEASURED) | 2026-12-06T04:37:25Z |
| tests_on_main | Focused test and hygiene suite state on `main` | pass/fail | Vitest + hygiene check on `main` | `pnpm test && pnpm check:hygiene` | per commit | pass | pass (15/15 unit/integration + 12/12 pilot) | 2026-12-06T04:37:25Z |
| security_alerts | Open high/critical dependency and secret-scan alerts | count | `pnpm audit --audit-level=high` and `pnpm check:hygiene` | Local and CI gate | per commit | 0 | 0 (0 moderate/high/critical vulns; 0 hygiene findings) | 2026-12-06T04:37:25Z |
| autonomy_share | Changes delivered without human intervention | % | Commit and delivery receipts | Delivery audit | monthly | >= 80% | NOT_MEASURED (insufficient monthly window) | — |
| monthly_cost | Monthly hosting and third-party provider spend | USD/month | Infrastructure billing | Monthly billing review | monthly | 0 (pilot uses existing self-hosted capacity) | NOT_MEASURED (pilot not yet hosted in production) | — |

### 5.2 Formats
- `reports/self-report.json` — machine-readable report conforming to `ProjectSelfReport/v1`.
- `reports/SELF-REPORT.md` — human-readable summary covering changes since the previous report, metrics table, goal progress, autonomy state, incidents, risks, and explicit `NOT_MEASURED` items.

### 5.3 Cadence
Weekly during active building; on every production release; within 24 hours of any incident.

### 5.4 Channels
Commit of both report artifacts to `main`; a `report` letter to the collective steward (`DEUS-Arcana`) via the collective mailbox; production incidents also reported to `ops.arcanada.ai/events`.

### 5.5 Honesty
Every reported value names its measurement source and timestamp. Missing, stale, or unverified measurements remain `NOT_MEASURED` with an explicit reason — never zero and never pass.

## 6. Links
- README: [README.md](README.md)
- Agent instructions: [AGENTS.md](AGENTS.md)
- Latest self-report: [reports/SELF-REPORT.md](reports/SELF-REPORT.md)
- Architecture & ownership boundary: [docs/architecture/overview.md](docs/architecture/overview.md)
- Release route: [docs/release-route.md](docs/release-route.md)
- Auth dependencies: [auth.dependencies.yaml](auth.dependencies.yaml)
- Security policy: [SECURITY.md](SECURITY.md)

## 7. Canon history

| Revision | Date | Author role | Change |
|---|---|---|---|
| r1 | 2026-12-06 | Arcana-SWE | Initial ProjectCanon/v1 bootstrap for Pages Arcana |
| r2 | 2026-12-06 | Arcana-SWE | Recorded internal pilot measurements, MCP conformance, and PAUSED_SAFE beta admission gate |
| r3 | 2026-12-06 | Arcana-SWE | target_level AAL-3 per DEUS-Arcana D69; cap stays AAL-2, demonstrated NOT_MEASURED; provenance of r1-r2 commits under review (no Work-Item trailers) |
| r4 | 2026-12-12 | Arcana-SWE (Claude Code PA-08 lane) | External free beta admitted 7/7 (PA-08 c6a49fb8); production public uploads enabled |
