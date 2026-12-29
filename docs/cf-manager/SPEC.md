# cf-manager Spec

One app to manage many Cloudflare accounts: DNS, Tunnel ingress, and (read-only, first) Workers. It replaces two standalone Workers, `~/Projects/cf-dns-manager` (`dns-manager.fadlee.my.id`) and `~/Projects/cf-tunnel-manager` (`tunnel-manager.fadlee.my.id`), which share one D1 database (`cf-tunnel-manager-db`, table `accounts` with plaintext tokens). Decisions below were made with the user on 2026-11-23.

## Users

- One person: the first admin, through the starter's login. No members, no sign-up, no per-user ownership: every record belongs to the installation.
- Cloudflare Access may sit in front as an extra fence; the app never depends on it (no `Cf-Access-*` header is read).
- No public pages: `home` disabled, `/` redirects to `/admin` (which sends a signed-out visitor to the login), `robots.txt` disallows everything, `noindex` on every page.
- Everything lives in the admin area: pages under `/admin/…`, API under `/api/admin/cf…` (the starter makes both admin-only). The starter's users page still lets an admin create members; a member sees only a note at `/app` and can never reach a token. After login the admin lands on `/admin` (`auth.homeAfterLogin` filter of `cf`).

## Plugins

| Plugin | Holds | RPC prefix | Migration prefix |
|---|---|---|---|
| `cf` | tokens, accounts, zones snapshot, the Cloudflare API client (`cfFetch` with paging and Indonesian errors), sync queue and the `alarm`, activity log, token import | `cf` | `cf_` |
| `cfdns` | DNS records snapshot, record CRUD | `cfdns` | `cfdns_` |
| `cftunnel` | tunnels and ingress snapshot, ingress editing, DNS reconciliation, hostname status check | `cftunnel` | `cftunnel_` |
| `cfworkers` | Workers scripts, custom domains, routes snapshot (read-only) | `cfworkers` | `cfworkers_` |
| `cfanalytics` | Account usage & Free-plan quota snapshot (Workers, Durable Objects, R2, AI, Vectorize) + live refresh + per-Worker usage | `cfanalytics` | `cfanalytics_` |

A new Cloudflare product is a new plugin that uses `cf`'s client and accounts; it never edits another product's plugin. `cf` owns the one `alarm` hook and calls each product plugin's sync step, registered from its `plugin.ts` with `registerProductSync({ plugin, perm, fetch })` (`src/features/cf/sync.ts`).

## Tokens and accounts

- Tables: `cf_tokens` (label, ciphertext, iv, last 4 characters, status `ok`/`invalid`, `legacy` flag, verified_at) and `cf_accounts` (Cloudflare `account_id`, name, `token_id`, permissions, sync state, `queued`). One token may reach several accounts; today there are about 20 logins, so about 20 tokens.
- Each account belongs to one token. A new token whose accounts are all held by other tokens is refused (409, "use Ganti token there"); accounts already held are skipped and reported. Replacing a token needs a new one that reaches every account the old one holds; it clears the `legacy` mark.
- Tokens are encrypted with AES-GCM under a new Worker secret `CF_TOKEN_KEY` (not `SETTINGS_KEY`, so rotating settings never breaks tokens). A stored token is decrypted only inside the Durable Object, right before a Cloudflare call. A pasted token is checked with Cloudflare and sealed in the Worker (the request already carries it in plain text), then stored by one write RPC. The browser sees label and last 4 characters only, except during an explicit passphrase-encrypted TSV export (`POST /api/admin/cf/tokens/export`), which needs the admin's own password again (checked in the Durable Object, attempts limited like the backup's; an admin who signs in only with Google must make a password first), and where the Durable Object re-encrypts tokens under an admin-chosen passphrase (`cfm1:<salt>.<iv>.<ct>`, PBKDF2-SHA256 100k + AES-256-GCM) and logs the export in `cf_activity`. Bulk import runs in the browser by pasting TSV (either `cfm1:...` decrypted locally with the passphrase, or plaintext `Label\tToken`), validating rows with masked preview, and calling `POST /api/admin/cf/tokens` sequentially per row to stay under the 50-subrequest limit. Backups hold ciphertext; losing `CF_TOKEN_KEY` means re-entering tokens; the Backup page says so (`backupNote`).
- Adding a token: paste it; the Worker lists `/accounts` (optional) and `/zones` (required: a refusal means a bad token, 422), groups zones by account, and probes each permission per account with one small read call (DNS records, `cfd_tunnel`, `workers/scripts`, `workers/routes`). Edit rights cannot be seen without writing, so DNS and Tunnel are known to be readable; a write the token may not do fails with Cloudflare's message. Permissions are probed again at every sync.
- Permissions asked by the pre-filled "create token" link (one link, so the 20 tokens are rotated once):
  - Account → Cloudflare Tunnel: Edit
  - Zone → DNS: Edit
  - Zone → Zone: Read
  - Account → Account Settings: Read
  - Account → Workers Scripts: Read
  - Zone → Workers Routes: Read
  - Account → Workers Builds Configuration: Read (`workers_ci`, optional)
  - Account → Account Analytics: Read (`account_analytics`, optional)
- A menu or action the token lacks the permission for is hidden or says "Token kurang izin: …".

## Migration from the old apps

- One-off import: `bun run cf-import` reads the old D1 (`wrangler d1 execute cf-tunnel-manager-db --remote --json`) and posts the rows to an admin route `POST /api/admin/cf/import` (admin session; the script signs in). Rows sharing a token become one token labeled with the first row's name; each is checked, sealed, and reported (added, already present, refused). Running it again adds nothing. Tokens from the import carry `legacy_plaintext`; the UI marks them "pernah tersimpan plaintext, ganti token" until replaced.
- The old Workers keep running until cf-manager works; then both Workers and the D1 database are deleted (with the user), and the import script and route are removed.
- Domain: `cf-manager.fadlee.my.id`.

## Snapshot and sync

- Overview and search read a snapshot in the Durable Object: zones, DNS records (name, type, content, proxied), tunnels and ingress hostnames, Workers scripts and domains. Each account shows "terakhir disinkronkan …".
- Sync runs: on the "Sinkronkan" button (one account or all), right after a write made from the app (that account and product), and on the `alarm` (default every 6 hours, a setting; can be off). Accounts wait in a queue and are synced in steps: first a scan of the account (zones and permissions), then the steps of each product plugin (cfdns: one per zone, one for Worker custom domains). An alarm run makes at most `SYNC_BUDGET` (40) Cloudflare calls, because an invocation may make only 50 subrequests on the Workers Free plan (the import hit that limit); it runs up to `cf.syncParallel` steps at once, keeps each account's progress (`cf_accounts.sync_progress`), and books the next run one second later while accounts wait. A step's cost is estimated from the snapshot (zones, records), so an account that grew a lot since the last sync can overshoot once. A 401 marks the token; a 429 leaves the account queued with its progress and retries in 30 seconds. Cloudflare's rate limit (1200 requests / 5 minutes per token) stays far away.
- A product plugin's first migration ends with `QUEUE_ALL` (every account queued), and the Durable Object runs the alarm at start when accounts wait, so a deploy that adds a product fills its snapshot without waiting for the periodic run. (cfdns came before this: after its deploy the snapshot stayed empty until "Sinkronkan semua"; cftunnel's migration queues every account, which also fills DNS.)
- Each product plugin registers its steps with `cf` (`registerProductSync`); `cf` runs only the products the token has the permission for (status "sebagian" otherwise). Each step replaces its part of the snapshot (one zone's records) in one transaction, with the progress, so a failure keeps the old snapshot of that part. Zones are updated in place, never deleted and re-inserted: product snapshots reference `cf_zones` with ON DELETE CASCADE, so only a zone gone from Cloudflare takes its records with it.
- Editing pages (ingress, records) always read live from Cloudflare first; the snapshot is never the base of a write.
- Full paging everywhere (no 50-zone or 100-record limit).

## Navigation (`areas: 'combined'`)

- **Ringkasan**: one cross-account search, tabs Hostname Tunnel / Domain / Workers. Search covers hostnames, domains, and record content (so "what points to IP X" works). Hostname rows have a status dot (up/down, latency), "Cek" per row and "Cek semua" (bounded parallelism).
- **Akun**: tokens and their accounts, permissions, last sync, legacy marker, replace token.
- **DNS**: `/admin/dns`; a domain's records open in a sheet (`?zone=<zone_id>`).
- **Tunnel**: `/admin/tunnel/<account>/<tunnel>`.
- **Workers**: `/admin/workers/<account>`.
- **Aktivitas**: the activity log.
- **Pengaturan**, **Backup**: the starter's. The `cf` settings group: sync interval (off, 1, 3, 6, 12, 24 hours; default 6), accounts synced together (default 3), "Kelola DNS otomatis" checked by default in the tunnel editor.
- The account is in the URL as its Cloudflare account ID where a page has one (the tunnel pages; the DNS sheet has only `?zone=<zone_id>` and takes the account from the zone); no global dropdown, no `x-account-id` header, so pages can be bookmarked, Back works, and replacing a token keeps the URLs.

## DNS (`cfdns`)

- Same as dns-manager: CRUD for A, AAAA, CNAME, TXT, MX, NS, SRV, CAA; tabs per type with counts; proxied and TTL; "Worker" badge on Worker custom domains; tunnel CNAMEs read-only with a link to the tunnel.
- Added: paging, search inside a zone, confirmation before delete, activity log, a search through every account's records (`/admin/dns`, and the command palette), from the snapshot.
- Pages: `/admin/dns` (zones per account, record search), a sheet over it, opened by `?zone=<zone_id>` (live records; `&q=` prefills the search; the old `/admin/dns/<account_id>/<zone_id>` redirects to it). API: `/api/admin/cfdns/zones`, `/search?q=`, `/<account>/<zone>/records` (GET live, POST) and `/records/<id>` (PATCH, DELETE).
- Writes check that the zone belongs to the account and that the token can read DNS, read the record first (for the log, and to refuse a tunnel CNAME with 409 or a change of type with 422), call Cloudflare, then update the snapshot row and log before and after in one step. Cloudflare's own refusals (a CNAME clashing with an A record) come back as 422 with its message. SRV and CAA are written through `data`.
- Deferred: BIND export/import, bulk actions, copy records between zones, adding zones.

## Tunnel (`cftunnel`)

- Same as tunnel-manager: list tunnels, edit ingress (hostname, path, service; catch-all last, default `http_status:404`), hostname input limited to active zones, auto DNS on save (toggle, default on): new hostname → proxied CNAME to `<tunnel-id>.cfargotunnel.com` (repointed if it exists elsewhere); removed hostname → CNAME deleted only if it still points to this tunnel.
- Safety:
  - The configuration's `version` is kept when the page opens; saving re-reads it and refuses if it changed ("Konfigurasi tunnel berubah di luar aplikasi, muat ulang dulu").
  - A preview before saving: routes added, changed, removed; DNS created, repointed, deleted. Saved after confirmation.
  - Locally managed tunnels (config in `cloudflared`) are read-only.
- Status check is admin-only, in the overview; no public `/isup` page. It runs in the Worker (no token needed), only for hostnames in the snapshot, 8-second timeout, a few at a time.
- Saving goes through `POST …/preview` (the plan, no writes) and then `PUT` with the version; the DNS actions are computed again from the configuration read at save time, not taken from the preview.
- A save sends the whole configuration back with only `ingress` replaced: other keys (`warp-routing`, top-level `originRequest`) and each rule's own fields (`originRequest`, ...) are kept. A configuration with a hostname-less rule before the last is read-only (the editor cannot show it without dropping it).
- DNS reconciliation, compared with tunnel-manager: a new hostname whose name has A or AAAA records gets them swapped for the CNAME in one `POST …/dns_records/batch`, which Cloudflare applies whole or not at all, so a failure leaves the old records (tunnel-manager only looked at CNAMEs, so its POST failed); a wildcard keeps its own name (`*.contoh.id`, not `contoh.id`); at most 10 hostnames may gain or lose a CNAME per save (each takes up to three calls, within the 50-subrequest limit). After a failed DNS call the hostname is read again, because a lost answer may hide a change that was made: the result, the log, and the snapshot follow what Cloudflare has now. A DNS action that fails is reported and logged; the saved ingress stays. The next save does not try it again (the hostname is no longer new): remove the hostname, save, and add it again. The DNS snapshot of cfdns is updated with the records changed.
- Pages: `/admin/tunnel` (every tunnel), `/admin/tunnel/<account_id>/<tunnel_id>` (editor), and the overview's "Hostname tunnel" tab (every ingress hostname, status check in batches of 8). API under `/api/admin/cftunnel`: `tunnels`, `hostnames`, `check`, `<account>/<tunnel>` (GET live, PUT), `<account>/<tunnel>/preview`.
- Overview tabs come from product plugins' `client.ts` (`registerOverviewTab` in `src/features/cf/admin/tabs.ts`), so the core never imports a product.

## Workers (`cfworkers`)

- Read-only first: scripts, custom domains, routes, last deploy date. Writing comes later.
- Sync steps (permission Workers Scripts): scripts and custom domains per account; routes one step per zone, only with Workers Routes. Snapshot tables `cfworkers_scripts`, `cfworkers_domains`, `cfworkers_routes` (`cfworkers_0001_workers`, which queues every account).
- Pages: `/admin/workers` (cards per account, `?account=` for one, a search over name, URLs, routes, repository, and account; an account whose token cannot read Workers shows "Ganti token") and the overview's "Workers" tab. API: `GET /api/admin/cfworkers`, `GET /api/admin/cfworkers/<account>/<name>` (detail).
- The URL column shows custom domains and, when the Worker has workers.dev on, `https://<name>.<account subdomain>.workers.dev` (`cfworkers_0002_details`: the account's subdomain, and per Worker whether workers.dev is on, from one sync step per Worker).
- Repository: a seventh permission, **Workers Builds Configuration: Read** (`ci`, "Workers CI" in the API reference, probed through Workers Builds), lets the sync read each Worker's build triggers (by the Worker's tag) and keep its repository (provider, owner, name, production branch, URL) in the snapshot, so it can be searched. It is optional. The pre-filled link includes it with the key `workers_ci`, which Cloudflare does not document but the dashboard accepts (checked 2026-11-26); a token made before that needs it added by hand (edit the token, then Sinkronkan). Only Workers connected through Workers Builds have one; a Worker deployed with wrangler or GitHub Actions has none. The Builds API's response schema is not documented, so the repository is read defensively (`repo.ts`), and the detail sheet shows the raw triggers when it cannot read one.
- Detail sheet (click a Worker's name), read live: URLs, repository and the last 5 builds (status, branch, commit when Cloudflare sends one), the active deployment (when, who, through what, message, versions and their percentages), the last 5 versions, settings (compatibility date and flags, usage model, placement, observability, logpush, cron), and bindings (names and types only; secret values are never read). Each section may fail on its own and is named.

## Activity log

- Every change the app makes on Cloudflare (DNS create/update/delete, ingress save, DNS reconciliation) is logged in the Durable Object: when, account, zone or tunnel, before and after. Kept 90 days (purged by the alarm), included in backups. Lets a mistake be undone by hand.

## Visual spec and prototypes

- `spec-interactive.html` (Indonesian): the decisions, architecture, data model, flows (token, sync, ingress save), DNS rules, permissions, proposed API routes.
- `prototypes/` (starter theme, made-up data, in memory): Ringkasan, Akun & token, DNS, Tunnel (editor, preview, version conflict, local tunnel), Workers, Aktivitas, Pengaturan, Masuk. They are a reference for the look; this file wins where they differ.

## Tests

- Calls to `api.cloudflare.com` are mocked in workerd; no test touches a real account.
