# Handoff: Jagawp

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-17)

- Branch: `usecase/jagawp`, worktree `../websiap-starterkit-jagawp`, from `main` at 87f68511c3. Pushed.
- Current goal: phase 0. SPEC is approved, but the user asked not to start building yet.
- Uncommitted or half-done: none.
- Checks: not run; documents only, no code yet.

## Next

1. Wait for the user's go.
2. `bun run init-project jagawp`, then the rest of phase 0. Ask before installing anything on zaduna.my.id.

## What exists

- Documents only. No plugin, config, or connector yet.

## Good to know

- Only zaduna.my.id is still connected to ManageWP (user, 2026-12-17). Data ManageWP shows for the other sites is old.
- zaduna.my.id: WordPress 7.2, PHP 8.3, behind Cloudflare, with ACF PRO. Good for testing a premium plugin and Cloudflare in front of the site.
- ManageWP's Worker plugin can be downloaded from `https://downloads.wordpress.org/plugin/worker.zip` to look up how it solved a problem; do not copy it.
- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
