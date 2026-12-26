# Mailbox Plan and Tracking

> 2026-11-22: the model changed from per-account mailboxes to one shared inbox. Steps below were done before that and describe the earlier model (owners, account filters, per-account labels, `userDeleted`); SPEC.md and the Log say what replaced them. A step marked "shared inbox" below is the work of the change itself.

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read [HANDOFF.md](./HANDOFF.md), then SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step.
3. Run `bun install && bun run check && bun run test && bun run build` before continuing.
4. Add short notes under **Log** when a decision changes.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- No remote deploy, secret change, bucket creation, Email Routing change, or push without asking the user.
- Starter layering: `contract.ts` → `server.ts` → `plugin.ts` RPC → thin routes. RPC names start with `mailbox`.
- Tests sit next to the plugin (`src/features/mailbox/*.test.ts`) and call the real Worker and the `email` hook with a fake `ForwardableEmailMessage` built from `.eml` fixtures.

## Steps

### 0. Preparation
- [x] `email` hook on `main` (`ad9dce2`): one enabled plugin receives the Worker's `email` handler.
- [x] `bun run check-branches` on `main`, then push `main` (2026-11-22).
- [x] Branch `usecase/mailbox` from `main`; `bun run init-project mailbox` (Worker `mailbox`, class `MailboxDb`).
- [x] Write SPEC.md and PLAN.md.
- [x] Visual spec `spec-interactive.html` (diagrams) and clickable prototypes in `prototypes/` (starter theme, made-up data).
- [x] User reviews the spec: questions 1, 2, 4 decided; 3 is researched in phase 1.
- [x] `src/project/config.ts` (`appName`, `disabled: ['notes']`), `src/project/env.d.ts` (`MAIL: R2Bucket`), `r2_buckets` in `wrangler.jsonc`, `postal-mime` 4 dependency.

### 1. Receive and read
- [x] Migration `mailbox_0001_mailbox`: aliases, emails, attachments, labels, email_labels, FTS5 table and triggers, indexes.
- [x] `settings.ts`: domain, catch-all, catch-all owner (a username; empty or inactive: first admin), daily limit, retention.
- [x] `email` hook (`ingest.ts`): recipient split, `mailboxResolveRecipient`, raw to R2, parse, attachments and HTML to R2, `mailboxStoreEmail`. Fallback row when parsing fails; files removed when the alias vanished meanwhile.
- [x] Tests (`ingest.test.ts`): known, disabled, unknown alias; other domain; empty domain; invalid local part; catch-all off; daily limit; catch-all owner and its fallback; `+tag` and case; raw file; FTS; HTML stripped, remote images, attachments and Content-ID; HTML-only text; text cap.
- [ ] Not tested yet: a message postal-mime cannot parse (no input found that makes it throw), and an alias deleted between resolve and store.
- [x] API (`api.test.ts`): list (folders, alias, account, cursor), details, flags, delete (from trash, R2 files after the row), counts, body (CSP, `?images=1`, `cid:` inlining, no SVG), raw, attachment (headers), aliases (create, change, delete with mail and files).
- [x] Ownership tests: for a member, another account's alias, email, attachment answer 404; an admin reaches them all, filters by account, and opening another account's email leaves it unread. (Search crossing accounts: phase 2, with search.)
- [x] `/app/mail` (folders, alias and account filters, list with paging, reading pane), `/app/aliases`; sidebar entries; `/` and `/app` served by the mailbox (`replace` in config; `home` stays for `/admin`). Not in this step: bulk selection, search, labels, live updates (phase 2).
- [x] Resolve open question 3 (refusal semantics) and write the answer into SPEC.md.
- [x] Checked in a browser with mail sent to the local Worker (`/cdn-cgi/handler/email`), as admin on desktop and phone width: read, unread count, blocked image, other account's mail stays unread, create-alias dialog. Not checked in a browser: a member's session (covered by tests).

### 2. Organise and live
- [x] Labels (`/api/mailbox/labels`, `/app/labels`, label filter and `/app/mail/label/:id`, chips, label menu in the reading pane and the bulk bar), bulk actions (`/emails/bulk`, up to 500 ids), search through FTS5 (`q`, search box, command palette). Not built: "empty trash" (select the trashed mail and delete).
- [x] Live updates: `/api/mailbox/live`, `fetch`/`init`/`afterWrite` hooks, per-user and admin tags, SPA reconnect with backoff (`app/live-client.ts`, started from the `session` hook). Opening an email does not signal (the opening tab refreshes itself; a signal would loop). Sidebar counts are not live yet: the sidebar has no badge slot.
- [x] Trash purge `alarm` (`purge.ts`): batches of 50 with one `ctx.write` each, R2 deletes after each batch, next run booked; `init` books a missing alarm.
- [x] `userDeleted`: delete the account's R2 prefix.
- [x] Tests (`organise.test.ts`): labels per account, bulk over 100 ids, search never crosses accounts, socket signals only for the owner and admins, purge age, retention, batching and next run, user deletion empties the prefix.

### Shared inbox (a change made after phase 2)
- [x] `mailbox_0002_shared_inbox`: tables rebuilt without owners, labels merged, old R2 keys kept; tested with a database filled through `mailbox_0001` (`migration.test.ts`), and on the local dev database.
- [x] Server, API, and tests without ownership: everyone reads and organises everything; alias writes are admin-only (403); opening an email marks it read for all, `marked_read` keeps the live updates from looping; deleting an account keeps the inbox; `catchAllOwner` and `userDeleted` removed; R2 keys `mail/<email_id>/...`.
- [x] One menu (`areas: 'combined'`): Email and Label for everyone, "Pengelolaan" for admins; aliases moved to `/admin/aliases`; account filter and owner columns removed. Checked in a browser as admin and as a member.
- [ ] Deploy the upgrade to the test domain (needs the user), check the old mail still opens.

### 3. Deploy notes
- [x] README block "Mailbox (this branch)": Email Routing setup (catch-all to the Worker), Workers Paid recommendation, R2 not in backups, refusals are final.
- [x] In-app guide for Email Routing: `/admin/email` with live status, and a banner on `/admin/settings` (the mailbox serves that page, `replace` in config). `/api/admin/mailbox-setup`, tested.
- [x] Deployed once to a test account and domain: a Gmail message with an attachment arrived and shows in `/app/mail` (reported by the user, 2026-11-22).
- [ ] Still to check on the deployment: what the sender gets when the hook throws (a message sent while a backup runs; SPEC open question 3), a large HTML message on the Free plan, and a second account.

### 4. Telegram (`mailbox-telegram`)
- [x] Where the bot token lives: decided with the shared inbox, one global secret setting (SPEC "Later phases").
- [x] Settings (`telegram.enabled`, `telegram.botToken` secret, `telegram.chatId`), `/admin/telegram` (status, steps, chat search, test message), forwarding after store through `waitUntil`, long bodies split (at most 5 parts). Tests (`telegram.test.ts`) with a stubbed Bot API.
- [x] One-tap connection (asked by the user): token checked with `getMe` and saved from `/admin/telegram`; "Hubungkan" gives `t.me/<bot>?start=<code>` and `?startgroup=<code>` links, the page polls `connect/check` until the chat sends the code, then the chat id is saved and forwarding turned on. "Cari chat" kept as a manual fallback.
- [ ] Check with a real bot on the test deployment (needs the user): connect a private chat and a group, the test message, a forwarded message, a long one.

### 5. Routing rules (`mailbox-rules`)
- [x] Rules table (`mailbox-rules_0001_rules`), first match in order, actions store, forward (with or without a copy), reject, drop; checked before the recipient is resolved; hit counts; `/admin/rules`; tests (`rules.test.ts`).
- [ ] Check on the test deployment (needs the user): a forward to a verified address, and to an unverified one (does `message.forward` throw, as the code assumes?).

## Log

- 2026-12-27: Ready for 0.1.3: the Backup page says what the file leaves out (`backupNote`); an email whose files are gone after a restore shows its text and names what is missing (`lost_files`, SPEC "R2") instead of a JSON error; the front page and other texts say the inbox is shared. No migration and no changed default since v0.1.2.
- 2026-12-26: Released `mailbox/v0.1.2` at `56bc042de3` (closed signup, and the starter's changes since v0.1.1).
- 2026-12-26: Public signup closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count (an account sees the whole inbox). Test: `closed-signup.test.ts`. Release notes for 0.1.2 written.
- 2026-11-22: Decided with the user: several accounts (each owns its aliases), start with no imported data, Worker name `mailbox`.
- 2026-11-22: Changed by the user: admins read every account's mail. One domain per installation (open question 2 closed).
- 2026-11-22: Agreed: catch-all owner is a setting defaulting to the first admin (question 1); the starter's shell (question 4).
- 2026-11-22: Body CSP and iframe keep `allow-popups` tokens (mailsiap's finding), a change from the spec's bare `sandbox`; `GET /aliases` returns `{ domain, items }`. Open question 3: `setReject` is permanent; a throw is undocumented (SPEC).
- 2026-11-22: Labels are set with `addLabel`/`removeLabel` (one id each), not by replacing the whole set, so one patch shape serves a single email and a bulk. Bulk takes up to 500 ids and runs one statement per id; no `IN` list. Folder `all` added (a label's view, search).
- 2026-11-22: Asked by the user: a setup guide for Email Routing reachable from the domain settings. The starter's settings page has no slot, so the mailbox serves `/admin/settings` (the starter's `Settings` component under a banner) instead of changing `main`; a slot on `main` would be the alternative if more plugins need one.
- 2026-11-22: Changed by the user, on the advice to simplify: **one shared inbox**. Everyone signed in sees and organises all mail; read, starred, archived, trashed are shared; labels are one set; aliases are admin-only; one combined menu. Per-person read state is deferred (it would need a table of reads). Reasons: it removes ownership checks, the account filter, per-account labels, the catch-all owner, and the question of how a member gets an alias; and one Telegram chat for the whole inbox makes global secret settings enough for phase 4.
- 2026-11-23: Telegram: the Bot API calls run in the Worker (email handler, `waitUntil`; admin routes), the Durable Object only reads the settings. Plain text, parts of 4000, at most 5 (a long body would hit Telegram's rate limits). No retry: a failure is logged, the mail is already stored. The mailbox's handler calls the plugin only while it is enabled (`plugins.active`).
- 2026-11-23: Rules run before the recipient is resolved (a reject must not create an alias) and on headers only (`forward` before `raw` is read). First match wins; `store` as an exception. A failed forward stores the message instead. A forwarded copy whose recipient the inbox would refuse is left unstored, not refused. Forwarding to the mail domain is refused when saved (loop). Not built: conditions on the body, several conditions per rule, adding a label (can come later as an action).
- 2026-11-23: Asked by the user: make connecting Telegram easier. Researched: deep links (`start`, `startgroup`) remove the chat id step; Bot API 9.6 managed bots (`t.me/newbot/{manager}/{name}`) would also remove BotFather but need a central manager bot that receives every installation's token, so not for a self-hosted app. Built the deep links; the code is not stored (the admin's page holds it and polls), and getUpdates is read by polling, no webhook.
- 2026-11-23: Asked by the user: Telegram settings were in two places (`/admin/settings` and `/admin/telegram`). They are hidden from the starter's form now; `/admin/telegram` saves them itself (`mailboxTelegramSave`), including the switch and a typed chat id.
- 2026-11-23: Asked by the user: Telegram not for every message, chosen in the rules, with formats. Decided with the user: a "Kirim juga ke Telegram" switch on rules that store the message, a condition "Semua email" (`any`), formats full / short + link / notify, and a rich-text option (bold labels, HTML). The link needs the app's address: saved from the admin's requests on `/admin/telegram` (`telegram.appUrl`). Migration `mailbox-rules_0002_telegram` keeps sending everything where forwarding was on. `mailbox-rules` now runs after `settings` (its migration reads `settings`; plugin order changed, applied migrations are unaffected).
- 2026-11-23: Asked by the user: "email" instead of "surat" everywhere in the UI, messages, and docs (also the rule name the Telegram migration adds; it is not deployed anywhere yet). The labels page still said labels were private; fixed to say they are shared.
