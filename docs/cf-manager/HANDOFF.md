# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/cf-manager`, synced with `origin/main` at `4a828504a`. Latest release: 0.4.2, tag `cf-manager/v0.4.2` on `bc37a1395f`; its workflow succeeded and the catalog offers it. It has not been tried on a real Cloudflare account.
- Committed locally, not pushed: the search boxes for 0.4.3 (section 0.4.3 in `src/project/release-notes.md`). Fast typing lost most letters on every page, because the box waited for the address, and each address change first runs the shell's loader (`/api/auth/me`).
  - `SearchInput` (`cf/admin/shared.tsx`) keeps its own text and reports it after 300 ms, at once when empty. Pages have no debounce of their own any more.
  - `useParamPatch` (same file) is the only way these pages change their address: it builds on the address the router is heading for, so a search and a filter changed together do not undo each other, and a late search does not cancel a click to another page.
- Plugins:
  - `cf`: tokens (compact table + `RowActions` menu + `TokenDetailSheet` for Account ID & infrequent actions, plus passphrase-encrypted TSV bulk export & browser-side paste import), accounts (now probing optional `Account Analytics: Read` / `account_analytics`), step sync within 40 calls per alarm run, activity log (with `q` text search), overview (`accountList` across all accounts, cross-tab matched counts & suggestions, URL-synced filters, collapsible problem banner, `Record DNS` tab via `cfdns`), `AdminOnly` redirects admins to `/admin`, shared UI primitives, Command Palette search for tokens/accounts.
  - `cfdns`: record snapshot, live zone CRUD, `/admin/dns` with flat sortable table + persisted "Per akun" toggle, relevance-ranked domain search (domains above records; auto-lifts records when 0 domains match, e.g. IP search), `ZoneSheet` (active-only type tabs, copy button on record content, Tunnel badge linked to tunnel editor, shadcn `Select` in dialog), overview `Record DNS` tab, cached relevance-ranked Command Palette search.
  - `cftunnel`: tunnels (`/admin/tunnel` with `FilterToolbar`, status filter, flat/per-account toggle, real `<Link>` rows), Hostname tab (live count hook, batch check progress indicator), ingress editor (preview, version check, DNS reconciliation, shadcn `Select`, tunnel ID copy), Command Palette search for tunnels & hostnames.
  - `cfworkers`: read-only scripts, custom domains, routes, workers.dev links, GitHub repositories, `/admin/workers` with `FilterToolbar` + flat/per-account toggle, URL-synced `WorkerSheet` (`?worker=<account>/<name>`, renders registered `workerSections` such as `cfanalytics` per-Worker usage), Workers tab with live count hook, Command Palette search.
  - `cfanalytics`: account usage & Free-plan quota snapshot (`cfanalytics_usage`, synced via `registerProductSync` with 2 calls/account: GraphQL Analytics + DO namespaces), `/admin/analytics` (Akun tab sorted by peak quota share + Per Worker tab with flat/per-account toggle + `AccountUsageSheet` with live refresh), per-Worker usage section injected into `WorkerSheet`, Command Palette search.
- Project config (`src/project/config.ts`): `mcp` disabled (so the `Cloudflare` nav group sits at the top of the sidebar), `mobileNav` enabled with 4 primary tabs (`Ringkasan`, `DNS`, `Tunnel`, `Workers`), `siteLink: false`.

## Next

1. Push and release 0.4.3 when the user asks.
2. Verify against live ~20 Cloudflare accounts (including Workers repositories, cross-account search, and the DNS batch: point a test hostname with an A record to a tunnel; the batch has only been tested against the fake).
3. Phase 5 (switch over): with the user, delete the old Workers (`tunnel-manager`, `dns-manager`) and their D1 `cf-tunnel-manager-db`, then remove the import route and script (`/api/admin/cf/import`, `src/features/cf/scripts/import.mjs`, `cf-import` in `package.json`) and its tests. Ask before any deletion.
4. Ideas noted, not planned: rotate the legacy tokens (the UI marks them), Workers writes, BIND export, bulk DNS actions.

## Good to know

- `useParamPatch` reads `UNSAFE_DataRouterContext` of react-router: `useNavigation` tells the pending address a render too late. Check it when react-router gets a new major version.
- The starter's `SearchBox` (`src/ui/data-table/DataTable.tsx`) with `use-data-table.ts` has the same gap for a filter changed while a search is on its way (seen by reading, not tried in a browser); a fix belongs on `main`.
- Cloudflare's documentation says that `/dns_records/batch` runs deletes, patches, puts, posts in one database transaction and applies nothing when one fails, but that propagation is not atomic. It does not say whether a record's type may be changed in place, so the app does not rely on that (read 2026-12-30).
- A DNS action that failed is not tried again by the next save; the message tells the user to remove the hostname, save, and add it again.
- Builds permission: the token needs **Account → Workers Builds Configuration → Read** for repositories and builds (the API reference calls it "Workers CI"). The pre-filled token link includes it with the undocumented key `workers_ci` (confirmed by the user in the dashboard, 2026-11-26). Rolling (regenerating) a token keeps its permissions: add it with Edit on `dash.cloudflare.com/profile/api-tokens`, then press Sinkronkan. The Builds API needs a user-scoped token. Without the permission Cloudflare answers 403 (code 10000) on `/accounts/{id}/builds/workers/{tag}/triggers`; with it, 200 (an empty list for a Worker not connected to Builds). The probe's fallback for an account without Workers, `builds/account/limits`, is not in the documentation and was not verified.
- Read `AGENTS.project.md` for the plugin rules of this project.
- Source apps: `~/Projects/cf-tunnel-manager` and `~/Projects/cf-dns-manager` (vanilla Worker `src/index.js` + `public/app.js`). Both old apps are deployed and in use; do not touch them until phase 5.
- Tests: `fakeCloudflare()` in `src/features/cf/fake-cloudflare.ts` spies on `fetch`; it reaches code in the Worker and in the Durable Object (same isolate). `runDurableObjectAlarm(stub)` runs the alarm. Settings rows need `updated_at` and a JSON value.
- Local dev: `bun run dev`. On an empty database `/login` sends to `/setup`; local dev account is `admin` / `Password123!@#`. Without real tokens, pages can be checked by replacing `window.fetch` in the page with canned JSON (a reload or Vite HMR drops it).
- zsh: no word splitting of unquoted variables.
