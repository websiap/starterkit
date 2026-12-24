# Mizwala Spec

Status: built through phase 9 and released as `mizwala/v0.2.0` (written 2026-12-12, compared with the code 2026-12-22; parts marked **not built** are not in the code). The user has not formally reviewed it. Progress lives in [PLAN.md](./PLAN.md).

Mizwala is a mosque TV display: clock, prayer times, worship phases (adzan, iqomah, sholat), slides, running text, and mosque information, managed by the mosque's administrators from a phone. Branch `usecase/mizwala` builds it on this starter. The name comes from *mizwalah*, the sundial once used to find prayer times.

It is a product of its own. It does not reuse another product's name, text, themes, or assets.

## Goals

- **One instance per mosque.** One Worker, one Durable Object database, one R2 bucket, deployed for one mosque (by hand or through the installer). No tenants, no licences, no billing.
- **The TV runs offline.** After setup, the TV shows the clock, prayer times, worship phases, cached slides, cached audio, and running text with no network, for days. Internet is needed for the first setup and whenever the administrators want new content to reach the TV.
- **Offline-first sync.** Administrators change content from anywhere. A TV that is online receives the change within seconds (WebSocket). A TV that was offline catches up the next time it is online, even briefly (a phone hotspot).
- **Prayer times are computed on the TV**, from the mosque's coordinates and method, so they never need the network.
- Runs on the Cloudflare Free plan (R2 needs a payment method on the account, still within the free tier).

## Non-goals

- No SaaS, multi-mosque tenancy, licence keys, trials, or payments.
- Nothing that needs the TV's hardware or the mosque's local network: no local remote over WiFi, no USB/flash-drive import, no RTSP/ONVIF CCTV, no Bluetooth or ESP32 modules (RTC, relay, IR), no physical TV power off/on, no screen video recording. The optional APK (phase 10) covers only boot autostart, keeping the screen on, and autoplay.
- No offline editing: the admin panel is online only.
- No per-menu permissions or magic links in v1. Every administrator is an `admin` account; more can be added in `/admin/users`.

## Language

As the starter: code, comments, and docs in English; UI text and API errors in Indonesian. Table and feature names in English.

## Parts

1. **Admin panel** (`/admin`, the starter's SPA): the mosque's administrators sign in and edit everything below. Mobile first.
2. **TV display** (`/tv`): a `spaPage()` with its own client entry, opened full screen in a kiosk browser (Fully Kiosk Browser to start; the optional APK later). No user session: it authenticates as a paired screen.
3. **Service worker** (`public/tv-sw.js`): caches the `/tv` shell, its hashed assets, and media, so a TV that reboots offline starts again. It follows `usecase/catatbareng`'s `public/sw.js` (shell-only caching, generation counter, safe-response checks) and adds media with HTTP Range support.

## Pairing a screen

- The TV opens `/tv`. Not paired yet, it asks for a pairing code (`POST /api/tv/pair`). The Worker makes a random secret, sets it as an httpOnly cookie (`mizwala_screen`, 400 days, re-sent with every snapshot so it never expires on a screen that syncs), and passes only its SHA-256 to the database, with a new 6-digit code. The TV shows the code large with a QR code that links to `/admin/mizwala/layar?code=…`.
- An administrator opens that link (or types the code in **Layar**), names the screen, and approves: the pending hash becomes a screen. The TV polls `GET /api/tv/state` every 3 seconds and switches to its content once paired. No token travels after the code: the browser already holds the secret (pattern from `usecase/bimbel`'s kiosks).
- Pairing codes expire after 10 minutes, are used once, and are rate limited: 10 requests per client per 15 minutes (`reserveAttemptKeys`), at most 30 waiting codes. A code alone cannot pair anything: only a signed-in administrator approves.
- An administrator can rename or revoke a screen, and remove a revoked one. A revoked screen gets 401 and its socket is closed (4001); the TV **keeps showing its cached content** with a new code and QR in a corner until it is paired again (a revoked screen must not go dark during a prayer).
- Screen routes are public API routes (`access = 'public'`) that hash the cookie and let `screens.ts` check it; the WebSocket upgrade checks it too, and only from the page's own origin.

## Sync model

- `GET /api/tv/snapshot` (screen token) returns the whole content as one JSON document: settings, slides, schedules, data, running text, and a **media manifest** (id, kind, type, size; the file is `/api/tv/media/<id>`). Its version is the SHA-256 of that document, sent as an `ETag`; the TV asks with `If-None-Match` and gets 304 when nothing changed. No stored version counter, so no write can forget to bump one.
- The TV downloads the snapshot and every media file it does not have yet into Cache Storage, checks sizes, and only then switches to the new version (atomic: never half old, half new). Media no longer listed is deleted after the switch.
- While online the TV holds a WebSocket. The plugin's `afterWrite` hook (it runs after every plugin write method, with the method's name) sends "changed" to every screen socket after a Mizwala or settings write; the TV then asks for the snapshot. Without a socket the TV polls every 5 minutes and on every `online` event.
- The TV reports `version applied`, `last seen`, free storage, and app version on each sync; **Layar** shows them, so administrators can see which screens are behind.
- Storage: the TV calls `navigator.storage.persist()`. The admin panel shows total media size; uploads are refused above a budget (setting, default 2 GB) so a small STB is not filled.

## The clock

The TV can only be as right as its clock. Many Android STBs have no battery RTC: after a power cut with no network their clock restarts in the past.

- While online, the TV computes `offset = server time − device time` from the snapshot response and shows `device time + offset`. It stores the offset and the last server time seen (`lastGood`).
- Offline, it keeps using the stored offset. If the device time is earlier than `lastGood` (minus a margin), the clock was reset: the TV shows a full-screen notice "Jam perangkat belum benar. Sambungkan internet sebentar atau atur jam TV." instead of prayer times that would be wrong.
- Times are shown in the mosque's time zone (setting), never the device's.
- The spec recommends a TV or STB that keeps time without power, or a small UPS. Phase 1 tests the real device.

## Prayer times

- Computed in the browser with the `adhan` package (MIT). Methods: KEMENAG RI (Subuh 20°, Isya 18°), Muhammadiyah, MABIMS, Umm al-Qura, MWL, ISNA, Egypt, Karachi. Ihtiyat (default 2 minutes) and a per-prayer minute correction.
- **KEMENAG RI follows Kemenag's own tables** (SIHAT, shown on bimasislam.kemenag.go.id/jadwal-sholat): Dzuhur gets one minute more than the ihtiyat; Maghrib and Terbit are taken with the sun 1° below the horizon; prayers round up and Terbit rounds down. In districts Kemenag counts as **highland** the angle is 2° (Maghrib about 4 minutes later). The setting "Dataran tinggi" (`mizwala.highland`, off by default) is the mosque's to choose: the status is per district (kecamatan), not per regency, and does not follow from the coordinates. The page shows today's Maghrib both ways to compare with the official table.
- Inputs: latitude, longitude, time zone (WIB, WITA, or WIT; an explicit offset is **not built**), method. Imsak (10 minutes before Subuh) and Terbit shown optionally; a Dhuha time is **not built**.
- **Manual schedule (CSV)**: an uploaded table of dates and times overrides the computed times on the dates it lists; other dates use the method.
- **Hijri date**: tabular calculation on the TV with a global correction (−2…+2 days), and **declared month starts** for the government's isbat decision ("1 Ramadhan 1448 = 2027-02-09", within 3 days of the estimate): a declared start wins for 30 days or until the next one, and the days before it stay in the previous month. Islamic holidays built in; custom agenda days from a list.
- Tests compare the KEMENAG times with official tables of 16 places (`kemenag-table.testdata.ts`): never more than 1 minute apart, and at least 90% of the sampled days equal (96–99% over 69 cities when the rule was found).

## Worship phases

A state machine on the TV, from the prayer times and phase settings, recomputed every second from the clock:

| Phase | When | Shows |
|---|---|---|
| Normal | otherwise | theme with slides, next prayer and countdown |
| Menjelang adzan | N minutes before (setting) | large countdown, optional beep |
| Adzan | at the time, for N minutes (or the length of the adzan audio) | prayer name, optional adzan audio |
| Menjelang iqomah | per-prayer wait (0 = none) | large countdown, the imam's name (from the officers; left out when empty), "luruskan shaf" message |
| Sholat | N minutes | black screen with a small clock (option) or calm screen |
| Khutbah Jumat | Friday Dzuhur, N minutes | calm screen |
| Syuruq / Dhuha | after sunrise, N minutes | forbidden-time notice (optional sound **not built**) |

Defaults: 5 minutes before, adzan 4, iqomah Subuh 10 / Dzuhur 8 / Ashar 8 / Maghrib 5 / Isya 8, sholat 10, khutbah 30, syuruq 15. On Friday Dzuhur is labelled Jumat and goes adzan → khutbah → sholat. Syuruq is a banner on the normal screen, not a full screen. A master switch turns the phases off. Each phase has a "test on TV" button that sends a command over the WebSocket to the connected screens for 30 seconds (online only).

## Content

- **Theme**: 4 templates, 8 palettes, logo on/off, iqomah times on/off, text scale. No background image: a full-screen image slide covers it (phase 5). See "Display templates".
- **Slides**: image, video (MP4 H.264), quote, finance (totals and the latest lines), kajian, announcement (a text slide), daily officers, Friday officers, Ramadhan, qurban. YouTube and web pages are allowed but marked "butuh internet" and skipped while offline. Order by drag and drop; duration per slide; schedule (date range, weekdays, fixed hours; relative to a prayer is **not built**); exclusive slides; full-screen mode, which always keeps the clock, next prayer, and running text (choosing them is **not built**). Today's agenda shows in the caption or the running text; an agenda slide is **not built**.
- **Running text**: rows of label and text, with shortcodes filled on the TV: `{imam}`, `{muadzin}`, `{jumat}`, `{kas}`, `{quote}`.
- **Data**: daily imam and muadzin per weekday and prayer; Friday officers by date (khatib, imam, muadzin); finance books (opening balance, income and expense lines); kajian, agenda; quotes (one list, no groups). CSV import for officers (reuse the CSV pattern of `usecase/absensi`, `bimbel`, `event`, or `infaqlink`: pick one in phase 6).
- **Audio**: an adzan file for Subuh and one for the other prayers (Friday's Dzuhur included); the Adzan phase lasts as long as the file plus 10 s. Playlists (murottal, tarhim) scheduled relative to a prayer (end N minutes before adzan, start N minutes after sholat ends) or at a fixed time, on chosen weekdays; catch-up (join at the right second) when the TV starts in the middle, else skip that run; a stop command (online). Playlists are silent during adzan, iqomah, khutbah, and sholat; when two overlap, the upper one plays. The beep stays synthesized (Web Audio, no file). A file's length is read in the admin's browser at upload and stored; a playlist whose lengths are unknown cannot be saved. When the kiosk browser refuses autoplay, the TV says so and one remote key press or touch allows it.
- **Ramadhan**: imam, bilal, kultum, takjil per night (30-day generator and CSV), Ramadhan infaq book, dark screen during tarawih.
- **Qurban**: cattle groups of 7, single cattle, goats, paid flag; empty places shown as "slot tersedia" with the committee's contact.
- **Sleep schedule**: dark screen with a small clock at set hours (anti burn-in), woken N minutes before each prayer. Never a real power off.

## Display templates (phase 11)

Drawn in [prototypes/](./prototypes/index.html). When the prototype and this section disagree, this section wins.

**Templates.** Every template has a landscape and a portrait form, chosen by the shape of the screen, not by a setting.

| Key | Name | For |
|---|---|---|
| `mozaik` | Mozaik | tiles (bento): clock, countdown, slide, one tile per prayer |
| `panggung` | Panggung | the slide fills the screen; clock and prayers on solid panels |
| `fokus` | Fokus | minimal, for a large hall: giant clock, a tile with the countdown and a progress line since the previous adzan, one tile per prayer; shows no slides (the Slide page says so) |
| `klasik` | Klasik | prayer list at the side, slide beside it: today's layout with larger numbers |

**Palettes.** One colour: `zaitun`, `malam`, `pasir`, `kontras`, `monokrom` (black, grey, and white, with orange only for small marks; its adzan screen stays black, since a white one dazzles a dark hall at Subuh). Colourful: `pelangi`, `ceria`, `langit`, where each prayer has its own colour and the accent (countdown, titles, full-screen phases) follows the prayer under way, else the next one. Text on a filled colour has a contrast of at least 4.5:1.

**Same or different per TV.** The page Tampilan sets the template and palette for every TV. On **Layar**, a TV may have its own template, its own palette, or both; "Ikuti pengaturan umum" (the default) follows Tampilan, also when that changes later. Values not in the lists are refused: "Template tidak dikenal.", "Warna tidak dikenal." A change reaches that TV like any content change, and a revoked TV keeps what it had.

**Rules on every template**
- Prayer times are at least 4u high in font size (u = 1% of the screen's longer side), and the countdown is larger than they are. Nothing important sits in the outer 3% of the screen.
- Under each prayer: "Iqomah HH:MM", from the length of the adzan plus the wait. Left out when the phases are off, the wait is 0, or it is Friday's Dzuhur (khutbah). "Tampilkan jam iqomah" (`mizwala.showIqomah`, on by default) hides these times only; the countdown to the iqomah stays (user, 2026-12-25).
- From 15 minutes before a prayer until its phases start, slides (exclusive and full-screen ones too) disappear and the countdown grows. A longer "Menjelang adzan" simply takes over earlier.
- A full-screen slide (not in Fokus) covers everything but the clock, the countdown, and the running text.
- Slide text shrinks until it fits, to 60% of its normal size at most; a cash book first leaves out its latest lines. In a wide, low space lists take two columns.
- Imsak and Terbit show in Mozaik, Klasik, and portrait Panggung. Fokus shows Terbit only; with "Tampilkan Terbit" off its prayer times are larger. Landscape Panggung has no room for either.
- Syuruq is a strip in the place of the running text. The state of the connection shows only while offline, at the end of the running text. Today's agenda is always in the running text.
- A tile without content disappears and the others fill its place.
- The mosque's name keeps one size and one line. A longer name rests, glides to its end, rests, and glides back; one that fits never moves.
- The picture shifts by at most 0.35u every minute, against burn-in.
- Days to the next big day ("48 hari menuju Ramadhan"), from the Hijri calendar with its corrections.
- CSS stays within what old kiosk browsers know: no blur, `color-mix()`, or container queries. Fonts are the system's, and sizes leave room for ones wider than Roboto.

**Existing mosques.** A mosque that already has a screen keeps its look: `sidebar` and `portrait` become `klasik`, `bottom` becomes `panggung`, with the same palette. A new mosque starts with `mozaik` and `pelangi`.

**Decisions**
1. **Four templates and seven palettes** (user, 2026-12-22, after the prototype). An eighth palette, Monokrom, came with the new Fokus (decision 10).
2. **Slides hide 15 minutes before a prayer** (user, 2026-12-22). Fixed, not a setting.
3. **One look for all TVs, with an optional look per TV** (user, 2026-12-22).
4. **A long name glides at a fixed size** instead of shrinking (user, 2026-12-22).
5. **Defaults for new mosques: `mozaik` and `pelangi`** (user, 2026-12-22).
6. **"Ukuran huruf" applies only to slides and running text**, since the templates already fill the screen (user, 2026-12-22).
7. **Big days counted: Ramadhan, Idul Fitri, Idul Adha, within 60 days** (user, 2026-12-22). A holiday today takes the place of the count.
8. **A short name for the TV** (`mizwala.shortName`, optional, at most 40 characters) replaces the mosque's name on the TV only (user, 2026-12-22).
9. **In Panggung an image stands whole between the panels**, over a dimmed copy of itself; a video stands whole on a plain background, so a TV box never plays two (user, 2026-12-22).
10. **Fokus is redrawn in tiles instead of adding a fifth, similar template** (user, 2026-12-25, after the prototype). A mosque that uses Fokus sees the new look after its update.

**Acceptance** (Vitest unless marked)

| Id | Behaviour |
|---|---|
| TC-01 | Two TVs, one with its own template: their snapshots carry different looks and versions, and Layar shows both "Konten terbaru" after each has synced |
| TC-02 | "Ikuti pengaturan umum" follows a later change on Tampilan; a TV with its own look does not |
| TC-03 | An unknown template or palette is refused with its message; only an administrator may set one |
| TC-04 | The upgrade maps each old layout as above when a screen exists; a new database gets the new defaults |
| TC-05 | A snapshot stored by an older build still shows (general look) |
| TC-06 | Iqomah time: adzan length plus wait; absent for phases off, wait 0, and Friday's Dzuhur |
| TC-07 | Slides are hidden from 15 minutes before a prayer, not at 16 |
| TC-08 | Days to the next big day, across a Hijri year and with a declared month start |
| TC-09 | Browser check: every template, palette, orientation, and phase without clipped or overlapping text, with a long name and without slides |
| TC-10 | Browser check on the real TV from 5 to 10 m |

## Media storage

- R2 bucket `MEDIA` (created by `bun run deploy`, as in `usecase/absensi`). Keys are random; responses never show keys. Media served to screens by id with a screen token or a signed URL, `Cache-Control: immutable` (ids never change content).
- Images are resized in the admin's browser before upload (as `usecase/absensi` does for photos). Image and audio uploads use an `upload = { maxSize }` route.
- **Every file** is uploaded with R2 multipart (start with type and size, parts of 10 MiB through an `upload` route in any order, complete with the stored size checked; cancel aborts). An image is one part.
- Media rows live in the database; the files do not. **The starter's SQL backup does not contain R2 files.** v1 states this in the backup page's help; a media export is a later step if wanted.

## Data model (first cut; phases refine it)

Plugin `mizwala`, migrations `mizwala_0001_*`, RPC methods `mizwala*`.

| Table | Notes |
|---|---|
| `mizwala_screens` | `id`, `name`, `token_hash` (unique), `created_at`, `revoked_at`, `last_seen_at`, `applied_version`, `storage_free`, `app_version`; `template` and `palette` (null: as set on Tampilan) |
| `mizwala_pairings` | short-lived: `code` (6 digits, primary key), `token_hash`, `expires_at` (rowless) |
| `mizwala_media` | `id` (random, public), `kind` (image, video, audio), `name`, `mime`, `size`, `r2_key` (random, never shown), `upload_id` while unfinished, `ready`, `created_at`, `duration_s` (audio and video, measured at upload) |
| `mizwala_slides` | `id`, `position`, `type` (image, video, text, youtube, web; quote, finance, kajian, officers, friday; ramadhan, qurban), `media_id`, `title`, `body`, `url`, `duration_s` (null: video to its end), `exclusive`, `fullscreen`, `enabled`, `schedule` (JSON: dates, weekdays, time window), `ref` (the book of a finance slide, or the optional infaq book of a Ramadhan slide) |
| `mizwala_ticker` | `id`, `position`, `label` (≤ 40), `text` (1–300), `enabled` |
| `mizwala_officers_daily` | `weekday`, `prayer` (key), `imam`, `muadzin` |
| `mizwala_officers_friday` | `date`, `khatib`, `imam`, `muadzin` |
| `mizwala_books`, `mizwala_book_lines` | books (`name`, `opening`, `position`) and lines (`book_id`, `date`, `kind` in/out, `amount` in rupiah, `note`) |
| `mizwala_kajian` | `title`, `speaker`, `date`, `time`, `place`, poster `media_id` (announcements are text slides; the agenda is `mizwala_agenda`) |
| `mizwala_quotes` | `text`, `source`, `enabled` |
| `mizwala_schedule` | manual CSV prayer times per date (minutes after midnight; Imsak and Terbit nullable) |
| `mizwala_month_starts`, `mizwala_agenda` | declared Hijri month starts; the mosque's agenda days |
| `mizwala_audio_schedules`, `mizwala_audio_items` | playlists (`name`, `mode` before/after/fixed, `prayers` JSON, `at_min`, `offset_min`, `days` JSON, `catch_up`, `enabled`) and their files in order (`schedule_id`, `position`, `media_id`) |
| `mizwala_adzan` | `slot` (subuh, other) → `media_id` |
| `mizwala_ramadhan_nights` | `night` (1–30), `date` (the evening of its tarawih), `imam`, `bilal`, `kultum`, `takjil` |
| `mizwala_qurban` | `kind` (group of 7, cow, goat), `label`, `shares` (JSON `{ name, paid }` per seat; an empty name is an open seat), `position` |

Settings an administrator changes (mosque name = `site.title`, relabelled in `src/project/settings.overrides.ts`; address; coordinates, time zone, method, corrections, Hijri corrections, phase durations, theme, sleep schedule, media budget) go in `src/features/mizwala/settings.ts`, read through the starter's settings engine. They reach screens through the snapshot like everything else.

## Access

- Administrators: `admin` accounts. The `/admin` area holds every Mizwala page. `/app` is not used in v1 (members have nothing to do); `areas` stays default.
- Screens: screen token only, read-only, plus the status report on sync.
- Public site `/`: the starter's `home` for now. A public page with today's prayer times is a later option.

## Starter plugins

- Disabled: `notes`.
- Kept: `auth`, `settings`, `backup`, `site`, `brand` (the mosque's logo and app icon), `home`, `mail` (off until configured; used only for the starter's own mail), `mcp` (off by default).

## Optional APK (phase 10)

A small Android TV app (Kotlin, one activity with a WebView) that opens the instance's `/tv`:
- starts on boot (`BOOT_COMPLETED`), keeps the screen on, allows media autoplay, full screen;
- enables service workers, DOM storage, and media cache in the WebView;
- asks for the instance URL once (typed or scanned), then remembers it;
- built with Gradle in a separate folder (`android/`) of this branch, signed by the user. No Play Store release in scope.

Until then, Fully Kiosk Browser (or any kiosk browser with autostart and autoplay) is the supported shell.

## Open questions

1. Does the user's STB keep its clock across a power cut without network? (Phase 1 answers it.)
2. Which kiosk browser runs on the user's device with working service workers and autoplay? (Phase 1.)
3. Media export alongside the SQL backup: needed in v1?

Answered: portrait screens are in v1 (the layout "Tegak", phase 4; since phase 11 the shape of the screen decides). The proposals for display templates and the short name were approved (decisions 5 to 9 there).
