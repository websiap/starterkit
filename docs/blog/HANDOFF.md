# Blog handoff

Updated: 2026-12-07
Branch: `usecase/blog` (worktree `../websiap-starterkit-blog`)

## Current state

- Every PLAN step (Phases 0–6) is built and ticked; see [PLAN.md](PLAN.md) and its Log for what each step decided.
- `usecase/blog` is pushed, and the first release is tagged `blog/v0.1.0` (the Release workflow builds its zip). No
  GitHub Release was published and no Worker deployed.
- After the PLAN: the admin sidebar is grouped ("Konten": dashboard and the blog's pages; "Situs": the starter's pages,
  regrouped in `src/project/config.ts`); the dashboard is `/admin` (admins land there through `src/project/filters.ts`,
  and an admin opening `/app` is sent on by the plugin's `session` hook; `/app` is a no-access note for other
  accounts); a "Lihat situs" link sits in the top bar of every admin page (`app/ViewSite.tsx`).
- `bun run check`, `bun run test` (577 passed, 26 skipped), and `bun run init-project --check` pass. The local release
  build passes (`release/blog-0.1.0.zip`, git-ignored).

## Resume here

Nothing is left in the PLAN. What waits on the user:

1. Next release: a new tag `blog/v<version>` only when asked (AGENTS.md, "Releasing a project branch").
2. Optional manual check of the MCP tools with the MCP Inspector (README, "MCP (AI apps)"): sign in as an admin, write,
   publish, and upload an image with a ticket. Not run: the OAuth sign-in needs a person at the browser. The tools are
   tested through the starter's registry.

## Open questions

None.

## Useful context

- Layout of the code: `src/features/blog/` (posts, categories, tags in `server.ts`; `media/`; `pages/`; `agent.ts`
  for MCP tickets and appearance; `tools.ts`; `public/` views; `admin/` SPA pages), `src/project/public.tsx` (public
  header, sidebar, footer, 404) and `src/project/blog.css` (presets; accent values and contrast in the PLAN Log).
- Reserved page slugs come from the file routes (`src/features/blog/pages/routes.ts`): a new public route file
  reserves its first segment automatically.
- Search is kept by SQL triggers on `blog_posts` (`blog_0004_search`), not by write methods.
- Agent uploads: `POST /api/blog-upload` with a Bearer ticket (the plugin's `serverApi` prefix). Upload URLs and the
  origin in `blog.settingsGet` come from `mcp.baseUrl`.
- Local dev: `bun run dev` at http://localhost:5173, account `admin` / `Password123!@#`. Local data holds test posts,
  a page "Tentang", one image, and appearance settings changed by the browser check (sidebar, gelap, ungu, mono); reset
  them on `/admin/settings` if wanted.
- Browser checks used Playwright (`playwright-core`) with the Chromium in `~/.cache/ms-playwright/`; scripts were in
  the session scratchpad, not in the repository.
