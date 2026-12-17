# Handoff: Jagawp

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-17)

- Branch: `usecase/jagawp`, worktree `../websiap-starterkit-jagawp`, from `main` at 87f68511c3.
- Current goal: phase 0, the proof on zaduna.my.id.
- Uncommitted or half-done: none.
- Checks: `bun run check`, `bun run test` (558 passed), and `init-project --check` pass. The proof suite passes on the local WordPress.

## Next

1. Proof on zaduna.my.id: only after the user's yes. Upload `wordpress/proof/plugin/` as a zip, run `bun wordpress/proof/send.ts keygen zaduna`, paste the code in Tools > Jagawp Proof, then `suite zaduna https://zaduna.my.id/wp-admin/admin-ajax.php` and `send zaduna … state --refresh` to see ACF PRO's update. The call from a deployed Worker (Cloudflare to Cloudflare) needs a deploy, which needs the user's explicit request. Delete the proof plugin afterwards.
2. Prototypes of phase 1's screens (site list, site page, updates, batch progress).

## What exists

- `src/project/config.ts`: Jagawp, `areas: 'combined'`, `notes` and `mcp` off. `home` is turned off in phase 1.
- `wordpress/dev/`: local WordPress (Docker Compose, wp-cli). `bun run wp:up` / `wp:reset` / `wp:down`; `bash wordpress/dev/wp.sh cli <wp-cli args>`.
- `wordpress/proof/`: throwaway proof. `plugin/` answers signed `ping` and `state` on `admin-ajax.php?action=jagawp`; `send.ts` signs with WebCrypto Ed25519. Payload: JSON `{v, site, action, args, id (32 hex), exp}`, form fields `payload` and `sig` (base64). Not the connector; it gives refusal reasons for the test's sake.

## Good to know

- Minimum: PHP 8.3 and WordPress 6.4 (SPEC decision 7).
- Local WordPress: http://localhost:8091/wp-admin, `admin` / `admin`, WordPress 7.2, PHP 8.3. The proof plugin is mounted read-only from the worktree.
- Proof keys live outside the repo in `~/.config/jagawp-proof/<site>.json`.
- Only zaduna.my.id is still connected to ManageWP (user, 2026-12-17). Data ManageWP shows for the other sites is old.
- zaduna.my.id: WordPress 7.2, PHP 8.3, behind Cloudflare, with ACF PRO.
- ManageWP's Worker plugin can be downloaded from `https://downloads.wordpress.org/plugin/worker.zip` to look up how it solved a problem; do not copy it.
- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
