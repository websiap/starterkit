# Mailbox Handoff

Rewrite this file at the end of every session.

## Where the work stands

- `main` has the `email` hook (`ad9dce2`). `usecase/mailbox` (worktree `~/Projects/fullstack-hono-react-cf-mailbox`) is pushed up to `6bbfa6e`.
- **Uncommitted** on the branch: the rest of phase 1: the mail and alias API (`server.ts`, `contract.ts`, `plugin.ts`, `http.ts`, `body.ts`, `routes/api/mailbox/`), `api.test.ts` and `fixtures.ts` (shared test helpers, `ingest.test.ts` now imports them), the pages (`app/MailView.tsx`, `app/AliasList.tsx`, `routes/app/`, `routes/public/index.tsx`), `client.ts`, `src/project/config.ts` (`replace` for `/` and `/app`, `nav.hide` for `/app`), and the SPEC/PLAN edits. `check`, `test` (391), and `build` passed before the docs edit.
- Phase 1 is done except the two items PLAN lists as not tested (a message postal-mime cannot parse; an alias deleted between resolve and store).

## Next

PLAN.md phase 2: labels (API, page, filters), bulk actions (chunked under 100 parameters), search through FTS5 and the command palette (`search` in `client.ts`), live updates (`/api/mailbox/live`, `fetch`/`init`/`afterWrite`, sidebar counts could use them), the trash purge `alarm`, `userDeleted` (R2 prefix), and their tests. Empty-trash action was in the prototype; not built.

## Good to know

- Spec: `docs/mailbox/SPEC.md` is canonical; `spec-interactive.html` is its visual version (Indonesian): change both together. The CSP/sandbox and API-table changes of this session are in SPEC.md but **not yet in `spec-interactive.html`**. `prototypes/` holds static pages; open them through a local server (`python3 -m http.server` in `docs/mailbox`).
- Tests wipe the database after each test but not the R2 bucket, and user ids restart at 1: a test that looks at R2 by prefix calls `emptyBucket` in `afterEach` (`fixtures.ts`).
- Local manual test: `bun run dev` (it picked port 5175; others were taken), register the first admin at `/api/auth/register`, set `mailbox.domain` through `PUT /api/admin/settings/mailbox`, send mail with `curl -X POST 'http://localhost:<port>/cdn-cgi/handler/email?from=a@x.example&to=kerja@contoh.id' --data-binary @message.eml`. Unknown aliases go to the first admin through the catch-all. A dev server started this session may still be running.
- `request()` in `src/ui/shared.ts` invalidates every query after a write, so the pages need no manual refetch; the reading pane invalidates the mail queries once when it opens an email (opening marks it read).
- postal-mime is version 4 (`PostalMime.parse`, `from` may be an address group); mailsiap used version 2.
- Source apps: `~/Projects/mailsiap` (base) and `~/Projects/mailnest` (Telegram: `src/lib/server/telegram.ts`). mailnest's local `wrangler.toml` holds a secret value in `vars`; do not copy it.
- zsh: no word splitting of unquoted variables (a shell loop over `"a b"` pairs produced wrongly named files).
