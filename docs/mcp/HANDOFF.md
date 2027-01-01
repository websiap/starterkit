# Shared actions and MCP handoff

Updated: 2026-12-30.

## Where work stands

Starter `main` is the base for `feat/mcp-coding-agents`. Tasks 1–7 are implemented; Task 8 adds coding-agent OAuth compatibility and a manual access-token option. The Task 8 changes are submitted for review through a pull request; downstream verification is pending. No deployment. See [PLAN.md](./PLAN.md#task-8--coding-agent-compatibility-spec-72-74-gates-1112) and [SPEC.md](./SPEC.md), especially sections 7.2 and 7.4.

- Admin selects **Coding agent** in **Akses MCP → Klien yang diizinkan**, off by default. Claude Code/Codex use pinned metadata IDs; native clients can register public callbacks automatically. No arbitrary external metadata fetch. Native DCR registration IDs are deduplicated by approved callback set with loopback ports normalized, with 90-day expiry and a 1,000-row cap. The exact callback from authorization is still bound to the code.
- `/app/mcp` allows eligible users to create read-only or read/write manual tokens when coding-agent access is enabled. Tokens are shown once, may have a name, live 7, 30, 90 or (read-only) 365 days, have no refresh token, and share existing grant checks and revocation. Store a token only as a local secret; send it as an `Authorization: Bearer` header. No client can use an unapproved account or bypass MCP's tool permissions.
- Existing Claude/ChatGPT/Gemini/Inspector presets, transport and login remain unchanged. Changing the allowed-client list still invalidates existing grants; warn users to reconnect.

## Verification

- `bun run check`: passed.
- `bun run test -- src/features/mcp tests/locale.test.ts tests/backup-lock.test.ts tests/disabled-plugins.test.ts tests/plugins.test.ts`: 12 files, 217 tests passed. Full suite and all downstream branches were not run for Task 8.
- Local Chromium: Admin setting save; connections view at 1200 px and 360 px; read-only token creation, copy-success toast (clipboard read permission denied, so contents were not independently read), the token disappears after closing, real `/mcp` tool list returns 200 (`auth.me`, `notes.get`, `notes.list`), revocation UI returns the same token to 401. Restored existing local MCP settings and stopped the dev server.
- Real MCP Inspector 2.16.0 passed in Task 7. Claude Code 2.1.358 and Codex 0.175.0 connected to a local server on 2026-12-30, by consent and with a manual token, using the commands of `/app/mcp`. Real Claude, ChatGPT, Gemini, Grok Build (formerly Cursor) and Google-only login sessions against this server remain unverified. See the PLAN execution log for earlier verification and evidence.

## Next

Review the feature branch PR and its `check-branches` results before merging to `main`. On the intended HTTPS deployment, sync/deploy the starter changes, enable Coding agent and reconnect (do not enable or deploy without authorization). Test actual OMP, Claude Code, Codex, OpenCode and other desired agents; use the manual access token for clients that cannot complete supported OAuth. Clients must support compatible Streamable HTTP; no guarantee is made for proprietary OAuth flows or unsupported protocol revisions.

## What exists

- `src/features/mcp/clients.ts`, `config.ts`, `oauth.ts`, `http.tsx`: client policy, discovery, DCR, consent and token exchanges. `mcp_native_clients` is an appended rowless migration; no registration is restored from backup.
- `server.ts`, `plugin.ts`, `contract.ts`, `routes/api/mcp/connections/`: common OAuth/manual grant issuance, lifetime, list and revoke. `mcpAuthenticate` is a read RPC; registration and token creation take the backup write lock.
- `app/Connections.tsx` with `app/InstallGuide.tsx` (steps per app), `app/ManualToken.tsx` and `snippets.ts` (commands and configurations), `admin/McpGuide.tsx`, `src/locale/ms-MY.ts`: settings and token UI. The POST creation response is no-store and the listing never contains credentials.
- `oauth.test.ts`, `tokens.test.ts`, `transport.test.ts`, `invalidation.test.ts`: real Worker flows and negative tests. Use `testing.ts` helpers; the shared tests run on downstream branches and skip unavailable starter notes/account behavior as appropriate.

## Good to know

- `bun run dev` is port 5173; use the documented local admin account, do not reset existing `.wrangler/state`. Local Inspector example remains in README. Inspector's `MCP_INSPECTOR_SECRET_STORE=memory` avoids WSL keychain issues.
- SDK `@modelcontextprotocol/server` 2.4.0, revision 2025-11-25 with SDK-negotiated older revisions, stateless Streamable HTTP JSON; GET/DELETE answer 405 before transport. Bearer only, no cookie or query token, exact approved Origin or no Origin. No long-lived event stream.
- Grant fingerprint binds canonical origin and entire enabled-client list; restoring old values can revive an unexpired grant unless revoked. Account password/role binding and `mcp.access` checks remain live. Backup retains schema, not any MCP rows.
- No project plugin contract or new secret changed. UI text Indonesian, with Malay catalogue entries.
