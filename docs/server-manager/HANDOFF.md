# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/server-manager` (worktree `../websiap-starterkit-server-manager`), from `main` at `b3672026`. Everything is pushed. Latest release `server-manager/v0.2.1` (2026-12-23: opening a terminal offers the running sessions; not yet installed). Earlier: 0.2.0 (`cb465b11`: terminals survive a lost browser connection; installed by the user), 0.1.3 (`c3eaec3f`), 0.1.2 (the shorter sidebar: `home`, `mcp`, `brand` turned off, the server list is the home); 0.1.1 (`25cee938`) checks agents every 15 minutes; 0.1.0 was installed through the web installer and tested with the `websiap-vps` Docker container: install, terminal, recording, down and recovery alerts): the release workflow passed and uploaded the zip to the installer's bucket; the app is listed in the web installer (`src/project/installer.json`).
- Phases 0–5 done (PLAN.md): servers, agent (0.1.1), terminal in the browser, grants (Akses tab), output recordings in R2 with a 90-day purge, session history and player, metrics, outdated-agent marker, and Telegram down/recovery alerts (plugin `alerts`, page `/admin/alerts`). Plugin `servers`, the `ServerRelay` Durable Object, and the Go agent with binaries in `public/agent/`. `install.sh` checked in a systemd container, not yet on a real VPS with a deployed app.
- Phase 6, browser side, done 2026-12-22: a terminal survives a lost browser connection or a reload for 10 minutes (`relay.ts`, `TerminalPage.tsx`, `routes/api/servers/[id]/terminal.ts`). All tests pass; checked in Chromium with a real agent (cut connection, silent connection, reload, leaving). Leaving a connected terminal asks first. Released in 0.2.0.
- Since 0.2.1, opening a terminal offers to continue the running sessions of this login session (`resumable.ts`, `ServerRelay.resumable`). Another device or login is not offered them.

## Next

1. With the user: update to 0.2.1 through the web installer and try on a real VPS: install, terminal (also with the network cut for a while), a recording, a down alert to a real Telegram chat.
2. Phase 6, agent side, if the user wants it: shells survive a drop of the agent's own connection (and an app deploy).
3. Possible agent improvement (needs a new version and binaries): skip read-only mounts in the disk metrics (WSL shows a read-only image as a 100% full disk; the list card prefers `/`).

## Good to know

- Next release: commit, push, then tag `server-manager/v<semver>` on the pushed tip (`bun run release` interactively). The installer names the R2 bucket `<worker-name>-files`, not `server-manager-recordings`.

- Read `AGENTS.project.md` for this project's rules.
- Protocol: `src/features/servers/frames.ts` and `agent/frames.go` (binary `[type u8][session u32 BE][payload]`; text `ping`/`pong` only). Close codes in `relay.ts` (`CLOSE`): 4000 replaced, 4001 revoked (the agent exits 0), 4002 bad frame.
- Trying the agent locally without root: `WEBSIAP_AGENT_CONFIG=<file> public/agent/websiap-agent-linux-amd64 enroll http://localhost:5173 <token>`, then `... run`. http is accepted only for localhost.
- A stale online status (relay restarted without a close event, or a replacement that never said hello) is corrected by the relay's alarm within 15 minutes (`status.test.ts`).
- Metrics arrive 30 s after the agent connects (first report), so a browser check must wait that long.
- Install test: `bun run agent:test-install` (`agent/test/install.sh`, about a minute). A Debian container with systemd runs the real install command against the local app (started when not running): install, reinstall with a new token, uninstall. Needs docker, curl, jq. Run it after changing the agent or `install.sh` (and `bun run agent:build` first).
- Writes to the app API with curl need `Origin` and `Content-Type: application/json`, even a POST without a body (415 otherwise).
- UI check with Playwright: no project dependency. In the scratchpad, `bun add playwright` and launch with `executablePath` pointing at a cached Chromium (`~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`) when the versions differ. A new browser context is a new login session, so the password dialog shows again.
- The relay's alarm can be tested with `vi.useFakeTimers({ toFake: ['Date'] })` and `runDurableObjectAlarm` (the relay runs in the test isolate), see `terminal.test.ts`.
- Local dev data holds a member account `budi` (password `Budi-Password-123!`) used for the phase 4 browser check; local only.
- A plugin `alarm` counts as a write method: it must call `ctx.write` at least once per run, or `tests/backup-lock.test.ts` fails.
- Do not `pkill -f` a pattern that also matches your own shell command line (it killed the tool's shell once).
- No 2FA exists on `main` or any branch; re-auth (phase 3) uses `verifyPassword` from `auth`.
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
