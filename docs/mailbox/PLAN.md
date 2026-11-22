# Mailbox Plan and Tracking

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
- [ ] `bun run check-branches` on `main`, then push `main` (needs the user). Until then `init-project --check` on this branch counts the hook's files as core edits.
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
- [ ] API: list (folders, alias, cursor), details, flags, delete, counts, body (CSP, `?images=1`, `cid:` inlining, no SVG), raw, attachment (headers).
- [ ] Ownership tests: for a member, another account's alias, email, attachment answer 404 and search never crosses accounts; an admin reaches them all, filters by account, and opening another account's email leaves it unread.
- [ ] `/app/mail` list and reading pane, `/app/aliases`; sidebar entries; Indonesian copy.
- [ ] Resolve open question 3 (refusal semantics) and write the answer into SPEC.md.
- [ ] Checked in a browser with mail sent to the local Worker.

### 2. Organise and live
- [ ] Labels (API, pages, filters), bulk actions (chunked), search through FTS5 and the command palette.
- [ ] Live updates: `/api/mailbox/live`, `fetch`/`init`/`afterWrite` hooks, per-user tags, SPA reconnect with backoff.
- [ ] Trash purge `alarm`: batched `ctx.write`, R2 deletes, next run booked; `init` books a missing alarm.
- [ ] `userDeleted`: delete the account's R2 prefix.
- [ ] Tests: labels ownership, bulk over 100 ids, socket gets a signal only for its owner, purge age and batching, user deletion empties the prefix.

### 3. Deploy notes
- [ ] README block: Email Routing setup (catch-all to the Worker), Workers Paid recommendation, R2 not in backups.
- [ ] Deployed once to a test account and domain (needs the user).

### 4. Telegram (`mailbox-telegram`)
- [ ] Decide where the per-user bot token is stored (SPEC "Later phases").
- [ ] Settings page per account, test message, forwarding after store, long bodies split.

### 5. Routing rules (`mailbox-rules`)
- [ ] Rules table, matching order, actions store, forward, reject, drop; page per account; tests.

## Log

- 2026-11-22: Decided with the user: several accounts (each owns its aliases), start with no imported data, Worker name `mailbox`.
- 2026-11-22: Changed by the user: admins read every account's mail. One domain per installation (open question 2 closed).
- 2026-11-22: Agreed: catch-all owner is a setting defaulting to the first admin (question 1); the starter's shell (question 4).
