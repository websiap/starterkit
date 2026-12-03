# server-manager project notes

Read in this order: [docs/server-manager/HANDOFF.md](docs/server-manager/HANDOFF.md), [docs/server-manager/SPEC.md](docs/server-manager/SPEC.md), [docs/server-manager/PLAN.md](docs/server-manager/PLAN.md).

- A small team manages Linux servers (also without a public IP) through an agent that connects out to the Worker. The shell is always root: treat every grant, route, and socket check as guarding root access.
- Turned off: `home` (`servers` serves `/`, `/app`, `/admin`, all to the server list), `mcp`, `brand`, `notes`.
- Plugins: `servers` (RPC `servers…`, tables `srv_`, migrations `servers_NNNN_…`) and `alerts` (`alerts…`, `alr_`, `alerts_NNNN_…`).
- Terminal bytes go through the `ServerRelay` Durable Object (one per server), never through `Db`. The relay cannot read `Db`'s tables: the Worker checks session, grant, re-auth, and `Origin` before it forwards a browser upgrade, and the agent secret before it forwards an agent upgrade. The relay writes to `Db` only through write RPC methods.
- A server the user may not reach answers 404. Admins reach every server; members only granted ones.
- Never store, log, or record terminal input. Recordings hold output only.
- Agent secrets and enrollment tokens are stored as SHA-256 hashes; never return one after the response that created it, never log one.
- `agent/` is a Go module, not part of the Worker build. After changing it: bump `agent/VERSION`, run `bun run agent:build`, and commit `public/agent/` with the source. The frame layout lives in `src/features/servers/frames.ts` and `agent/frames.go`: change both together. Worker tests use a fake agent; never depend on a real server in tests. After changing the agent or `install.sh`, also run `bun run agent:test-install` (Docker, local app only).
