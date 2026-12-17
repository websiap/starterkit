# Handoff: Jagawp

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-17)

- Branch: `usecase/jagawp`, worktree `../websiap-starterkit-jagawp`, from `main` at 87f68511c3.
- Current goal: phase 0, the rest of the proof.
- Uncommitted or half-done: none.
- Checks: `bun run check`, `bun run test` (558 passed), and `init-project --check` pass. The proof suite passes on the local WordPress and on zaduna.my.id, from this computer and from a deployed Worker (Cloudflare did not block it).
- The proof plugin is installed and active on zaduna.my.id (key `~/.config/jagawp-proof/zaduna.json`). Remove it when the proof is done.

## Next

1. The user reviews the prototypes: `python3 -m http.server -d docs/jagawp/prototypes 8080`, then http://localhost:8080. Fix SPEC or the prototype the same day for any disagreement. Phase 0 then exits.
2. ACF PRO's update through `admin-ajax.php`: wait for an ACF PRO release, then `bun wordpress/proof/send.ts send zaduna https://zaduna.my.id/wp-admin/admin-ajax.php state --refresh`. Phase 0 can exit without it if the user agrees; then it moves to phase 1's trial.
3. When the proof is over, ask the user to delete the proof plugin from zaduna.my.id.

## What exists

- `docs/jagawp/prototypes/`: phase 1 screens on the starter's prototype kit (`app-situs`, `site`, `app-pembaruan`, `batch`, `app-aktivitas`), fake data and rules in `assets/data.js` (storage key `jagawp-proto-v1`).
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
