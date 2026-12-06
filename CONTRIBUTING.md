# Contributing to Pages Arcana

Pages Arcana follows main-only delivery and strict public-surface hygiene.

## Before Committing

1. Read [PROJECT-CANON.md](PROJECT-CANON.md) and [AGENTS.md](AGENTS.md).
2. Keep all repository documentation and source comments in public-safe English.
3. Never commit secrets, credentials, internal infrastructure addresses, or private work-item taxonomy codes.
4. Use `pnpm` (`pnpm-lock.yaml`). Do not add `package-lock.json`.
5. Run the focused verification checks before pushing to `main`:

```bash
pnpm typecheck
pnpm test
pnpm check:hygiene
```
