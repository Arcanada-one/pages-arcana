# AGENTS.md

Project canon: [PROJECT-CANON.md](PROJECT-CANON.md) — read it before work; goals, autonomy and the reporting contract live there.

## Rules for Agents Working in This Repository

1. **Single instruction file.** `AGENTS.md` is the only agent instruction file. Never create `CLAUDE.md`.
2. **Main-only delivery.** Commit directly to `main` from the canonical checkout on the authorized development host. Do not create feature branches, PRs, extra clones, or worktrees. Batch related changes before pushing.
3. **Public-surface hygiene.** This repository is public. Never commit secrets, credentials, private hostnames/IPs, internal work-item taxonomies, or unredacted tokens. Run `pnpm check:hygiene` before every push.
4. **Security invariants.**
   - Never allow user-supplied JavaScript, raw `<svg>` markup, external CSS `url()` exfiltration, or event-handler attributes in rendered output.
   - Keep the renderer origin strictly isolated from identity and admin origins, with zero cookies and strict CSP/CORP/COOP headers.
   - Enforce Auth Arcana identity verification (JWKS / introspection) with fail-closed behavior and zero staff privileges for ordinary users.
   - Enforce revocation synchronously across HTML viewer routes, media asset routes, and renderer cache entries.
   - Keep `PUBLIC_BETA_UPLOADS_ENABLED` default-off (`false`) in code. Production enables it only through the host env file `/etc/arcanada/deploy-env/pages-arcana.env` after the admission gate passes (done 2026-12-12, 7/7).
5. **Verification.** Run `pnpm typecheck`, `pnpm test`, and `pnpm check:hygiene` for code changes. Never report `NOT_MEASURED` as pass.
6. **Package management.** Use `pnpm` only (`pnpm-lock.yaml`). Never commit `package-lock.json`.
