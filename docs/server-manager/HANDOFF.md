# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/server-manager` (worktree `../websiap-starterkit-server-manager`), from `main` at `b3672026`. Not pushed.
- Done: design interview (SPEC.md), `init-project server-manager` (Worker `server-manager`, class `ServerManagerDb`). No feature code yet.

## Next

1. PLAN.md step 0: project config (`notes` disabled, `areas: 'combined'`, `noindex`).
2. PLAN.md phase 1: plugin `servers`, enrollment, `ServerRelay` with a fake agent in tests.

## Good to know

- Read `AGENTS.project.md` for this project's rules.
- Reuse to look at first: WebSockets in `usecase/catatbareng` and `usecase/ruangtim` (`realtime.ts`), the `alarm` hook in `usecase/qris-bridge` and `usecase/cf-manager`, R2 in `usecase/absensi`, Telegram in `usecase/mailbox` (`mailbox-telegram`).
- No 2FA exists on `main` or any branch; re-auth uses `verifyPassword` from `auth`.
