# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-23)

- Repository and branch: `usecase/alurkerja`, in a worktree next to the starter's main checkout (`../websiap-starterkit-alurkerja`).
- Current goal: Phase 4 (MCP) is complete and accepted, and the leak of restricted tasks in the browser API is closed. Phase 5 has not been started.
- Not pushed: the Phase 4 commit `f68d39ad38`, the restricted-task fix `54af05e98e`, and the commit that carries this handoff (sidebar groups). The orchestrator says when to push. Everything before them is on `origin/usecase/alurkerja` (`7f7b50743b`).
- Uncommitted or half-done: none.
- Checks: `bun run check` OK, `bun run test` passed (74 files, 735 passed, 8 skipped), `bun run init-project --check` OK, `bun run build` OK (Worker 328 KB gzipped). The run page and the reports page were checked in a browser as a restricted user at 1280 and 360 px.
- Open question for the user: a workflow template (`GET /api/alurkerja/workflows/:id`, `alurkerja.workflowGet`) still shows the definition of a restricted task (title, fields, approvers; never values) to every member who may open the workflow. See "Restricted tasks" below.

## Next

1. Start **Phase 5 — Scheduling, Public Forms, Outbound Email & Automations** (`docs/alurkerja/PLAN.md`) when the user asks. First action: write `docs/alurkerja/phases/F5-*.md` like the earlier phases, then the migration for `ak_jobs` and the single `alarm` hook, which must also call `deliverDue(ctx)` of the `mail` plugin and schedule against `nextMailDue(sql)`.
2. Look first at how `usecase/flowkit` and `usecase/hookline` do jobs, API keys, and signed webhooks (SPEC, "Reuse").

## What exists

- `wrangler.jsonc`: Durable Object `AlurkerjaDb` + R2 bucket binding `FILES` (`alurkerja-files`).
- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`, `nav.group` (sidebar headings of the starter's entries; those of AlurKerja are the `group` of each entry in its `client.ts`: Pekerjaan, SOP & Referensi, Integrasi, Organisasi, Sistem). `src/project/env.d.ts` declares `FILES: R2Bucket`. `src/durable-objects.ts` exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migrations `alurkerja_0001_org`..`alurkerja_0004_phase3`; the RPCs of Phases 0–4; WebSocket Hibernation (`init`, `fetch`, `webSocketMessage`/`Close`/`Error`); `afterWrite` (`syncAfterWrite` + `realtime.flush`); `userDeleted` (`deleteUserR2Files`).
  - Durable Object modules: `server.ts` (roles, groups, `checkMcpAccess`), `workflows.ts`, `access.ts` (task permissions, `withoutRestricted`), `runs.ts`, `pages.ts`, `files.ts`, `datasets.ts`, `collab.ts`, `reports.ts`, `activity.ts`, `realtime.ts`.
  - Worker and shared modules: `tools.ts` (MCP), `uploads.ts`, `csv.ts`, `contract.ts`, `richtext.ts`, `dates.ts`, `logic.ts`, `diff.ts`, `settings.ts` (`timezone`, `dateFormat`, `maxUploadMb`).
  - `client.ts`: sidebar, notification bell, `backupNote`, `⌘+K` commands and search, `session`, `roleLabel`, `navVisible` (hides Library, Pages, Data Sets, Reports, and `/app/mcp` from `guest`), `logout`. SPA pages are in `app/` and `admin/`.
  - Tests: `alurkerja.test.ts` (`TC-01`), `phase1.test.ts` (`TC-02`–`TC-05`), `phase2.test.ts` (`TC-06`–`TC-08`), `phase3.test.ts` (`TC-09`–`TC-12`), `tools.test.ts` (`TC-13`), `restricted.test.ts` (restricted tasks, `TC-07`).
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `phases/F1`–`F3`, `spec-interactive.html`, `prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#`. Local data (`.wrangler/state`) belongs to each computer; on a new one, create the account on `/setup`. Do not reset it.
- MCP tools (`tools.ts`): make every tool with the local `tool(...)` helper, which refuses `guest` before the tool runs, and add its arguments to `validArgs` in `tools.test.ts` (the guest test fails on a tool that is missing there). Times go out as ISO 8601.
- An org `admin` may decide any approval step, in the browser and through MCP (SPEC 4.7; confirmed by the user on 2026-12-23). Everyone else must be an approver of the waiting step.
- Restricted tasks (SPEC 4.7): code that sends task data, or a notification that names a task, goes through `access.ts` (`canViewTask`, `restrictedParts`, `loadRestricted` for lists, `taskViewers` for recipients). Build a run answer only with `buildRunDetail`. In the browser use `evaluateRunLogic(run, values)`, not `evaluateLogic`: rules on a restricted field are missing from `run.schema`, and their targets keep the server's state until the next save.
- What a restricted caller can still infer: a snippet names the field key it uses (`[gaji]`), an org Saved View names its columns, a template shows the task's definition, a due date counted from a restricted date is shown, and writing a restricted field answers 403 where an unknown one answers 400.
- A query takes at most 100 bound parameters: pass a list of IDs as JSON (`IN (SELECT value FROM json_each(?))`), as `loadProgress` does.
- A guest who makes an MCP connection by URL still sees the names of the `alurkerja.*` tools; every call is refused. Accepted by the user on 2026-12-23, no change on `main`.
- UI language: Indonesian (`id-ID`). Single-org architecture. TipTap stays client-only. Inbound email is deferred to Later.
