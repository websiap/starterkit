# Handoff: LMS (`usecase/lms`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/lms/SPEC.md`, `docs/lms/PLAN.md`. Updated 2026-11-30.

## Where things stand

- Branch `usecase/lms` (worktree `../websiap-starterkit-lms`), committed locally, **not pushed** (the user asked to push
  later; the branch does not exist on origin yet).
- PLAN phases 0–4 done: plugin `src/features/lms/` (migration, settings, contract, server, admin API under
  `/api/admin/lms/`, member API under `/api/lms/`, public pages with the React island, sitemap, robots, admin
  dashboard, course list and editor with the curriculum editor, "Kursus saya", tests). `home` and `notes` are off.
- **Next**: PLAN phase 5 (import endpoint and script, trial on local data; deploy and cutover need the user's request).

## Good to know

- Reference app: `~/Projects/ahwal-course`. A copy of the production database is `~/Projects/ahwal-course/zadunamember.db`
  (gitignored there). It holds personal data: never copy it into this repository, never print usernames or hashes in
  logs or docs. Course and lesson slugs are public URLs and fine to query.
- Only 7 accounts are imported (2 admins, 5 members with enrollments); none needs a username change.
- Do not override starter setting defaults that the shared tests rely on (`auth.publicSignup`): they fail.
- Port 8787 on this machine is taken by another program; run dev on another port (`bun run dev -- --port 5199`).
  Local data of this worktree has the dev account `admin` and sample courses.
- The dev server's Tailwind does not see React files created after it started (their classes are missing): restart
  `bun run dev` after adding pages.
- Browser checks: Playwright is not a project dependency. A throwaway script with `playwright` installed outside the
  repository, pointed at `~/.cache/ms-playwright/chromium_headless_shell-1243/*/chrome-headless-shell`, works.
