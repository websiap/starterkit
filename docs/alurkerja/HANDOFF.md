# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-23)

- Repository and branch: `usecase/alurkerja`, in a worktree next to the starter's main checkout (`../websiap-starterkit-alurkerja`).
- Current goal: **Phase 4 — MCP (AI Agent integration)** is complete (`TC-13`). Phase 5 has not been started.
- Not pushed: the Phase 4 commit that carries this handoff. Everything before it is on `origin/usecase/alurkerja` (`7f7b50743b`).
- Uncommitted or half-done: none.
- Checks: `bun run check` OK, `bun run test` passed (73 files, 725 passed, 8 skipped), `bun run init-project --check` OK, `bun run build` OK (Worker 327 KB gzipped). No browser check was made for Phase 4: it changes no screen.

## Next

1. Start **Phase 5 — Scheduling, Public Forms, Outbound Email & Automations** (`docs/alurkerja/PLAN.md`) when the user asks. First action: write `docs/alurkerja/phases/F5-*.md` like the earlier phases, then the migration for `ak_jobs` and the single `alarm` hook, which must also call `deliverDue(ctx)` of the `mail` plugin and schedule against `nextMailDue(sql)`.
2. Look first at how `usecase/flowkit` and `usecase/hookline` do jobs, API keys, and signed webhooks (SPEC, "Reuse").

## What exists

- `wrangler.jsonc`: Durable Object `AlurkerjaDb` + R2 bucket binding `FILES` (`alurkerja-files`).
- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`. `src/project/env.d.ts` declares `FILES: R2Bucket`. `src/durable-objects.ts` exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migrations `alurkerja_0001_org`..`alurkerja_0004_phase3`; the RPCs of Phases 0–4; WebSocket Hibernation (`init`, `fetch`, `webSocketMessage`/`Close`/`Error`); `afterWrite` (`syncAfterWrite` + `realtime.flush`); `userDeleted` (`deleteUserR2Files`).
  - Durable Object modules: `server.ts` (roles, groups, `checkMcpAccess`), `workflows.ts`, `runs.ts`, `pages.ts`, `files.ts`, `datasets.ts`, `collab.ts`, `reports.ts`, `activity.ts`, `realtime.ts`.
  - Worker and shared modules: `tools.ts` (MCP), `uploads.ts`, `csv.ts`, `contract.ts`, `richtext.ts`, `dates.ts`, `logic.ts`, `diff.ts`, `settings.ts` (`timezone`, `dateFormat`, `maxUploadMb`).
  - `client.ts`: sidebar, notification bell, `backupNote`, `⌘+K` commands and search, `session`, `roleLabel`, `navVisible` (hides Library, Pages, Data Sets, Reports, and `/app/mcp` from `guest`), `logout`. SPA pages are in `app/` and `admin/`.
  - Tests: `alurkerja.test.ts` (`TC-01`), `phase1.test.ts` (`TC-02`–`TC-05`), `phase2.test.ts` (`TC-06`–`TC-08`), `phase3.test.ts` (`TC-09`–`TC-12`), `tools.test.ts` (`TC-13`).
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `phases/F1`–`F3`, `spec-interactive.html`, `prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#`. Local data (`.wrangler/state`) belongs to each computer; on a new one, create the account on `/setup`. Do not reset it.
- MCP tools (`tools.ts`): make every tool with the local `tool(...)` helper, which refuses `guest` before the tool runs, and add its arguments to `validArgs` in `tools.test.ts` (the guest test fails on a tool that is missing there). Times go out as ISO 8601. Show run data only through `runView`.
- An org `admin` may decide any approval step, in the browser and through MCP (SPEC 4.7). Everyone else must be an approver of the waiting step.
- Known gap, older than Phase 4: `GET /api/alurkerja/runs/:id` (`buildRunDetail` in `runs.ts`) sends the whole schema, all field values, and all approval decisions of a run, including those of tasks restricted to others. Only the page hides them; `taskRuns` is filtered. The MCP tools filter this themselves. A fix must keep `RunDetail.tsx` working: it evaluates the rules from `run.schema` and `run.values`.
- A guest who makes an MCP connection by URL still sees the names of the `alurkerja.*` tools; every call is refused. Hiding them would need a filter on `main`.
- UI language: Indonesian (`id-ID`). Single-org architecture. TipTap stays client-only. Inbound email is deferred to Later.
