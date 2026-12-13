# Handoff: PosJaga (`usecase/posjaga`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), and [PLAN.md](./PLAN.md) (step status).

## Where things stand (2026-12-14)

- The branch was made from `main` at `55b7076ad`, with the project names set. `bun run check`, `bun run test`
  (611 passed, 1 skipped), and `init-project --check` passed on that tree.
- The documents are written. **No feature code yet.** The branch is local: not pushed, nothing deployed.

## Next

1. The user reviews SPEC.md: the rows marked "proposed" in section 1, and changes M1 (PIN) and M2 (names set by an
   admin) on `main` in section 11.
2. Then the open steps of phase 0, and phase 1. Phase M can run beside phases 1–3.

## Good to know

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-posjaga`. The main checkout stays on `main`; when this branch was
  made, the local `main` was two commits behind `origin/main`.
- Old app: `/Users/fadlee/Projects/darsya-satpam` (private repository, commit `93195ae`). Read only. Its specs in
  `docs/` explain the incident and photo rules. Its tests run with `bun test src`; here they become Vitest tests.
- The service worker is for production builds only, so offline checks need `bun run build` and `bun run preview`, not
  `bun run dev`. Camera, microphone, and GPS need HTTPS or `localhost`.
- The old app had not been tested fully offline on a real phone. Treat its sync code as tested by unit tests only.
- With a PIN, the local dev account of `AGENTS.md` (`Password123!@#`) stops working once M1 is synced; note the new one
  here then.
