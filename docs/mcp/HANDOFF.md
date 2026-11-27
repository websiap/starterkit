# Shared actions and MCP handoff

Updated: 2026-11-26.

## Current state

Working on `main`. PLAN Tasks 1 and 2 are done; Task 1 is committed (`4aeeb88`) and Task 2 is committed right after it (`git log`, "feat(mcp): grants"). Nothing is pushed. The `/mcp` and `/oauth/*` routes do not exist yet; MCP is off by default (`mcp.enabled` false).

Task 2 added `src/features/mcp/` (presets, settings, tokens, grants, `mcpAuthenticate`, rate windows, connection routes, tests) and one exported helper, `activeAccount`, in `src/features/auth/server.ts`. The PLAN log (2026-11-27) lists what was built, four deliberate deviations, and the tested behavior.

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
- Tools run in the Worker like browser routes: `db.mcpAuthenticate(token)` (a `read` RPC of the MCP plugin) returns the live user, grant and scopes; then the tool calls existing RPC with that user's ID. `Db` and `METHOD_KINDS` unchanged. A one-round-trip revocation window is accepted.
- No new plugin hook. Invalidation is checked at use (SPEC 7.3). Disabling MCP pauses; admin "Cabut semua koneksi" revokes.
- Rate limits in memory in the `Db` instance. MVP audit is one Worker log line per call.
- MVP: notes CRUD plus `auth.me`. Credentials, account and role changes, settings, backup and connection management stay browser-only.

## Good to know

- **Fingerprints cover the whole allowed-client list**, so adding or removing any preset ends every existing grant (SPEC 7.3). Restoring the original value revives a grant until a refresh or revoke touches it. A pause never revokes. Say so in the settings guide (Task 6).
- **Task 4 must:** add the consent, code and CIMD-cache tables in `mcp_0002_*`; add pending authorizations to `revokeAll` (with a test); wrap `issueGrant` and `refreshGrant` in write RPC methods; apply the per-IP ceilings (`RateWindows`, `CF-Connecting-IP` only); advertise `authorization_response_iss_parameter_supported` and return `iss`.
- **Task 5 must:** answer GET and DELETE with 405 before the transport (the raw SDK transport opens an event stream); test what it does with a 2026-07-28-shaped request. `protocol.test.ts` pins the GET behavior.
- `mcpAuthenticate` returns `disabled` (404), `invalid_token` (401, whatever the cause) or `rate_limited` (429, `retryAfter`). Rate windows live in a `WeakMap` keyed by the Durable Object state (`limits.ts`); the per-user ceiling is 60 calls a minute.
- Tests: `src/features/mcp/testing.ts` has `mcpWorld()` (admin, member, MCP enabled with Claude), `issue()` and `authenticate()`. Settings and accounts change through the real routes (`PUT /api/admin/settings/mcp`, `PUT /api/admin/users/:id`).
- Unverified until Task 7 with real clients: the revision each client sends in `initialize`; ChatGPT with a `none`-only token endpoint for CIMD; Claude choosing CIMD against this server. The Claude callback may move to `claude.com`.
- The published artifact of the SPEC (slug `a304f648-7067-4ed6-9d28-695945b7d730`) does not yet include the Task 1 choices or Task 2 changes; republish it.
- `users` has no security stamp column; the settings save rewrites every submitted key; login may upgrade `password_hash` (invalidates grants, tested).
- `bun run check-branches` checks committed HEAD only; run it before pushing committed implementation.

## Verification

After the last edit: `bun run check` clean; `bun run test` 47 files, 432 tests pass (`src/features/mcp`: protocol 7, limits 4, tokens 18, invalidation 20); `bun run build` succeeds. Not run: `check-branches`, any browser flow, any real client.

## Next action

1. PLAN Task 3: tool contract, registry and the notes and `auth.me` tools. Read SPEC 4.1 to 4.3 and 5 first, and `docs/plugins/SPEC.md` for how `tools.ts` discovery should sit next to `routes` and `settings.ts`.
