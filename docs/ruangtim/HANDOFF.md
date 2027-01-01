# Handoff: Ruang Tim (`usecase/ruangtim`)

Notes for the next session. Read with `AGENTS.md`, `AGENTS.project.md`, `docs/ruangtim/SPEC.md`, and
`docs/ruangtim/PLAN.md` (checklist and evidence). Updated 2027-01-01.

## Where things stand

- **Repository/branch:** `websiap/starterkit`, branch `usecase/ruangtim` (latest starter merged: `main 14b732e3f7`).
- **Latest pushed tag:** `ruangtim/v0.6.7`.
- **Prepared locally for `0.6.8` (not pushed, not tagged, not deployed):**
  - Mobile-friendly tables at 360 px (desktop `>= 640 px` unchanged):
    - `src/features/ruangtim/admin/Anggota.tsx`: enabled `DataTable` `mobileCards` and let member names and emails wrap
      below `sm` (`sm:truncate`).
    - `src/features/ruangtim/app/reports/Laporan.tsx`: added `sm:hidden` task cards in `CardTable` showing task title,
      status and deadline at once, room · list, completion date (`telat` when late), and `Tindak lanjuti` button;
      kept `TeamView` as a table for cross-row number comparison with a sticky `Nama` column on narrow screens.
    - `src/features/ruangtim/app/board/BoardViews.tsx`: added a mobile sort bar (`NativeSelect` + direction button) and
      `sm:hidden` task cards in `TableView` showing title, status badge, due date, labels, checklist count, and avatars,
      preserving click-to-open, `data-card-id`, and selection state. `ListView` was left as-is (already fits 360 px).
  - Mobile layout fixes found in the 360 px sweep:
    - `src/features/ruangtim/app/Layout.tsx`: made the top-bar search trigger a square icon button on mobile so it is
      no longer squished by the company name.
    - `src/features/ruangtim/app/Rooms.tsx`: wrapped filter tabs in `max-w-full overflow-x-auto` and added
      `grid-cols-1` on the room card grid to eliminate a 4 px horizontal overflow (`364 px` at 360 px).
  - `src/project/release-notes.md`: added `## 0.6.8` (676 chars, plain Indonesian). No new migrations since
    `ruangtim/v0.6.7`.
- **Earlier work:** Own-password confirmation for admin changes (`0.6.7`), instant UX, create follow-up, instant
  labels, label management in Pengaturan ruang, and steady "Terakhir dibuka" list are in `ruangtim/v0.6.7` and earlier.

## Next

- Push, tag `ruangtim/v0.6.8`, and verify the remote tag when explicitly requested by the user (the user must review
  the `## 0.6.8` release notes before tagging).
- Before any production deploy, review migrations `ruangtim_0008_send_ids`, `ruangtim_0009_task_create_ids`,
  `auth_0006_verified_emails`, `auth_0007_google_waiting`, `mcp_0004_token_names`, and R2 bucket `FILES`
  (`ruangtim-files`).
- Offline write queue remains deliberately deferred; only confirmed data is persisted.

## What exists

- **Product:** one Worker per company: rooms (HQ/Tim/Proyek) with boards (`Kanban`, `List`, `Kalender`, `Tabel`),
  group chat, announcements, events, recurring check-ins, docs/files, direct messages, performance reports,
  activity, five roles with per-room/per-item overrides. One plugin: `src/features/ruangtim/`; tables `rt_*`,
  RPC prefix `ruangtim`.
- **Admin confirmation files:** `own-password.ts`, `app/WorkspaceContext.tsx`, `confirm-admin.test.ts`.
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
    correlation IDs.
- **Other reusable UI:** `app/nav.tsx`, `app/page.tsx`, `app/DatePicker.tsx`, `StatusIcon`/`stageOf` in
  `board/BoardTools.tsx`, `app/feedback.tsx`, `app/creates.test.ts`, and `task-creates.test.ts`.
- **Tests:** Worker tests sit beside the plugin (`src/features/ruangtim/*.test.ts`), including `confirm-admin.test.ts`
  and `upgrade.test.ts`.

## Good to know

- Local dev account: `admin` / `Password123!@#` (create on `/setup` when local data is new). Do not reset
  `.wrangler/state` unless asked. Sample data: `bun run seed:demo [base-url]`.
- Do not run `dev` and `preview` at once against the same local data.
- Run `bun run check`, `bun run init-project --check`, and `bun run test` (never `bun test`). On shared machines pass
  `--maxWorkers=2`.
- Never push `--tags`, release, or deploy without explicit request.
- UI text and API errors are in Indonesian (`kamu`, `Pengelola`/`Anggota` on starter pages; five company roles inside
  Ruang Tim); code, comments, commits, and docs are in English.
- Session/access resets must clear all client-side queues: `clearNavigation()`, `clearSends()`, `clearCreates()` are
  called from `app/offline.ts`; keep future local state in sync.
- Starter `brand`, `notes`, and `home` are disabled in `src/project/config.ts`; `/admin/users` is replaced by
  `/admin/anggota`.
- In `Laporan`'s `CardTable` on 1280 px desktop, the `Tindak lanjuti` column scrolls slightly off the right edge inside
  the table wrapper (pre-existing).
- Invite creation is blocked in sample data by the "Data contoh" notice; remove sample data before browser-testing
  invites. Direct messages stay private even from administrators. R2 must be enabled on the Cloudflare account before
  the first production deploy.
