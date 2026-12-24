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
- [ ] User reviews the spec and answers its open question 3 (question 4, portrait, was answered by building it in phase 4).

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
- [x] `src/features/mizwala/settings.ts` (all public, so the TV page carries them): address (in the starter's `site` section), coordinates, time zone, method (8), ihtiyat, per-prayer corrections, show Imsak/Terbit, Hijri global correction. Mosque name = `site.title`, relabelled "Nama masjid" in `src/project/settings.overrides.ts` (label only: the starter's shared tests expect its default to stay `APP_NAME`). Dhuha display moved to phase 4 (Syuruq phase).
- [x] Admin page **Waktu sholat** (`/admin/mizwala/waktu`): coordinates with a GPS button and an OpenStreetMap link (no map library), method, corrections, live preview computed like the TV. No separate **Masjid** page: name, address and logo are on the starter's Settings and Logo pages.
- [x] Hijri: declared month starts instead of per-month 29/30 (see Log), agenda list; migration `mizwala_0001_calendar` (`mizwala_month_starts`, `mizwala_agenda`, `mizwala_schedule`).
- [x] Manual schedule CSV: template filled with the computed times of the next 31 days, upload (all or nothing, `,` or `;`, DD/MM/YYYY), replace per date, clear.
- [x] TV reads the settings (place, method, corrections, display toggles, Hijri correction, address). Declared month starts and the manual schedule reach the TV with the phase 3 snapshot.
- [x] Tests: methods, corrections, manual override; Hijri (epoch, correction, declared starts, pending start); CSV parsing; admin API (admin only, month starts, agenda, schedule import/clear); settings validation and embedding in `/tv`.
- [x] Checked in a browser on a fresh build (`preview` on 4317, restarted with the user's OK): the page renders under **Waktu sholat** in the sidebar; changing the method updates the preview before saving (KEMENAG Subuh 04:09 → Muhammadiyah 04:18) and marks the form unsaved; ihtiyat 2 → 3 saved and `/tv` showed every time a minute later (Dzuhur 11:50), then restored to 2; a month start added and listed, one 59 days off refused with the server's message, then removed. GPS and CSV upload were not clicked in the browser (no location in the test browser; CSV covered by API tests).
- [x] Compare with an official Kemenag table: done 2026-12-23 against SIHAT for 69 cities; the KEMENAG method was corrected (Log).

### 3. Screens and sync
- [x] Migration `mizwala_0002_screens`: `mizwala_screens`, `mizwala_pairings` (rowless).
- [x] Pairing: code request (public, rate limited), approve in **Layar** (also from the QR link), poll, revoke, rename, remove a revoked screen. The secret is an httpOnly cookie set when the code is requested (see Log).
- [x] `GET /api/tv/snapshot` with ETag/304 (SHA-256 of the JSON: public settings, month starts, agenda, manual schedule); status report in headers (applied version, free storage, app version), shown in Layar as online/offline, "Konten terbaru/lama", last sync, free space.
- [x] WebSocket `/api/tv/live` (cookie; tag `mizwala`; runtime ping/pong), `afterWrite` sends "changed" after Mizwala writes that change content, settings, and logo writes; closes revoked screens with 4001.
- [x] TV: pairing screen with QR; snapshot kept in localStorage (one write = atomic switch); sync on load, every 5 minutes, on `online`, and on "changed"; socket with backoff; reports the new version right after switching; a revoked screen keeps its content and shows a new code in a corner. Month starts, agenda, and the manual schedule now reach the TV.
- [x] Tests: pairing (cookie, code, approval, single use, expiry, rate limit, admin only), rename/revoke/remove, revoked 401, snapshot ETag stable, 304, changes on a write, status report, socket refused unpaired and cross-origin, "changed" after a settings write, 4001 on revoke; stored snapshot parsing.
- [x] Browser check (fresh build, `preview` on 4317): QR pairing screen; Layar opened from the QR link with the code filled in; the TV showed content 2.5 s after approval; an agenda added in admin reached the TV in about 0.1 s without reload; Layar showed "Online · Konten terbaru · 11 GB kosong · tv-3"; revoking kept the content and showed a new code. Test data removed afterwards.

### 4. Display: themes, phases, running text
- [x] Phase state machine (`lib/phases.ts`, pure) with settings per phase (section `fase`, master switch as the section toggle); tests over Maghrib, countdowns, Friday (khutbah instead of iqomah), Syuruq, zero waits, switch off.
- [x] Three layouts (landscape sidebar, landscape bottom bar, portrait) on one markup with CSS grid areas; three palettes; text scale (sizes in units of the longer screen side); logo on/off (the starter's logo, cached by version in the TV worker). Background image moves to phase 5 (it needs media).
- [x] Running text rows (`mizwala_0003_ticker`) and shortcodes (`{imam}`, `{muadzin}`, `{jumat}`, `{kas}`, `{quote}`) filled on the TV; a row with a shortcode that has no value is left out. The values come with phase 6 (officers, cash book, quotes).
- [x] Admin pages **Tampilan** (settings + running text) and **Fase ibadah** (settings + "Uji di TV" over the socket, 30 seconds, "Hentikan uji"). Running text sits on Tampilan instead of its own page.
- [x] Live preview on Tampilan and Fase ibadah (user request): the real `/tv` in a frame in preview mode (`/tv?preview`: no sync, pairing, worker, or stored clock), fed the unsaved settings, the shown running text rows, and a chosen phase by `postMessage` (same origin only). Checked on the user's dev server: layout, palette, text scale, and phase followed unsaved edits.
- [x] Optional beep (Web Audio, no file) when the adzan countdown starts and when the iqomah ends.
- [x] Tests: phases, display settings fallback and validation, running text API and snapshot (only shown rows), shortcodes, test command over the socket.
- [x] Browser check (fresh build): a running text row added in Tampilan scrolled on the TV within seconds; switching to "jadwal di bawah" + "Biru malam" and to portrait + "Terang" followed live (portrait seen in a 432×768 frame); "Menjelang iqomah" from Uji di TV showed the countdown, the shaf message, and the test badge; "Hentikan uji" ended it. Settings reset and the row removed afterwards.
- [ ] Check on the real TV: a full phase cycle with shortened durations, beep with the kiosk browser's autoplay setting.

### 5. Media and slides
- [x] `MEDIA` R2 binding (`wrangler.jsonc`, bucket `mizwala-media`, created by `bun run deploy`; `src/project/env.d.ts`), tests with the simulated bucket.
- [x] One upload protocol for every file: start (type, size, budget reserved) → parts of 10 MiB through an `upload` route, in any order → complete (all parts once, stored size checked) or cancel. Images shrunk to 1920 px in the browser first. **Media** page with progress, room used, thumbnails, delete (refused while a slide uses the file). Budget: setting `mizwala.mediaBudgetMb` (default 2000), unfinished uploads count.
- [x] Tests: whole file and ranges served back byte for byte, parts in reverse order, wrong part size, missing parts, cancel frees room, budget, admin only.
- [x] Media route for screens `/api/tv/media/:id` (screen cookie, or an admin session for the preview), `immutable`, Range (206/416). The TV downloads every listed file into Cache Storage (`mizwala-media`) before it switches snapshot, deletes unlisted ones after; the TV worker answers media from that cache, cutting ranges for video.
- [x] Migration `mizwala_0004_media_slides`; **Slide** page: image, video (fixed duration or to its end), text announcement, YouTube and web (marked "butuh internet", skipped offline); order by drag and drop or arrows; schedule (dates, weekdays, time window, also across midnight); exclusive; full screen (clock and running text stay). Live preview plays the saved, enabled slides.
- [x] Slide scheduling as a pure module with tests.
- [x] Browser check on the user's dev server: uploaded a 3000×2000 JPG (stored 1920×1280, 27 KB) and a 15 MB MP4 (2 parts); slides image 6 s → video to its end (20 s) → text cycled in the preview; drag and drop reordered; a full-screen slide hid the prayer list. Test files and slides removed.
- [x] Offline playback from the worker cache on a build (checked in phase 6's session): with the server stopped, a reloaded `/tv` showed "Offline · konten tersimpan" and the 15 MB video kept playing and looping from `mizwala-media`.
- [ ] On the real TV: a 100 MB video plays offline after a reboot.

### 6. Mosque information
- [x] Migration `mizwala_0005_info`: weekly officers (weekday × prayer), Friday officers by date, cash books and lines, kajian (with an optional poster), quotes. The slides table is rebuilt with more types and `ref` (the book of a finance slide).
- [x] **Info masjid** page with tabs Petugas, Kas, Kajian, Kutipan. Officers from CSV (`hari,sholat,imam,muadzin` and `tanggal,khatib,imam,muadzin`) with the reader of the schedule import (`lib/schedule-csv.ts`), all or nothing, Indonesian messages per line; templates to download.
- [x] Slide types Laporan kas (totals and the four latest lines), Jadwal kajian (four soonest; one with a poster shows the poster), Petugas sholat hari ini (Friday Dzuhur from the Friday officers), Petugas Jumat, Kutipan. A slide whose data is empty is skipped. Automatic Friday-officers slide from Thursday's Maghrib to Friday's Dzuhur (setting `mizwala.fridaySlide`, on by default).
- [x] Shortcodes filled on the TV: `{imam}`/`{muadzin}` (the prayer under way, else the coming one today; Friday Dzuhur from the Friday officers), `{jumat}`, `{kas}` (first book's balance), `{quote}` (one a day).
- [x] Tests: pure rules (shortcodes, Friday window, kajian order, formats), CSV import, officer and Friday validation, book totals and refusing to delete a book a slide shows, kajian poster check, snapshot `info`.
- [x] Browser check on a build (`preview` on 4317; the user's `dev` was not running): data entered through each tab, five info slides cycled in the Slide preview with the right figures (Rp 12.500.000 + 3.250.000 − 450.000 = Rp 15.300.000), shortcodes filled in the running text. Test data removed.

### 7. Audio
- [x] Migration `mizwala_0006_audio` (0005 went to phase 6): `duration_s` on media (measured in the admin's browser at upload), playlists and their items, the two adzan slots. No library categories: a file's use (adzan slot or playlist) says what it is.
- [x] **Audio** page (group Sholat): adzan for Subuh and for the other prayers; playlists before adzan, after sholat, or at a fixed time, on chosen weekdays, with catch-up; "Hentikan audio di TV" (socket message, online screens). Scheduling in `lib/audio.ts` (pure, tested); player in `tv/audio-player.ts`.
- [x] Adzan audio in the Adzan phase (phase length = file + 10 s); "Uji di TV → Adzan" plays it. Playlists are silent in adzan, iqomah, khutbah, and sholat. Autoplay refused: the TV shows a notice, one key press or touch allows it.
- [x] Tests: windows (before, after, fixed, days, midnight, unknown lengths, order), adzan length in phases, parsing, saving and refusals, snapshot `audio` and manifest durations, files in use not deletable, MIME aliases.
- [x] Browser check on the user's `dev` (5176) with a temporary screen: M4A files uploaded through Media (durations 75.1 s and 20.1 s), playlist and adzan set through the form; at the scheduled minute Chrome refused autoplay and the notice showed; one click and the file played from the right second (18 s in at 04:57:18); "Hentikan audio" stopped it for the rest of the run; "Uji di TV → Adzan" played the adzan to its end. Test data and screen removed.
- [ ] Check on the real TV: tarhim ends just before adzan, offline, autoplay allowed in the kiosk app.

### 8. Ramadhan, qurban, sleep
- [x] Migration `mizwala_0007_seasonal`: `mizwala_ramadhan_nights` (night 1–30, the evening's date, imam, bilal, kultum, takjil), `mizwala_qurban` (kind group/cow/goat, label, shares as JSON `{ name, paid }`); slides table rebuilt for the types `ramadhan` and `qurban`. The Ramadhan infaq book is an ordinary cash book chosen on the Ramadhan slide (`ref`), so no table of its own.
- [x] **Ramadhan & qurban** page (group Isi layar), tabs Ramadhan and Qurban, and the section `musiman` (tarawih screen minutes, committee contact). Ramadhan: 30-night generator from the first evening (estimate from the TV's Hijri calendar, declared starts included); generating again keeps each night number's names (a start moved by the isbat); names table; CSV `malam,imam,bilal,kultum,takjil`, all or nothing. Qurban: add an animal (default label "Sapi patungan 3"), seven or one seat, names and "Lunas", an empty name is an open seat.
- [x] Slides **Ramadhan** (tonight's night, else the coming one; the infaq book's collected total and balance when chosen) and **Qurban** (six animals a page, turning with the slide duration; open seats and the contact). Skipped when empty.
- [x] Tarawih: phase `tarawih` (dark, "Sholat tarawih", small clock) for `mizwala.tarawihMin` (default 60, 0 = off) after Isya's sholat, on an evening listed in the Ramadhan table or before a Ramadhan day by the Hijri calendar. Playlists are silent in it; "Uji di TV" and the preview offer it.
- [x] Sleep: section `tidur` on Tampilan (off by default; 22:00–03:00, wake 20 minutes before each prayer). Pure `lib/sleep.ts`: asleep in the window except from N minutes before each prayer to 30 minutes after it, and in any worship phase or tarawih; a test on the TV wakes it. The dark screen has only a small clock that moves every minute; slides and video stop. Audio playlists are not muted by sleep (they are scheduled on purpose).
- [x] Tests: nights (generator, moved start, tonight/next, tarawih evening), CSV, qurban parsing and pages, slides skipped when empty, tarawih phase, sleep windows (across midnight, wake, phases, off), admin API (make, save, import, clear; qurban; Ramadhan slide with its book, which cannot then be deleted), snapshot `info.nights` and `info.qurban`.
- [x] Browser check on `dev` (5176, started by the agent; the user's was not running): 30 nights made from the form (estimate 7 February 2027), names saved, a shared cow with two participants (one paid) and a goat; a Ramadhan slide added from the Slide form; both slides drawn in `/tv?preview`; tarawih phase in the preview; a temporary paired screen went to the sleep screen within seconds of turning sleep on for the current hour and woke when it was reset. Test data, slides, settings, and the screen removed.
- [ ] Check on the real TV: sleep screen and waking before a prayer; tarawih screen.

### 9. Release readiness
- [x] TV picks up a new build by itself (`tv/update.ts`): it compares its entry script with the one `/tv` serves, after each socket reconnect (a deploy closes sockets) and every 30 minutes, and reloads when online in the normal phase, at most once per build per 15 minutes (no loop when a slow network returns the cached page). The snapshot request reports `tv-4+<build hash>`, shown on Layar. Checked on two builds in a separate worktree with its own data: the paired TV moved from build A to B 16 s after the server came back, online, up to date.
- [x] Say that R2 media is not in the SQL backup: on the Backup page itself through the `backupNote` client slot (added on `main`, PR #16, at the user's request; `admin/BackupNote.tsx`), and also on the Media page and in the guide's Backup section.
- [ ] Decide on media export (spec open question 3): waiting for the user.
- [x] `src/project/installer.json` with title and Indonesian description; `RELEASE_USECASE=mizwala RELEASE_VERSION=… bun scripts/release.ts` builds and fits 3 MB.
- [x] Admin guide `/panduan` (public, server-rendered, pattern of `usecase/qris-bridge`), linked as "Panduan layar" under Bantuan in the admin sidebar: device and https, kiosk app (start URL, start on boot, autoplay, keep screen on; menu names left generic until the real-TV test), pairing, the clock and the "Jam perangkat belum benar" screen, sound and the "Suara diblokir" notice, offline, backup. Its stylesheet `src/project/guide.css` is linked from `src/project/head.tsx` on `/panduan` only. Test: `guide.test.ts`.
- [x] Full check on a fresh local database (scratch worktree, build, `vite preview` on 4318): admin created on `/setup`; every Mizwala page, Backup, and the guide rendered without alerts or console errors; a TV paired and showed a text slide within seconds, service worker in control; with the server stopped, the reloaded TV showed "Offline · konten tersimpan", the slide, and the prayer times. Installer package `mizwala-0.2.0.zip` built: Worker 294 KiB compressed. Scratch worktree removed.
- [ ] Full check on the real TV (with the phase 1 gate).

### 10. Optional: Android WebView APK (only if time allows)
- [ ] `android/` Gradle project: one activity, full-screen WebView, service workers and DOM storage on, `mediaPlaybackRequiresUserGesture = false`, keep screen on.
- [ ] Start on boot (`BOOT_COMPLETED` receiver); instance URL asked once (typed or scanned QR), stored.
- [ ] Back button and remote don't leave the display without a long press; reload on crash.
- [ ] Build a debug APK; user signs a release build. Check on the real TV: boot, offline reboot, autoplay.

### 11. Display templates (SPEC "Display templates")
- [x] Look at similar products (jamsholat.tv, ittaqo.com, masaj.id, Masjidbox, MAWAQIT). Their prayer times are about twice as tall as ours; most share one frame (photo, prayer bar, running text) with a small countdown.
- [x] Prototype: `prototypes/index.html` (picker, distance simulator) and `prototypes/tv.html` (full screen, driven by a TV remote). Four templates, seven palettes (three colourful ones, where each prayer has its own colour and the screen follows the next prayer), both orientations, every phase; iqomah time under each prayer, days to Ramadhan, a larger countdown in the last 15 minutes, a small shift every minute against burn-in. A long mosque name keeps its size and glides to its end and back, with rests (user's request).
- [x] The user keeps the three colourful palettes: Pelangi, Ceria, Langit.
- [x] The user's choices are in SPEC, all approved (decisions 1 to 9).
- [x] Pure rules first, with tests: iqomah times, the 15-minute rule, the next big day, template and palette lists (TC-06 to TC-08).
- [x] Settings `mizwala.template` and the wider `mizwala.palette`; migration `mizwala_0008_templates`: `template` and `palette` on `mizwala_screens`, and the old look kept where a screen exists (TC-04). `mizwala.layout` goes away.
- [x] Look per TV: `screens.ts` puts it in that screen's snapshot. The version is then per look, so `listScreens` compares each TV with its own (TC-01, TC-02, TC-03, TC-05).
- [x] TV: `tv/entry.tsx` split into data and one component per template; styles per template; every slide type, the syuruq banner, tarawih, sleep, pairing badge, and test badge in each.
- [x] Admin: template cards with live previews and palettes on Tampilan (landscape or portrait preview); the look per TV on Layar; a note for Fokus on Slide; the guide.
- [x] Browser check (TC-09), automated in headless Chromium on `/tv?preview`: 510 combinations of template, palette, orientation, time, phase, slide type (full cash book, qurban, kajian, long text), text scale, and long names, plus 120 with images, a poster, and a logo. No clipped or overlapping text, prayer times at least 4u, contrast at least 4.5:1.
- [x] Real flow on a build (`vite preview`): two TVs paired; a look chosen on Layar reached its TV in 0.1 s; the general look changed only the other TV; both "Konten terbaru"; with the server stopped both reloaded into their own look with "Offline · konten tersimpan". Test screens and settings removed.
- [x] Fokus redrawn (tiles, progress line, Terbit) and the palette Monokrom, prototype first (SPEC decision 10).
- [ ] The real TV from 5 to 10 m (TC-10).

## Log

- 2026-12-25: Released `mizwala/v0.4.0` (commit `348a3807ff`): the new Fokus, Monokrom, "Tampilkan jam iqomah", and the admin form fix. Check, all tests, CI, and the installer package (301 KiB compressed) passed before the tag was pushed alone. No GitHub Release made by hand, no deploy; not yet seen on a real TV.

- 2026-12-25: Setting "Tampilkan jam iqomah" on Tampilan layar. Admin forms take their columns from the card's width: selects stuck out of the card beside a preview. Measured on nine Mizwala pages (their first tab) at seven widths, 390 to 1920 px.

- 2026-12-25: Fokus redrawn and the palette Monokrom added; no migration. The first prototype fitted Roboto and Segoe UI but touched the tile's edge in San Francisco on the user's Mac, so sizes now also fit DejaVu Sans, the widest font tried. Browser check on a build (`/tv?preview`): 1,824 combinations of three fonts, both orientations, eight times of day (a Friday too), palettes, text scale, long name, Terbit on and off, and the last 15 minutes; nothing clipped or overlapping, prayer times at least 4u, contrast at least 4.5:1. Not yet seen on a real TV.

- 2026-12-23: Released `mizwala/v0.3.1` (commit `d8bb263ec6`): the corrected KEMENAG times. Check, all tests, and the installer package (301 KiB compressed) passed before the tag was pushed alone. No GitHub Release, no deploy.

- 2026-12-23: KEMENAG times corrected after comparing with the official tables (SIHAT, behind bimasislam.kemenag.go.id/jadwal-sholat: 69 cities, 4 months of 2027, 8,418 days). Up to v0.3.0 Dzuhur was 1 minute early almost every day, Maghrib 1 minute early on about 70% of days and 4–6 minutes early in highland areas, Terbit 1–7 minutes late. Now every time is within 1 minute and 96–99% are equal. "Dataran tinggi" is a choice, not a bundled list: 56 of 514 regencies are highland, but districts differ inside a regency (Boyolali is not, its district Selo is), so the page shows today's Maghrib both ways to compare with the official table of the district. The page warns when a Dzuhur or Maghrib correction is set, since an old one may now count double. The Muhammadiyah and MABIMS methods are unchanged and not compared with a table.

- 2026-12-23: Released `mizwala/v0.3.0` (commit `ae00e3f684`): the imam's name on the iqomah screen and phase 11. Check, all tests, and the installer package (300 KiB compressed) passed before the tag was pushed alone. No GitHub Release, no deploy; not yet seen on a real TV.

- 2026-12-22: Phase 11 built. The migration writes the settings table, so the plugin now runs after `settings`. `tv/entry.tsx` works out what to show and hands one `View` to `tv/templates.tsx`; sync and pairing moved unchanged to `tv/screen.ts`. The slide rotation lives above the templates (`useSlides`), since a full-screen slide replaces the template and must not restart it. Slides stop (not only hide) in the last 15 minutes and during phases, which also frees the video decoder. A qurban slide shows three animals a page (six when full screen). The admin preview keeps slides playing near a prayer unless "Mendekati adzan" is chosen.

- 2026-12-22: Phase 11 specified from the user's review of the prototype. A look per TV is part of that TV's snapshot rather than a second request, so it switches with the content and works offline.

- 2026-12-22: Compared SPEC with the code. The iqomah screen was missing the imam's name and now shows it, by the same rule as `{imam}`. SPEC marks the other parts that were never built.

- 2026-12-13: The user approved a note slot on `main`'s Backup page: `backupNote` in a client (PR #16, merged after all project branches passed). Mizwala's note links to the Media page. Media export with the backup (spec question 3) stays open.
- 2026-12-13: Phase 8. A night's date is the evening of its tarawih (night 1 = the evening before 1 Ramadhan), so the TV can tell a tarawih evening from the table alone; the Hijri calendar covers a year whose table was not made. Regenerating keys names by night number, since an isbat moves every date by a day but not who serves which night. Sleep keeps the screen awake from N minutes before each prayer to 30 minutes after (or the end of the phases), rather than only during phases, so a mosque with phases off still sees the prayer time. The qurban paid flag is shown on the TV as ✓.

- 2026-12-13: Phase 7. Durations are measured by the admin's browser and stored, because scheduling "end just before adzan" needs them and the TV must not wait for metadata to compute a timetable. Two adzan slots (Subuh and the rest) instead of one per prayer: Subuh's words differ, the others are the same call. The test upload showed that macOS gives M4A files the type `audio/x-m4a`, which the server refused: aliases and extensions now map to the known types (`canonicalMime`), on both sides.

- 2026-12-13: Released `mizwala/v0.1.0` (commit `5a86e697a`): branch pushed for the first time, tag pushed alone; the Release workflow passed (check, test, package) and uploaded the package to the installer's R2 bucket; the user saw Mizwala in the installer. No GitHub Release, no deploy.

- 2026-12-12: TV self-update (phase 9, first item), done before phase 7 at the user's request. The build is read from the page's hashed entry script rather than sent in the snapshot: no build step or starter change needed, and `dev` (unhashed sources) never reloads. Tested in a temporary worktree on port 4318 because the user's `dev` was running in this worktree.

- 2026-12-12: Admin sidebar grouped: Utama (Dashboard, Layar), Isi layar (Slide, Info masjid, Media), Sholat (Waktu sholat, Fase ibadah), Pengaturan (Tampilan layar, Logo & aplikasi, Pengaturan umum, Pengguna, Backup). Mizwala entries carry `group`; starter pages are regrouped, ordered, and "Pengaturan" renamed to "Pengaturan umum" through `nav` in `src/project/config.ts`, so no starter file changes.

- 2026-12-12: Phase 6. Posts were narrowed to kajian: announcements are text slides (phase 5) and the agenda already exists (phase 2). Quote groups were left out (one list, enabled or hidden). The snapshot carries the latest 60 Friday rows and kajian and 8 lines per book, never filtered by today's date, so its version changes only with the data. Book lines have no foreign key (backups restore table by table); the server deletes a book's lines with it. Media used as a kajian poster cannot be deleted, like media a slide uses. The 10 MB upload test got a 30 s limit after timing out once under a full parallel run.

- 2026-12-12: Phase 5. Every file uses the multipart upload (an image is one part), so there is one protocol to test. The manifest carries id, kind, type, and size, no SHA-256: hashing a large video in the browser costs memory, ids never change content, and the TV checks the size. R2 is touched only by Worker routes; a media row is deleted before its object, so a failed R2 delete leaves an orphan object, never a broken slide. Slides "relative to a prayer" are left out for now (time windows cover most uses); the theme's background image is dropped in favour of full-screen image slides. Fixed during the check: "0.1 MB" shown for an empty library, and a large image kept its pixels when the shrunk copy was heavier.

- 2026-12-12: Phase 4. Display and phase options are ordinary settings (sections `tampilan`, `fase`) so they reach the TV in the snapshot and appear on `/admin/settings` too; the Mizwala pages render the same fields with the starter's `SettingField` (`admin/SectionForm.tsx` repeats the core of the settings page's unexported `SectionCard`). "Uji di TV" is a read RPC that sends a JSON message on the screen sockets; it writes nothing. Phases never cross midnight. The pairing badge moved to the top right so it no longer covers the caption.

- 2026-12-12: Phase 3. The screen secret is an httpOnly cookie, not a bearer token in IndexedDB: the browser sends it with the snapshot request and the WebSocket upgrade (a browser cannot set headers on a socket), and script never sees it. Pairing codes are stored as they are (6 digits, 10 minutes, approval needs an admin), not hashed. The snapshot is kept in localStorage, not IndexedDB: it is small, and one synchronous write makes the switch atomic; media (phase 6) goes to Cache Storage as planned. `afterWrite` wakes screens only after writes that change what they show (Mizwala content, `saveSettings`, `brand*`), not after logins. A restored backup is not a plugin write: screens catch up on their next poll. The TV used to report the version it showed before a switch, so Layar said "Konten lama" until the next poll; it now reports again right after switching.

- 2026-12-12: Phase 2. Hijri corrections are declared month starts (the date isbat announces), not a 29/30 length per month: that is what administrators read in the news, and it needs no chain of lengths. The settings are visible on `/admin/settings` too (a `hidden` setting cannot be saved through the API), so both pages edit the same values. Pure modules shared by TV and admin moved to `src/features/mizwala/lib/`; the method list is its own module so `settings.ts` does not load `adhan`.

- 2026-12-12: User checked `/tv` in desktop Chrome over an ngrok HTTPS URL to `vite preview` (`__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.ngrok-free.app`; `vite.config.ts` is a `main` file). DevTools offline + reload: shell and JS from the service worker, clock and prayer times run, status "Offline · konten tersimpan". Failed requests were the expected ones (navigation and warm-up fetch of `/tv`, `/api/tv/time`, `favicon.ico`). Still open: the real TV (STB clock after a power cut, Fully Kiosk autostart).

- 2026-12-12: Phase 1 code done. Server time comes from `/api/tv/time` (explicit, testable) rather than the `Date` header. The slide SVG is small enough that Vite inlines it into the JS, so it is cached with the entry. `navigator.storage.persist()` returned false in desktop Chrome (normal for a site that is not installed); check it on the TV. Offline only works on a build (`preview` or deploy): `dev` serves unhashed `/src` modules the worker does not keep.

- 2026-12-12: Branch created. One instance per mosque (no SaaS); TV offline-first, internet only for setup and content sync. Snapshot version is the SHA-256 of the snapshot (ETag), not a stored counter, because `afterWrite` sees every plugin write including settings.
