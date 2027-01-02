# cf-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Date: 2027-01-02. Branch `usecase/cf-manager` (based on `033e843aef`, synced with `origin/main` at `3487f6d542`). Latest released tag: `cf-manager/v0.4.4`.
- Release `0.4.5` is prepared locally (not tagged or pushed yet):
  - Made every table across all `cf*` plugins readable at 360 px without horizontal scrolling by rendering responsive cards (`sm:hidden`) while keeping the desktop `<Table>`/`<table>` views unchanged (`hidden sm:block`). All actions remain reachable in mobile cards, and long unbreakable values wrap cleanly (`break-all` / `min-w-0`).
  - Also fixed `SheetFooter` button wrapping inside `ImportTokensSheet` (`src/features/cf/admin/TokenTransfer.tsx`) so preview/run actions fit within 360 px without horizontal overflow.
  - Updated files: `src/features/cf/admin/Overview.tsx`, `src/features/cf/admin/Accounts.tsx`, `src/features/cf/admin/TokenTransfer.tsx`, `src/features/cfdns/admin/DnsIndex.tsx`, `src/features/cfdns/admin/RecordDnsTab.tsx`, `src/features/cfdns/admin/ZoneSheet.tsx`, `src/features/cftunnel/admin/TunnelIndex.tsx`, `src/features/cftunnel/admin/HostnamesTab.tsx`, `src/features/cftunnel/admin/TunnelEditor.tsx`, `src/features/cfworkers/admin/WorkerTable.tsx`, `src/features/cfanalytics/admin/AnalyticsIndex.tsx`, `src/features/cfanalytics/admin/UsageView.tsx`, and `src/project/release-notes.md` (`## 0.4.5`).
  - Verification: `bun run init-project --check` OK; `bun run check` OK; `bun run test --maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` passed (81 passed, 1 skipped; 723 passed, 30 skipped). Playwright screenshots with fake intercepted API responses and long sample values passed 28/28 (14 views at 360 px and 1280 px) with zero overflow at 360 px. Screenshots saved under `~/.cache/websiap-tables-cf-manager`.
- Plugins:
  - `cf`: tokens (compact table + mobile cards + `RowActions` menu + `TokenDetailSheet`, passphrase-encrypted TSV bulk export & browser-side paste import), accounts (probing optional `Account Analytics: Read`), step sync within 40 calls per alarm run, activity log (with `q` text search), overview (`accountList` across all accounts, cross-tab matched counts & suggestions, URL-synced filters, collapsible problem banner, `Record DNS` tab via `cfdns`), `AdminOnly`, shared UI primitives, Command Palette search.
  - `cfdns`: record snapshot, live zone CRUD, `/admin/dns` with flat sortable table + persisted "Per akun" toggle + mobile cards, relevance-ranked domain search, `ZoneSheet` with mobile cards, overview `Record DNS` tab with mobile cards, Command Palette search.
  - `cftunnel`: tunnels (`/admin/tunnel` with `FilterToolbar`, status filter, flat/per-account toggle, real `<Link>` rows, mobile cards), Hostname tab with mobile cards, ingress editor with mobile card layout, Command Palette search.
  - `cfworkers`: read-only scripts, custom domains, routes, workers.dev links, GitHub repositories, `/admin/workers` with `FilterToolbar` + flat/per-account toggle + mobile cards (`WorkerTable`), URL-synced `WorkerSheet` (`?worker=<account>/<name>`), Command Palette search.
  - `cfanalytics`: account usage & Free-plan quota snapshot (`cfanalytics_usage`), `/admin/analytics` (Akun tab + Per Worker tab with mobile cards + `AccountUsageSheet` with mobile cards for Workers, R2 buckets, and Vectorize indexes), per-Worker usage section in `WorkerSheet`, Command Palette search.
- Project config (`src/project/config.ts`): `mcp` disabled, `mobileNav` enabled with 4 primary tabs (`Ringkasan`, `DNS`, `Tunnel`, `Workers`), `siteLink: false`.

## Next

1. Verify against live ~20 Cloudflare accounts (including Workers repositories, cross-account search, and the DNS batch: point a test hostname with an A record to a tunnel; the batch has only been tested against the fake).
2. Phase 5 (switch over): with the user, delete the old Workers (`tunnel-manager`, `dns-manager`) and their D1 `cf-tunnel-manager-db`, then remove the import route and script (`/api/admin/cf/import`, `src/features/cf/scripts/import.mjs`, `cf-import` in `package.json`) and its tests. Ask before any deletion.
3. Ideas noted, not planned: rotate the legacy tokens (the UI marks them), Workers writes, BIND export, bulk DNS actions.

## Good to know

- `useParamPatch` reads `UNSAFE_DataRouterContext` of react-router: `useNavigation` tells the pending address a render too late. Check it when react-router gets a new major version.
- The starter's `DataTable` (`src/ui/data-table/DataTable.tsx`, `use-data-table.ts`) now queues overlapping search/filter URL updates and resets the search box on "Atur ulang" (merged from `main`).
- All `cf*` plugin tables are custom `<Table>` / `<table>` (not `DataTable`), using `sm:hidden` mobile cards paired with `hidden sm:block` desktop tables.
- Local dev: `bun run dev`. Local dev account is `admin` / `Password123!@#`. Without real tokens, pages can be checked by intercepting `/api/admin/cf*` responses in Playwright.
- Read `AGENTS.project.md` for the plugin rules of this project.
- Tests: `fakeCloudflare()` in `src/features/cf/fake-cloudflare.ts` spies on `fetch`; it reaches code in the Worker and in the Durable Object (same isolate). `runDurableObjectAlarm(stub)` runs the alarm. Settings rows need `updated_at` and a JSON value.
