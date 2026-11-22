# Mailbox Handoff

Rewrite this file at the end of every session.

## Where the work stands

- `main` has the `email` hook (`ad9dce2`), **not pushed**. `bun run check-branches` has not been run yet. Until `main` is pushed, `init-project --check` and `sync-main` on this branch see the hook's files as core edits.
- `usecase/mailbox` is created from that commit, in the worktree `~/Projects/fullstack-hono-react-cf-mailbox` (`bun install` not run there yet), **not committed yet**: `bun run init-project mailbox` (wrangler.jsonc, package.json, src/durable-objects.ts) and the docs under `docs/mailbox/`.
- No code of the mailbox plugin yet. The user asked for the spec and plan first.
- `docs/mailbox/spec-interactive.html` is the visual version of SPEC.md (Indonesian, diagrams); SPEC.md stays canonical, so change both together. `docs/mailbox/prototypes/` holds static pages (Tailwind CDN, `assets/theme.js` copied from usecase/donations, which equals the starter theme). Open them through a local server (`python3 -m http.server` in `docs/mailbox`); they were checked in Chrome with no console errors.

## Next

PLAN.md phase 0: the user reviews SPEC.md and answers its open questions. Then the project scaffolding, then phase 1.

## Good to know

- Source apps: `~/Projects/mailsiap` (base: `packages/app/src/email.ts`, `db.ts`, `lib/sanitize.ts`, `web/src/App.tsx`, test fixture `test/fixtures/basic.eml`) and `~/Projects/mailnest` (Telegram: `src/lib/server/telegram.ts`).
- mailnest's local `wrangler.toml` holds a secret value in `vars`; do not copy it.
