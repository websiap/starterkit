# SebarAyat handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-sebarayat` on `usecase/sebarayat` (branched from `main` at `2103a7da9`), **not pushed** yet.
- Phase 0 (0.1–0.4) complete: `init-project` applied, `AGENTS.project.md`, `SPEC.md`, `PLAN.md`, `HANDOFF.md` written, `src/project/` configured (`home` & `notes` disabled, `areas: 'combined'`), and initial `sebarayat` plugin (`sebarayat_0001_init`, settings, placeholder routes, tests) scaffolded and verified.
- Decisions settled: Kemenag RI translation, static JSON assets (`public/data/`) without R2, Option B for QCF v2 fonts (Quran Foundation CDN default + Admin URL override; Option A full self-host noted for Phase 5.3), full free & open access (paywall deferred to Phase 5).

## Next

1. Start Phase 1: reference parser (`lib/reference.ts`), static Kemenag RI surah JSON builder (`public/data/`), QCF v2 font loader (Option B, Quran Foundation CDN), Canvas 2D renderer, and Image Mode MVP (`/`).

## Good to know

- Worker name: `sebarayat`; Durable Object class alias: `SebarAyatDb` (kept as `Db` in source). Local data lives in `.wrangler/state/v3/do/sebarayat-SebarAyatDb/`.
- Image and video rendering must stay 100% client-side (`<canvas>` + WebCodecs + muxer). Never bundle QCF v2 fonts (604 `.woff2` files) or recitation MP3s into the Worker or DO SQLite.
- Run `bun run check`, `bun run test`, and `bun run init-project --check` inside `/Users/fadlee/Projects/websiap-starterkit-sebarayat` before committing.
- Patterns to copy (never import across branches): `usecase/mizwala` (R2 + service worker + public client app), `usecase/infaqlink` & `usecase/qris-bridge` (QRIS donations).
