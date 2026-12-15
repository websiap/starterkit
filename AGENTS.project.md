# SebarAyat project notes

Rules for this branch only. `AGENTS.md` (from `main`) still applies.

## Read first

1. [docs/sebarayat/HANDOFF.md](docs/sebarayat/HANDOFF.md): where the work stands.
2. [docs/sebarayat/SPEC.md](docs/sebarayat/SPEC.md): what SebarAyat is.
3. [docs/sebarayat/PLAN.md](docs/sebarayat/PLAN.md): phases, steps, and log.

## Product rules

- **Public editor, no login required.** Anyone can create and download Quranic reminder images and videos at `/` and `/video`. Accounts and `/admin` are only for instance administrators managing curated verses, settings, reciters, donations, and access keys.
- **100% client-side media rendering.** Image export (`<canvas>`) and video encoding (WebCodecs + muxer) run exclusively on the user's device. Never attempt FFmpeg, Puppeteer, or `node-canvas` inside the Cloudflare Worker. User-uploaded background photos, logos, and background videos stay local in the browser and are never uploaded to the server.
- **Preserve Quranic text integrity.** Users never type or freely edit Arabic verses or translations. Excerpts are chosen only by selecting a continuous word range from verified text, with a warning when an excerpt starts or ends mid-clause.
- **Keep the Worker Free-Plan friendly (low cost, high impact).**
  - Never bundle the 604 QCF v2 font files or MP3 recitations into the Worker script or store media blobs in Durable Object SQLite. Serve large static font/page assets from Cloudflare R2 (or a CORS-enabled public CDN) and stream recitation audio directly from CDN.
  - Guard Cloudflare Free-Plan daily quotas aggressively (especially Durable Objects SQLite **5M rows read/day**, **100k rows written/day**, and Workers **100k requests/day**). Never let high-traffic public pages or public `GET` APIs run uncached full-table SQLite scans per page view.
  - For read-mostly public data (curated verses, reciters, public settings), always pair **DO in-memory caching** (keyed by `WeakMap<SqlStorage, ...>` and invalidated synchronously on every write) with **Worker in-isolate TTL caching + `Cache-Control: public, max-age=..., stale-while-revalidate=...`** (overriding the default `/api/*` `no-store` where safe).
  - Before adding any new public endpoint, SSR query, or periodic poll, estimate its rows-read/day and requests/day under 10k–100k daily public visits and design caching or client-side storage upfront.
- **Own identity and clean licensing.** SebarAyat is its own product: do not copy another app's brand name, logos, copywriting, or proprietary translation text. Use openly licensed Quran text (KFGQPC / QCF v2 / Uthmani) and an Indonesian translation with clear licensing (e.g., Kemenag RI).

## Domain terms

- **Ayat pilihan** (curated verse): a verse or contiguous verse range (up to 10 verses for images) curated by theme so random picks are always complete in meaning.
- **Kutipan** (excerpt): a continuous word-range selection within a verse and its translation.
- **Frasa** (phrase): a segment of an Arabic verse (auto-suggested at waqf marks or split manually) synced with recitation audio in Video mode.
- **QCF v2**: King Fahd Glorious Quran Printing Complex per-page glyph fonts (604 pages) used to render authentic Madinah Mushaf calligraphy on `<canvas>`.
- **Kunci akses** (access key): a lifetime activation key (`SBA-XXXX-XXXX`) that unlocks Full Video features on up to 3 devices.

## Code layout

- One plugin, `sebarayat`: RPC methods prefixed `sebarayat*`, migrations prefixed `sebarayat_0001_*`.
- Public editor client entries under `src/features/sebarayat/editor/` (browser code only, rendered via `spaPage()` from `routes/public/`).
- Admin pages under `src/features/sebarayat/admin/`.
- Shared pure logic (reference parser, waqf phrase splitter, timing estimator, canvas layout math) under `src/features/sebarayat/lib/` so unit tests can run without a browser.
