# Handoff: Ruang Tim (`usecase/ruangtim`)

Notes for the next session. Read with `AGENTS.md`, `AGENTS.project.md`, `docs/ruangtim/SPEC.md`, and
`docs/ruangtim/PLAN.md` (checklist, phase by phase). Written 2026-11-18, before any code.

## Where things stand

- **Only documents exist.** `docs/ruangtim/SPEC.md`, `docs/ruangtim/PLAN.md`, this file, and `AGENTS.project.md`.
  They are committed on `usecase/ruangtim` (not pushed). The user asks for commits and pushes explicitly.
- The branch `usecase/ruangtim` was created from `main` at `f6bbf95` in its own **worktree**:
  `/Users/fadlee/Projects/fullstack-hono-react-cf-ruangtim`. The main checkout
  (`/Users/fadlee/Projects/fullstack-hono-react-cf`) is on `usecase/event` with the user's uncommitted work: never
  touch it from this branch, and never use a bare `git stash` (the stash is shared between worktrees).
- `bun install` has not been run in the worktree. `bun run init-project` has not been run (it is the first item of
  phase 0).
- **Next**: phase 0 in PLAN.md, after the user confirms the open questions below that block it (the product name,
  because `init-project` fixes the Worker and class names before the first deploy).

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

1. Product name and Worker name. Needed before phase 0 (`bun run init-project <worker> --app-name "<name>"`).
2. Should Administrators be able to read direct messages (compliance)? The spec says no.
3. Phase 5 email provider: Cloudflare Email Sending (preferred) or an external API.
4. Upload limit: 25 MB proposed.
5. R2 must be enabled on the user's Cloudflare account before the first deploy (as for `usecase/event`).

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

## Starting phase 0 (suggested order)

1. Confirm the open questions 1, 4, and 5 with the user.
2. In the worktree: `bun install`, then `bun run init-project <worker> --app-name "<name>"`, then
   `bun run init-project --check`.
3. `src/project/config.ts`, `settings.overrides.ts`, `env.d.ts`, `testing.ts`; R2 binding in `wrangler.jsonc`.
4. The plugin skeleton: `plugin.ts` with migration `ruangtim_0001_accounts`, `contract.ts`, `access.ts` with unit
   tests for the whole permission matrix first (everything later depends on it).
5. Members, invitations, `/gabung/<token>`, then the `/app` layout shell.
6. `bun run check` and `bun run test` after each step; tick PLAN.md; update this file at the end of the phase.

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
