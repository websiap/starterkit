# Handoff: Ruang Tim (`usecase/ruangtim`)

Notes for the next session. Read with `AGENTS.md`, `AGENTS.project.md`, `docs/ruangtim/SPEC.md`, and
`docs/ruangtim/PLAN.md` (checklist, phase by phase). Spec written 2026-11-18; phase 0 built the same day.

## Where things stand

- **Phase 2 is done** (see "Phase 2" below), manual pass included. `bun run check`, `bun run test` (359
  passed, 18 skipped), `init-project --check`, and `bun run build` pass. Committed (`4fc1f9a`, seeder `e9584b4`);
  not pushed.
- **Phases 0 and 1 are done** (PLAN.md): rooms, boards, lists, cards, checklists, comments, cheers, files, the
  four views, the card sheet, Quick create, Tugas Saya, Beranda's task lines. Both case studies were run in the
  browser with three accounts each (PLAN.md lists the steps). `bun run check`, `bun run test` (338 passed,
  18 skipped: the starter's signup and users-API tests), `bun run init-project --check`, and `bun run build` pass.
- Confirmed by the user before phase 0: name "Ruang Tim", Worker `ruangtim` (class `RuangtimDb`), upload limit 25 MB.
  R2 on the user's Cloudflare account is still to be checked before the first deploy.
- The branch lives in its own worktree, `/Users/fadlee/Projects/fullstack-hono-react-cf-ruangtim`. The main checkout
  (`/Users/fadlee/Projects/fullstack-hono-react-cf`) is on `usecase/event` with the user's uncommitted work: never
  touch it from this branch, and never use a bare `git stash` (the stash is shared between worktrees). The user asks
  for commits and pushes explicitly.
- Port 5173 is often taken by the `event` dev server; run this one with `bunx vite --port 5180 --strictPort`.
- **Next**: phase 3 (schedules and automation).
- **Demo data: `bun run seed:demo [base-url]`** (`src/features/ruangtim/seed/demo.mjs`, default
  http://localhost:5173) fills an EMPTY dev database through the HTTP API: "CV Karya Bangun Nusantara" with ten people
  in every role (`<name>@karyabangun.test`, password `Demo-2026!`, one open invitation), two team rooms, two running
  client projects, one archived project, cards in every stage (overdue, due today, done, rejected, one secret),
  checklists, comments with mentions, cheers, chats, direct messages, announcements, folders, documents with versions,
  and files. Dates are relative to the day it runs. It refuses a database that has accounts: stop the server, move
  `.wrangler/state` aside, start, seed. Extend it with each phase (phase 3: events, check-ins, recurring cards;
  phase 4 turns it into the month of history the reports need).
- The current `.wrangler/state` holds that demo. Older local databases were kept: `.wrangler/state-fase1` (phase 1
  case study, passwords not recorded) and `.wrangler/state-uji-fase2` (rina/mira/budi@uji.test, `Uji-Fase2-2026`).
- Known rough edge: on phones the room chat sits below the room header (and the welcome tip), so the composer needs a
  short scroll.

## Phase 2: what was built and decided

- Migration `ruangtim_0003_communication`: conversations (one per room, made with the room; one per pair), messages,
  reads, posts and recipients, folders, docs and versions, notifications (with `link`).
- `realtime.ts`: writes call `changed(sql, change)`; `logActivity` does it for every activity row (with `item` for
  secret cards/posts/docs and `what` when the target does not say). Changes are kept per `SqlStorage` (a WeakMap) and
  dropped when `asPerson`'s transaction throws; `afterWrite` → `flush` sends `{ t, roomId, what }` etc. only to sockets
  whose user sees the room and the item (secret audience computed at flush), re-checks every session, and closes
  ended ones with 4001. Other plugins' writes (logout, password) trigger a session check. Presence: `ready` lists who
  is online; `presence` on first connect and last close.
- `targets.ts`: one scope per item type (card, checklist item, post, doc, message, comment, file, folder,
  conversation). Comments, cheers, files, and notifications go through it. Direct chats: only their two people
  (Pengelolaan gets 404).
- Comments are generic (`comment-routes.ts`, cards/posts/docs). Cheers moved to `cheers.toggleCheer`. Files: targets
  `card`, `checklist_item`, `post`, `doc`, `folder`, `room` (docs root: `target_type` NULL); chat files through
  `/conversations/:id/files` (keys `conversations/<id>/…` for direct chats). Audio is served inline (voice notes).
- Notifications (`notifications.ts`): never to the actor, only to people who see the target, respecting
  `prefs.muted`; direct messages keep one unread line per conversation; the list hides lines whose item is no longer
  visible; card links are recomputed (cards move rooms). Opening/answering marks them read.
- An announcement counts as finished when `closed_at` is set or `closes_at` has passed (no job needed); recipients
  default to the room's members (never the author). Secret posts: recipients, author, Pengelolaan. Secret docs: author
  and Pengelolaan; only the author makes a doc secret. The secret switch in the edit dialog is hidden: pages use
  `SensitiveDialog`.
- Client: `app/live.ts` (socket, backoff, invalidation by URL prefix, online set, unread count), `app/comm.ts`
  (keys, hooks, `useUnread`), `app/chat/` (ChatView, Pesan, room chat, Jadikan tugas), `app/posts/`, `app/docs/`,
  `Notifications.tsx` (bell and `/app/notifikasi`), Beranda's new lines, Ringkasan tiles, text size and notification
  preferences in Saya. `request()` refetches everything after a write; read marks use `quietPost` instead.

## Phase 1: what was built and decided

- Server files: `scope.ts` (room and card scope: my effective role, `canEdit`, `canMove`; anything invisible is 404;
  `asPerson` wraps a transaction), `boards.ts` (positions in SQL, board read, lists, labels, archives), `cards.ts`,
  `checklists.ts`, `comments.ts`, `cheers.ts`, `files.ts`, `home.ts` (my open work), `activity.ts`. Pure:
  `positions.ts`, `richtext.ts`, `contract-tasks.ts` (types, templates, parsers), all unit-tested in `pure.test.ts`.
- Migration `ruangtim_0002_tasks` creates every table phase 1 uses (boards, lists, cards and their members and
  labels, checklists, items, card moves, files, comments, mentions, cheers, seen, activity) and a board for HQ.
- **"Own" for a card means its creator or one of its members**: both may edit it, attach files, and move it. Leaders
  of the room (Kontributor and up) edit every card. A member of a checklist item may tick it.
- **A returned `Failure` does not roll back `transactionSync`**: every write checks everything before its first
  statement (see `changeCard`).
- Secret cards: making one secret needs being a member of it (or Pengelolaan); a member cannot leave a secret card's
  members and lose sight of it. Copies are never secret.
- Moving across rooms needs edit rights on the card and create rights in the target room; labels are kept by name,
  members only if they belong to the target room. Files keep their R2 key (its room part then names the old room).
- Room roles: nobody gives or takes a role above their own (`canSetRoomRole`); overrides never apply to Super User
  and Administrator; everyone may leave a room; nobody leaves HQ.
- Setup's work styles (`WORK_STYLES` in `contract-tasks.ts`) make one room each with its template; the first one gets
  two example cards labelled "Contoh", due in 2 and 4 days. The setup checklist has three steps (company, work
  styles, invite); logo and Pertanyaan join with their phases.
- Files: `uploads.ts` (Worker side) stores under `rooms/<roomId>/<random>/<name>`, checks image types against their
  bytes, and serves through `GET /api/ruangtim/files/:id` (inline only for PNG, JPEG, GIF, WebP, and PDF, with
  `Content-Security-Policy: sandbox`; `?unduh=1` downloads). Deleting is soft; the purge comes with the scheduler.
- Dates are entered and shown in the company's time zone (`app/format.ts`: `toInputValue`, `fromInputValue`,
  `dayKey`, `dueState`), not the browser's.
- `GET /api/ruangtim/people` lists active colleagues (names, roles) for pickers; members may read it.
- UI: `app/RoomWorkspace.tsx` frames every room page (tabs are routes: `/app/ruang/:id/tugas`, `/pengaturan`, and
  placeholders for the later features); `app/RoomTasks.tsx` with `board/` (views, tools, tile) and `card/` (sheet,
  parts, move and copy). The sheet is a fixed side panel (not a modal) and is lazy-loaded with TipTap, which keeps
  the shared Shell chunk small. Phones open the List view by default.
- Layout fixes: `SidebarInset` needs `min-w-0`, or a wide board stretches the whole page.

## Phase 0: what was built and decided

- `src/features/ruangtim/`: `access.ts` (pure; every role check goes through it), `contract.ts` (types, limits,
  input parsing), `person.ts` (`personOf`: the session's user as a company member, read in the same synchronous block
  as the write), `members.ts` (me, prefs, company setup, Anggota), `invitations.ts`, `rooms.ts` (HQ, visibility,
  `joinRoom`), `tokens.ts` (link tokens hashed with SHA-256, temporary passwords), `http.ts` (route helpers).
- Routes pass `c.get('user').id` (the starter checked the session) as `userId` to every RPC method; the server reads
  the company role from `rt_members` itself. Pengelolaan's API sits under `/api/admin/ruangtim/` (starter role
  `admin` = Super User and Administrator); invitations under `/api/ruangtim/invitations` because Managers invite too.
- **The Super User is made by `afterWrite`** after the starter's `register` (first account from `/setup`), inside
  the same write lock: `members.ensureOwner`. No starter change was needed.
- Joining (`POST /api/ruangtim/gabung/<token>`, public) creates the account; the page then signs in through
  `/api/auth/login` (the starter's session code is not exported). An email that already has an account is skipped
  when inviting and refused (409) when joining: one company per Worker, so it is already a member.
- Inviting the same email again revokes the earlier open invitation. Resend issues a new token (the old link stops
  working) and a new expiry (`ruangtim.inviteDays`, default 7).
- Password reset gives a 12-character temporary password shown once; the person must change it at the next sign-in.
- `/api/admin/users` (GET) answers with Anggota's list, because the shared `tests/authz.test.ts` needs it; its other
  methods and `/api/admin/users/:id` and `/stats` are off (`replace`).
- `src/project/testing.ts`: `addAccount` invites and joins (two writes; the invitation's response is returned when it
  fails, so the lock tests still see a 503).
- Company name = the starter's `site.title` (relabelled "Nama perusahaan"); the setup card on Beranda writes it and
  `ruangtim.timeZone` and renames HQ. Settings: `ruangtim.timeZone` (public), `ruangtim.inviteDays`,
  `ruangtim.maxUploadMb` (used from phase 1).
- `/app` is the plugin's own layout (`app/Layout.tsx`); `/admin` keeps the starter's layout and opens on Anggota.
  The search box and bell are disabled placeholders; + Buat has "Undang orang" (and `N`) for leaders.
- Helpers for later phases: `app/feedback.tsx` (`undoToast`, `SensitiveDialog`, `Tip`/`useTip`), `app/me.ts`
  (`useMe`, `usePrefs`), `app/people.tsx` (avatars, role badges), `app/format.ts`.
- Placeholder pages ("Segera hadir"): Tugas Saya, Pesan, Jadwal Saya, Laporan, Aktivitas, and the room's tabs.
- Deferred: `head.tsx` + `theme.css` (the starter's green theme stays until a visual direction is chosen).

## Starting phase 3 (suggested order)

Read SPEC.md "Scheduler", "Jadwal", "Pertanyaan (check-ins)", and phase 3 in "Phases" first.

1. Scheduler first: `rt_jobs` (a short-lived table: add it to the plugin's `rowlessTables`), `scheduleAlarm()`, the
   plugin's `alarm` hook taking due jobs in batches with `ctx.write(...)` per job, retries (1, 5, 30 min), catch-up of
   missed runs once. Pattern: `usecase/qris-bridge` (`src/features/gb/plugin.ts`, `bridge.ts`). Never call
   `ctx.write` inside a `write(...)` method. Fake-clock tests and a job running during a backup.
2. Pure `recurrence.ts` (events, check-ins, cards) with unit tests, then Jadwal (events, repeats, exceptions,
   participants, reminders, comments per occurrence: `rt_comments.occurrence_at` exists), Jadwal Saya, ICS feed
   (`routes/public/cal/[token].tsx`, rotatable token).
3. Pertanyaan: check-ins, rounds, answers (rich text), reminders, pause/resume.
4. Recurring cards (Ulangi; `rt_cards.recurrence_id` exists), due-date reminders (`reminders_sent` bit flags exist on
   cards and checklist items), announcement auto-close as a real job (today it is only computed), file purge
   (soft-deleted `rt_files` after 7 days, delete the R2 object), retention sweep (notifications 90 days).
5. Wire into what phase 2 built: new `targets.ts` scopes (event, checkin, checkin_answer), `realtime` `what:
   'events' | 'checkins'` (already in `RoomWhat`), notification kinds for event invitations, check-in rounds, and
   reminders (add to `NOTIFICATION_KINDS` in `contract.ts`), Beranda lines (open rounds with inline Jawab, today's
   events), Quick create for events, Ringkasan tiles, and the seeder (`seed/demo.mjs`).
6. Phase 3 needs migration `ruangtim_0004_...`; never edit 0001–0003.

## What the product is

A virtual office for one company per Worker, modelled on Cicle (cicle.app): rooms (HQ, Tim, Proyek) with Tugas
(Kanban, List, Kalender, Tabel), Chat Grup, Pengumuman, Jadwal, Pertanyaan (recurring check-ins), and Dokumen & File;
direct messages; Laporan Kinerja; Aktivitas; five roles with overrides per room and per item. The spec is complete
for phases 0–5; read it before starting, it is the source of truth.

## How the spec was made (sources)

- **Hands-on exploration of Cicle** on 18 November 2026 with a dummy company ("Eksplorasi Fitur Test") in the
  user's own Cicle account, through ego-browser. The findings report, with text mock-ups, is
  `~/cicle-report/laporan-eksplorasi-cicle.md` on the user's machine (outside the repository). It lists the UX
  problems we decided to avoid (deep navigation, features hidden behind "3 lagi…", tours on every visit, one-click
  secret toggles).
- **Official tutorial transcripts** (YouTube playlist "Tutorial Cicle"): Demo Best Practice, Firma Arsitektur, Yayasan
  NGO, Tugas Berulang. They gave the five roles and three access layers, the room kinds, the "discuss where the work
  is" principle, Cheers, recurring cards, and the two case studies used as phase-1 acceptance tests. Copies were in a
  session scratchpad that may be gone; the YouTube videos are the source.
- **Cicle's API schemas** (api-docs.cicle.app; `https://api-docs.cicle.app/llms.txt` lists every page as Markdown):
  Company, Team, List, Card, Label, Checklist, Checklist Item, Attachment, Comment, Discussion, Cheer. The table
  design follows their data model ("Alignment with Cicle's data model" in SPEC.md). The API itself is **not** copied.

## Decisions taken with the user

- Build it on this starter as a `usecase/*` branch, **single tenant** (one company per Worker), installable through
  the web installer.
- A complete spec covering every phase, written before any code.
- The database structure follows Cicle's published schemas (data model only; API compatibility is not a goal).
- The UX principles and key flows now in SPEC.md ("UX principles", "Key flows"): two clicks to anything, Beranda as
  "Perlu perhatianmu", chat → task, Quick create, card sheet beside the board, undo over confirm, tips once, phone
  first for members, the leader's weekly rhythm.
- Dummy data is fine when testing against Cicle; the user does not want real data there.

Decided by us in the spec (the user saw them in summaries and did not object; still worth confirming once):

- Working name "Ruang Tim", Worker `ruangtim`, one plugin `src/features/ruangtim/`, RPC prefix `ruangtim`, tables
  `rt_*`, migrations `ruangtim_NNNN_*`.
- Sign in by email, password ≥ 8 characters, invitation links instead of email until phase 5, public signup hidden.
- Starter role is derived: `admin` for Super User and Administrator, `member` for the rest. Cicle's API calls the
  fourth role "SPV"; we treat it as Kontributor (`contributor`), an assumption.
- Rich text is TipTap JSON validated on the server; never raw HTML.
- Files in R2 (`FILES`), default limit 25 MB.
- Direct messages are private, even from Administrators.
- Laporan Kinerja's score uses our own formula (Cicle does not publish theirs).
- WebSocket hooks never write; sockets receive change events only, never content.
- The plugin owns the Durable Object alarm; all background work goes through `rt_jobs`.
- FTS5 in Durable Object SQLite is unverified: phase 4 starts with a spike, `LIKE` is the fallback.

## Open questions (ask the user)

1. Should Administrators be able to read direct messages (compliance)? The spec says no.
2. Phase 5 email provider: Cloudflare Email Sending (preferred) or an external API.
3. R2 must be enabled on the user's Cloudflare account before the first deploy (as for `usecase/event`).

## Patterns to copy from other branches (read them with `git show <branch>:<path>`)

| Need | Where |
|---|---|
| WebSocket accept, session check, notify after writes | `usecase/catatbareng`: `src/features/catatbareng/realtime.ts`, `plugin.ts` (`fetch`, `webSocket*`, `afterWrite`), `expenses-realtime.test.ts` |
| Alarm scheduler, per-step lock, `serverApi` | `usecase/qris-bridge`: `src/features/gb/plugin.ts`, `bridge.ts`, `live/` |
| Sign in by email, activation links, `replace` of the users page | `usecase/ulaslink`: `src/features/ulaslink/` (`activate.tsx`, `routes/api/auth/activate.ts`) and its `src/project/config.ts` |
| R2 uploads, images, `upload` routes, dashboards, BarChart, a workspace with second-level navigation | `usecase/event`: `src/features/event/` (`media.ts`, `design.ts`, `app/EventWorkspace.tsx`, `reports.ts`) |
| Area `layout` replacement, `starterStylesheet`, `userDeleted` | `usecase/ai-agent-meal-helper` |
| Offline mode and browser hooks (`start`, `offlineUser`) | `usecase/catatbareng` |
| Spec, plan, and handoff style | `usecase/event`: `docs/event/` |

## Gotchas specific to this project

- `layout` replaces the whole `/app` area; the admin pages under "Pengelolaan" keep the starter's look. Only one
  enabled client may set `layout` per area.
- `rt_members.role` and `users.role` must change in the same synchronous block; `owner` is unique (partial index).
- `complete_type` on a card is copied from its list when it enters the list; reports read the card, not the list.
- Checklist counts are cached on cards and checklists: every checklist write updates them in the same transaction.
- Deleting a comment deletes its replies, their cheers, and its attachments.
- Do not leak content over sockets: send `{ t, roomId, what }` events only to users who can see the room or item.
- Never call `ctx.write` inside a `write(...)` method (the alarm and `steps` take the lock per step).
- Phone widths matter from phase 0: every member action must work without drag and drop.
- React components go under `app/` or `admin/` of the plugin: the starter's Tailwind sources scan only those folders
  (and `routes/app`, `routes/admin`). A bundle entry outside them (`gabung.tsx`) only imports from `app/`.
- In zsh scripts, never name a variable `path` (it is tied to `PATH`).
- Tailwind scans only `.tsx` under `app/` and `admin/`: class names in a `.ts` file are not generated (colors live in
  `app/styles.tsx`).
- The card sheet listens to Escape and ↑/↓ on `window`: ignore events whose default a popover, menu, or TipTap
  already prevented.
- Browser tests: dnd-kit needs pointer events (the CLI's `drag` sends HTML5 drag events); the toast's "Urungkan"
  lasts 8 seconds, so click it in the same script as the action.
