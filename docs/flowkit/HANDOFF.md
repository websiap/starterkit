# Flowkit Handoff

## Where the work stands

- **`flowkit/v0.1.0`, `flowkit/v0.1.1`, `flowkit/v0.1.2`, and `flowkit/v0.1.3` are released.** Preparation for **`0.1.4`** is committed locally on branch `usecase/flowkit`, on top of starter `main` (`6b4ecd1ac9`). No new database migration since `flowkit/v0.1.3`.
- Changes for `0.1.4` (no DB migration):
  - **Bare model name matching for OpenAI-compatible gateways** (`src/features/flowkit/ai-models.ts`): added `bareModelName()` (part after last `/`, lowercase, trimmed) so routing prefixes like `cx/`, `openai/`, `openrouter/openai/`, `anthropic/`, `x-ai/` match the right request options while still sending the exact model string typed by the user.
    - `gpt-6-luna` and `gpt-6-sol` (including dated variants): `max_completion_tokens`, no `temperature`, `reasoning_effort: 'none'`.
    - Other `gpt-6` models (`gpt-6.1-*`, `gpt-6.2-*`, `gpt-6-astra`, etc.): `max_completion_tokens`, no `temperature`, no `reasoning_effort`, minimum `1024` tokens (`minMaxTokens: 1024`) because thinking shares the budget.
    - Claude 4.7+, 5+, and `claude-mythos-preview` (dotted or hyphenated, including dated/`-latest` variants): no `temperature` on both Anthropic Messages and OpenAI-compatible Chat Completions; keeps the user's explicit `maxTokens` (default is already `1024`) rather than silently overriding it.
    - Grok on OpenRouter / custom `baseUrl`: `grok-4.3` sends `max_completion_tokens` + `reasoning_effort: 'none'` (keeps `temperature`); `grok-4.5`–`4.9` sends `max_completion_tokens` + `reasoning_effort: 'low'` (keeps `temperature`).
    - Unknown models keep the exact legacy request payload (`max_tokens`, `temperature`). Deprecation warning helper `getDeprecatedOpenAiModelWarning` is unchanged.
  - **Field hints** (`src/features/flowkit/apps/data-ai.ts`): `model` field hint now tells users to write the model name exactly as their service names it (e.g. `openai/gpt-6-luna`, not every service uses a prefix). `temperature` and `maxTokens` hints reflect the GPT-6 rules.
  - **Mocked tests** (`src/features/flowkit/ai-models.test.ts`): covers `bareModelName`, prefixed GPT-6 Luna/Sol, GPT-6.1/6.2/Astra (including token floor `1024` and preserving `2048`), Claude 5.5 dotted/prefixed, Grok 4.3/4.7+, unknown/legacy models, and exact sent `model` string over a custom proxy `baseUrl`. **NOT tried with a real OpenAI, OpenRouter, Anthropic, or xAI API key.**
  - **Starter updates (`6b4ecd1ac9`)**: `min-w-0` on `SidebarInset` prevents wide pages from overflowing sideways; `Pengaturan` > `Akses MCP` write notice no longer mentions notes when `notes` is disabled; starter role/nav labels now respect `roleLabels` and `nav.rename`.
  - Added `## 0.1.4` to `src/project/release-notes.md`.
- Flowkit ships **17 apps**:
  - **9 Core apps**: `webhook`, `scheduler`, `http` (SSRF-guarded), `filter` (visual rules builder), `formatter`, `delay` (DO `alarm` resume), `datastore`, `expression` (eval-free AST evaluator), `form` (zero-JS SSR public forms at `/f/:token`).
  - **8 External integrations**: `telegram`, `whatsapp` (Cloud API v26.0 + GOWA), `email` (starter SMTP + custom SMTP via `cloudflare:sockets`), `sheets` (Google Service Account RS256 JWT via WebCrypto), `ai` (OpenAI / Anthropic / OpenRouter direct `fetch`), `rss` (zero-dep RSS 2.0/Atom polling with `flowkit_poll_seen` dedup), `slack`, `discord`.
- Platform features: starter templates & portable Flow JSON export/import, live execution feed over hibernatable WebSockets (`/api/flowkit/ws`), and **14 MCP tools** (`tools.ts`: `listApps`, `listConnections`, `listFlows`, `getFlow`, `listExecutions`, `getExecution`, `createFlow`, `updateFlow`, `deleteFlow`, `addStep`, `updateStep`, `deleteStep`, `testStep`, `triggerFlow` with final output).

## Next

- Review the `## 0.1.4` notes in `src/project/release-notes.md`, push the local `0.1.4` commits on `usecase/flowkit`, and tag `flowkit/v0.1.4` when ready to release.
- Optional: live-smoke AI (prefixed gateway models, `gpt-6-luna`, Claude) and other third-party credentials (Telegram/WhatsApp/Google Sheets) with disposable accounts.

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
- AI defaults and prefix matching (`src/features/flowkit/ai-models.ts`) are verified with mocked tests only; calling real OpenAI, OpenRouter, Anthropic, or proxy endpoints has not been tried with a real API key. Connection metadata masks `provider` and `baseUrl`, so the editor cannot tell whether a saved connection uses the official OpenAI URL; the warning is shown conditionally based on the model name.
- Empty AI responses with `finish_reason: 'length'` (OpenAI-compatible) or `stop_reason: 'max_tokens'` (Anthropic) throw an error in `callLlm`, which marks the step and execution as `failed` (HTTP 500 on sync webhook).
- WhatsApp Meta Cloud API (`v26.0`, `GRAPH_API` in `src/features/flowkit/apps/messaging.ts`) is verified with mocked tests only; sending through Meta has not been tried with a real account.
- `bun run check`, `bun run init-project --check`, and `bun run test` (Vitest inside workerd; never `bun test`). Use `--maxWorkers=2` or `--maxWorkers=3` when running alongside other test suites.
- Local dev data lives at `.wrangler/state/v3/do/flowkit-FlowkitDb/`. Do not run `dev` and `preview` at the same time (shared local data).
