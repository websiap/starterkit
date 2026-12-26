# Mailbox Spec

Status: agreed 2026-11-22; simplified the same day from per-account mailboxes to **one shared inbox** (see PLAN.md, Log). Progress lives in [PLAN.md](./PLAN.md).

Branch `usecase/mailbox` rebuilds two receive-only mail apps on this starter:

- **mailsiap** (`~/Projects/mailsiap`, Hono + React, one SQLite Durable Object, R2): the base. Its ingest pipeline, schema, body rendering rules, live updates, and trash purge are carried over and adapted.
- **mailnest** (`~/Projects/mailnest`, SvelteKit + D1): features only, no code. Telegram forwarding, and routing rules (its rules table exists but its email handler never reads it, so they are built from scratch here).

Starter files stay as on `main`. Everything new lives in the project's plugins (`src/features/mailbox*/`), `src/project/`, and the shared files. Merge `main` regularly (`bun run sync-main`).

## Goals

- Receive mail for **one domain** on Cloudflare Email Routing (catch-all to this Worker) and read it in one **shared inbox**: every signed-in user sees and organises the same mail. One installation serves one domain (decided 2026-11-22).
- Aliases are addresses of the inbox, not of accounts. They are created by hand by an admin, or by the catch-all on first delivery. A disabled alias stays rejected.
- A real inbox: inbox, starred, archive, trash, labels, full-text search, bulk actions, live updates without polling.
- Mail shown as sent: HTML layout kept, scripts never run, remote images blocked until asked.
- Raw `.eml`, HTML bodies, and attachments in R2. The database holds what is queried.

## Non-goals

- Sending mail, replying, IMAP/POP3.
- Per-account mailboxes, per-person read state, and mail visible to some users only. The inbox is shared by design (a household, a team); if a project needs privacy between users, it needs a different model.
- Cloudflare Access login (mailsiap's `AUTH_MODE=access`). The starter's login (password, optional Google) is the only one.
- A setup CLI like `mailsiap-cli`. Email Routing is configured by hand, documented in the README and in the app (the Email Routing guide below).
- Importing data from a running mailsiap or mailnest. Decided 2026-11-22: start empty.
- Spam classification beyond what Cloudflare does and the catch-all guards below.
- Several mail domains. One installation is one domain.

## Language

As the starter: code, comments, docs in English; UI text and API errors in Indonesian.

## Accounts and roles

- The starter's accounts, signing in by username (`login` unchanged). Public signup is closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count. Only admins add people, on `/admin/users`.
- **Every signed-in user** reads the whole inbox and may open, star, archive, trash, restore, delete from the trash, label, and search. What one does, the others see: starred, archived, trashed, and **read** are shared state, and labels are one shared set.
- **Admins** also manage the aliases (create, enable or disable, delete), the mail settings (domain, catch-all), the Email Routing guide, accounts, and backup. Members read the alias list (the inbox filters by alias) but cannot change it; this also keeps a member from taking `admin@`.
- The app shows **one menu** (`areas: 'combined'`): Email and Label for everyone, and a group "Pengelolaan" with the admin pages for admins only.
- Deleting an account deletes nothing of the inbox. `mailbox_aliases.created_by` becomes empty (`ON DELETE SET NULL`); mail, labels, and R2 files stay.

## Inbound mail

Implemented in the `mailbox` plugin's `email` hook (the hook on `main` since `ad9dce2`). It runs in the Worker. Every database change goes through `write(...)` RPC methods.

1. **Split the recipient.** Lowercase, split at the last `@`, and strip a `+tag` from the local part (`news+netflix@` resolves to `news`).
2. **Resolve the alias** (one `write` RPC, `mailboxResolveRecipient`):
   - The alias exists and is enabled: accept.
   - The alias exists but is disabled: `setReject`. Never resurrected.
   - No alias: if the domain is the mail domain, the catch-all is on, the local part is valid, and today's auto-created aliases are under the limit, create it (`is_auto = 1`, no creator). Otherwise `setReject`.
3. **Store the raw message in R2 first**, so a parse failure loses nothing.
4. **Parse** with `postal-mime`: attachments to R2 (keeping the Content-ID), HTML body stripped of obvious active content and stored in R2, remote images counted, text body (or text from the HTML) capped at 200,000 characters, snippet.
5. **Store** the email row and its attachment rows in one `write` RPC (`mailboxStoreEmail`). A trigger keeps the FTS5 index in step. `afterWrite` signals the open sockets.
6. If parsing or storing fails after the raw message was stored, the row is still written with what is known (sender, subject from headers, raw key), so the message shows up and the raw file can be downloaded.

Limits: Email Routing refuses messages over 25 MB before the Worker sees them. On the Workers Free plan (10 ms CPU), parsing a large HTML message can fail intermittently; Workers Paid is recommended (as mailsiap documents).

## Data model

Migrations are named `mailbox_000N_*`, `after: ['auth']`. Times are Unix seconds (`unixepoch()`), as in mailsiap. Ids are random text (`crypto.randomUUID()`), because the R2 keys are written before the row exists. `mailbox_0001_mailbox` made mail owned by accounts; `mailbox_0002_shared_inbox` rebuilt the tables without owners (see "Upgrade" below).

| Table | From mailsiap | Notes |
|---|---|---|
| `mailbox_aliases` | `aliases` | `created_by` → `users` (`ON DELETE SET NULL`; empty for auto-created). `local_part`, `domain`, `label`, `note`, `is_enabled`, `is_auto`, `created_at`. Unique `(local_part, domain)`. |
| `mailbox_emails` | `emails` | `alias_id` → aliases (cascade). Flags `is_read`, `is_starred`, `is_archived`, `is_trashed`, `trashed_at`; `raw_key`, `html_key`, `has_attachments`, `size_bytes`, `received_at`, `blocked_images`, `message_id`, sender, `to_address`, `subject`, `body_text`, `snippet`. |
| `mailbox_attachments` | `attachments` | `email_id` → emails (cascade). `filename`, `content_type`, `size_bytes`, `r2_key`, `content_id`. |
| `mailbox_labels`, `mailbox_email_labels` | `labels`, `email_labels` | One set for everyone. Unique `name` (case-insensitive). |
| `mailbox_emails_fts` | `emails_fts` | FTS5 (`unicode61`), kept in step by triggers. The starter's backup already handles virtual tables and leaves their shadow tables out. |

Indexes: `(is_trashed, is_archived, received_at DESC)`, `(is_starred, received_at DESC)`, `(alias_id, received_at DESC)`, `(is_trashed, trashed_at)`, `(is_auto, created_at)`.

Search joins `mailbox_emails_fts` to `mailbox_emails` by `email_id`.

**Access** is checked in `server.ts`: every signed-in user reaches all mail and labels; the alias writes take the caller (`{ id, admin }`) and answer `forbidden` for a non-admin (the route answers 403).

**Upgrade.** `mailbox_0002_shared_inbox` copies the five tables into new ones without `user_id`, drops the old ones children first (so no cascade runs), renames, and recreates indexes and FTS triggers. An alias made by hand keeps its creator; auto-created ones have none. Labels of different accounts with the same name merge into one (emails keep it). Stored R2 keys are not touched, so mail received before the upgrade keeps its `<user_id>/...` keys; mail after it uses `mail/<email_id>/...`. `migration.test.ts` upgrades a database filled through `mailbox_0001`.

## R2

One bucket, binding `MAIL`, name `mailbox-mail` (created by `bun run deploy`). mailsiap used three buckets. One is simpler to deploy.

```
mail/<email_id>/raw.eml
mail/<email_id>/body.html
mail/<email_id>/att/<attachment_id>
```

Rows store the full key, so files are found by the row, never by guessing a path. Deleting an email, an alias, or a purged batch deletes its keys after the rows. The starter's backup covers the database only. R2 objects are not in it; the plugin's `backupNote` (`admin/BackupNote.tsx`) says so on the Backup page, and how to keep an important attachment.

**Files gone.** The app has no restore of its own. A point-in-time recovery, or the backup file loaded elsewhere, brings back rows, never files: a message deleted for good after that moment returns as text only. `GET /emails/:id` therefore lists the message's folder in the bucket (one R2 `list` per opening, a Class A operation: 1 million a month are free) and answers `lost_files` (`raw`, `html`, or attachment ids). The reading pane then shows the stored text instead of the HTML, names what is gone, and offers no dead download. When the bucket cannot answer, nothing is called gone.

## Reading mail safely

As mailsiap (`docs/src/content/docs/en/internals/security.md` there):

- `GET /api/mailbox/emails/:id/body` serves the stored HTML with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src data:; sandbox allow-popups allow-popups-to-escape-sandbox`. `img-src` is widened only with `?images=1`. The reading pane frames it in an `<iframe sandbox="allow-popups allow-popups-to-escape-sandbox">`. The two popup tokens are needed on the header and the iframe both (the sandboxes intersect), or a click on a link does nothing (found in mailsiap). Scripts stay denied (no `allow-scripts`, `default-src 'none'`), so only a click by the reader can open a tab. Links in the body are rewritten to `target="_blank" rel="noopener noreferrer"`.
- `cid:` images are inlined as `data:` URIs when served, capped per file and in total; SVG is never inlined.
- Attachments: `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`.
- The ingest-time stripper is tidying, not the defence; the CSP is.
- Raw `.eml` download per message.

## Live updates

The `mailbox` plugin's `fetch` hook accepts the WebSocket that `GET /api/mailbox/live` forwards with `database(env).fetch(request)`. Every socket is tagged `mailbox` (the inbox is shared). `init` sets the ping/pong auto-response. `afterWrite` sends `{ type: 'mail' }` (no content) after `mailboxStoreEmail` and `{ type: 'changed' }` after any other mailbox write that changed something; opening an email signals only when it was the call that marked it read (`marked_read`), so the opening tab's own refetch stays quiet and nothing loops. The SPA refetches over HTTP and reconnects with backoff.

## Trash purge

The `mailbox` plugin's `alarm` hook (no starter plugin uses one) runs daily. It deletes trashed mail older than `mailbox.trashRetentionDays` in batches, one `ctx.write(...)` per batch, deletes the R2 objects of each batch, and books the next run. `init` books the alarm if none is set (scheduling does not write tables).

## Settings (`features/mailbox/settings.ts`)

| Key | Default | Meaning |
|---|---|---|
| `mailbox.domain` | empty | The mail domain aliases live on. Empty: every message is rejected. |
| `mailbox.catchAll` | on | Create unknown aliases on first delivery. |
| `mailbox.autoAliasDailyLimit` | 50 | Auto-created aliases per 24 hours. |
| `mailbox.trashRetentionDays` | 30 | Age at which trashed mail is purged. |

Admin-only, edited in `/admin/settings`. (`mailbox.catchAllOwner` existed before the shared inbox and is gone.)

## Pages

One app (`areas: 'combined'` in `src/project/config.ts`): a single sidebar, everyone lands on `/app`. The URLs keep their areas.

- `/app/mail` (inbox), `/app/mail/starred`, `/app/mail/archive`, `/app/mail/trash`, `/app/mail/label/:id`, `/app/mail/alias/:id`: a list and a reading pane side by side on wide screens, one at a time on phones; folder links, alias and label filters, a search box, a bulk bar, a label menu. Everyone.
- `/app/labels`: the shared labels. Everyone.
- The command palette searches mail (`search` in `client.ts`).
- `/admin/aliases` ("Alamat"): create, label, note, enable or disable, delete aliases. Admins.
- `/admin`: the starter's dashboard, users, and backup pages, the starter's settings form, and the **Email Routing guide**. Admins.

**Email Routing guide.** The starter's settings page has no slot for a plugin, so the mailbox serves `/admin/settings` itself (`replace` in `src/project/config.ts`): a banner above the starter's own form says where the setup stands (domain empty, domain set but no mail yet, connected) and links to `/admin/email`, "Panduan Email Routing" (sidebar entry "Panduan Email"). The guide lists the steps (domain on Cloudflare, set the mail domain, enable Email Routing and its MX and SPF records, catch-all action "Send to a Worker", a test message), notes that a catch-all exists only on the apex domain, and lists what to check when mail does not arrive. Its progress comes from `GET /api/admin/mailbox-setup` (`{ domain, catchAll, aliases, emails, lastReceivedAt }`, polled every 5 seconds): the app cannot see Cloudflare's side, so the first received message is the proof that routing works.

## API (all under `/api/mailbox`, session required)

| Method | Path | Purpose |
|---|---|---|
| GET | `/emails?folder=&alias=&label=&q=&cursor=` | list, newest first, cursor paging (50 per page). `folder` is `inbox`, `starred`, `archive`, `trash`, or `all` (everything outside the trash; the default when `label` or `q` is given). `q` is words, all required, matched by prefix over sender, subject, and text (FTS5) |
| GET | `/emails/:id` | details, attachments, labels; marks read for everyone (`marked_read` says whether this call did); `lost_files` names files no longer in the bucket |
| PATCH | `/emails/:id` | `read`, `starred`, `archived`, `trashed` (booleans), `addLabel`, `removeLabel` (label ids) |
| DELETE | `/emails/:id` | delete for good (from trash) |
| PATCH, DELETE | `/emails/bulk` | `{ ids, patch }` / `{ ids }` for 1 to 500 ids, one statement per id inside one write (no `IN` lists, so no parameter limit). A missing id is skipped; delete only takes the trashed ones |
| GET | `/emails/:id/body` | HTML body under the CSP |
| GET | `/emails/:id/raw` | the `.eml` |
| GET | `/attachments/:id` | an attachment |
| GET | `/counts` | unread per folder, alias, and label |
| GET | `/aliases` | `{ domain, items }`; everyone |
| POST | `/aliases` | create; admins (403 otherwise) |
| PATCH, DELETE | `/aliases/:id` | change, delete with its mail; admins |
| GET, POST | `/labels`; PATCH, DELETE `/labels/:id` | the shared labels: `{ name, color }` |
| GET | `/live` | WebSocket upgrade |

Admin-only, under `/api/admin`: `GET /api/admin/mailbox-setup` (the Email Routing guide's status).

## Telegram (`features/mailbox-telegram`)

One bot and one chat for the whole inbox. Because the inbox is shared, the starter's global settings table is enough: no per-user secrets, no tables of its own. The three settings are **hidden** from the starter's form at `/admin/settings` (which refuses them, 422): `/admin/telegram` is the one place to change them, through `mailboxTelegramSave` (the token encrypted the way the starter does, `updated_by` the admin). Asked by the user: two places for the same setting were confusing.

| Key | Default | Meaning |
|---|---|---|
| `telegram.enabled` | off | Master switch: off pauses every rule's Telegram sending. |
| `telegram.appUrl` | empty | The app's origin, for the links in messages. Saved with every change made on `/admin/telegram`, and on the page's first visit while empty, from that request (the email handler has no request to learn it from). |
| `telegram.botToken` | none | Secret (encrypted with `SETTINGS_KEY`, write-only). Shape `<digits>:<30+ chars>`. |
| `telegram.chatId` | empty | A numeric chat id (groups and channels negative) or `@channel`. |

- **Which messages.** Chosen in the rules (asked by the user, 2026-11-23): a rule whose action stores the message (`store`, or `forward` with a copy) may also send it to Telegram, in its own format. No matching rule with Telegram, nothing is sent; the condition `any` ("Semua email") sends everything. After `mailboxStoreEmail` succeeds, the mailbox's email handler hands `forwardEmail` to `ctx.waitUntil`, only when the matching rule asks for it, the plugin is enabled, and `telegram.enabled` is on. A refused message, or one whose alias vanished, is not sent. The delivery is already accepted: a Telegram failure is logged (`mailbox-telegram: forwarding failed`, the email id, Telegram's description; never the token or the mail) and never fails or retries the delivery.
- **Where it runs.** The Durable Object only reads the settings (`mailboxTelegramTarget`, `mailboxTelegramStatus`, both `read`); the Bot API calls run in the Worker, with a 10-second timeout, so a slow Telegram never holds the database. The token crosses RPC to the Worker but no route returns it.
- **Formats** (per rule, `telegram_format`):
  - `full` ("Lengkap"): `Email baru untuk <to>`, `Dari`, `Subjek`, `Lampiran: n` when there are attachments, the link, then the stored text body (the HTML's text when there is no text part). Split into parts of at most 4000 UTF-16 units (Telegram allows 4096 characters), at a line break or space, never inside a surrogate pair; parts after the first start with `(lanjutan n)`. At most **5 parts**: the fifth ends with a note that the rest is in the app (a 200,000-character body would otherwise be 50 messages and hit Telegram's rate limits).
  - `short` ("Ringkas + link"): the same header and link, then the first ~300 characters of the body, spaces collapsed, cut at a word, `…`. One message.
  - `notify` ("Notifikasi saja"): `<sender name or address>: <subject>`, then the link. One message.
  - The link is `<appUrl>/app/mail?m=<id>` ("Buka: <url>", or "Buka di aplikasi" as a link in rich text); left out while `telegram.appUrl` is empty.
  - **Rich** (`telegram_rich`, "Teks rapi"): `parse_mode: HTML`, the labels and the notify sender in bold, the link as an anchor; everything from the mail is escaped (`&`, `<`, `>`). Pieces are cut on the raw text and cut again, smaller, when escaping made one too long, so no part passes the limit and no entity is cut in half. Plain otherwise (no `parse_mode`, nothing to escape).
  - Link previews off. No attachments.
- **Admin page** `/admin/telegram` ("Telegram", admins), two steps:
  1. **Bot.** Links to @BotFather with the three things to do there; the admin pastes the token, which is checked with `getMe` before it is saved (encrypted). Shows the bot's name.
  2. **Connect a chat, without a chat id.** "Hubungkan" asks the server for a fresh code (128 random bits, base64url, not stored) and two `t.me` deep links: `?start=<code>` (a private chat with the bot) and `?startgroup=<code>` (Telegram asks for a group, adds the bot, and the group sends `/start@bot <code>`). The page keeps the code and asks `connect/check` every 3 seconds for up to 10 minutes; the server reads `getUpdates` for a message that is exactly `/start[@bot] <code>`, then saves that chat's id, turns forwarding on, confirms the updates up to it (`offset`), and sends "Terhubung" to the chat. Only an admin can ask, and only with the code the page holds, so no one else can attach a chat. Once connected: the chat id, an on/off switch, "Kirim pesan uji", and "Putuskan / ganti chat" (chat id cleared, forwarding off, token kept).
  - **Manual fallback** (collapsed): "Cari chat" lists the chats that wrote to the bot in the last day ("Pilih" fills the field), or the admin types a chat id; saving it turns forwarding on. For Telegram apps that drop the start code.
  - `getUpdates` cannot work while the bot has a webhook (another app uses it): the error says to make a bot for this app.
- API, under `/api/admin/mailbox-telegram` (admins): `GET` (status, never the token), `PATCH` (`{ enabled?, chatId? }`, the switch and a typed chat id; answers the status), `POST /token` (`{ token }` → `{ bot }`), `POST /connect` (→ `{ bot, code, links: { private, group } }`), `POST /connect/check` (`{ code }` → `{ chat }`, null while waiting), `POST /disconnect`, `POST /test`, `GET /chats` (`{ bot, chats: [{ id, type, title }] }`). Telegram's refusal is a 502 `Telegram menolak: <description>`; no token saved is a 400 `Simpan token bot dulu.`

## Routing rules (`features/mailbox-rules`)

Rules for the whole inbox, managed by admins at `/admin/rules` ("Aturan"). Table `mailbox_rules` (migrations `mailbox-rules_0001_rules`, `mailbox-rules_0002_telegram`): `position`, optional `name`, a condition (`field` `any`/`to`/`from`/`subject`, `match` `contains`/`equals`/`starts`/`ends`, `value` 1 to 200 characters stored lowercased, empty for `any`, which matches every message), an `action`, `forward_to` and `keep_copy` for forwarding, `telegram` with `telegram_format` (`full`/`short`/`notify`) and `telegram_rich` (allowed only when the action stores the message; see "Telegram"), `is_enabled`, and a hit count with the last hit's time. At most 200 rules. `mailbox-rules_0002_telegram` rebuilt the table (a CHECK cannot change) and, where Telegram forwarding was on (it used to send every stored message), added a last rule "Semua email ke Telegram" (`any`, store, Telegram, full) so nothing changed for that installation; a `store` rule matching first would now stop it from sending.

- **When.** First thing in the mailbox's email handler, while the plugin is enabled, before the recipient is resolved and before the body is read: a rule can refuse mail to an unknown address without the catch-all creating it, and `message.forward` needs the message untouched. Rules see only the envelope and headers: `to` is the envelope recipient (with any `+tag`); `from` matches the envelope sender, the From header's address, or its display name (any of them); `subject` is the Subject header with its encoded words decoded. All compared lowercased, spaces in the subject collapsed.
- **Order.** Enabled rules by `position`; the **first** that matches decides, and counts a hit (`mailboxRulesVerdict`, a write). No match: store as usual.
- **Actions.**
  - `store`: as usual, and no rule below is asked. An exception above a wider rule.
  - `forward`: `message.forward(forward_to)`. The address must be verified in Email Routing's destination addresses; the app cannot check that. With `keep_copy` (the default) the message is stored too, as usual, except that a recipient the inbox would refuse is then left unstored, not refused (the message was delivered elsewhere already). Without it, nothing is stored. If forwarding throws (an unverified address), it is logged (`mailbox-rules: forward failed, storing instead`) and the message is stored as usual, so it is never lost. Forwarding to the mail domain or one of its subdomains is refused when the rule is saved (400): it would loop.
  - `reject`: `setReject('Message rejected')`, a permanent bounce.
  - `drop`: accepted and discarded, nothing stored, the sender told nothing.
- **Admin API**, under `/api/admin/mailbox-rules`: `GET` (`{ domain, items }` in order), `POST` (a whole rule, 201), `PUT /:id` (the whole rule again; place and hits stay), `DELETE /:id`, `POST /:id/move` (`{ direction: 'up' | 'down' }`, a swap with the neighbour; at an edge nothing changes). A malformed rule is 400, a missing one 404, the 201st a 409.

## Later phases


## Open questions

1. ~~**Catch-all owner.**~~ Gone with the shared inbox: aliases have no owner.
2. ~~**One domain or several.**~~ Decided 2026-11-22: one domain per installation.
3. ~~**Temporary vs permanent refusal.**~~ Answered 2026-11-22 from the Cloudflare docs (Email Workers runtime API): `setReject(reason)` returns a **permanent** SMTP error with the reason; there is no documented temporary (4xx) refusal. So the daily limit of auto-created aliases bounces the message for good (mailsiap's "temporary" comment was wrong); the reason text says to try again later, which a human sender can read, but the bounce is final. What Email Routing does when the hook **throws** (a write that waited behind a backup: `DbBusy`, 503 after 10 s) is not documented, so the hook does not rely on it: it is checked once on the deployed test account (PLAN step 3) and noted here.
4. ~~**Layout.**~~ Decided 2026-11-22: the starter's shell. A full-screen client (a `layout` in `client.ts`) may come later.
