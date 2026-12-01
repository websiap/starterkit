# Brand and installable app (PWA) spec

Status: approved design, not built (2026-11-30). Plan: [PLAN.md](./PLAN.md). Session resume: [HANDOFF.md](./HANDOFF.md).
Decisions were settled with the user in one interview (Q1 to Q19, all on the recommended answer unless noted).

## 1. Goal

Every project built on the starter gets, without project code:

- a **logo** (any shape) shown in the app, the account screens, and the starter's public header;
- an **icon** (square) used as the favicon and as the icon of the installed app;
- an **installable app** (web app manifest), once an icon exists.

Today only `usecase/ruangtim` has this, built into its own plugin with its logo in R2 (which `main` and most projects
do not have). Other projects have only "Nama situs" (`site.title`), a letter tile in the sidebar, and a static
`public/favicon.ico`.

## 2. Scope

In:

- A new plugin `brand` (Q1). A project turns it off with `disabled: ['brand']`.
- Logo, optional dark-mode logo, and icon, stored in the Durable Object database (Q2) and kept in backups.
- An admin page "Logo & aplikasi" with live previews (Q18).
- A manifest at `/manifest.webmanifest`, head tags, and an install entry in the account menu (Q3, Q11).

Out:

- **No service worker** (Q3). The app is installable and still needs the network. Projects that work offline
  (`usecase/catatbareng`, `usecase/ruangtim`) keep their own `public/sw.js`.
- No R2. No per-admin theme color picker: the theme color follows the starter's light and dark theme (Q5).
- No change to `public/favicon.ico`, a file projects own (Q10).
- No crop tool (Q13): a non-square icon is refused.

## 3. Logo and icon

The logo and the icon are separate uploads (user's correction to Q8).

| | Logo | Icon |
|---|---|---|
| Shape | Any | Square, refused otherwise (Q13) |
| Size | At most ~256 KB stored | At least 512×512 (not checked for SVG) |
| Formats in | PNG, JPG, WebP, SVG | PNG, JPG, WebP, SVG |
| Stored as | PNG, JPG, or WebP as uploaded; SVG turned into a PNG 256 px high in the browser (Q17) | PNGs made in the browser: 192, 512, apple-touch 180, favicon 32, maskable 512 |
| Dark mode | Optional second logo; the light one is used when it is missing (Q16) | One icon |
| Removable | Yes | Yes |

- Uploaded SVG is never served: serving user SVG from the site's own origin is an XSS risk (Q17).
- The **maskable** icon is made from the icon, scaled to about 80% on the maskable background color (Q14), so Android's
  round or squircle crop does not cut it.
- All resizing happens in the admin's browser with a canvas; the Worker receives finished PNGs (or the logo as
  uploaded) and checks type, size and PNG dimensions.

## 4. Settings

Public settings (embedded in every SPA page, so the sidebar and head need no request):

- version of the logo, of the dark logo, and of the icon (upload time, 0 = none), written by the plugin, hidden from
  the settings form; asset URLs carry it (`?v=<version>`) so they can be cached for a year;
- logo display: `logo + name` or `logo only` (Q15);
- app short name, at most 12 characters, shown under the icon on a phone; empty uses `site.title` (Q5a);
- maskable background color (Q5c).

All are edited on "Logo & aplikasi", not on the settings page (Q18): the settings page has no way for a plugin to add
its own component per section (the MCP guide there is wired by hand), and this page needs upload widgets and
previews. The app's full name stays `site.title` in the `site` plugin.

## 5. Where they appear (Q4)

| Place | With a logo | Without |
|---|---|---|
| Sidebar of `/app` and `/admin` | Logo 32 px high; with "logo only" it replaces the tile and the name, with "logo + name" it replaces the tile | Letter tile and name (today) |
| `/login`, `/signup`, `/setup`, `/password` | Logo above the form | Name only (today) |
| Starter public header (`home`) | Logo | Name |
| Dark theme | Dark logo if uploaded, else the logo | |

| Place | With an icon | Without |
|---|---|---|
| Favicon | `<link rel="icon">` to the 32 px PNG (Q10) | The project's `public/favicon.ico` |
| Manifest and install | Served; head links it (Q9) | `/manifest.webmanifest` answers 404, no install entry |
| Apple touch icon | 180 px PNG | None |

A browser that asks for `/favicon.ico` directly (some history views) still shows the project's file.

Project-owned public pages that render their own document (LMS's `site/Document.tsx`) add the same head tags and logo
themselves, reading the public settings and a small shared helper.

## 6. Manifest and install

- `name`: `site.title`; `short_name`: the short name or `site.title`; `icons`: 192 and 512 (`any`), 512 (`maskable`);
  `display: standalone`; `scope: /`; `lang: id`; `theme_color` and `background_color` from the starter theme.
- `start_url` and `id`: `/app` by default; a project sets another path in `src/project/config.ts` (Q7). LMS keeps
  `/app` (Q12).
- Head tags on every page the starter renders when an icon exists: manifest link, icon links, apple touch icon,
  `theme-color` (light and dark), `apple-mobile-web-app-capable`, `apple-mobile-web-app-title`.
- Account menu "Pasang aplikasi" (Q11): shown when the browser offers installation (`beforeinstallprompt`), and on
  iPhone and iPad as short instructions (Bagikan → Tambahkan ke Layar Utama). Hidden when already installed
  (`display-mode: standalone`) or when there is no icon.
- The page warns that installed apps keep their name and icon: Android refreshes them after some days, iOS only on
  reinstall. Set them before people install (as ruangtim's note says).

## 7. Server

- Table of the plugin (migration `brand_0001_assets`), one row per stored file: name, content type, bytes, version.
  Not in `rowlessTables`: backups keep it. Check during the build that backup and restore carry the binary column
  (the dump quotes values with SQLite `quote()`).
- Admin API under `/api/admin/brand/` (upload as `multipart/form-data` with `upload = { maxSize }`, delete); each write
  RPC wrapped in `write(...)`; the version setting changes in the same write.
- Public routes: the files (`/brand/<name>.<ext>?v=<version>`, `Cache-Control: public, max-age=31536000, immutable`,
  `X-Content-Type-Options: nosniff`) and `/manifest.webmanifest` (short cache, as ruangtim's).
- Head tags and the logo need starter changes: `src/renderer.tsx` (head), `src/ui/Shell.tsx` (sidebar), `src/ui/auth.tsx`
  (account screens), the `home` public layout. These are `main` files, changed in this initiative with the old
  behavior when `brand` is disabled or empty.

## 8. Projects

- `usecase/ruangtim` keeps its own logo, manifest and service worker and adds `'brand'` to `disabled` (Q6). Its paths
  `/manifest.webmanifest` and `/logo/...` would otherwise collide. Moving it to `brand` is a later, separate task (its
  logo would be uploaded again).
- `usecase/catatbareng` has a `public/sw.js` and no manifest: no collision.
- Other projects get the feature on their next `sync-main` and change nothing.
- `usecase/lms`: `start_url` `/app`; its public pages (catalog, course, lesson) show the logo in their header and carry
  the favicon and manifest links.

## 9. Decisions (interview 2026-11-30)

| # | Decision |
|---|---|
| Q1 | New plugin `brand`, not the `site` plugin. |
| Q2 | Files in the Durable Object database, not R2 or a data-URL setting. |
| Q3 | Installable only; no service worker. |
| Q4 | Logo in sidebar, account screens, starter public header; icon for favicon and app. |
| Q5 | Short name and maskable background are settings; theme color follows the starter theme. |
| Q6 | ruangtim disables `brand` for now. |
| Q7 | `start_url` `/app`, a project may change it in its config. |
| Q8 | Replaced: logo and icon are separate (user). |
| Q9 | No manifest until an icon exists. |
| Q10 | Favicon link to the icon's PNG; `public/favicon.ico` stays as the fallback. |
| Q11 | "Pasang aplikasi" in the account menu, with iPhone/iPad instructions. |
| Q12 | LMS: `start_url` `/app`; its public pages show logo, favicon, manifest. |
| Q13 | Icon: non-square refused, at least 512×512 (SVG exempt). |
| Q14 | Maskable made from the icon at ~80% on the background color. |
| Q15 | Sidebar: admin chooses "logo only" or "logo + name". |
| Q16 | Optional dark-mode logo. |
| Q17 | Logo kept as uploaded up to ~256 KB; SVG rasterized in the browser. |
| Q18 | Own admin page "Logo & aplikasi" with previews. |
| Q19 | Build on `main`, `check-branches`, commit ruangtim's `disabled` first, then push both; then LMS. |
