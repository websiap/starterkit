# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/server-manager` (worktree `../websiap-starterkit-server-manager`), from `main` at `b3672026`. Not pushed.
- Phase 0 and phase 1 done (PLAN.md): plugin `servers` (API only, no page yet) and the `ServerRelay` Durable Object, tested with a fake agent. `check`, `test` (549 passed), and `init-project --check` pass.

## Next

1. PLAN.md phase 2: the Go agent in `agent/` (enroll, connect with `Authorization: Bearer <id>.<secret>` to `/api/agent/connect`, hello frame, `ping` text every 30 s, PTY sessions), `install.sh`, CI build to R2.
2. The servers page (PLAN phase 1, last item) when it is needed to try the agent by hand; until then use the API.

## Good to know

- Read `AGENTS.project.md` for this project's rules.
- Protocol: `src/features/servers/frames.ts` (binary `[type u8][session u32 BE][payload]`; text `ping`/`pong` only). Close codes in `relay.ts` (`CLOSE`): 4000 replaced, 4001 revoked (do not reconnect with the same credential), 4002 bad frame.
- Known gap: when a new agent connection replaces one that had said hello, and the new one never says hello, the server stays marked online until it drops.
- Reuse to look at next: the `alarm` hook in `usecase/qris-bridge` and `usecase/cf-manager`, R2 in `usecase/absensi` and `usecase/ai-agent-meal-helper`, Telegram in `usecase/mailbox` (`mailbox-telegram`).
- No 2FA exists on `main` or any branch; re-auth (phase 3) uses `verifyPassword` from `auth`.
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
