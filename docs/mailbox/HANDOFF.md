# Mailbox Handoff

Rewrite this file at the end of every session.

## Where the work stands

- `main` has the `email` hook (`ad9dce2`), **not pushed**; `bun run check-branches` not run by the agent. Until `main` is pushed, `init-project --check` (and so `sync-main`) on this branch fails with the hook's files as core edits; `bun scripts/init-project.mjs --check --base main` passes.
- `usecase/mailbox` lives in the worktree `~/Projects/fullstack-hono-react-cf-mailbox`, not pushed. Done: project names, SPEC/PLAN/visual spec/prototypes, project scaffolding, and the start of phase 1 (migration, settings, the `email` hook, its tests). `check`, `test` (368), and `build` pass.

## Next

PLAN.md phase 1: the mail API (list, details, flags, delete, counts, body with CSP, raw, attachments), ownership tests (member 404, admin reaches all, read state stays the owner's), then the `/app/mail` and `/app/aliases` pages. Disable `home` and serve `/`, `/app`, `/admin` from the mailbox plugin when the pages exist. Open question 3 (temporary refusal) is researched in phase 1.

## Good to know

- Spec: `docs/mailbox/SPEC.md` is canonical; `spec-interactive.html` is its visual version (Indonesian): change both together. `prototypes/` holds static pages; open them through a local server (`python3 -m http.server` in `docs/mailbox`).
- Tests wipe the database after each test but not the R2 bucket, and user ids restart at 1: a test that looks at R2 by prefix empties the bucket itself (`ingest.test.ts`).
- postal-mime is version 4 (`PostalMime.parse`, `from` may be an address group); mailsiap used version 2.
- Source apps: `~/Projects/mailsiap` (base: `packages/app/src/email.ts`, `db.ts`, `lib/sanitize.ts`, `routes/emails.ts` for the body CSP and cid inlining, `web/src/App.tsx`) and `~/Projects/mailnest` (Telegram: `src/lib/server/telegram.ts`).
- mailnest's local `wrangler.toml` holds a secret value in `vars`; do not copy it.
