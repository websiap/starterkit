# SebarAyat handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-sebarayat` on `usecase/sebarayat` (branched from `main` at `2103a7da9`), **not pushed** yet.
- Phases 0 (`9f2ba09e6`), 1 (`a74e339cb`), and **Phase 2 (Image Mode full features & PWA)** complete and verified (`init-project --check`, `bun run check`, `bun run test` 63/63 files, `bun run build`, and live browser QA on `localhost:5184`).
- Static Quran dataset in `public/data/` (114 surahs, 6,236 verses, Kemenag RI + Uthmani + QCF v2 glyphs, 4.97 MB). Full 3-step Image Mode editor live at `/` with curated verses, word-range excerpts, 7 templates, local photo background, Social & Logo block, Web Share, `ID | EN`, and `public/sebarayat-sw.js`.

## Next

1. Start **Phase 3 (Admin Console)**:
   - 3.1 Admin CRUD for curated verses (`/admin/sebarayat/ayat`) with `DataTable`, `FormSheet`, `ConfirmDialog`, and bulk-seed button.
   - 3.2 Admin CRUD for reciters (`/admin/sebarayat/qari`) and review `/admin/settings`.
   - 3.3 Usage counters (`POST /api/sebarayat/hit`) and `StatCard` summary on `/app` & `/admin`.
2. Then **Phase 4 (Video Mode `/video`)**: reciter audio player, phrase splitting & word timing, moving background/cover, and client-side WebCodecs encoder.

## Good to know

- Worker name: `sebarayat`; Durable Object class alias: `SebarAyatDb` (kept as `Db` in source). Local data lives in `.wrangler/state/v3/do/sebarayat-SebarAyatDb/`.
- Image and video rendering must stay 100% client-side (`<canvas>` + WebCodecs + muxer). Never bundle QCF v2 fonts (604 `.woff2` files) or recitation MP3s into the Worker or DO SQLite.
- Run `bun run check`, `bun run test`, and `bun run init-project --check` inside `/Users/fadlee/Projects/websiap-starterkit-sebarayat` before committing.
- Patterns to copy (never import across branches): `usecase/mizwala` (R2 + service worker + public client app), `usecase/infaqlink` & `usecase/qris-bridge` (QRIS donations).
