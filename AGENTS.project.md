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
