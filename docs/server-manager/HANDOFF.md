# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- **0.3.2 prepared locally (not pushed or tagged yet):** merged with starter `main` `38c03d5139` (`auth.confirmAdminChanges`, per-session attempt limit on `changePassword`, `useDataTable` rapid-update fix, `DataTable` reset clears pending search text). Although `mcp` is disabled in `src/project/config.ts`, its new migration `mcp_0004_token_names` still runs on upgrade (`_migrations` goes from 22 to 23), so downgrade to 0.3.1 is not possible. Added `src/features/servers/upgrade.test.ts` (covers all data tables in `servers`, `alerts`, and starter tables including `mcp_grants`). Release notes `## 0.3.2` are in `src/project/release-notes.md`; `src/project/installer.json` is unchanged. Agent is unchanged (`0.2.0`). On agent `0.2.0`, open terminals survive the update; on older agents, they end when the connection drops.
- **0.3.1 released on 2026-12-30:** tag `server-manager/v0.3.1` on `2fe053ff`, release workflow passed, offered in the installer catalog. Not yet tried on a real VPS. Two faults of 0.3.0 fixed: (1) a terminal ends at once when whoever opened it loses the right to (disabled, deleted, password reset or changed, role changed, signed out, access taken away), also while it waits for a connection (`afterWrite` in `plugin.ts`, `revokedSessions` in `sessions.ts`, `endRevoked` in `relay.ts`; tests in `rights.test.ts`); (2) admins open the history and recordings of deleted servers on `/app/servers/deleted`. Release notes are in `src/project/release-notes.md`. The agent is unchanged (0.2.0).
- Branch `usecase/server-manager` (worktree `../websiap-starterkit-server-manager`), merged with `main` up to `38c03d5139`. Latest release `server-manager/v0.3.1`. Earlier: 0.3.0 (2026-12-23: terminals survive a lost agent connection and a deploy, agent 0.2.0; not yet installed), 0.2.1 (`f03225c0`: opening a terminal offers the running sessions), 0.2.0 (`cb465b11`: terminals survive a lost browser connection; installed by the user), 0.1.3 (`c3eaec3f`), 0.1.2 (the shorter sidebar: `home`, `mcp`, `brand` turned off, the server list is the home); 0.1.1 (`25cee938`) checks agents every 15 minutes; 0.1.0 was installed through the web installer and tested with the `websiap-vps` Docker container: install, terminal, recording, down and recovery alerts): the release workflow passed and uploaded the zip to the installer's bucket; the app is listed in the web installer (`src/project/installer.json`).
- Phases 0–5 done (PLAN.md): servers, agent, terminal in the browser, grants (Akses tab), output recordings in R2 with a 90-day purge, session history and player, metrics, outdated-agent marker, and Telegram down/recovery alerts (plugin `alerts`, page `/admin/alerts`). Plugin `servers`, the `ServerRelay` Durable Object, and the Go agent with binaries in `public/agent/`. `install.sh` checked in a systemd container, not yet on a real VPS with a deployed app.
- Phase 6, browser side, done 2026-12-22: a terminal survives a lost browser connection or a reload for 10 minutes (`relay.ts`, `TerminalPage.tsx`, `routes/api/servers/[id]/terminal.ts`). All tests pass; checked in Chromium with a real agent (cut connection, silent connection, reload, leaving). Leaving a connected terminal asks first. Released in 0.2.0.
- Since 0.2.1, opening a terminal offers to continue the running sessions of this login session (`resumable.ts`, `ServerRelay.resumable`). Another device or login is not offered them.
- Phase 6, agent side, done 2026-12-23, released in 0.3.0: terminals survive a drop of the agent's connection and an app restart (`relay.ts`, `agent/session.go`, agent 0.2.0, binaries built); read-only mounts left out of the disk metrics. Checked in Chromium with the real agent: connection cut, app stopped and started, silent connection (noticed after 30-40 s).

## Next

1. Review and release 0.3.2 (push local commits, then tag `server-manager/v0.3.2` on the pushed tip).
2. `../websiap-starterkit-installer/docs/installer/content/server-manager.md` still says that disabling an account leaves its terminal open and that deleting a server hides its history.
3. With the user: update through the web installer (terminals open from before 0.3.1 end during the update because they have no `login_hash`; on 0.3.1 with agent 0.2.0 they survive) and try on a real VPS: install, terminal (also with the network cut for a while), a recording, a down alert to a real Telegram chat.
4. After that update: run a new install command on every server, over SSH and not in the web terminal (it restarts the agent, which ends its terminals) (the app marks older agents); only then do its terminals survive a lost agent connection or a deploy.

## Good to know

- Next release: commit, push, then tag `server-manager/v<semver>` on the pushed tip (`bun run release` interactively). The installer names the R2 bucket `<worker-name>-files`, not `server-manager-recordings`.

- Read `AGENTS.project.md` for this project's rules.
- Every release needs its section in `src/project/release-notes.md`, or packaging stops.
- A test that takes a right away with raw SQL (`dbSql`) runs no `afterWrite`: the terminal ends only at the next write or the relay's alarm.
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
