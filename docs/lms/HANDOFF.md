# Handoff: LMS (`usecase/lms`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/lms/SPEC.md`, `docs/lms/PLAN.md`. Updated 2026-12-30 (preparing `lms/v0.3.3`).

## Where things stand

- Branch `usecase/lms` (worktree `../websiap-starterkit-lms`). Push URL is switched off (`file:///push-dimatikan/...`) in this checkout; do not push or tag without permission.
- Latest release tag: `lms/v0.3.2` (`0aafa0ab4e`). No GitHub Release or deploy by us. The deleted tag `lms/v0.1.0` may still have a build in the installer's R2 bucket `installer-releases` under `lms/0.1.0/` (remove it only on the user's request).
- **Prepared locally, not pushed or tagged (`0.3.3`):**
  - Merged latest starter `main` (`38c03d5139`).
  - Added `src/features/lms/upgrade.test.ts` covering the upgrade from `lms/v0.3.2` to `0.3.3` (`auth_0006_verified_emails`, `auth_0007_google_waiting`, `mcp_0004_token_names`).
  - Added `src/project/release-notes.md` with section `## 0.3.3`.
  - Own commit since `0.3.2`: `a838ba179` (`scripts/lms-import.mjs` sends `LMS_ADMIN_PASSWORD` for new admin accounts and creates admins first).
  - `src/project/installer.json` (`title`, `description`) checked and unchanged.
  - Full checks passed locally; package built and inspected from the last commit, then `0.3.3` build files removed from `release/`.
- **Next** (each needs the user's request):
  - Review and tag `lms/v0.3.3` on the exact pushed commit after the user approves the release notes.
  - User backs up and updates `member.zaduna.id` through the installer (note: `0.3.3` adds 3 database migrations and cannot revert to `0.3.2`).
  - After update, verify `/courses/tajwid-santri/` redirect, header logo on desktop/phone, login, admin, and player; fill missing durations on "Sebait Doa…" (39 of 41 empty) with "Ambil durasi YouTube"; review settings (`auth.publicSignup`, site name "Zaduna Member", `https://member.zaduna.id`, `mcp.access` = admin only), accounts, temporary passwords, and route `member.zaduna.id/*`.

## What exists

- Earlier releases: `lms/v0.1.1` (initial import), `lms/v0.1.2` (bulk YouTube durations, sidebar groups, admin MCP tools), `lms/v0.1.3` (browser YouTube duration reader), `lms/v0.2.1`–`lms/v0.2.3` (`brand` plugin, icon tags, header logo on public pages), `lms/v0.3.0` (auto-next & completion on video end), `lms/v0.3.1` (starter sync), `lms/v0.3.2` (301 redirect for trailing slashes on course/lesson paths).

## Good to know

- Reference app: `~/Projects/ahwal-course`. A copy of the production database is `~/Projects/ahwal-course/zadunamember.db` (gitignored there). It holds personal data: never copy it into this repository or print usernames/hashes.
- Import run (done on production; refuses a second run): `bun scripts/lms-import.mjs --db <old.db> --url <origin> --out <file outside the repo>` with `LMS_ADMIN_USERNAME`/`LMS_ADMIN_PASSWORD` in the environment (`--dry-run` sends nothing).
- Local dev data holds imported courses and 7 imported accounts besides `admin` (local only). Do not reset `.wrangler/state`.
- Do not override starter setting defaults that shared tests rely on (`auth.publicSignup`, `mcp.access`).
- Port 8787 is taken on this machine; run dev on another port (`bun run dev -- --port 5199`).
- Restart `bun run dev` after adding new React files so Tailwind scans them.
- Durable Object SQLite refuses long `LIKE` patterns; compare with `substr` instead.
- YouTube durations are read in the admin's browser via the IFrame Player API (`src/features/lms/youtube.ts`); Worker fetches get 502 from YouTube.
- Playwright is not a project dependency; a throwaway script outside the repo pointed at `~/.cache/ms-playwright/chromium_headless_shell-1243/*/chrome-headless-shell` works.
