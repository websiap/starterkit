# Mailbox Spec

Status: agreed 2026-11-22; open question 3 answered in phase 1. Progress lives in [PLAN.md](./PLAN.md).

Branch `usecase/mailbox` rebuilds two receive-only mail apps on this starter:

- **mailsiap** (`~/Projects/mailsiap`, Hono + React, one SQLite Durable Object, R2): the base. Its ingest pipeline, schema, body rendering rules, live updates, and trash purge are carried over and adapted.
- **mailnest** (`~/Projects/mailnest`, SvelteKit + D1): features only, no code. Telegram forwarding, and routing rules (its rules table exists but its email handler never reads it, so they are built from scratch here).

Starter files stay as on `main`. Everything new lives in the project's plugins (`src/features/mailbox*/`), `src/project/`, and the shared files. Merge `main` regularly (`bun run sync-main`).

## Goals

- Receive mail for **one domain** on Cloudflare Email Routing (catch-all to this Worker) and read it in `/app`. One installation serves one domain (decided 2026-11-22).
- **Several accounts.** Each account owns its aliases and the mail sent to them. A member reads only their own mail; **an admin reads every account's mail** (decided 2026-11-22): the app serves one household, team, or organisation on one domain, whose administrators oversee all of it.
- Persistent aliases: created by hand, or by the catch-all on first delivery. A disabled alias stays rejected.
- A real inbox: inbox, starred, archive, trash, labels, full-text search, bulk actions, live updates without polling.
- Mail shown as sent: HTML layout kept, scripts never run, remote images blocked until asked.
- Raw `.eml`, HTML bodies, and attachments in R2. The database holds what is queried.

## Non-goals

- Sending mail, replying, IMAP/POP3.
- Cloudflare Access login (mailsiap's `AUTH_MODE=access`). The starter's login (password, optional Google) is the only one.
- A setup CLI like `mailsiap-cli`. Email Routing is configured by hand, documented in the README (DNS, catch-all to the Worker). A script may come later.
- Importing data from a running mailsiap or mailnest. Decided 2026-11-22: start empty.
- Spam classification beyond what Cloudflare does and the catch-all guards below.
- Several mail domains. One installation is one domain.

## Language

As the starter: code, comments, docs in English; UI text and API errors in Indonesian.

## Accounts and roles

- The starter's accounts, signing in by username (`login` unchanged). Public signup stays off; admins create accounts.
- `admin`: manages the mail settings (domain, catch-all), accounts, backup. Has a mailbox of their own, and **sees and acts on every account's mail and aliases**: the inbox has an account filter (all accounts, mine, or one account), and each row shows its owner when more than one account is listed. An admin creates aliases for any account and enables, disables, or deletes any alias.
- `member`: their own mailbox only.
- Read state stays the owner's: an admin opening another account's email does not mark it read. Other actions an admin takes (archive, trash, star, delete) change the email for its owner too, as on a shared mailbox.
- Labels stay per account: an admin labels any email with the admin's own labels, which its owner does not see.
- Deleting an account deletes its aliases, mail, and labels (ON DELETE CASCADE), and its R2 objects through `userDeleted` (keys start with the user id).

## Inbound mail

Implemented in the `mailbox` plugin's `email` hook (the hook on `main` since `ad9dce2`). It runs in the Worker. Every database change goes through `write(...)` RPC methods.

1. **Split the recipient.** Lowercase, split at the last `@`, and strip a `+tag` from the local part (`news+netflix@` resolves to `news`).
2. **Resolve the alias** (one `write` RPC, `mailboxResolveRecipient`):
   - The alias exists and is enabled: accept, owned by its account.
   - The alias exists but is disabled: `setReject`. Never resurrected.
   - No alias: if the domain is the mail domain, the catch-all is on, the local part is valid, and today's auto-created aliases are under the limit, create it (`is_auto = 1`) for the **catch-all owner** (a setting). Otherwise `setReject`.
3. **Store the raw message in R2 first**, so a parse failure loses nothing.
4. **Parse** with `postal-mime`: attachments to R2 (keeping the Content-ID), HTML body stripped of obvious active content and stored in R2, remote images counted, text body (or text from the HTML) capped at 200,000 characters, snippet.
5. **Store** the email row and its attachment rows in one `write` RPC (`mailboxStoreEmail`). A trigger keeps the FTS5 index in step. `afterWrite` signals the owner's open sockets.
6. If parsing or storing fails after the raw message was stored, the row is still written with what is known (sender, subject from headers, raw key), so the message shows up and the raw file can be downloaded.

Limits: Email Routing refuses messages over 25 MB before the Worker sees them. On the Workers Free plan (10 ms CPU), parsing a large HTML message can fail intermittently; Workers Paid is recommended (as mailsiap documents).

## Data model

Migrations are named `mailbox_0001_*`, `after: ['auth']`. Times are Unix seconds (`unixepoch()`), as in mailsiap. Ids are random text (`crypto.randomUUID()`), because the R2 keys are written before the row exists.

| Table | From mailsiap | Notes |
|---|---|---|
| `mailbox_aliases` | `aliases` | `user_id` → `users` (cascade). `local_part`, `domain`, `label`, `note`, `is_enabled`, `is_auto`, `created_at`. Unique `(local_part, domain)`. |
| `mailbox_emails` | `emails` | `alias_id` → aliases (cascade), `user_id` copied from the alias for ownership checks and indexes. Flags `is_read`, `is_starred`, `is_archived`, `is_trashed`, `trashed_at`; `raw_key`, `html_key`, `has_attachments`, `size_bytes`, `received_at`, `blocked_images`, `message_id`, sender, `to_address`, `subject`, `body_text`, `snippet`. |
| `mailbox_attachments` | `attachments` | `email_id` → emails (cascade). `filename`, `content_type`, `size_bytes`, `r2_key`, `content_id`. |
| `mailbox_labels`, `mailbox_email_labels` | `labels`, `email_labels` | Per user. Unique `(user_id, name)`. |
| `mailbox_emails_fts` | `emails_fts` | FTS5 (`unicode61`), kept in step by triggers. The starter's backup already handles virtual tables and leaves their shadow tables out. |

Indexes as in mailsiap, with `user_id` first where a query is per account: `(user_id, is_trashed, is_archived, received_at DESC)`, `(alias_id, received_at DESC)`, `(user_id, is_starred, received_at DESC)`, `(is_trashed, trashed_at)`, `(is_auto, created_at)`.

Search joins `mailbox_emails_fts` to `mailbox_emails` and filters by `user_id` for a member (and for an admin who picked one account).

Ownership is checked in `server.ts`, from the caller's id and role passed by the route: for a member, an alias, email, attachment, or label of another account answers 404; an admin reaches every alias and email (labels stay per account).

## R2

One bucket, binding `MAIL`, name `mailbox-mail` (created by `bun run deploy`). mailsiap used three buckets. One is simpler to deploy, and `userDeleted` can delete by prefix.

```
<user_id>/<email_id>/raw.eml
<user_id>/<email_id>/body.html
<user_id>/<email_id>/att/<attachment_id>
```

Moving an alias to another account (an auto-created alias handed from the admin to a member, say) is not supported in the first version: its keys carry the old owner's id. Adding it means moving the objects or keying them by alias.

The starter's backup covers the database only. R2 objects are not in it; the README says so.

## Reading mail safely

As mailsiap (`docs/src/content/docs/en/internals/security.md` there):

- `GET /api/mailbox/emails/:id/body` serves the stored HTML with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src data:; sandbox allow-popups allow-popups-to-escape-sandbox`. `img-src` is widened only with `?images=1`. The reading pane frames it in an `<iframe sandbox="allow-popups allow-popups-to-escape-sandbox">`. The two popup tokens are needed on the header and the iframe both (the sandboxes intersect), or a click on a link does nothing (found in mailsiap). Scripts stay denied (no `allow-scripts`, `default-src 'none'`), so only a click by the reader can open a tab. Links in the body are rewritten to `target="_blank" rel="noopener noreferrer"`.
- `cid:` images are inlined as `data:` URIs when served, capped per file and in total; SVG is never inlined.
- Attachments: `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`.
- The ingest-time stripper is tidying, not the defence; the CSP is.
- Raw `.eml` download per message.

## Live updates

The `mailbox` plugin's `fetch` hook accepts the WebSocket that `GET /api/mailbox/live` forwards with `database(env).fetch(request)`. Sockets are tagged `['mailbox', 'u:<user_id>']`, and an admin's also `'admin'`. `init` sets the ping/pong auto-response. `afterWrite` sends `{ type: 'mail' }` (no content) to the owner's sockets and the admins' after `mailboxStoreEmail`, and `{ type: 'changed' }` after flag changes, so other tabs refresh. The SPA refetches over HTTP and reconnects with backoff.

## Trash purge

The `mailbox` plugin's `alarm` hook (no starter plugin uses one) runs daily. It deletes trashed mail older than `mailbox.trashRetentionDays` in batches, one `ctx.write(...)` per batch, deletes the R2 objects of each batch, and books the next run. `init` books the alarm if none is set (scheduling does not write tables).

## Settings (`features/mailbox/settings.ts`)

| Key | Default | Meaning |
|---|---|---|
| `mailbox.domain` | empty | The mail domain aliases live on. Empty: every message is rejected. |
| `mailbox.catchAll` | on | Create unknown aliases on first delivery. |
| `mailbox.catchAllOwner` | empty: the first admin | The account that owns auto-created aliases. |
| `mailbox.autoAliasDailyLimit` | 50 | Auto-created aliases per 24 hours, all accounts together. |
| `mailbox.trashRetentionDays` | 30 | Age at which trashed mail is purged. |

Admin-only, edited in `/admin/settings`.

## Pages

In the starter's shell (sidebar and top bar). `/app`:

- `/app/mail` (inbox), `/app/mail/starred`, `/app/mail/archive`, `/app/mail/trash`, `/app/mail/label/:id`, `/app/mail/alias/:id`: a list and a reading pane side by side on wide screens, one at a time on phones.
- `/app/aliases`: own aliases (create, label, note, enable or disable, delete).
- `/app/labels`: own labels.
- The command palette searches mail (`search` in `client.ts`).

`/admin`: the starter's users and backup pages, the starter's settings form, and the **Email Routing guide**. Admins read other accounts' mail in `/app/mail` (account filter), not in `/admin`.

**Email Routing guide.** The starter's settings page has no slot for a plugin, so the mailbox serves `/admin/settings` itself (`replace` in `src/project/config.ts`): a banner above the starter's own form says where the setup stands (domain empty, domain set but no mail yet, connected) and links to `/admin/email`, "Panduan Email Routing" (sidebar entry "Panduan Email"). The guide lists the steps (domain on Cloudflare, set the mail domain, enable Email Routing and its MX and SPF records, catch-all action "Send to a Worker", a test message), notes that a catch-all exists only on the apex domain, and lists what to check when mail does not arrive. Its progress comes from `GET /api/admin/mailbox-setup` (`{ domain, catchAll, aliases, emails, lastReceivedAt }`, polled every 5 seconds): the app cannot see Cloudflare's side, so the first received message is the proof that routing works.

## API (all under `/api/mailbox`, session required)

| Method | Path | Purpose |
|---|---|---|
| GET | `/emails?folder=&alias=&label=&q=&account=&cursor=` | list, newest first, cursor paging (50 per page). `folder` is `inbox`, `starred`, `archive`, `trash`, or `all` (everything outside the trash; the default when `label` or `q` is given). `label` is one of the caller's own. `q` is words, all required, matched by prefix over sender, subject, and text (FTS5). `account` is `me` (default), `all`, or a user id; a member always gets their own |
| GET | `/emails/:id` | details, attachments, labels; marks read |
| PATCH | `/emails/:id` | `read`, `starred`, `archived`, `trashed` (booleans), `addLabel`, `removeLabel` (ids of the caller's own labels) |
| DELETE | `/emails/:id` | delete for good (from trash) |
| PATCH, DELETE | `/emails/bulk` | `{ ids, patch }` / `{ ids }` for 1 to 500 ids, one statement per id inside one write (no `IN` lists, so no parameter limit). An id out of reach is skipped; delete only takes the trashed ones |
| GET | `/emails/:id/body` | HTML body under the CSP |
| GET | `/emails/:id/raw` | the `.eml` |
| GET | `/attachments/:id` | an attachment |
| GET | `/counts?account=` | unread per folder and alias (labels in phase 2) |
| GET, POST | `/aliases` | list (`?account=`), as `{ domain, items }`; create (an admin may pass `account`) |
| PATCH, DELETE | `/aliases/:id` | change, delete (with its mail) |
| GET, POST | `/labels`; PATCH, DELETE `/labels/:id` | the caller's own labels (an admin's included): `{ name, color }` |
| GET | `/live` | WebSocket upgrade (the Worker passes the session's user id and role to the Durable Object) |

## Later phases

- **Telegram** (plugin `mailbox-telegram`): per account, a bot token (encrypted at rest) and a chat id; every stored message is forwarded, split under Telegram's 4096-character limit. mailnest stores the token encrypted with its own key. Here it is a per-user secret. The starter's secret settings are global, so the plugin encrypts with `SETTINGS_KEY` itself or the starter grows per-user secrets (to decide in that phase).
- **Routing rules** (plugin `mailbox-rules`): per account, rules matched in order on recipient, sender, or subject: store (default), forward to an address verified in Email Routing (`message.forward`), reject, or drop.

## Open questions

1. ~~**Catch-all owner.**~~ Decided 2026-11-22: one account owns every auto-created alias (`mailbox.catchAllOwner`, default the first admin).
2. ~~**One domain or several.**~~ Decided 2026-11-22: one domain per installation.
3. ~~**Temporary vs permanent refusal.**~~ Answered 2026-11-22 from the Cloudflare docs (Email Workers runtime API): `setReject(reason)` returns a **permanent** SMTP error with the reason; there is no documented temporary (4xx) refusal. So the daily limit of auto-created aliases bounces the message for good (mailsiap's "temporary" comment was wrong); the reason text says to try again later, which a human sender can read, but the bounce is final. What Email Routing does when the hook **throws** (a write that waited behind a backup: `DbBusy`, 503 after 10 s) is not documented, so the hook does not rely on it: it is checked once on the deployed test account (PLAN step 3) and noted here.
4. ~~**Layout.**~~ Decided 2026-11-22: the starter's shell. A full-screen client (a `layout` in `client.ts`) may come later.
