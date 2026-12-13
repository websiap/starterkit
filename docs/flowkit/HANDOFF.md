# Flowkit Handoff

## Where the work stands

- **All planned phases (Phase 0 through Phase 4) are complete and committed locally (not pushed)** in worktree `../websiap-starterkit-flowkit` on branch `usecase/flowkit`.
- Flowkit ships **17 apps** in a `310.25 kB` gzip Worker bundle (client `/app` `21.44 kB` gzip):
  - **9 Core apps**: `webhook`, `scheduler`, `http` (SSRF-guarded), `filter` (visual rules builder), `formatter`, `delay` (DO `alarm` resume), `datastore`, `expression` (eval-free AST evaluator), `form` (zero-JS SSR public forms at `/f/:token`).
  - **8 External integrations**: `telegram`, `whatsapp` (Cloud API + GOWA), `email` (starter SMTP + custom SMTP via `cloudflare:sockets`), `sheets` (Google Service Account RS256 JWT via WebCrypto), `ai` (OpenAI / Anthropic / OpenRouter direct `fetch`), `rss` (zero-dep RSS 2.0/Atom polling with `flowkit_poll_seen` dedup), `slack`, `discord`.
- Platform features: starter templates & portable Flow JSON export/import, live execution feed over hibernatable WebSockets (`/api/flowkit/ws`), and **14 MCP tools** (`tools.ts`: `listApps`, `listConnections`, `listFlows`, `getFlow`, `listExecutions`, `getExecution`, `createFlow`, `updateFlow`, `deleteFlow`, `addStep`, `updateStep`, `deleteStep`, `testStep`, `triggerFlow` with final output) so AI clients can fully design, build, test, debug, and run workflows.
- Verified with `bun run init-project --check`, `bun run check`, `bun run build`, full `bun run test`, and `ego-browser` QA (desktop + 390 px mobile).

## Next

- Push `usecase/flowkit` to `origin` when ready.
- Optional before first release (`flowkit/v0.1.0`): run `RELEASE_USECASE=flowkit RELEASE_VERSION=0.1.0 bun scripts/release.ts` to verify installer ZIP metadata (`title` & Indonesian `description` in `release.json`), and live-smoke any third-party credentials (Telegram/WhatsApp/Google Sheets/AI) with disposable accounts.

## What exists

- Project config & metadata: `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, `disabled: ['home', 'notes']`), `src/project/installer.json`, `wrangler.jsonc`, `src/durable-objects.ts`.
- Docs: `AGENTS.project.md`, `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, `docs/flowkit/spec-interactive.html` (`https://8ed799d2.ht-ml.app/`).
- Plugin `src/features/flowkit/`:
  - Core & Engine: `schema.ts`, `contract.ts`, `settings.ts`, `crypto.ts`, `template.ts`, `templates.ts`, `live.ts`, `tools.ts`, `server.ts`, `engine.ts`, `plugin.ts`.
  - Apps (`apps/`): `types.ts`, `ssrf.ts`, `core.ts`, `expression.ts`, `forms.ts`, `messaging.ts`, `data-ai.ts`, `registry.ts`.
  - Routes: `routes/api/hooks/[token].ts` (`serverApi`), `routes/api/flowkit/**` (including `templates.ts`, `flows/import.ts`, `flows/[id]/steps/reorder.ts`, `ws.ts`), `routes/public/index.tsx`, `routes/public/f/[token].tsx`, `routes/app/**`, `routes/admin/index.tsx`.
  - SPA UI: `client.ts`, `app/{FlowsPage,FlowEditorPage,StepFields,ExecutionsPage,ConnectionsPage,DatastorePage}.tsx`.
  - Tests: `flowkit.test.ts`, `routes.test.ts`, `integrations.test.ts`, `phase4.test.ts`.

## Good to know

- Public forms (`/f/:token`) return `404` while a flow is in `draft` or `paused` status; activate the flow to publish the form.
- Flow JSON export (`buildFlowExport`) strips `hook_token`, `hook_secret`, `connection_id`, and `last_test` so exports are safe to share.
- Local dev data lives at `.wrangler/state/v3/do/flowkit-FlowkitDb/`.
