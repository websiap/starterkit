# Handoff: LMS (`usecase/lms`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/lms/SPEC.md`, `docs/lms/PLAN.md`. Updated 2026-11-30.

## Where things stand

- Branch `usecase/lms` (worktree `../websiap-starterkit-lms`), one commit per phase, pushed to origin. Released as
  `lms/v0.1.1` for the web installer (`src/project/installer.json`, generic app name "Kursus"); no GitHub Release, no
  deploy by us. The tag `lms/v0.1.0` (named "Zaduna Member") was deleted; its build may still sit in the installer's
  R2 bucket `installer-releases` under `lms/0.1.0/` (remove it only on the user's request).
- PLAN phases 0–4 done, and phase 5 up to the local trial: the import endpoint and `scripts/lms-import.mjs` work on a
  copy of the production data.
- **Next** (each needs the user's request): the user installs `lms/v0.1.1` through the web installer; `/setup`; turn on
  "Pendaftaran publik"; set the site name "Zaduna Member" and "URL situs" (`https://member.zaduna.id`) in
  /admin/settings; run the import against the deployed Worker; check pages and accounts with the user; hand out the temporary passwords; move the route
  `member.zaduna.id/*`.

## Good to know

- Reference app: `~/Projects/ahwal-course`. A copy of the production database is `~/Projects/ahwal-course/zadunamember.db`
  (gitignored there). It holds personal data: never copy it into this repository, never print usernames or hashes in
  logs or docs. Course and lesson slugs are public URLs and fine to query.
- Import run: `LMS_ADMIN_USERNAME=… LMS_ADMIN_PASSWORD=… bun scripts/lms-import.mjs --db <old.db> --url <origin>
  --out <file outside the repo>`; `--dry-run` sends nothing. It refuses to run twice (a course exists).
- Local dev data of this worktree now holds the imported courses and 7 imported accounts with real usernames (local
  only), besides `admin`. Their temporary passwords were changed by the trial; reset local data if that is unwanted.
- Do not override starter setting defaults that the shared tests rely on (`auth.publicSignup`): they fail.
- Port 8787 on this machine is taken by another program; run dev on another port (`bun run dev -- --port 5199`).
- The dev server's Tailwind does not see React files created after it started (their classes are missing): restart
  `bun run dev` after adding pages.
- Browser checks: Playwright is not a project dependency. A throwaway script with `playwright` installed outside the
  repository, pointed at `~/.cache/ms-playwright/chromium_headless_shell-1243/*/chrome-headless-shell`, works.
- Durable Object SQLite refuses long LIKE patterns ("pattern too complex"); compare with `substr` instead.
