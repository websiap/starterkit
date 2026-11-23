# cf-manager Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read [HANDOFF.md](./HANDOFF.md), then SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step.
3. Run `bun install && bun run check && bun run test` before continuing.
4. Add short notes under **Log** when a decision changes.

Rules for every step:
- Keep `check` and `test` green at the end of the step.
- No remote deploy, secret change, D1/Worker deletion, or push without asking the user.
- Starter layering: `contract.ts` → `server.ts` → `plugin.ts` RPC → thin routes. RPC names start with the plugin's name.
- Cloudflare API calls are mocked in tests.

## Steps

### 0. Preparation
- [x] Interview with the user, decisions in SPEC.md (2026-11-23).
- [x] Visual spec `spec-interactive.html` and clickable prototypes in `prototypes/` (starter theme, made-up data). Checked in Chrome: no console errors, tunnel save/conflict, DNS save, token verify flows work.
- [x] User reviews the spec and prototypes (approved as drawn, 2026-11-23).
- [x] Worktree `~/Projects/fullstack-hono-react-cf-cf-manager`, branch `usecase/cf-manager` from `main`; `bun run init-project cf-manager` (Worker `cf-manager`, class `CfManagerDb`).
- [x] `src/project/config.ts` (`appName: 'CF Manager'`, `disabled: ['notes']`, `areas: 'combined'`); `settings.overrides.ts` (site title, signup hidden); `head.tsx` (`noindex, nofollow` on every page); route `cf-manager.fadlee.my.id` (custom domain) in `wrangler.jsonc`.
- [x] Secret `CF_TOKEN_KEY` (`@generate hex32`, `@min 64`, not `ci` so `deploy` shows it for a backup): `.dev.vars.example`, `secrets.required`, `src/project/env.d.ts`.

### 1. `cf` (core)
- [x] `home` disabled; `cf` serves `/` (redirect to `/admin`), `/admin` (Ringkasan), `/app` (admin-only note), `robots.txt`; admins land on `/admin` after login.
- [x] Migration `cf_0001_core`: `cf_tokens`, `cf_accounts` (with the sync queue: `queued`), `cf_zones`, `cf_activity`.
- [x] Token encryption (AES-GCM, `CF_TOKEN_KEY`, `crypto.ts`); a stored token is opened only in the Durable Object.
- [x] Cloudflare client (`api.ts`): `cfFetch`, `cfAll` (every page), `CfError` with Indonesian messages. Test fake: `fake-cloudflare.ts` (spy on `fetch`, accounts, zones, tokens with permissions, paging, 401, 429; product plugins add routes).
- [x] Add/replace/delete a token: checked and sealed in the Worker (`tokens.ts`, `discover.ts`), stored by write RPCs; one token per account.
- [x] Sync: queue drained by the `alarm` a few accounts per run (`sync.ts`), 401 marks the token, 429 retries in 30 s, periodic run per `cf.syncHours`, activity purge after 90 days; `registerProductSync` for product plugins (none yet).
- [x] Pages: Ringkasan (counts, problems, domain table with search and account filter, "Sinkronkan semua"), Akun & token (add, replace, delete, per-account sync, permissions, legacy marker), Aktivitas (filters, paging, before/after). Checked in Chrome with mocked data, and a fake token refused by the real Cloudflare API.
- [x] Import: `POST /api/admin/cf/import` + `bun run cf-import` (`scripts/import.mjs`). The script itself has not run yet (it reads the production D1: with the user).
- [x] Tests (`cf.test.ts`, 16): token never in a response or stored in plain text, discovery and permissions, refusals, one token per account, replace rules, delete cascade, admin only, queue draining and paging, periodic run and off, zone changes, refused token and rate limit, sync API, overview, activity paging and purge, import grouping and rerun, `/` and `robots.txt`.
- [ ] Ringkasan tabs Hostname tunnel and Workers, and record search: with phases 2–4 (the Domain table is the only one now).

### 2. `cfdns`
- [x] cf sync in steps within a call budget per alarm run (`cf_0002_sync_progress`), zones upserted in place.
- [x] Snapshot of records, one sync step per zone, plus Worker custom domains (`cfdns_0001_records`); search across accounts by name and content (`/admin/dns`, command palette). Ringkasan's domain names link to the zone page.
- [x] `/admin/dns/<account>/<zone>`: live list with paging, type tabs with counts, search, Worker badge, tunnel CNAMEs read-only; zone switcher.
- [x] Create, edit, delete (with confirmation), activity log, snapshot row updated after each write (no full resync needed). MX, SRV, CAA forms.
- [x] Tests (`cfdns.test.ts`, 8): snapshot and search, rescan keeps records and a removed zone drops them, many zones over several runs within the budget, partial without DNS, live list with badges and account check, create/change/delete with log, refusals (tunnel, type change, input, Cloudflare, no DNS), MX/SRV/CAA bodies. Checked in Chrome with mocked data.
- [ ] On the deployed app: open a real zone and change a test record (needs the user).

### 3. `cftunnel`
- [x] Snapshot of tunnels and ingress (`cftunnel_0001_tunnels`, which also queues every account): a list step per account, a configuration step per tunnel. Hostname tab in Ringkasan (overview tab registry) with status check (row and "Cek semua", batches of 8, only snapshot hostnames).
- [x] `/admin/tunnel/<account>/<tunnel>`: live ingress editor, subdomain + zone of the account's active zones, path, service, order, catch-all; local tunnels and unsupported configurations read-only with the reason.
- [x] Save: preview (routes and DNS), `version` check (409 with "Muat ulang"), untouched config fields kept, DNS reconciliation (A/AAAA replaced, wildcards kept, 10 changes max), cfdns snapshot and routes snapshot updated, activity log (ingress before/after, each DNS action).
- [x] Tests (`cftunnel.test.ts`, 7): snapshot and hostnames, live read with extra fields and local tunnel, preview without writes, save body and DNS and both snapshots and log, version conflict writes nothing, refusals (outside zones, DNS permission, too many changes, local, bad input), status check. Checked in Chrome with mocked data.
- [ ] On the deployed app: edit a real tunnel (add a test hostname, then remove it) with the user.

### 4. `cfworkers` (read-only)
- [x] Snapshot of scripts, custom domains, routes (routes per zone, only with Workers Routes); Workers tab in Ringkasan; `/admin/workers` (`?account=` instead of a path per account).
- [x] Tests (`cfworkers.test.ts`, 3): domains and routes per Worker, accounts without the permission, routes skipped without Workers Routes, scripts gone from Cloudflare dropped, admin only. Checked in Chrome with mocked data.

### 5. Switch over
- [ ] Deploy (with the user), import tokens, compare with the old apps.
- [ ] Delete the old Workers and D1 (with the user); remove the import script and route.

## Log

- 2026-11-23: decisions made in an interview (SPEC.md).
- 2026-11-23: phase 3: a deploy adding a product plugin now queues every account (the DNS snapshot stayed at 0 records after phase 2's deploy until a manual sync). Overview tabs are registered by product clients.
- 2026-11-23: phase 2: the import hit the Free plan's 50 subrequests per invocation, so the sync became steps within a budget of 40 calls per alarm run, with progress per account; the parallelism setting now caps steps run at once.
- 2026-11-23: phase 1: everything moved to the admin area (`/admin/…`, `/api/admin/cf…`) so a member account can never reach a token; tokens are checked in the Worker and stored by plain write RPCs (no `steps`: a steps method must take the lock even when it fails early, and the shared lock test calls it without arguments); permissions are probed by reading.
- 2026-11-23: phase 0: `home` stays enabled until `cf` can serve `/` and `/app` (phase 1), so the app never has a 404 home in between.
- 2026-11-23: while drawing the prototypes: Aktivitas gets its own page; URLs use the Cloudflare account ID; status check runs in the Worker; sync is a queue drained a few accounts per alarm run; settings for parallelism and the auto-DNS default; ingress save is preview then PUT with the version.
