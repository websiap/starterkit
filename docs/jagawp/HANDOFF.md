# Handoff: Jagawp

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-17)

- Branch: `usecase/jagawp`, worktree `../websiap-starterkit-jagawp`, from `main` at 87f68511c3.
- Current goal: phase 1, step 2 (the connector). Step 1, the `sites` plugin's base, is done.
- Uncommitted or half-done: none.
- Checks: `bun run check`, `bun run test` (563 passed), and `init-project --check` pass.
- The proof plugin is still installed and active on zaduna.my.id (key `~/.config/jagawp-proof/zaduna.json`), kept for the ACF PRO check. Ask the user to remove it after that check.

## Next

1. Phase 1, step 2 in `PLAN.md`: the connector in `wordpress/jagawp-connector/` (settings page, enrolment, command check with used-id store, `ping`, `forget`, zip build). Start from `wordpress/proof/plugin/`, which already verifies the payload format; TC-05 and TC-06 (shared test vectors with `src/features/sites/keys.ts`).
2. Then step 3 (enrolment API, connect dialog) and the rest of phase 1, in `PLAN.md`'s order.
3. When ACF PRO has a release: `bun wordpress/proof/send.ts send zaduna https://zaduna.my.id/wp-admin/admin-ajax.php state --refresh`.

## What exists

- `docs/jagawp/prototypes/`: phase 1 screens on the starter's prototype kit (`app-situs`, `site`, `app-pembaruan`, `batch`, `app-aktivitas`), fake data and rules in `assets/data.js` (storage key `jagawp-proto-v1`).
- `src/features/sites/`: migration `sites_0001_tables` (all 0.1 tables), `keys.ts` (Ed25519 pair, public key raw base64, private key PKCS #8 encrypted with AAD `sit_sites.private_key:<public key>`), `parseSiteAddress` in `contract.ts`, RPC `sitesList`, `sitesGet`, `sitesCreate` taking an `Actor` (admin only; others get nothing). No routes or screens yet.
- `src/project/config.ts`: Jagawp, `areas: 'combined'`, `notes` and `mcp` off. `home` is turned off in phase 1.
- `wordpress/dev/`: local WordPress (Docker Compose, wp-cli). `bun run wp:up` / `wp:reset` / `wp:down`; `bash wordpress/dev/wp.sh cli <wp-cli args>`.
- `wordpress/proof/worker/`: the temporary Worker used for the Cloudflare test (deleted after it). To repeat: `wrangler deploy` in that folder, `wrangler secret put PRIVATE_KEY` and `RUN_TOKEN` from stdin, call it with `Authorization: Bearer <token>`, then `wrangler delete`.
- `wordpress/proof/`: throwaway proof. `plugin/` answers signed `ping` and `state` on `admin-ajax.php?action=jagawp`; `send.ts` signs with WebCrypto Ed25519. Payload: JSON `{v, site, action, args, id (32 hex), exp}`, form fields `payload` and `sig` (base64). Not the connector; it gives refusal reasons for the test's sake.

## Good to know

- Minimum: PHP 8.3 and WordPress 6.4 (SPEC decision 7).
- Local WordPress: http://localhost:8091/wp-admin, `admin` / `admin`, WordPress 7.2, PHP 8.3. The proof plugin is mounted read-only from the worktree.
- Proof keys live outside the repo in `~/.config/jagawp-proof/<site>.json`.
- Only zaduna.my.id is still connected to ManageWP (user, 2026-12-17). Data ManageWP shows for the other sites is old.
- zaduna.my.id: WordPress 7.2, PHP 8.3.37 without the sodium extension, behind Cloudflare, with ACF PRO 6.8.13.1. A signed call takes about 0.7 s; a refreshed `state` 3.8 s.
- The proof zip was delivered as a private claude.ai artifact ("Jagawp proof plugin"), which builds the zip in the browser.
- ManageWP's Worker plugin can be downloaded from `https://downloads.wordpress.org/plugin/worker.zip` to look up how it solved a problem; do not copy it.
- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
