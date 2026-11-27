# Shared actions and MCP handoff

Updated: 2026-11-27.

## Current state

Working on `main`. PLAN Tasks 1 to 5 are done. Tasks 1 to 4 are committed (`4aeeb88`, `0c3e226`, `5728373`, `6af2f9d`); Task 5 is finished and verified but **not committed yet** (working tree: `transport.ts`, `transport.test.ts`, `src/index.tsx`, PLAN, SPEC, this file; commit them together). Nothing is pushed. `/mcp`, `/oauth/*` and the two `/.well-known/*` documents exist (mounted in `src/index.tsx`). MCP is off by default (`mcp.enabled` false), so every one of them answers 404 until an admin turns it on; there is no settings page for it yet (Task 6), only the settings API.

Task 5 added the endpoint (`src/features/mcp/transport.ts`: `createMcpEndpoint(registry)`, `mcpEndpoint`) and `transport.test.ts` (17 tests through the real Worker). The PLAN log (Task 5) lists the choices, among them: only callable tools are registered, `insufficient_scope` is a 403 challenge decided before the SDK, batches are 400, CORS headers are built in `transport.ts` (not `allowOrigin`), and a result over 1 MiB is a tool error.

Task 4 added the OAuth server (`src/features/mcp/oauth.ts`, `http.tsx`, `consent.tsx`, migration `mcp_0002_oauth`), the reserved-path check in `src/server/routes.ts`, and tests (`oauth.test.ts`). The PLAN log (Task 4) lists the choices, among them: **no client metadata fetch** (the presets are the registration), a plain consent page, and `scope` defaulting to read.

Task 3 added the tool contract and registry (`src/server/tool.ts`, `src/server/tools.ts`), the tools `notes.list|get|create|update|delete` (`src/features/notes/tools.ts`) and `auth.me` (`src/features/auth/tools.ts`), their tests, and one constant (`MAX_PAGE`) in `src/features/list/contract.ts`. The PLAN log (2026-11-27, Task 3) lists the choices and the contract Task 5 relies on.

Read in order:

1. [SPEC.md](./SPEC.md): scope, tool contract, call path (4.3), protocol boundary (6), OAuth (7), invalidation table (7.3), gates (12), revision history (14).
2. [PLAN.md](./PLAN.md): tasks and checkboxes (the only status tracker) and the execution log with all evidence.

## Task 1 choices (confirmed)

- **SDK:** `@modelcontextprotocol/server` 2.4.0, per-request `WebStandardStreamableHTTPServerTransport`, JSON responses, stateless.
- **Protocol revision:** 2025-11-25 only. The 2026-07-28 era and its event streams are not served.
- **Registration:** CIMD with fixed presets (Claude, ChatGPT, optional Claude Code); the local Inspector is a static development-only client. No DCR endpoint. Fall back to restricted DCR only if a real client fails and the user asks.
- **Schema:** raw JSON Schema through `fromJsonSchema`; no Zod import of ours; Zod stays a transitive SDK dependency.

Changing any of these means editing SPEC 6 and 7.2 and the PLAN log first.

## Decisions to preserve (revision 3)

- Existing HTTP routes stay unchanged. Tools call the same RPC methods and `contract.ts` parsers.
- Tools run in the Worker like browser routes: `db.mcpAuthenticate(token)` (a `read` RPC of the MCP plugin) returns the live user, grant and scopes; then `callTool` runs the tool, which calls existing RPC with that user's ID. `Db` and `METHOD_KINDS` unchanged. A one-round-trip revocation window is accepted.
- No new plugin hook. Invalidation is checked at use (SPEC 7.3). Disabling MCP pauses; admin "Cabut semua koneksi" revokes.
- Rate limits in memory in the `Db` instance. MVP audit is one Worker log line per call (`callTool` writes it).
- MVP: notes CRUD plus `auth.me`. Credentials, account and role changes, settings, backup and connection management stay browser-only.

## Good to know

- **Fingerprints cover the whole allowed-client list**, so adding or removing any preset ends every existing grant (SPEC 7.3). Restoring the original value revives a grant until a refresh or revoke touches it. A pause never revokes. Say so in the settings guide (Task 6).
- **Endpoint contract (Task 5, tested):** Bearer on every POST (no cookie, no query token); 401 challenge names `<issuer>/.well-known/oauth-protected-resource/mcp`; `Origin` must be the canonical origin or an allowed client's browser origin (403 otherwise); body cap 128 KiB; GET and DELETE are 405 before the transport. A tool the account may not use answers like one that does not exist. Hono drops `c.header` values when a handler returns a raw `Response`: build headers explicitly (see `transport.ts`).
- **Tool contract:** a feature's `tools.ts` default-exports `{ '<plugin>.<op>': defineTool({...}) }`. The registry refuses unknown fields from `inputSchema.properties` before `parse`, checks scope (from `kind`) and `access`, and validates `run`'s data against `outputSchema`. Details in the PLAN log.
- `mcpAuthenticate` returns `disabled` (404), `invalid_token` (401, whatever the cause) or `rate_limited` (429, `retryAfter`). Rate windows live in a `WeakMap` keyed by the Durable Object state (`limits.ts`); the per-user ceiling is 60 calls a minute.
- Tests: `src/features/mcp/testing.ts` has `mcpWorld()` (admin, member, MCP enabled with Claude), `issue()` and `authenticate()`. Tool tests build a caller from a real session (`/api/auth/me`) and call `callTool(tools, database(env), caller, name, args)`. `vitest.config.ts` runs only `tests/` and `src/features/`: a test under `src/server/` would never run.
- Unverified until Task 7 with real clients (all of it needs a real HTTPS URL and the settings turned on): the revision each client sends in `initialize`; ChatGPT with a `none`-only token endpoint for CIMD; Claude choosing CIMD against this server. The Claude callback may move to `claude.com`.
- The published artifact of the SPEC (slug `a304f648-7067-4ed6-9d28-695945b7d730`) does not yet include the Task 1 choices or the changes of Tasks 2 to 5 (batch refusal, no client metadata fetch, tool contract); republish it.
- `users` has no security stamp column; the settings save rewrites every submitted key; login may upgrade `password_hash` (invalidates grants, tested).
- `bun run check-branches` checks committed HEAD only; run it before pushing committed implementation.

## Verification

After the last edit: `bun run check` clean; `bun run test` 53 files, 502 tests pass (new in Task 5: `src/features/mcp/transport.test.ts` 17); `bun run build` succeeds (Worker 1,007 kB, 247 kB gzip, now with the SDK). Not run: `check-branches`, any browser flow, any real client.

## Next action

1. PLAN Task 6: settings, consent and connections UI. **Ask the user before loading any UI skill** (global rule). Read PLAN Task 6, the settings guide notes under "Good to know" (fingerprints, pause versus revoke), and the existing consent page (`src/features/mcp/consent.tsx`), which is plain and unstyled.
2. Before pushing: `bun run check-branches`. Republish the SPEC artifact (slug above), which still lacks the Task 1 to 5 changes.
