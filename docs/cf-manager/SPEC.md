# cf-manager Spec

One app to manage many Cloudflare accounts: DNS, Tunnel ingress, and (read-only, first) Workers. It replaces two standalone Workers, `~/Projects/cf-dns-manager` (`dns-manager.fadlee.my.id`) and `~/Projects/cf-tunnel-manager` (`tunnel-manager.fadlee.my.id`), which share one D1 database (`cf-tunnel-manager-db`, table `accounts` with plaintext tokens). Decisions below were made with the user on 2026-11-23.

## Users

- One person: the first admin, through the starter's login. No members, no sign-up, no per-user ownership: every record belongs to the installation.
- Cloudflare Access may sit in front as an extra fence; the app never depends on it (no `Cf-Access-*` header is read).
- No public pages: `home` disabled, `/` goes to the login or the app, `noindex` everywhere.

## Plugins

| Plugin | Holds | RPC prefix | Migration prefix |
|---|---|---|---|
| `cf` | tokens, accounts, zones snapshot, the Cloudflare API client (`cfFetch` with paging and Indonesian errors), sync engine (`steps` + `alarm`), activity log, token import | `cf` | `cf_` |
| `cfdns` | DNS records snapshot, record CRUD | `cfdns` | `cfdns_` |
| `cftunnel` | tunnels and ingress snapshot, ingress editing, DNS reconciliation, hostname status check | `cftunnel` | `cftunnel_` |
| `cfworkers` | Workers scripts, custom domains, routes snapshot (read-only) | `cfworkers` | `cfworkers_` |

A new Cloudflare product is a new plugin that uses `cf`'s client and accounts; it never edits another product's plugin. `cf` owns the one `alarm` hook and calls each product plugin's sync step.

## Tokens and accounts

- Tables: `cf_tokens` (label, ciphertext, last 4 characters, verified permissions, `legacy_plaintext` flag, verified_at, status) and `cf_accounts` (Cloudflare `account_id`, name, `token_id`). One token may reach several accounts; today there are about 20 logins, so about 20 tokens.
- Tokens are encrypted with AES-GCM under a new Worker secret `CF_TOKEN_KEY` (not `SETTINGS_KEY`, so rotating settings never breaks tokens). Decrypted only inside the Durable Object, right before a Cloudflare call. The browser sees label and last 4 characters only. Backups hold ciphertext; losing `CF_TOKEN_KEY` means re-entering tokens.
- Adding a token: paste it, the server verifies it (`/user/tokens/verify`), discovers accounts (`/accounts`, then `/zones`), probes each permission, and stores them.
- Permissions asked by the pre-filled "create token" link (one link, so the 20 tokens are rotated once):
  - Account → Cloudflare Tunnel: Edit
  - Zone → DNS: Edit
  - Zone → Zone: Read
  - Account → Account Settings: Read
  - Account → Workers Scripts: Read
  - Zone → Workers Routes: Read
- A menu or action the token lacks the permission for is hidden or says "Token kurang izin: …".

## Migration from the old apps

- One-off import: `bun run cf-import` reads the old D1 (`wrangler d1 execute cf-tunnel-manager-db --remote --json`) and posts the rows to an admin route `POST /api/cf/import` (admin session). Each token is encrypted, verified, and reported (OK, expired, missing permissions). Tokens from the import carry `legacy_plaintext`; the UI marks them "pernah tersimpan plaintext, ganti token" until replaced.
- The old Workers keep running until cf-manager works; then both Workers and the D1 database are deleted (with the user), and the import script and route are removed.
- Domain: `cf-manager.fadlee.my.id`.

## Snapshot and sync

- Overview and search read a snapshot in the Durable Object: zones, DNS records (name, type, content, proxied), tunnels and ingress hostnames, Workers scripts and domains. Each account shows "terakhir disinkronkan …".
- Sync runs: on the "Sinkronkan" button (one account or all), right after a write made from the app (that account and product), and on the `alarm` (default every 6 hours, a setting; can be off). One account per step, bounded parallelism, so a sync never becomes one huge request and stays under Cloudflare's rate limit (1200 requests / 5 minutes per token).
- Editing pages (ingress, records) always read live from Cloudflare first; the snapshot is never the base of a write.
- Full paging everywhere (no 50-zone or 100-record limit).

## Navigation (`areas: 'combined'`)

- **Ringkasan**: one cross-account search, tabs Hostname Tunnel / Domain / Workers. Search covers hostnames, domains, and record content (so "what points to IP X" works). Hostname rows have a status dot (up/down, latency), "Cek" per row and "Cek semua" (bounded parallelism).
- **Akun**: tokens and their accounts, permissions, last sync, legacy marker, replace token.
- **DNS**: `/app/dns/<account>/<zone>`.
- **Tunnel**: `/app/tunnel/<account>/<tunnel>`.
- **Workers**: `/app/workers/<account>`.
- **Pengaturan**, **Backup**: the starter's.
- The account is in the URL (no global dropdown, no `x-account-id` header), so pages can be bookmarked and Back works.

## DNS (`cfdns`)

- Same as dns-manager: CRUD for A, AAAA, CNAME, TXT, MX, NS, SRV, CAA; tabs per type with counts; proxied and TTL; "Worker" badge on Worker custom domains; tunnel CNAMEs read-only with a link to the tunnel.
- Added: paging, search inside a zone, confirmation before delete, activity log.
- Deferred: BIND export/import, bulk actions, copy records between zones, adding zones.

## Tunnel (`cftunnel`)

- Same as tunnel-manager: list tunnels, edit ingress (hostname, path, service; catch-all last, default `http_status:404`), hostname input limited to active zones, auto DNS on save (toggle, default on): new hostname → proxied CNAME to `<tunnel-id>.cfargotunnel.com` (repointed if it exists elsewhere); removed hostname → CNAME deleted only if it still points to this tunnel.
- Safety:
  - The configuration's `version` is kept when the page opens; saving re-reads it and refuses if it changed ("Konfigurasi tunnel berubah di luar aplikasi, muat ulang dulu").
  - A preview before saving: routes added, changed, removed; DNS created, repointed, deleted. Saved after confirmation.
  - Locally managed tunnels (config in `cloudflared`) are read-only.
- Status check is admin-only, in the overview; no public `/isup` page.

## Workers (`cfworkers`)

- Read-only first: scripts, custom domains, routes, last deploy date. Writing comes later.

## Activity log

- Every change the app makes on Cloudflare (DNS create/update/delete, ingress save, DNS reconciliation) is logged in the Durable Object: when, account, zone or tunnel, before and after. Kept 90 days (purged by the alarm), included in backups. Lets a mistake be undone by hand.

## Tests

- Calls to `api.cloudflare.com` are mocked in workerd; no test touches a real account.
