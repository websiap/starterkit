# Handoff: Keepit (`usecase/keepit`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/keepit/SPEC.md`, and `docs/keepit/PLAN.md`.

## Where things stand

- Worker `keepit`, class `KeepitDb`. Spec and plan written 2026-12-06. **No code yet.**
- 2026-12-22: starter synced (merge `5ed2083ad8`; check and tests passed), then SPEC, PLAN, and `AGENTS.project.md`
  revised after a review against the Karakeep sources (PLAN "Log" lists what changed).
- Committed locally, **not pushed** (the user asks for pushes explicitly). The branch has no upstream: push with
  `git push -u origin usecase/keepit`.

## Next

PLAN "Phase 0": `init-project --check`, project config (`login: 'email'`), dependencies (`@trpc/server`, `superjson`),
the plugin skeleton, migration `keepit_0001_core`, the tRPC endpoint and its test helper. Then phase 1a, which ends with a
pass on a real phone before 1b starts.

## Good to know

- Worktree: `../websiap-starterkit-keepit` next to the main checkout (which stays on `main`).
- Karakeep reference source: `~/.opensrc/repos/github.com/karakeep-app/karakeep/main` (`opensrc path
  karakeep-app/karakeep` fetches it again on another machine). AGPL: read it for the protocol, never copy from it.
- The mobile app talks to `{address}/api/trpc` (tRPC batch, superjson, `Authorization: Bearer`), `/api/health`,
  `/api/version`, and `/api/assets`. Testing with a real phone needs an address the phone can reach (a deployed Worker
  or a tunnel to `bun run dev`).
- Local dev account: `admin` / `Password123!@#` (with `login: 'email'` the setup page asks for an email instead; record
  the one used here once phase 0 sets it).
