# Flowkit Handoff

## Where the work stands

- **Phase 0, Phase 1, and Phase 2 complete (including desktop + 390 px mobile browser QA via `ego-browser`) and committed locally (not pushed)** in worktree `../websiap-starterkit-flowkit` on branch `usecase/flowkit`.
- Verified with `bun run init-project --check`, `bun run check`, `bun run build` (Worker bundle `290.58 kB` gzip, client `/app` bundle `19.38 kB` gzip), `bun run test` (including `flowkit.test.ts`, `routes.test.ts`, `backup-lock.test.ts`), and live `ego-browser` QA on `http://localhost:5174` (desktop + 390 px mobile).
- UX polish completed: visual Filter Rules builder, visual Key-Value editor, action step reordering (`↑`/`↓` via `POST /api/flowkit/flows/:id/steps/reorder`), human-readable step summaries, unsaved indicator + `Ctrl/⌘+Enter` save, collapsible `curl` webhook snippet, picker search, structured Connections form + rotation, `?flowId=` filtered Executions with Indonesian step statuses & JSON copy, and folder deletion.
- Flowkit now has a working end-to-end MVP: public `/` landing, `/app` SPA (Alur, Editor Alur, Riwayat, Koneksi, Datastore), management APIs (`/api/flowkit/*`), external webhook endpoint (`/api/hooks/:token`), 7 core apps, linear engine (`steps`), and chunked DO `alarm` job queue.

## Next

- Optional: run a quick local browser smoke test (`bun run dev`, sign in as `admin` / `Password123!@#`, verify desktop & 390 px mobile).
- Start **Phase 3** in [PLAN.md](PLAN.md) — high-value external integrations (reusing sibling `usecase/*` branch patterns documented in `AGENTS.project.md`):
  - **3.1** Telegram Bot (`sapabot` + `server-manager`)
  - **3.2** WhatsApp Cloud API & GOWA (`sapabot`)
  - **3.3** Email SMTP (starter `mail/smtp.ts`) + optional Email Routing (`mailbox`)
  - **3.4** Google Sheets Service Account JWT (`sheetapi`)
  - **3.5** AI OpenAI / Anthropic / OpenRouter direct `fetch` (`sapabot`)
  - **3.6** RSS polling + Slack / Discord webhooks

## What exists

- Project config & metadata: `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, `disabled: ['home', 'notes']`), `src/project/installer.json`, `wrangler.jsonc`, `src/durable-objects.ts`.
- Docs: `AGENTS.project.md`, `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, `docs/flowkit/spec-interactive.html` (`https://8ed799d2.ht-ml.app/`).
- Plugin `src/features/flowkit/`:
  - Core & Engine: `schema.ts`, `contract.ts`, `settings.ts`, `crypto.ts`, `template.ts`, `server.ts`, `engine.ts`, `plugin.ts`, `apps/{types,ssrf,core,registry}.ts`.
  - API Routes: `routes/api/hooks/[token].ts` (`serverApi`), `routes/api/flowkit/{catalog,folders,flows,executions,connections,datastore}/**`.
  - Public & SPA UI: `client.ts`, `routes/public/index.tsx`, `routes/app/**`, `routes/admin/index.tsx`, `app/{FlowsPage,FlowEditorPage,ExecutionsPage,ConnectionsPage,DatastorePage}.tsx`.
  - Tests: `flowkit.test.ts`, `routes.test.ts`.

## Good to know

- Keep RPC JSON types bounded (`Json0`..`Json2` → `JsonValue` in `contract.ts`) to avoid `TS2589` with `DurableObjectStub<Db>` and Hono `c.json()`.
- Every `steps(...)` RPC and `alarm` must run `ctx.write(...)` as its first operation so `tests/backup-lock.test.ts` passes.
- Local dev data lives at `.wrangler/state/v3/do/flowkit-FlowkitDb/`.
