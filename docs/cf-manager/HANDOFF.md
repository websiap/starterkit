# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager` (worktree `~/Projects/fullstack-hono-react-cf-cf-manager`), from `main` at `fa3cf00`. Not pushed. Phases 0 and 1 done (PLAN.md); `check`, `test` (all green), and `init-project --check` pass.
- Plugin `cf` (`src/features/cf/`): tokens sealed with `CF_TOKEN_KEY`, account discovery and permission probes, sync queue on the alarm, activity log, import route and `bun run cf-import`, pages Ringkasan (`/admin`), Akun & token (`/admin/akun`), Aktivitas (`/admin/aktivitas`). `home` and `notes` disabled.
- Not done yet: running `bun run cf-import` against the old D1 (needs the user), deploying.

## Next

1. Phase 2 (`cfdns`): PLAN.md, from its first step. It registers its sync with `registerProductSync` and adds its tab to Ringkasan.
2. When the user agrees: deploy, then `bun run cf-import` (reads the production D1 through wrangler).

## Good to know

- Read `AGENTS.project.md` for the plugin rules of this project.
- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Logic still to port: `withCatchAll`, `findZoneForHostname` (longest suffix), `upsertDnsRecord` / `removeDnsRecordIfOwned` / `reconcileDns`, the Worker custom domain lookup, the status probe (`handleIsUp`). Their D1 holds plaintext tokens: never copy values into the repo or logs.
- Both old apps are deployed and in use; do not touch them until phase 5.
- Tests: `fakeCloudflare()` in `src/features/cf/fake-cloudflare.ts` spies on `fetch`; it reaches code in the Worker and in the Durable Object (same isolate). `runDurableObjectAlarm(stub)` runs the alarm. Settings rows need `updated_at` and a JSON value.
- Local dev: `bun run dev` (port 5177 here). On an empty database `/login` sends to `/setup`; register with `POST /api/auth/register`. Without real tokens, pages can be checked by replacing `window.fetch` in the page with canned JSON (a reload or a Vite hot reload drops it).
- Browser checks with `chrome-devtools-axi` (session `cfm`): reopening the same URL does not reload; add a query (`?v=2`). `eval` takes an expression or `() => { … }`. After a `fill`, take a new snapshot before using other uids. After `stop`, run `start` and `selectpage`.
- zsh: no word splitting of unquoted variables.
