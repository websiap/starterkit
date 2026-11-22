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
- [ ] Serve `/` (to the login or the app) and `/app` (Ringkasan) from `cf`: disable `home` or `replace` its paths; `robots.txt.tsx` (`Disallow: /`).
- [ ] Migration `cf_0001_core`: `cf_tokens`, `cf_accounts`, `cf_zones`, `cf_sync_runs`, `cf_activity`.
- [ ] Token encryption (AES-GCM, `CF_TOKEN_KEY`); token never leaves the Durable Object.
- [ ] Cloudflare client: `cfFetch` with paging, Indonesian errors, rate-limit aware; fetch mock helper for tests.
- [ ] Add/replace/delete a token: verify, discover accounts, probe permissions.
- [ ] Sync engine: per account steps (`steps(...)`), "Sinkronkan" buttons, `alarm` every N hours (setting), activity purge after 90 days. Product plugins register their sync step.
- [ ] Pages: Akun (tokens, accounts, permissions, last sync, legacy marker), Ringkasan shell with tabs.
- [ ] Import: `POST /api/cf/import` + `bun run cf-import` from the old D1; `legacy_plaintext` marker.
- [ ] Tests: encryption round trip, token never in a response, discovery, permission probe, sync paging, alarm, import.

### 2. `cfdns`
- [ ] Snapshot of records; Domain tab in Ringkasan (search by name and content).
- [ ] `/app/dns/<account>/<zone>`: live list with paging, type tabs, search, Worker badge, tunnel CNAMEs read-only.
- [ ] Create, edit, delete (with confirmation), activity log, sync after write.
- [ ] Tests.

### 3. `cftunnel`
- [ ] Snapshot of tunnels and ingress; Hostname Tunnel tab with status check (row and "Cek semua").
- [ ] `/app/tunnel/<account>/<tunnel>`: live ingress editor, zone-limited hostname input, catch-all, locally managed tunnels read-only.
- [ ] Save: `version` check, preview (routes and DNS), DNS reconciliation, activity log, sync after write.
- [ ] Tests (version conflict, reconciliation only deletes CNAMEs pointing to this tunnel).

### 4. `cfworkers` (read-only)
- [ ] Snapshot of scripts, custom domains, routes; Workers tab; `/app/workers/<account>`.
- [ ] Tests.

### 5. Switch over
- [ ] Deploy (with the user), import tokens, compare with the old apps.
- [ ] Delete the old Workers and D1 (with the user); remove the import script and route.

## Log

- 2026-11-23: decisions made in an interview (SPEC.md).
- 2026-11-23: phase 0: `home` stays enabled until `cf` can serve `/` and `/app` (phase 1), so the app never has a 404 home in between.
- 2026-11-23: while drawing the prototypes: Aktivitas gets its own page; URLs use the Cloudflare account ID; status check runs in the Worker; sync is a queue drained a few accounts per alarm run; settings for parallelism and the auto-DNS default; ingress save is preview then PUT with the version.
