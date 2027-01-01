# Blog handoff

Updated: 2027-01-01
Branch: `usecase/blog` (worktree `../websiap-starterkit-blog`)

## Current state

- Every PLAN step (Phases 0–6) is built and ticked; see [PLAN.md](PLAN.md) and its Log for what each step decided.
- Latest remote tag is `blog/v0.1.1`. No GitHub Release was published and no Worker deployed.
- Prepared version `0.1.2` as local commits (not pushed, not tagged):
  - Enabled `DataTable` `mobileCards` in `src/features/blog/admin/PostList.tsx` with a custom card that wraps title and slug and shows state, publish date, category, and actions at once on screens below `sm` (desktop table unchanged).
  - Added mobile card lists (`sm:hidden`) beside the unchanged desktop tables (`hidden sm:block`) in `src/features/blog/admin/PageList.tsx` and `src/features/blog/admin/Topics.tsx` (Categories and Tags).
  - Wrapped the `BodyField` toolbar (`src/features/blog/admin/BodyField.tsx`) so `/admin/posts/new`, `/admin/posts/:id/edit`, and `/admin/pages/new` no longer overflow at 360 px.
  - Added `## 0.1.2` notes to `src/project/release-notes.md` (496 characters, plain Indonesian). No new migrations since `blog/v0.1.1`.
  - Merged latest starter updates through `0c7c0a8823` (touch target sizing, higher-contrast borders, `DataTable` mobile cards, `NativeSelect`, `FileUpload`, `StatusBadge`, 404 active nav fix, Backup phone table layout, year-long `/assets/*` caching).

## Resume here

1. Push the local `0.1.2` commits to `origin/usecase/blog` and tag `blog/v0.1.2` only when the user asks (AGENTS.md, "Releasing a project").
2. Optional manual check of the MCP tools with the MCP Inspector (README, "MCP (AI apps)"): sign in as an admin, write, publish, and upload an image with a ticket.

## Open questions

None.

## Useful context

- Layout of the code: `src/features/blog/` (posts, categories, tags in `server.ts`; `media/`; `pages/`; `agent.ts` for MCP tickets and appearance; `tools.ts`; `public/` views; `admin/` SPA pages; `upgrade.test.ts`), `src/project/public.tsx` (public header, sidebar, footer, 404), and `src/project/blog.css` (presets; accent values and contrast in the PLAN Log).
- Reserved page slugs come from the file routes (`src/features/blog/pages/routes.ts`): a new public route file reserves its first segment automatically.
- Search is kept by SQL triggers on `blog_posts` (`blog_0004_search`), not by write methods.
- Agent uploads: `POST /api/blog-upload` with a Bearer ticket (the plugin's `serverApi` prefix). Upload URLs and the origin in `blog.settingsGet` come from `mcp.baseUrl`.
- Hidden setting: `auth.publicSignup` is hidden and locked at `false` in `src/project/settings.overrides.ts`.
- Mail plugin (`mail`): its `Email (SMTP)` section is visible in Pengaturan; the blog does not send automatic emails yet.
- `PostList.tsx` sorts by `-updated_at` by default while only `title` and `published_at` are marked sortable; on phones `DataTable`'s sort select intentionally displays the disabled `Urutkan…` placeholder until a sortable column is chosen.
- Local dev: `bun run dev` at http://localhost:5173, account `admin` / `Password123!@#`. Do not reset `.wrangler/state` unless asked.
