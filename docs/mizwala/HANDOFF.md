# Mizwala handoff

## Status

- Worktree: `../websiap-starterkit-mizwala` on `usecase/mizwala`, tracking `origin/usecase/mizwala`. Latest released tag: **`mizwala/v0.4.0`** (2026-12-25, commit `348a3807ff`; phases 1–9 and 11).
- **Preparing `0.4.1` (not tagged yet):** the branch already carries starter `main` up to `38c03d5139` (three new starter migrations: `auth_0006_verified_emails`, `auth_0007_google_waiting`, and `mcp_0004_token_names`; no Mizwala migration). Added `src/features/mizwala/upgrade.test.ts` (rewinds to `mizwala/v0.4.0`, seeds accounts, settings, Google identities, recovery codes, brand assets, MCP grants, and all 18 Mizwala data tables, then runs `applyMigrations`) and `src/project/release-notes.md` (`## 0.4.1`).
- **In `0.4.1` (from starter updates):** admin password confirmation for admin account changes and turning that rule off, rate limiting on wrong current passwords during password changes, adding members by Google email in Google-only mode, MCP install guide and named/expiring manual tokens on Koneksi MCP, table search/filter race fix, mobile menu/drawer close on select, and clean cross-area page navigation. The local DM Sans font change was already in `v0.4.0` (and `/tv` uses system fonts only).
- **New in v0.4.0:** Fokus redrawn in tiles with a progress line and Terbit, the palette Monokrom, the setting "Tampilkan jam iqomah", and admin forms that no longer overflow their card (SPEC, "Display templates", decision 10). No migration. Mosques that use Fokus see the new look after updating. Checked in a browser only.
- **New in v0.3.1:** KEMENAG prayer times corrected against the official tables, with the setting "Dataran tinggi" (PLAN Log, 2026-12-23). v0.3.0 and older show Maghrib too early: installed mosques should update before Ramadhan (about 8 February 2027), check old Dzuhur and Maghrib corrections, and choose the area type on Waktu sholat.
- **New in v0.3.0:** the imam's name on the iqomah screen, and phase 11, display templates, checked in a browser only: the real-TV check (TC-10) is open. Existing mosques keep their look through migration `mizwala_0008_templates`; new ones start with Mozaik and Pelangi.
- Phases 2–9 are done and checked in a browser (PLAN.md), except phase 9's open decision on media export (spec question 3). **The real-TV check is still open** (phase 1 gate; phase 7's autoplay and offline audio; phase 8's sleep and tarawih screens).
- On the Mac, the user sometimes runs `dev` on port 5176 in this worktree: check before starting another server, and never start `preview` at the same time.
- Local data on the Mac has a screen named "Utama" that the user paired (not the agent), the user's images, and three of the user's slides (two images, one text): leave them. The agent's browser profile (chrome-devtools-axi) is **not** paired with 5176 (phase 8 paired a temporary "Uji tidur" screen and removed it).

## Next

0. Finish release `0.4.1`: push the release-prep commits on `usecase/mizwala` and tag `mizwala/v0.4.1` when the user asks (note: this version adds three starter migrations, so existing databases cannot roll back to `0.4.0`).
0. Phase 11: look at the four templates on the real TV from 5 to 10 m.
0. Ask the user about media export alongside the SQL backup in v1 (spec question 3; the agent suggests leaving it out), and which parts marked **not built** in SPEC they want. Then the real-TV test, and phase 10 (APK) if the kiosk browser falls short. Commits, pushes, and tags only on request.
1. Real TV: get it to the app over HTTPS (service workers need a secure origin): a Cloudflare quick tunnel to `vite preview`, or a deploy to the user's account (`bun run deploy` creates the R2 bucket). Never without asking.
2. On the TV: load `/tv` online; WiFi off and reload; power cut with WiFi off (the clock question); autostart; autoplay in the kiosk app (set an adzan file and use Fase ibadah → Uji di TV → Adzan); a playlist ending at adzan, offline; sleep for the current hour then waking before a prayer; Uji di TV → Tarawih.
3. Record the results in PLAN.md's Log and answer spec questions 1 and 2.

## Good to know

- TV code since phase 11: `tv/entry.tsx` (what to show), `tv/screen.ts` (clock, sync, pairing, preview messages), `tv/templates.tsx`, `tv/slides.tsx` (rotation, slide types, fit to size), `tv/style.ts`, `tv/palettes.ts`. Template and palette lists: `lib/look.ts`. To see a moment in the preview tab, post `{ type: 'mizwala-preview', settings, slides, ticker, info, phase, near }`.

- Through ngrok: `bun run build && __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.ngrok-free.app bunx vite preview --port 4317 --strictPort`, then `ngrok http 4317`. Desktop Chrome passed this way (PLAN.md Log).
- The guide is at `/panduan` (public). Its kiosk steps use generic names: fill in the real menu names after the real-TV test.
- Offline needs a build: use `bun run build && bunx vite preview --port 4317 --strictPort` in this worktree (port 4317 so it does not clash with other worktrees' servers). `dev` does not exercise the service worker.
- Headless Chromium on Linux/WSL hangs on every http page (not on `file://`) while it waits for the system keyring: start it with `--password-store=basic`.
- To test a reset clock in a browser: set `localStorage['mizwala.clock']` to `{"offsetMs":0,"lastGoodMs":<a time a year ahead>}` and reload.
- After the R2 binding was added, the user's `dev` server picked it up without a restart (uploads worked).
- Tailwind in `dev` may miss classes from a newly created file until a CSS change: `touch src/ui/style.css` (no content change) makes it rescan. The build always has them.
- The agent's browser profile already holds a paired screen cookie for `localhost:4317` (from an earlier session), so `/tv` there opens paired. Date inputs: automation cannot type into them; set the value with the native setter and an `input` event.
- To test something on a build while the user's `dev` runs here: `git worktree add --detach <scratch dir> HEAD`, clone `node_modules` (`cp -c -R`), copy `.dev.vars`, build, and `vite preview` on another port (4318); it has its own empty data (create the admin on `/setup`). Remove the worktree afterwards.
- Pairing by hand: open `/tv`, then `/admin/mizwala/layar` (admin / Password123!@#) and type the code. Revoke and remove test screens afterwards.
- Patterns to copy (never import across branches): `usecase/bimbel` (kiosk pairing), `usecase/catatbareng` (service worker, offline), `usecase/infaqlink` and `usecase/ruangtim` (WebSocket hooks), `usecase/absensi` (R2 binding and tests), `usecase/cms` (media library). Rate limiting: `reserveAttemptKeys` in `src/features/auth/server.ts`.
- Audio in a desktop browser: Chrome refuses autoplay until the page had a click, so the TV shows the red "Suara diblokir" notice; click the page once. To see what plays, patch `HTMLMediaElement.prototype.play` in `page.evaluate` to keep the element in `window.__audio`. Test M4A files: make a WAV with Python and convert with `afconvert -f m4af -d aac` (macOS reports them as `audio/x-m4a`, now accepted).
- chrome-devtools-axi: `fillform` with several fields left React inputs empty once; `fill` one field at a time (fresh uid from `snapshot` each time) worked. To see one slide type without waiting for the user's slides, open `/tv?preview` in its own tab and `window.postMessage({ type: 'mizwala-preview', settings, slides: [one], info, phase }, location.origin)` from that tab.
- ego-browser waits can be slow (a click call took ~12 s once): sample state in a loop with timestamps before concluding a timer misfired.
