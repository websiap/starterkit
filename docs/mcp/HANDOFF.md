# Shared actions and MCP handoff

Updated: 2026-11-26.

## Current state

Working on `main`. Planning only. The design went through one review: SPEC and PLAN are now revision 2, with simplifications the user approved. Implementation is not authorized by the existence of these files.

Read in order:

1. [SPEC.md](./SPEC.md): MVP scope, tool contract, DO boundary, OAuth, use-time invalidation table (7.3), persistence and limits, acceptance gates, revision history (14).
2. [PLAN.md](./PLAN.md): tasks and checkboxes; the only task-status tracker. Its execution log records the review findings.

`docs/mcp/` is untracked: the three files are not committed. No application code, dependency, migration, credential or local data was changed. No commit, push, release, deployment, client registration or feature enabling.

## Decisions to preserve (revision 2)

- Existing HTTP routes stay unchanged. Parity comes from tools calling the same `server.ts` functions and `contract.ts` parsers.
- Only MCP goes through the new `toolRead`/`toolWrite` DO methods; the OAuth token is checked inside the DO in the same synchronous transaction as the operation.
- No new plugin hook. Invalidation is checked at use: configuration fingerprint (base URL + allowed clients), user fingerprint (`password_hash` + `role`), live `active` and enable. Disabling MCP pauses; admin "Cabut semua koneksi" revokes. A reactivated account's unexpired grants resume (accepted tradeoff).
- Rate limits in memory in the `Db` instance; MCP reads write nothing. Write audit shares the mutation's transaction.
- MVP: notes CRUD + `auth.me`, one registration mechanism and one protocol revision (chosen in Task 1 with evidence), presets only in `features/mcp/clients.ts`. Zod only if the SDK requires it.
- Credentials, account/role mutations, settings, backup and connection management stay browser-only.

## Good to know

- `users` has no security stamp column; the settings save rewrites every submitted key; login may upgrade `password_hash`, which then also invalidates grants (rare, fails safe).
- SDK package/version and protocol revision support are unverified documentation claims until Task 1 runs them under workerd.
- `bun run check-branches` checks committed HEAD only; needed before pushing the committed implementation.

## Verification boundary

Documentation only. No typecheck, tests, build, browser flow or client connection was run.

## Next action

User decides whether to commit these docs. Start PLAN Task 1 only when implementation is requested.
