# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager` (worktree `~/Projects/fullstack-hono-react-cf-cf-manager`), made from `main` at `fa3cf00` on 2026-11-23. `init-project cf-manager` ran (Worker `cf-manager`, class `CfManagerDb`). Not pushed.
- Docs only, no code: SPEC.md (decisions), PLAN.md (steps), `spec-interactive.html` (visual spec, Indonesian), `prototypes/` (clickable pages, starter theme, made-up data), `AGENTS.project.md`.
- Waiting for the user to review the spec and prototypes.

## Next

1. The user's review of `spec-interactive.html` and `prototypes/index.html`; fold changes into SPEC.md first, then the HTML.
2. PLAN.md, phase 0: `src/project/config.ts`, the `CF_TOKEN_KEY` secret, then phase 1 (`cf` core).

## Good to know

- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Useful logic to port: `withCatchAll`, `findZoneForHostname` (longest suffix), `upsertDnsRecord` / `removeDnsRecordIfOwned` / `reconcileDns`, `discoverAccountsFromToken`, the Worker custom domain lookup, the status probe (`handleIsUp`). Their D1 holds plaintext tokens: never copy values into the repo or logs.
- Both old apps are deployed and in use; do not touch them until phase 5.
- Prototypes: `prototypes/assets/theme.js` is copied from `usecase/mailbox` (the starter theme for the Tailwind CDN); `shell.js` builds the combined sidebar; `data.js` holds the made-up data (`window.CF`). Open them as `file://`; no server needed.
- Browser checks with `chrome-devtools-axi`: reopening the same URL does not reload the page; add a query (`?v=2`). `eval` needs an expression (wrap statements in an IIFE).
- zsh: no word splitting of unquoted variables.
