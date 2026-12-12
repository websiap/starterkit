# Hookline handoff

## Where the work stands

- Branch `usecase/hookline`, worktree `../websiap-starterkit-hookline`, created from `main` at `195c1d196`. Not pushed.
- Only the documents exist: [SPEC.md](SPEC.md) and [PLAN.md](PLAN.md) (draft, awaiting the owner's review). No code, `init-project` not run yet.

## Next

PLAN Phase 0, step 0.1 (`bun run init-project hookline`), after the owner approves the spec.

## Good to know

- Hookline is for self-hosted use: one instance, one workspace. No tenants, billing, or customer portal (SPEC §14).
- MCP is the last step of Phase 2 and only if needed.
- No cron parser exists on `main` or any `usecase/*` branch; PLAN 1.7 writes one.
