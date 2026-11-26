# Shared actions and MCP handoff

Updated: 2026-11-26.

## Current state

Working on `main`. Planning only. The design went through two reviews: SPEC and PLAN are now revision 3, with simplifications the user approved. A visual version of the SPEC is published as a private artifact: https://claude.ai/artifact/M8ZRdow4RfeMxuke3UWM67 (slug `a304f648-7067-4ed6-9d28-695945b7d730`); republish it when the SPEC changes. Implementation is not authorized by the existence of these files.

Read in order:

1. [SPEC.md](./SPEC.md): MVP scope, tool contract, call path (4.3), OAuth, use-time invalidation table (7.3), persistence and limits, acceptance gates, revision history (14).
2. [PLAN.md](./PLAN.md): tasks and checkboxes; the only task-status tracker. Its execution log records the review findings.

Revision 2 was committed as `f867d43`; revision 3 is committed with this file. Nothing is pushed. No application code, dependency, migration, credential or local data was changed. No push, release, deployment, client registration or feature enabling.

## Decisions to preserve (revision 3)

- Existing HTTP routes stay unchanged. Parity comes from tools calling the same RPC methods and `contract.ts` parsers.
- Tools run in the Worker like browser routes: `db.mcpAuthenticate(token)` (a `read` RPC of the MCP plugin) returns the live user, grant and scopes; the tool then calls existing RPC methods with that user's ID. `Db` and `METHOD_KINDS` are unchanged. A one-round-trip revocation window is accepted, as for browser sessions.
- No new plugin hook. Invalidation is checked at use: configuration fingerprint (base URL + allowed clients), user fingerprint (`password_hash` + `role`), live `active` and enable. Disabling MCP pauses; admin "Cabut semua koneksi" revokes. A reactivated account's unexpired grants resume (accepted tradeoff).
- Rate limits in memory in the `Db` instance; MCP reads write nothing. MVP audit is one Worker log line per call (no arguments, results or tokens).
- MVP: notes CRUD + `auth.me`, one registration mechanism and one protocol revision (chosen in Task 1 with evidence), presets only in `features/mcp/clients.ts`. Zod only if the SDK requires it.
- Agent-Native: the idea (one definition per operation, explicit exposure) is kept; its runtime (auto-mounted UI/HTTP/agent/A2A/CLI, permissive defaults, `needsApproval`) is not.
- Credentials, account/role mutations, settings, backup and connection management stay browser-only.

## Good to know

- `users` has no security stamp column; the settings save rewrites every submitted key; login may upgrade `password_hash`, which then also invalidates grants (rare, fails safe).
- SDK package/version and protocol revision support are unverified documentation claims until Task 1 runs them under workerd.
- `bun run check-branches` checks committed HEAD only; needed before pushing the committed implementation.

## Verification boundary

Documentation only. No typecheck, tests, build, browser flow or client connection was run.

## Next action

Start PLAN Task 1 only when implementation is requested.
