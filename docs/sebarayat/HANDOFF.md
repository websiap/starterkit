# SebarAyat handoff

## Where the work stands (2026-12-31)

- Branch `usecase/sebarayat` of the starter's repository, in its own worktree `../websiap-starterkit-sebarayat`.
- Latest released tag: `sebarayat/v0.1.4` on commit `5c5edc71e5` (2026-12-26). Phases 0 to 4 of [PLAN.md](PLAN.md) are complete.
- Prepared locally for `0.1.5` (not pushed, not tagged yet): merged the newest starter (`main` `38c03d5139`), added `src/features/sebarayat/upgrade.test.ts` (rewinds to the exact `sebarayat/v0.1.4` schema and verifies all starter and `sebarayat` rows stay intact across `auth_0007_google_waiting` and `mcp_0004_token_names`), and added `src/project/release-notes.md` (`## 0.1.5`).
- New in 0.1.5 (from starter): admin confirmation with own password for admin account changes (`auth.confirmAdminChanges`, default on), attempt limit for wrong old password on password change, adding a member by Google email in Google-only mode (`auth_0007_google_waiting`), and the `Pengguna` table search/filter race fix. (`mcp_0004_token_names` also runs in DB history even though `mcp` is disabled in `src/project/config.ts`.)
- `sebarayat/v0.1.4` already served DM Sans locally instead of Google Fonts. Verse calligraphy still loads QCF v2 fonts from `verses.quran.foundation` (configurable via `sebarayat.qcfFontBaseUrl`), Quran text/translation come from static `public/data/`, and recitation audio streams from `everyayah.com` / `api.quran.com` (`verses.quran.com`).

## Next

1. Review, push, and tag `sebarayat/v0.1.5` when ready.
2. Try an export on a real iPhone (Safari) and a real Android phone: not proven yet, see below.
3. After that: phase 6 (release gate) in PLAN; phase 5 is optional.

## What exists

- One plugin, `src/features/sebarayat/`: public editors (`app/editor/`), rendering and export (`editor/`), pure logic (`lib/`), admin pages (`admin/`).
- Upgrade test: `src/features/sebarayat/upgrade.test.ts` covers `sebarayat/v0.1.4` -> `0.1.5` for `users`, `settings`, `auth_google_identities`, `auth_recovery_codes`, `auth_verified_emails`, `brand_assets`, `mcp_grants`, `sebarayat_curated`, `sebarayat_reciters`, and `sebarayat_hits`.
- Release notes: `src/project/release-notes.md`.
- Making a video, in `editor/`: `videoPlan.ts` chooses the way, `encodeVideo.ts` does it, `webmDuration.ts` adds the length `MediaRecorder` leaves out of a WebM, `renderVideoFrame.ts` draws a frame. Tests with a faked browser: `video.test.ts`.
- The order: WebCodecs with H.264, else VP9, and AAC, else Opus, always in an MP4; when the video or the sound cannot be encoded that way, `MediaRecorder` (takes as long as the video lasts); otherwise a message before the work starts. A video with recitation is never made without its sound.
- `/video` has no language switch (the user's choice); its page text is Indonesian. Only the two export messages follow the language chosen on `/` (`loadLang` in `app/editor/i18n.ts`).
- Verses and fonts, in both editors: `app/editor/useVerses.ts` gives the chosen verses and their state (`loading`, `ready`, `data_failed`, `font_failed`) with `retry`; `VersesNotice.tsx` shows it over the empty preview. `editor/qcf.ts` loads the fonts (20 s limit), and its `qcfFont` throws for a page that is not loaded: every Arabic verse word on a canvas gets its font there, and there is no fallback font for verse text.
- Unduh and Bagikan draw a new picture from the state of the current verse; they never copy the preview. A finished video belongs to its verses and is not offered after a change of verse.
- Public lists are cached in the Durable Object and the Worker (`server.ts`, `cache.ts`).

## Good to know

- Trying the fonts by hand: block `verses.quran.foundation` in the browser's network tools. After an edit of `qcf.ts`, reload the page: Vite may give a script of your own a second copy of the module, with no fonts in it.
- The surah title ("سُورَةُ ...") is not verse text: it is drawn as one line in Amiri or the device's own Arabic font (no Arabic font is bundled), so it looks different per device but cannot overlap.
- Worker name `sebarayat`; Durable Object alias `SebarAyatDb` (the class stays `Db` in the source). No R2 bucket is bound in `wrangler.jsonc`.
- Rendering stays on the device. Never bundle the QCF v2 fonts or recitation MP3s, and never change a verse or a translation.
- Codecs differ per browser: Chrome on Windows has H.264 and AAC; Chromium on Linux (Playwright) has no AAC, so it makes H.264 with Opus. A video with VP9 or Opus may not play in every app or on older phones.
- Not proven: Safari, Firefox, Android, a real phone, 1080p, and a long video. The recorder path was tried by taking `VideoEncoder` away in Chromium and Windows Chrome. It needs the tab to stay visible: a hidden tab freezes the picture.
- "Frasa mengikuti bacaan": the first phrase of a video without a cover is shown whole from the start (only the glow follows the recitation); the next phrases still appear word by word. The user wants it so.
- "Buat video" waits until the recitation is loaded; before, a quick click gave a silent video or the recitation of the verse before.
- Do not run `bun run dev` and `bun run preview` at the same time (shared local data in `.wrangler/state`).
