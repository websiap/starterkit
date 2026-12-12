# Mizwala Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read [HANDOFF.md](./HANDOFF.md), then SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step.
3. Run `bun install && bun run check && bun run test` before continuing.
4. Add short notes under **Log** when a decision changes.

Rules for every step:
- Keep `check` and `test` green at the end of the step; `bun run init-project --check` too.
- No remote deploy, secret change, bucket creation, or push without asking the user.
- Starter layering: `contract.ts` → `server.ts` → `mizwala*` RPC in `plugin.ts` → thin routes. Every writing RPC in `write(...)`.
- TV code (`src/features/mizwala/tv/`) is browser code: it never imports `plugin.ts` or `server.ts`. Pure logic (prayer times, phases, schedules, shortcodes) lives in plain modules with unit tests and a clock passed in.
- Each phase ends with a browser check on the local dev server, and from phase 1 on, a check on the real TV when the phase touches the display.

## Steps

### 0. Preparation
- [x] Branch `usecase/mizwala` from `main` in `../websiap-starterkit-mizwala`; `init-project mizwala --app-name Mizwala`.
- [x] SPEC.md, PLAN.md, HANDOFF.md, AGENTS.project.md.
- [ ] User reviews the spec and answers its open questions 3 and 4.

### 1. Feasibility on the real TV (gate)
Goal: prove the offline display on the user's device before building the rest. Throwaway-light, but kept if it holds.
- [x] Plugin skeleton `mizwala` (no tables yet); disable `notes` in `src/project/config.ts`.
- [x] `/tv` as a `spaPage()` with its own entry: clock, today's prayer times from fixed coordinates (`adhan`, KEMENAG parameters), next-prayer countdown, one bundled image slide.
- [x] `public/tv-sw.js` after `usecase/catatbareng`'s `public/sw.js`: caches the `/tv` shell and hashed assets; registered from the TV entry with `navigator.storage.persist()`.
- [x] Clock guard: offset from `GET /api/tv/time` (public, no-store; not the `Date` header), `lastGood` in `localStorage`, the "Jam perangkat belum benar" screen.
- [x] Unit tests: prayer times (regression values for Jakarta, Makassar, Jayapura, plus order, ihtiyat, time zone, next prayer), clock-guard decisions, `/tv` and `/api/tv/time` routes. Comparison with an official Kemenag table waits for one from the user (phase 2).
- [x] Checked in a browser on `vite preview` (port 4317): online render and service-worker cache (`/tv` + hashed JS); server stopped and page reloaded: still renders from cache, status "Offline · konten tersimpan"; `lastGood` set ahead: warning screen shown.
- [ ] On the real TV with Fully Kiosk Browser over a tunnel or preview deploy (ask first): load online; WiFi off and reload; power cut with WiFi off; autostart; audio autoplay of a test beep. Record results in the Log and answer the spec's open questions 1 and 2.
- [ ] Decide with the user: go on as specified, or change the plan (another device, RTC advice, APK earlier).

### 2. Mosque settings
- [ ] `src/features/mizwala/settings.ts`: identity (name, address line), coordinates, time zone, method, ihtiyat, per-prayer corrections, Imsak/Terbit/Dhuha display, Hijri global correction.
- [ ] Admin pages: **Masjid** (identity, logo through `brand`), **Lokasi & Waktu** (map pick with GPS button, manual coordinates, method, corrections, preview of today's times computed in the browser).
- [ ] Hijri per-month overrides and holiday/agenda list (migration `mizwala_0001_calendar`).
- [ ] Manual schedule CSV: template download, upload, per-date override (`mizwala_schedule_overrides`).
- [ ] Tests: settings validation, CSV parsing and override precedence, Hijri correction.

### 3. Screens and sync
- [ ] Migration `mizwala_0002_screens`: `mizwala_screens`, `mizwala_pairings` (rowless).
- [ ] Pairing: code request (public, rate limited), approve in **Layar** (also from the QR link), token issue (hash stored), poll, revoke, rename.
- [ ] `GET /api/tv/snapshot` with ETag/304; status report (last seen, applied version, free storage, app version).
- [ ] WebSocket `/api/tv/live` (screen token; tag `mizwala`), `afterWrite` sends "changed" after Mizwala and settings writes; follow `usecase/infaqlink` or `usecase/ruangtim` for hooks and hibernation.
- [ ] TV: pairing screen; snapshot store in IndexedDB; atomic switch; poll every 5 minutes and on `online`; keeps showing cached content when revoked or offline.
- [ ] Tests: pairing expiry, single use, rate limit, revoked token 401, snapshot ETag stable and changes on a write, socket notified after a settings write.

### 4. Display: themes, phases, running text
- [ ] Phase state machine (pure module) with settings per phase; tests over a day's timeline including Friday and Syuruq.
- [ ] Three themes (landscape sidebar, landscape bottom bar, portrait); colours, text scale, background, logo.
- [ ] Running text rows and shortcodes (`{imam}`, `{muadzin}`, `{jumat}`, `{kas}`, `{quote}`), filled on the TV.
- [ ] Admin pages **Tampilan**, **Fase Ibadah** (with "test on TV" over the socket), **Teks Berjalan**.
- [ ] Check on the real TV: a full phase cycle with shortened durations.

### 5. Media and slides
- [ ] `MEDIA` R2 binding (`wrangler.jsonc`, `src/project/env.d.ts`), tests with the simulated bucket (as `usecase/absensi`).
- [ ] Image and audio upload (`upload` route), image resize in the browser, media library page, budget check.
- [ ] Video chunked upload with R2 multipart (create, parts ≤ 20 MB, complete, abort); tests for order, missing parts, abort, and budget.
- [ ] Media route for screens (token or signed URL), immutable caching; service worker caches media and answers Range requests.
- [ ] Migration `mizwala_0003_slides`; **Slide** page: types, order by drag and drop, durations, schedule, exclusive, full-screen overlays; YouTube/web marked "butuh internet" and skipped offline.
- [ ] Slide scheduling as a pure module with tests.
- [ ] Check on the real TV: a 100 MB video plays offline after a reboot.

### 6. Mosque information
- [ ] Migration `mizwala_0004_info`: daily officers, Friday officers, finance books and lines, posts (kajian, info, agenda), quotes.
- [ ] Admin pages for each; CSV import for officers (choose the pattern from `absensi`, `bimbel`, `event`, or `infaqlink`).
- [ ] Their slide types and shortcodes on the TV; automatic Friday-officers slide (Thursday evening to Friday noon, setting).
- [ ] Tests: validation, CSV import, finance totals.

### 7. Audio
- [ ] Migration `mizwala_0005_audio`; audio library categories (adzan, tarhim, murottal, beep).
- [ ] Playlists relative to a prayer (end before adzan, start after sholat) or fixed time; catch-up; stop command (online). Scheduling as a pure module with tests.
- [ ] Adzan audio in the Adzan phase (phase length follows the file).
- [ ] Check on the real TV: tarhim ends just before adzan, offline.

### 8. Ramadhan, qurban, sleep
- [ ] Migration `mizwala_0006_seasonal`: Ramadhan nights (30-day generator, CSV), Ramadhan infaq book, tarawih dark screen; qurban groups and slots.
- [ ] Sleep schedule: dark screen with small clock, wake before each prayer.
- [ ] Their slides and admin pages; tests.

### 9. Release readiness
- [ ] Backup page help says R2 media is not in the SQL file (through a project override, not a `main` edit); decide on media export (spec open question 3).
- [ ] `src/project/installer.json` with title and Indonesian description; `RELEASE_USECASE=mizwala RELEASE_VERSION=… bun scripts/release.ts` builds and fits 3 MB.
- [ ] Admin guide page (**Bantuan**): setting up the TV, kiosk browser settings, clock advice.
- [ ] Full check on a fresh local database and on the real TV.

### 10. Optional: Android WebView APK (only if time allows)
- [ ] `android/` Gradle project: one activity, full-screen WebView, service workers and DOM storage on, `mediaPlaybackRequiresUserGesture = false`, keep screen on.
- [ ] Start on boot (`BOOT_COMPLETED` receiver); instance URL asked once (typed or scanned QR), stored.
- [ ] Back button and remote don't leave the display without a long press; reload on crash.
- [ ] Build a debug APK; user signs a release build. Check on the real TV: boot, offline reboot, autoplay.

## Log

- 2026-12-12: User checked `/tv` in desktop Chrome over an ngrok HTTPS URL to `vite preview` (`__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.ngrok-free.app`; `vite.config.ts` is a `main` file). DevTools offline + reload: shell and JS from the service worker, clock and prayer times run, status "Offline · konten tersimpan". Failed requests were the expected ones (navigation and warm-up fetch of `/tv`, `/api/tv/time`, `favicon.ico`). Still open: the real TV (STB clock after a power cut, Fully Kiosk autostart).

- 2026-12-12: Phase 1 code done. Server time comes from `/api/tv/time` (explicit, testable) rather than the `Date` header. The slide SVG is small enough that Vite inlines it into the JS, so it is cached with the entry. `navigator.storage.persist()` returned false in desktop Chrome (normal for a site that is not installed); check it on the TV. Offline only works on a build (`preview` or deploy): `dev` serves unhashed `/src` modules the worker does not keep.

- 2026-12-12: Branch created. One instance per mosque (no SaaS); TV offline-first, internet only for setup and content sync. Snapshot version is the SHA-256 of the snapshot (ETag), not a stored counter, because `afterWrite` sees every plugin write including settings.
