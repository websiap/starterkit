# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager` (worktree `~/Projects/fullstack-hono-react-cf-cf-manager`), from `main` at `fa3cf00`. Not pushed. Phases 0, 1, and 2 done (PLAN.md); `check`, `test` (all green), and `init-project --check` pass.
- Plugin `cf` (`src/features/cf/`): tokens sealed with `CF_TOKEN_KEY`, account discovery and permission probes, sync queue on the alarm, activity log, import route and `bun run cf-import`, pages Ringkasan (`/admin`), Akun & token (`/admin/akun`), Aktivitas (`/admin/aktivitas`). `home` and `notes` disabled.
- Plugin `cfdns` (`src/features/cfdns/`): record snapshot synced zone by zone, live zone page with CRUD, cross-account record search. The sync runs in steps within 40 calls per alarm run (Workers Free plan: 50 subrequests per invocation).
- The user deployed and imported all tokens (after the fix sending one token per request). Phase 2 is not deployed yet.

## Next

1. Deploy phase 2 (with the user) and check a real zone: list, change a test record, the activity log; the first sync after deploy fills the record snapshot over several alarm runs.
2. Phase 3 (`cftunnel`): PLAN.md, from its first step. Its sync steps: tunnels per account, then one configuration per tunnel; its DNS reconciliation writes records through Cloudflare and updates `cfdns_records` only if cfdns is enabled (or through a cfdns RPC).

## Good to know

- Read `AGENTS.project.md` for the plugin rules of this project.
- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Logic still to port: `withCatchAll`, `findZoneForHostname` (longest suffix), `upsertDnsRecord` / `removeDnsRecordIfOwned` / `reconcileDns`, the Worker custom domain lookup, the status probe (`handleIsUp`). Their D1 holds plaintext tokens: never copy values into the repo or logs.
- Both old apps are deployed and in use; do not touch them until phase 5.
- Tests: `fakeCloudflare()` in `src/features/cf/fake-cloudflare.ts` spies on `fetch`; it reaches code in the Worker and in the Durable Object (same isolate). `runDurableObjectAlarm(stub)` runs the alarm. Settings rows need `updated_at` and a JSON value.
- Local dev: `bun run dev` (port 5177 here). On an empty database `/login` sends to `/setup`; register with `POST /api/auth/register`. Without real tokens, pages can be checked by replacing `window.fetch` in the page with canned JSON (a reload or a Vite hot reload drops it).
- Browser checks with `chrome-devtools-axi` (session `cfm`): reopening the same URL does not reload; add a query (`?v=2`). `eval` takes an expression or `() => { … }`. After a `fill`, take a new snapshot before using other uids. After `stop`, run `start` and `selectpage`.
- zsh: no word splitting of unquoted variables.
