# Mizwala handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-mizwala` on `usecase/mizwala` (from `origin/main` at `195c1d196`). Local commits only, **not pushed**.
- Phase 1 checked in desktop Chrome, also over ngrok. **The real-TV check is still open** (user chose to go on with phase 2 meanwhile).
- Phase 2 code and tests are done (PLAN.md, phase 2). Open: a browser check of `/admin/mizwala/waktu` and `/tv` with saved settings.

## Next

0. Browser check of phase 2 (needs the user's `preview` on 4317 restarted with a new build, or their OK to restart it), then phase 3 (screens and sync).
1. Get the TV to the app over HTTPS (service workers need a secure origin; `localhost` only counts on the same machine). Options to ask the user about: a Cloudflare quick tunnel to `vite preview`, or a deploy to the user's Cloudflare account. Never without asking.
2. On the TV: load `/tv` online; WiFi off and reload; power cut with WiFi off (the clock question); autostart; audio autoplay (not built yet: add a test beep if the user wants it checked now).
3. Record the results in PLAN.md's Log, answer spec questions 1 and 2, decide with the user whether phase 2 starts as planned.

## Good to know

- Through ngrok: `bun run build && __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.ngrok-free.app bunx vite preview --port 4317 --strictPort`, then `ngrok http 4317`. Desktop Chrome passed this way (PLAN.md Log).
- Offline needs a build: use `bun run build && bunx vite preview --port 4317 --strictPort` in this worktree (port 4317 so it does not clash with other worktrees' servers). `dev` does not exercise the service worker.
- To test a reset clock in a browser: set `localStorage['mizwala.clock']` to `{"offsetMs":0,"lastGoodMs":<a time a year ahead>}` and reload.
- Patterns to copy (never import across branches): `usecase/catatbareng` (service worker, offline), `usecase/infaqlink` and `usecase/ruangtim` (WebSocket hooks), `usecase/absensi` (R2 binding and tests), `usecase/cms` (media library). Rate limiting: `reserveAttemptKeys` in `src/features/auth/server.ts`.
