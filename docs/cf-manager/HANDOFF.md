# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager` (worktree `~/Projects/fullstack-hono-react-cf-cf-manager`), from `main` at `fa3cf00`. Not pushed. Phases 0–3 done (PLAN.md); `check`, `test`, and `init-project --check` pass.
- Plugins: `cf` (tokens, accounts, step sync within 40 calls per alarm run, activity log, overview with a tab registry), `cfdns` (record snapshot, live zone CRUD, cross-account search), `cftunnel` (tunnel and ingress snapshot, Hostname tab with status check, live ingress editor with preview, version check, DNS reconciliation).
- Deployed by the user up to phase 2; all tokens imported. After phase 2's deploy the DNS list showed 0 records: the snapshot fills only on a sync, and nothing queued one (fixed in phase 3: `cftunnel_0001` queues every account and the alarm runs at start). Phase 3 is not deployed yet.

## Next

1. Deploy phase 3 (with the user): the migration queues every account, so DNS records and tunnels fill over a few minutes. Check the DNS counts, the Hostname tab, and edit a real tunnel (add a test hostname, save, check its CNAME, remove it).
2. Phase 4 (`cfworkers`, read-only): its migration ends with `QUEUE_ALL`; register a sync and an overview tab like cftunnel.

## Good to know

- Read `AGENTS.project.md` for the plugin rules of this project.
- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Logic still to port: `withCatchAll`, `findZoneForHostname` (longest suffix), `upsertDnsRecord` / `removeDnsRecordIfOwned` / `reconcileDns`, the Worker custom domain lookup, the status probe (`handleIsUp`). Their D1 holds plaintext tokens: never copy values into the repo or logs.
- Both old apps are deployed and in use; do not touch them until phase 5.
- Tests: `fakeCloudflare()` in `src/features/cf/fake-cloudflare.ts` spies on `fetch`; it reaches code in the Worker and in the Durable Object (same isolate). `runDurableObjectAlarm(stub)` runs the alarm. Settings rows need `updated_at` and a JSON value.
- Local dev: `bun run dev` (port 5177 here). On an empty database `/login` sends to `/setup`; register with `POST /api/auth/register`. Without real tokens, pages can be checked by replacing `window.fetch` in the page with canned JSON (a reload or a Vite hot reload drops it).
- Browser checks with `chrome-devtools-axi` (session `cfm`): reopening the same URL does not reload; add a query (`?v=2`). `eval` takes an expression or `() => { … }`. After a `fill`, take a new snapshot before using other uids. After `stop`, run `start` and `selectpage`.
- zsh: no word splitting of unquoted variables.
