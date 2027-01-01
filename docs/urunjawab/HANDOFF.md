# Handoff: UrunJawab

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Branch `usecase/urunjawab`. Latest released tag: `urunjawab/v0.1.2` (`c579c950f8`, 2026-12-30).
- Version `0.1.3` is prepared locally (not tagged yet) with notes at the top of `src/project/release-notes.md`:
  - `src/features/urunjawab/notifications.ts` now uses one shared `VISIBLE` condition across `listNotifications`, `unreadCount`, and `markRead`, so deleted posts, deleted comments, and hidden notifications under unlisted questions are excluded from both the list and the unread badge, stay unread if hidden when `Notifikasi` is opened, and come back with their count when a moderator restores the post. `rows.test.ts` checks `unreadCount` for 0 and 100 unread rows.
  - Starter changes merged into `usecase/urunjawab` since `urunjawab/v0.1.2` (`ef167d759`): PR #46 (`cd942ee10`, starter texts respect `roleLabels` so `member` renders as `Anggota`) and `763c5470f` (`min-w-0` on `SidebarInset` to stop horizontal overflow). Starter `mcp`, `home`, and `notes` remain disabled, and UrunJawab has no fallback route.
- One new migration since `urunjawab/v0.1.2`: `mcp_0004_token_names` (from the starter's `mcp` plugin, `src/features/mcp/plugin.ts`). Although `mcp` is disabled in UrunJawab, a disabled plugin's migrations still run, so going back to `0.1.2` is not possible after upgrading; users must download a backup first. `src/features/urunjawab/upgrade.test.ts` covers upgrading from both `0.1.1` and the exact schema of `0.1.2` with data.
- `bun run check`, `bun run init-project --check`, and `bun run test --maxWorkers=2` pass.

## Next

1. Release `0.1.3` (`urunjawab/v0.1.3`) when asked (skill `websiap-release`).
2. By hand on a real install: a Google login by a new member, and Turnstile with the site's own keys (Cloudflare's test keys worked locally, 2026-12-24).
3. Known, not fixed:
   - Somebody who deletes an answer and writes a new one has two when a moderator restores the first (user decided on 2027-01-01 to leave this as it is).
   - Tags are made only by asking or editing a question; `/app/moderasi/tag` has no button to add one (user: not now).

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
