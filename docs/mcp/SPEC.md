# Shared actions and MCP

Status: proposed detailed design, revision 3 (2026-11-26). The user approved the architectural direction and, after two reviews, the simplifications recorded in section 14. Implemented in PLAN Tasks 1 to 7 on `main`; the gates in section 12 have local evidence except Claude and ChatGPT (gate 9) and Google-only login (gate 8), listed in the PLAN log (Task 7); the local Inspector passed. Plan: [PLAN.md](./PLAN.md). Session state: [HANDOFF.md](./HANDOFF.md).

## 1. Outcome

`main` provides an optional authenticated MCP server at `/mcp`. A plugin exposes operations as MCP tools by declaring them; a downstream project adds tools inside its own plugins without editing starter files. A tool runs in the Worker exactly like a browser route: it authenticates its caller, then calls the feature's existing `Db` RPC methods with the authenticated user's ID, after the same `contract.ts` validation. Both surfaces keep one set of business rules, and `Db` gains no core method.

MCP is a transport for existing application capabilities, not a second backend or a privileged database console. Admins enable the integration; each user separately consents to a client acting with a subset of that user's current rights.

## 2. Scope

### 2.1 First release (MVP)

- A small tool definition and registry, owned by plugins.
- Tools: `notes.list`, `notes.get`, `notes.create`, `notes.update`, `notes.delete`, `auth.me`.
- OAuth authorization code with PKCE, consent, refresh rotation, revocation and discovery.
- One client-registration mechanism and one protocol revision, both chosen in PLAN Task 1 from the verified needs of the target clients (section 6, 7.2).
- Reviewed client presets in `features/mcp/clients.ts`.
- Global admin enable switch (pause), who may connect (every user or admins only), canonical public URL, allowed-client selection, admin "revoke all connections".
- Self-service connection list and revoke at `/app/mcp`.
- Tests for data ownership, live authorization, token lifecycle, backups and downstream plugin discovery.
- Coding-agent access (approved 2026-12-19): native OAuth clients and manually generated Bearer access tokens (sections 7.2 and 7.4).

### 2.2 Deferred until a concrete need

Each item below is a later, separate change; none is built speculatively.

- More tools (`auth.updateProfile`, `auth.listUsers`, `auth.userStats`, project tools).
- The second protocol revision.
- Project-defined client policies (`src/project/mcp.ts`): added on `main` as a slot only when a project needs a client the presets lack.
- A durable audit table of tool calls (the MVP logs to the Worker log).

### 2.3 Not included

- Agent-Native as a framework, an embedded chatbot, model inference, A2A, arbitrary SQL, generic collection CRUD, or anonymous MCP.
- New roles or a permission engine. Keep `admin`/`member`.
- Automatically exposing RPC methods, routes, secrets or future operations.
- Rewriting existing HTTP routes. Browser routes keep their middleware, RPC calls and error messages unchanged.
- A new schema library, unless Task 1 proves the SDK requires one (section 4.2).
- An approval workflow. Operations needing credential entry or high-consequence human approval stay browser-only.

## 3. Existing constraints

- `src/index.tsx` authenticates `/api/*` in middleware (`authStatus`) and passes the trusted user to routes; feature RPC methods take that `userId` from the Worker. This stays as it is: the Worker is trusted code, and a `userId` it passes after authentication is not client input.
- `/mcp`, `/oauth/*` and `/.well-known/*` are outside the `/api/*` guards; they need their own explicit protocol boundary. `serverApi` is limited to `/api/...`; do not widen it.
- Plugins are discovered from source and filtered through `plugins.active`. Disabled plugins keep migrations but install no RPC methods or routes.
- SQL and ownership rules live in feature `server.ts`, inside the single `Db` Durable Object. Every write takes the backup write lock; reads do not.
- Settings files are discovered independently of active plugins. A build-disabled MCP plugin never serves its protocol, whatever its settings say.
- Google-only login changes the effective forced-password policy. MCP eligibility uses the same effective policy as browser authentication.
- `users` has no security stamp column, and the settings save rewrites every submitted key. The design below needs neither.

## 4. Tool contract and execution

### 4.1 Ownership and naming

Each feature may export a named tool map from `features/<name>/tools.ts`, discovered separately from `plugin.ts` (importing handlers into the manifest would couple plugin initialization to the registry). Each file is validated against an existing plugin; only tools of active plugins are included. Tool IDs are `<plugin>.<operation>` (for example `notes.create`), must start with the owning plugin's name, and must satisfy the MCP tool-name character/length rules of the chosen revision. Duplicates and malformed definitions fail at startup/build.

The registry is server-only. Browser code never imports it, feature server files or the MCP SDK.

### 4.2 Definition

| Field | Contract |
|---|---|
| ID | Stable plugin-prefixed name; also the MCP tool name |
| Description | What it does, ownership limits and side effects |
| Input/output JSON Schema | Built from the feature's `contract.ts` constants (for example `NOTE_LIMITS`), never hand-copied numbers |
| Parse | The feature's existing `contract.ts` parser (for example `parseNote`); one validation rule set for HTTP and MCP |
| Kind | `read` or `write`, matching the RPC methods it calls; used for scope and hints. Backup-lock classification comes from those RPC methods themselves |
| Access | `user` or `admin`; an optional domain guard for project rules |
| Scope and hints | `mcp:read` or `mcp:write`; `destructiveHint`, `idempotentHint`, `readOnlyHint` describe behavior and never authorize |
| Run | Runs in the Worker: `run(db, user, args)` calls the feature's existing RPC methods (for example `db.listNotes(user.id, …)`); `user` comes from the authenticated token, never from arguments; no Hono, `Response` or HTTP self-call |

Schema source: if the chosen SDK accepts raw JSON Schema through its low-level tool handler, use that with the existing parsers and add no dependency. Only if Task 1 shows the SDK requires a schema library does Zod 4 become a dependency, and then only for tool schemas; HTTP routes keep their parsers.

Results are typed data or a structured error with a stable code and an Indonesian message. Unexpected errors become sanitized internal errors. Outputs never contain credential hashes or internal columns.

### 4.3 Call path

An MCP tool call follows the same pattern as a browser API request:

| Step | Browser `/api/*` (today) | MCP `/mcp` |
|---|---|---|
| Authenticate | Middleware calls `db.authStatus(cookie)` | Transport calls `db.mcpAuthenticate(token)` |
| Result | Live user, or 401/403 | Live user, grant ID and scopes, or 401 |
| Validate | Route calls the `contract.ts` parser | Tool calls the same parser; unknown fields, including owner or actor fields, are rejected |
| Authorize | Path rules (`/api/admin`) | Granted scope and tool access |
| Operate | Route calls `db.<rpc>(user.id, …)` | Tool `run` calls the same `db.<rpc>(user.id, …)` |
| Ownership | In `server.ts` | In `server.ts`, unchanged |

`mcpAuthenticate` is a `read` RPC method of the MCP plugin. In one synchronous step it looks up the access-token hash, loads its grant and the live user, and checks expiry, revocation, runtime enable, canonical resource, client still allowed, configuration and user fingerprints (section 7.3), active account and effective forced-password policy. It returns the user's safe account projection (what `auth.me` returns), the grant ID and the scopes. It also counts the call against the in-memory per-user rate window (no SQL write). It writes nothing to the database, so MCP reads never wait for a backup.

Backup-lock classification is inherited: each tool calls RPC methods already wrapped in `read(...)` or `write(...)`. No dynamic dispatch method exists, so no write can hide under a read classification.

Accepted tradeoff: a revocation committed between `mcpAuthenticate` and the operation takes effect on the next call (one RPC round trip). Browser sessions have the same window today between `authStatus` and the route's RPC. Ownership and record rules are still enforced inside the operation's own transaction.

Tools that need network calls between writes are out of scope; existing `steps(...)` RPC is unchanged.

### 4.4 HTTP routes

Unchanged. Notes and account routes keep their middleware authentication, RPC calls, status codes and Indonesian errors. Parity comes from tools calling the same RPC methods and `contract.ts` parsers, not from routing HTTP through tools. Do not add a generic `/api/actions/:name` endpoint.

## 5. Operation coverage

| Operation | Tool | Exposure |
|---|---|---|
| List/get own notes | `notes.list`, `notes.get` | `mcp:read`; owner only |
| Create/update/delete own notes | `notes.create`, `notes.update`, `notes.delete` | `mcp:write`; owner only; delete destructive; publishing via update is an outward-facing write and the description says so |
| Read own account profile | `auth.me` | `mcp:read`; same safe fields as browser account status, no session/setup details |
| Edit own display name; admin user list/stats | — | Deferred (section 2.2) |
| Account create/delete, password reset, role/activation | — | Never exposed |
| Login/signup/setup/logout/password/recovery/Google | — | Never exposed |
| Settings, including MCP settings | — | Never exposed; an agent cannot enable itself or widen its grant |
| Backup | — | Never exposed |
| Public pages, site version, public settings | — | Not tools |
| MCP connection management | — | Browser only |

Routine note writes need no per-call human approval; OAuth write consent authorizes them. Retry hints do not guarantee exactly-once delivery: clients must not blindly retry a create after an ambiguous disconnect.

## 6. MCP protocol boundary

Use the official TypeScript server SDK, `@modelcontextprotocol/server` 2.4.0, with `WebStandardStreamableHTTPServerTransport` created per request (`sessionIdGenerator: undefined`, `enableJsonResponse: true`) and tools declared with `fromJsonSchema` (raw JSON Schema, the SDK's bundled validator; no Zod in our code); no Node HTTP adapter and no hand-written JSON-RPC parsing. Task 1 ran it under workerd. **Chosen revision (confirmed by the user): 2025-11-25**, which is the only release gate. The SDK negotiates older 2025-era revisions at no extra code; the newer 2026-07-28 era and its `subscriptions/listen` streams are not served. The raw transport opens an event stream for GET, so the route answers GET and DELETE itself (below). Evidence: PLAN execution log, Task 1.

Surface: tools only (list and call). No resources, prompts, subscriptions, sampling, elicitation or long-lived streams. JSON responses. No persisted protocol session. No user or grant kept in module state between requests.

| Boundary | Policy |
|---|---|
| Endpoint | Exact `/mcp`; POST, one JSON-RPC message per request (a batch is 400); GET/DELETE answer 405 with `Allow`, never HTML, before the transport sees them (the raw transport would open an event stream) |
| Authentication | Bearer on every request; no cookie fallback; no query-string tokens |
| Disabled | 404; no tool execution or grant issuance |
| Payload | Max 128 KiB request, 1 MiB serialized result; oversized results return a bounded error with pagination guidance |
| Origin | Missing allowed (server clients); present must equal the canonical origin or a preset's browser origin; otherwise 403 |
| CORS | No wildcard, no cookie credentials; only preset browser origins; narrow preflight |
| Cache | `Cache-Control: no-store` on MCP, OAuth, consent and connection responses |
| Missing/invalid token | 401 with Bearer `WWW-Authenticate` naming the protected-resource metadata URL |
| Insufficient scope | OAuth `insufficient_scope` challenge; never upgrade a grant silently |
| Lists | Deterministic order; only tools the grant's user and scopes may call |
| Calls | Every call runs `mcpAuthenticate` and the scope/access check, even for names omitted from the list; unknown tools return protocol errors, not HTML |

Mount the protocol and OAuth paths explicitly in `src/index.tsx` before the renderer and page fallback. Reserve these exact paths and reject plugin route collisions. Handler code lives in `features/mcp/`.

## 7. OAuth server

### 7.1 Endpoints

The application is its own authorization and resource server, using the existing browser login. Google login is only upstream authentication; Google tokens are never MCP tokens.

| Method/path | Role |
|---|---|
| GET `/.well-known/oauth-protected-resource/mcp` | Protected-resource metadata |
| GET `/.well-known/oauth-authorization-server` | Authorization-server metadata |
| GET `/oauth/authorize` | Validate request, then login/consent page; GET never grants |
| POST `/oauth/authorize` | Same-origin consent submission bound to user, session and request |
| POST `/oauth/token` | Form-encoded code exchange or refresh; no cookies |
| POST `/oauth/revoke` | Form-encoded revocation; RFC 7009 non-disclosing |
| POST `/oauth/register` | JSON registration for Gemini and coding agents; 404 unless one is enabled (7.2) |
| GET or POST `/api/mcp/connections`, DELETE `/api/mcp/connections/:id` | Session-authenticated self-service; POST creates a manual token, DELETE revokes; writes same-origin |
| POST `/api/admin/mcp/revoke-all` | Admin: revoke every grant and pending authorization |

Authorization requests need `response_type=code`, `code_challenge_method=S256`, explicit scopes, the exact registered redirect URI and `resource=<canonical origin>/mcp`. The one-time code is bound to user, client, redirect URI, resource, scopes, PKCE challenge and expiry. Return `iss`; preserve `state`. An invalid client or redirect renders a local error, never a redirect to the untrusted URI.

The canonical base URL is an admin setting, never derived from Host or forwarded headers. Production requires an HTTPS origin without path, query, fragment or userinfo; local development allows only explicit loopback HTTP.

### 7.2 Client trust and registration

`features/mcp/clients.ts` holds reviewed presets. Each preset names exact client identifiers or CIMD URLs, exact redirect URIs (a native loopback port range only where the preset says so) and optional browser origins. The admin selects enabled presets in settings; no client is trusted by default. Claude and ChatGPT presets use URLs verified from current primary documentation in Task 1, never guesses. A development-only loopback preset serves the local Inspector.

**Original mechanism (confirmed by the user): pinned CIMD.** Task 1 chose Claude `https://claude.ai/oauth/mcp-oauth-client-metadata` with redirect `https://claude.ai/api/mcp/auth_callback`; ChatGPT `https://chatgpt.com/oauth/client.json` with redirect `https://chatgpt.com/connector_platform_oauth_redirect`; and the local Inspector static client (`mcp-inspector-dev`, callbacks `http://127.0.0.1:6274/oauth/callback` and `http://127.0.0.1:6276/oauth/callback`). The server advertises `client_id_metadata_document_supported: true`, `token_endpoint_auth_methods_supported: ["none"]`, `code_challenge_methods_supported: ["S256"]` and `authorization_response_iss_parameter_supported: true`. Restricted DCR was added for Gemini and later coding agents, as described below.

The two mechanisms:

- **CIMD**: reviewed presets pin the known metadata URL and authorized callback(s). The server does not fetch metadata documents; native pinned clients may vary the loopback port, not the host or path. Unknown metadata URLs require a separately supported registration mechanism or a manual token.
- **Restricted DCR**: public clients only (`token_endpoint_auth_method=none`, `authorization_code` + `refresh_token`); every submitted redirect must match an enabled preset; match the actual redirect again at authorization and exchange. Client names are untrusted labels. Consent never auto-approves a registered client.
- **Gemini (added after Task 7, user decision; proven by hand in ahwal-pb):** Gemini registers itself with DCR and then uses a per-user path on Google's OAuth relay, so it has no CIMD document and no fixed redirect URI. Its preset (`gemini`, fixed `client_id` `gemini`) has `dynamic: true` and `redirectPatterns` (the six patterns Google documents: `https://oauth-redirect[-sandbox|-test].googleusercontent.com/{r,a}/<id>`, no query string). `POST /oauth/register` is **stateless**: it stores nothing and returns the preset's fixed `client_id`, `token_endpoint_auth_method: none`, and the submitted URIs, when 1 to 6 URIs all match one allowed dynamic preset; otherwise `invalid_redirect_uri`. The client's name and requested auth method are ignored (consent names the preset). It shares the per-IP ceiling, takes JSON up to 16 KiB, and exists only while an admin has allowed such a preset: the metadata document advertises `registration_endpoint` only then, and the endpoint answers 404 otherwise. What protects the flow is not the registration but the checks that stay: the preset must be allowed, and `parseAuthorize` and the consent decision both match the redirect against the preset again. Because no row is stored there is no registration table and no client cap. Every Gemini user shares one `client_id`, which is fine for a public client with PKCE; a grant is per user. Claude and ChatGPT are unchanged.

**Coding agents (approved 2026-12-19).** Add one opt-in `coding-agent` choice to `mcp.allowedClients`. It covers pinned native CIMD identifiers for Claude Code (`https://claude.ai/oauth/claude-code-client-metadata`) and Codex (`https://chatgpt.com/oauth/codex/client.json`), with HTTP `/callback` at `localhost` or `127.0.0.1`, any valid port. Other clients can use DCR, or the manual token option. No arbitrary external metadata fetch.

- DCR for public coding agents accepts canonical HTTP loopback URLs (`localhost`, `127.0.0.1`, `[::1]`), with no credentials, query or fragment, and reviewed exact HTTPS relays for VS Code and Grok Build (formerly Cursor). Register the submitted callbacks; ignore the port (not host or path) for native callbacks, per RFC 8252. At exchange compare the exact redirect used at authorization, including port. Reject unknown external hosts and confidential-client authentication methods. Client-supplied names are not identities; consent and connections name DCR clients "Coding agent". The two pinned IDs are named "Claude Code" and "Codex" (`clientName` in `clients.ts`). Their callbacks are loopback, so the name says which client ID was used; another program on the user's own computer could use the same ID.
- Store deduplicated DCR registrations in `mcp_native_clients` (rowless, up to 1,000 rows, 90-day registration lifetime, prune expired rows on registration). Expiration requires re-registration for new authorizations; issued grants retain their own expiry and revocation policy. Existing IP and pending limits apply. No outbound requests during registration. DCR is advertised when Gemini or coding agents are enabled.
- The existing hosted presets retain their restrictions. Agents without compatible automatic OAuth can use the manual token option if they support Streamable HTTP and Bearer authorization. Verify real-client compatibility separately.

Remote logos are never fetched or rendered; metadata is shown as text.

### 7.3 Grants and token lifecycle

- Scopes: `mcp:read`, `mcp:write`; write does not imply read; unknown scopes are rejected. Default request is read only.
- Consent shows client, callback origin, signed-in user, requested access, and that current application permissions still apply. Requested access is listed per plugin in the plugin's own words (`consent` in its `tools.ts`, docs/plugins/SPEC.md), only for plugins whose tools of that scope the user's role may call. It is bound to a random, ten-minute, browser-session-bound request that only that user can approve, once. OAuth `state` is not the consent POST's CSRF protection.
- Authorization code: 60 seconds, single use, consumed atomically (concurrent exchanges have one winner).
- Access token: opaque, ≥256 random bits, 15 minutes; only its SHA-256 hash is stored.
- Refresh token: opaque, ≥256 bits, rotated on every use; seven-day idle expiry within a 30-day absolute grant lifetime, never extended. Spent refresh hashes stay until the grant's absolute expiry; replaying any spent token revokes the grant. Concurrent refreshes have one winner; the loser's replay revokes the grant. Per-grant cap of 2,000 spent hashes; reaching it requires reconnecting.
- Tokens are bound to this issuer, resource and grant. Google tokens, browser session tokens and tokens of another deployment are rejected.

Invalidation is checked when a token is used, not pushed by other features, so no new plugin hook is needed:

| Event | Effect | How |
|---|---|---|
| User revokes a connection | Its tokens stop at once | Grant `revoked_at` set in one write |
| Admin "revoke all connections" | All grants and pending authorizations end | One write in the MCP plugin |
| MCP disabled | All calls and issuance stop at once (pause) | Live setting checked in every step |
| MCP re-enabled | Unexpired, unrevoked grants resume | Documented in the settings guide next to "revoke all" |
| Canonical URL or allowed clients changed | Affected grants permanently invalid | Grant stores a configuration fingerprint, SHA-256 of base URL and sorted allowed clients; mismatch fails |
| A grant's client removed from allowed presets | Its grants invalid | Same fingerprint, plus a live client check |
| Password changed or reset | Grants permanently invalid | Grant stores a user fingerprint, SHA-256 of the user's `password_hash` and `role`; mismatch fails |
| Role changed | Grants permanently invalid | Same user fingerprint |
| Account deactivated | All calls stop at once | Live `active` check |
| `mcp.access` set to admins only | Members' consent, calls, code exchange and refresh stop at once (pause); admins unaffected | Live setting checked in every step; not in the fingerprint, so setting it back resumes members' unexpired grants |
| Account reactivated | Unexpired grants resume | Accepted tradeoff (≤30 days, or the lifetime chosen for a manual token, at most a year for a read-only one); user or admin can revoke. A permanent cut would need an auth security stamp added on `main` |
| Account deleted | Rows removed | Foreign-key cascade |
| Browser logout | No effect on delegated connections | By design |

Because the configuration fingerprint covers the whole allowed-client list, adding or removing any preset ends every existing grant, not only that client's. Until a refresh or revoke touches a mismatched grant, restoring the original URL, client list or role makes it valid again; the first refresh marks it revoked for good. A pause (MCP disabled, account inactive, a role `mcp.access` leaves out) never revokes.

A login-time password-hash upgrade (`auth/server.ts`, when the hash parameters change) also changes the user fingerprint; this is rare and fails safe (the user reconnects). A mismatched fingerprint makes the grant unusable; the next write-path touch (refresh, revoke, pruning) marks it revoked. All checks run when the token is used (section 4.3), with the one-round-trip window stated there.

### 7.4 Manual access tokens

- A signed-in eligible account may create a token in `/app/mcp` only while the coding-agent option is enabled. Use an existing grant with internal client ID `mcp-manual`, one opaque access token with the same hash storage, and no refresh token. This ID is not an OAuth client.
- User chooses read-only (default) or read and write. It ends after 7, 30 (default) or 90 days, or after 365 days when it is read-only: a fixed list the server checks (`MANUAL_TOKEN_DAYS`, `tokenDaysFor` in `contract.ts`), so no token is without an end. The user may name it (up to 60 characters, column `name`, `mcp_0004_token_names`; "Token akses" without one). There is no earlier idle expiry, and OAuth grants keep their own lifetime. It counts toward the same ten-grant cap. Account, role, password, settings binding, MCP toggle, backup and per-user call limits match OAuth.
- `POST /api/mcp/connections` requires a same-origin eligible session. It returns the token once in a no-store response. The browser displays it once with a copy button, and the command or configuration for Claude Code, Codex and a generic `mcpServers` JSON with the token in it. No token in listings, URLs, logs or persistent browser storage. Existing individual and admin revoke-all controls apply.

## 8. Settings

`features/mcp/settings.ts` declares `mcp.enabled` (false), `mcp.access` (`user`: every active account; `admin`: admins only; public, so the browser can hide the sidebar entry), `mcp.baseUrl` (empty) and `mcp.allowedClients` (empty multiselect). Validation of each value uses the existing per-setting validation. The combination "enabled without a valid URL or client" is not rejected at save time (that would need a new settings hook); instead MCP fails closed at runtime and the settings guide shows an Indonesian warning while it is misconfigured. Project overrides change defaults or visibility as for any setting.

The guide shows `<baseUrl>/mcp`, the meaning of pausing versus revoking, the consequence of granting writes, and the "Cabut semua koneksi" button. No token is ever shown there.

## 9. Persistence, limits and backups

New migrations are append-only and prefixed `mcp_`. Use foreign keys, indexes, explicit expiry checks and bounded pruning during existing writes; no alarm and no background service.

| Table | Contents |
|---|---|
| Native client registrations (`mcp_native_clients`) | Registered client ID, exact callback list with native ports normalized, expiry (7.2); other presets need no table |
| Consent requests (`mcp_consents`) | Hashed nonce, user, browser-session hash, client, redirect, scopes, `state`, PKCE challenge, expiry |
| Codes (`mcp_codes`) | Hash, user, client, redirect, resource, scopes, PKCE challenge, expiry |
| Grants | User, client, resource, scopes, configuration fingerprint, user fingerprint, created/idle/absolute expiry, `revoked_at`, `last_refreshed_at` |
| Access tokens | Hash, grant FK, expiry |
| Refresh tokens | Hash, grant FK, consumed timestamp, expiry |

All of these are `rowlessTables`: restoring a backup never restores delegations or operational identities.

Rate limits live in memory in the `Db` instance: bounded maps with time windows, discarded on restart. Ceilings: 30 OAuth requests per client IP per minute, including registration; 60 MCP calls per user per minute. The IP comes only from Cloudflare's `CF-Connecting-IP`; maps have a fixed maximum size and evict oldest entries. Row caps: 10 active grants per user, 1,000 native client registrations, 200 pending consents/codes.

MCP reads write nothing: no admission row, no last-use update. The connections page shows `last_refreshed_at` for OAuth grants only. Activity is recorded in the Worker log: one structured line per tool call (grant ID, user ID, tool ID, outcome code, duration), never arguments, results or tokens. A durable audit table is deferred (section 2.2).

## 10. User surfaces

Use existing UI patterns; no new shell.

- Admin Settings: MCP toggle, canonical URL, allowed presets, endpoint copy, Indonesian guide, misconfiguration warning, "Cabut semua koneksi" with confirmation.
- `/app/mcp`, top to bottom: "Buat token" in the header when coding-agent access is allowed (without it, an admin reads where to allow it); the address; "Cara memasang", one tab per app the account may connect now (`clients` in the listing: preset IDs, empty when MCP is not open to the role, left out while MCP is off), with an example request and help, and for the coding agents a second button to the same token dialog; then own connections with client or token name, scopes, created/expiry/last-refresh times, revoke with confirmation. The token dialog holds the form, then the token with its ready commands, once: from the request on, only its own button closes it, and leaving the page asks first. Works in combined areas and for admins as users; never shows another user's grant. Available while runtime-disabled; absent when build-disabled. Its sidebar entry is hidden from members while `mcp.access` is `admin` (their paused grants stay; an admin's "Cabut semua koneksi" ends them).
- The steps and commands come from the apps' own documentation, never from memory. The sources, with the date they were read, are comments in `app/InstallGuide.tsx` and `snippets.ts`: read them again before changing a step.
- `/oauth/authorize`: focused consent page outside the SPA shell, using the normal login and safe return. Works with password and Google-only login. No tokens in URLs, storage, page HTML or analytics.

Approval is never an agent-supplied boolean or preview token. A future sensitive tool must bind a server-recorded human decision to user, grant, operation, normalized arguments, record version, expiry and single use; otherwise it stays browser-only.

## 11. Downstream compatibility and rollout

`tools.ts` is optional; old plugins are unchanged. No plugin contract hook is added. `Db` gains no core method and `METHOD_KINDS` is unchanged. The only core additions to `main` are tool discovery and the reserved protocol mount in `src/index.tsx`; everything else lives in `features/mcp/` and the plugins' `tools.ts`. Discovery, disabled plugins, migrations and settings overrides are tested with synthetic project fixtures, not exact lists.

Projects receive the feature by `sync-main`, disabled by default. Run `bun run check-branches` on the committed implementation before pushing. No merge, commit, push, release, deploy, enabling or real client registration without a separate request.

## 12. Acceptance gates

1. MCP notes tools and the HTTP notes routes return the same domain results for the same data; neither surface can read, update or delete another user's note or supply an owner ID; HTTP status codes and messages are unchanged.
2. `auth.me` returns the same safe fields as browser account status.
3. Only declared tools of enabled plugins appear; direct calls cannot bypass list filtering, scopes or domain checks; a read-only grant cannot write.
4. A real-Worker OAuth flow covers PKCE, consent deny/approve, issuer/resource binding, exact redirect, code replay, refresh replay and concurrency, expiry and revocation.
5. Every row of the invalidation table in 7.3 behaves as stated, including pause/resume and the reactivation tradeoff; backup restore yields zero MCP rows.
6. Browser `/api/*` keeps same-origin protection; `/mcp` rejects bad Origin and cookie-only requests; protocol, metadata and token errors never render SPA HTML.
7. Every new SQL write runs under the write lock; `mcpAuthenticate` writes nothing, and MCP read tools proceed while a backup holds the lock.
8. Browser proof covers settings, consent, connections, deny/revoke, forced-password and Google-only eligibility, desktop/mobile, keyboard and error states.
9. Protocol fixtures exercise the chosen revision. The local Inspector completes connect/list/read/write/revoke. Claude and ChatGPT presets are marked verified only after a real flow against an explicitly authorized HTTPS test deployment; otherwise reported as unverified.
10. A synthetic project plugin gains its declared tool without editing `main` and loses it when disabled.
11. Coding-agent OAuth: native registration, pinned metadata, ephemeral ports, consent, PKCE, exact code binding and refresh work; disabled option, unknown IDs, hostile callbacks and unsupported authentication methods are refused.
12. Manual tokens: creation requires an eligible session and enabled setting; scope, expiry, revocation, role gating, cap and no redisclosure tested. Browser proof covers create, copy and revoke.

## 13. Alternatives rejected

- Separate MCP handlers with their own authorization: drift from website rules.
- Exporting every RPC or route: no deliberate exposure policy.
- HTTP loopback with a minted session: blurs delegation with browser login.
- One dynamic RPC method: classified as read it hides writes from the backup lock; classified as write it blocks reads.
- `toolRead`/`toolWrite` core methods checking the token in the operation's transaction (revision 2): closes a one-round-trip revocation window that browser sessions already accept, at the cost of two core `Db` methods and a second execution path beside the existing RPC.
- Adopting Agent-Native's action runtime (one definition auto-mounted as UI hooks, HTTP, agent, MCP, A2A and CLI): would replace the starter's Hono routes and plugin client across every project branch; its default exposure to agents is permissive. The idea kept is one definition per operation with explicit MCP exposure.
- Routing browser HTTP through tools with in-DO session revalidation (revision 1): duplicates middleware authentication, changes established layering and error messages, and buys nothing the shared `server.ts`/`contract.ts` do not already give.
- Durable admission/rate rows per call: makes every MCP read a write that waits for backups.
- Eager revocation through new plugin hooks (`userSecurityChanged`, settings-commit): two contract additions on `main` for what fingerprints checked at use achieve.
- Arbitrary CIMD fetches or unrestricted DCR: needless SSRF and registration-abuse surface. (The stateless, pattern-checked registration for Gemini in 7.2 is neither.)
- Blanket approval on all writes: interrupts ordinary CRUD without a real approval boundary.

## 14. Revision history

- Revision 1: full design with HTTP cutover, in-DO session proofs, Zod, two hooks, durable rate rows, both registration mechanisms and both revisions.
- Task 1 (2026-11-26): SDK, revision 2025-11-25, CIMD and raw JSON Schema chosen on evidence (confirmed by the user); sections 6, 7.1 and 7.2 updated.
- Gemini (2026-11-29): stateless `POST /oauth/register` and the `gemini` preset with redirect patterns (7.2, section 6 table); no table, no migration.
- Tasks 2 to 7 (2026-11-27): implementation changes recorded in the PLAN log: no client metadata fetch (7.2, 9), a batch is 400 and one message per request (6), a tool the caller may not call is not registered, a missing scope is a 403 challenge (6), a result over 1 MiB is a tool error (6), consent pages send `Referrer-Policy: same-origin` (10).
- Admins only (2026-11-30): `mcp.access` setting, checked at consent, decision, grant issue, call and refresh; a pause for members, never a revoke (7.3).
- Coding agents (2026-12-19, approved by user): restricted native DCR, pinned native CIMD and manual access tokens, without arbitrary metadata fetch or a new transport.
- Revision 3: tools run in the Worker and call existing RPC after `mcpAuthenticate`, like browser routes after `authStatus`; `toolRead`/`toolWrite` removed; write audit moves to the Worker log; Agent-Native comparison recorded.
- Revision 2 (approved simplifications): HTTP unchanged; OAuth proof only in the DO; in-memory rate limits and no writes on reads; use-time invalidation by fingerprints, pause semantics and admin revoke-all instead of hooks; MVP limited to notes and `auth.me`, one registration mechanism, one revision, presets only; Zod only if the SDK requires it.

## 15. References

- [MCP 2026-07-28 authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [client registration](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration), [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http).
- [Official TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk): package, version and workerd suitability confirmed in Task 1.
- [Agent-Native actions](https://www.agent-native.com/docs/actions-overview/): shared operations across surfaces; its permissive defaults are not inherited.
- Local reference: `ahwal-pb/pocketbase/src/lib/mcp/` and `hooks/mcp/`: security lessons only, not loopback or collection permission maps.
- Starter contracts: [plugins](../plugins/SPEC.md), [settings](../settings/SPEC.md), [backup](../backup/SPEC.md).
