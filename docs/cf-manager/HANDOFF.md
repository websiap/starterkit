# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager` (worktree `~/Projects/fullstack-hono-react-cf-cf-manager`), made from `main` at `fa3cf00` on 2026-11-23. `init-project cf-manager` ran (Worker `cf-manager`, class `CfManagerDb`). Not pushed.
- Only docs so far: SPEC.md (decisions from the interview), PLAN.md (steps), this file, `AGENTS.project.md`. No code.

## Next

PLAN.md, phase 0: `src/project/config.ts`, the `CF_TOKEN_KEY` secret, then phase 1 (`cf` core).

## Good to know

- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Useful logic to port: `withCatchAll`, `findZoneForHostname` (longest suffix), `upsertDnsRecord` / `removeDnsRecordIfOwned` / `reconcileDns`, `discoverAccountsFromToken`, the Worker custom domain lookup, the status probe (`handleIsUp`). Their D1 holds plaintext tokens: never copy values into the repo or logs.
- Both old apps are deployed and in use; do not touch them until phase 5.
- zsh: no word splitting of unquoted variables.
