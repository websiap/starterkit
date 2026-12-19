# Shared actions and MCP implementation plan

Status: Task 8 implemented and locally verified (2026-12-19); downstream checks pending on the feature branch pull request. Tasks 1–7 implemented. See [SPEC.md](./SPEC.md) and [HANDOFF.md](./HANDOFF.md).

## Working rules

- Work on `main`; preserve existing local/user edits. No worktree, commit, push, deployment, real client registration or enabling a deployed integration without a separate request.
- Keep progress in the checkboxes below and decisions/evidence in the execution log. Rewrite HANDOFF when stopping; do not duplicate step status there.
- Read relevant source and use LSP references before changing exported `Db`, plugin, settings or contract symbols.
- Implement one coherent task, then run its focused checks after the last edit.
- Tests exercise consumer-visible authorization, lifecycle, data consistency and protocol contracts, through the real Worker/workerd and existing helpers. Never `bun test`. Use `bun run check` and `bun run test -- <files>`.
- UI and errors in Indonesian; docs, code, comments and tool IDs in English.
- Existing HTTP routes are not modified by this initiative (SPEC 4.4). A task that finds it must change one stops and records why.
- No new plugin contract hook (SPEC 7.3). A task that finds it needs one stops and revises the SPEC first.

## Dependency order

1. Runtime, protocol, client and schema decisions with evidence.
2. MCP persistence, settings and use-time invalidation.
3. Tool contract and registry, with notes and `auth.me` tools calling existing RPC.
4. OAuth server and reserved protocol routes.
5. MCP transport connected to the tools.
6. Settings, consent and connections UI.
7. Security, backup, downstream and real-client gates.

`/mcp` stays runtime-disabled throughout. Tasks 1–3 expose no protocol endpoint (Task 2 adds only session-authenticated connection routes).

## Task 1 — Decide runtime, protocol, client and schema with evidence

- [x] Read the official TypeScript SDK's current server package docs/types and Web Standard transport. Confirm it builds and serves under workerd with no Node adapter. Record package name and exact version.
- [x] From current primary documentation of Claude, ChatGPT and the MCP Inspector, record: supported protocol revision(s), registration mechanism (CIMD and/or DCR), client identifiers/metadata URLs and exact redirect URIs. Record the source URL for each fact.
- [x] Choose one protocol (confirmed by the user) revision and one registration mechanism that all three targets support. If no single choice covers all three, stop and ask the user which client to drop or whether to build both (SPEC 2.2).
- [x] Decide the schema source: if the SDK's low-level tool handler accepts raw JSON Schema, add no schema dependency; otherwise add Zod 4 for tool schemas only. Record the evidence.
- [x] Add the SDK (and Zod only if required) with Bun. Add a narrow workerd protocol fixture for the chosen revision that asserts real serialized requests/responses.

Likely files: `package.json`, `bun.lock`, new `src/features/mcp/protocol.test.ts`. No temporary probe in the final diff.

Verification: `bun run check`; `bun run test -- src/features/mcp/protocol.test.ts`.

Acceptance: execution-log entry with versions, chosen revision, chosen registration mechanism, verified client URLs and schema decision, each with sources. Update SPEC sections 6 and 7.2 with the choices.

## Task 2 — Persistence, settings and use-time invalidation

- [x] Add `src/features/mcp/plugin.ts` (after `auth` and `settings`) with `mcp_`-prefixed migrations for the grant and token tables (the consent, code and client-cache tables wait for Task 4, see the log), all in `rowlessTables`, and thin `read`/`write` RPC wrappers. No alarm.
- [x] Add `src/features/mcp/settings.ts` (`mcp.enabled`, `mcp.baseUrl`, `mcp.allowedClients`) and `clients.ts` presets from Task 1 evidence (plus the development-only loopback preset).
- [x] Implement token generation with Web Crypto, hash-only storage, configuration and user fingerprints (SPEC 7.3), spent-refresh history with the per-grant cap, expiry and bounded pruning, row caps checked in the inserting transaction.
- [x] Implement `mcpAuthenticate(token)` as a `read` RPC method (SPEC 4.3): live enable, resource, client allowed, both fingerprints, active account, effective forced-password policy, scopes; returns the safe account projection, grant ID and scopes; counts the per-user rate window in memory; writes no SQL.
- [x] Implement in-memory rate windows in the `Db` instance: fixed-size maps, oldest-first eviction, `CF-Connecting-IP` only. (The window class and the per-user call limit are done; the per-IP ceilings are applied where the endpoints exist, Tasks 4 and 5.)
- [x] Implement admin revoke-all (`POST /api/admin/mcp/revoke-all`) and self-service list/revoke (`/api/mcp/connections`), same-origin writes, ownership in `server.ts`, available while runtime-disabled.
- [x] Tests: every row of the SPEC 7.3 invalidation table (including pause/resume, reactivation tradeoff and the hash-upgrade case), fingerprint mismatch after settings changes made through the real settings route, row caps, rate-window eviction, revoke-all, `mcpAuthenticate` proceeding while a backup holds the write lock, backup roundtrip with zero MCP rows.

Likely files: new `src/features/mcp/{plugin,contract,server,settings,clients,tokens,limits}.ts` (merge files where they stay small), `routes/api/mcp/connections/index.ts`, `[id].ts`, `routes/api/admin/mcp/revoke-all.ts`; tests `tokens.test.ts`, `invalidation.test.ts`, `limits.test.ts`.

Verification: `bun run check`; `bun run test -- src/features/mcp/tokens.test.ts src/features/mcp/invalidation.test.ts src/features/mcp/limits.test.ts tests/migrations.test.ts tests/backup-lock.test.ts tests/backup-dump.test.ts`.

Acceptance: every invalidation rule holds through real settings/auth routes with no change to auth or settings source; backups contain no MCP rows.

## Task 3 — Tool contract, registry, MVP tools

- [x] Add the pure tool definition type (SPEC 4.2) separately from runtime registry code.
- [x] Discover `features/*/tools.ts`; validate owning plugin, ID prefix, tool-name rules and duplicates; keep only active plugins. Actor-free immutable registry.
- [x] Add the Worker-side call helper: given the authenticated user and scopes from `mcpAuthenticate`, check scope and tool access, parse arguments, run the tool, check its output, and write one structured Worker log line (no arguments, results or tokens). No `Db` change.
- [x] Build JSON Schema from `contract.ts` constants and validate with the existing parsers (`parseNote`, and the auth account projection). Reject unknown fields, including owner/actor fields.
- [x] Add `src/features/notes/tools.ts` (`list`, `get`, `create`, `update`, `delete`) calling the existing RPC methods (`listNotes` takes a URL search string: build it from validated arguments with `URLSearchParams`), and `src/features/auth/tools.ts` (`me`) returning the projection from `mcpAuthenticate`. Descriptions state ownership and side effects; delete is destructive; publishing is outward-facing.
- [x] Tests (tokens from Task 2 issuance functions, not hand-inserted rows): unknown tool, malformed input, forged owner field, cross-user note access, read-only scope rejecting writes, a read tool proceeding while a backup holds the write lock, a write tool waiting for it, a synthetic disabled plugin's tool absent.

Likely files: new `src/server/tool.ts` (types), `src/server/tools.ts` (discovery and call helper), `tests/tools.test.ts` (`vitest.config.ts` runs only `tests/` and `src/features/`, so a test in `src/server/` would never run); new `src/features/notes/tools.ts`, `src/features/auth/tools.ts`; `tests/backup-lock.test.ts`, `tests/plugins.test.ts`.

Verification: `bun run check`; `bun run test -- src/server/tools.test.ts tests/backup-lock.test.ts tests/plugins.test.ts src/features/notes/notes.test.ts src/features/auth/profile.test.ts`.

Acceptance: `src/server/db.ts` and `METHOD_KINDS` unchanged; reads write nothing; no circular import through `plugins.ts`; notes and auth HTTP tests pass unchanged.

## Task 4 — OAuth server and reserved routes

- [x] Mount `/mcp`, `/oauth/*` and the two `/.well-known/*` paths explicitly in `src/index.tsx` before the renderer/fallback; reject plugin route collisions. Leave `/api/*` and `serverApi` unchanged.
- [x] Serve both metadata documents from settings, never Host; `no-store`; issuer identification; OAuth/Bearer error formats.
- [x] Implement the Task 1 registration mechanism only (CIMD or restricted DCR, SPEC 7.2), with rate and row caps.
- [x] Implement browser-bound consent requests, local error rendering, safe login return, deny/approve POST, single-use code with full binding, form-encoded token and revoke endpoints, refresh rotation and replay revocation.
- [x] Tests: full real-Worker flow with a real browser session; spoofed consent, redirect, issuer, resource and scope; code replay; concurrent exchange and refresh; expiry; revocation; disabled MCP; protocol errors never HTML.

Likely files: `src/index.tsx`, `src/server/routes.ts` (collision check); new `src/features/mcp/http.tsx`, `consent.tsx`, `oauth.ts`, `oauth.test.ts`.

Verification: `bun run check`; `bun run test -- src/features/mcp/oauth.test.ts src/features/mcp/invalidation.test.ts tests/authz.test.ts tests/plugins.test.ts src/features/auth/google-route.test.ts`.

Acceptance: token issuance only through a legitimate consent; duplicate exchange/refresh cannot mint two valid grants.

## Task 5 — MCP transport

- [x] Create the SDK server/transport per request with actor-free metadata; no request state in module singletons.
- [x] Exact `/mcp` POST boundary per SPEC 6: size caps, Origin/CORS, Bearer challenge, 405, JSON results, sanitized errors. Tool list filtered by the grant's user and scopes; every call runs `mcpAuthenticate` first, then the Task 3 call helper.
- [x] Parity tests: HTTP creates a note → MCP reads/updates → HTTP sees the change; MCP creates → HTTP reads → MCP deletes; `auth.me` equals browser account fields; cross-user and read-only failures.
- [x] Negative tests: missing/invalid token, cookie-only, bad Origin, forged tool name, disabled plugin, oversized result, chosen revision fixture.

Likely files: new `src/features/mcp/transport.ts`, `transport.test.ts`; extend `protocol.test.ts`.

Verification: `bun run check`; `bun run test -- src/features/mcp/protocol.test.ts src/features/mcp/transport.test.ts src/features/mcp/oauth.test.ts src/features/notes/notes.test.ts src/features/auth/profile.test.ts tests/authz.test.ts src/server/tools.test.ts`.

Acceptance: authorization enforced at invocation, not only at listing; HTTP notes/auth tests unchanged and passing.

## Task 6 — Settings, consent and connections UI

- [x] Ask the user before loading any UI skill (global rule); otherwise follow existing settings, account, page and dialog patterns.
- [x] Settings guide: endpoint copy, pause versus revoke explanation, misconfiguration warning, "Cabut semua koneksi" with confirmation.
- [x] `/oauth/authorize` consent page: client, callback origin, account, scopes, approve/deny, loading/error states; safe login return; no tokens in the page.
- [x] `client.ts` navigation and `/app/mcp` page: own connections, last refresh, expiry, revoke; combined areas and mobile layout.
- [ ] Forced-password and Google-only eligibility without changing stored flags. (Forced password: verified in a browser. Google-only: not run, it needs Google credentials; the consent uses the browser session whatever the login method.)

Verification: `bun run check`; focused MCP tests touched. `bun run dev`, sign in as the local `admin` account (create at `/setup` only if missing), inspect desktop and mobile pages, run consent deny/approve and revoke with the local Inspector. Never reset `.wrangler/state`.

Acceptance: keyboard-accessible decisions, no overflow or token leak, accurate empty/error/disabled states, real grant issuance and revocation observed in the browser.

## Task 7 — Gates and documentation

- [x] Check every SPEC section 12 gate and record evidence; add deterministic regression tests for any uncertain race. (Table in the Task 7 log; gates 8 and 9 are partly unverified, as stated there.)
- [x] Synthetic project plugin fixture gains a tool without editing `main` and loses it when disabled.
- [x] Confirm the SDK does not reach browser bundles (`bun run build`, inspect the output).
- [x] Update README (enable, configure, connect, pause/revoke, supported clients and revision, browser-only operations, downstream tool example, limits) and `docs/plugins/SPEC.md` (`tools.ts` and the MCP call path). Mark this SPEC implemented only after the gates pass.
- [ ] Final focused tests for all touched files plus `bun run check` and `bun run build`, after the last edit.
- [x] Local Inspector connect/list/read/write/revoke (Inspector 2.16.0, see the Task 7 Inspector log). Claude/ChatGPT verification only with a separately authorized HTTPS test deployment and low-privilege accounts; otherwise record as unverified.
- [ ] Before any requested push of the committed implementation: `bun run check-branches`.
- [ ] Rewrite HANDOFF with observed commands/results and remaining gates.

Acceptance: all locally reachable gates have evidence; remote-client gaps are reported explicitly.

## Task 8 — Coding-agent compatibility (SPEC 7.2, 7.4, gates 11–12)

- [x] Add opt-in coding-agent preset, pinned Claude Code/Codex metadata identifiers and bounded DCR registrations for native callbacks and reviewed HTTPS relays. Validate registered host/path at authorization, exact redirect at exchange. Preserve hosted presets.
- [x] Reuse grants/access-token storage for 30-day manual tokens, with session-authenticated create, scope selection, existing limits and revocation. No refresh token or OAuth client ID for manual tokens.
- [x] Update localized settings and connections screen, including one-time token reveal/copy and Bearer instructions. Keep token out of listings and persistent browser state.
- [x] Focused workerd tests of native OAuth, negative redirects, manual expiry, scopes, revocation, account/settings gating and transport; typecheck; local browser verification. Report real-client verification separately.

Exit: a user can authorize a standards-compatible coding agent or create an expiring token for a compatible HTTP MCP client accepting Bearer headers. No new plugin hooks or transport.

## Review checkpoints

- After Task 1: user confirms the chosen revision, registration mechanism and schema decision.
- After Task 3: inspect the tool helper and tools for unnecessary abstraction.
- Before enabling any test deployment: OAuth negative tests and all invalidation/backup gates pass.

## Execution log

### 2026-11-26 — Design and plan (revision 1)

- Architectural direction approved: shared operations owned by plugins, optional `/mcp`, OAuth user delegation, default-off switch, explicit exposure; no Agent-Native adoption.
- Inspected the starter operation inventory, plugin/RPC model, settings save transaction, account lifecycle, workerd test helpers and docs layout. Read the ahwal-pb MCP reference and current MCP/SDK docs.

### 2026-11-26 — Review and revision 2

- Review against source: `/api/*` middleware already authenticates and notes RPC takes a trusted `userId` (`src/index.tsx`, `notes/plugin.ts`); durable admission writes would make MCP reads wait for backups; two new hooks were avoidable; the HTTP Zod cutover risked changing Indonesian messages (`parseNote` returns one combined message).
- Found: `users` has no security stamp; the settings save rewrites every submitted key; login can upgrade `password_hash` (`auth/server.ts`).
- User approved: HTTP unchanged; OAuth proof checked only in the DO; in-memory rate limits; use-time fingerprints, pause semantics and admin revoke-all instead of hooks; MVP of notes + `auth.me`, one registration mechanism, one revision, presets only; Zod only if the SDK requires it.
- Rewrote SPEC, PLAN and HANDOFF. No code, dependency, commit or push.

### 2026-11-26 — Revision 3

- Compared with Agent-Native actions (overview and access-control pages): one `defineAction` auto-mounted to UI hooks, HTTP, agent, MCP, A2A and CLI; exposed to agents by default; `needsApproval` documented as an approval flow, not an authorization boundary. Kept the idea (one definition per operation, explicit exposure), not the runtime.
- User approved: tools run in the Worker and call existing RPC after a `read` RPC `mcpAuthenticate`, like browser routes after `authStatus`. Removed `toolRead`/`toolWrite`; `Db` unchanged. Accepted the one-round-trip revocation window browser sessions already have. Write audit moves to the Worker log in the MVP.
- Updated SPEC, PLAN, HANDOFF and the published artifact. No code, dependency or push.

### 2026-11-26 — Task 1: runtime, protocol, client and schema (confirmed by the user, 2026-11-27)

Facts read from primary sources on 2026-11-26; each choice is an inference from them.

**SDK.** `@modelcontextprotocol/server` 2.4.0 (npm, published 2026-10-23; depends on `@modelcontextprotocol/core` 2.4.0 and `zod` ^4.2, no Node HTTP stack). The older `@modelcontextprotocol/sdk` 1.32.2 is not used: it pulls Express and Node-oriented packages. The v2 package has a `workerd` export condition (shim selects a Worker-safe JSON Schema validator) and a Web Standard transport, `WebStandardStreamableHTTPServerTransport`. Source: the package's own `package.json` and typings (installed under `node_modules`); API reference listed at https://ts.sdk.modelcontextprotocol.io/v2/. Added with `bun add` (two packages in `bun.lock`: server and core; `zod` was already resolved).

**Protocol revision.** Chosen: **2025-11-25**, stateless, plain JSON. Evidence: Claude and OpenAI document the 2025-11-25 authorization spec as their baseline (https://claude.com/docs/connectors/building/authentication.md, https://developers.openai.com/apps-sdk/build/auth); the Inspector's default protocol era is `legacy`, i.e. plain `initialize` (https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/protocol-eras.md); the SDK's latest 2025-era version is 2025-11-25 and it negotiates down to 2025-06-18, 2025-03-26, 2024-11-05 and 2024-10-07. A newer 2026-07-28 "modern" era exists (SDK and Inspector); neither Claude's nor OpenAI's documentation says their clients speak it for tool calls, and it adds `subscriptions/listen` event streams that SPEC section 6 excludes. Not served. **Unverified:** which revision each client really sends in `initialize` (documents are silent). The fixture proves 2025-11-25; real clients are Task 7.

**Registration mechanism.** Chosen: **CIMD**. All three targets also support DCR, so both were possible. Verified metadata documents (fetched live):

| Client | `client_id` (metadata URL) | Redirect URIs | Token auth | Source |
|---|---|---|---|---|
| Claude (claude.ai, Desktop, mobile) | `https://claude.ai/oauth/mcp-oauth-client-metadata` | `https://claude.ai/api/mcp/auth_callback` (docs warn it may become `claude.com`; allow-list both only after it changes) | `none` | live document; URL named in https://claude.com/docs/connectors/building/enterprise-managed-auth.md; callback in the authentication page |
| ChatGPT | `https://chatgpt.com/oauth/client.json` | `https://chatgpt.com/connector_platform_oauth_redirect` | `private_key_jwt` declared, `none` also supported | live document; https://developers.openai.com/apps-sdk/build/auth |
| Claude Code (optional, not a gate) | `https://claude.ai/oauth/claude-code-client-metadata` | `http://localhost/callback`, `http://127.0.0.1/callback`, port ignored | `none` | live document; authentication page |
| MCP Inspector (local) | no stable hosted document | `http://127.0.0.1:6274/oauth/callback` (web), `http://127.0.0.1:6276/oauth/callback` (CLI, TUI) | public client | https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/authorization.md |

Why CIMD: no unauthenticated `/oauth/register` endpoint, no client table and no per-connection client rows (Claude's docs warn DCR registers a new client on every fresh connection); the fetched URLs are fixed presets. The Inspector supports a static client (`--client-id`) and `--client-metadata-url`; the development-only preset is a static client with the loopback redirects above, never fetched. Conditions the server must meet: advertise `client_id_metadata_document_supported: true` and `"none"` in `token_endpoint_auth_methods_supported` (Claude falls back to DCR otherwise, and then fails because there is none); advertise `code_challenge_methods_supported: ["S256"]`; accept form-encoded `/oauth/token`; return RFC 9207 `iss` in the authorization response and advertise `authorization_response_iss_parameter_supported: true` (ChatGPT uses its stable redirect URI only when issuer identification is met, otherwise a per-connector URL that no exact preset can list); `resource` in the protected-resource metadata must equal the MCP URL exactly as the user types it. **Unverified:** that ChatGPT accepts a `none`-only token endpoint for CIMD (its document declares `private_key_jwt`; its docs say `none` is supported) and that Claude selects CIMD against this server. Both are Task 7 real-client checks; if either fails, stop and ask before adding DCR.

**Schema source.** Raw JSON Schema through the SDK's `fromJsonSchema`; no schema dependency of ours and no Zod import (Zod stays a transitive SDK dependency). Under workerd the SDK validates with its bundled `@cfworker/json-schema` (no eval). Observed in the fixture: arguments that break the schema (too long, missing field, an extra `owner` field under `additionalProperties: false`) return HTTP 200 with `result.isError: true` and an English text beginning `Input validation error`, and the tool does not run; an unknown tool returns JSON-RPC error -32602 `Tool nope not found`; an unsupported `mcp-protocol-version` header returns HTTP 400.

**Fixture finding that changes Task 5.** The raw transport answers `GET /mcp` with a long-lived `text/event-stream` even with no sessions (200). SPEC section 6 requires 405 and no streams, so the app's `/mcp` route must refuse GET and DELETE itself before the transport, and Task 5 must test what the transport does with a 2026-07-28-shaped request. The fixture pins the observed GET behavior, so an SDK change shows up as a failing test.

**Proof.** `bun run check` clean. `bun run test -- src/features/mcp/protocol.test.ts`: 7 tests pass in workerd. Full `bun run test`: 44 files, 390 tests pass. Not run: `bun run build` (SDK is only imported by a test; browser-bundle check stays in Task 7), any real client.

### 2026-11-27 — Task 2: persistence, settings and use-time invalidation

Built in `src/features/mcp/`: `clients.ts` (presets: Claude, ChatGPT, development-only Inspector), `config.ts` (base URL rules, live configuration), `settings.ts` (`mcp.enabled`, `mcp.baseUrl`, `mcp.allowedClients`, section "Akses MCP"), `contract.ts`, `tokens.ts` (256-bit prefixed tokens, SHA-256 only, fingerprints), `limits.ts` (in-memory windows keyed by the Durable Object's state), `server.ts` (`authenticate`, `issueGrant`, `refreshGrant`, `listConnections`, `revokeConnection`, `revokeAll`), `plugin.ts` (migration `mcp_0001_grants`; RPC `mcpAuthenticate` read, `mcpListConnections` read, `mcpRevokeConnection` write, `mcpRevokeAll` write), routes `GET /api/mcp/connections`, `DELETE /api/mcp/connections/:id`, `POST /api/admin/mcp/revoke-all`, and tests `tokens`, `invalidation`, `limits` plus `testing.ts`.

Deviations from the plan, each on purpose:

- **Tables.** Only `mcp_grants`, `mcp_access_tokens` and `mcp_refresh_tokens` exist. The consent-request, authorization-code and CIMD-cache tables depend on the exact OAuth flow, so Task 4 adds them in `mcp_0002_*` rather than freezing guesses now (migrations are append-only). Consequence: `revokeAll` ends grants only; Task 4 must add pending authorizations to it, with a test.
- **One small change in auth.** `auth/server.ts` exports `activeAccount(sql, id)`: an active account as `publicUser` shows it, plus its stored hash. It reuses the browser's projection and forced-password policy instead of copying them. No behavior of auth changed; the acceptance wording "no change to auth or settings source" is read as "no hook and no behavior change". Settings source is untouched.
- **Clients.** Claude Code is left out (optional, not a gate, needs port-agnostic loopback matching); add it as a preset when wanted.
- **Issuance and refresh have no RPC yet.** `issueGrant` and `refreshGrant` are server functions, tested inside the Durable Object; Task 4's token and consent routes wrap them in write RPC methods. Tests use them, never hand-inserted grants (only the spent-token cap test bulk-inserts spent rows).

Behavior worth knowing (all tested):

- Fingerprints bind a grant to the exact base URL plus the whole list of allowed clients, as the SPEC says. So **adding or removing any preset invalidates every existing grant**, including other clients' (document in the settings guide, Task 6). "Permanent" holds from the first refresh or revoke that touches the grant; until then, restoring the original URL, client list or role makes the grant valid again. A pause (MCP disabled, account inactive) never revokes; a binding mismatch does, on the next refresh.
- A login that upgrades the password hash changes the fingerprint (tested with a legacy-iteration hash).
- The per-grant cap of 2,000 spent refresh tokens equals about 21 days of one refresh every 15 minutes, so a client in constant use reconnects before the 30-day lifetime ends.
- `mcpAuthenticate` writes no SQL and proceeds while a backup holds the write lock; revoking a connection waits for the backup (tested). Backups keep the three tables' schema and none of their rows.
- Await points: hashes and fingerprints are awaited around the synchronous lookups. A change that lands in between either takes effect on the next call (revocation, the accepted window) or leaves a stale fingerprint that makes the grant unusable, never more permissive.

Proof: `bun run check` clean; `src/features/mcp` 4 files, 49 tests pass (protocol 7, limits 4, tokens 18, invalidation 20); full `bun run test` 47 files, 432 tests pass; `bun run build` succeeds. Not run: `bun run check-branches` (nothing is pushed), any browser flow, any real client.

### 2026-11-27 — Task 3: tool contract, registry, notes and `auth.me` tools

Built: `src/server/tool.ts` (pure types: `ToolDefinition`, `ToolSchema`, `ToolResult`, `defineTool`, `toolError`; no SDK or database value), `src/server/tools.ts` (`resolveTools` for tests, `tools` for this build, `denial`, `callTool`), `src/features/notes/tools.ts` (`notes.list|get|create|update|delete`), `src/features/auth/tools.ts` (`auth.me`). Tool files are found by `import.meta.glob('/src/features/*/tools.ts')`, validated against the plugin of the same folder, and kept only for active plugins. `Db`, `METHOD_KINDS`, every HTTP route and `plugins.ts` are unchanged; nothing imports `tools.ts` in the Worker yet, so the build is the same size.

Deviations and choices, each on purpose:

- **No `guard` field.** SPEC 4.2 lists an optional domain guard; no MVP tool needs one and a project can refuse inside `run` with `toolError`. Add it when a real tool needs it. `access: 'admin'` is kept (the role check belongs in one place, and it is tested with a synthetic tool).
- **Scope comes from `kind`** (`read` is `mcp:read`, `write` is `mcp:write`) instead of a second field that could disagree with it. `readOnlyHint` follows from `kind` too. The tool says only `destructive` and `idempotent`. Task 5 must send `destructiveHint: hints.destructive ?? false` (the protocol assumes true when absent).
- **Duplicate IDs cannot happen**: an ID must start with `<plugin>.`, a plugin has one `tools.ts`, and an object has unique keys. No dead duplicate check.
- **Output check is in `callTool`**, using the SDK's own validator (`fromJsonSchema(...)['~standard'].validate`, the bundled `@cfworker/json-schema` under workerd). Data outside the output schema (`additionalProperties: false`) becomes a sanitized `internal` failure, so a stray column cannot leave. Task 5 registers the same `outputSchema` with the SDK, which validates again; that duplicate is cheap and keeps `callTool` independent of the transport.
- **Unknown fields are refused by the registry** from `inputSchema.properties` (own keys only, so `constructor` is refused too), before any parser. `parseNote` ignores extra keys, so this is what stops a forged `user_id`.
- **`notes.update` replaces the note** (all of title, content, status), like `PUT /api/notes/:id`; there is no partial update. `notes.list` takes `q`, `status`, `page`, `size`, and is strict where the browser's list reader is lenient (a `size` of 101 is an error, not a silent 20). No `sort` argument: the default order is newest first.
- **One line added in `list/contract.ts`**: `MAX_PAGE = 1_000_000` exported and used by `readListState`, so the tool schema does not copy the number. No behavior change. (`list` is a starter file; this is a constant.)
- **Test places.** `tests/tools.test.ts` (core, synthetic tools; 15 tests), `src/features/notes/tools.test.ts` (9), `src/features/auth/tools.test.ts` (1), `src/features/mcp/tools.test.ts` (2, with real tokens). The notes and auth tests build the caller from a real session (`/api/auth/me`), not a token, so they do not depend on the MCP plugin; the MCP test proves the token to caller step with `auth.me` and a synthetic write tool.

Contract Task 5 relies on (tested): `callTool(registry, db, caller, name, args)` never throws and answers `{ ok: true, data }` or `{ ok: false, code, message }`. Framework codes: `unknown_tool` (protocol error), `insufficient_scope` (OAuth challenge, HTTP 403), `forbidden`, `invalid_input`, `busy` (a write waited too long for a backup), `internal`; a tool adds its own (`not_found`). It logs one `console.info` JSON line per call (`event`, `tool`, `user`, `grant`, `outcome`, `ms`; never arguments, results or tokens).

Behavior worth knowing:

- A published note is readable at `/notes/<id>` by anyone; the `notes.create` and `notes.update` descriptions say so, and `notes.delete` says it is permanent.
- Read tools proceed while a backup holds the write lock; write tools wait, and answer `busy` when the wait runs out (tested through the real lock). The "uncaught exception ... Sedang membuat backup database" line in the test output also appears in `tests/backup-lock.test.ts` and is noise from the object's rejected promise.
- `auth.me` returns the user `mcpAuthenticate` already loaded (the same projection as `/api/auth/me`, proven equal in a test); it does no second lookup.

Proof: `bun run check` clean; full `bun run test` 51 files, 458 tests pass (26 new); `bun run build` succeeds. Not run: `bun run check-branches` (nothing is pushed), any browser flow, any real client.

### 2026-11-27 — Task 4: OAuth server and reserved routes

Built: `src/features/mcp/oauth.ts` (Durable Object side: `parseAuthorize` and `clientRedirect` are pure; `beginAuthorization`, `decideAuthorization`, `tokenRequest`, `revokeToken`, `metadata`), `http.tsx` (a Hono sub-app: both discovery documents, `GET`/`POST /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke`, preflight and JSON 405s), `consent.tsx` (the consent and notice pages), migration `mcp_0002_oauth` (`mcp_consents`, `mcp_codes`, both in `rowlessTables`), RPC `mcpMetadata` (read) and `mcpAuthorize`, `mcpDecide`, `mcpToken`, `mcpRevokeToken` (write). `src/index.tsx` mounts the sub-app before the public-settings middleware and the renderer, only while the `mcp` plugin is active. `src/server/routes.ts` refuses a route of another plugin at `/mcp`, `/oauth` or `/.well-known` while `mcp` is active. Small changes elsewhere: `auth/server.ts` exports `sessionUser` (binds a consent to the browser session), `tokens.ts` has two more kinds (`cn` consent nonce, `ac` code), `Issued` carries `scopes`, `prune` also removes expired consents and codes, `revokeAll` also deletes every pending consent and code.

Deviations and choices, each on purpose:

- **No client metadata fetch, no client table.** The preset already pins the exact `client_id` and redirect URIs, so a fetched CIMD document could only repeat or contradict it; fetching would add an outbound request, a cache and a timeout. SPEC 7.2 and 9 say so now. A request is accepted only for an allowed preset's exact `client_id` and one of its exact redirect URIs. Unverified until Task 7: that Claude and ChatGPT accept an authorization server that never fetches their document (they only see the server's metadata and flow).
- **The consent page is plain and functional**, not styled (inline CSS, no script). Task 6 designs and reviews it in the browser.
- **No `scope` asked means `mcp:read`** (SPEC 7.1 says scopes are explicit, 7.3 says the default is read only; least privilege wins, and a client that sends no scope still connects).
- **`resource` is required** and must equal `<origin>/mcp` exactly (`invalid_target` otherwise). It is stored with the code and compared again at exchange; a code made before the base URL changed is refused.
- **`scope` on refresh is ignored**: the grant's scopes never grow or shrink on refresh; the response states them.
- **Revocation works while MCP is paused**; the other OAuth endpoints and both documents answer 404 JSON (the consent page: a 404 notice).
- **Code and consent spend rules.** A consent is spent by the first valid decision (approve or deny) by its own session and user; wrong session, user, nonce or Origin leaves it untouched. A code is spent by any exchange that finds it (a wrong verifier, redirect, client or resource burns it), except when the client is not allowed at all (`invalid_client` before the code is looked at). A replayed code does not revoke the grant it created (RFC 6749 4.1.2 only says SHOULD); the code is simply gone.
- **CORS** is added only where an `Origin` is present and equals the origin of an allowed client's redirect URI (the Inspector's two loopback origins; Claude and ChatGPT's own origins), never a wildcard or credentials. Discovery, token and revoke answer it; `/mcp` will in Task 5 with the same helper (`allowOrigin`).

Contract Task 5 and 6 rely on (tested): authorize requests need `response_type=code`, S256 PKCE, `resource`, an allowed `client_id` and exact `redirect_uri`; unknown client or redirect shows an error page and never redirects; every other error goes to the redirect with `state` and `iss`. Approve redirects with `code`, `state`, `iss` (303); deny with `error=access_denied`. Token responses are `{ access_token, token_type: 'Bearer', expires_in: 900, refresh_token, scope }` with `no-store`. Per-IP ceiling: 30 authorize, token and revoke requests a minute (`CF-Connecting-IP`, shared key `local` when absent). 200 pending consents and codes at most.

Behavior worth knowing:

- Not signed in: GET authorize redirects to `/login?next=<authorize path and query>`; the login screen follows `next` with a full navigation, and Google login accepts `next` up to 2,048 characters, which an authorize URL stays under (a very long `state` could exceed it).
- A member who must change the password is sent to `/password`, no consent is stored; after changing it they start again from the client.
- Pausing MCP leaves a waiting code valid for its 60 seconds (tested); a consent decided while paused answers 404 and is not spent.
- The Worker bundle grew to 307 kB (the sub-app and JSX pages); the SDK is still not in it.

Proof: `bun run check` clean; `src/features/mcp/oauth.test.ts` 26 tests pass; full `bun run test` 52 files, 485 tests pass (one more test in `tests/plugins.test.ts` for the reserved paths); `bun run build` succeeds. Not run: `bun run check-branches`, any browser flow, any real client.

### 2026-11-27 — Task 5: MCP transport

Built: `src/features/mcp/transport.ts` (`createMcpEndpoint(registry)` and `mcpEndpoint`, a Hono sub-app for the exact path `/mcp`), mounted in `src/index.tsx` right after `mcpHttp`, before the page middleware, only while the `mcp` plugin is active. `transport.test.ts` has 17 tests through the real Worker, Durable Object, tools and tokens from `issue()`.

How a request goes: middleware asks `mcpMetadata` (MCP off is 404; an `Origin` must be the canonical origin or an allowed client's browser origin, else 403); OPTIONS is the preflight; POST has a 128 KiB body cap (413), needs `Authorization: Bearer`, calls `mcpAuthenticate` (`disabled` 404, `invalid_token` 401, `rate_limited` 429 with `Retry-After`), parses the JSON, then builds a server and a transport for that one request. Any other method is a JSON 405 with `Allow`. Every response is `no-store`.

Deviations and choices, each on purpose:

- **The server registers only the tools the caller may call** (`denial(tool, caller) === null`), so the list and the calls agree. A name the account may not use (`forbidden`) and a name that does not exist both answer the SDK's protocol error (-32602), so the answer does not reveal admin tools. Each handler still goes through `callTool`, which checks scope and access again, validates the output and writes the audit line.
- **`insufficient_scope` is decided before the SDK**, by a peek at the parsed body: a `tools/call` for a registered tool the grant lacks the scope for answers 403 with `WWW-Authenticate: Bearer error="insufficient_scope", scope="mcp:write", resource_metadata=...` and runs nothing. The SDK's own `scopeChallenge` option was not used: it needs the grant's scopes inside the SDK's auth context and gives no gain over this check.
- **One JSON-RPC message per request.** A batch is 400. The chosen revision has no batching, and a batch would run many calls on one authentication and one rate-limit hit. SPEC 6 now says so.
- **CORS headers are built in `transport.ts`**, not with `allowOrigin` from `http.tsx` (Task 4 said it would reuse it). Hono drops `c.header` values when a handler returns a raw `Response`, which the transport does; the endpoint therefore passes explicit headers to `c.json` and copies them onto the transport's response. Same policy: an exact origin, never a wildcard or credentials; preflight allows `POST, OPTIONS` and the headers `Authorization, Content-Type, Accept, MCP-Protocol-Version`; `WWW-Authenticate` and `Retry-After` are exposed.
- **A result over 1 MiB** becomes a tool error asking for less data; the cap is checked on the serialized `structuredContent` (UTF-8 bytes) in the handler, not in `callTool`. Success carries both `structuredContent` and the same JSON as text, for clients that read only text.
- **Tool failures** (`not_found`, `invalid_input`, `busy`, `internal`, a tool's own code) are `isError` results with the tool's Indonesian message; `busy` therefore has no HTTP 503, because the call is already inside a JSON-RPC response.
- **The 2026-07-28 shape:** a request with `MCP-Protocol-Version: 2026-07-28` is 400 from the SDK (tested), like any version it does not serve.
- Two small Durable Object round trips per request (`mcpMetadata`, then `mcpAuthenticate`). Accepted for now; merging them would change the RPC contract of Tasks 2 and 4.

Proof: `bun run check` clean; `transport.test.ts` 17 tests pass (missing, cookie-only, unknown and revoked tokens; MCP off; GET and DELETE 405; foreign Origin; preflight; oversized body, bad JSON, batch, 2026-07-28; initialize; filtered list and hints; scope challenge with nothing created; forged and unknown tools; undeclared argument; `auth.me` equals the browser's account; HTTP-to-MCP and MCP-to-HTTP note round trips; another account's note is not found; one audit line without arguments or token; the 1 MiB cap through a test registry); full `bun run test` 53 files, 502 tests pass; `bun run build` succeeds, Worker 1,007 kB (247 kB gzip) with the SDK in. Not run: `bun run check-branches`, any browser flow, any real client.

### 2026-11-27 — Task 6: settings guide, consent page, connections page

Built: `src/features/mcp/admin/McpGuide.tsx` (shown by `Settings.tsx` under the `mcp` section, the same way `GoogleGuide` is under `auth-google`), `src/features/mcp/app/Connections.tsx` with `routes/app/mcp/index.tsx` and `client.ts` (sidebar entry "Koneksi MCP" in `/app`), a restyled `consent.tsx`, and `pages.test.ts` (4 tests). Small changes elsewhere: `GET /api/mcp/connections` also answers `endpoint` (the resource URL, or null while MCP is off); `ClientPreset` has a short `name` ("Claude") next to the long `label`, used on the consent page and in connections.

A real bug, found only in the browser, fixed: the consent page sent `Referrer-Policy: no-referrer`, and with it Chrome sends `Origin: null` on the form's POST, so the decision answered 403 "Permintaan harus berasal dari situs ini." Approving from a browser had never worked since Task 4; the tests set `Origin` by hand. It is `same-origin` now (Origin kept, no referrer to another site), pinned in `pages.test.ts`.

Choices, each on purpose:

- **`Settings.tsx` imports `McpGuide` directly**, like `GoogleGuide`. This edits a starter file on `main`; a generic per-section slot would be a new contract with one user. If a second plugin needs a guide, make the slot then.
- **The consent page is no longer script-free.** One inline line stops a second click: the first decision spends the consent, so a double click ended on an expiry page although the connection had worked. Checked in a browser: a double click sends one POST. It loads no font or file from another site (system fonts; `DM Sans` only if installed), because it is an authorization page.
- **The write permission is marked** (warning color on its line), the read line is not. The page names the app, the exact origin it returns to, and the account, which is what a person needs to refuse a forged request. Buttons keep the same order on every screen size so Tab order matches what is seen (Tolak, then Izinkan).
- **The guide describes the saved settings**, not the pending edit: the address shows only when the saved values run MCP (`runtimeOf`), and a misconfiguration warning lists each reason (no URL, invalid URL, no client, a development-only client on a non-loopback URL). It says what pause and revoke each do, and what a write permission allows.
- **`/app/mcp` stays usable while MCP is off**: an alert says connections are kept and only revoking works, and the empty state gives the address when it is on.

Proof (real browser: Playwright with the cached Chromium, `bun run dev`, local `admin` account, preset `inspector` on `http://localhost:5173`): guide in three states on desktop and phone; consent page on desktop, phone, dark mode, with keyboard focus; deny (`error=access_denied`, `state`, `iss`); approve with a double click (one callback request); code exchange; `tools/list`; `notes.create` and `notes.list`; the connections page on desktop and phone; revoke through the dialog; the token then answers 401; logged-out authorize goes to `/login?next=…` and returns to the consent; a member with a temporary password lands on `/password` with no consent stored. Seen and fixed on the way: an endpoint URL split mid-word in the empty state, and the revoke dialog title changing while it closed. `bun run check` clean; full `bun run test` 54 files, 506 tests pass; `bun run build` succeeds (Worker 1,009 kB). Not run: the real MCP Inspector UI (its flow was simulated step by step), Claude, ChatGPT, Google-only login, `bun run check-branches`.


### 2026-11-27 — Task 7: gates and documentation

Built: two tests in `src/features/mcp/transport.test.ts` (every `/mcp` error is JSON, never HTML; a synthetic project plugin gains and loses a tool over `/mcp`); README section "MCP (AI apps)" (turn on, clients and revision, what a connected app can do, browser-only operations, pause/revoke/invalidate, limits, a tool example for a feature) and a step in "Add a feature"; `docs/plugins/SPEC.md` ("Tools (`tools.ts`)", the call path, a row in "Disabling a plugin"); SPEC status and revision history. No source change in the plugin itself.

Gate evidence (SPEC 12; every test named is in the repo and passes):

| Gate | Evidence |
|---|---|
| 1 notes parity | `notes/tools.test.ts` (browser's note rules, another user's note is missing, owner and actor fields refused); `transport.test.ts` ("shares notes with the browser", "keeps one account's notes from another's token"). The notes routes are untouched: `git diff 4aeeb88~1 HEAD -- src/features/notes/routes` is empty, and `notes.test.ts` still passes unchanged. |
| 2 `auth.me` | `tokens.test.ts` ("shows the same account fields as the browser session does"); `transport.test.ts` ("returns the same account fields as the browser"); `auth/tools.test.ts`. |
| 3 listing, scopes, bypass | `tests/tools.test.ts` (registry, `denial`, `callTool`); `mcp/tools.test.ts` (read-only grant cannot write); `transport.test.ts` ("lists only what the grant may call", "challenges a write tool on a read-only grant", unknown and forged tools, undeclared argument). |
| 4 OAuth flow | `oauth.test.ts`: consent deny and approve, PKCE (a wrong verifier fails), `resource` binding (`invalid_target`), exact redirect (an unregistered one never redirects), code replay and concurrent exchange, refresh rotation, replay and concurrency, expiry, revocation. |
| 5 invalidation table | `invalidation.test.ts` covers each row of 7.3 (revoke, revoke-all, pause and resume, URL and client-list changes, password, role, deactivation, deletion, logout, session token not accepted); "keeps the schema of the MCP tables but none of their rows" for backups. The reactivation tradeoff is tested ("does not invalidate anything when the same values are saved again"). |
| 6 boundaries | `/api/*` same-origin protection is the starter's and unchanged (`tests/core.test.ts`); `transport.test.ts`: foreign Origin 403, cookie-only 401, GET/DELETE 405, and the new "never answers an error with an HTML page" (401, 403, 400, 405, 404 and a tool error are all JSON); `oauth.test.ts` asserts JSON content types for token, discovery and 405 answers. |
| 7 locks | `mcpAuthenticate` is a `read(...)` RPC and its code holds only `SELECT`s (`server.ts` `authenticate`; its rate window is in memory); `tests/backup-lock.test.ts` fails for any unclassified method and checks every write waits; `invalidation.test.ts` ("lets MCP authentication proceed while a backup holds the write lock"); `notes/tools.test.ts` (read tools answer during a backup, a long-waiting write is a retryable busy error). |
| 8 browser proof | Task 6 log: settings guide, consent, connections, deny, revoke, forced password, desktop and phone, keyboard focus, error states, dark mode. **Not run: Google-only login** (needs Google credentials). |
| 9 protocol and clients | `protocol.test.ts` and `transport.test.ts` exercise revision 2025-11-25. The real MCP Inspector 2.16.0 completed connect, list, read, write and revoke (see the Inspector log below; run after this table was written). **Not run: Claude, ChatGPT**; their presets stay **unverified**. |
| 10 project plugin | `tests/tools.test.ts` ("keeps the tools of active plugins") and the new `transport.test.ts` case: a plugin folder with only a `tools.ts` gains `shop.ping` in `tools/list` and in `tools/call`, loses both when disabled, with no edit to `main`. An empty registry advertises no `tools` capability (the SDK's rule), so the real build always has at least `auth.me`. |

Bundle check: `bun run build`. The four client bundles (`dist/client/assets`) contain none of `modelcontextprotocol`, `WebStandardStreamableHTTPServerTransport`, `tools/call`, `fromJsonSchema` or `ajv`; the SDK is only in the Worker, `dist/starter/index.js` (1,009 kB, 248 kB gzip, unchanged by Task 7).

Environment note: the first full `bun run test` after the last edit timed out in several unrelated tests (about 100 s each). The machine was under heavy load from other services (load average 28, 13.5 of 16 GB used), plus a leftover `workerd` of mine from the Task 6 dev session, which was stopped. The final numbers are in the next entry.

Final run after the last edit: `bun run check` clean; `bun run build` succeeds (Worker 1,009 kB, 248 kB gzip, SDK in no client bundle); `bun run test`: 54 files, 508 tests. The full run under load (average 33) had 2 timeouts in unrelated files (`tests/project-identity.test.ts`, `tests/ui-period.test.ts`); both files pass when rerun alone (16 tests) once the load fell. Not run: real Inspector, Claude, ChatGPT, Google-only login, `check-branches`. Task 7's remaining boxes (Inspector, `check-branches`) stay open on purpose.

### 2026-11-27 — Task 7: the real MCP Inspector (SPEC gate 9, local part)

Run: `@modelcontextprotocol/inspector@2.16.0` (web UI, started with `--web --catalog <file>`; `npx` downloaded it, with the user's approval) against `bun run dev`, with MCP on, base URL `http://localhost:5173` and only the `inspector` preset allowed. Driven by Playwright (the cached Chromium) because the Inspector is a browser app; every step below was done in its own UI, not simulated.

Result, all passing:

- **Connect:** the Inspector found the protected-resource and authorization-server metadata, sent the browser to `/oauth/authorize` (`client_id=mcp-inspector-dev`, `redirect_uri=http://127.0.0.1:6274/oauth/callback`, `code_challenge_method=S256`, `scope=mcp:read mcp:write`, `resource=http://localhost:5173/mcp`), showed our consent page ("Izinkan MCP Inspector memakai akun Anda?"), got `code`, `state` and `iss` back, and exchanged the code at `/oauth/token` (200, JSON). It then showed "MCP 2025-11-25" and "Connected" (`initialize`, `notifications/initialized`, `tools/list`, all OK). A second connect reused the stored token with no new consent.
- **List:** `Tools (6)`: `auth.me`, `notes.create`, `notes.delete`, `notes.get`, `notes.list`, `notes.update`.
- **Read:** `auth.me` returned the same fields as the browser session; `notes.list` returned the account's notes.
- **Write:** `notes.create`, `notes.update` (to `published`) and `notes.delete` through the Inspector; after each, `GET /api/notes` in the browser session showed the same state (create, then update, then deletion). `notes.get` of an unknown id showed `Tool Error: Catatan tidak ditemukan.`.
- **Revoke:** with the Inspector connected, the three connections on `/app/mcp` were revoked through the confirm dialog (three `DELETE /api/mcp/connections/*`); the list became empty. The Inspector's next call sent the revoked token (`POST /mcp`, 401), tried the refresh token (`POST /oauth/token`, refused) and was sent to `/oauth/authorize` again: the connection really ended. The Worker log shows that order.

Two findings, neither a server bug, both worth knowing:

1. **Inspector 2.x cannot connect to this server as an ad-hoc `--server-url` target.** It fails at once with "Incompatible auth server: does not support dynamic client registration", because it has no client ID and our server has no DCR (on purpose). It works with a catalog entry that carries a static client: `{ "mcpServers": { "<name>": { "type": "streamable-http", "url": "<base>/mcp", "oauth": { "clientId": "mcp-inspector-dev", "scopes": "mcp:read mcp:write" } } } }`, run as `inspector --web --catalog <file>`. The redirect the Inspector uses (`http://127.0.0.1:6274/oauth/callback`) is one of the `inspector` preset's two, so the preset needed no change. Task 1 had recorded a `--client-id` option of the 0.x Inspector; in 2.16 the static client lives in the catalog entry (`settings.oauthClientId` in the UI's settings).
2. **On a machine without an OS keychain (this WSL), the Inspector loses OAuth tokens** unless started with `MCP_INSPECTOR_SECRET_STORE=memory` (or `file`). With the default it exchanged the code successfully (our side showed `/oauth/token` 200 and a grant) but never stored the tokens, so the next connect sent no `Authorization` header and started a new consent. It looked like a server problem; it was not. With `memory`, tokens stay in the Inspector process and nothing is written to disk.

Still not run: Claude, ChatGPT (need an authorized HTTPS deployment), Google-only login. `check-branches` is not run yet (it checks committed HEAD; this entry is not code).

### Gemini (2026-11-29)

User decision, after confirming by hand in ahwal-pb that Gemini connects when the server accepts its self-registration (DCR) and the Google OAuth relay redirect. Design in SPEC 7.2 ("Gemini"): a `gemini` preset with `redirectPatterns` and `dynamic: true`, and a **stateless** `POST /oauth/register` (RPC `mcpRegister`, a `read`): no table, no migration, no cap. The registration is advertised and answered only while Gemini is allowed. `parseAuthorize` and the consent decision use `allowsRedirect` (exact URI or pattern); the code and token steps still compare the exact redirect stored with the code.

Differences from ahwal-pb: there each registration is a row (`mcp_oauth_clients`, cap 50) and the `client_id` is that row's ID; here `client_id` is the fixed `gemini`. The six redirect patterns and the limit of 6 URIs per registration are the same.

Evidence: `src/features/mcp/oauth.test.ts`, describe "a client that registers itself (Gemini)": not offered and 404 until allowed; fixed client ID, nothing stored, name and auth method ignored; 11 refused bodies (other host, look-alike host, HTTP, query, seven URIs, another client's redirect, mixed good and bad); non-JSON and oversize bodies; the per-IP ceiling; a full registration, consent and code exchange with tokens that authenticate as the user; redirects outside the patterns refused at authorize; removal from the list ends it. `bun run check` clean.

Not verified: a real Gemini connector against this server (it was against ahwal-pb). The first real run should confirm the `/register` body Gemini sends and that it accepts a `token_endpoint_auth_method` of `none` in the answer.

### 2026-12-19 — Task 8: Coding agents and manual tokens

- User chose OAuth plus an optional manual Bearer token. Claude Code and Codex client metadata were checked at their published URLs ([Claude Code](https://claude.ai/oauth/claude-code-client-metadata), [Codex](https://chatgpt.com/oauth/codex/client.json)); both use public native loopback clients. OMP uses DCR in its [OAuth flow](https://github.com/can1357/oh-my-pi/blob/main/packages/coding-agent/src/mcp/oauth-flow.ts). Gemini CLI documents random-port `/oauth/callback`; VS Code documents its loopback and relay callbacks in [#278512](https://github.com/microsoft/vscode/issues/278512); Cursor/Grok documents its fixed callbacks and public registration in [MCP documentation](https://cursor.com/docs/mcp). No arbitrary client metadata fetch, no protocol transport change.
- `bun run check` passed. `bun run test -- src/features/mcp tests/locale.test.ts tests/backup-lock.test.ts tests/disabled-plugins.test.ts tests/plugins.test.ts` passed (12 files, 217 tests). Coverage includes pinned client flows, restricted registration, port matching, code exchange, refresh, expiry/cap, manual-token scopes and lifecycle, rowless backup, settings and locale.
- Local Chromium: enabled Coding agent in Admin Settings; `/app/mcp` at 1200 and 360 px; created a read-only token, saw the one-time reveal and copy-success notification, closed it, listed `auth.me`, `notes.get`, `notes.list` over authenticated HTTP (200), revoked through the UI and confirmed the same token returned 401. The browser denied clipboard read permission, so clipboard contents were not independently read. Restored the original local setting.
- Not verified: real coding-agent OAuth sessions and deployed server behavior. Unknown metadata URLs can use DCR where the client supports it, otherwise manual tokens. Downstream checks run on the feature branch PR before merging to main.
