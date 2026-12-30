# Handoff: Ruang Tim (`usecase/ruangtim`)

Notes for the next session. Read with `AGENTS.md`, `AGENTS.project.md`, `docs/ruangtim/SPEC.md`, and
`docs/ruangtim/PLAN.md` (checklist and evidence). Updated 2026-12-30.

## Where things stand

- **Repository/branch:** `websiap/starterkit`, branch `usecase/ruangtim`, worktree
  `/Users/fadlee/Projects/websiap-starterkit-ruangtim` (tracks `origin/usecase/ruangtim`). The starter's
  checkout is `/Users/fadlee/Projects/websiap-starterkit` on `main`; starter changes belong there.
- **Not pushed, not released (2026-12-30):** the starter's check of admin changes (PR #42, `auth.confirmAdminChanges`) now
  covers Ruang Tim's own account code: role to Administrator, an Administrator's password reset, an invitation or a
  resend as Administrator, and Super User handed to somebody who is not an Administrator. Server: `own-password.ts`
  (`confirmPlan`), used by `members.ts` and `invitations.ts`. Browser: `AdminAccessDialog` in `admin/Anggota.tsx`,
  `app/InviteDialog.tsx`, and `app/WorkspaceContext.tsx` (the layout's own invite dialog sits outside the outlet whose
  context the starter's `OwnPasswordField` reads). A demoted admin can no longer resend an Administrator invitation.
  Tests: `confirm-admin.test.ts`. `bun run check`, `init-project --check`, and all tests pass (942 passed, 83 skipped, run
  as two shards); every dialog checked in the browser at 1280 px, the layout's invite dialog at 390 px, setting on and off.
- **Latest release:** lightweight tag `ruangtim/v0.6.6` (see `git log ruangtim/v0.6.3..ruangtim/v0.6.6`). Before it,
  `ruangtim/v0.6.3`: the steady "Terakhir dibuka"
  list, on top of `ruangtim/v0.6.2` (label management in Pengaturan ruang), `ruangtim/v0.6.1` (inline pending dots, instant labels) and `ruangtim/v0.6.0`
  (Instant create follow-up, starter PR #27). No Worker deployment.
- **In v0.6.3:** "Terakhir dibuka" in the sidebar keeps its order when a listed room is clicked
  (`app/recent.ts`), and favorites no longer use up its five places (20 recent rooms are stored, 5 shown).
- **Earlier work:** the Instant create follow-up is complete, merged with the latest starter branch and
  released as `ruangtim/v0.6.0`. It covers all Ruang Tim create triggers, including quick-add cards, lists,
  checklist items, copies, folders, documents, announcements, events, rooms, check-ins, labels, uploads, chats and
  dialogs. See `PLAN.md` "Instant create follow-up" and progress log. The working tree is clean.
- **Verification of the Instant UX work (2026-12-17):**
  - `bun run check` passes.
  - `bun run init-project --check` passes; no starter file edited.
  - `bun run test`: 84 files passed, 6 skipped; **818 tests passed, 65 skipped** (after merging starter PR #27).
  - Production build with the isolated preview config passed. Browser QA used an isolated production preview
    with sample data in `.wrangler/state-ux1`, desktop 1328 px and mobile 390 px, plus 1,000 ms added latency.
    Browser/preview and temporary test servers are stopped; the throwaway config was removed.
  - Observed: quick-add and checklist entries rendered in 8–46 ms, kept focus and newer drafts, persisted
    identical names as distinct rows; new lists/checklists/folders in 11–36 ms; dialog creates in 22–63 ms.
    Failure/retry, offline draft retention, upload retry, and dialog draft retention were exercised. Invitation
    creation in the sample workspace is blocked by the existing sample-data notice; Worker tests cover it.
- Label management (in v0.6.2): the **Label** card in Pengaturan ruang (`app/RoomLabels.tsx`, shown to room leaders
  with `list.manage` in a room that is not archived) lists the board's labels with how many tasks use each, renames
  or recolors them in a dialog (a duplicate name keeps the dialog open with the reason) and deletes them after a
  confirmation that names the affected tasks. It uses the existing `PATCH`/`DELETE /api/ruangtim/labels/:id`; no
  server change. Checked in the browser: rename, recolor, duplicate name, delete. No component test exists for the
  settings page, so none was added.
- Inline pending dots (in v0.6.1): pending create rows show animated inline dots and swap to a
  checkmark in the same 16 px slot, so pending and saved rows keep the same height. Verified in a production
  preview at 1,000 ms latency on desktop 1328 px and mobile 390 px: pending and saved rows both 42 px, status on
  the same line, no horizontal overflow, reduced motion shows static dots.
- Instant labels (in v0.6.1): a label created in the card's label picker shows as chosen at once (`LabelPicker` drafts; `createLabel`
  in `app/tasks.ts` puts the saved label in the cached board) instead of after the POST and a board refetch. Checked
  in the browser at 1,000 ms latency: chip after about 10 ms, two labels in a row, failure returns the name to the input.
- No half-done work. No new dependencies. Migration
  `ruangtim_0009_task_create_ids` is appended; `ruangtim_0008_send_ids` remains from UX-4.

## Next

- The planned Instant UX and create follow-up phases have no remaining implementation steps, and `ruangtim/v0.6.6`
  is the latest tag. The next action is the user's call: deploy the Worker when separately authorised, or start a new feature/spec.
- Before any production deploy, review the new server migrations `ruangtim_0008_send_ids` and
  `ruangtim_0009_task_create_ids` (unique send IDs and durable create receipts). Offline write queue remains
  deliberately deferred; only confirmed data is persisted.
- Invitation UI is hidden behind the sample-data notice in a sample workspace; remove sample data first if browser
  testing invitations. Existing Worker tests cover invitations.
- See `PLAN.md` for per-check evidence, timing outliers and open questions. Do not re-open deferred offline writes
  without a new decision.

## What exists

- **Product:** one Worker per company: rooms (HQ/Tim/Proyek) with boards (`Kanban`, `List`, `Kalender`, `Tabel`),
  group chat, announcements, events, recurring check-ins, docs/files, direct messages, performance reports,
  activity, five roles with per-room/per-item overrides. One plugin: `src/features/ruangtim/`; tables `rt_*`,
  RPC prefix `ruangtim`.
- **Instant UX files to know:**
  - `app/task-edits.ts` — optimistic projections and rollback for edits/moves.
  - `app/sends.ts` + `app/send-store.ts` — outbound chat/comments/uploads pending state and manual retry only.
  - `app/Creates.tsx` + `app/create-store.ts` — pending create queue, `useCreateRequest` dialog IDs, pending rows,
    retry and offline/session refusal.
  - `app/Uploads.tsx` — multipart upload pending/failure UI, never silent retry.
  - `app/navigation.ts`, `app/warm.ts`, `app/continuity.ts` — navigation cache, intent prefetch, scroll/focus
    continuity and session clearing.
  - `app/offline.ts` — single place that clears local navigation/send/create state on session or access reset.
  - `task-creates.ts` + migration `ruangtim_0009_task_create_ids` — server durable create receipts and sender-only
    correlation IDs; `createIdSql`, `replayCreate`, `recordCreate`.
- **Other reusable UI:** `app/nav.tsx` (`AppLink`, `useAppNavigate`), `app/page.tsx` (`Toolbar`,
  `ArchiveToggle`, `Loading`), `app/DatePicker.tsx`, `StatusIcon`/`stageOf` in `board/BoardTools.tsx`,
  `app/feedback.tsx` (`SensitiveDialog`, undo toast), `app/creates.test.ts` and `task-creates.test.ts`.
- **Tests:** Worker tests live beside the plugin (`*.test.ts`), browser/QA notes are in `PLAN.md`. Full suite
  command: `bun run test`; typecheck: `bun run check`.

## Good to know

- Local dev account: `admin` / `Password123!@#` (create on `/setup` when local data is new). Do not reset
  `.wrangler/state` unless the account is missing or the user asks. Sample data: `bun run seed:demo [base-url]`;
  sample state copies already exist under `.wrangler/state*` (current QA sample is `.wrangler/state-ux1`).
- Use `bun run dev` / `bun run preview` for browser checks; do not run `dev` and `preview` at once against the same
  local data. Isolated preview QA used a throwaway copy of `vite.config.ts` pointing at
  `.wrangler/state-ux1`; remove that config when finished.
- Run `bun run check` and `bun run test` before calling a change done. Never use `bun test` (Bun's runner cannot
  load the Worker).
- Commit and push only when the user asks (the user explicitly asked for commits/pushes in prior sessions; this
  session's create work was committed locally per the active plan, not pushed/released). Never `--tags`; release
  only the new tag, and never deploy or publish a GitHub Release unless explicitly requested.
- Product/UI language: Indonesian UI and API errors; code, comments, commits, and docs in English.
- Starter layering: routes read/validate/return; `server.ts` owns SQL/rules inside the Durable Object; plugin RPC
  delegates only. Every write RPC uses `write(...)`; reads use `read(...)`. Do not edit starter plugin files in a
  project except shared allowlist (`wrangler.jsonc`, `package.json`, `bun.lock`, `README.md`,
  `src/durable-objects.ts`, `.dev.vars.example`, `public/favicon.ico`, `.gitignore`).
- React files start with `/** @jsxImportSource react */`; React components under `app/` or `admin/` are scanned by
  Tailwind. Client code never imports `server.ts` or `plugin.ts`.
- Session/access resets must clear all client-side queues: `clearNavigation()`, `clearSends()`, `clearCreates()`
  are called from `app/offline.ts`; keep future local state in sync.
- Browser tests: dnd-kit needs pointer events; ego-browser `page.cdp('Network.emulateNetworkConditions', …)` adds
  latency; `Network.setBlockedURLs` makes a deterministic failed-request/retry test. For offline tests remember
  CDP offline may leave `navigator.onLine` true; production preview is needed for the service worker.
- Invite creation is blocked in sample data by the "Data contoh" notice; clear sample data before browser-testing
  invites. Direct messages stay private even from administrators. R2 must be enabled on the user's Cloudflare
  account before the first production deploy.
- Historical phase decisions and product rationale remain in `PLAN.md`/`SPEC.md` and git; only current operating
  facts belong here.
