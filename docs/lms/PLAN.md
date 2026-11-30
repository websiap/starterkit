# LMS implementation plan

Status: phases 0–4 and the local part of phase 5 done; released as `lms/v0.1.1` (2026-11-30). Left: install and cutover, by the user.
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
- [x] `src/project/config.ts`: `disabled: ['notes']` (`home` goes off in phase 2, when `/`, `/app`, `/admin` are served
      by `lms`). No settings override: public signup is turned on by the admin after `/setup` (phase 5).
- [x] Plugin skeleton: `plugin.ts` with migration `lms_0001_core` (SPEC §3), `settings.ts` (SPEC §5), schema test.
      `contract.ts` and `client.ts` come with the phases that give them content.
- [x] `AGENTS.project.md`, `HANDOFF.md`.

### 1. Courses and curriculum (server)

- [x] `server.ts`: courses CRUD (slug unique), topics and lessons CRUD, reorder (whole list, positions rewritten in one
      write), batch create for paste import, delete cascades.
- [x] Admin API routes under `routes/api/admin/lms/`, YouTube duration route (fetch from the Worker, admin only).
- [x] Tests: slug conflicts, reorder, cascade, drafts hidden from non-admins (`curriculum.test.ts`).

### 2. Public pages

- [x] Disable `home`; `lms` serves `/`, `/app` (a placeholder until phase 3) and `/admin` (the dashboard of phase 4).
- [x] `/` catalog, `/courses/:slug`, `/courses/:slug/lessons/:lesson` (SSR, meta, Open Graph, JSON-LD), 404 for drafts.
- [x] `/sitemap.xml`, `/robots.txt`, analytics tags from settings (in the plugin's own document, `site/Document.tsx`).

### 3. Enrollment, progress, notes

- [x] Enroll / unenroll, toggle completion (enrolled only), progress, note (save per lesson).
- [x] Player client island: complete button, progress bar, note box, resume link.
- [x] `/app` "Kursus saya".
- [x] Tests: completion without enrollment refused, another user's data unreachable, deleting a user removes rows
      (`members.test.ts`).

### 4. Admin UI

- [x] `/admin` dashboard counts (done in phase 2).
- [x] `/admin/courses` list and form; curriculum editor with drag reorder (and Naik/Turun in each row's menu), lesson
      sheet, paste import from a spreadsheet (the starter's `PasteImport`, grouped by `groupImport` with tests), duration
      fetch.
- [x] Settings page sections for SEO and analytics (the `lms-seo` section of `settings.ts`; no page of our own).

### 5. Import and cutover

- [x] `POST /api/admin/lms/import` (one write, refuses when courses exist) and `scripts/lms-import.mjs` (SPEC §6).
- [x] Try it on local data from the copy of the production database.
- [x] Release `lms/v0.1.0` for the web installer (`src/project/installer.json`); the user installs it.
- [x] Generic app name "Kursus" (config and installer title), released as `lms/v0.1.1`.
- [x] Install through the web installer (the user, at `zad-member.bukubagus.workers.dev`), `/setup`, run the import.
- [ ] Turn on "Pendaftaran publik", set the site name "Zaduna Member" and "URL situs", check pages and accounts with the
      user, hand out temporary passwords, then move the route `member.zaduna.id/*` (user's request).

### 6. Admin tools after cutover

- [x] Bulk YouTube durations per course (`PUT /api/admin/lms/courses/:id/durations`, dialog in the curriculum editor).
- [x] Admin sidebar groups ("Pembelajaran", "Sistem") through `nav.group`.
- [x] MCP tools for admins (`src/features/lms/tools.ts`): read, manage and delete courses, topics and lessons.
- [x] MCP for admins only: `mcp.access` setting made on `main` (members' grants paused, menu hidden), synced here.
- [x] Release `lms/v0.1.2` (Release workflow green).
- [ ] The user updates through the installer; in /admin/settings set "Yang boleh memakai MCP" to "Hanya admin".

## Log

- 2026-11-30: reference app and production data studied; decisions recorded in SPEC §2; branch created.
- 2026-11-30: phase 0. Overriding the `auth.publicSignup` default breaks the starter's shared tests (they assume it
  off), and no other branch does it, so it is an admin step at cutover instead. One production lesson slug starts with a
  hyphen (`-syarthiyah-bersama-`), so the slug CHECK allows `[a-z0-9-]` in any position. A lesson's `(topic_id,
  course_id)` references the topic, so a lesson cannot sit in another course's topic.
- 2026-11-30: phase 1. One order endpoint (`PUT .../courses/:id/order`) takes the whole curriculum (topics and their
  lessons), so a move across topics and a reorder are the same write; an order that does not name exactly the course's
  topics and lessons answers 409. Curriculum writes answer the whole curriculum. Imported rows join the topic of the
  same title. An empty lesson slug is made from the title and numbered (`-2`) when taken; an explicit one must be free.
  The spreadsheet parser became `groupImport` in phase 4.
- 2026-11-30: phase 2. The public pages render their own document (`site/Document.tsx`, like `usecase/event`): the
  starter's renderer owns `<title>`, and a page needs its own title, description, canonical and JSON-LD. Analytics tags
  live there too, so `src/project/head.tsx` is not needed. Personal state (enrollment, progress) comes from the island,
  so the HTML is the same for every visitor; only a miss on published content checks whether an admin is previewing a
  draft. Durable Object SQLite refuses long LIKE patterns ("pattern too complex"): numbering a long lesson slug failed
  until `freeLessonSlug` compared with `substr` instead.
- 2026-11-30: phase 3. Member API under `/api/lms/` (session required). Leaving a course removes its completions and
  keeps the member's notes, which show again on re-joining. Only published courses can be joined. `/courses/:slug/lessons`
  sends an enrolled member to the first lesson not completed. The island sends every write as JSON (an empty `{}` when
  there is nothing to send): the API refuses a POST without `Content-Type: application/json`.
- 2026-11-30: phase 4. Paste import uses the starter's `PasteImport` (paste, map columns, preview, save) instead of a
  port of the reference app's dialog; `groupImport` checks and groups the mapped rows. Reorder sends the whole order
  after each drop or Naik/Turun; the server's answer replaces the curriculum shown.
- 2026-11-30: phase 5 (local part). The import script is `.mjs` (like `recover-admin.mjs`): `bun:sqlite` has no types
  in the project's typecheck. It validates the bundle with `parseBundle` before sending anything. Trial on local dev
  data: 5 courses, 25 topics, 281 lessons, 11 enrollments, 36 completions, 0 notes, 7 accounts (2 admins, 5
  members), 190 KB in one request; every imported member is held at the password change, then sees their progress.
  The catalog falls back to the first video's thumbnail when a course has no image (one live course has none).
- 2026-11-30: released `lms/v0.1.0` (Release and CI workflows green). The user installs it through the web installer.
- 2026-11-30: app name made generic ("Kursus"); the deployment sets "Zaduna Member" as its site name. Released `lms/v0.1.1`.
- 2026-11-30: imported into the deployed Worker. Phase 6: the bulk duration dialog reads each video through the
  existing per-video route (one Worker request per video keeps each under the subrequest limit; 3 at a time), then
  saves the changed ones in one write; local trial filled 41 of 41. MCP tools follow `usecase/cms` (`access: 'admin'`,
  partial updates merged over the stored record and checked with the routes' parsers). Keeping MCP to admins needed a
  starter setting, made on `main` (`mcp.access`), not a project override: shared MCP tests connect members.
- 2026-11-30: released `lms/v0.1.2`; the user updated. Reading durations from the Worker answered 502 on production
  (YouTube refuses fetches from Cloudflare). Durations are now read in the admin's browser through the YouTube IFrame
  Player API (no key); the Worker route and the watch-page parser are removed. Local trial: 41 of 41. Released
  `lms/v0.1.3`.
- 2026-11-30: merged `main` with the starter's `brand` plugin (logo, icon, manifest, "Pasang aplikasi"); its admin page
  and the SPA screens work as on `main`, LMS's own public pages wait for brand task 7. Released `lms/v0.2.0`, with
  `donations/v0.2.0` and `ruangtim/v0.2.0`.
- 2026-11-30: `/admin/brand` sat alone under "Menu" (the project groups starter pages by path in `nav.group`); moved
  under "Sistem". Released `lms/v0.2.1`. After a sync, check the sidebar for new starter pages.
- 2026-11-30: the public pages (`site/Document.tsx`) built their own `<head>` without `BrandHead`, so production showed
  the starter's `favicon.ico` there. They now render `BrandHead` (icon, manifest, theme colors). Released `lms/v0.2.2`.
  The logo in their header (`brandOf`) is still to do (brand task 7).
- 2026-11-30: the public header shows the uploaded logo (`brandOf`, light logo) instead of the site name; brand task 7
  done. Released `lms/v0.2.3`.
