# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager` (worktree `~/Projects/fullstack-hono-react-cf-cf-manager`), from `main` at `fa3cf00`. Not pushed. Phases 0–4 done (PLAN.md); `check`, `test`, and `init-project --check` pass.
- Plugins: `cf` (tokens, accounts, step sync within 40 calls per alarm run, activity log, overview with a tab registry), `cfdns` (record snapshot, live zone CRUD, cross-account search), `cftunnel` (tunnels, Hostname tab with status check, ingress editor with preview, version check, DNS reconciliation), `cfworkers` (read-only: scripts, custom domains, routes, workers.dev links, GitHub repositories, a detail sheet with deployment, versions, settings, bindings, cron, and builds; Workers tab).
- Deployed and checked by the user up to phase 3 (a real tunnel edit worked). Phase 4 and the cfworkers commits up to `9d26574` (repositories, detail sheet, account ID, Builds permission name) were deployed by the user; the handoff commit `5ee9462` is docs only. Last code commit: `9d26574` (full account ID with a copy button; the Builds permission is named "Workers Builds Configuration", as in the dashboard).

## Next

1. Phase 4 is deployed. With the user, check the Workers page and tab against the Cloudflare dashboard (not confirmed yet), including repositories (the user's token now has Workers Builds Configuration: Read and repositories show).
2. Phase 5 (switch over): with the user, delete the old Workers (`tunnel-manager`, `dns-manager`) and their D1 `cf-tunnel-manager-db`, then remove the import route and script (`/api/admin/cf/import`, `src/features/cf/scripts/import.mjs`, `cf-import` in package.json) and its tests. Ask before any deletion.
3. Ideas noted, not planned: rotate the legacy tokens (the UI marks them), Workers writes, BIND export, bulk DNS actions.

## Good to know

- Builds permission: the token needs **Account → Workers Builds Configuration → Read** for repositories and builds (the API reference calls it "Workers CI"). The pre-filled token link includes it with the undocumented key `workers_ci` (confirmed by the user in the dashboard, 2026-11-26). Rolling (regenerating) a token keeps its permissions: add it with Edit on `dash.cloudflare.com/profile/api-tokens`, then press Sinkronkan. The Builds API needs a user-scoped token. Without the permission Cloudflare answers 403 (code 10000) on `/accounts/{id}/builds/workers/{tag}/triggers`; with it, 200 (an empty list for a Worker not connected to Builds). The probe's fallback for an account without Workers, `builds/account/limits`, is not in the documentation and was not verified.

- Read `AGENTS.project.md` for the plugin rules of this project.
- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Logic still to port: `withCatchAll`, `findZoneForHostname` (longest suffix), `upsertDnsRecord` / `removeDnsRecordIfOwned` / `reconcileDns`, the Worker custom domain lookup, the status probe (`handleIsUp`). Their D1 holds plaintext tokens: never copy values into the repo or logs.
- Both old apps are deployed and in use; do not touch them until phase 5.
- Tests: `fakeCloudflare()` in `src/features/cf/fake-cloudflare.ts` spies on `fetch`; it reaches code in the Worker and in the Durable Object (same isolate). `runDurableObjectAlarm(stub)` runs the alarm. Settings rows need `updated_at` and a JSON value.
- Local dev: `bun run dev` (port 5177 here). On an empty database `/login` sends to `/setup`; register with `POST /api/auth/register`. Without real tokens, pages can be checked by replacing `window.fetch` in the page with canned JSON (a reload or a Vite hot reload drops it).
- Browser checks with `chrome-devtools-axi` (session `cfm`): reopening the same URL does not reload; add a query (`?v=2`). `eval` takes an expression or `() => { … }`. After a `fill`, take a new snapshot before using other uids. After `stop`, run `start` and `selectpage`.
- zsh: no word splitting of unquoted variables.
