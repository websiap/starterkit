# Handoff: Keepit (`usecase/keepit`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/keepit/SPEC.md`, and `docs/keepit/PLAN.md`.

## Where things stand

- Worker `keepit`, class `KeepitDb`, never deployed. **Phases 0 and 1a are done** (2026-12-22): sign-in from the app
  (`apiKeys.exchange`), API keys, link and text bookmarks, tags, manual lists, user settings, stats, stubs for later
  phases, and the web pages `/`, `/app`, `/app/api-keys`.
- The user tried it with the Karakeep app on an Android phone and reported no errors.
- The branch is on origin, where GitHub Actions merges `main` into it: pull before working. The user asks for commits and
  pushes explicitly.

## Next

PLAN "Phase 1b": files in R2, crawl, search. First step: the R2 binding `FILES` and `src/project/env.d.ts`.

## Good to know

- A procedure goes in `routers/<name>.ts`, its parser in `contract.ts`, its SQL in `<name>.ts`, its RPC method in
  `plugin.ts`, and its row in `COMPAT.md` is marked `done` (`compat.test.ts` fails otherwise). Server modules return data
  or a `Failure` (`failure.ts`); `ok()` in `trpc.ts` turns it into a `TRPCError`.
- `users.stats` is cached in the Durable Object's memory per user and dropped in `afterWrite`.
- Until 1b, links have `crawlStatus: 'success'` and their URL as title, and search answers "not configured".
- Trying it on a phone that shares a Tailscale network with this machine: `bun run build`, then `bunx vite preview --host
  "$(tailscale ip -4)" --port 5197`, and that http address in the app (it accepts http). Not `bun run dev`: the dev
  server also serves source files.
- Worktree: `../websiap-starterkit-keepit` next to the main checkout (which stays on `main`).
- Karakeep reference source: `~/.opensrc/repos/github.com/karakeep-app/karakeep/main` (`opensrc path
  karakeep-app/karakeep` fetches it again on another machine). AGPL: read it for the protocol, never copy from it.
- Local dev account: `admin@example.com` / `Password123!@#` (login is by email, so the starter's `admin` does not work).
  Create it on `/setup` when local data is new.
- `bun run test` skips about 50 starter tests here: they need username login or the `notes` plugin.
- `bun scripts/keepit-compat.ts` needs the reference checkout above; it compares names only, not shapes.
