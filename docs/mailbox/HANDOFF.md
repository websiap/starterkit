# Mailbox Handoff

Rewrite this file at the end of every session.

## Where the work stands

- `main` has the `email` hook (`ad9dce2`). `usecase/mailbox` (worktree `~/Projects/fullstack-hono-react-cf-mailbox`) is pushed up to `f274f99` (phases 1 and 2 and the README block).
- Phase 2 (organise and live), in `a048433`: labels, bulk, search, live updates, trash purge alarm, `userDeleted`, their pages (`app/LabelList.tsx`, the rewritten `app/MailView.tsx`, `app/live-client.ts`), `organise.test.ts`, and the SPEC/PLAN/`spec-interactive.html` edits `check`, `test` (413), and `build` pass; checked in a browser (live row and toast, label menu, bulk bar, search, labels page, command palette).
- The Email Routing guide, in `cc32de6` (`admin/EmailGuide.tsx`, `admin/SettingsPage.tsx`, `routes/admin/`, `routes/api/admin/mailbox-setup.ts`, `mailboxSetupStatus`, `replace` of `/admin/settings` in `src/project/config.ts`, nav entry "Panduan Email"), and its two tests in `api.test.ts`. Not pushed. `check`, `test` (415), and `build` pass; checked in a browser.
- Phases 0 to 2 are done. Not tested: a message postal-mime cannot parse; an alias deleted between resolve and store.

## Next

PLAN.md phase 3: deployed by the user to a test domain; a message with an attachment arrived. Left on that deployment: what the sender gets when the hook throws (a message sent while a backup runs; SPEC, open question 3), a large HTML message on the Free plan, and a second account. Then phase 4. Phases 4 (Telegram) and 5 (rules) follow.

Small things left over: "empty trash" button, sidebar unread badge (no slot in the starter's nav), a member's session checked in a browser (tests cover it).

## Good to know

- `/admin/settings` is served by the mailbox (`replace`): it renders the starter's `Settings` component under a banner. If a sync of `main` changes that component's props or its path, fix `admin/SettingsPage.tsx`; a slot on `main` for plugin content on the settings page would remove the fork.

- Spec: `docs/mailbox/SPEC.md` is canonical; `spec-interactive.html` is its visual version (Indonesian): change both together (they agree as of this session).
- Tests wipe the database after each test but not the R2 bucket, and user ids restart at 1: a test that looks at R2 by prefix calls `emptyBucket` in `afterEach`. `fixtures.ts` has the shared helpers (`world()` = admin `owner` + members `sari`, `budi` signed in; `deliver`, `receive`, `mailRow`, `aliasOf`, `list`).
- Local manual test: `bun run dev` (it picked port 5175; others were taken; a dev server may still be running), register the first admin at `/api/auth/register`, set `mailbox.domain` through `PUT /api/admin/settings/mailbox`, send mail with `curl -X POST 'http://localhost:<port>/cdn-cgi/handler/email?from=a@x.example&to=kerja@contoh.id' --data-binary @message.eml`. Unknown aliases go to the first admin through the catch-all. `.dev.vars` is generated and ignored.
- `request()` in `src/ui/shared.ts` invalidates every query after a write; pages need no manual refetch. The live client invalidates every `/api/mailbox/` query on a signal.
- Browser checks with `chrome-devtools-axi`: refs go stale after each action, so sign in with a `fetch` through `eval`; `type` does not always reach React state, `fill` does; Radix menus open on a real click (snapshot uid), not on `element.click()`.
- postal-mime is version 4 (`PostalMime.parse`, `from` may be an address group); mailsiap used version 2.
- Source apps: `~/Projects/mailsiap` (base) and `~/Projects/mailnest` (Telegram: `src/lib/server/telegram.ts`). mailnest's local `wrangler.toml` holds a secret value in `vars`; do not copy it.
- zsh: no word splitting of unquoted variables.
