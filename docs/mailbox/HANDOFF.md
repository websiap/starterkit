# Mailbox Handoff

Rewrite this file at the end of every session.

## Where the work stands

- **2026-12-31**, branch `usecase/mailbox`, worktree `../websiap-starterkit-mailbox`. Last release: `mailbox/v0.1.3`. All planned phases (PLAN 0 to 5) are built.
- **Ready for 0.1.4, committed locally, not pushed, tagged, or built**: starter merged at `main` `38c03d5139`. One migration added since 0.1.3: `mcp_0004_token_names` (adds `name` column to `mcp_grants`). Upgrade test: `src/features/mailbox/upgrade.test.ts` rewinds a fresh DB to the exact 0.1.3 schema and verifies accounts, settings, starter tables, `mcp_grants`, and all `mailbox`, `mailbox-rules`, and `mailbox-telegram` data stay intact. Release notes for `0.1.4` are in `src/project/release-notes.md`.
  - Admin password confirmation (`auth.confirmAdminChanges`) now protects adding admins, promoting to admin, changing admin passwords, and turning the setting itself off on `/admin/settings` (whose `SettingsPage.tsx` wraps the starter's `Settings` form directly).
  - Changing one's own password now limits wrong attempts per session.
  - Table search/filter updates in `Pengguna` no longer cancel each other out when changed quickly, and `otherAreaRoutes` reloads across `/app` and `/admin`.
  - `Koneksi MCP` now shows per-app setup instructions, named manual tokens with selectable lifetimes (7/30/90 days, or 1 year for read-only), `Buat token` button, and Claude Code / Codex names. Only `auth.me` (read-only profile) is exposed; incoming mail is not accessible via MCP.
  - Note: starter's `src/features/mcp/admin/McpGuide.tsx` still mentions "catatan pengguna" under "Izin tulis" even though `notes` is disabled in this app.
- **Checks**: `bun run check`, `bun run init-project --check`, and `bun run test --maxWorkers=2` pass (see release commit/log for exact counts). Browser check for 0.1.3 covered front page, Backup, an email with and without its files, and the guide at 390, 1200, and 1440 px; `/admin/settings` password prompt and `/app/mcp` have not been checked in a browser yet.
- Telegram connects in one tap since 2026-11-23: token pasted on `/admin/telegram`, then "Hubungkan" gives `t.me` start/startgroup links and the page polls until the chat sends the code (SPEC "Telegram"). Its settings are hidden from `/admin/settings`; `/admin/telegram` is the only place to change them.
- **Telegram per rule** (2026-11-23): a rule that stores a message may also send it to Telegram (`full`, `short`, `notify`; rich text optional); condition "Semua email" (`any`). Migration `mailbox-rules_0002_telegram` rebuilds `mailbox_rules` and, where Telegram was on, adds a last rule sending everything. Links in messages use `telegram.appUrl`, saved from the admin's requests on `/admin/telegram` (the first visit saves it): after deploying, open that page once, or links stay out.
- Telegram is the plugin `mailbox-telegram`; rules are `mailbox-rules` (`/admin/rules`, table `mailbox_rules`). Both are called from the mailbox's `ingest.ts` while they are in `plugins.active`: rules first (before the recipient is resolved, on headers only), Telegram last (`waitUntil`, after the store). SPEC "Telegram" and "Routing rules" have the rules.
- **Not checked in a browser**: `/admin/telegram`, `/admin/rules`, the Telegram section of `/admin/settings`. **Not tried for real**: a Telegram bot, `message.forward` (the tests stub it; that it throws for an unverified address is an assumption).
- **Deployed** to the user's test account (`mailbox.websiap-dev.workers.dev`, version `8d2b04c0`, 2026-11-22T21:36Z), shared inbox, Telegram, and rules together. `/admin/rules` showed one 500 right after the deploy and worked after a reload (`wrangler tail` then showed every request `ok`); the failing request was not captured, so the cause is a guess (the Durable Object restarting on the new code). Watch for it on the next deploy. The checks below are not reported yet.

## Next

0. Release 0.1.4 when the user asks: push the branch, then follow skill `websiap-release`.
1. **On the test deployment** (done, see above), check:
   - old mail still opens (its R2 keys are the old `<user_id>/...` ones), and a second account sees the same inbox;
   - Telegram with a real bot: the upgrade kept sending (the added rule "Semua email ke Telegram" in `/admin/rules`), each format, rich text, the link opening the mail; Hubungkan to a private chat and to a group (also on Telegram Desktop for macOS, where `startgroup` was reported broken), the test message, a forwarded message, a long one;
   - a forward rule to a verified address, and to an unverified one (logged, then stored?);
   - what the sender gets when the hook throws (a message sent while a backup runs; SPEC, open question 3), and a large HTML message on the Free plan.
2. Browser check of `/admin/telegram` (token form, Hubungkan, connected state, manual chat id), `/admin/settings` without a Telegram section, `/admin/rules` (create, edit, move, toggle, delete), and `/admin/settings` (desktop and phone width).
3. All planned phases are built. Then: the small things below, or what the user asks for. Ideas noted in PLAN's log: rule conditions on the body, several conditions per rule, a "label" action.

Small things left over: "empty trash" button, sidebar unread badge (no slot in the starter's nav), per-person read state (deferred on purpose), `prototypes/` and `spec-interactive.html` show neither Telegram nor rules and still show the account filter (a note says so).

## Good to know

- Spec: `docs/mailbox/SPEC.md` is canonical; `spec-interactive.html` is its visual version (Indonesian). Its key sections were updated for the shared inbox; some diagrams still say "pemilik"/"akun" (a banner on top says so). It does not show Telegram yet.
- Never add a `user_id` back to mail, aliases, or labels: deleting an account must not delete mail.
- `ingest.ts` reads `plugins` from `@/server/plugins` inside `receive`, not at import: `plugins.ts` imports every `plugin.ts`, which imports `ingest.ts` (a cycle at import time).
- In SQL, `LIKE 'mailbox_%'` also matches `mailbox-rules_...` (`_` is any character): escape it (`'mailbox\_%' ESCAPE '\'`), as `migration.test.ts` now does.
- Telegram tests stub `globalThis.fetch` for `api.telegram.org` only. `deliver` in `fixtures.ts` passes a `waitUntil` that collects promises and awaits them, builds `message.headers` from the raw message's header lines, and takes `{ from, forward }` (the envelope sender and a stand-in for `message.forward`). Settings are saved through `PUT /api/admin/settings/<section>` with `{ changes }`; a value that fails validation is a 422.
- `/admin/settings` is served by the mailbox (`replace`): it renders the starter's `Settings` component under a banner. If a sync of `main` changes that component's props or its path, fix `admin/SettingsPage.tsx`; a slot on `main` for plugin content on the settings page would remove the fork.
- In the combined app, links between `/app` and `/admin` pages are plain `<a href>` (they are separate bundles); links inside an area use `Link`.
- Only `*.test.ts` files run, never `.test.tsx`: render React in a test with `createElement` and `renderToStaticMarkup` (`lost-files.test.ts`).
- To see an email without its files locally: `wrangler r2 object delete mailbox-mail/mail/<id>/raw.eml --local` (and `body.html`, `att/<id>`). The local data has one such email, "Invoice (setelah dipulihkan)", since 2026-12-27.
- Tests wipe the database after each test but not the R2 bucket: call `emptyBucket` in `afterEach`. `fixtures.ts` has the shared helpers (`world()` = admin `owner` and members `sari`, `budi` signed in; `setup()` = admin and `sari`, no member session; `deliver`, `receive`, `mailRow`, `aliasOf`, `list`).
- Local manual test: `bun run dev`; the local data has the dev account `admin` (see `AGENTS.md`) and a member `cobaorang`; `mailbox.domain` is `contoh.id` (set it on new data through `PUT /api/admin/settings/mailbox`); send mail with `curl -X POST 'http://localhost:<port>/cdn-cgi/handler/email?from=a@x.example&to=kerja@contoh.id' --data-binary @message.eml`. Unknown aliases are created by the catch-all. `.dev.vars` is generated and ignored.
- `request()` in `src/ui/shared.ts` invalidates every query after a write; the live client invalidates every `/api/mailbox/` query on a signal.
- Browser checks with `chrome-devtools-axi`: refs go stale after each action, so sign in with a `fetch` through `eval`; `type` does not always reach React state, `fill` does; Radix menus open on a real click (snapshot uid), not on `element.click()`.
- postal-mime is version 4 (`PostalMime.parse`, `from` may be an address group); mailsiap used version 2.
- Source apps: `~/Projects/mailsiap` (base) and `~/Projects/mailnest` (Telegram: `src/lib/server/telegram.ts`, now ported). mailnest's local `wrangler.toml` holds a secret value in `vars`; do not copy it.
- zsh: no word splitting of unquoted variables.
