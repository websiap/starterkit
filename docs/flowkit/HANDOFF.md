# Flowkit Handoff

## Where the work stands

- **Phase 0, Phase 1, Phase 2 (with UX polish + `ego-browser` QA), and Phase 3 complete and committed locally (not pushed)** in worktree `../websiap-starterkit-flowkit` on branch `usecase/flowkit`.
- Flowkit now ships **15 built-in & external apps** in a `301.07 kB` gzip Worker bundle (client `/app` `19.84 kB` gzip):
  - **7 Core apps**: `webhook`, `scheduler`, `http` (SSRF-guarded), `filter` (visual rules builder), `formatter`, `delay` (DO `alarm` resume), `datastore`.
  - **8 External integrations**: `telegram`, `whatsapp` (Cloud API + GOWA), `email` (starter SMTP + custom SMTP via `cloudflare:sockets`), `sheets` (Google Service Account RS256 JWT via WebCrypto), `ai` (OpenAI / Anthropic / OpenRouter direct `fetch`), `rss` (zero-dep RSS 2.0/Atom polling with `flowkit_poll_seen` dedup), `slack`, `discord`.
- Verified with `bun run init-project --check`, `bun run check`, `bun run build`, and full `bun run test` (Workerd suite including `flowkit.test.ts`, `routes.test.ts`, `integrations.test.ts`, and `tests/backup-lock.test.ts`).

## Next

- Start **Phase 4** in [PLAN.md](PLAN.md) if desired:
  - Public Forms trigger (`/f/:slug` SSR page + `access = 'public'` endpoint)
  - Flow JSON export / import & starter templates
  - Live execution updates over WebSockets (`afterWrite` pattern from `usecase/qris-bridge`)
  - MCP tool exposure (`tools.ts`)
  - Safe AST expression action (no `eval`)
- Or push `usecase/flowkit` and prepare for release (`flowkit/v0.1.0`) when ready.

## What exists

- Project config & metadata: `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, `disabled: ['home', 'notes']`), `src/project/installer.json`, `wrangler.jsonc`, `src/durable-objects.ts`.
- Docs: `AGENTS.project.md`, `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, `docs/flowkit/spec-interactive.html` (`https://8ed799d2.ht-ml.app/`).
- Plugin `src/features/flowkit/`:
  - Core & Engine: `schema.ts`, `contract.ts`, `settings.ts`, `crypto.ts`, `template.ts`, `server.ts`, `engine.ts`, `plugin.ts`.
  - Apps (`apps/`): `types.ts`, `ssrf.ts`, `core.ts`, `messaging.ts`, `data-ai.ts`, `registry.ts`.
  - API Routes: `routes/api/hooks/[token].ts` (`serverApi`), `routes/api/flowkit/**` (including `flows/[id]/steps/reorder.ts`).
  - Public & SPA UI: `client.ts`, `routes/public/index.tsx`, `routes/app/**`, `routes/admin/index.tsx`, `app/{FlowsPage,FlowEditorPage,StepFields,ExecutionsPage,ConnectionsPage,DatastorePage}.tsx`.
  - Tests: `flowkit.test.ts`, `routes.test.ts`, `integrations.test.ts`.

## Good to know

- Polling triggers (`rss.newFeedItem`, `sheets.newRow`) run inside `Db.alarm()` via `poll_tick` jobs, deduplicate against `flowkit_poll_seen` (rowless table), and cap to 5 fresh items per tick to stay safely under Cloudflare Workers Free plan's 50-subrequest limit.
- Generic webhook triggers (`triggerMode: 'webhook'`) all work on `ALL /api/hooks/:token`, including Telegram's `X-Telegram-Bot-Api-Secret-Token` header verification when `hook_secret` is set.
- Local dev data lives at `.wrangler/state/v3/do/flowkit-FlowkitDb/`.
