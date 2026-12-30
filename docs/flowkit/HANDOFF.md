# Flowkit Handoff

## Where the work stands

- **`flowkit/v0.1.0` is released.** Preparation for **`0.1.1`** is committed locally (not yet pushed or tagged) in worktree `../websiap-starterkit-flowkit` on branch `usecase/flowkit`, on top of starter `main` (`38c03d5139`).
- Changes for `0.1.1`:
  - **Flowkit**: moved WhatsApp Meta Cloud API from `v21.0` (sunset 2027-01-21) to `v26.0` using a single `GRAPH_API` constant in `src/features/flowkit/apps/messaging.ts`, covered by a mocked test in `src/features/flowkit/integrations.test.ts`.
  - **Starter (`main` `38c03d5139`)**: admin password confirmation for admin account changes (`auth.confirmAdminChanges`), rate limiting wrong current passwords on profile password change, admin display name editing, adding Google-only members by Google email, updated MCP connections page (install guide, Claude Code/Codex labels, named expiring manual tokens with top `Buat token` button), table search/filter race fix on `Pengguna`, phone sidebar close on click, self-hosted DM Sans fonts, and size-capped backup dump chunks.
- Starter migrations added since `flowkit/v0.1.0`: `auth_0006_verified_emails`, `auth_0007_google_waiting`, `mcp_0003_native_clients`, `mcp_0004_token_names`.
- Flowkit ships **17 apps**:
  - **9 Core apps**: `webhook`, `scheduler`, `http` (SSRF-guarded), `filter` (visual rules builder), `formatter`, `delay` (DO `alarm` resume), `datastore`, `expression` (eval-free AST evaluator), `form` (zero-JS SSR public forms at `/f/:token`).
  - **8 External integrations**: `telegram`, `whatsapp` (Cloud API + GOWA), `email` (starter SMTP + custom SMTP via `cloudflare:sockets`), `sheets` (Google Service Account RS256 JWT via WebCrypto), `ai` (OpenAI / Anthropic / OpenRouter direct `fetch`), `rss` (zero-dep RSS 2.0/Atom polling with `flowkit_poll_seen` dedup), `slack`, `discord`.
- Platform features: starter templates & portable Flow JSON export/import, live execution feed over hibernatable WebSockets (`/api/flowkit/ws`), and **14 MCP tools** (`tools.ts`: `listApps`, `listConnections`, `listFlows`, `getFlow`, `listExecutions`, `getExecution`, `createFlow`, `updateFlow`, `deleteFlow`, `addStep`, `updateStep`, `deleteStep`, `testStep`, `triggerFlow` with final output).
- Added `src/features/flowkit/upgrade.test.ts` (verifies `flowkit/v0.1.0` -> `0.1.1` schema upgrade keeps every account, setting, MCP row, and Flowkit table row intact) and `src/project/release-notes.md` (`## 0.1.1`).

## Next

- Review and push the local `0.1.1` commits on `usecase/flowkit` to `origin`.
- Tag `flowkit/v0.1.1` on the pushed commit (`git push origin refs/tags/flowkit/v0.1.1`) to trigger the installer package workflow.
- Optional: live-smoke any third-party credentials (Telegram/WhatsApp/Google Sheets/AI) with disposable accounts.

## What exists

- Project config & metadata: `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, `disabled: ['home', 'notes']`), `src/project/installer.json`, `src/project/release-notes.md`, `wrangler.jsonc`, `src/durable-objects.ts`.
- Docs: `AGENTS.project.md`, `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, `docs/flowkit/spec-interactive.html` (`https://8ed799d2.ht-ml.app/`).
- Plugin `src/features/flowkit/`:
  - Core & Engine: `schema.ts`, `contract.ts`, `settings.ts`, `crypto.ts`, `template.ts`, `templates.ts`, `live.ts`, `tools.ts`, `server.ts`, `engine.ts`, `plugin.ts`.
  - Apps (`apps/`): `types.ts`, `ssrf.ts`, `core.ts`, `expression.ts`, `forms.ts`, `messaging.ts`, `data-ai.ts`, `registry.ts`.
  - Routes: `routes/api/hooks/[token].ts` (`serverApi`), `routes/api/flowkit/**` (including `templates.ts`, `flows/import.ts`, `flows/[id]/steps/reorder.ts`, `ws.ts`), `routes/public/index.tsx`, `routes/public/f/[token].tsx`, `routes/app/**`, `routes/admin/index.tsx`.
  - SPA UI: `client.ts`, `app/{FlowsPage,FlowEditorPage,StepFields,ExecutionsPage,ConnectionsPage,DatastorePage}.tsx`.
  - Tests: `flowkit.test.ts`, `routes.test.ts`, `integrations.test.ts`, `phase4.test.ts`, `upgrade.test.ts`.

## Good to know

- Public forms (`/f/:token`) return `404` while a flow is in `draft` or `paused` status; activate the flow to publish the form.
- Flow JSON export (`buildFlowExport`) strips `hook_token`, `hook_secret`, `connection_id`, and `last_test` so exports are safe to share.
- WhatsApp Meta Cloud API (`v26.0`, `GRAPH_API` in `src/features/flowkit/apps/messaging.ts`) is verified with mocked tests only; sending through Meta has not been tried with a real account.
- `bun run check`, `bun run init-project --check`, and `bun run test` (Vitest inside workerd; never `bun test`). Use `--maxWorkers=2` when running alongside other test suites.
- Local dev data lives at `.wrangler/state/v3/do/flowkit-FlowkitDb/`. Do not run `dev` and `preview` at the same time (shared local data).
