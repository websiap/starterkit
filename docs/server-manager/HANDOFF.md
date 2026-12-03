# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/server-manager` (worktree `../websiap-starterkit-server-manager`), from `main` at `b3672026`. Pushed through phase 2.
- Phases 0–2 done (PLAN.md); `install.sh` checked in a systemd container, not yet on a real VPS. Plugin `servers` (API only, no page yet), the `ServerRelay` Durable Object, and the Go agent with binaries in `public/agent/`.

## Next

1. PLAN.md phase 3: terminal in the browser (re-auth, browser upgrade through the relay, xterm.js page, idle/max limits), and the servers page.

## Good to know

- Read `AGENTS.project.md` for this project's rules.
- Protocol: `src/features/servers/frames.ts` and `agent/frames.go` (binary `[type u8][session u32 BE][payload]`; text `ping`/`pong` only). Close codes in `relay.ts` (`CLOSE`): 4000 replaced, 4001 revoked (the agent exits 0), 4002 bad frame. The relay ignores `metrics` and `exit` frames until phases 3 and 5.
- Trying the agent locally without root: `WEBSIAP_AGENT_CONFIG=<file> public/agent/websiap-agent-linux-amd64 enroll http://localhost:5173 <token>`, then `... run`. http is accepted only for localhost.
- Known gaps: (1) a new agent connection that replaces one that had said hello, and never says hello itself, leaves the server marked online; (2) when the relay dies without a close event (seen when the local dev server was killed), the server stays marked online. The phase 5 alarm should reconcile `online` with `relay.status()`.
- Install test in Docker (systemd, host network to reach `bun run dev`): image from `FROM debian:trixie-slim` + `apt-get install systemd systemd-sysv curl ca-certificates`, `CMD ["/sbin/init"]`; run with `--privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw --network host`; then `docker exec <c> sh -c '<install command without sudo>'`. `systemctl is-system-running` says `degraded` in a container: harmless.
- Writes to the app API with curl need `Origin` and `Content-Type: application/json`, even a POST without a body (415 otherwise).
- Do not `pkill -f` a pattern that also matches your own shell command line (it killed the tool's shell once).
- Reuse to look at next: the `alarm` hook in `usecase/qris-bridge` and `usecase/cf-manager`, R2 (recordings) in `usecase/absensi` and `usecase/ai-agent-meal-helper`, Telegram in `usecase/mailbox` (`mailbox-telegram`).
- No 2FA exists on `main` or any branch; re-auth (phase 3) uses `verifyPassword` from `auth`.
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
