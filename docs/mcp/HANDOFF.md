# Shared actions and MCP handoff

Updated: 2026-11-29.

## Current state

Working on `main`. PLAN Tasks 1 to 7 are done as far as local evidence goes. Tasks 1 to 6 are committed (`4aeeb88`, `0c3e226`, `5728373`, `6af2f9d`, `ace83ca`, `b903d50`). Task 7 is committed (see `git log`). Nothing is pushed. `/mcp`, `/oauth/*` and the two `/.well-known/*` documents exist (mounted in `src/index.tsx`). MCP is off by default (`mcp.enabled` false) and answers 404 everywhere until an admin turns it on in `/admin/settings` (section "Akses MCP", which has a guide).

What is left is not code, it is verification against real software and a decision about pushing:

1. **Real MCP Inspector (done, 2.16.0):** connect, list, read, write and revoke passed in its own UI; see the PLAN log ("the real MCP Inspector"). To repeat it, see "Running the Inspector" below.
2. **Gemini** was added on 2026-11-29 (stateless `POST /oauth/register`, preset `gemini`; SPEC 7.2, PLAN log "Gemini"). It worked by hand in ahwal-pb; against this server it is covered by tests only.
3. **Claude and ChatGPT** (gate 9) stay **unverified** until a real flow runs against an explicitly authorized HTTPS test deployment with low-privilege accounts. Open questions: the revision each client sends in `initialize`; ChatGPT accepting a `none`-only token endpoint for CIMD; Claude choosing CIMD against this server (it falls back to DCR otherwise, and there is none for them, only Gemini's: stop and ask before adding more); the Claude callback may move to `claude.com`.
4. **Google-only login** (gate 8) was never exercised in a browser (needs Google credentials). The consent uses the browser session whatever the login method.
5. Before pushing: `bun run check-branches` (it checks committed HEAD only, so commit first). The SPEC artifact (slug `a304f648-7067-4ed6-9d28-695945b7d730`) was republished on 2026-11-27 with the Tasks 1 to 7 changes (version `1795757344-f45d`); republish it again if the SPEC changes.

Read in order:

1. [SPEC.md](./SPEC.md): scope, tool contract, call path (4.3), protocol boundary (6), OAuth (7), invalidation table (7.3), gates (12), revision history (14).
2. [PLAN.md](./PLAN.md): tasks and checkboxes (the only status tracker) and the execution log with all evidence. The Task 7 log maps every gate to tests.

## Decisions to preserve

- **SDK:** `@modelcontextprotocol/server` 2.4.0, per-request `WebStandardStreamableHTTPServerTransport`, JSON responses, stateless. **Revision:** 2025-11-25 only. **Registration:** fixed CIMD presets (Claude, ChatGPT, Inspector for development), no client metadata fetch; the only DCR is Gemini's stateless `/oauth/register` (no table). **Schema:** raw JSON Schema through `fromJsonSchema`; no Zod of ours. Changing any of these means editing SPEC 6 and 7.2 and the PLAN log first.
- Existing HTTP routes stay unchanged. Tools call the same RPC methods and `contract.ts` parsers. Tools run in the Worker like browser routes: `db.mcpAuthenticate(token)` (a `read` RPC) returns the live user, grant and scopes; then `callTool` runs the tool with that user's ID. `Db` and `METHOD_KINDS` unchanged. A one-round-trip revocation window is accepted.
- No new plugin hook. Invalidation is checked at use (SPEC 7.3). Disabling MCP pauses; admin "Cabut semua koneksi" revokes. Rate limits in memory in the `Db` instance. MVP audit is one Worker log line per call.
- MVP: notes CRUD plus `auth.me`. Credentials, account and role changes, settings, backup and connection management stay browser-only.

## Good to know

- **Fingerprints cover the whole allowed-client list**, so adding or removing any preset ends every existing grant (SPEC 7.3). Restoring the original value revives a grant until a refresh or revoke touches it. A pause never revokes. The settings guide and README say so.
- **Endpoint contract (tested):** Bearer on every POST (no cookie, no query token); 401 challenge names `<issuer>/.well-known/oauth-protected-resource/mcp`; `Origin` must be the canonical origin or an allowed client's browser origin (403 otherwise); body cap 128 KiB; GET and DELETE are 405 before the transport; one JSON-RPC message per request (a batch is 400); result cap 1 MiB. A tool the caller may not use is not listed and answers like an unknown one; a missing scope is a 403 challenge. Hono drops `c.header` values when a handler returns a raw `Response`: build headers explicitly (see `transport.ts`).
- **Consent page:** `Referrer-Policy` is `same-origin`. `no-referrer` makes a browser send `Origin: null` on the form POST, which the same-site check refuses (found in a real browser; pinned by a test). It has one inline script (double-submit guard) and loads nothing from another site.
- **An empty tool registry advertises no `tools` capability** (SDK rule), so `tools/list` errors. The real build always has `auth.me`; tests with a synthetic registry need one tool that stays active.
- **Tool contract:** a feature's `tools.ts` default-exports `{ '<plugin>.<op>': defineTool({...}) }`. The registry refuses unknown fields from `inputSchema.properties` before `parse`, checks scope (from `kind`) and `access`, and validates `run`'s data against `outputSchema`.
- `mcpAuthenticate` returns `disabled` (404), `invalid_token` (401, whatever the cause) or `rate_limited` (429, `retryAfter`). Rate windows live in a `WeakMap` keyed by the Durable Object state (`limits.ts`); per-user ceiling 60 calls a minute.
- Tests: `src/features/mcp/testing.ts` has `mcpWorld()` (admin, member, MCP enabled with Claude), `issue()` and `authenticate()`. `vitest.config.ts` runs only `tests/` and `src/features/`: a test under `src/server/` would never run. `Settings.tsx` imports `McpGuide` directly (a starter file on `main`, noted in the PLAN).
- `users` has no security stamp column; the settings save rewrites every submitted key; login may upgrade `password_hash` (invalidates grants, tested).
- **A loaded machine times tests out.** Several unrelated tests failed at about 100 s each when the host had load average 28 and almost no free memory (other services, a CI runner). Check `uptime` before blaming a change; rerun when it settles. A stray `workerd` from a dev session can stay after `fuser -k 5173/tcp`: look with `pgrep -fa workerd` and stop the one under this project.

## Verification

`bun run check` clean; `bun run test` 54 files, 526 tests (the Gemini work added 18; on 2026-11-27 `bun run build` also succeeded, not rerun after Gemini). Build: the SDK is only in `dist/starter/index.js`, in none of the client bundles. Run: the real MCP Inspector 2.16.0. `check-branches` ran on 2026-11-29 (main at `2832882`): 11 branches failed the MCP tests (they assumed notes and the starter's accounts) and 3 conflicted in `package.json` and `bun.lock`. The tests were fixed in `d8da61b` (skip when a project turns notes off or replaces the accounts); A full rerun on 2026-11-29 (main at `30d3798`): 14 branches pass install, identity, check and test (`absensi`, `akuntansi`, `bimbel`, `catatbareng`, `cf-manager`, `cms`, `donations`, `event`, `infaqlink`, `mailbox`, `qris-bridge`, `resto`, `silsilah`, `ulaslink`); `ai-agent-meal-helper`, `installer` and `ruangtim` conflicted in `package.json` and `bun.lock`; on 2026-11-29 each got `sync-main main` locally (not pushed) and now passes `sync-main --verify`. Two needed more than the lockfile: `installer` turns `mcp` off (it owns `/oauth/callback`, which the MCP server reserves), and `ai-agent-meal-helper` renamed `meals/tools.ts` to `meals/agent-tools.ts` (the starter loads every `features/*/tools.ts` as MCP tools). Not run: Claude, ChatGPT, Google-only login.

## Running it locally (what worked in Task 6)

- `bun run dev` (port 5173; creates `.dev.vars` and `.wrangler`, both ignored). A fresh database has no account: `POST /api/auth/register` with `admin` / `Password123!@#` (with an `Origin` header) makes the admin. Enable MCP with `PUT /api/admin/settings/mcp` `{ changes: { 'mcp.enabled': true, 'mcp.baseUrl': 'http://localhost:5173', 'mcp.allowedClients': ['inspector'] } }`; the `inspector` preset is the one that works on a loopback URL (client_id `mcp-inspector-dev`, redirect `http://127.0.0.1:6274/oauth/callback`).
- Browser: `@playwright/cli` is installed globally, but its `playwright-core` wants a Chromium build that is not cached. Launch with `executablePath` set to `~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`. Scripts lived in the session scratchpad and are gone; rebuild them from the PLAN log if needed.
- Every local request shares the per-IP key `local`: more than 30 OAuth requests in a minute answer 429. Wait a minute between browser runs.
- Stop the server with `fuser -k 5173/tcp`, then check for a leftover `workerd`.

## Running the Inspector (what worked)

- Needs `bun run dev` with MCP on (above). The Inspector is 2.x: an ad-hoc `--server-url` cannot connect (no DCR on this server). Write a catalog file `{ "mcpServers": { "websiap-local": { "type": "streamable-http", "url": "http://localhost:5173/mcp", "oauth": { "clientId": "mcp-inspector-dev", "scopes": "mcp:read mcp:write" } } } }` and run `BROWSER=none MCP_INSPECTOR_SECRET_STORE=memory npx -y @modelcontextprotocol/inspector@2.16.0 --web --catalog <file>`. It prints a URL with `MCP_INSPECTOR_API_TOKEN`; open it in a browser that is signed in to the app (`admin`), flip the server's switch, approve.
- `MCP_INSPECTOR_SECRET_STORE=memory` matters without an OS keychain (WSL): otherwise the Inspector does not keep the tokens and asks for consent on every connect, which looks like a server bug and is not.
- The UI is Mantine: switches are covered by their track (use `check({ force: true })`); the tool arguments editor is Ace (`Edit as JSON`, then type into `.ace_content`).
- Never `pkill -f` with a pattern that also appears in your own command line: it kills the shell. Kill by PID. Stop the Inspector, `fuser -k 5173/tcp`, and the leftover dev `workerd` when done. The Inspector keeps files in `~/.mcp-inspector`.

## Next action

1. Ask the user whether a HTTPS test deployment exists for Claude and ChatGPT; otherwise leave those as reported-unverified.
2. All 17 branches pass. The three that conflicted were synced locally (see Verification) and are not pushed; `main` is also not pushed. Push order and timing are the user's call.
