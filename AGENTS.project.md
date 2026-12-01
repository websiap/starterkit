# Project notes: lms

Video course site (LMS), remade on the starter from `ahwal-course` (`~/Projects/ahwal-course`), deployed as Zaduna
Member. One brand per deployment.

Read in this order: [docs/lms/HANDOFF.md](docs/lms/HANDOFF.md), this file, [docs/lms/SPEC.md](docs/lms/SPEC.md),
[docs/lms/PLAN.md](docs/lms/PLAN.md).

## Domain terms

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| course | Kursus | Has a unique slug; `draft` or `published`. Drafts are visible to admins only. |
| topic | Topik | Ordered section of a course. |
| lesson | Pelajaran | Ordered item of a topic: a YouTube video, optional markdown text, duration in seconds. Slug unique per course. |
| enrollment | Pendaftaran kursus | A member following a course. Needed to track completion and notes. |
| completion | Selesai | A lesson marked done by an enrolled member. |

## Rules specific to this project

- One plugin, `src/features/lms/`: RPC methods start with `lms`, migrations and tables with `lms_`.
- Lesson pages are public; progress and notes are per user and checked in `server.ts`.
- Text from admins or members is never rendered as raw HTML.
- The reference app is read for behaviour only; its production data never enters the repository.

## Where things are (`src/features/lms/`)

- `contract.ts` (types, parsers, slug and duration helpers, `groupImport`, `parseBundle`), `server.ts` (all SQL),
  `plugin.ts` (RPC), `http.ts` (route helpers), `markdown.ts`, `tools.ts` (admin MCP tools).
- YouTube durations are read in the admin's browser (`youtube.ts`, IFrame Player API): YouTube refuses fetches
  from the Worker, so there is no server route for them. The lesson page's island uses the same file to watch its
  embed (`site/AutoNext.tsx`): auto-next and completion when the video ends.
- API: `routes/api/admin/lms/` (courses, curriculum, import, durations, dashboard), `routes/api/lms/` (member:
  state, enrollment, completion, note, my-courses).
- Public pages: `routes/public/` with their own document `site/Document.tsx` (meta, JSON-LD, analytics) and the React
  island `site/main.tsx` (`CourseBox`, `LessonBox`). The HTML is the same for every visitor; personal state comes from
  the island.
- SPA: `admin/` (dashboard, course list, course editor, curriculum editor, lesson sheet, `order.ts`), `app/MyCourses.tsx`.
- `scripts/lms-import.mjs`: the one-time import from the old site.
