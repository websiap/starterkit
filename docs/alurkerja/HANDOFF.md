# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-30)

- Repository and branch: `usecase/alurkerja`, in a worktree next to the starter's main checkout (`../websiap-starterkit-alurkerja`).
- Release `0.1.1` is the tag `alurkerja/v0.1.1` on `f1e3b61c4f` (user, 2026-12-30); its package is in the installer's bucket. Not deployed anywhere, no GitHub Release, and not made visible in the catalog by us.
- `0.1.2` is **prepared, not tagged**. Its code is on origin: the starter's pull requests up to `2108d031ea` (the admin's own password, the limit in Profil, table search with a filter, the new Koneksi MCP page) and AlurKerja's own password question on `/admin/org`, refused for an account that waits for its first Google login. Four local commits come after that: the upgrade test, the first release notes, the fix of "Hapus" on a file (user, `TC-22`), and this file with the final notes; `git status -sb` shows whether they are pushed.
- Migration since `0.1.1`: only `mcp_0004_token_names` (starter; a column with a default). The upgrade is proven by `accounts.test.ts` and was run on a copy of local data at the level of 0.1.1: every row of all 52 tables was the same.
- Uncommitted or half-done: none.
- Checks: `bun run check` OK, `bun run test` passed in two shards (915 passed, 8 skipped), `bun run init-project --check` OK.
- Seen in a browser at 1280 and 390 px: see the log in `PLAN.md`. The commands of Koneksi MCP were not run against a real AI app from here.
- Not tried for real: a real Telegram bot, mail through an SMTP server, a webhook to a server that answers, an install through the web installer, and removing a replaced file from a real R2 bucket. The refused deletion of an account is proven by tests only, not seen in a browser.

## Next

1. The user reads the notes of `0.1.2` and decides whether to push and release it: tag `alurkerja/v0.1.2` on the last commit (skill `websiap-release`).
2. The user decides whether the role names Penyusun, Anggota, Tamu stay. They are only in `ORG_ROLE_LABELS`, error texts, and three admin texts.
3. The user tries one install before the app is made visible in the catalog. Never deploy without being asked.
4. Then the user picks from what is left of Phase 6: analytics charts, AI workflow generator, Slack/Google Sheets, mobile polish and Web Push.

Seen, not fixed (the user decides):

- Nobody can delete a run, workflow, or SOP page, and public forms have no privacy note. The user has not decided on those: do not build them.
- An account that is only an assignee, an approver, or chosen in a form can be deleted; the record stays, but the name becomes "#id".
- The starter's delete dialog says all data is deleted, before the refusal comes. That text belongs to `main`.
- A field emptied through the REST API or MCP, or by "Hapus" in a run the file was not uploaded to, leaves the file in R2 when nothing refers to it any more: no loss, only storage. The next upload in the field it was uploaded to cleans it up.
- The file of a block that is removed (not replaced) stays in R2, and so does its row in `ak_files`: `saveWorkflow` only looks at blocks that are still there.
- On a phone, the title of a password dialog with a long username touches the close button (the starter's `FormDialog`).

## What exists

- `wrangler.jsonc`: Durable Object `AlurkerjaDb` + R2 bucket binding `FILES` (`alurkerja-files`).
- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`, `replace` (`/api/admin/users/:id`, to explain a refused deletion), `nav.group` (sidebar headings of the starter's entries; those of AlurKerja are the `group` of each entry in its `client.ts`: Pekerjaan, SOP & Referensi, Integrasi, Organisasi, Sistem). `src/project/env.d.ts` declares `FILES: R2Bucket`. `src/project/installer.json` holds the title and description of the installer catalog. `src/durable-objects.ts` exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migrations `alurkerja_0001_org`..`alurkerja_0007_keep_work`; the RPCs of all phases; `alarm` (`runAlarm`); `serverApi` `/api/v1`; WebSocket Hibernation (`init`, `fetch`, `webSocketMessage`/`Close`/`Error`); `afterWrite` (`syncAfterWrite`, `realtime.flush`, `scheduleAlarm`); `userDeleted` (`deleteUserR2Files`).
  - Durable Object modules: `server.ts` (roles, groups, `checkMcpAccess`), `workflows.ts`, `access.ts` (task permissions, `withoutRestricted`), `runs.ts`, `pages.ts`, `files.ts`, `datasets.ts`, `collab.ts`, `reports.ts`, `activity.ts`, `realtime.ts`; Phase 5: `jobs.ts` (queue, alarm time), `scheduler.ts` (what the alarm does), `schedules.ts`, `reminders.ts`, `links.ts` (public forms, triggers, rate limits), `batch.ts`, `emails.ts`, `webhooks.ts`, `apikeys.ts`; Phase 6: `telegram.ts` (bot, linked chats, messages); `accounts.ts` (why an account cannot be deleted).
  - Worker and shared modules: `tools.ts` (MCP), `api.ts` (REST: key, scope, answers), `views.ts` (what MCP and REST show of a run or workflow), `contract-automation.ts`, `templates.ts` (built-in templates, pure data), `crypto.ts`, `telegram-api.ts` (calls to the Bot API), `uploads.ts`, `csv.ts`, `contract.ts`, `richtext.ts`, `dates.ts`, `logic.ts`, `diff.ts`, `settings.ts` (`timezone`, `dateFormat`, `maxUploadMb`, `reminderHours`).
  - `client.ts`: sidebar, notification bell, `backupNote`, `⌘+K` commands and search, `session`, `roleLabel`, `navVisible` (hides Library, Pages, Data Sets, Reports, and `/app/mcp` from `guest`, and `/app/automations` from everyone but `admin` and `builder`), `logout`. SPA pages are in `app/` and `admin/`.
  - Tests: `alurkerja.test.ts` (`TC-01`), `phase1.test.ts` (`TC-02`–`TC-05`), `phase2.test.ts` (`TC-06`–`TC-08`), `phase3.test.ts` (`TC-09`–`TC-12`), `tools.test.ts` (`TC-13`), `phase5.test.ts` (`TC-14`, `TC-15`), `templates.test.ts` (`TC-17`), `telegram.test.ts` (`TC-18`), `accounts.test.ts` (`TC-19`), `files.test.ts` (`TC-20`, `TC-22`), `client.test.ts` (sidebar), `restricted.test.ts` (restricted tasks, `TC-07`).
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `phases/F1`–`F3`, `F5`, `spec-interactive.html`, `prototypes/`.

## Good to know

- The org role `admin` is `users.role = 'admin'`: any new way to give it asks for the acting admin's password (`setMemberRole` in `server.ts`).
- Accounts: the trigger `ak_users_keep_work` refuses to delete a user with work of the organization, because the foreign keys of `0.1.0` cascade and a table cannot be rebuilt safely in a Durable Object. A new table with a column that refers to `users` and holds work goes into a new trigger (a new migration) and into `accounts.ts`.
- Files: `dropReplacedFiles` and `isReferenced` (`files.ts`) decide whether an old file may go. A new place that can name a file must be added to `isReferenced`. "Hapus" (`deleteFile`) empties the field first, so that `isReferenced` counts only the others. `filesLocked` (`contract.ts`) decides when files are part of finished work; a new way to change a file field must ask it.
- The run status `archived` exists in the schema, but no code sets it: runs cannot be cancelled. `filesLocked` treats it as finished.
- A page under `/app` needs a path below its sidebar entry, or "Tugas Saya" is marked.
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
