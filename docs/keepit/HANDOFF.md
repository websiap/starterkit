# Handoff: Keepit (`usecase/keepit`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/keepit/SPEC.md`, and `docs/keepit/PLAN.md`.

## Where things stand

- Worker `keepit`, class `KeepitDb`, never deployed. **Phases 0, 1a, and 1b are done** (2026-12-22), tried by the user
  with the Karakeep app 1.17.0 on an Android phone, no errors. iPhone not tried.
- New in 1b: images and PDFs in R2, title and picture of links read in the background, search,
  account deletion from the app, a note on the admin Backup page. All tests pass.
- The branch is on origin, where GitHub Actions merges `main` into it: pull before working. The user asks for commits and
  pushes explicitly.

## Next

PLAN "Phase 2: reading". First step: choose the extractor for the reader view (SPEC "Open questions").

## Good to know

- A procedure goes in `routers/<name>.ts`, its parser in `contract.ts`, its SQL in `<name>.ts`, its RPC method in
  `plugin.ts`, and its row in `COMPAT.md` is marked `done` (`compat.test.ts` fails otherwise). Server modules return data
  or a `Failure` (`failure.ts`); `ok()` in `trpc.ts` turns it into a `TRPCError`.
- `users.stats` is cached in the Durable Object's memory per user and dropped in `afterWrite`.
- Background work is in `jobs.ts` (the alarm), page reading in `crawl.ts` and `page.ts`, the search index in
  `search-index.ts`: every write that changes a bookmark's text or tags calls `indexBookmark`.
- In tests the alarm does not ring by itself and the web is fake: `serve(...)`, `runJobs()` in `testing.ts`.
- The first step of `runAlarm` must take the write lock even with nothing to do (`tests/backup-lock.test.ts`).
- Some sites refuse automatic readers or need JavaScript; their title stays the URL until phase 2's renderer.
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
