# Brand and installable app (PWA) plan

Status: tasks 1–5 built on `main` (2026-11-30); task 6 waits for the push. Implements [SPEC.md](./SPEC.md). Session resume:
[HANDOFF.md](./HANDOFF.md).

## Working rules

- Work on `main` (`/home/fadlee/Projects/websiap-starterkit`). Commit per task; push only in task 6, after
  `check-branches` and ruangtim's commit.
- Progress in the checkboxes below, decisions and evidence in the log. Rewrite HANDOFF when stopping.
- `bun run check` and `bun run test` (never `bun test`) after each task. Browser check of every UI task with the
  local admin account.
- UI text in Indonesian; code, comments and docs in English.
- With `brand` disabled or empty, every starter page renders as before: tests prove it.

## Tasks

### 1. Plugin, storage, settings

- [x] `src/features/brand/plugin.ts`: migration `brand_0001_assets` (file name, content type, bytes, version), RPC
      to store, delete and read a file (`write`/`read`), `declare module` block.
- [x] `settings.ts`: hidden public versions (logo, dark logo, icon), logo display, short name, maskable color.
- [x] Contract: file names, size limits, PNG dimension check (from the IHDR chunk, like ruangtim's `pngSize`).
- [x] Tests: store, replace, delete; versions change in the same write; a member cannot write; backup and restore
      keep the bytes.

### 2. Routes and manifest

- [x] Admin API under `/api/admin/brand/` (multipart upload with `upload = { maxSize }`, delete).
- [x] Public file route (`/brand/<name>.<ext>`, immutable cache, `nosniff`) and `/manifest.webmanifest` (404 without
      an icon).
- [x] `start_url` option in `ProjectConfig` (default `/app`), documented in `docs/plugins/SPEC.md`.
- [x] Tests: refused types, sizes and non-square icons; manifest content; 404 without icon; caching headers.

### 3. Head, sidebar, account screens, public header

- [x] `src/renderer.tsx`: favicon, apple touch icon, manifest and theme-color tags when an icon exists.
- [x] `src/ui/Shell.tsx`: logo in the sidebar (logo only / logo + name, dark logo).
- [x] `src/ui/auth.tsx`: logo above the forms.
- [x] `home` public header: logo.
- [x] A small shared helper for project documents (LMS) to render the same tags and logo.
- [x] Tests: tags present with an icon, absent without and with `brand` disabled.

### 4. Admin page "Logo & aplikasi"

- [x] `/admin/brand` page and sidebar entry; uploads with browser-side canvas: logo (SVG → PNG 256 px high), dark
      logo, icon (square check, ≥512 unless SVG, sizes 192/512/180/32, maskable at ~80% on the background).
- [x] Logo display choice, short name, maskable color; previews of the sidebar, phone icon and favicon; remove
      buttons; the note that installed apps keep old names and icons.
- [x] Browser check: upload each kind, remove, dark theme.

### 5. Install entry

- [x] Account menu "Pasang aplikasi": `beforeinstallprompt`, iPhone/iPad instructions, hidden when installed or
      without an icon.
- [x] Browser check in Chromium (prompt event) and by user agent for iOS instructions.

### 6. Docs, branches, push

- [x] README section, `docs/plugins/SPEC.md` (plugin list, `start_url`), this plan's log.
- [ ] `bun run check-branches`; commit `disabled: [..., 'brand']` on `usecase/ruangtim` (worktree
      `../websiap-starterkit-ruangtim`) and push it; then push `main`.

### 7. LMS (on `usecase/lms`)

- [ ] `bun run sync-main`; `start_url` `/app`; LMS public pages (`site/Document.tsx`, header) use the helper.
- [ ] Update `docs/lms/` (PLAN, HANDOFF); release on the user's request.

## Log

- 2026-11-30: design settled with the user (SPEC section 9). Facts checked: `main` has no R2 binding; the settings
  page cannot host a plugin component per section (the MCP guide is wired in `Settings.tsx`); `src/renderer.tsx`
  adds head tags only from `src/project/head.tsx`; the backup dump writes values with SQLite `quote()`; ruangtim
  serves `/manifest.webmanifest`, `/logo/[file]` and `public/sw.js`; catatbareng has `public/sw.js` only.
- Task 1: the plugin writes its hidden settings with `putSetting` (extracted from `saveSettings` in
  `settings/server.ts`), in the same `transactionSync` as the file. Options are checked with `validateSetting` against
  the declarations. Files are served without an extension (`/brand/logo?v=...`); the row carries the content type.
  At most 7 rows, so a backup chunk stays a few MB; a test round-trips the bytes through a dump.
- Task 2: `ProjectConfig.startUrl` (camelCase like the other fields; `START_URL` in `app.config.ts`). Routes:
  `POST /api/admin/brand/logo` and `/icon` (upload), `DELETE /api/admin/brand/files/:part` (a separate file: an upload
  route takes only multipart writes, DELETE included), `PUT /api/admin/brand/options`. A logo over 256 KB but under
  the body limit gets 400, above it 413.
- Task 3: `brandOf` (`brand/brand.ts`) is empty when `brand` is in `disabled`: a disabled plugin's hidden public
  settings are still sent with their saved values, but its files are not served. `BrandHead` (`brand/head.tsx`) is the
  helper for project documents. Sidebar: with a logo, the letter tile shows only when the sidebar is collapsed. The
  public stylesheet has no dark theme, so the public header always shows the light logo. `usePublicSettings` in
  `src/ui/site.ts` re-renders the sidebar after the admin page saves.
- Task 4: a raster logo up to 256 KB is sent as chosen; a larger one, or an SVG, is drawn into a PNG at most 256 px high.
  The Apple touch icon is drawn like the maskable one (on the background color, 80%), since iOS fills transparency
  with black. The background color sits in the icon card and is saved with the icon. One `useUnsaved` per page (the
  router allows one blocker): the cards report a chosen file to the page. Browser check (Chromium headless, port 5199):
  SVG logo, SVG dark logo, PNG icon, non-square icon refused, remove, "logo saja", collapsed sidebar, dark theme,
  `/login`, `/`, head tags and manifest.
- Task 5: new client slot `account` (`ClientPlugin`, `src/ui/pages.ts`), rendered in `NavUser` and in `MobileNav`'s
  drawer. The entry unmounts with the menu, so the iPhone/iPad instructions are a toast, not a dialog. The listener
  for `beforeinstallprompt` starts in the plugin's `start` hook. Browser check: a dispatched `beforeinstallprompt`
  shows the entry and its click calls `prompt()`; an iPhone user agent gets the instructions.
- Task 6: `check-branches` at 49b5892: 17 of 18 branches merged, typechecked, and passed. `usecase/donations` conflicts
  in `package.json`, as it already does with `origin/main` (not this change). On `usecase/ruangtim`, commit d1bdfc5
  adds `'brand'` to `disabled`; it builds only once `main` is merged there (an unknown name in `disabled` is refused).
