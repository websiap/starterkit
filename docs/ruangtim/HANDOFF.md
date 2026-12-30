# Handoff: Ruang Tim (`usecase/ruangtim`)

Notes for the next session. Read with `AGENTS.md`, `AGENTS.project.md`, `docs/ruangtim/SPEC.md`, and
`docs/ruangtim/PLAN.md` (checklist and evidence). Updated 2026-12-30.

## Where things stand

- **Repository/branch:** `websiap/starterkit`, branch `usecase/ruangtim` (latest starter merged: `main 38c03d5139`).
- **Latest pushed tag:** `ruangtim/v0.6.6`.
- **Prepared locally for `0.6.7` (not pushed, not tagged, not deployed):**
  - Own-password confirmation for admin-account changes (`423efa535`): role to Administrator, resetting an Administrator's
    password, inviting or resending as Administrator, and handing over Super User to a non-Administrator (`own-password.ts`,
    `members.ts`, `invitations.ts`, `admin/Anggota.tsx`, `app/InviteDialog.tsx`, `app/WorkspaceContext.tsx`). A demoted
    admin can no longer resend an Administrator invitation they sent before. Tests: `confirm-admin.test.ts`.
  - Release preparation: `src/features/ruangtim/upgrade.test.ts` (rewinds fresh DB to `ruangtim/v0.6.6`, seeds `users`,
    `settings`, `mcp_grants`, and all 42 `rt_*` tables, runs `applyMigrations` twice, asserts every old row is preserved),
    `src/project/release-notes.md` (`## 0.6.7`, 1,210 chars, plain Indonesian with backup warning for the 3 new
    migrations: `auth_0006_verified_emails`, `auth_0007_google_waiting`, `mcp_0004_token_names`).
  - `src/project/installer.json` checked and left unchanged (`title` and `description` still accurate).
- **Earlier work:** Instant UX, create follow-up, instant labels, label management in Pengaturan ruang, and steady
  "Terakhir dibuka" list are all in `ruangtim/v0.6.6` and earlier (see `PLAN.md`).

## Next

- Push, tag `ruangtim/v0.6.7`, and verify the remote tag when explicitly requested by the user (the user must review
  the `## 0.6.7` release notes before tagging).
- Before any production deploy, review migrations `ruangtim_0008_send_ids` and `ruangtim_0009_task_create_ids` (unique
  send IDs and durable create receipts), the 3 new migrations since `0.6.6` (`auth_0006_verified_emails`,
  `auth_0007_google_waiting`, `mcp_0004_token_names`), and R2 bucket `FILES` (`ruangtim-files`).
- Offline write queue remains deliberately deferred; only confirmed data is persisted.

## What exists

- **Product:** one Worker per company: rooms (HQ/Tim/Proyek) with boards (`Kanban`, `List`, `Kalender`, `Tabel`),
  group chat, announcements, events, recurring check-ins, docs/files, direct messages, performance reports,
  activity, five roles with per-room/per-item overrides. One plugin: `src/features/ruangtim/`; tables `rt_*`,
  RPC prefix `ruangtim`.
- **Admin confirmation files:** `own-password.ts` (confirm admin changes), `app/WorkspaceContext.tsx` (outlet context
  for the layout's invite dialog), `confirm-admin.test.ts`.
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
- **Tests:** Worker tests sit beside the plugin (`src/features/ruangtim/*.test.ts`), including `confirm-admin.test.ts`
  and `upgrade.test.ts`.

## Good to know

- Local dev account: `admin` / `Password123!@#` (create on `/setup` when local data is new). Do not reset
  `.wrangler/state` unless asked. Sample data: `bun run seed:demo [base-url]`; sample state copies exist under
  `.wrangler/state*` (QA sample is `.wrangler/state-ux1`).
- Do not run `dev` and `preview` at once against the same local data. Isolated preview QA used a throwaway copy of
  `vite.config.ts` pointing at `.wrangler/state-ux1`; remove that config when finished.
- Run `bun run check`, `bun run init-project --check`, and `bun run test` (never `bun test`). On shared machines pass
  `--maxWorkers=2`.
- Never push `--tags`, release, or deploy without explicit request.
- UI text and API errors are in Indonesian (`kamu`, `Pengelola`/`Anggota` on starter pages; five company roles inside
  Ruang Tim); code, comments, commits, and docs are in English.
- Session/access resets must clear all client-side queues: `clearNavigation()`, `clearSends()`, `clearCreates()` are
  called from `app/offline.ts`; keep future local state in sync.
- Browser test tips: dnd-kit needs pointer events; CDP `Network.emulateNetworkConditions` adds latency;
  `Network.setBlockedURLs` gives deterministic failed-request/retry checks; CDP offline may leave `navigator.onLine`
  true, and production preview is needed for the service worker.
- Invite creation is blocked in sample data by the "Data contoh" notice; remove sample data before browser-testing
  invites. Direct messages stay private even from administrators. R2 must be enabled on the Cloudflare account before
  the first production deploy.
