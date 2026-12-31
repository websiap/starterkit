# Handoff: Pantaw

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Branch `usecase/pantaw`, not pushed.
- Phase 0 (all steps, including disabling `notes`) and Phase 1 (`AgentHub` and agent connection) are implemented and committed on `usecase/pantaw`.
- Checks: `bun run check`, `bun run init-project --check`, and `bun run test` pass (see `PLAN.md` progress log; re-run when picking up).
- Manual smoke test: real unmodified `.spike/beszel-agent` v0.22.0 connected to `AgentHub` on port `5190` over existing local `.wrangler/state` (migrated in place via `agents_0002_systems`), synced system facts (`status: "up"`, `attachmentBytes: 638`, `bucket.n: 1`, `nextAlarmAt` on the 60 s boundary), and both the dev server and agent were stopped cleanly. `/api/notes` and `/api/admin/agents/spike` returned 404.

## Next

Phase 2, step 1 in `docs/pantaw/PLAN.md`:
1. Add admin APIs in `src/features/agents/routes/api/admin/servers/` (add, rename, new token, reset fingerprint, delete; name rules and 100-server limit; `agentsCreateSystem`, `agentsResetFingerprint`, `agentsDeleteSystem`, and `AgentHub.disconnectSystem` already exist).
2. Check Beszel's install script and `docker compose` flags before writing the instructions dialog.
3. Build `/admin/servers` with status cards, usage bars (approach of `usecase/server-manager`), 30 s refresh while visible, and sidebar entry (`TC-01`, `TC-02`).

## What exists

- `src/project/config.ts`: `appName: 'Pantaw'`, `disabled: ['notes']`.
- `src/durable-objects.ts`, `wrangler.jsonc`, `src/project/env.d.ts`: `AgentHub` Durable Object class, `AGENT_HUB` binding, and `v2` migration (edited in place; never deployed).
- `src/features/agents/`:
  - `plugin.ts`: keeps `agents_0001_spike`, appends `agents_0002_systems` (drops spike tables, creates `agents_hub_keys` with `private_key_encrypted` and `agents_systems`), `serverApi` prefix `/api/beszel`, and `Db` RPCs (`agentsPublicKey`, `agentsEnsureHubKey`, `agentsSignToken`, `agentsCreateSystem`, `agentsFindSystemByTokenHash`, `agentsFindSystemById`, `agentsListSystems`, `agentsRecordHandshake`, `agentsUpdateSystemFacts`, `agentsResetFingerprint`, `agentsDeleteSystem`).
  - `server.ts`: AES-256-GCM encryption/decryption of the hub Ed25519 private key with `SETTINGS_KEY` (`encryptSecret`/`decryptSecret` from `src/features/settings/crypto.ts`, AAD `agents.hub_private_key`), `WeakMap<SqlStorage, ...>` cache for the non-extractable signing `CryptoKey`, name rules (1–100 chars, case-insensitive unique), 100-server cap, `agentsUpdateSystemFacts` (no-op UPDATE skip), and `agentsResetFingerprint`.
  - `hub.ts`: single `AgentHub` DO (`getByName('main')`) with zero mutable instance fields, Hibernation API socket tags (`beszel-agent`, `sys:<id>`), compact per-socket attachment (`< 1800` B) holding `HubSummary` and running 10-minute `BucketSums`, and one 60 s aligned alarm (`nextPollAt` in DO storage) handling both handshake timeouts (30 s) and polling all verified agents.
  - `contract.ts`, `cbor.ts`, `crypto.ts`: protocol constants, CBOR codec, Ed25519/OpenSSH helpers, `bucketStart`, `addSampleToBucket`, `summarizeReport`.
  - `routes/api/beszel/agent-connect.ts`: validates `X-Token` + `X-Beszel` + `Upgrade: websocket`, signs the token inside `Db` (private key never leaves `Db`), and forwards to `AGENT_HUB.getByName('main')`.
  - `agents.test.ts`: CBOR, crypto, TC-03, TC-04, TC-05, TC-06 (SQLite triggers assert zero `Db` writes during steady-state poll), and TC-08 tests.
- `docs/pantaw/SPIKE.md`: exact v0.22.0 protocol facts and payload measurements.
- `.spike/` (gitignored): downloaded & checksum-verified official `beszel-agent` v0.22.0 binary and local test artifacts.

## Good to know

- Dev: `bunx vite --host 127.0.0.1 --port 5190 --strictPort` (local account `admin` / `Password123!@#`). Do not reset `.wrangler/state`.
- `CacheTimeMs: 60_000` is required in `GetData` to receive `Details`, `SystemdServices`, and bandwidth deltas from `beszel-agent` v0.22.0.
- Local `.wrangler/state` still has `pantaw-AgentRelay` folder from the spike; it is unused by `AgentHub`.
- `agentsCreateSystem` already enforces `SETTINGS_KEY`, name rules, and the 100-server limit inside `Db` (`status: 400 | 409 | 503`). Phase 2 adds rename, token rotation, admin routes, and `/admin/servers`.
- `agents_systems.token_hash` is in `agents_systems`; never return `token_hash` in browser API responses.
- Never print or commit `.dev.vars`, `.spike/token`, or cookies.
