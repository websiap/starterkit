# Blog implementation plan

Behavior contract: [SPEC.md](SPEC.md). Domain model: [DOMAIN.md](DOMAIN.md). Resume work from [HANDOFF.md](HANDOFF.md).
Each phase ends with a working feature. Before each step, look for the piece on `main` and in the branches listed in
SPEC §7, and copy their tests.

## Phase 0: Set up the project branch

- [x] **0.1 Initialize the project.** Run `bun run init-project blog`. Add `src/project/config.ts` (app name "Blog",
  `areas: 'combined'`, `disabled: ['notes', 'home']`) and `src/project/settings.overrides.ts`
  (`'auth.publicSignup': { hidden: true }`). Add the R2 binding `MEDIA` to `wrangler.jsonc` and its type to
  `src/project/env.d.ts`. Add `src/project/installer.json` (Indonesian title "Blog" and description).
  `bun run init-project --check`, `bun run check`, and `bun run test` pass.

## Phase 1: Write and publish posts

- [x] **1.1 Posts, categories, and tags in the database.** Plugin `src/features/blog/` with migrations
  `blog_0001_posts` (posts, categories, tags, post_tags, indexes for the public queries), the contract (field rules,
  slugify, the visibility rule), `server.ts` (create, save with `updated_at` check, publish with an optional
  `published_at`, unpublish, delete; tags created on save; one transaction per write), and `plugin.ts`
  (`write`/`read` per method). Settings `blog.timeZone` and `blog.postsPerPage` in `settings.ts` (the rest in 4.1).
  Tests: field errors, slug conflict, stale write, draft visibility, future `published_at`, category and tag deletion.
- [x] **1.2 Markdown renderer.** `src/features/blog/markdown.ts` copied from `usecase/lms` with the SPEC §2 rules (no
  raw HTML, safe links, images only from `/media/<id>`, heading ids, an option for absolute URLs used by the feed).
  Tests for BLOG-05.
- [x] **1.3 Admin for posts, categories, and tags.** API under `routes/api/admin/` and pages under
  `src/features/blog/admin/` (Tailwind scans only `features/*/admin/**`). Post list with status (draft, scheduled,
  published) and filters, editor with preview (loaded on demand, as in `usecase/feedback`), `published_at` in
  `blog.timeZone`, unsaved-changes and slug-change warnings, categories and tags pages, and the dashboard.
- [x] **1.4 Public posts and preview.** `/`, `/p/:slug`, `/kategori/:slug`, `/tag/:slug` (404 without a visible post),
  `/arsip` (grouped in `blog.timeZone`), pagination, previous/next, reading time, the 404 for anything not visible, and
  `/pratinjau/:id` for admins (`private, no-store`, `noindex`). Bounded queries: one query per list page.

**Exit:** BLOG-01, BLOG-02, BLOG-03 (pages part), BLOG-05, BLOG-10, BLOG-11, and BLOG-12 pass. A browser check on the
dev server writes, previews, and publishes a post.

## Phase 2: Media

- [x] **2.1 Media library.** Migration `blog_0002_media` (media, content–media uses), upload (`upload = { maxSize }`),
  sniffing, alt text, list, usage, delete blocked when used; `/media/<id>` served only for visible use or an admin.
  Uses rewritten on every post save. Copied from `usecase/cms` `media/` with its tests and upload helpers.
- [x] **2.2 Media in the editor.** Browser downsizing before upload (longest side 1,600 px, WebP; GIF and AVIF as they
  are), cover picker, and the image button that inserts `![alt](/media/<id>)`.
- [x] **2.3 Recovery.** `docs/blog/RECOVERY.md` and the media check route, copied from `usecase/cms`.

**Exit:** BLOG-07 passes. The generated `wrangler.json` of a build lists the `MEDIA` bucket.

## Phase 3: Pages, search, feed, and SEO

- [x] **3.1 Pages.** Migration `blog_0003_pages`, admin list and editor, menu order, the public fallback
  `routes/public/[...path].tsx`, preview, and reserved segments computed from the file routes (copy `usecase/cms`
  `templates/routes.ts`). Tests for BLOG-08.
- [x] **3.2 Search.** Migration `blog_0004_search`: FTS5 over every post, kept in step by the write methods; `/cari`
  filters by visibility at query time. Tests for BLOG-09 and the search part of BLOG-03.
- [x] **3.3 Feed, sitemap, robots, page head.** `/feed.xml` (new; full body with absolute URLs), `/sitemap.xml` and
  `/robots.txt` (copy `usecase/donations`), meta and Open Graph tags, `BlogPosting` JSON-LD, feed link in the head.
  Tests for BLOG-06 and the rest of BLOG-03.

**Exit:** BLOG-03, BLOG-06, BLOG-08, and BLOG-09 pass.

## Phase 4: Appearance presets

- [x] **4.1 Settings.** The remaining SPEC §4 keys in `src/features/blog/settings.ts`.
- [x] **4.2 Public layout and presets.** `src/project/public.tsx` (`Layout`, `NotFound`): header with logo, tagline, and
  page menu; footer with social and feed links; the author box. Preset styles in `src/project/` linked from
  `src/project/head.tsx`: three layouts, six accents, three fonts, three color schemes. Pick the accent values and
  font stacks; check WCAG AA contrast for each accent in both schemes.
- [x] **4.3 Exercise the presets.** Browser check of every layout in light and dark, on a phone width and a desktop
  width, with long titles, no cover, and no author. Tests for BLOG-04.

**Exit:** BLOG-04 passes.

## Phase 5: AI agents (MCP)

- [x] **5.1 Content tools.** `src/features/blog/tools.ts` (pattern of `usecase/cms` `tools.ts`): the read tools and the
  post, page, and category write tools of SPEC §5, all `access: 'admin'`, with the consent text. Tests for BLOG-13
  through the starter's MCP test helpers (`src/features/mcp/testing.ts`).
- [x] **5.2 Agent images.** `blog.mediaUploadTicket` with tickets in the Durable Object's memory (pattern of
  `src/features/backup/tickets.ts`), the upload route under the plugin's `serverApi` prefix (raw body, Bearer ticket,
  5 MB refused early), and `blog.mediaImport` (https only, 3 redirects, 10 s, 5 MB). Tests for BLOG-14 and BLOG-15.
- [x] **5.3 Appearance tool.** `blog.appearanceSet` through a blog write method that checks an active admin, validates
  with `validateSetting`, and stores with `putSetting`. Tests for BLOG-16. A manual check with the MCP Inspector
  (README) writes, publishes, and uploads an image.

**Exit:** every acceptance item in SPEC §8 passes; `bun run check` and `bun run test` pass.

## Phase 6: First release

- [x] **6.1 Release checks.** The local release build (`RELEASE_USECASE=blog RELEASE_VERSION=0.1.0 bun scripts/release.ts`),
  then tag `blog/v0.1.0` only when asked.

## Log

- 2026-12-06: SPEC, PLAN, and HANDOFF written; branch `usecase/blog` created from `origin/main` at `80f0d703`.
- 2026-12-06: Design review with the user (three rounds). Decided: names (`blog`), `/p/:slug`, slug change with a
  warning, `/pratinjau/:id`, browser downsizing, `blog.timeZone`, full-body feed, hidden empty categories and tags,
  and MCP for agents (write, publish, schedule, no delete; ticket upload and URL import; presets only for settings).
  Added DOMAIN.md and Phase 5.
- 2026-12-06: 1.1 built. All SPEC §4 settings declared at once (4.1 only checks them). Social keys are
  `blog.socialEmail` … (the registry requires `<feature>.<camelCase>`). `updated_at` always moves forward by at least
  1 ms per write, so the stale check never misses two writes in the same millisecond. A post's summary and reading time
  are stored at save.
- 2026-12-06: Phase 1 exit: browser check on the dev server (Playwright, headless Chromium) wrote a draft, previewed
  it (`/pratinjau/:id`: admin 200 `private, no-store`, anonymous 404), published it, and opened `/p/:slug`. A new
  post's slug stays empty until the author types one, so the server picks a free slug from the title.
- 2026-12-06: Phase 2 exit: BLOG-07 tests pass; the build's `dist/blog/wrangler.json` lists `MEDIA` (`blog-media`). Browser check: a 2,400 px PNG uploaded as a 13 KB WebP, picked as cover and inserted in the body, served publicly after publish with `immutable` caching.
- 2026-12-06: 3.1 built. Reserved segments: the first segments of enabled plugins' public file routes plus the starter's
  own paths (`admin`, `api`, `app`, `login`, `mcp`, `oauth`, …), computed in the Worker and passed to the save method.
  A title-made slug skips them (`Arsip` becomes `arsip-2`); a typed one is refused. Page preview is
  `/pratinjau/halaman/:id`. Pages publish now or go back to draft (no scheduling in the editor). The post and page
  editors share the Markdown body field.
- 2026-12-06: 3.2 built. The index is kept by SQL triggers on `blog_posts` (as usecase/ruangtim does) rather than by
  each write method, so every write path updates it in the same transaction; the backup dumps triggers after the rows,
  so a restore does not index twice. Words are quoted prefixes (`ftsQuery` from ruangtim), accents are folded, and
  ranking is bm25 with the title above the excerpt above the body. `/cari` is `noindex`.
- 2026-12-06: 3.3 built. The feed puts the cover first in `content:encoded`, then the body rendered with absolute URLs;
  `robots.txt` also keeps `/pratinjau/` and `/cari` out. Phase 3 exit: BLOG-03 (feed, sitemap, search, media), BLOG-06,
  BLOG-08, and BLOG-09 tests pass.
- 2026-12-06: Phase 4 built. Accent values (light / dark): biru `#1d4ed8` / `#7cb2fb`, hijau `#15703a` / `#4ade80`, ungu
  `#6d28d9` / `#b4a0fb`, merah `#b91c1c` / `#f88a8a`, oranye `#b23c0a` / `#fb9a52`, abu `#4b5563` / `#a8b0bb`, on
  backgrounds `#ffffff` / `#121417` and surfaces `#f6f7f9` / `#1b1e23`. Each is at least 5.5:1 on the background and the
  surface and as a button fill (white text in light, `#121417` in dark); body and muted text at least 5.9:1. Fonts are
  system stacks (sans, Charter/Georgia serif, ui-monospace). The `minimal` layout hides covers in lists; the sidebar
  holds search, the author, categories, and tags. The header adds Arsip and Cari after the menu pages; the starter's
  "Masuk" link is dropped from the public site. A logo with a dark variant switches with the scheme class.
- 2026-12-06: Phase 4 exit: BLOG-04 tests pass. Browser check (Playwright, 1280 and 390 px) of every layout in light
  and dark on the home page, a long-titled post without cover or author box, a page, and the 404 page: no horizontal
  overflow, no page errors; long code blocks scroll inside the post.
- 2026-12-06: Phase 5 built (one commit: the three steps share `agent.ts`). Tools wrap records (`{ post }`, `{ page }`,
  `{ items, total }`) so the output schemas stay exact. `blog.postSave` and `blog.pageSave` with an `id` merge the sent
  fields into the current record, so an agent cannot wipe a cover, category, or menu order by leaving it out;
  `blog.postsList` filters by tag slug (new `tag` parameter of `blogListPosts`). Upload tickets live in a per-object
  `WeakMap` in `agent.ts` and carry the alt text and file name; the upload route is `POST /api/blog-upload` (the
  plugin's `serverApi` prefix) and answers 401 for any bad ticket. The upload URL and `blog.settingsGet`'s origin come
  from `mcp.baseUrl`. `blog.mediaImport` reads the R2 binding through `env` from `cloudflare:workers` (tools get no
  env); its fetcher is injectable for tests. The manual MCP Inspector check was not run: the OAuth sign-in needs a
  person at the browser; the tools are covered through the starter's registry (`callTool`) instead.
- 2026-12-06: Phase 5 exit: every SPEC §8 item has a passing test (BLOG-04 also a browser check); `bun run check`,
  `bun run test` (577 passed), and `bun run init-project --check` pass.
- 2026-12-06: 6.1 local release build passes: `release/blog-0.1.0.zip` (Worker 344 KiB compressed; `wrangler.json`
  lists `MEDIA`; no `.dev.vars`). Not tagged: the tag `blog/v0.1.0` waits for the user's request.
