# LMS implementation plan

Status: draft, written 2026-11-30 after the decisions in SPEC §2. Implementation starts when the user asks.
Requirements: [SPEC.md](SPEC.md).

## Execution rules

- Work on `usecase/lms` in the worktree `../websiap-starterkit-lms`. Project code lives in `src/features/lms/` and
  `src/project/`; never edit a file from `main` except the shared files in AGENTS.md. A missing hook or filter is made on
  `main` first, then `bun run sync-main`.
- One plugin, `lms`: RPC methods start with `lms`, migrations with `lms_`, tables with `lms_`.
- Every write method in `write(...)`; ownership and enrollment checked in `server.ts`.
- Per phase: `bun run check`, `bun run test`, and a browser check (desktop and 360 px) with the local dev account.
- At the end of each session, rewrite `docs/lms/HANDOFF.md` in the same commit as the work.

## Phases

### 0. Project setup

- [x] Worktree, `bun run init-project lms --app-name "Zaduna Member"`.
- [ ] `src/project/config.ts`: `disabled: ['notes', 'home']`; settings override: `auth.publicSignup` on.
- [ ] Plugin skeleton: `plugin.ts`, `contract.ts`, `settings.ts`, `client.ts`, migration `lms_0001_core` (SPEC §3).
- [ ] `AGENTS.project.md`, `HANDOFF.md`.

### 1. Courses and curriculum (server)

- [ ] `server.ts`: courses CRUD (slug unique), topics and lessons CRUD, reorder (whole list, positions rewritten in one
      write), batch create for paste import, delete cascades.
- [ ] Admin API routes under `routes/api/admin/lms/`, YouTube duration route (fetch from the Worker, admin only).
- [ ] Tests: slug conflicts, reorder, cascade, drafts hidden from non-admins.

### 2. Public pages

- [ ] `/` catalog, `/courses/:slug`, `/courses/:slug/lessons/:lesson` (SSR, meta, Open Graph, JSON-LD), 404 for drafts.
- [ ] `/sitemap.xml`, `/robots.txt`, analytics tags from settings in `src/project/head.tsx`.

### 3. Enrollment, progress, notes

- [ ] Enroll / unenroll, toggle completion (enrolled only), progress, note (save per lesson).
- [ ] Player client island: complete button, progress bar, note box, resume link.
- [ ] `/app` "Kursus saya".
- [ ] Tests: completion without enrollment refused, another user's data unreachable, deleting a user removes rows.

### 4. Admin UI

- [ ] `/admin` dashboard counts; `/admin/courses` list and form; curriculum editor with drag reorder, lesson sheet,
      paste import from a spreadsheet (parser ported as a pure function with tests), duration fetch.
- [ ] Settings page sections for SEO and analytics.

### 5. Import and cutover

- [ ] `POST /api/admin/lms/import` (one write, refuses when courses exist) and `scripts/lms-import.ts` (SPEC §6).
- [ ] Try it on local data from the copy of the production database.
- [ ] Deploy to `lms.<account>.workers.dev` (needs the user's request), `/setup`, run the import, check pages and
      accounts with the user, then move the route `member.zaduna.id/*` (user's request).

## Log

- 2026-11-30: reference app and production data studied; decisions recorded in SPEC §2; branch created.
