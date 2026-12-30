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
    `settings`, `mcp_grants`, and all `rt_*` tables, runs `applyMigrations` twice, asserts every old row is preserved),
    `src/project/release-notes.md` (`## 0.6.7`, 1,312 chars, plain Indonesian with backup warning for the 3 new
    migrations: `auth_0006_verified_emails`, `auth_0007_google_waiting`, `mcp_0004_token_names`).
  - `src/project/installer.json` checked and left unchanged (`title` and `description` still accurate).
- **Earlier work:** Instant UX, create follow-up, instant labels, label management in Pengaturan ruang, and steady
  "Terakhir dibuka" list are all in `ruangtim/v0.6.6` and earlier (see `PLAN.md`).

## Next

- Push, tag `ruangtim/v0.6.7`, and verify the remote tag when explicitly requested by the user (the user must review
  the `## 0.6.7` release notes before tagging).
- Before any production deploy, note the new migrations since `0.6.6` (`auth_0006_verified_emails`,
  `auth_0007_google_waiting`, `mcp_0004_token_names`) and R2 bucket `FILES` (`ruangtim-files`).
- Offline write queue remains deliberately deferred; only confirmed data is persisted.

## What exists

- **Product:** one Worker per company: rooms (HQ/Tim/Proyek) with boards (`Kanban`, `List`, `Kalender`, `Tabel`),
  group chat, announcements, events, recurring check-ins, docs/files, direct messages, performance reports,
  activity, five roles with per-room/per-item overrides. One plugin: `src/features/ruangtim/`; tables `rt_*`,
  RPC prefix `ruangtim`.
- **Key files:** `own-password.ts` (confirm admin changes), `app/WorkspaceContext.tsx` (outlet context for the layout's
  invite dialog), `app/task-edits.ts`, `app/sends.ts`, `app/Creates.tsx`, `app/Uploads.tsx`, `app/navigation.ts`,
  `app/offline.ts` (clears all local caches/queues on session reset), `task-creates.ts`.
- **Tests:** Worker tests sit beside the plugin (`src/features/ruangtim/*.test.ts`), including `confirm-admin.test.ts`
  and `upgrade.test.ts`.

## Good to know

- Local dev account: `admin` / `Password123!@#` (create on `/setup` when local data is new). Do not reset
  `.wrangler/state` unless asked. Sample data: `bun run seed:demo [base-url]`.
- Do not run `dev` and `preview` at once against the same local data.
- Run `bun run check`, `bun run init-project --check`, and `bun run test` (never `bun test`). On shared machines pass
  `--maxWorkers=2`.
- Push is disabled in this worker checkout (`file:///push-dimatikan/...`). Never push, tag, release, or deploy without
  explicit request.
- UI text and API errors are in Indonesian (`kamu`, `Pengelola`/`Anggota` on starter pages; five company roles inside
  Ruang Tim); code, comments, commits, and docs are in English.
- Invite creation is blocked in sample data by the "Data contoh" notice. Direct messages stay private even from
  administrators. R2 must be enabled on the Cloudflare account before the first production deploy.
