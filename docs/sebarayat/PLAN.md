# SebarAyat plan

[SPEC.md](SPEC.md) is the contract. Each step ends with `bun run check` and `bun run test` passing, plus `bun run init-project --check` green. Pure modules (reference parsing, excerpt clamping, waqf phrase splitting, timing estimation, layout math) are unit-tested without a browser; API/RPC flows are tested against the real Worker via `call()`.

Reuse map (copy the approach and its tests, never import across branches):

| Piece | Source |
|---|---|
| Public React bundle (`spaPage`) | `main`: `src/server/spa.tsx` |
| Theme toggle (light/dark/system) | `main`: `src/ui/theme.ts`, `ThemeMenu.tsx` |
| PWA manifest & app icons | `main`: `src/features/brand/` |
| Admin lists, forms, settings | `main`: `src/ui/data-table/`, `FormSheet.tsx`, `features/settings/` |
| Encrypted secrets in settings | `main`: `src/features/settings/crypto.ts` |
| Rate limiting for key activation / public writes | `main`: `reserveAttemptKeys` in `src/features/auth/server.ts` |
| Static JSON assets (`public/` + `_headers`, no R2) | `usecase/wilayah` (`wrangler.jsonc`, `public/_headers`, build script) |
| Service worker & offline caching | `usecase/catatbareng` / `usecase/mizwala` (`public/*-sw.js`) |
| QRIS dynamic payment & verification (Phase 5, optional) | `usecase/infaqlink` / `usecase/qris-bridge` |

## Phase 0: project setup

- [x] 0.1 Create branch `usecase/sebarayat` and worktree `../websiap-starterkit-sebarayat`; run `bun run init-project sebarayat --class SebarAyatDb --app-name SebarAyat`.
- [x] 0.2 Draft `AGENTS.project.md`, `docs/sebarayat/SPEC.md`, `docs/sebarayat/PLAN.md`, and `docs/sebarayat/HANDOFF.md`.
- [x] 0.3 Configure `src/project/config.ts` (disable `home` and `notes`, `areas: 'combined'`), `src/project/settings.overrides.ts` (public sign-up off), and `src/project/installer.json` (`title` and Indonesian `description`).
- [x] 0.4 Scaffold empty `sebarayat` plugin (`plugin.ts`, `contract.ts`, `server.ts`, `settings.ts`, `client.ts`) with `sebarayat_0001_init` and placeholder public `/` route. Verify `bun run check`, `bun run test`, and `bun run init-project --check`.

## Phase 1: Quran data, QCF v2 fonts, & Image Mode MVP

- [x] 1.1 **Reference & verse pure helpers** (`lib/reference.ts`): parse `2:255`, `94:5-6`, surah metadata (114 surahs, names, verse counts), clamping to max 10 verses. Table tests.
- [x] 1.2 **Static Quran JSON dataset** (`public/data/surahs.json`, `public/data/surah/{1..114}.json`): build script producing Uthmani Arabic, Kemenag RI Indonesian translation, and QCF v2 word glyphs + page numbers as Workers static assets (no R2, no DO SQLite bloat), plus `public/_headers` with immutable caching.
- [x] 1.3 **QCF v2 font & page loader** (`editor/qcf.ts`): on-demand fetch of `.woff2` via `FontFace` API from configurable CDN/R2 base URL (`verses.quran.foundation` default), with Uthmani fallback and in-memory cache.
- [x] 1.4 **Canvas 2D renderer** (`editor/renderImage.ts`): deterministic offscreen/preview rendering for 4 aspect ratios (`9:16`, `4:5`, `1:1`, `16:9`), 6 preset backgrounds + custom color, Arabic QCF/Uthmani layout with auto-shrink, translation layout, surah reference, and required source footer.
- [x] 1.5 **Image editor UI (`/`)**: `spaPage` entry with Step 1 (reference input, Surah/From/To pickers), Step 2 (ratios, presets, typography, alignment, margins, toggles), live `<canvas>` preview, URL state (`?s=&a=`), and **Download PNG**. Browser check on desktop & mobile.

## Phase 2: Image Mode full features & PWA

- [x] 2.1 **Curated verses & themes**: API (`GET /api/sebarayat/curated`), initial seed of 37 curated verses across 7 themes, "Acak ayat" by theme, and "Pilih dari daftar" modal.
- [x] 2.2 **Word-range excerpt selector**: tap start/end word in Arabic and translation, waqf/sentence-boundary detection with mid-clause warning (pure module + tests + UI).
- [x] 2.3 **Quick templates & photo background**: 7 templates, local photo upload (`URL.createObjectURL`), zoom & pan (slider + canvas drag), overlay opacity & area (*Atas*, *Tengah*, *Bawah*, *Penuh*, *Ikuti ayat*), Arabic text shadow, surah name calligraphy.
- [x] 2.4 **Step 3: Social & Logo**: handle, 9 platform icons, 4 icon styles, 2 display modes, reorder/remove, size/position/nudge; default logo, custom PNG upload (persisted locally), alignment/size/nudge.
- [x] 2.5 **Web Share, mobile UX, theme, i18n, & PWA**: Share button with file + auto-caption (Arabic + translation + link), floating mini preview on mobile, Dark/Light mode, `ID | EN` switcher, and Service Worker caching `/data/*` + visited QCF fonts.

## Phase 3: Admin Console

- [x] 3.1 **Admin curated verses** (`/admin/sebarayat/ayat`): CRUD (add, edit, toggle active, delete, seed 37 defaults) with `FormSheet` and `ConfirmDialog`.
- [x] 3.2 **Admin reciters & settings** (`/admin/sebarayat/qari`, `/admin/settings`): manage reciter list (add, edit, delete, seed 6 defaults), public `GET /api/sebarayat/reciters`, QCF CDN base URL, and source credit footer.
- [x] 3.3 **Lightweight usage counters**: public `POST /api/sebarayat/hit` wired on PNG download/share (`sebarayat_hits` in `rowlessTables`) and summary `StatCard`s on `/app` & `/admin`.

## Phase 4: Video Mode (`/video`)

- [x] 4.1 **Shared state & Video shell**: `/video` public `spaPage`, Image ⇄ Video tab switcher preserving verse & look settings (`designStorage.ts`), reciter audio fetcher & Web Audio preview player with scrubber.
- [x] 4.2 **Text display & phrase engine** (`lib/phrases.ts`): *Per verse*, *Highlight active verse*, and *Phrases follow recitation* (auto-suggest at waqf marks, max-words selector, word-by-word reveal & golden progress bar). Unit tests (`phrases.test.ts`).
- [x] 4.3 **Word & phrase timing**: Quran.com per-word timing fetcher, length-based estimator, and interactive **Tap-sync** recorder.
- [x] 4.4 **Moving backgrounds & Video Cover**: Ken Burns photo zoom, animated gradient light, local background video upload (MP4/WebM/MOV), and separate Video Cover (thumbnail) settings & preview.
- [x] 4.5 **Client-side video encoder**: frame-by-frame `<canvas>` + WebCodecs (`VideoEncoder`/`AudioEncoder`) + `mp4-muxer` (with `MediaRecorder` fallback), progress bar, Download & Share. Verified real 720p `.MP4` export in ego-browser.

## Phase 5: Optional modules (post-core)

- [ ] 5.1 **Access key backend & UI** (optional, off by default): key generation (`SBA-XXXX-XXXX`, SHA-256 hashed), device activation up to 3 devices (rate-limited), Free vs Full Video gating (720p/60s/watermark vs 1080p/3m/custom video/no watermark) when `sebarayat.monetizationEnabled` is enabled in Admin.
- [ ] 5.2 **QRIS donation flow** (optional): dynamic QRIS with unique code, payment confirmation, automatic key issuance, and Admin views for keys & donations.
- [ ] 5.3 **Option A — Full self-hosted QCF v2 fonts** (optional): build-time fetcher script (`scripts/fetch-qcf-fonts.ts`) to download all 604 `.woff2` files (~60–70 MB) into gitignored `public/qcf/v2/fonts/` for zero-external-dependency Workers Static Assets hosting (pointing `sebarayat.qcfFontBaseUrl` to `/qcf/v2/fonts`).

## Phase 6: Release gate

- [ ] 6.1 Full verification: `bun run check`, `bun run test`, `bun run init-project --check`, `bun run build`, and end-to-end browser QA (Image export, Video export, Admin CRUD, mobile viewport).
- [ ] 6.2 Update `README.md` project section, `src/project/installer.json`, and `docs/sebarayat/HANDOFF.md`.

## Log

- 2026-12-13: Explored `qtt.web.id/share-ayat/` (Image & Video modes), analyzed starterkit compatibility, created `usecase/sebarayat` from `main` at `2103a7da9`, ran `init-project`, and drafted `AGENTS.project.md`, `SPEC.md`, `PLAN.md`, and `HANDOFF.md`.
- 2026-12-13: Completed Phase 0 (`9f2ba09e6`) and Phase 1 (Image Mode MVP): generated 114 static Kemenag RI + QCF v2 surah JSON files (`public/data/`, 4.97 MB), built `reference.ts`, `qcf.ts`, `renderImage.ts`, and `ImageEditor.tsx` at `/`. Verified `init-project --check`, `bun run check`, `bun run test` (62 files, 591 passed), `bun run build`, and live browser QA in ego-browser (`qcf2-p74` & `qcf2-p597` loaded, PNG export clean).
- 2026-12-13: Completed Phase 2 (Image Mode full features & PWA): curated verses API + 37-verse 7-theme seed + random & list modal, waqf-aware word-range excerpt selector (`excerpt.ts` + tests), 7 quick templates, local photo background (zoom, drag-pan, overlay tone/opacity/area), surah name calligraphy, Step 3 Social (9 vector icons, 4 styles, 2 display modes, reorder/nudge) & Logo (default/custom PNG), Web Share API + auto-caption, mobile floating mini preview, `ID | EN` toggle, and `public/sebarayat-sw.js`. Verified `init-project --check`, `bun run check`, `bun run test` (63 files, 595 passed), `bun run build`, and live browser QA.
- 2026-12-13: Completed Phase 3 (Admin Console): added Admin CRUD + seed APIs and pages for Ayat Pilihan (`/admin/sebarayat/ayat`) and Qari & Audio (`/admin/sebarayat/qari`), public `GET /api/sebarayat/reciters` & `POST /api/sebarayat/hit` wired on PNG export, and KPI `StatCard` dashboard. Verified `init-project --check`, `bun run check`, `bun run test` (63 files, 595 passed), and `bun run build`.
- 2026-12-13: Completed Phase 4 (Video Mode `/video`): added `mp4-muxer`, pure phrase & timing engine (`phrases.ts` + `phrases.test.ts`), deterministic frame renderer (`renderVideoFrame.ts`), client-side WebCodecs + `mp4-muxer` encoder with `MediaRecorder` fallback (`encodeVideo.ts`), Image ⇄ Video switcher with shared `designStorage.ts`, and `/video` editor UI (3 text modes, 6 reciters, Quran.com / Estimate / Tap-sync timing, Ken Burns & local video background, Video Cover, free 720p/1080p MP4 export). Verified `init-project --check`, `bun run check`, `bun run test` (64 files, 600 passed), `bun run build` (`videoEntry` 21 kB gzip), and live browser MP4 export (`Unduh .MP4 (0.4 MB)`).
- 2026-12-26: Fixed three bugs of v0.1.2: the export asks the browser which codecs it has (`editor/videoPlan.ts`: H.264, else VP9; AAC, else Opus; else `MediaRecorder`; else a message in the app's language before any work), the `/video` header fits phones, and the first frame of a video without a cover shows the verse. Real 720p Story exports checked with ffprobe in Chromium 153 (Linux) and Chrome 159 (Windows, headless).
- 2026-12-26: Added the Gambar/Video switch to `/` on phones and released `sebarayat/v0.1.3` (commit `0deb54012a`).
- 2026-12-26: Verse text is never drawn or exported without its mushaf font (`editor/qcf.ts`, `app/editor/useVerses.ts`): loading and failed states with a retry, exports from the current verse only. 260 pictures with loaded fonts are byte-identical to 0.1.3.
- 2026-12-26: Released `sebarayat/v0.1.4` (commit `5c5edc71e5`).
