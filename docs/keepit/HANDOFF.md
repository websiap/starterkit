# Handoff: Keepit (`usecase/keepit`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/keepit/SPEC.md`, and `docs/keepit/PLAN.md`.

## Where things stand

- Worker `keepit`, class `KeepitDb`, never deployed. **Phases 0, 1a, 1b, and 2a are done** (2026-12-22), tried by the user
  with the Karakeep app 1.17.0 on an Android phone, no errors. iPhone not tried.
- **Phase 2b is built** (2026-12-22): the web bookmark page, import, rendering through Cloudflare. Tests pass, and the
  pages were tried in a local browser with a made-up file of 1000 bookmarks. Not yet done: the user's manual pass with a
  real export.
- **Phase 3 is built** (2026-12-22): shared lists, for the app only. Tests pass; not yet tried with the app and two
  accounts.
- **Released as `keepit/v0.1.0`** (2026-12-22) for the web installer. An admin of the installer still has to deploy its
  branch (it refuses the `browser` binding before that) and offer the version in `/admin`. Offer it to other people only
  after the manual passes.
- Open until a Worker is deployed: the reader view's computing time on the free plan, and rendering with the real browser.
- The branch is on origin, where GitHub Actions merges `main` into it: pull before working. The user asks for commits and
  pushes explicitly.

## Next

1. The manual pass of phase 2b: import a real export file, look at it on the web and in the app, open a PDF from the web
   page. Fix what breaks.
2. The manual pass of phase 3, with two accounts: invite, accept, add a bookmark as editor, open a picture and an article
   of the other person, leave. An admin makes the second account under "Pengguna"; it signs in on the web first, to
   change its password.
3. Then PLAN "Phase 4" (AI), after a first installation (through the installer) closed the two open checks.
4. The `camofox` renderer when the user's server is ready; its API is in SPEC "Rendering fallback".

## Good to know

- A procedure goes in `routers/<name>.ts`, its parser in `contract.ts`, its SQL in `<name>.ts`, its RPC method in
  `plugin.ts`, and its row in `COMPAT.md` is marked `done` (`compat.test.ts` fails otherwise). Server modules return data
  or a `Failure` (`failure.ts`); `ok()` in `trpc.ts` turns it into a `TRPCError`.
- Who may see or change a bookmark is decided in `access.ts`, a list in `findList`/`manageError` (`lists.ts`). A query
  that does not go through them must filter by `user_id`.
- `users.stats` is cached in the Durable Object's memory per user and dropped in `afterWrite`.
- Background work is in `jobs.ts` (the alarm), page reading in `crawl.ts` and `page.ts`.
  `article.ts` finds and rewrites the article. `filters.ts` holds the SQL of filters, for searches and smart lists. The
  search index is in `search-index.ts`: every write that changes a bookmark's text or tags calls `indexBookmark`.
- In tests the alarm does not ring by itself and the web is fake: `serve(...)`, `runJobs()` in `testing.ts`.
- The first step of `runAlarm` must take the write lock even with nothing to do (`tests/backup-lock.test.ts`).
- `import-file.ts` runs in the browser and is pure; `import.ts` runs in the Durable Object. An imported link that waits is
  `success` without `crawled_at` (`WAITING` in `crawl.ts`); a test that makes a link by hand sets both.
- Rendering never works locally: Wrangler's `BROWSER` binding has no `quickAction`. The log says so and the first result
  stays. Tests stub it (`render.test.ts`).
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
