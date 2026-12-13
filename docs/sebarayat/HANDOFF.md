# SebarAyat handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-sebarayat` on `usecase/sebarayat` (branched from `main` at `2103a7da9`), **not pushed** yet.
- Phase 0 (`9f2ba09e6`) and **Phase 1 (Image Mode MVP)** complete and verified (`init-project --check`, `bun run check`, `bun run test` 62/62 files, `bun run build`, and live browser QA on `localhost:5184`).
- Static Quran dataset built into `public/data/` (114 surahs + `surahs.json`, 6,236 verses, Kemenag RI + Uthmani + per-word QCF v2 glyphs & page numbers, 4.97 MB total). Public editor live at `/` via `spaPage`.

## Next

1. Start **Phase 2 (Image Mode full features & PWA)**:
   - 2.1 Curated verses & themes API + seed + "Acak ayat" & "Pilih dari daftar" modal.
   - 2.2 Word-range excerpt selector with waqf/mid-clause warning.
   - 2.3 Quick templates (7 presets) + local photo background (zoom/pan/overlay area) + surah name calligraphy.
   - 2.4 Step 3: Social media block & Logo above verse.
   - 2.5 Web Share with caption, floating mobile mini preview, `ID | EN` toggle, and Service Worker PWA.

## Good to know

- Worker name: `sebarayat`; Durable Object class alias: `SebarAyatDb` (kept as `Db` in source). Local data lives in `.wrangler/state/v3/do/sebarayat-SebarAyatDb/`.
- Image and video rendering must stay 100% client-side (`<canvas>` + WebCodecs + muxer). Never bundle QCF v2 fonts (604 `.woff2` files) or recitation MP3s into the Worker or DO SQLite.
- Run `bun run check`, `bun run test`, and `bun run init-project --check` inside `/Users/fadlee/Projects/websiap-starterkit-sebarayat` before committing.
- Patterns to copy (never import across branches): `usecase/mizwala` (R2 + service worker + public client app), `usecase/infaqlink` & `usecase/qris-bridge` (QRIS donations).
