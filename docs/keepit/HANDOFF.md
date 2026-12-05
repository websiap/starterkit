# Handoff: Keepit (`usecase/keepit`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/keepit/SPEC.md`, and `docs/keepit/PLAN.md`.

## Where things stand

- 2026-12-06: branch `usecase/keepit` made from `main` (80f0d703) with `bun run init-project keepit --app-name
  "Keepit"` (Worker `keepit`, class `KeepitDb`). Spec and plan written. **No code yet.**
- Committed locally, **not pushed** (the user asks for pushes explicitly). The branch has no upstream: push with
  `git push -u origin usecase/keepit`.

## Next

PLAN "Phase 0": `init-project --check`, project config (`login: 'email'`), dependencies (`@trpc/server`, `superjson`),
the two plugin skeletons, migration `keepit_0001_core`, the tRPC endpoint and its test helper.

## Good to know

- Worktree: `../websiap-starterkit-keepit` next to the main checkout (which stays on `main`).
- Karakeep reference source: `~/.opensrc/repos/github.com/karakeep-app/karakeep/main` (`opensrc path
  karakeep-app/karakeep` fetches it again on another machine). AGPL: read it for the protocol, never copy from it.
- The mobile app talks to `{address}/api/trpc` (tRPC batch, superjson, `Authorization: Bearer`), `/api/health`,
  `/api/version`, and `/api/assets`. Testing with a real phone needs an address the phone can reach (a deployed Worker
  or a tunnel to `bun run dev`).
- Local dev account: `admin` / `Password123!@#` (with `login: 'email'` the setup page asks for an email instead; record
  the one used here once phase 0 sets it).
