# Handoff: Keepit (`usecase/keepit`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/keepit/SPEC.md`, and `docs/keepit/PLAN.md`.

## Where things stand

- **2026-12-30**, branch `usecase/keepit`, worktree `../websiap-starterkit-keepit`. Worker `keepit`, class `KeepitDb`. Never
  change the class name or an applied migration.
- **0.3.1 is released** (2026-12-26): tag `keepit/v0.3.1` at `518abd2f0a`; the Release workflow built the installer package.
  It closes public signup for good (`src/project/settings.overrides.ts`, test `closed-signup.test.ts`):
  an admin adds people on `/admin/users`. The login page says how to get an account (`authScreens` in
  `src/project/config.ts`), because the Karakeep app's "Sign up" ends there. It has new migrations (`auth_0006`,
  `auth_0007`), so there is no way back to v0.3.0.
- **Since 0.3.1, not released**: the starter up to `b49ae42b7d` (pull request #42) is merged. Making an admin, or a new
  password for an admin account, now asks for the acting admin's own password (`current_password`, setting
  `auth.confirmAdminChanges`, on by default). Only `addAccount` in `src/project/testing.ts` had to follow: Keepit uses the
  starter's users page, and its own code never makes or changes an admin account. The merge and this fix are commits that
  still have to be pushed (`git status -sb` tells). Nothing is half-done. The next release needs a section in
  `src/project/release-notes.md` that names this check.
- **Checks** on 2026-12-30: `bun run check`, all tests (937 passed, 82 skipped), and `bun run init-project --check` pass.
  The page that the app's "Sign up" opens was looked at in a browser, not from the app itself.
- 0.1.0 and 0.2.1 are installed through the web installer and tried by the user: normal, about 7 neurons a call.
  iPhone not tried. **Phase 4b (new in 0.3.0: pictures, PDFs, semantic search) is not tried yet**: tests pass with
  stand-ins for the models and Vectorize; neither can be reached locally, so the real ones have not answered yet.
- The branch is on origin, where GitHub Actions merges `main` into it: pull before working. The user asks for commits,
  pushes, and releases explicitly.

## Next

1. The user updates the installed Worker to `keepit/v0.3.1`, and looks through the accounts if public signup was ever on. An update from before 0.3.0 makes the Vectorize index, so the
   installer's Cloudflare access needs the Vectorize permission.
2. The manual pass in PLAN "Phase 4b". The page "AI" shows the last error. If the model refuses a picture as a data URI, fix
   `ask` in `model.ts`; if searches by meaning find too much or too little, change `SCORE_MIN` in `vectors.ts`.
3. The `camofox` renderer when the user's server is ready; its API is in SPEC "Rendering fallback".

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
- `ai.ts` decides when the model is asked and what is kept, `model.ts` asks. `crawl.ts` and `ai.ts` import each other: use
  the other's exports only inside functions. Tests replace `env.AI` and `env.VECTORS` with `fakeAi` (`testing.ts`), in the Worker too; locally each call fails with "Binding
  AI needs to be run remotely", which the admin page shows.
- A lookup by a few ids that also checks the owner writes `+b.user_id = ?`: otherwise SQLite reads all of the user's bookmarks.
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
- `bun run test` skips 82 tests here: starter tests that need username login (`confirm-admin.test.ts` too), open signup, or the `notes` plugin.
- `bun scripts/keepit-compat.ts` needs the reference checkout above; it compares names only, not shapes.
