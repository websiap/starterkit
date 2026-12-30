# LMS (`usecase/lms`): specification

A remake on the starter of `ahwal-course` (SvelteKit + Drizzle + Turso, at `~/Projects/ahwal-course`), the video course
site deployed as Zaduna Member (`member.zaduna.id`). One brand per deployment: branding is set in the admin settings; a
second brand is a second Worker deployed from this branch.

The reference app is read for behaviour only. Its UI, routes and data model are the starting point, not a contract:
this document wins where they differ.

## 1. What the production data tells us (read 2026-11-30 from a copy, `zadunamember.db`)

- 33 users (2 admin), 6 courses (5 published, `test` draft), 34 topics, 342 lessons, 11 enrollments by 6 users,
  36 completed lessons, 0 notes, 7 site settings (name, description, URL set; GA/GTM empty).
- Every lesson is a YouTube video (`youtu.be/...`, 331 of 342; 11 without a video). `content` is empty in every lesson
  and `description` empty in every course. Durations are set on 280 lessons.
- Never used (all defaults): pricing model, difficulty, certificate, max students, schedule, categories, tags, author,
  exercise files, preview flags, course visibility. **Not carried over.**
- Course images: YouTube thumbnails, one external URL, one 145 KB `data:` URI, two empty. Kept as a URL field (a
  `data:` URI is accepted on import).

## 2. Decisions (user, 2026-11-30)

- Branch `usecase/lms`, Worker `lms`, Durable Object class `LmsDb`, app name "Kursus" (generic; a deployment sets its own name in `site.title`, e.g. "Zaduna Member").
- One brand now.
- Passwords are not carried over. Only accounts that matter are imported: the 2 admins and the users with an
  enrollment (5 members). They get temporary passwords and must change them at first login. Others register again
  (public signup on).
- Course `test` and its 61 lessons are dropped. Sessions are not carried over.
- Cutover: deploy to `*.workers.dev`, import, check, then move the `member.zaduna.id` route to the new Worker. The old
  Worker stays as a fallback until the user removes it.

## 3. Data (plugin `lms`, tables `lms_*`)

| Table | Columns |
|---|---|
| `lms_courses` | `id` INTEGER PK, `slug` UNIQUE, `title`, `description` (plain text / markdown), `image_url`, `status` `draft`/`published`, `created_at`, `updated_at` |
| `lms_topics` | `id`, `course_id` → courses ON DELETE CASCADE, `title`, `position`; UNIQUE (`course_id`, `position`) |
| `lms_lessons` | `id`, `course_id`, `topic_id` → topics CASCADE, `slug` (UNIQUE per course), `title`, `content` (markdown), `video_url`, `duration_seconds`, `position`; UNIQUE (`topic_id`, `position`) |
| `lms_enrollments` | `user_id` → users CASCADE, `course_id` → courses CASCADE, `enrolled_at`; PK (`user_id`, `course_id`) |
| `lms_completions` | `user_id`, `lesson_id` → lessons CASCADE, `completed_at`; PK (`user_id`, `lesson_id`); requires the enrollment |
| `lms_notes` | `user_id`, `lesson_id`, `note`, `updated_at`; PK (`user_id`, `lesson_id`) |

Slugs keep their old values so `/courses/<slug>/lessons/<slug>` URLs survive the cutover. Duration is one integer
(seconds) instead of three columns. Text from users is rendered as text or sanitized markdown, never raw HTML.

## 4. Pages and access

| Path | Kind | Who | What |
|---|---|---|---|
| `/` | public SSR | anyone | Catalog of published courses (replaces the starter `home` page) |
| `/courses/:slug` | public SSR | anyone | Course detail: curriculum, lesson count, total duration, enroll button |
| `/courses/:slug/lessons/:lesson` | public SSR + client island | anyone | Player: YouTube embed, curriculum sidebar, next/previous. Signed-in and enrolled: mark complete, progress, note. Watching to the end marks the lesson complete (enrolled members). A switch ("Putar otomatis pelajaran berikutnya", per device in `localStorage`, off by default) counts down 5 s over the player when the video ends, then opens the next lesson with `?autoplay=1` so it starts (browsers may block that) |
| `/courses/:slug/lessons` | redirect | anyone | First lesson (or resume point when enrolled) |
| `/courses/…/` (trailing slash) | redirect (301) | anyone | The same address without the slash, query kept: links shared from the old site have one |
| `/sitemap.xml`, `/robots.txt` | public | anyone | Published courses and lessons |
| `/app` | SPA | member | "Kursus saya": enrolled courses with progress, continue link |
| `/admin` | SPA | admin | Dashboard: counts (courses, lessons, members, enrollments) |
| `/admin/courses`, `/admin/courses/:id` | SPA | admin | Course list/form; curriculum editor (topics, lessons, reorder, spreadsheet paste import, YouTube duration fetch) |
| `/admin/users`, `/admin/settings` | starter | admin | Accounts, settings (site, SEO, analytics) |

Drafts answer 404 to everyone except admins. Lessons stay public (the videos are public on YouTube); enrollment is
what tracks progress and notes, as in the reference app.

## 5. Settings (`src/features/lms/settings.ts`)

`lms.siteDescription`, `lms.siteUrl` (canonical and sitemap base; empty = request origin), `lms.ogImage`,
`lms.gaId`, `lms.gtmId` (public, validated formats). Site name is the starter's `site.title` (override default in
`src/project/settings.overrides.ts`). Public signup keeps the starter default (off); the admin turns it on after `/setup` at cutover.

## 6. Import (one time)

`scripts/lms-import.mjs` (usage in its header) reads the old SQLite file (path given on the command line; never committed) and talks to the deployed
Worker as an admin:

1. Creates the second admin and the 5 members through the starter's `/api/admin/users` (temporary password generated
   by the script, `must_change_password`), and writes `username,password` to a file outside the repository
   (mode 600) for the user to hand out. A new admin needs the acting admin's own password again
   (`auth.confirmAdminChanges`): the script sends the one it signed in with, and makes admins before members.
2. Sends courses, topics, lessons (without `test`), enrollments and completions to `POST /api/admin/lms/import`, which
   resolves users by username and inserts everything in one `write(...)`. It refuses to run when a course already
   exists.

The first admin is created through `/setup` before the script runs.
