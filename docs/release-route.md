# Pages Arcana — Canonical Release Route

## 1. Main-Only Delivery Model

Pages Arcana follows main-only delivery:

- **Canonical repository:** `Arcanada-one/pages-arcana`
- **Canonical branch:** `main` (fast-forward only; no feature branches, PRs, or parallel worktrees)
- **Package manager:** `pnpm` (`pnpm-lock.yaml`, frozen lockfile)
- **Feature exposure gate:** `PUBLIC_BETA_UPLOADS_ENABLED=false` by default until internal pilot evidence and external beta admission criteria are satisfied.

## 2. Verification Before Push

Every commit pushed to `main` is verified locally on the development host before push:

1. `pnpm typecheck` — strict TypeScript compilation check.
2. `pnpm test` — unit, sanitizer, Auth Arcana entitlement/isolation, revocation, quota, and MCP tests.
3. `pnpm check:hygiene` — public-surface hygiene check (rejects forbidden internal taxonomy tokens, `CLAUDE.md`, `package-lock.json`, symlinks, and secret patterns).
4. `pnpm audit --audit-level=high` — dependency vulnerability check.

## 3. Automated Self-Hosted CI/CD Route

1. Every push to `main` triggers `.github/workflows/ci.yml` on the self-hosted runner.
2. CI installs dependencies with `pnpm install --frozen-lockfile`, runs `pnpm typecheck`, `pnpm test`, `pnpm check:hygiene`, `pnpm build`, and records the exact commit SHA and build digest.
3. When production host enrollment (subdomain DNS, reverse proxy TLS vhosts for separate API and renderer origins, Auth Arcana client enrollment, and compose-broker allowlist) is complete, deployment activates the verified container image via the host compose broker, waits for `/health` and `/ready` on both `127.0.0.1:3810` (API) and `127.0.0.1:3811` (Renderer), and verifies the served `commit` revision matches `$GITHUB_SHA`.
4. **Rollback:** If post-activation health or version verification fails, the previous healthy container image is restored immediately. Normal code rollback is a corrective/revert commit pushed to `main`, preserving linear history.

## 4. Production Domains

Production runs on `https://arcanada.page` (Control API & landing, `www.arcanada.page` -> 301) and the strictly separate renderer origin `https://render.arcanada.page`. Legacy subdomains `https://pages.arcanada.ai` and `https://pages-render.arcanada.ai` are preserved as permanent 301/API-compatible aliases so no existing links break.
