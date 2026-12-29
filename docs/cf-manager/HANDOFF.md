# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager`, synced with `origin/main` at `4a828504a`, latest tag `cf-manager/v0.4.1` (`641fae088`). Committed locally, not pushed: the fixes for 0.4.2, all found in 0.4.1.
  - Pointing a hostname with A/AAAA records to a tunnel swaps them for the CNAME in one `/dns_records/batch` call (`applyDns` in `cftunnel/live.ts`); after any failed DNS call the hostname is read again and the result, log, and snapshot follow it (`afterFailure`).
  - The token export asks for the admin's password (`confirmPassword` in `cf/server.ts`, attempt key `cf-export:<id>`); an admin without a password (Google only) is refused with the way to make one.
  - The Backup page says that the tokens need `CF_TOKEN_KEY` (`cf/admin/BackupNote.tsx`, the starter's `backupNote` slot).
  - `src/project/release-notes.md` has the section 0.4.2; the starter's release scripts refuse a release without one.
- Plugins:
  - `cf`: tokens (compact table + `RowActions` menu + `TokenDetailSheet` for Account ID & infrequent actions, plus passphrase-encrypted TSV bulk export & browser-side paste import), accounts (now probing optional `Account Analytics: Read` / `account_analytics`), step sync within 40 calls per alarm run, activity log (with `q` text search), overview (`accountList` across all accounts, cross-tab matched counts & suggestions, URL-synced filters, collapsible problem banner, `Record DNS` tab via `cfdns`), `AdminOnly` redirects admins to `/admin`, shared UI primitives, Command Palette search for tokens/accounts.
  - `cfdns`: record snapshot, live zone CRUD, `/admin/dns` with flat sortable table + persisted "Per akun" toggle, relevance-ranked domain search (domains above records; auto-lifts records when 0 domains match, e.g. IP search), `ZoneSheet` (active-only type tabs, copy button on record content, Tunnel badge linked to tunnel editor, shadcn `Select` in dialog), overview `Record DNS` tab, cached relevance-ranked Command Palette search.
  - `cftunnel`: tunnels (`/admin/tunnel` with `FilterToolbar`, status filter, flat/per-account toggle, real `<Link>` rows), Hostname tab (live count hook, batch check progress indicator), ingress editor (preview, version check, DNS reconciliation, shadcn `Select`, tunnel ID copy), Command Palette search for tunnels & hostnames.
  - `cfworkers`: read-only scripts, custom domains, routes, workers.dev links, GitHub repositories, `/admin/workers` with `FilterToolbar` + flat/per-account toggle, URL-synced `WorkerSheet` (`?worker=<account>/<name>`, renders registered `workerSections` such as `cfanalytics` per-Worker usage), Workers tab with live count hook, Command Palette search.
  - `cfanalytics`: account usage & Free-plan quota snapshot (`cfanalytics_usage`, synced via `registerProductSync` with 2 calls/account: GraphQL Analytics + DO namespaces), `/admin/analytics` (Akun tab sorted by peak quota share + Per Worker tab with flat/per-account toggle + `AccountUsageSheet` with live refresh), per-Worker usage section injected into `WorkerSheet`, Command Palette search.
- Project config (`src/project/config.ts`): `mcp` disabled (so the `Cloudflare` nav group sits at the top of the sidebar), `mobileNav` enabled with 4 primary tabs (`Ringkasan`, `DNS`, `Tunnel`, `Workers`), `siteLink: false`.

## Next

1. Push and release 0.4.2 when the user asks. It brings three new tables from the starter, so its notes ask for a backup first.
2. Verify against live ~20 Cloudflare accounts (including Workers repositories, cross-account search, and the DNS batch: point a test hostname with an A record to a tunnel; the batch has only been tested against the fake).
3. Phase 5 (switch over): with the user, delete the old Workers (`tunnel-manager`, `dns-manager`) and their D1 `cf-tunnel-manager-db`, then remove the import route and script (`/api/admin/cf/import`, `src/features/cf/scripts/import.mjs`, `cf-import` in `package.json`) and its tests. Ask before any deletion.
4. Ideas noted, not planned: rotate the legacy tokens (the UI marks them), Workers writes, BIND export, bulk DNS actions.

## Good to know

- Cloudflare's documentation says that `/dns_records/batch` runs deletes, patches, puts, posts in one database transaction and applies nothing when one fails, but that propagation is not atomic. It does not say whether a record's type may be changed in place, so the app does not rely on that (read 2026-12-30).
- A DNS action that failed is not tried again by the next save; the message tells the user to remove the hostname, save, and add it again.
- Builds permission: the token needs **Account → Workers Builds Configuration → Read** for repositories and builds (the API reference calls it "Workers CI"). The pre-filled token link includes it with the undocumented key `workers_ci` (confirmed by the user in the dashboard, 2026-11-26). Rolling (regenerating) a token keeps its permissions: add it with Edit on `dash.cloudflare.com/profile/api-tokens`, then press Sinkronkan. The Builds API needs a user-scoped token. Without the permission Cloudflare answers 403 (code 10000) on `/accounts/{id}/builds/workers/{tag}/triggers`; with it, 200 (an empty list for a Worker not connected to Builds). The probe's fallback for an account without Workers, `builds/account/limits`, is not in the documentation and was not verified.
- Read `AGENTS.project.md` for the plugin rules of this project.
- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Both old apps are deployed and in use; do not touch them until phase 5.
- Tests: `fakeCloudflare()` in `src/features/cf/fake-cloudflare.ts` spies on `fetch`; it reaches code in the Worker and in the Durable Object (same isolate). `runDurableObjectAlarm(stub)` runs the alarm. Settings rows need `updated_at` and a JSON value.
- Local dev: `bun run dev`. On an empty database `/login` sends to `/setup`; local dev account is `admin` / `Password123!@#`. Without real tokens, pages can be checked by replacing `window.fetch` in the page with canned JSON (a reload or Vite HMR drops it).
- zsh: no word splitting of unquoted variables.
