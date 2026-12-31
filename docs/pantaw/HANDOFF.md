# Handoff: Pantaw

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Branch `usecase/pantaw`, not pushed. Committed: project skeleton and the spike (`baeb9f522`).
- Uncommitted: `docs/pantaw/SPEC.md` (approved 2027-01-01), `spec-interactive.html`, domain terms in `AGENTS.project.md`, this file.
- Checks: the spike commit passed `bun run check` and `bun run test`; the spec work changed documents only.

## Next

1. Write `docs/pantaw/PLAN.md` from the approved SPEC (`websiap-plan`). No prototypes were built.

## What exists

- `src/features/agents/`: spike plugin (`plugin.ts`, `server.ts`, `contract.ts`, `cbor.ts`, `crypto.ts`, `relay.ts`, `agents.test.ts`).
  - `POST/GET/DELETE /api/admin/agents/spike`: admin-only spike control endpoint (register token, fetch OpenSSH public key, inspect `AgentRelay` status).
  - `GET /api/beszel/agent-connect`: `serverApi` WebSocket endpoint validating `X-Token` + `X-Beszel`, signing the token with WebCrypto Ed25519, and upgrading to `AgentRelay`.
- `src/durable-objects.ts`, `wrangler.jsonc`, `src/project/env.d.ts`: added `AgentRelay` Durable Object class, `AGENT_RELAY` binding, and `v2` migration.
- `docs/pantaw/SPIKE.md`: full spike findings, exact v0.22.0 protocol facts, payload sizes, >5-minute survival & restart reconnect results, Free Plan estimate, and open SPEC decisions.
- `.spike/` (gitignored): downloaded & checksum-verified official `beszel-agent` v0.22.0 binary and local test artifacts.

## Good to know

- Dev: `bunx vite --host 127.0.0.1 --port 5190 --strictPort` (local account `admin` / `Password123!@#`). Both the dev server and `beszel-agent` started during the spike were stopped cleanly.
- `CacheTimeMs: 60_000` is required in `GetData` to receive `Details`, `SystemdServices`, and bandwidth deltas from `beszel-agent` v0.22.0 (`CacheTimeMs: 0` omits them).
- `AgentRelay` in-memory `latestReport` is wiped on isolate eviction/hibernation; the compact `summary` in the WebSocket attachment (`~755–873` B, limit `2 KiB`) survives.
- Note for production: `agents_hub_keys.private_key_pkcs8` is currently stored unencrypted in SQLite for the spike.
- Never print or commit `.dev.vars`, `.spike/token`, or `.spike/cookies.txt`.
