# Handoff: Ruang Tim (`usecase/ruangtim`)

Notes for the next session. Read with `AGENTS.md`, `AGENTS.project.md`, `docs/ruangtim/SPEC.md`, and
`docs/ruangtim/PLAN.md` (checklist, phase by phase). Spec written 2026-11-18; phase 0 built the same day.

## Where things stand

- **Phase 0 is done** (PLAN.md): project names, accounts by email, roles, invitations, Anggota, the `/app` layout
  shell, and `access.ts` with the whole permission matrix. `bun run check`, `bun run test` (306 passed, 18 skipped:
  the starter's signup and users-API tests), `bun run init-project --check`, and `bun run build` pass.
- Confirmed by the user before phase 0: name "Ruang Tim", Worker `ruangtim` (class `RuangtimDb`), upload limit 25 MB.
  R2 on the user's Cloudflare account is still to be checked before the first deploy.
- The work is **not committed yet** on `usecase/ruangtim` (the user asks for commits and pushes explicitly). The
  branch lives in its own worktree, `/Users/fadlee/Projects/fullstack-hono-react-cf-ruangtim`. The main checkout
  (`/Users/fadlee/Projects/fullstack-hono-react-cf`) is on `usecase/event` with the user's uncommitted work: never
  touch it from this branch, and never use a bare `git stash` (the stash is shared between worktrees).
- Port 5173 is often taken by the `event` dev server; run this one with `bun run dev -- --port 5180 --strictPort`.
- **Next**: phase 1 (rooms and tasks).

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

## Starting phase 1 (suggested order)

1. Rooms: create (templates), settings, members with room roles (`rt_room_members.role`), archive; replace the
   placeholder tabs in `app/Room.tsx` with `RoomWorkspace` and real routes per feature.
2. Lists and cards (`ruangtim_0002_tasks`), positions (`positions.ts`, pure, with tests), the card sheet.
3. Files (R2 `FILES`, `upload` routes, the `ruangtim.maxUploadMb` setting).
4. Access tests per route for owner, manager, contributor, member, and a removed account.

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
