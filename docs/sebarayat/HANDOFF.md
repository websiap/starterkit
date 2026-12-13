# SebarAyat handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-sebarayat` on `usecase/sebarayat` (branched from `main` at `2103a7da9`), **not pushed** yet.
- Phases 0 (`9f2ba09e6`), 1 (`a74e339cb`), 2 (`32c2d75f0`), 3 (`b92e8c0b6`), and **Phase 4 (Video Mode `/video`)** complete and verified (`init-project --check`, `bun run check`, `bun run test` 64/64 files, `bun run build`, and live browser MP4 export `Unduh .MP4 (0.4 MB)`).
- Core product is complete and 100% free & open: Image Mode (`/`), Video Mode (`/video` with WebCodecs + `mp4-muxer`), static Kemenag RI + QCF v2 dataset (`public/data/`, 4.97 MB, 0 R2), and Admin Console (`/app`, `/admin/sebarayat/ayat`, `/admin/sebarayat/qari`, `/admin/settings`).

## Next

1. **Phase 6 (Release gate)**: update `README.md` project section, run full production build & installer package verification (`RELEASE_USECASE=sebarayat ...`), or deploy/push when requested by the user.
2. **Phase 5 (Optional post-core modules, only if requested)**:
   - 5.1–5.2 Optional QRIS donation + Access Key paywall (off by default).
   - 5.3 Option A — Full self-hosted 604 QCF v2 `.woff2` font fetcher script (`scripts/fetch-qcf-fonts.ts`).

## Good to know

- Worker name: `sebarayat`; Durable Object class alias: `SebarAyatDb` (kept as `Db` in source). Local data lives in `.wrangler/state/v3/do/sebarayat-SebarAyatDb/`.
- Image and video rendering must stay 100% client-side (`<canvas>` + WebCodecs + muxer). Never bundle QCF v2 fonts (604 `.woff2` files) or recitation MP3s into the Worker or DO SQLite.
- Run `bun run check`, `bun run test`, and `bun run init-project --check` inside `/Users/fadlee/Projects/websiap-starterkit-sebarayat` before committing.
- Patterns to copy (never import across branches): `usecase/mizwala` (R2 + service worker + public client app), `usecase/infaqlink` & `usecase/qris-bridge` (QRIS donations).
