# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager` (worktree `~/Projects/fullstack-hono-react-cf-cf-manager`), made from `main` at `fa3cf00` on 2026-11-23. `init-project cf-manager` ran (Worker `cf-manager`, class `CfManagerDb`). Not pushed.
- Spec and prototypes approved by the user. Phase 0 done: `src/project/` (config, settings overrides, head with `noindex`, env with `CF_TOKEN_KEY`), the secret in `.dev.vars.example` and `secrets.required`, the custom-domain route. `check`, `test` (344 passed, 15 skipped), `init-project --check` pass. No plugin code yet.

## Next

1. PLAN.md, phase 1 (`cf` core), from its first step.

## Good to know

- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Useful logic to port: `withCatchAll`, `findZoneForHostname` (longest suffix), `upsertDnsRecord` / `removeDnsRecordIfOwned` / `reconcileDns`, `discoverAccountsFromToken`, the Worker custom domain lookup, the status probe (`handleIsUp`). Their D1 holds plaintext tokens: never copy values into the repo or logs.
- Both old apps are deployed and in use; do not touch them until phase 5.
- Prototypes: `prototypes/assets/theme.js` is copied from `usecase/mailbox` (the starter theme for the Tailwind CDN); `shell.js` builds the combined sidebar; `data.js` holds the made-up data (`window.CF`). Open them as `file://`; no server needed.
- Browser checks with `chrome-devtools-axi`: reopening the same URL does not reload the page; add a query (`?v=2`). `eval` needs an expression (wrap statements in an IIFE).
- Local dev: `bun run dev` (it picked port 5177 here); on an empty database `/login` sends to `/setup` to create the admin. `.dev.vars` (ignored) now has a generated `CF_TOKEN_KEY`.
- zsh: no word splitting of unquoted variables.
