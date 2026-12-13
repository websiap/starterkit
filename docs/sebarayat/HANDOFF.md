# SebarAyat handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-sebarayat` on `usecase/sebarayat` (branched from `main` at `2103a7da9`), **not pushed** yet.
- Phases 0 (`9f2ba09e6`), 1 (`a74e339cb`), 2 (`32c2d75f0`), and **Phase 3 (Admin Console)** complete and verified (`init-project --check`, `bun run check`, `bun run test` 63/63 files, `bun run build`).
- Static Quran dataset in `public/data/` (114 surahs, 6,236 verses, Kemenag RI + Uthmani + QCF v2 glyphs, 4.97 MB). Full 3-step Image Mode editor live at `/`; Admin Console live at `/app`, `/admin/sebarayat/ayat`, `/admin/sebarayat/qari`, and `/admin/settings`.

## Next

1. Start **Phase 4 (Video Mode `/video`)**:
   - 4.1 `/video` public `spaPage` + Image ⇄ Video tab switcher preserving verse & design settings + reciter audio loader & Web Audio preview player with scrubber.
   - 4.2 Text display modes (*Per ayat*, *Sorot ayat dibaca*, *Frasa mengikuti bacaan*) + waqf-aware phrase splitter (`lib/phrases.ts` + tests) + word-by-word glow.
   - 4.3 Word & phrase timing (Quran.com API per-word timing, length estimator, interactive Tap-sync).
   - 4.4 Moving background (Ken Burns / gradient), local background video upload (MP4/WebM/MOV), and Video Cover (thumbnail) frame.
   - 4.5 Client-side video encoder (deterministic `<canvas>` + WebCodecs + muxer, Download & Share).

## Good to know

- Worker name: `sebarayat`; Durable Object class alias: `SebarAyatDb` (kept as `Db` in source). Local data lives in `.wrangler/state/v3/do/sebarayat-SebarAyatDb/`.
- Image and video rendering must stay 100% client-side (`<canvas>` + WebCodecs + muxer). Never bundle QCF v2 fonts (604 `.woff2` files) or recitation MP3s into the Worker or DO SQLite.
- Run `bun run check`, `bun run test`, and `bun run init-project --check` inside `/Users/fadlee/Projects/websiap-starterkit-sebarayat` before committing.
- Patterns to copy (never import across branches): `usecase/mizwala` (R2 + service worker + public client app), `usecase/infaqlink` & `usecase/qris-bridge` (QRIS donations).
