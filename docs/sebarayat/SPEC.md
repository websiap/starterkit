# SebarAyat specification

SebarAyat is a web app for creating and sharing Quranic reminder **images** and **dakwah videos** directly from the browser — with authentic Madinah Mushaf calligraphy, Indonesian translation, recitation audio, and social media branding. One deployed Worker serves one public instance on Cloudflare Workers' **Free plan**, with an admin panel for managing curated verses, reciters, settings, and optional full-video access keys.

Status: draft, not implemented. [PLAN.md](PLAN.md) orders the work.

## 1. Product model

- **Public creator tool, no sign-up.** Visitors open `/` (Image mode) or `/video` (Video mode) and immediately create, preview, download, and share outputs without creating an account.
- **Device-side processing.** All `<canvas>` rendering, photo/logo compositing, and video/audio encoding happen locally on the user's device. User photos, logos, and background videos are never uploaded to the server.
- **Admin-managed instance.** Starter accounts (`admin` only; public sign-up off) manage curated verses, themes, reciter list, branding/footer defaults, QRIS donation settings, and access keys via `/admin`.

Roles (starter roles, no new ones):

| Role | Can |
|---|---|
| anonymous | use `/` and `/video`, fetch verses/curated lists/reciters, export PNG/video, submit QRIS donation & activate access key |
| admin | manage curated verses, reciters, app settings, donations, access keys, and view basic usage stats |

## 2. Concepts

| Concept | What it is |
|---|---|
| **Reference** | A surah and single verse (`2:255`) or contiguous range (`94:5-6`). Max 10 verses in Image mode; up to 20 verses (3 minutes) in unlocked Video mode. |
| **Curated verse** (`Ayat pilihan`) | An admin-curated verse/range with a short Indonesian title and theme so "Acak ayat" never picks an out-of-context fragment. |
| **Theme** | Curated category: *Semua*, *Doa*, *Sabar & Ujian*, *Harapan & Ampunan*, *Syukur & Dzikir*, *Tawakal*, *Akhlak & Keluarga*, *Ibadah & Akhirat*. |
| **Excerpt** (`Kutipan`) | A continuous start-word to end-word selection of the Arabic text and translation. No free typing allowed. |
| **Template** | A preset combination of background treatment, overlay area, text position, colors, and typography that preserves the user's social handle and logo. |
| **Phrase** (`Frasa`) | In Video mode, a slice of a verse displayed together with its matching translation segment as the reciter reads. |
| **Video cover** | An optional opening frame (0.6 s / 1.5 s / 3 s) rendered at the start of a video to serve as the WhatsApp/gallery thumbnail. |
| **Access key** | `SBA-XXXX-XXXX` key (valid for life on up to 3 devices) unlocking Full HD 1080p, 3-minute videos, custom background video, and watermark removal. |

## 3. Quran text, fonts, and media sources

### 3.1 Text & translation
- **Arabic script**: Madinah Mushaf glyph data (QCF v2, KFGQPC) for authentic mushaf rendering on `<canvas>`, with Unicode Uthmani (`text_uthmani`) stored alongside it for Share captions, accessibility, and fallback if a page font fails to load.
- **Indonesian translation**: **Kemenag RI** (openly licensed Indonesian translation). Stored as static per-surah JSON files under `public/data/surah/{1..114}.json` (following `usecase/wilayah`'s static-assets pattern), so reading verses is free, unlimited, and never touches Durable Object SQLite or inflates SQL backups.
- **Source attribution**: Every generated image/video shows a non-removable source credit footer (configurable text in Admin settings, e.g. translation source + site URL); users may only nudge its vertical position.

### 3.2 Large assets & Cloudflare Free-Plan boundaries
Cloudflare Workers Free Plan allows up to **20,000 static asset files** (max **25 MiB per file**) with **free, unlimited requests** that bypass the Worker and Durable Object.

| Asset group | Files | Approx. size | Hosting |
|---|---:|---:|---|
| 114 surah JSON (Uthmani + Kemenag RI + page refs) + `surahs.json` | 115 | ~3 MB | Workers static assets (`public/data/`) |
| 604 QCF v2 page JSON (`pages/{1..604}.json`, ~2.2 KB avg) | 604 | ~1.5 MB | Workers static assets (`public/qcf/v2/pages/`) |
| 10 Latin fonts (`.woff2`) + surah calligraphy | ~25 | ~2 MB | Workers static assets (`public/fonts/`) |
| 604 QCF v2 fonts (`fonts/p{1..604}.woff2`, ~41–122 KB each) | 604 | ~60–70 MB | **Option B (default)**: official Quran Foundation CDN (`https://verses.quran.foundation/fonts/quran/hafs/v2/woff2`), configurable in Admin settings. **Option A (optional later)**: self-host in Workers static assets (`public/qcf/v2/fonts/`, fetched at build time & gitignored) or R2. |
| Recitation audio (13 reciters × 6,236 MP3s) | ~81,000 | ~6.5–9.5 GB | Public CORS-enabled CDN (Quran.com / EveryAyah) — never self-hosted in Workers |

- **No R2 required for core data**: serving Quran JSON as Workers static assets keeps deployment zero-config (no R2 bucket needed) and leaves Durable Object SQLite strictly for admin-managed records (curated verses, reciters, settings, hits, and optional keys/donations).
- **Audio streaming**: browser streams MP3 and word timings directly from public CORS-enabled CDNs so the Worker Free Plan's 100,000 req/day quota is preserved.

## 4. Image mode (`/`)

A 3-step editor paired with a live `<canvas>` preview (and a draggable floating mini preview on mobile screens). URL parameters (`?s=3&a=185` or `?s=94&a=5-6`) keep the selected verse shareable and refresh-safe. Switching between **Gambar** (`/`) and **Video** (`/video`) preserves the current verse and look settings in `localStorage` + URL query.

### Step 1: Ayat (`1 Ayat`)
- **Quick reference input**: parse `surah:ayah` or `surah:from-to` (e.g. `2:255`, `94:5-6`). Clamps to surah bounds and the 10-verse maximum with a clear inline note.
- **Surah / From / To pickers**: searchable Surah dropdown (1–114 with verse counts) + numeric input & dropdown for start and end verse.
- **Random curated verse**: filter by theme pill + "Acak ayat" button + expandable "Pilih dari daftar" modal/sheet showing all curated verses with short titles.
- **Word-range excerpt selector** (optional expand): tap first and last word in Arabic text and in translation to take a continuous excerpt. Shows a non-blocking warning if the cut starts or ends mid-clause (not on a waqf mark or sentence boundary).

### Step 2: Tampilan (`2 Tampilan`)
- **Quick templates** (7 presets): *Night Mosque*, *Golden Mist*, *Prayer Window*, *Soft Morning*, *Classic Dusk*, *Imam Reel*, *Dusk Reel*. Applying a template updates layout/colors/overlay without erasing the user's social handle or logo.
- **Size & aspect ratio**:
  - Story `9:16` (1080×1920 — WA Status, Story, Reels)
  - Portrait `4:5` (1080×1350 — Instagram Feed)
  - Square `1:1` (1080×1080 — IG/FB/WA)
  - Landscape `16:9` (1920×1080 — X, YouTube, slides)
- **Background**: 6 curated color/gradient presets, custom color picker, or local photo upload (`Choose File`). Photo controls: zoom, pan (or direct drag on canvas), and dark/light overlay opacity + overlay area (*Atas*, *Tengah*, *Bawah*, *Penuh*, *Ikuti ayat*).
- **Verse position**: *Atas*, *Tengah*, *Bawah* + vertical nudge (`%`). Moving the verse never moves or shrinks the top logo.
- **Arabic text**: alignment (*Kanan*, *Tengah*, *Kiri*, *Rata kiri-kanan*), font size (`px`, with automatic shrink-to-fit for long ranges), text color, shadow (`%`), side margins (`px`).
- **Translation**: alignment, font family (10 choices), weight (*Light*, *Regular*, *Semibold*, *Bold*), font size (`px`), color, side margins (`px`).
- **Show & source**: checkboxes for *Terjemahan*, *Referensi surah*, *Kaligrafi nama surah*; vertical nudge (`px`) for the required source footer.

### Step 3: Sosmed & Logo (`3 Sosmed & Logo`)
- **Social media block**: account handle (`@namaakun`, empty hides text), 9 toggleable platform icons (*Instagram*, *Facebook*, *YouTube*, *TikTok*, *X*, *Telegram*, *WhatsApp*, *Threads*, *Website*), 4 icon styles (*Bulat*, *Garis*, *Warna asli*, *Ikon saja*), 2 display styles (*Nama + deret ikon*, *Tiap ikon dengan nama sendiri*), reorderable icon list (`↑`/`↓`/`✕`), scale (`%`), position (*Di bawah teks* or *Di bagian bawah gambar*), vertical nudge (`px`).
- **Logo above verse**: instance default logo, custom PNG upload (stored locally in `localStorage`/IndexedDB), or *Tanpa logo*; horizontal alignment (*Kiri*, *Tengah*, *Kanan*), size (`px`), vertical nudge (`px`).

### Output actions
- **Unduh PNG**: renders full-resolution offscreen `<canvas>` and triggers browser download (`sebarayat-<surah>-<ayah>.png`).
- **Bagikan…**: uses `navigator.share({ files, text })` when supported, attaching the PNG plus a ready-to-paste caption (Unicode Arabic text, Indonesian translation, surah & verse reference, and instance link). Falls back to copying caption + downloading PNG on unsupported desktop browsers.

## 5. Video mode (`/video`)

Reuses Step 2 (Look) and Step 3 (Social & Logo), extending Step 1 into **Ayat & Audio** and adding video-specific controls.

### 5.1 Audio & text display
- **Text display modes**:
  1. *Per ayat*: one verse per screen, switching when the reciter moves to the next verse.
  2. *Sorot ayat yang dibaca*: shows multiple verses and highlights the active verse.
  3. *Frasa mengikuti bacaan* (Reel style): splits verse into short phrases with optional word-by-word appearance, golden glow on the active word, and per-phrase translation segments.
- **Phrase splitting**: auto-suggest breaks at waqf marks with configurable max words per phrase (`2, 3, 4, 5, 6, 8`), plus tap-a-word to split/merge for both Arabic and translation.
- **Audio source**:
  - Curated per-verse reciters (e.g., Alafasy, Al-Husary, As-Sudais, Yasser Ad-Dussary, Mahir al-Mu'aiqly, etc., configured in Admin).
  - Or audio extracted from a user-uploaded background video (e.g. imam recitation; UI reminds user that audio must be music-free).
- **Word/phrase timing**:
  - *Quran.com (per kata)* for supported reciters (exact word-level timestamps).
  - *Estimasi* (proportional to character/word length).
  - *Tap-sync*: interactive tap-along recorder while preview audio plays to lock phrase boundaries.

### 5.2 Visuals & cover
- **Moving background**: subtle Ken Burns slow zoom on photos, gentle animated gradient/light shift on preset backgrounds.
- **Custom background video** (Full Access): user selects local MP4/WebM/MOV; decoded frame-by-frame during export so output never stutters.
- **Video cover (thumbnail)**: optional opening frame with independent toggles (first verse vs all verses, position, font size, logo/social/calligraphy visibility, translation/reference, duration `0.6 s` / `1.5 s` / `3 s`, preview toggle).

### 5.3 Client-side rendering & tiers
- **Preview**: interactive `<canvas>` playback synced with Web Audio (`Play/Pause`, scrubber, duration).
- **Encoding**: deterministic frame-by-frame `<canvas>` rendering piped into **WebCodecs** (`VideoEncoder` / `AudioEncoder`) and muxed client-side (`mp4-muxer` / compatible MOV/MP4 muxer for iOS Safari & Android/Desktop). Graceful notice if a browser lacks WebCodecs support.
- **Access tiers** (configurable in Admin; can also be set to 100% free by disabling the paywall setting):
  - **Free**: HD 720p, up to 60 seconds, subtle watermark, photo/preset backgrounds.
  - **Full Access** (unlocked via Access Key): Full HD 1080p, up to 3 minutes (±20 verses), custom background video, no watermark.

## 6. Donations & access keys (optional module)

Controlled by Admin settings (`sebarayat.monetizationEnabled`, default `false` so fresh instances work completely free out of the box):
- When enabled, users can unlock Full Video by donating at least the configured minimum amount (e.g., Rp 100.000) via **QRIS** (dynamic amount with unique code, following the QRIS pattern in `usecase/infaqlink` / `usecase/qris-bridge`).
- Confirmed donations automatically issue an Access Key (`SBA-XXXX-XXXX`, stored as SHA-256 hash + masked preview in `Db`).
- Activation binds a random client device token (stored in `localStorage`) up to `max_devices` (default 3). Admin can also issue or revoke keys manually in `/admin`.

## 7. Admin console (`/admin`)

Uses the starter's combined or admin SPA layout with Indonesian UI:
- **Ringkasan**: total curated verses, total hits/exports (optional anonymous counters), active access keys, donations summary.
- **Ayat Pilihan**: CRUD for curated verses (surah, from/to verse, short title, theme, active toggle) + bulk seed of initial curated collection.
- **Qari & Audio**: manage reciter list (slug, display name, audio URL pattern, Quran.com reciter ID for word timing, active toggle).
- **Kunci Akses & Donasi**: list/create/revoke access keys, view activated device count, review QRIS donations.
- **Pengaturan**: app/editor defaults, source credit footer text, QCF CDN/R2 base URL, monetization toggle & minimum donation, QRIS merchant config (encrypted secret).

## 8. PWA, theme, and language

- **Theme**: light / dark / system toggle in editor header (affects UI only, never the rendered image/video).
- **Language**: Indonesian by default; optional `ID | EN` switch in the public editor header for international sharing. Admin pages stay Indonesian per `AGENTS.md`.
- **PWA**: installable via the starter's `brand` plugin manifest, with a lightweight Service Worker caching the editor shell and recently used QCF page fonts so the app stays usable on weak connections.

## 9. Data model (`sebarayat_0001_init`)

Quran verse text and translations live in Workers static JSON assets (`public/data/`), not in SQLite. Durable Object `Db` (SQLite) stores only small, admin-managed and runtime tables:
- `sebarayat_curated`: `(id TEXT PRIMARY KEY, surah INTEGER, from_ayah INTEGER, to_ayah INTEGER, theme TEXT, title TEXT, sort_order INTEGER, active INTEGER, created_at TEXT)`.
- `sebarayat_reciters`: `(id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, audio_base_url TEXT, quran_com_id INTEGER, sort_order INTEGER, active INTEGER)`.
- `sebarayat_hits` (`rowlessTables`): `(day TEXT, kind TEXT, count INTEGER, PRIMARY KEY (day, kind))` — lightweight daily aggregate counters (image export, video export, page visit).
- Optional Phase 5 (monetization, disabled by default):
  - `sebarayat_access_keys`: `(id TEXT PRIMARY KEY, key_hash TEXT UNIQUE, key_hint TEXT, note TEXT, max_devices INTEGER, active INTEGER, donation_id TEXT, created_at TEXT)`.
  - `sebarayat_key_devices`: `(id TEXT PRIMARY KEY, key_id TEXT, device_hash TEXT, label TEXT, created_at TEXT, last_seen_at TEXT)` — unique on `(key_id, device_hash)`.
  - `sebarayat_donations`: `(id TEXT PRIMARY KEY, amount INTEGER, unique_code INTEGER, total_amount INTEGER, status TEXT, donor_name TEXT, created_at TEXT, paid_at TEXT)`.

## 10. Decisions & future options

Settled:
1. **Translation**: Kemenag RI Indonesian translation.
2. **Verse & page JSON storage**: Workers static assets (`public/data/` & `public/qcf/v2/pages/`), no R2 and no SQLite bloat (following `usecase/wilayah`).
3. **QCF v2 font hosting (Option B)**: Default to the official Quran Foundation CDN (`https://verses.quran.foundation/fonts/quran/hafs/v2/woff2`, verified CORS `access-control-allow-origin: *` and identical files), with `sebarayat.qcfFontBaseUrl` in Admin settings so any instance can point to its own mirror or R2 bucket, plus automatic fallback to Unicode Uthmani.
4. **Access model**: 100% free and open for all Image and Video features. Optional QRIS donation + Access Key paywall is deferred to Phase 5 (off by default).

Optional future enhancements (post-core):
- **Option A (full self-hosted QCF v2 fonts)**: Add a build-time script (`scripts/fetch-qcf-fonts.ts`) that downloads all 604 `.woff2` files (~60–70 MB) into `public/qcf/v2/fonts/` (gitignored so Git history & installer ZIPs stay small) and switches `sebarayat.qcfFontBaseUrl` to `/qcf/v2/fonts` for 100% self-hosted Workers Static Assets with zero external font dependency.
