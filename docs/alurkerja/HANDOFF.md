# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-24)

- Repository and branch: `usecase/alurkerja`, in a worktree next to the starter's main checkout (`../websiap-starterkit-alurkerja`).
- Current goal: the first release, `0.1.0`. Phases 0–5 are complete, and so are the two items of Phase 6 the user picked: built-in templates and Telegram notifications. The user chose to release before adding anything else.
- Everything up to the Telegram commit (`ced0682d37`) is on `origin/usecase/alurkerja`. The commit that carries this handoff adds the catalog text (`src/project/installer.json`). Whether it is pushed and tagged: `git status -sb` and `git ls-remote --tags origin 'alurkerja/*'`. Push and tag only when the user says so.
- Uncommitted or half-done: none.
- Checks: `bun run check` OK, `bun run test` passed (77 files, 777 passed, 8 skipped), `bun run init-project --check` OK. Every screen was used in a browser at 1280 and 360 px.
- Not tried for real: a real Telegram bot (it needs a deployed https address; the browser check used a local stand-in), sending mail through an SMTP server, a webhook to a server that answers, and an install through the web installer.

## Next

1. **Release** (`docs/alurkerja/PLAN.md`, "Last"): build the package from the exact commit to release (`RELEASE_USECASE=alurkerja RELEASE_VERSION=0.1.0 bun scripts/release.ts`), check `title` and `description` in its `release.json`, then, with the user's word, push the branch and the lightweight tag `alurkerja/v0.1.0` (skill `websiap-release`). The tag starts `.github/workflows/release.yml`; an admin of the installer makes the app visible in the catalog.
2. After the first deploy, only when the user asks for one: set up a real bot in `/admin/integrations`, link a chat, and check that a reminder arrives; send a mail through SMTP; send a webhook to a real server.
3. Then the user picks from what is left of Phase 6: analytics charts, AI workflow generator, Slack/Google Sheets, mobile polish and Web Push.

## What exists

- `wrangler.jsonc`: Durable Object `AlurkerjaDb` + R2 bucket binding `FILES` (`alurkerja-files`).
- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`, `nav.group` (sidebar headings of the starter's entries; those of AlurKerja are the `group` of each entry in its `client.ts`: Pekerjaan, SOP & Referensi, Integrasi, Organisasi, Sistem). `src/project/env.d.ts` declares `FILES: R2Bucket`. `src/project/installer.json` holds the title and description of the installer catalog. `src/durable-objects.ts` exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migrations `alurkerja_0001_org`..`alurkerja_0006_telegram`; the RPCs of all phases; `alarm` (`runAlarm`); `serverApi` `/api/v1`; WebSocket Hibernation (`init`, `fetch`, `webSocketMessage`/`Close`/`Error`); `afterWrite` (`syncAfterWrite`, `realtime.flush`, `scheduleAlarm`); `userDeleted` (`deleteUserR2Files`).
  - Durable Object modules: `server.ts` (roles, groups, `checkMcpAccess`), `workflows.ts`, `access.ts` (task permissions, `withoutRestricted`), `runs.ts`, `pages.ts`, `files.ts`, `datasets.ts`, `collab.ts`, `reports.ts`, `activity.ts`, `realtime.ts`; Phase 5: `jobs.ts` (queue, alarm time), `scheduler.ts` (what the alarm does), `schedules.ts`, `reminders.ts`, `links.ts` (public forms, triggers, rate limits), `batch.ts`, `emails.ts`, `webhooks.ts`, `apikeys.ts`; Phase 6: `telegram.ts` (bot, linked chats, messages).
  - Worker and shared modules: `tools.ts` (MCP), `api.ts` (REST: key, scope, answers), `views.ts` (what MCP and REST show of a run or workflow), `contract-automation.ts`, `templates.ts` (built-in templates, pure data), `crypto.ts`, `telegram-api.ts` (calls to the Bot API), `uploads.ts`, `csv.ts`, `contract.ts`, `richtext.ts`, `dates.ts`, `logic.ts`, `diff.ts`, `settings.ts` (`timezone`, `dateFormat`, `maxUploadMb`, `reminderHours`).
  - `client.ts`: sidebar, notification bell, `backupNote`, `⌘+K` commands and search, `session`, `roleLabel`, `navVisible` (hides Library, Pages, Data Sets, Reports, and `/app/mcp` from `guest`, and `/app/automations` from everyone but `admin` and `builder`), `logout`. SPA pages are in `app/` and `admin/`.
  - Tests: `alurkerja.test.ts` (`TC-01`), `phase1.test.ts` (`TC-02`–`TC-05`), `phase2.test.ts` (`TC-06`–`TC-08`), `phase3.test.ts` (`TC-09`–`TC-12`), `tools.test.ts` (`TC-13`), `phase5.test.ts` (`TC-14`, `TC-15`), `templates.test.ts` (`TC-17`), `telegram.test.ts` (`TC-18`), `restricted.test.ts` (restricted tasks, `TC-07`).
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `phases/F1`–`F3`, `F5`, `spec-interactive.html`, `prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#`. Local data (`.wrangler/state`) belongs to each computer; on a new one, create the account on `/setup`. Do not reset it.
- MCP tools (`tools.ts`): make every tool with the local `tool(...)` helper, which refuses `guest` before the tool runs, and add its arguments to `validArgs` in `tools.test.ts` (the guest test fails on a tool that is missing there). Times go out as ISO 8601.
- An org `admin` may decide any approval step, in the browser and through MCP (SPEC 4.7; confirmed by the user on 2026-12-23). Everyone else must be an approver of the waiting step.
- Restricted tasks (SPEC 4.7): code that sends task data, or a notification that names a task, goes through `access.ts` (`canViewTask`, `restrictedParts`, `loadRestricted` for lists, `taskViewers` for recipients). Build a run answer only with `buildRunDetail` and a template answer with `readableSchema` (`workflows.ts`), which gives editors the whole schema: saving a reduced draft would delete tasks. In the browser use `evaluateRunLogic(run, values)`, not `evaluateLogic`: rules on a restricted field are missing from `run.schema`, and their targets keep the server's state until the next save.
- What a restricted caller can still infer: a snippet names the field key it uses (`[gaji]`), an org Saved View names its columns, a template lists the role slots of its restricted tasks, a due date counted from a restricted date is shown, and writing a restricted field answers 403 where an unknown one answers 400.
- A new built-in template is one entry in `WORKFLOW_TEMPLATES`; `templates.test.ts` runs it to the end by itself. No required `file_upload` field: the test cannot fill one, and it blocks people without a file at hand.
- Alarm: a write adds its job with `setJob`/`addJob` (`jobs.ts`); `afterWrite` moves the alarm. Never call `setAlarm` elsewhere. In tests, call `runAlarm(ctx, { fetcher, transport, clock })` instead of waiting.
- A notification goes through `notifyUsers` (`activity.ts`): it also queues the Telegram message. The title leaves the app, so keep field values out of it.
- Telegram needs a public https address for messages to the bot. To try it locally, point the address in `telegram-api.ts` at a local server for the moment, and put it back.
- The alarm may make 50 outside requests per run on the Free Plan: `DELIVERIES` and `CHATS` in `scheduler.ts` share them with the mail outbox.
- A new way to start or finish a run goes through `startRun`/`completeTask` (`runs.ts`): they send the webhook events and the automatic mails.
- Tokens, API keys, and webhook secrets are shown once (`app/CopyOnce.tsx`); the database holds a hash, or the secret encrypted with `SETTINGS_KEY`.
- Defaults of Phase 5 chosen without asking the user: the limits (rate, 200 rows, 10 recipients, 24 hours, 08:00), no approvals through the REST API, schedules and forms for `builder` too, and webhook bodies without field values.
- `bun run test` next to a running dev server or browser gives `Test timed out in 5000ms` here and there: run it alone. Sharded (`--shard=1/3` ...) it takes about a minute.
- A query takes at most 100 bound parameters: pass a list of IDs as JSON (`IN (SELECT value FROM json_each(?))`), as `loadProgress` does.
- A guest who makes an MCP connection by URL still sees the names of the `alurkerja.*` tools; every call is refused. Accepted by the user on 2026-12-23, no change on `main`.
- UI language: Indonesian (`id-ID`). Single-org architecture. TipTap stays client-only. Inbound email is deferred to Later.
