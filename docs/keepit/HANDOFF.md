# Handoff: Keepit (`usecase/keepit`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/keepit/SPEC.md`, and `docs/keepit/PLAN.md`.

## Where things stand

- Worker `keepit`, class `KeepitDb`, never deployed. **Phase 0 is built** (2026-12-22): email login, the plugin
  `src/features/keepit/`, API keys, the tRPC endpoint with `config.clientConfig` and `users.whoami`, and the compat
  tracker. The Karakeep app cannot sign in yet (`apiKeys.exchange` is phase 1a).
- Check, tests, build, and `init-project --check` passed; setup, `/app`, `/admin`, and the users page were seen in a
  browser.
- The branch is on origin, where GitHub Actions merges `main` into it: pull before working. The user asks for pushes
  explicitly.

## Next

PLAN "Phase 1a", first step: `apiKeys.exchange`, `validate`, `revoke` (`keepitCreateApiKey` exists), then the "Kunci API"
page. A new procedure goes in `router.ts` with its row in `COMPAT.md` marked `done` (`compat.test.ts` fails otherwise).
Phase 1a ends with a pass on a real phone before 1b starts.

## Good to know

- Worktree: `../websiap-starterkit-keepit` next to the main checkout (which stays on `main`).
- Karakeep reference source: `~/.opensrc/repos/github.com/karakeep-app/karakeep/main` (`opensrc path
  karakeep-app/karakeep` fetches it again on another machine). AGPL: read it for the protocol, never copy from it.
- The mobile app talks to `{address}/api/trpc` (tRPC batch, superjson, `Authorization: Bearer`), `/api/health`,
  `/api/version`, and `/api/assets`. Testing with a real phone needs an address the phone can reach (a deployed Worker
  or a tunnel to `bun run dev`).
- Local dev account: `admin@example.com` / `Password123!@#` (login is by email, so the starter's `admin` does not work).
  Create it on `/setup` when local data is new.
- `bun run test` skips about 50 starter tests here: they need username login or the `notes` plugin.
- `bun scripts/keepit-compat.ts` needs the reference checkout above; it compares names only, not shapes.
