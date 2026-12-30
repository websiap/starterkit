# Blog handoff

Updated: 2026-12-30
Branch: `usecase/blog` (worktree `../websiap-starterkit-blog`)

## Current state

- Every PLAN step (Phases 0–6) is built and ticked; see [PLAN.md](PLAN.md) and its Log for what each step decided.
- Latest remote tag is `blog/v0.1.0`. No GitHub Release was published and no Worker deployed.
- Prepared version `0.1.1` as local commits (not pushed, not tagged):
  - Merged latest starter updates through `cff28ee` (auth lockout fix, admin password confirmation and profile password attempt limit, MCP coding agents / install guide / named manual tokens, user display-name edit and role-first create dialog, Backup files note and technical details, locked hidden `auth.publicSignup`, Mail SMTP settings section, HEAD on fallback pages, table search/filter race fixes, mobile menu close, top-right toasts, self-hosted DM Sans, Indonesian network errors).
  - Added `src/features/blog/upgrade.test.ts` verifying upgrade from `blog/v0.1.0` across the 5 new migrations (`auth_0006_verified_emails`, `auth_0007_google_waiting`, `mail_0001_outbox`, `mcp_0003_native_clients`, `mcp_0004_token_names`) keeps every account, settings, blog, FTS search, and MCP grant row intact.
  - Added `src/project/release-notes.md` with plain Indonesian notes for `0.1.1` (1217 characters). `src/project/installer.json` title and description remain accurate and unchanged.
- `bun run check`, `bun run init-project --check`, and tests pass (`bun run test --maxWorkers=2`: 87 passed, 2 skipped files, 828 passed / 35 skipped tests in the full run before fixing `upgrade.test.ts`'s migration order expectation; `upgrade.test.ts` then passed 1/1).
- Local installer package check (`RELEASE_USECASE=blog RELEASE_VERSION=0.1.1 bun scripts/release.ts`) built cleanly and its `release.json` (`title`, `description`, `notes`) was verified; build output removed afterwards.

## Resume here

1. Push the local `0.1.1` commits to `origin/usecase/blog` and tag `blog/v0.1.1` only when the user asks (AGENTS.md, "Releasing a project").
2. Optional manual check of the MCP tools with the MCP Inspector (README, "MCP (AI apps)"): sign in as an admin, write, publish, and upload an image with a ticket. Not run: the OAuth sign-in needs a person at the browser. The tools are tested through the starter's registry.

## Open questions

None.

## Useful context

- Layout of the code: `src/features/blog/` (posts, categories, tags in `server.ts`; `media/`; `pages/`; `agent.ts` for MCP tickets and appearance; `tools.ts`; `public/` views; `admin/` SPA pages; `upgrade.test.ts`), `src/project/public.tsx` (public header, sidebar, footer, 404), and `src/project/blog.css` (presets; accent values and contrast in the PLAN Log).
- Reserved page slugs come from the file routes (`src/features/blog/pages/routes.ts`): a new public route file reserves its first segment automatically.
- Search is kept by SQL triggers on `blog_posts` (`blog_0004_search`), not by write methods.
- Agent uploads: `POST /api/blog-upload` with a Bearer ticket (the plugin's `serverApi` prefix). Upload URLs and the origin in `blog.settingsGet` come from `mcp.baseUrl`.
- Hidden setting: `auth.publicSignup` is hidden and locked at `false` in `src/project/settings.overrides.ts`.
- Mail plugin (`mail`): its `Email (SMTP)` section is visible in Pengaturan; the blog does not send automatic emails yet.
- Local dev: `bun run dev` at http://localhost:5173, account `admin` / `Password123!@#`. Do not reset `.wrangler/state` unless asked.
