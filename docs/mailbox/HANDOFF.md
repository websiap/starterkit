# Mailbox Handoff

Rewrite this file at the end of every session.

## Where the work stands

- `main` has the `email` hook (`ad9dce2`). `usecase/mailbox` (worktree `~/Projects/fullstack-hono-react-cf-mailbox`) is pushed up to `e5f4684`: phases 0 to 2, the Email Routing guide, and the **shared inbox** (decided with the user 2026-11-22). Mail, aliases, and labels belong to no account: every signed-in user reads and organises the same inbox (read, starred, archived, trashed, and labels are shared); only the alias writes are admin-only (`forbidden`, 403). One combined menu (`areas: 'combined'`): Surat and Label for everyone, "Pengelolaan" for admins; aliases moved to `/admin/aliases`. Migration `mailbox_0002_shared_inbox` rebuilds the tables without `user_id` (`migration.test.ts` upgrades a database filled through `mailbox_0001`; the local dev database upgraded with its data intact). `catchAllOwner`, `userDeleted`, the account filter, and ownership tests are gone; R2 keys are `mail/<email_id>/...` (older mail keeps its keys, rows store them whole). `check`, `test` (414), `build`, and `init-project --check` pass; checked in a browser as admin and as a member. The test deployment still runs the version before the shared inbox.
- Phases 0 to 2, the Email Routing guide, and the shared inbox are done. Not tested: a message postal-mime cannot parse; an alias deleted between resolve and store.

## Next

1. **Deploy the shared-inbox upgrade to the user's test domain** and check that the old mail still opens (its R2 keys are the old `<user_id>/...` ones) and that the second account sees the same inbox. The migration runs by itself when the new Worker starts; there is no way back except restoring a backup, so take a backup from `/admin` first.
2. Still to check on that deployment: what the sender gets when the hook throws (a message sent while a backup runs; SPEC, open question 3) and a large HTML message on the Free plan.
3. Phase 4 (Telegram): one bot token and chat id for the whole inbox, kept as a global secret setting (SPEC "Later phases"). Then phase 5 (rules).

Small things left over: "empty trash" button, sidebar unread badge (no slot in the starter's nav), per-person read state (deferred on purpose), `prototypes/` still show the account filter (a note says so in `spec-interactive.html`).

## Good to know

- Spec: `docs/mailbox/SPEC.md` is canonical; `spec-interactive.html` is its visual version (Indonesian). Its key sections were updated for the shared inbox; some diagrams still say "pemilik"/"akun" (a banner on top says so).
- Never add a `user_id` back to mail, aliases, or labels: deleting an account must not delete mail.
- `/admin/settings` is served by the mailbox (`replace`): it renders the starter's `Settings` component under a banner. If a sync of `main` changes that component's props or its path, fix `admin/SettingsPage.tsx`; a slot on `main` for plugin content on the settings page would remove the fork.
- In the combined app, links between `/app` and `/admin` pages are plain `<a href>` (they are separate bundles); links inside an area use `Link`.
- Tests wipe the database after each test but not the R2 bucket: call `emptyBucket` in `afterEach`. `fixtures.ts` has the shared helpers (`world()` = admin `owner` and members `sari`, `budi` signed in; `deliver`, `receive`, `mailRow`, `aliasOf`, `list`).
- Local manual test: `bun run dev` (it picked port 5175; a dev server may still be running), register the first admin at `/api/auth/register`, set `mailbox.domain` through `PUT /api/admin/settings/mailbox`, send mail with `curl -X POST 'http://localhost:<port>/cdn-cgi/handler/email?from=a@x.example&to=kerja@contoh.id' --data-binary @message.eml`. Unknown aliases are created by the catch-all. `.dev.vars` is generated and ignored.
- `request()` in `src/ui/shared.ts` invalidates every query after a write; the live client invalidates every `/api/mailbox/` query on a signal.
- Browser checks with `chrome-devtools-axi`: refs go stale after each action, so sign in with a `fetch` through `eval`; `type` does not always reach React state, `fill` does; Radix menus open on a real click (snapshot uid), not on `element.click()`.
- postal-mime is version 4 (`PostalMime.parse`, `from` may be an address group); mailsiap used version 2.
- Source apps: `~/Projects/mailsiap` (base) and `~/Projects/mailnest` (Telegram: `src/lib/server/telegram.ts`). mailnest's local `wrangler.toml` holds a secret value in `vars`; do not copy it.
- zsh: no word splitting of unquoted variables.
