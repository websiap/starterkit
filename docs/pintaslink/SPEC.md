# PintasLink spec

A self-hosted link shortener with QR codes and analytics, modelled on three parts of Bitly: Links, QR Codes, Analytics. The contract for what is built; the order of work is in [PLAN.md](PLAN.md).

## 1. Product

- A personal tool: one owner, one Worker, the owner's own short domain. Only the short links are public. It is not a public service. The web installer lists it, so each installation is again one owner with their own Worker.
- What it offers over hosted shorteners: no quota set by the app, destinations that can change after a link is shared or a QR is printed, and data the owner holds.
- Names: app `PintasLink`, Worker `pintaslink`, Durable Object class `PintaslinkDb`, plugin `pintaslink`.

### Out of scope for v1

Public or multi-tenant service, teams and link ownership, a public guide, Bitly's Pages and Campaigns, several short domains with separate links, link passwords and expiry, CSV import and export, UTM builder, a logo inside the QR, printed QR batches, period comparison, API keys (MCP tools are the last phase).

## 2. Words

| Term | UI label | Meaning |
|---|---|---|
| link | Link | a code, a destination, and their settings |
| code | Kode | the path after the domain: `/promo` |
| click | Klik | a counted visit from the plain link |
| scan | Scan QR | a counted visit whose address carries the QR marker |
| visit | Kunjungan | clicks + scans |
| daily visitors | Pengunjung harian | distinct visitors of one link on one day, summed over the days shown |

## 3. Accounts and access

- One owner, who signs in as the starter's admin. Public signup is closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count. An admin can still add an account on `/admin/users`.
- `areas: 'combined'`: one app, with the starter's management pages in the same sidebar. The sidebar shows them, Pengguna included, to admins only.
- Links belong to the installation, not to an account: no owner column, no ownership checks, no per-member views. Any signed-in account would see everything. If other people ever need separate links, that is a new migration and a new section here.

## 4. Links

### Code

- Automatic: 6 characters from `23456789abcdefghjkmnpqrstuvwxyz` (no `0 1 i l o`; 31⁶ ≈ 887 million), from `crypto.getRandomValues` without modulo bias, retried on collision.
- Custom: 3–50 characters, `^[a-z0-9]+(?:[-_][a-z0-9]+)*$`. Input is trimmed and lowercased; lookups lowercase too, so `/Promo` and `/promo` are the same link.
- Reserved words are refused with a clear message: the first path segment of every route the Worker serves (`login`, `setup`, `signup`, `password`, `recover`, `app`, `admin`, `api`, `mcp`, `oauth`, `assets`, ...). A test compares the list with the registered routes, so a new starter page cannot be hidden unnoticed.
- The code cannot change after creation; the destination can.

### Destination

- `http:` or `https:` only, at most 2,048 characters, no username or password in the URL. An input without a scheme gets `https://`.
- A destination on the app's own short domain is refused (redirect loops).
- The Worker never fetches the destination (no title scraping in v1: it would be a server-side request to any address a user types). The title defaults to the destination's host and can be edited.

### States

| State | UI | Visitor gets |
|---|---|---|
| `active` | Aktif | 302 to the destination |
| `archived` | Arsip | 302 too; only hidden from the default list |
| `off` | Nonaktif | a 410 page, "Link ini tidak aktif" |
| deleted | not listed | 410 |

Deleting asks for confirmation, removes the statistics, the title, tags and destination, and keeps the code as a tombstone, so a code that may be printed somewhere never leads to somebody else's page. Archiving is the suggested action.

### List and form

- `/app` has a one-field form, the last 30 days, and the latest links.
- `/app/links`: search (code, title, destination), filters (state, tag, created date), sort by created date or visits, server-side pages. Row actions: copy, QR, statistics, edit, archive, delete.
- Create asks for the destination first; code, title and tags are optional. After saving, the short link is shown with "Salin" and "Lihat QR".
- Tags: up to 10 per link, 1–30 characters each, kept as rows of the link, not a separate managed list.

## 5. Redirect

Served by `src/features/pintaslink/routes/public/[code].tsx`, at `/:code`.

1. A path that is not a valid code, is reserved, or is unknown calls `next()`. **This is required**: plugin routes are registered before the starter's `/login`, `/app` and `/admin` (`src/index.tsx`), so without it this route hides them. Unknown codes end at the normal 404 page.
2. `pintaslinkResolve(code)` (a `read`, so a running backup never delays a redirect).
3. Answer `302` with `Cache-Control: no-store`. Never 301 or 308: browsers keep those, which would lose later visits and ignore a changed destination.
4. Record the visit through `waitUntil`. A failure to record is logged and never changes the redirect.

The query string of the short link is not passed to the destination.

Checked on 2026-12-13 with a temporary plugin under Vitest: `GET` and `HEAD /abc` redirect; `/login`, `/setup`, `/app`, `/admin` and unknown codes behave as before. A fallback (`[...path].tsx`) was rejected because the starter asks it only for `GET`, so `HEAD` would answer 404.

### What is counted

Counted: `GET` requests to an active or archived link. Not counted: `HEAD`, prefetches (`Sec-Purpose`, `Purpose` or `X-Purpose`), an empty user agent, and known bots and link previews (WhatsApp, facebookexternalhit, TelegramBot, Twitterbot, Slackbot, Discordbot, LinkedInBot, Googlebot, bingbot, and generic `bot|crawler|spider|preview`). They are still redirected. In-app browsers (Instagram, Facebook, TikTok) are people and are counted; tests keep real examples of both kinds.

## 6. QR codes

- Every link has one QR; there is no separate record to create. It holds `https://<domain>/<code>?q`; the bare `q` marks a scan. Someone can type the marker by hand; that error is accepted.
- Because the QR holds the short link, changing the destination never needs a reprint. Changing the short domain does, and the setting says so.
- Style per link: foreground, background, quiet zone (at least 4 modules, with a warning below), error correction (M by default). Saving refuses a foreground that is not darker than the background with a contrast of at least 4.5:1.
- Download SVG and PNG (512, 1024, 2048 px). Use `uqr`, as `usecase/event` and `usecase/qris-bridge` do. Copy the approach of qris-bridge's `src/features/gb/qr-png.ts`, which writes PNG bytes itself because some privacy browsers alter canvas pixels; it runs in the browser here, with colours added.
- `/app/qr`: a grid of QR previews with title, code and scan count, the same search and filters as Links, and the style editor.

## 7. Analytics

- `/app/analytics` (all links) and `/app/links/:id` (one link): visits per day split into clicks and scans, totals, daily visitors, and top links (overview only); then breakdowns by country, city, device, browser and referrer.
- Ranges: 7, 30 (default) and 90 days, or chosen dates, at most 366 days.
- Country and city come from Cloudflare's `request.cf`; city is approximate and the UI says so. Missing values show as "Tidak diketahui". The referrer is stored as a host only; none shows as "Langsung / tidak diketahui" (most apps send none).
- Days follow the setting `pintaslink.timezone`, computed when the visit is recorded. Changing it affects later visits only.
- Each breakdown keeps the top 50 values per link and day; the rest are summed as "Lainnya".

### Privacy

- The IP address and the full user agent are never stored. The Worker derives device and browser, and a visitor hash: the first 16 hex characters of `HMAC-SHA256(AUTH_PEPPER, "pintaslink:visitor" | day | link id | IP | user agent)`.
- The hash changes every day and per link, so a person cannot be followed across days or links. Someone holding both the database and `AUTH_PEPPER` could still test guesses: it is pseudonymous, not anonymous.
- Visitors are distinct per link and day. The UI says "Pengunjung harian" and never claims unique people over a month.

## 8. Data

All tables and migrations start with `pintaslink_`.

| Table | Columns | Notes |
|---|---|---|
| `pintaslink_links` | `id`, `code` unique, `destination`, `title`, `state`, `qr_style` JSON, `created_at`, `updated_at`, `deleted_at` | a tombstone keeps `id`, `code`, dates |
| `pintaslink_tags` | `link_id`, `tag`, primary key of both | `WITHOUT ROWID` |
| `pintaslink_visits` | `id`, `link_id`, `at`, `day`, `qr`, `visitor`, `country`, `city`, `device`, `browser`, `referrer` | raw; short-lived; **no secondary index** |
| `pintaslink_daily` | `link_id`, `day`, `clicks`, `scans`, `visitors` | key (`link_id`, `day`), `WITHOUT ROWID`; clicks and scans live, visitors set by the rollup |
| `pintaslink_breakdown` | `link_id`, `day`, `dimension`, `value`, `visits` | key of the first four, `WITHOUT ROWID` |
| `pintaslink_rollup` | one row: last day rolled up, last visit `id` covered | |

- Recording a visit writes one `pintaslink_visits` row and updates one `pintaslink_daily` row, in one transaction.
- The plugin's `alarm` runs at 00:05 in the zone of the settings. It rolls up each finished day into `visitors` and `pintaslink_breakdown`, moves the watermark in the same transaction (running twice changes nothing), then deletes raw visits more than 7 days old. Recording schedules the alarm when none is set, so a restored database recovers by itself.
- A read combines rolled-up days with the raw visits after the watermark, so a late alarm never makes a chart wrong.
- The day is worked out in the Durable Object when the visit is written, and never falls before the latest visit's day or a closed day (the time zone moved west), so a closed day never changes.
- Visit ids are worked out by the code, past the last one rolled up: SQLite would start again at 1 after old visits are deleted, and `AUTOINCREMENT` writes a row of its own on every insert.
- Backups include every table; raw visits hold no IP.

## 9. Capacity

Cloudflare's published limits, read 2026-12-13: Free allows 100,000 Durable Object rows written, 100,000 Durable Object requests and 100,000 Worker requests per day, and 1 GB per object. Paid includes 50 million rows written a month and 10 GB per object. One object has a soft limit of 1,000 requests per second. ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [limits](https://developers.cloudflare.com/durable-objects/platform/limits/))

| Per counted visit | Cost |
|---|---|
| Rows written now | 2 (raw + daily), measured locally with `rowsWritten` |
| Rows written later | 1 (deleting the raw row) + 0 to 5 breakdown rows |
| Durable Object requests | 3: the starter's `publicSettings` for every page, resolve, record |

So the Free plan carries an estimated **12,000 visits a day at worst** (many links with one visit each: 8 rows a visit) and at most about 33,000 (few busy links). Past a daily limit further operations on the Durable Object may fail until 00:00 UTC, so **redirects can fail too**, not only the counting. That is far above expected personal use; move to Workers Paid before printing a QR for a large audience. An index or `AUTOINCREMENT` on `pintaslink_visits` adds a row per visit; `visits.test.ts` fails when recording writes more than 2. Reading 90 days of 1,000 links and 100,000 visits takes about 0.3 s locally (`stats.test.ts`).

KV, Analytics Engine and Queues are not used: personal traffic does not need them, and SQLite keeps everything in one backup.

## 10. Settings

| Key | Label | Default |
|---|---|---|
| `pintaslink.baseUrl` | Domain link pendek | empty: the address the app is opened on |
| `pintaslink.rootRedirect` | Tujuan halaman depan | empty: `/` goes to `/login` |
| `pintaslink.timezone` | Zona waktu statistik | `Asia/Jakarta` |

`baseUrl` may be a second custom domain of the same Worker (`go.brand.id` beside `app.brand.id`). It only changes the links and QR codes shown; both domains serve everything.

All three are public settings: every page already reads those, so a redirect costs no extra read, and none is secret.

## 11. Server API

All need a session (the starter's default).

| Route | Does |
|---|---|
| `GET, POST /api/pintaslink/links` | list, create |
| `GET, PATCH, DELETE /api/pintaslink/links/:id` | read, edit (destination, title, tags, state, QR style), delete |
| `GET /api/pintaslink/links/:id/stats` | one link's statistics |
| `GET /api/pintaslink/stats` | overview |
| `GET /api/pintaslink/tags` | tags in use |

MCP tools, for the admin only: `pintaslink.list`, `create`, `update`, `stats`. Their `short_url` uses `pintaslink.baseUrl`, else the MCP address (`mcp.baseUrl`). Deleting stays in the app, because it ends printed QR codes and cannot be undone.

RPC methods are prefixed `pintaslink`. Listing, resolve and statistics are `read`; creating, editing, deleting and recording are `write`.

## 12. Decisions

| Question | Decision | Built in |
|---|---|---|
| Can a deleted code be used again? | never | Phase 1 |
| How long are raw visits kept? | 7 days; nothing reads them after the rollup (the first idea was 90) | Phase 3 |
