# SebarAyat handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-sebarayat` on `usecase/sebarayat`, **not pushed** yet.
- Phases 0–4 complete (Image Mode `/`, Video Mode `/video`, static Kemenag RI + QCF v2 dataset, Admin Console).
- **Free-Plan caching (Opsi A) done**: DO in-memory cache (`WeakMap<SqlStorage, ...>`) in `src/features/sebarayat/server.ts` (invalidated on write) + Worker in-isolate 5-min TTL cache & `Cache-Control: public, max-age=300, stale-while-revalidate=3600` in `src/features/sebarayat/cache.ts` for `/api/sebarayat/curated` and `/api/sebarayat/reciters`. Verified with `bun run check`, `bun run init-project --check`, and `bun run test` (58/58).

## Next

1. **Opsi B on `main`**: cache `publicSettings()` in DO + Worker, remove unnecessary `LEFT JOIN users`, add Free-Plan rules to `AGENTS.md`, then sync `main` into `usecase/sebarayat`.
2. **Release `sebarayat/v0.1.2`** (when requested by user) after verifying installer package metadata.

## Good to know

- Worker name: `sebarayat`; Durable Object class alias: `SebarAyatDb` (kept as `Db` in source). Local data lives in `.wrangler/state/v3/do/sebarayat-SebarAyatDb/`.
- Image and video rendering must stay 100% client-side (`<canvas>` + WebCodecs + muxer). Never bundle QCF v2 fonts (604 `.woff2` files) or recitation MP3s into the Worker or DO SQLite.
- Run `bun run check`, `bun run test`, and `bun run init-project --check` inside `/Users/fadlee/Projects/websiap-starterkit-sebarayat` before committing.
- Patterns to copy (never import across branches): `usecase/mizwala` (R2 + service worker + public client app), `usecase/infaqlink` & `usecase/qris-bridge` (QRIS donations).
