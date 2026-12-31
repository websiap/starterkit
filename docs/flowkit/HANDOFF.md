# Flowkit Handoff

## Where the work stands

- **`flowkit/v0.1.0`, `flowkit/v0.1.1`, and `flowkit/v0.1.2` are released.** Preparation for **`0.1.3`** is committed locally on branch `usecase/flowkit`, on top of starter `main` (`38c03d5139`). No new database migration since `flowkit/v0.1.2`.
- Changes for `0.1.3` (OpenAI deprecation cutoff on `2027-01-14`, no DB migration):
  - **Pure AI compatibility helper** (`src/features/flowkit/ai-models.ts`): updated `AI_DEFAULT_MODELS` to `openai: 'gpt-6-luna'`, `openrouter: 'openai/gpt-6-luna'`, keeping `anthropic: 'claude-haiku-4-5-20251001'`. Stays on Chat Completions (no Responses API).
  - **Per-model request options**: only `gpt-6-luna` (and `openai/gpt-6-luna` / dated variants) sends `reasoning_effort: 'none'`, `max_completion_tokens`, and omits `temperature`. Only Claude models that refuse `temperature` (`4.7+`, `5+`, `claude-mythos-preview`, including OpenRouter dotted IDs) omit `temperature` while keeping `max_tokens`. All other models and unknown models on custom base URLs keep the exact legacy request payload.
  - **No silent mutation of saved models**: saved `gpt-4o`, `gpt-4o-mini`, `gpt-4.1`, `gpt-4.1-mini` (and dated variants) stay untouched. The editor (`src/features/flowkit/app/FlowEditorPage.tsx`) shows an amber Indonesian warning under the `model` field stating the name, cutoff date (`14 Januari 2027`), that it applies when the connection uses the official OpenAI address, and that emptying the field uses the default.
  - **Field hints & Indonesian errors** (`src/features/flowkit/apps/data-ai.ts`): updated `model` placeholder/description, added `temperature` and `maxTokens` descriptions, returned plain-Indonesian errors for missing/retired models (`model_not_found` / Anthropic `not_found_error` / 404 mentioning model) and for empty answers caused by exhausted token limits (`stop_reason: 'max_tokens'` / `finish_reason: 'length'`).
  - **Mocked tests only** (`src/features/flowkit/ai-models.test.ts`): covers defaults, old/new OpenAI names, custom base URLs, OpenRouter, Claude 4.5 vs 5.5 (including thinking blocks), JSON mode, small `maxTokens: 16`, deprecation warnings, and error messages. **NOT tried with a real OpenAI, OpenRouter, or Anthropic API key.**
  - Added `## 0.1.3` to `src/project/release-notes.md`.
- Flowkit ships **17 apps**:
  - **9 Core apps**: `webhook`, `scheduler`, `http` (SSRF-guarded), `filter` (visual rules builder), `formatter`, `delay` (DO `alarm` resume), `datastore`, `expression` (eval-free AST evaluator), `form` (zero-JS SSR public forms at `/f/:token`).
  - **8 External integrations**: `telegram`, `whatsapp` (Cloud API v26.0 + GOWA), `email` (starter SMTP + custom SMTP via `cloudflare:sockets`), `sheets` (Google Service Account RS256 JWT via WebCrypto), `ai` (OpenAI / Anthropic / OpenRouter direct `fetch`), `rss` (zero-dep RSS 2.0/Atom polling with `flowkit_poll_seen` dedup), `slack`, `discord`.
- Platform features: starter templates & portable Flow JSON export/import, live execution feed over hibernatable WebSockets (`/api/flowkit/ws`), and **14 MCP tools** (`tools.ts`: `listApps`, `listConnections`, `listFlows`, `getFlow`, `listExecutions`, `getExecution`, `createFlow`, `updateFlow`, `deleteFlow`, `addStep`, `updateStep`, `deleteStep`, `testStep`, `triggerFlow` with final output).

## Next

- Review the `## 0.1.3` notes in `src/project/release-notes.md`, push the local `0.1.3` commits on `usecase/flowkit`, and tag `flowkit/v0.1.3` when ready to release.
- Optional: live-smoke AI (`gpt-6-luna` / `openai/gpt-6-luna` / Claude) and other third-party credentials (Telegram/WhatsApp/Google Sheets) with disposable accounts.

## What exists

- Project config & metadata: `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, `disabled: ['home', 'notes']`), `src/project/installer.json`, `src/project/release-notes.md`, `wrangler.jsonc`, `src/durable-objects.ts`.
- Docs: `AGENTS.project.md`, `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, `docs/flowkit/spec-interactive.html` (`https://8ed799d2.ht-ml.app/`).
- Plugin `src/features/flowkit/`:
  - Core & Engine: `schema.ts`, `contract.ts`, `schedule.ts`, `ai-models.ts`, `settings.ts`, `crypto.ts`, `template.ts`, `templates.ts`, `live.ts`, `tools.ts`, `server.ts`, `engine.ts`, `plugin.ts`.
  - Apps (`apps/`): `types.ts`, `ssrf.ts`, `core.ts`, `expression.ts`, `forms.ts`, `messaging.ts`, `data-ai.ts`, `registry.ts`.
  - Routes: `routes/api/hooks/[token].ts` (`serverApi`), `routes/api/flowkit/**` (including `templates.ts`, `flows/import.ts`, `flows/[id]/steps/reorder.ts`, `ws.ts`), `routes/public/index.tsx`, `routes/public/f/[token].tsx`, `routes/app/**`, `routes/admin/index.tsx`.
  - SPA UI: `client.ts`, `app/{FlowsPage,FlowEditorPage,StepFields,ExecutionsPage,ConnectionsPage,DatastorePage}.tsx`.
  - Tests: `flowkit.test.ts`, `routes.test.ts`, `integrations.test.ts`, `phase4.test.ts`, `schedule.test.ts`, `ai-models.test.ts`, `upgrade.test.ts`.

## Good to know

- Public forms (`/f/:token`) return `404` while a flow is in `draft` or `paused` status; activate the flow to publish the form.
- Flow JSON export (`buildFlowExport`) strips `hook_token`, `hook_secret`, `connection_id`, and `last_test` so exports are safe to share.
- `scheduler` timezones (`WIB`, `WITA`, `WIT`, `UTC`) use fixed offsets in `src/features/flowkit/schedule.ts`. A missing or unknown `timezone` always means `UTC` on the server, in summaries, and in the editor. Note: `delay.delayUntil` still parses naive ISO timestamps (without `Z` or `+07:00`) as UTC in Workers, and `formatter.dateTime` uses a free-text IANA `timeZone` defaulting to `Asia/Jakarta`.
- AI defaults (`src/features/flowkit/ai-models.ts`) are verified with mocked tests only; calling real OpenAI, OpenRouter, or Anthropic endpoints has not been tried with a real API key. Connection metadata masks `provider` and `baseUrl`, so the editor cannot tell whether a saved connection uses the official OpenAI URL; the warning is shown conditionally based on the model name.
- WhatsApp Meta Cloud API (`v26.0`, `GRAPH_API` in `src/features/flowkit/apps/messaging.ts`) is verified with mocked tests only; sending through Meta has not been tried with a real account.
- `bun run check`, `bun run init-project --check`, and `bun run test` (Vitest inside workerd; never `bun test`). Use `--maxWorkers=2` or `--maxWorkers=3` when running alongside other test suites.
- Local dev data lives at `.wrangler/state/v3/do/flowkit-FlowkitDb/`. Do not run `dev` and `preview` at the same time (shared local data).
