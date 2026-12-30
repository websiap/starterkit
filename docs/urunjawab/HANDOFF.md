# Handoff: UrunJawab

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-30)

- Branch `usecase/urunjawab`. Released: 0.1.1 (`urunjawab/v0.1.1`, 2026-12-25), in the installer catalog.
- The fixes for 0.1.2 are done as local commits: **not pushed, not tagged**. `src/project/release-notes.md` has its section.
  - Moderators erase an old version of a post in Riwayat; its author asks through a report (TC-29).
  - Restoring a deleted post brings back its status from before (TC-30).
  - Members ask without a tag while the community has none; the overview says how to make the first ones (TC-31).
  - Moderators erase deleted posts and comments for good from the tab `Dihapus`, where deleted comments now show too (TC-32).
  - The overview says exactly what signup with Google lacks; the role "member" shows as "Anggota".
- `origin/usecase/urunjawab` is merged up to `95d8cdfbcb` (PR #42 of the starter: an admin's own password for changes to admin accounts).
- Three new migrations: `urunjawab_0008_removed_versions`, `urunjawab_0009_deleted_from`, and `urunjawab_0010_erased`. `upgrade.test.ts` upgrades data of 0.1.1.
- Checks: `bun run check`, `bun run test` (in two shards), and `bun run init-project --check` pass. The new screens were looked at in the browser, at 360 and 1280 px.

## Next

1. The user reviews the 0.1.2 commits; push, then tag only when asked (skill `websiap-release`).
2. By hand on a real install: a Google login by a new member, and Turnstile with the site's own keys (Cloudflare's test keys worked locally, 2026-12-24).
3. Known, not fixed, for the user to decide:
   - Somebody who deletes an answer and writes a new one has two when a moderator restores the first.
   - The unread badge counts notifications about deleted posts, which the list leaves out (erasing removes them).
   - Tags are made only by asking or editing a question; `/app/moderasi/tag` has no button to add one (user: not now).
   - Some sentences of the starter still say "member" (the users page, the login settings); they change on `main`.

## What exists

- One plugin, `src/features/urunjawab/`. In the Durable Object: `posts.ts`, `reactions.ts`, `moderation.ts`, `queries.ts`, `profiles.ts`, `notifications.ts`, `viewer.ts` (rights), `cache.ts`, `rate.ts`. The public site: `site/` and `routes/public/`. The app: `app/`, `admin/`, `client.ts`.
- `home`, `notes`, and `mcp` of the starter are disabled in `src/project/config.ts`.
- Prototypes of every screen: `docs/urunjawab/prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#`. Demo data: `bun scripts/seed-urunjawab-demo.ts http://localhost:<port>` with `SEED_USER` and `SEED_PASSWORD`; it makes members `budi`, `sari`, `agus`, `rina` (moderator), and `dewi` (not yet approved) with one password, in the script.
- A row of `uj_revisions` holds the version an edit replaced and names who made the next one, so a removed version keeps its row.
- An erased post or comment keeps its row with a fixed text (`ERASED` in `moderation.ts`): the columns refuse an empty one, and votes and answers point at it.
- FTS5 keeps the words of a deleted text unless `secure-delete` is on; `unindex` in `posts.ts` sees to that. `tablesWith` in `test-helpers.ts` looks for a text in every table, the index's own included.
- `setStatus` in `posts.ts` is the only writer of a post's status; counts, points, and the search row follow from it. `expectCountsRight` in `test-helpers.ts` recounts them.
- Visitors get public pages from a 30-second cache in the Worker; a signed-in person sees their own write at once.
- A new query on a public page gets a line in `rows.test.ts`.
- On a busy computer, `bunx vitest run --maxWorkers=2` avoids timeouts.
- Apache Answer's source, for behaviour only: `opensrc path apache/answer`.
