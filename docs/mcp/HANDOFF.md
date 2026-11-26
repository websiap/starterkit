# Shared actions and MCP handoff

Updated: 2026-11-26.

## Current state

Working on `main`. PLAN Task 1 is done and confirmed by the user (2026-11-27). SPEC and PLAN are revision 3 plus the Task 1 choices. Task 1 is committed; nothing is pushed (`main` is ahead of origin, starting with the planning commits `f867d43` and `f6a763b`).

Task 1 changed: `package.json` and `bun.lock` (adds `@modelcontextprotocol/server` 2.4.0), new `src/features/mcp/protocol.test.ts` (workerd fixture), and edits to `docs/mcp/PLAN.md`, `SPEC.md` and this file. No migration, route, credential, deployment or client registration. The `/mcp` route does not exist yet.

Read in order:

1. [SPEC.md](./SPEC.md): scope, tool contract, call path (4.3), protocol boundary (6), OAuth (7), invalidation table (7.3), gates (12), revision history (14).
2. [PLAN.md](./PLAN.md): tasks and checkboxes (the only status tracker) and the execution log. The Task 1 entry holds all the evidence and sources.

## Task 1 choices (confirmed)

- **SDK:** `@modelcontextprotocol/server` 2.4.0, per-request `WebStandardStreamableHTTPServerTransport`, JSON responses, stateless.
- **Protocol revision:** 2025-11-25 only. The 2026-07-28 era and its event streams are not served.
- **Registration:** CIMD with fixed presets (Claude, ChatGPT, optional Claude Code); the local Inspector is a static development-only client. No DCR endpoint. Fall back to restricted DCR only if a real client fails and the user asks.
- **Schema:** raw JSON Schema through `fromJsonSchema`; no Zod import of ours; Zod stays a transitive SDK dependency.

Changing any of these means editing SPEC 6 and 7.2 and the PLAN log first.

## Decisions to preserve (revision 3)

- Existing HTTP routes stay unchanged. Tools call the same RPC methods and `contract.ts` parsers.
- Tools run in the Worker like browser routes: `db.mcpAuthenticate(token)` (a `read` RPC of the MCP plugin) returns the live user, grant and scopes; then the tool calls existing RPC with that user's ID. `Db` and `METHOD_KINDS` unchanged. A one-round-trip revocation window is accepted.
- No new plugin hook. Invalidation is checked at use (SPEC 7.3). Disabling MCP pauses; admin "Cabut semua koneksi" revokes.
- Rate limits in memory in the `Db` instance. MVP audit is one Worker log line per call.
- MVP: notes CRUD plus `auth.me`. Credentials, account and role changes, settings, backup and connection management stay browser-only.

## Good to know

- Fixture finding: the raw SDK transport answers `GET` with a long-lived event stream, so the app's `/mcp` route must return 405 for GET and DELETE before the transport. Task 5 must also test what the transport does with a 2026-07-28-shaped request. `protocol.test.ts` pins the GET behavior.
- Invalid tool arguments come back as HTTP 200 with `result.isError: true` and an English `Input validation error...` text; an unknown tool is JSON-RPC -32602.
- Unverified until Task 7 with real clients: which revision Claude and ChatGPT send in `initialize`; that ChatGPT accepts a `none`-only token endpoint for CIMD; that Claude picks CIMD against this server. The Claude callback may move to `claude.com` (docs warn).
- The published artifact of the SPEC (slug `a304f648-7067-4ed6-9d28-695945b7d730`) does **not** include the Task 1 choices yet; republish it.
- `users` has no security stamp column; the settings save rewrites every submitted key; login may upgrade `password_hash` (invalidates grants, rare, fails safe).
- `bun run check-branches` checks committed HEAD only; run it before pushing committed implementation.

## Verification

Run after the last edit: `bun run check` clean; `bun run test -- src/features/mcp/protocol.test.ts` 7 passed; full `bun run test` 44 files, 390 tests passed. Not run: `bun run build`, any browser flow, any real client.

## Next action

1. PLAN Task 2: persistence, settings and use-time invalidation (`src/features/mcp/plugin.ts`, `settings.ts`, `clients.ts`, `mcpAuthenticate`). Read SPEC 7.3, 9 and the plugin contract (`docs/plugins/SPEC.md`) first, and use LSP references before touching exported `Db` or plugin symbols.
2. Ask before committing Task 2 work.
