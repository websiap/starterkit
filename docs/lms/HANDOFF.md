# Handoff: LMS (`usecase/lms`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/lms/SPEC.md`, `docs/lms/PLAN.md`. Updated 2026-12-30 (after `lms/v0.3.2`).

## Where things stand

- Branch `usecase/lms` (worktree `../websiap-starterkit-lms`), pushed to origin. Latest release `lms/v0.3.2`. `lms/v0.2.3` (the brand's logo in the
  header of LMS's public pages; `lms/v0.2.2` added the brand's icon tags there; `lms/v0.2.1` put "Logo & aplikasi" under "Sistem" in the admin sidebar): the starter's `brand` plugin (logo, icon, installable app; `docs/brand/`) merged from `main`. No GitHub Release, no
  deploy by us. The deleted tag `lms/v0.1.0` may still have a build in the
  installer's R2 bucket `installer-releases` under `lms/0.1.0/` (remove it only on the user's request).
- The user installed `lms/v0.1.1` at `https://zad-member.bukubagus.workers.dev`, set up the admin, and ran the import.
- PLAN phase 6 done after that release: bulk YouTube durations, admin sidebar groups, admin MCP tools, and the starter's
  new `mcp.access` setting (merged from `main`), released as `lms/v0.1.2` and deployed by the user. `lms/v0.1.3` reads YouTube durations
  in the browser (fixes a 502 on production); not deployed yet.
- LMS's own public pages (`site/Document.tsx`) render `BrandHead` (favicon, manifest, theme colors) since `lms/v0.2.2`,
  and their header shows the uploaded logo (light one; these pages have no dark theme) instead of the site name:
  released in `lms/v0.2.3` (not checked in a browser yet: logo height 36px, max 60vw). Brand task 7 (`docs/brand/PLAN.md`) is done on this branch.
- `lms/v0.3.1` is a merge of the starter on top of `lms/v0.3.0`.
- `lms/v0.3.0` (not deployed by us): auto-next on the lesson page: watching to the end marks the lesson complete for an
  enrolled member; the switch "Putar otomatis pelajaran berikutnya" (per device, off by default) counts down 5 s and
  opens the next lesson, which starts playing. Code: `site/AutoNext.tsx`, `youtube.ts` (moved from `admin/`). Checked in
  headless Chromium with autoplay allowed by flag; a normal browser may block the next video's sound/start.
- `lms/v0.3.2` (latest release, tag on `0aafa0ab4e`, installer build passed; not deployed by us): course and lesson
  addresses with a trailing slash answered 404 on production; they now redirect (301) to the address without it
  (`routes/public/[...path].tsx`). It also carries the starter's changes since `lms/v0.3.1` (mail plugin, MCP access,
  login lockout, UI).
- After `lms/v0.3.2`, not released: the starter up to its pull request #42 (new admin accounts and admin passwords ask
  for the acting admin's own password, setting `auth.confirmAdminChanges`) is merged and on origin. `scripts/lms-import.mjs`
  now sends that password (`LMS_ADMIN_PASSWORD`) for a new admin and makes admins first; committed locally, not pushed.
  Checked with a made-up old database against a dev server with its own state, with the right and a wrong password. No
  other code of this project creates or changes accounts. A release needs `src/project/release-notes.md` (not there yet).
- **Next** (each needs the user's request): the user backs up and updates `member.zaduna.id` to `lms/v0.3.2` through the
  installer, then check there that `/courses/tajwid-santri/` redirects, and login, admin, and the player; check the header logo on desktop and phone after the update; the user fills the
  durations of "Sebait Doa…" (39 of 41 empty) with "Ambil durasi YouTube"; in
  /admin/settings turn on "Pendaftaran publik", set the site name "Zaduna Member", "URL situs"
  (`https://member.zaduna.id`), and under "Akses MCP" set "Yang boleh memakai MCP" to "Hanya admin"; check pages and
  accounts with the user; hand out the temporary passwords; move the route `member.zaduna.id/*`.

## Good to know

- Reference app: `~/Projects/ahwal-course`. A copy of the production database is `~/Projects/ahwal-course/zadunamember.db`
  (gitignored there). It holds personal data: never copy it into this repository, never print usernames or hashes in
  logs or docs. Course and lesson slugs are public URLs and fine to query.
- Import run (done on production; it refuses a second run): `bun scripts/lms-import.mjs --db <old.db> --url <origin>
  --out <file outside the repo>` with `LMS_ADMIN_USERNAME`/`LMS_ADMIN_PASSWORD` in the environment (read them with
  `read -rsp` so the password stays off screen and out of history); `--dry-run` sends nothing and needs no credentials.
- Local dev data holds the imported courses and 7 imported accounts with real usernames (local only), besides `admin`.
  The bulk-duration trial filled the durations of "Sebait Doa Untuk Orang-Orang Tercinta" locally.
- Do not override starter setting defaults that the shared tests rely on (`auth.publicSignup`, `mcp.access`): they fail.
- Port 8787 on this machine is taken by another program; run dev on another port (`bun run dev -- --port 5199`).
- The dev server's Tailwind does not see React files created after it started (their classes are missing): restart
  `bun run dev` after adding pages.
- Browser checks: Playwright is not a project dependency. A throwaway script with `playwright` installed outside the
  repository, pointed at `~/.cache/ms-playwright/chromium_headless_shell-1243/*/chrome-headless-shell`, works.
- Durable Object SQLite refuses long LIKE patterns ("pattern too complex"); compare with `substr` instead.
- YouTube durations are read in the admin's browser with the IFrame Player API (`youtube.ts`). The Worker
  route that read the watch page answered 502 on production (YouTube refuses Cloudflare's addresses) and is gone. The
  player's length is often 1 second longer than the watch page's (0:16 vs 0:15).
