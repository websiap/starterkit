# Mizwala handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-mizwala` on `usecase/mizwala` (from `origin/main` at `195c1d196`). Local commits only, **not pushed**.
- Phase 1 checked in desktop Chrome, also over ngrok. **The real-TV check is still open** (user chose to go on with phase 2 meanwhile).
- Phases 2–5 are done and checked in a browser (PLAN.md); phase 5's offline playback from the worker cache still needs a build check. The user now runs `dev` on port 5176 in this worktree, so the agent's `preview` on 4317 was stopped (never both at once); it was started by the agent (ngrok host variable set) and stops when that session ends.
- Local data has a screen named "Utama" that the user paired (not the agent): leave it. The test browser's `/tv` is that screen.

## Next

0. Phase 6 (mosque information: officers, finance, kajian, quotes; fills the running text shortcodes). Before that, if the user agrees, stop `dev` and check phase 5 offline on a build (`preview`). The R2 bucket is created by `bun run deploy`: ask first. The real-TV check below can now also cover pairing by QR, live updates, and a phase cycle (shorten durations in Fase ibadah, or use Uji di TV).
1. Get the TV to the app over HTTPS (service workers need a secure origin; `localhost` only counts on the same machine). Options to ask the user about: a Cloudflare quick tunnel to `vite preview`, or a deploy to the user's Cloudflare account. Never without asking.
2. On the TV: load `/tv` online; WiFi off and reload; power cut with WiFi off (the clock question); autostart; audio autoplay (not built yet: add a test beep if the user wants it checked now).
3. Record the results in PLAN.md's Log, answer spec questions 1 and 2, decide with the user whether phase 2 starts as planned.

## Good to know

- Through ngrok: `bun run build && __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.ngrok-free.app bunx vite preview --port 4317 --strictPort`, then `ngrok http 4317`. Desktop Chrome passed this way (PLAN.md Log).
- Offline needs a build: use `bun run build && bunx vite preview --port 4317 --strictPort` in this worktree (port 4317 so it does not clash with other worktrees' servers). `dev` does not exercise the service worker.
- To test a reset clock in a browser: set `localStorage['mizwala.clock']` to `{"offsetMs":0,"lastGoodMs":<a time a year ahead>}` and reload.
- After the R2 binding was added, the user's `dev` server picked it up without a restart (uploads worked).
- Tailwind in `dev` may miss classes from a newly created file until a CSS change: `touch src/ui/style.css` (no content change) makes it rescan. The build always has them.
- Pairing by hand: open `/tv`, then `/admin/mizwala/layar` (admin / Password123!@#) and type the code. Revoke and remove test screens afterwards.
- Patterns to copy (never import across branches): `usecase/bimbel` (kiosk pairing), `usecase/catatbareng` (service worker, offline), `usecase/infaqlink` and `usecase/ruangtim` (WebSocket hooks), `usecase/absensi` (R2 binding and tests), `usecase/cms` (media library). Rate limiting: `reserveAttemptKeys` in `src/features/auth/server.ts`.
