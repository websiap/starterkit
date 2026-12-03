# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/server-manager` (worktree `../websiap-starterkit-server-manager`), from `main` at `b3672026`. Pushed through phase 3; phase 4 committed locally, not pushed.
- Phases 0–4 done (PLAN.md): servers, agent (0.1.1), terminal in the browser, grants (Akses tab), output recordings in R2 with a 90-day purge, session history and player. Plugin `servers`, the `ServerRelay` Durable Object, and the Go agent with binaries in `public/agent/`. `install.sh` checked in a systemd container, not yet on a real VPS with a deployed app.

## Next

1. PLAN.md phase 5: latest metrics on the list and Ringkasan, outdated-agent marker, plugin `alerts` (Telegram; read `usecase/mailbox` first), relay alarm for down/up, and reconcile a stale `online` (see known gaps).
2. With the user: deploy and try on a real VPS.

## Good to know

- Read `AGENTS.project.md` for this project's rules.
- Protocol: `src/features/servers/frames.ts` and `agent/frames.go` (binary `[type u8][session u32 BE][payload]`; text `ping`/`pong` only). Close codes in `relay.ts` (`CLOSE`): 4000 replaced, 4001 revoked (the agent exits 0), 4002 bad frame. The relay ignores `metrics` frames until phase 5.
- Trying the agent locally without root: `WEBSIAP_AGENT_CONFIG=<file> public/agent/websiap-agent-linux-amd64 enroll http://localhost:5173 <token>`, then `... run`. http is accepted only for localhost.
- Known gaps: (1) a new agent connection that replaces one that had said hello, and never says hello itself, leaves the server marked online; (2) when the relay dies without a close event (seen when the local dev server was killed), the server stays marked online. The phase 5 alarm should reconcile `online` with `relay.status()`.
- Install test: `bun run agent:test-install` (`agent/test/install.sh`, about a minute). A Debian container with systemd runs the real install command against the local app (started when not running): install, reinstall with a new token, uninstall. Needs docker, curl, jq. Run it after changing the agent or `install.sh` (and `bun run agent:build` first).
- Writes to the app API with curl need `Origin` and `Content-Type: application/json`, even a POST without a body (415 otherwise).
- UI check with Playwright: no project dependency. In the scratchpad, `bun add playwright` and launch with `executablePath` pointing at a cached Chromium (`~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`) when the versions differ. A new browser context is a new login session, so the password dialog shows again.
- The relay's alarm can be tested with `vi.useFakeTimers({ toFake: ['Date'] })` and `runDurableObjectAlarm` (the relay runs in the test isolate), see `terminal.test.ts`.
- Local dev data holds a member account `budi` (password `Budi-Password-123!`) used for the phase 4 browser check; local only.
- A plugin `alarm` counts as a write method: it must call `ctx.write` at least once per run, or `tests/backup-lock.test.ts` fails.
- Do not `pkill -f` a pattern that also matches your own shell command line (it killed the tool's shell once).
- Reuse to look at next: the `alarm` hook in `usecase/qris-bridge` and `usecase/cf-manager`, Telegram in `usecase/mailbox` (`mailbox-telegram`).
- No 2FA exists on `main` or any branch; re-auth (phase 3) uses `verifyPassword` from `auth`.
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
