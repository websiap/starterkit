# Mailbox Handoff

Rewrite this file at the end of every session.

## Where the work stands

- `main` has the `email` hook (`ad9dce2`). `usecase/mailbox` (worktree `~/Projects/fullstack-hono-react-cf-mailbox`): phases 0 to 2, the Email Routing guide, the shared inbox (pushed, `e5f4684`), and **phase 4, Telegram** (committed 2026-11-23, not pushed yet unless the log says otherwise).
- Telegram is the plugin `mailbox-telegram` (`src/features/mailbox-telegram/`): settings `telegram.enabled`, `telegram.botToken` (secret), `telegram.chatId`. `/admin/telegram` shows status and setup steps, and has chat search and a test message. The mailbox's `ingest.ts` hands `forwardEmail` to `ctx.waitUntil` after a successful store, only while the plugin is in `plugins.active`. SPEC "Telegram" has the rules (plain text, parts of 4000, at most 5, no retry). `check`, `test` (424), `build`, and `init-project --check` pass. **Not checked in a browser**: the local dev server (port 5175) needs the admin's password, which this session did not have. **Not tried with a real bot.**
- The test deployment still runs the version before the shared inbox.

## Next

1. **Deploy to the user's test domain** (shared inbox and Telegram together). Take a backup from `/admin` first: migration `mailbox_0002_shared_inbox` runs by itself when the new Worker starts, and the only way back is restoring that backup. Then check:
   - old mail still opens (its R2 keys are the old `<user_id>/...` ones);
   - a second account sees the same inbox;
   - `/admin/telegram` works with a real bot: chat search, the test message, a forwarded message, a long one (split into parts);
   - what the sender gets when the hook throws (a message sent while a backup runs; SPEC, open question 3);
   - a large HTML message on the Free plan.
2. Browser check of `/admin/telegram` and the Telegram section of `/admin/settings` (desktop and phone width).
3. Phase 5 (rules, plugin `mailbox-rules`): PLAN step 5, SPEC "Later phases". It will hook into `ingest.ts` like Telegram does (before the store for reject/drop/forward).

Small things left over: "empty trash" button, sidebar unread badge (no slot in the starter's nav), per-person read state (deferred on purpose), `prototypes/` still show the account filter (a note in `spec-interactive.html` says so).

## Good to know

- Spec: `docs/mailbox/SPEC.md` is canonical; `spec-interactive.html` is its visual version (Indonesian). Its key sections were updated for the shared inbox; some diagrams still say "pemilik"/"akun" (a banner on top says so). It does not show Telegram yet.
- Never add a `user_id` back to mail, aliases, or labels: deleting an account must not delete mail.
- `ingest.ts` reads `plugins` from `@/server/plugins` inside `receive`, not at import: `plugins.ts` imports every `plugin.ts`, which imports `ingest.ts` (a cycle at import time).
- Telegram tests stub `globalThis.fetch` for `api.telegram.org` only. `deliver` in `fixtures.ts` now passes a `waitUntil` that collects promises and awaits them, so a test sees what `waitUntil` did. Settings are saved through `PUT /api/admin/settings/<section>` with `{ changes }`; a value that fails validation is a 422.
- `/admin/settings` is served by the mailbox (`replace`): it renders the starter's `Settings` component under a banner. If a sync of `main` changes that component's props or its path, fix `admin/SettingsPage.tsx`; a slot on `main` for plugin content on the settings page would remove the fork.
- In the combined app, links between `/app` and `/admin` pages are plain `<a href>` (they are separate bundles); links inside an area use `Link`.
- Tests wipe the database after each test but not the R2 bucket: call `emptyBucket` in `afterEach`. `fixtures.ts` has the shared helpers (`world()` = admin `owner` and members `sari`, `budi` signed in; `setup()` = admin and `sari`, no member session; `deliver`, `receive`, `mailRow`, `aliasOf`, `list`).
- Local manual test: `bun run dev` (it picked port 5175; a dev server may still be running), register the first admin at `/api/auth/register` (on an empty database), set `mailbox.domain` through `PUT /api/admin/settings/mailbox`, send mail with `curl -X POST 'http://localhost:<port>/cdn-cgi/handler/email?from=a@x.example&to=kerja@contoh.id' --data-binary @message.eml`. Unknown aliases are created by the catch-all. `.dev.vars` is generated and ignored.
- `request()` in `src/ui/shared.ts` invalidates every query after a write; the live client invalidates every `/api/mailbox/` query on a signal.
- Browser checks with `chrome-devtools-axi`: refs go stale after each action, so sign in with a `fetch` through `eval`; `type` does not always reach React state, `fill` does; Radix menus open on a real click (snapshot uid), not on `element.click()`.
- postal-mime is version 4 (`PostalMime.parse`, `from` may be an address group); mailsiap used version 2.
- Source apps: `~/Projects/mailsiap` (base) and `~/Projects/mailnest` (Telegram: `src/lib/server/telegram.ts`, now ported). mailnest's local `wrangler.toml` holds a secret value in `vars`; do not copy it.
- zsh: no word splitting of unquoted variables.
