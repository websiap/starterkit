# Handoff: Jagawp

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-17)

- Branch: `usecase/jagawp`, worktree `../websiap-starterkit-jagawp`, from `main` at 87f68511c3.
- Current goal: phase 1, step 4 (job queue in the alarm). Steps 1 to 3 are done.
- Uncommitted or half-done: none.
- Checks: `bun run check`, `bun run test` (578 passed, after merging the starter at 215e31c724), `init-project --check`, and `bun run connector:test` (local WordPress must be up) pass. Situs page checked in a browser at 1280 and 360 px: no console errors, no overflow.
- The proof plugin is still installed and active on zaduna.my.id (key `~/.config/jagawp-proof/zaduna.json`), kept for the ACF PRO check. Ask the user to remove it after that check.

## Next

1. Phase 1, step 4 in `PLAN.md`: the job queue in the `Db` alarm (copy flowkit's `engine.ts` and job claims), one job per site, at most four sites and 40 requests per alarm, the `unknown` rule. Then move the post-enrolment ping (now `waitUntil` in `routes/api/connector/enroll.ts`, 3 s delay) and Coba lagi onto it, and start the first sync after a successful ping.
2. Then the rest of phase 1, in `PLAN.md`'s order.
3. When ACF PRO has a release: `bun wordpress/proof/send.ts send zaduna https://zaduna.my.id/wp-admin/admin-ajax.php state --refresh`.

## What exists

- `docs/jagawp/prototypes/`: phase 1 screens on the starter's prototype kit (`app-situs`, `site`, `app-pembaruan`, `batch`, `app-aktivitas`), fake data and rules in `assets/data.js` (storage key `jagawp-proto-v1`).
- `src/features/sites/`: migration `sites_0001_tables` (all 0.1 tables), `keys.ts` (Ed25519 pair, public key raw base64, private key PKCS #8 encrypted with AAD `sit_sites.private_key:<public key>`), `parseSiteAddress` in `contract.ts`, RPC `sitesList`, `sitesGet`, `sitesCreate` taking an `Actor` (admin only; others get nothing). No routes or screens yet.
- `src/features/sites/`: also `http.ts` (Worker: token, hash, actor), `remote.ts` (DO: signed call, failure messages), routes `/api/sites` (GET, POST), `/api/sites/:id` (GET, DELETE), `/api/sites/:id/code` and `/ping` (POST), `/api/connector/enroll` (no session), pages `/app/situs` (`app/SiteList.tsx`, `app/SiteDialogs.tsx`) with `/`, `/app`, `/admin` redirecting there. Tests: `sites.test.ts` (keys, input, vectors), `connect.test.ts` (API flows against a fake site made with `vi.spyOn(globalThis, 'fetch')`).
- Protocol (`src/features/sites/protocol.ts`, mirrored in `wordpress/jagawp-connector/includes/protocol.php`; vectors in `wordpress/jagawp-connector/tests/vectors.json`, checked by both sides):
  - Connection code: `jagawp1.` + base64url JSON `{v: 1, d: dashboard origin, s: site id (int), k: public key, t: token (64 hex)}`. The connector accepts an `http://` dashboard only when `wp_get_environment_type()` is `local`.
  - Enrolment: the connector posts JSON `{token, site, home_url, ajax_url, user, wp, php, connector}` to `<d>/api/connector/enroll`, no redirects, 20 s. 200 means accepted; it then stores the key (replacing an old one). Otherwise it shows the answer's `error` text, or "Dashboard menolak koneksi (HTTP n)."
  - Commands: form fields `payload`, `sig` to `admin-ajax.php?action=jagawp`. Refusals are 403 `{ok: false, error: 'refused', reason}`, reason one of `not_connected`, `malformed`, `signature`, `site`, `expired`, `action`, `replay`. Actions now: `ping` (`wp`, `php`, `db`, `connector`, `multisite`) and `forget`.
- `wordpress/jagawp-connector/`: connector 0.1.0. `bun run connector:build` writes `public/connector/jagawp-connector.zip` (gitignored; runs before `dev` and `build`). `bun run connector:test` runs `tests/vectors.php` in WordPress and `tests/e2e.ts` (a fake dashboard on this computer, reached from Docker as `host.docker.internal`); it leaves the local site disconnected.
- `src/project/config.ts`: Jagawp, `areas: 'combined'`, `notes` and `mcp` off. `home` is turned off in phase 1.
- `wordpress/dev/`: local WordPress (Docker Compose, wp-cli). `bun run wp:up` / `wp:reset` / `wp:down`; `bash wordpress/dev/wp.sh cli <wp-cli args>`.
- `wordpress/proof/worker/`: the temporary Worker used for the Cloudflare test (deleted after it). To repeat: `wrangler deploy` in that folder, `wrangler secret put PRIVATE_KEY` and `RUN_TOKEN` from stdin, call it with `Authorization: Bearer <token>`, then `wrangler delete`.
- `wordpress/proof/`: throwaway proof. `plugin/` answers signed `ping` and `state` on `admin-ajax.php?action=jagawp`; `send.ts` signs with WebCrypto Ed25519. Payload: JSON `{v, site, action, args, id (32 hex), exp}`, form fields `payload` and `sig` (base64). Not the connector; it gives refusal reasons for the test's sake.

## Good to know

- Minimum: PHP 8.3 and WordPress 6.4 (SPEC decision 7).
- Local WordPress: http://localhost:8091/wp-admin, `admin` / `admin`, WordPress 7.2, PHP 8.3, environment type `local`. The proof plugin and the connector are mounted read-only from the worktree.
- The whole connect flow cannot run locally yet: the dashboard requires `https://` site addresses, and the local WordPress is `http://localhost:8091`; the container also cannot reach the dev server on `localhost`. The API flow is covered by `connect.test.ts`, the connector by `connector:test`. A real end-to-end run needs a deployed Worker and an HTTPS site (zaduna.my.id at the trial), or a tunnel.
- Local dev data has a pending site "Zaduna" that this session did not make; leave it unless the user says otherwise.
- `steps(...)` methods must take `ctx.write` before they look at their arguments: `tests/backup-lock.test.ts` calls every write method with none and expects it to wait for the lock.
- Browser checks: Playwright installed in the session scratchpad (not the project), with `executablePath` set to `~/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell`.
- `tsc` checks `wordpress/**/*.ts` too, without Bun's types: use `node:` APIs there, not `Bun.*` or `import.meta.dir`.
- Proof keys live outside the repo in `~/.config/jagawp-proof/<site>.json`.
- Only zaduna.my.id is still connected to ManageWP (user, 2026-12-17). Data ManageWP shows for the other sites is old.
- zaduna.my.id: WordPress 7.2, PHP 8.3.37 without the sodium extension, behind Cloudflare, with ACF PRO 6.8.13.1. A signed call takes about 0.7 s; a refreshed `state` 3.8 s.
- The proof zip was delivered as a private claude.ai artifact ("Jagawp proof plugin"), which builds the zip in the browser.
- ManageWP's Worker plugin can be downloaded from `https://downloads.wordpress.org/plugin/worker.zip` to look up how it solved a problem; do not copy it.
- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
