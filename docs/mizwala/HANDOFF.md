# Mizwala handoff

## Status

- Worktree: `/Users/fadlee/Projects/websiap-starterkit-mizwala` on `usecase/mizwala`, branched from `origin/main` at `195c1d196`.
- Done: `bun run init-project mizwala --app-name Mizwala` (Worker `mizwala`, class `MizwalaDb`); SPEC.md, PLAN.md, this file, `AGENTS.project.md`. Committed locally, **not pushed** (waiting for the user).
- No code yet. The spec is a draft waiting for the user's review.

## Next

PLAN.md phase 0 (spec review, open questions 3 and 4), then phase 1: the feasibility check on the user's real TV. Phase 1 is a gate: do not build phases 2+ before its results are in the Log.

## Good to know

- Patterns to copy (never import across branches): offline service worker from `usecase/catatbareng` (`public/sw.js`, `src/features/catatbareng/offline.ts`); WebSocket hooks from `usecase/infaqlink` and `usecase/ruangtim`; R2 binding and tests from `usecase/absensi`; R2 media library from `usecase/cms` (`src/features/cms/media/`).
- Rate limiting: `reserveAttemptKeys` in `src/features/auth/server.ts`.
- The real-TV checks need the TV to reach the dev server over HTTPS (service workers need a secure origin): a tunnel or a preview deploy. Ask the user before either.
