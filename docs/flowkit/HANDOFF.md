# Flowkit Handoff

## Where the work stands

- **`flowkit/v0.1.0` and `flowkit/v0.1.1` are released.** Preparation for **`0.1.2`** is committed locally (not yet pushed or tagged) in worktree `../websiap-starterkit-flowkit` on branch `usecase/flowkit`, on top of starter `main` (`38c03d5139`).
- Changes for `0.1.2`:
  - **Scheduler timezones**: added a `timezone` select (`WIB` UTC+7, `WITA` UTC+8, `WIT` UTC+9, `UTC`) to `everyDay` and `everyWeek` triggers, using fixed offsets in `src/features/flowkit/schedule.ts`. New schedules created in the editor start with `WIB` and hour `7` (`Jam (0–23)`). `everyHour` only drops `(UTC)` from its description.
  - **Backward compatibility (no DB migration)**: missing or unknown `timezone` values always resolve to `UTC` on the server, in step summaries (`StepFields.tsx`), and in the editor select (`resolveEditorSelectValue` in `FlowEditorPage.tsx`, never falling back to `defaultValue: 'WIB'`), so existing steps keep running at the same moment until explicitly changed.
  - Updated MCP `parameters` descriptions in `src/features/flowkit/tools.ts`, added `src/features/flowkit/schedule.test.ts` (7 tests covering all zones, day/week boundaries, exact trigger time, missing/unknown timezone, server activation path, and editor/summary display), and added `## 0.1.2` to `src/project/release-notes.md` (no migration since `flowkit/v0.1.1`).
  - **Public form button**: added scoped `.flowkit-form-submit` styling in `src/features/flowkit/routes/public/f/[token].tsx` so the submit button drops the default browser bevel, matches the page font, keeps a `focus-visible` outline, and stays at least 44 px tall.
- Flowkit ships **17 apps**:
  - **9 Core apps**: `webhook`, `scheduler`, `http` (SSRF-guarded), `filter` (visual rules builder), `formatter`, `delay` (DO `alarm` resume), `datastore`, `expression` (eval-free AST evaluator), `form` (zero-JS SSR public forms at `/f/:token`).
  - **8 External integrations**: `telegram`, `whatsapp` (Cloud API v26.0 + GOWA), `email` (starter SMTP + custom SMTP via `cloudflare:sockets`), `sheets` (Google Service Account RS256 JWT via WebCrypto), `ai` (OpenAI / Anthropic / OpenRouter direct `fetch`), `rss` (zero-dep RSS 2.0/Atom polling with `flowkit_poll_seen` dedup), `slack`, `discord`.
- Platform features: starter templates & portable Flow JSON export/import, live execution feed over hibernatable WebSockets (`/api/flowkit/ws`), and **14 MCP tools** (`tools.ts`: `listApps`, `listConnections`, `listFlows`, `getFlow`, `listExecutions`, `getExecution`, `createFlow`, `updateFlow`, `deleteFlow`, `addStep`, `updateStep`, `deleteStep`, `testStep`, `triggerFlow` with final output).

## Next

- Review the `## 0.1.2` notes in `src/project/release-notes.md`, push the local `0.1.2` commits on `usecase/flowkit`, and tag `flowkit/v0.1.2` when ready to release.
- Optional: live-smoke any third-party credentials (Telegram/WhatsApp/Google Sheets/AI) with disposable accounts.

## What exists

- Project config & metadata: `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, `disabled: ['home', 'notes']`), `src/project/installer.json`, `src/project/release-notes.md`, `wrangler.jsonc`, `src/durable-objects.ts`.
- Docs: `AGENTS.project.md`, `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, `docs/flowkit/spec-interactive.html` (`https://8ed799d2.ht-ml.app/`).
- Plugin `src/features/flowkit/`:
  - Core & Engine: `schema.ts`, `contract.ts`, `schedule.ts`, `settings.ts`, `crypto.ts`, `template.ts`, `templates.ts`, `live.ts`, `tools.ts`, `server.ts`, `engine.ts`, `plugin.ts`.
  - Apps (`apps/`): `types.ts`, `ssrf.ts`, `core.ts`, `expression.ts`, `forms.ts`, `messaging.ts`, `data-ai.ts`, `registry.ts`.
  - Routes: `routes/api/hooks/[token].ts` (`serverApi`), `routes/api/flowkit/**` (including `templates.ts`, `flows/import.ts`, `flows/[id]/steps/reorder.ts`, `ws.ts`), `routes/public/index.tsx`, `routes/public/f/[token].tsx`, `routes/app/**`, `routes/admin/index.tsx`.
  - SPA UI: `client.ts`, `app/{FlowsPage,FlowEditorPage,StepFields,ExecutionsPage,ConnectionsPage,DatastorePage}.tsx`.
  - Tests: `flowkit.test.ts`, `routes.test.ts`, `integrations.test.ts`, `phase4.test.ts`, `schedule.test.ts`, `upgrade.test.ts`.

## Good to know

- Public forms (`/f/:token`) return `404` while a flow is in `draft` or `paused` status; activate the flow to publish the form.
- Flow JSON export (`buildFlowExport`) strips `hook_token`, `hook_secret`, `connection_id`, and `last_test` so exports are safe to share.
- `scheduler` timezones (`WIB`, `WITA`, `WIT`, `UTC`) use fixed offsets in `src/features/flowkit/schedule.ts`. A missing or unknown `timezone` always means `UTC` on the server, in summaries, and in the editor. Note: `delay.delayUntil` still parses naive ISO timestamps (without `Z` or `+07:00`) as UTC in Workers, and `formatter.dateTime` uses a free-text IANA `timeZone` defaulting to `Asia/Jakarta`.
- WhatsApp Meta Cloud API (`v26.0`, `GRAPH_API` in `src/features/flowkit/apps/messaging.ts`) is verified with mocked tests only; sending through Meta has not been tried with a real account.
- `bun run check`, `bun run init-project --check`, and `bun run test` (Vitest inside workerd; never `bun test`). Use `--maxWorkers=2` when running alongside other test suites.
- Local dev data lives at `.wrangler/state/v3/do/flowkit-FlowkitDb/`. Do not run `dev` and `preview` at the same time (shared local data).
