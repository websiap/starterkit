# Absensi

Branch `usecase/absensi`: employee attendance, a rebuild of the PHP/MySQL app `taskora-absen` on the starter below (branch `main`). Employees check in and out from their phone inside an assigned work location, with a selfie; admins manage employees, shifts, leave, and reports. The design decisions are in [docs/absensi/SPEC.md](docs/absensi/SPEC.md); the build log, test evidence, and what was not verified are in [docs/absensi/PLAN.md](docs/absensi/PLAN.md).

**Employees (`/app`, mobile-first):**

- **Absen**: the day as steps (check-in, check-out, incidental overtime) with one button for the next one. Around midnight it names the shift a punch belongs to, and a check-out can finish running overtime with the same selfie. A punch needs a position (within a 200 m GPS accuracy) and a selfie. Outside the employee's work locations it is sent with a reason and counts once an admin approves it (a setting can refuse it instead). **Lapor ke admin** reports a punch that failed or was forgotten. Late is decided by the server from the shift and a tolerance. The two work reports (photo and note) are optional and never block check-out.
- **Riwayat**: a month at a time, with the selfies and reports.
- **Lembur**: start and finish incidental overtime with an instruction, a selfie, and a GPS fix. Time after the shift end and on days off (holidays, and weekdays the shift does not work) is counted automatically on the attendance history.
- **Izin**: file a leave request (annual, sick, special; up to 90 days; optional image attachment) and follow its status; a pending request can be withdrawn. Approved leave blocks check-in on the days it covers.
- **Akun → Wajah saya**: register a face (once, camera only, with consent). Used only when the admin requires face verification.

**Admins (`/admin`):**

- **Dashboard**: today's present, late, on leave, off, and not here yet, with who has not checked in.
- **Perlu dicek**: punches from outside the area to approve or reject, problems employees reported, and overtime never finished. The number waiting stands in the top bar.
- **Laporan**: attendance per day with filters (dates, employee, shift, status), a detail page (both punches, distance from the location, selfies, work reports, audit trail), a CSV export, and audited corrections (add a row, change times, delete a row an admin added; the times of incidental overtime too), each with a required reason.
- **Rekap bulanan**: one line per employee for a month (present, late, leave, days without a record, overtime), with a CSV export for payroll. "Hitung ulang" applies a holiday entered late, or changed work days, to attendance already recorded, after showing what would change.
- **Demo data**: `bun run seed` fills an app without employees with about three months of fictional data (`bun run seed -- --help`; `bun run dev` must be running).
- **Karyawan, Shift, Lokasi**: master data. A shift has its hours and its work days (Monday to Friday, every day, ...); a change of days applies from a date, so older recaps stay as they were. A new employee gets a temporary password and a profile (shift, work locations) in one step; **Reset data wajah** lets them register again.
- **Izin**: approve or reject a request, and take back an approval given by mistake. **Pengguna**: accounts. Admins do **not** check in.
- **Pengaturan**: late tolerance, timezone (WIB, WITA, WIT), **allow picking a photo** (off: the camera is the only way), and **require face verification** (off: a selfie is enough; on: check-in and check-out must match the registered face). They are declared in `src/features/attendance/settings.ts` and edited in the "Absensi" card of `/admin/settings`; code reads them through `getSettings(sql)` in `src/features/attendance/config.ts`.

## Set it up

```sh
bun install
bun run dev   # builds .dev.vars from .dev.vars.example on first run
```

1. Open the printed URL and create the first account at `/setup`: it becomes the admin.
2. In `/admin`: add a **shift**, add a **work location** (stand there with a phone and use "Pakai lokasi saya sekarang"; a laptop's position can be kilometers off and is refused), then add an **employee** and assign the shift and location.
3. The employee signs in at `/login`, replaces the temporary password, and uses `/app`.

**Trying it on a phone.** The camera and the position need **HTTPS** (a tunnel works); a plain `http://192.168…` address is not a secure context, so both are blocked. Position fixes worse than 200 m are refused, so test outdoors or near a window.

## Cloudflare

- **R2 bucket.** Photos live in the bucket bound as `FILES` (`absensi-files` in `wrangler.jsonc`). `bun run deploy` lists your buckets and creates the missing one before it builds, so there is nothing to do by hand; R2 itself must be enabled on the account (dashboard → R2 Object Storage, free tier), otherwise the deploy stops with a message saying so. Local dev and tests use a simulated bucket under `.wrangler/state`.
- **Static files.** `public/models/` holds the three face models (about 6.4 MB). They are served as assets and downloaded only when a face is needed.
- **Nothing else.** One Durable Object (`AbsensiDb`), the R2 bucket, and the `AUTH_PEPPER` secret. There is no cron, queue, or email.
- **Free plan.** Nothing here has been measured against the Free plan's 10 ms CPU limit with realistic data. Rows read are fine at 30,000 attendance rows (the largest CSV export, 5,000 lines, reads 175,000 of the 5 million a day), but CPU time is untested at scale.

## Know before you rely on it

- **Location and face checks are deterrents, not proof.** Coordinates come from the browser and can be spoofed. The face match is computed on the employee's device and the server compares the numbers it receives; there is no liveness check, so a photo of a photo may pass. The setting's help text says the same.
- **Photos and face data are personal data.** A face is stored as 128 numbers (never an image), only in its own table, never returned by any API, and deleted with a reset or the account. Selfies and attachments are served only to their owner and admins.
- **Deleting an account deletes its history** (attendance, leave, reports, face data). Prefer **Nonaktifkan**. The account's photos are deleted from R2 with it, for good.
- **The backup file holds no photos.** They stay in the R2 bucket; copy it separately if you need them (the Backup page says so).
- **Not built:** push notifications, scheduled location tracking, a live map, a PWA, leave balances, PDF attachments (images only), logging in with a face (login stays username and password), and any import of taskora's data. Data from the older `zaduna-absen` app can be imported once (see below).

## Working on this branch
## Working on this branch

- Everything Absensi adds to the starter is one plugin, `src/features/absensi/` (migrations `absensi_*`, the 46 `Db` methods `absensi*`, routes, pages, the bottom-tab layout of `/app` in `app/BottomNavLayout.tsx`, and the tests). The code of each part stays in its own folder: `src/features/{attendance,common,employees,face,files,holidays,leave,legacy,locations,overtime,reports,shifts}`.
- `src/project/`: the app name, the starter plugins it turns off (`home`, `notes`: Absensi serves `/`, `/app`, and `/admin` itself, and `absensi_0007_drop_notes` drops the notes table), the blue theme (`head.tsx`, `theme.css`, `public.css`), the login filters for bcrypt hashes imported from the old app (`filters.ts`), and the `FILES` binding (`env.d.ts`).
- To take starter updates: `bun run sync-main`. No file from `main` is edited, so the merge does not conflict outside the shared files.

---

# Starter

A starter for small full-stack apps on Cloudflare Workers that run on the **Free plan**:

- **Public site**: server-rendered with Hono JSX. No client JavaScript.
- **`/app`**: React SPA for every logged-in account.
- **`/admin`**: React SPA for admins (users and settings). A project can show both as one app (`areas: 'combined'`).
- **Data**: native SQLite in one Durable Object, with named migrations.
- **Auth**: username and password, roles `admin` and `member`, cookie sessions.
- **Settings**: options admins can change in `/admin/settings`, declared in code and stored in the database, with write-only secrets (API keys). See [Settings](#settings).
- **Example feature**: `notes`. Members write notes in `/app/notes`; published notes render publicly at `/notes/:id`. Copy its shape for new features, or delete it.

UI text and API error messages are in Indonesian, or in Malay (Malaysia) with `locale: 'ms-MY'` in a project ([Language](#language)). Code and docs are in English.

Coding agents: read [AGENTS.md](AGENTS.md) (`CLAUDE.md` points to it). The steps of a project (start it, write its spec, prototype, plan, build a plugin, hand off, sync, release) are agent skills in `.agents/skills/websiap-*/SKILL.md`; see [Agent skills](#agent-skills).

A project lives on a `usecase/*` branch of this repository or in a repository of its own; `bun run new-project` makes either (see [Start a new project](#start-a-new-project) and [docs/decisions/0003-projects-in-their-own-repositories.md](docs/decisions/0003-projects-in-their-own-repositories.md)). Some of the branches:

- `usecase/absensi`: employee attendance (check in and out inside a work location).
- `usecase/ai-agent-meal-helper`: Meal Helper, an AI agent (chat, meals).
- `usecase/catatbareng`: Catat Bareng, a shared household expense book.
- `usecase/cms`: Ruang CMS (posts, categories, hierarchical pages).
- `usecase/infaqlink`: InfaqLink, donation links with online payment.
- `usecase/qris-bridge`: a QRIS payment bridge for GoBiz outlets.
- `usecase/resto`: a restaurant point of sale for companies with several outlets.
- `usecase/ulaslink`: review links for businesses, activated by QR code.

A project adds its features as plugins and never edits the starter's files, so merging `main` stays conflict-free ([docs/plugins/SPEC.md](docs/plugins/SPEC.md)). The branches made before plugins are being migrated; `usecase/resto` is the first (`migrate/resto`).

## Quick start

```sh
bun install
bun run dev   # builds .dev.vars from .dev.vars.example on first run
```

Open the printed URL. Before the first account exists, every page except the public site redirects to `/setup`. The first account becomes `admin`.

Local data uses one shared account so people and agents can test together without resetting it: username `admin`, password `Password123!@#`. Create it on `/setup` when local data is new. It is for local dev and preview only; never use it on a deployed Worker.

Bun is the tooling (install, scripts). The app runs on workerd, the Workers runtime, in dev, tests, and production.

## Scripts

| Command | What it does |
|---|---|
| `bun run dev` | Vite dev server with the Worker in workerd. Data persists in `.wrangler/state`. |
| `bun run check` | Type-check (`tsc --noEmit`). |
| `bun run test` | Vitest inside workerd. Each test starts with an empty database. Use this, not `bun test`. |
| `bun run build` | Production build into `dist/`. |
| `bun run preview` | Build, then serve the build locally. It shares local data with `dev`: run one at a time. |
| `bun run deploy` | Create the R2 buckets in `r2_buckets` that do not exist yet, check that the Worker has every secret in `secrets.required` (sets the missing ones; `--generate-missing` for CI), build, then `wrangler deploy`. |
| `bun run auth:recover` | Reset an existing admin's password (see [Admin recovery](#admin-recovery)). |
| `bun run auth:recovery-code` | Store a one-time recovery code as the Worker's `ADMIN_RECOVERY_CODE` and print the `/recover` link (see [Admin recovery](#admin-recovery)). |
| `bun run new-project --branch <worker-name>` | Start a project on a `usecase/*` branch, in its own worktree (see [Start a new project](#start-a-new-project)). |
| `bun run new-project <folder> <worker-name>` | Start a project in its own repository (see [Start a new project](#start-a-new-project)). |
| `bun run init-project <worker-name>` | Name a project's Worker and Durable Object class; `--check` verifies the names and that no starter file is edited. |
| `bun run sync-upstream` | In a project: merge the starter, then check, typecheck, and test (see [Keep a project up to date](#keep-a-project-up-to-date)). `sync-main` is the same script. |
| `bun run check-branches` | In the starter: merge the current commit into a copy of every `usecase/*` branch and check each. |
| `bun run release` | Tag releases of `usecase/*` branches for the web installer (see [Releases for the web installer](#releases-for-the-web-installer)). |

CI (`.github/workflows/ci.yml`) runs `install --frozen-lockfile`, `check`, `test`, and `build` on every push and pull request.

## Structure

```text
src/
  index.tsx                  Hono entry: middleware, account screens, SPA areas, route registration
  renderer.tsx               HTML shell; picks the stylesheet per area
  app.config.ts              APP_NAME, read from src/project/config.ts (fixed at build time; also the default site title)
  project/                   Only in a project, never on main:
    config.ts                  app name, disabled plugins, sidebar changes, areas (ProjectConfig in server/plugin.ts)
    settings.overrides.ts      change defaults and labels of settings declared elsewhere
    testing.ts                 replaces addAccount/accountSession/MULTIPLE_ADMINS of tests/helpers.ts
    filters.ts                 the project's filters (FilterFns), run after the plugins'
    client.tsx                 the project's sidebar entries and top-bar components (defineClient)
    public.tsx                 Layout and NotFound of the public pages, replacing the starter's
    head.tsx                   additions to <head>: stylesheets (theme.css), favicon, loading-screen colors
    env.d.ts                   the project's bindings and secrets (Cloudflare.Env)
  cloudflare-env.d.ts        Worker bindings type (Cloudflare.Env)
  server/
    db.ts                    Durable Object `Db`: runs migrations, installs the plugins' RPC methods
    migrations.ts            Runner; the migrations themselves live in each plugin.ts
    plugin.ts                The plugin contract: definePlugin, read/write RPC wrappers, ProjectConfig
    plugins.ts               Finds features/*/plugin.ts, validates and orders them
    routes.ts                Server routes from the plugins' routes/api and routes/public folders
    filters.ts               The filters a plugin or project may set, with their types; applyFilter()
    spa.tsx                  spaPage(): a page whose content is a client bundle (the SPAs, account screens)
    lock.ts                  WriteLock: writes wait while a backup runs (see Backup)
    list.ts                  listPage(): server-side search, sort, filter, and paging from a ListSpec
    types.ts                 Hono Env type, ServerRoute type
  features/                  Every feature is a plugin (see Plugins):
    auth/  settings/  backup/  site/   Required: a project cannot disable them
    home/                    The public home, /app home, and /admin dashboard; a project may disable it
    notes/                   The example feature; a project may disable it
    brand/                   Logo, icon, and installable app (see Logo and app); a project may disable it
    mail/                    Outgoing email over the project's SMTP server, with an outbox (see Email (SMTP)); a project may disable it
    list/contract.ts         ListPage type and the URL parameters shared by every list (not a plugin)
  features/<name>/
    plugin.ts                Manifest: name, after, migrations, RPC methods, rowless tables
    client.ts                Browser side: sidebar entries, top-bar components (defineClient)
    contract.ts              Types and input validation. Safe on client and server.
    server.ts                SQL and rules. Runs only inside Db. No Hono, no Response.
    settings.ts              Settings an admin may change (optional; found automatically)
    routes/                  Thin route files only (see Routing)
      api/  public/  app/  admin/
    app/  admin/             React pages for /app or /admin
    public/                  Hono JSX views for public pages
    *.test.ts                The plugin's tests
  locale/                    t(): the starter's text in the project's language (ms-MY.ts: the Malay catalog)
  ui/                        Shared React code for both SPAs
    Shell.tsx                Layout and session guard used by app.tsx and admin.tsx
    pages.ts                 SPA pages and sidebar entries collected from the plugins
    auth.tsx                 /login, /setup, /signup, /password
    components/              shadcn/ui components
    data-table/              DataTable + useDataTable(): list UI driven by the page URL
    page.tsx                 PageHeader (title, description, actions, back link), EmptyState
    RowActions.tsx           The ⋯ menu of a row or card, destructive actions under "Zona bahaya"
    ConfirmDialog.tsx        Ask before an action; async, stays open on error
    FormSheet.tsx            A form in a right-hand sheet that asks before discarding unsaved changes
    Field.tsx                Label, control, hint, and error linked via id and aria-* (group fieldset mode, FieldError)
    FileUpload.tsx           File/image picker with drop area, preview (auto-revoked object URL), type/size checks, progress/busy
    StatusBadge.tsx          Typed status-to-label-and-tone badge wrapper (success, warning, destructive, neutral, info)
    CopyButton.tsx           Copy button with "Tersalin" feedback, live announcement, and clipboard-refused guidance
    StatCard.tsx             KPI tile with the change against the previous period (change())
    DetailDrawer.tsx         A record's detail in a right-hand drawer kept in the URL (useViewParam, ?view=<id>), tabs, J/K to step
    FormPage.tsx             A full-page form with a sticky action bar (Simpan + menu, Simpan draf), Ctrl/⌘+Enter, unsaved guard
    line-editor/             LineEditor: editable rows (journal lines, invoice items) with keyboard moves, paste, cards on a phone
    Combobox.tsx             Searchable picker with async search and "+ Buat «text»"
    NumberInput.tsx          Integer field shown in the locale's notation, 1.234,5 or 1,234.5 (number.ts: formatNumber, parseNumber on scaled integers)
    PeriodPicker.tsx         Date range with presets that follow a fiscal year (period.ts: presetRange, todayIn, formatRange)
    ReportTable.tsx          Financial statement table: nested groups, totals, clickable amounts (reportCells for copying)
    paste/                   parsePaste/toTsv (cells from Excel or Google Sheets) and PasteImport, an import by pasting
    CopyTsv.tsx              "Salin": copies rows as tab-separated text that pastes into a sheet
    command/                 Command palette (Ctrl/⌘+K), shortcuts, and `?` help, fed by `commands` and `search` in client.ts
    theme.ts  ThemeMenu.tsx  Light / dark / system theme (class on <html>, stored in localStorage)
    shared.ts                queryClient, request(), useUnsaved(), Workspace type
    site.ts                  Public settings embedded in the page (site title), updated live after an admin saves
    style.css                Tailwind theme for SPAs and account screens
  app.tsx  admin.tsx         /app and /admin entries
  public/  style.css         Public layout, 404 view and handler, plain CSS (no Tailwind)
tests/                       Shared tests (backup, lock, core) and helpers; Vitest in workerd
scripts/                     deploy.mjs, setup-dev-vars.mjs, recover-admin.mjs, lib/dev-vars-template.ts
docs/starter/                SPEC.md (design decisions), PLAN.md (build log)
docs/settings/               SPEC.md and PLAN.md of the settings system
docs/backup/                 SPEC.md and PLAN.md of the database backup
AGENTS.md                    Rules for coding agents (CLAUDE.md imports it). A project adds its own in AGENTS.project.md
```

Imports use the `@/` alias for `src/`.

## Routing

All three kinds of routes are file-based, inside a plugin: `src/features/<name>/routes/`. A disabled plugin's routes are not registered. Two files for the same method and path fail the build: a project that serves a path the starter also serves (`/`, say) disables the starter's plugin (`home`).

**API** (`routes/api/**/*.ts`): named exports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `access = 'public'` for a route anyone may call without a session (see Access rules), and `upload = { maxSize }` for a route whose writes take `multipart/form-data` (file uploads) up to `maxSize` bytes instead of JSON up to 512 KB; the route checks each file's type and size. `index.ts` maps to the folder path. `[id].ts` maps to `:id`. At each position in the path, a static segment registers before a parameter, so `[id]/new.ts` is never taken by `[id]/[other].ts`. Only `index` and single-segment `[param]` are supported. Keep non-route files out of this folder.

**Public pages** (`routes/public/**/*.tsx`): same rules, and `public` is not part of the URL (`public/notes/[id].tsx` → `/notes/:id`). Render with `c.render(<View />)`. Call `c.notFound()` for a missing record so the response is a real 404. `src/public/not-found.tsx` is the 404 handler: JSON for `/api/*`, HTML elsewhere.

A page's `<title>` is the site's name (`site.title`). For its own, set `pageTitle` before rendering; the title is then "Halo Dunia · <site name>":

```tsx
c.set('pageTitle', post.title)
return c.render(<PostView post={post} />)
```

This works in a route and in a fallback. An empty title leaves the site's name alone, the 404 page never takes one, and SPA pages (`/app`, `/admin`, the account screens, `spaPage()`) ignore it. `src/project/head.tsx` can read the same value with `c.get('pageTitle')`, for `og:title` say.

**SPA pages** (`routes/app/**/*.tsx`, `routes/admin/**/*.tsx`): collected by `src/ui/pages.ts` into the `/app` or `/admin` bundle. Each file default-exports a page component, usually re-exported from `features/<name>/app` or `admin`. `index` and `[id]` work as above; every area ends with a 404 page. The sidebar entries come from each plugin's `client.ts` (an entry's `href(user)` links it to the page of the workspace being worked in); a project reorders, renames, regroups, or hides them with `nav` in `src/project/config.ts`. With `areas: 'combined'` there, every page shows one sidebar: the `/app` entries, then the `/admin` entries under "Pengelolaan" for admins only; the access rules stay the same ([docs/plugins/SPEC.md](docs/plugins/SPEC.md)).

**A plugin's own client page** (an onboarding screen, say) is a public route that returns `spaPage(c, <Script src="/src/features/<name>/entry.tsx" />)` from `src/server/spa.tsx`. Write the `<Script>` literally: the build finds client entries by scanning for it.

### Access rules

Enforced in one middleware in `src/index.tsx`:

| Path | Access |
|---|---|
| `/api/auth/*` | Public. Each action checks its own session where needed. |
| A route file exporting `access = 'public'` | Public (not under `/api/admin`). Writes still need the same Origin and a JSON body. |
| A plugin's `serverApi` prefix (`/api/v1/external`, say) | Called by other servers: no Origin, JSON, or session check. Each route checks its own credentials (a signature). |
| A plugin's serverApi `rootPaths` (`identity`, `api/sync`: `/identity/...`, `/api/sync`) | Served as `<prefix>/<path>`, with the prefix's rules, for clients that call fixed paths at the root of a server. A path another plugin uses stays with it. |
| `/api/admin/**` | Logged in, password changed, role `admin`. |
| Any other `/api/**` | Logged in, password changed. New routes are protected by default. |
| `/app/*` | Logged in. Anonymous → `/login?next=…`. Forced password change → `/password`. |
| `/admin/*` | Same, and role `admin`. Members → `/app`. |

`GET /api/auth/settings` is public on purpose: it returns only settings declared `public: true`.

The middleware stores the session user in the context: `c.get('user')`. **Ownership** of a record (for example "this note is mine") is checked in `features/<name>/server.ts`, never in middleware. Return 404 for records the user does not own, so their existence does not leak.

The middleware also rejects cross-origin writes (`Origin` must match), requires JSON for writes, limits bodies to 512 KiB, and sets `Cache-Control: no-store` on API responses.

## Layering rules

- `features/*/routes/*` read the request, validate parameters with the feature's `contract.ts`, call `database(c.env).<method>()`, and map the result to JSON or a view. No SQL in routes.
- `features/*/server.ts` gets `SqlStorage` (or storage) and plain values. It must not `await` between a check and the write that depends on it. Durable Object SQL is synchronous, which is what makes those sequences atomic.
- A plugin's `rpc` has one entry per operation that delegates to its `server.ts`. No logic there. An entry that writes is wrapped in `write(...)`, which takes the backup lock; see [Backup](#backup). Only the backup's methods are written on the `Db` class itself.
- Client code never imports `features/*/server.ts` or public views.
- No controller, service, or repository layers, single-implementation interfaces, or barrel files until a real need appears.

## Add a feature

Use `notes` as the template:

The plugin contract in full (hooks, filters, disabling, enforcement, migrating old branches): [docs/plugins/SPEC.md](docs/plugins/SPEC.md).

1. **Plugin**: `features/<name>/plugin.ts` with `definePlugin({ name, migrations, rpc })` (see `features/notes/plugin.ts`). Migrations are named `<name>_0001_<what>`; add `after: ['other']` when they need another plugin's tables first.
2. **Contract**: `features/<name>/contract.ts` (types, limits, `parse<Name>()` that returns `null` for invalid input).
3. **Server**: `features/<name>/server.ts` (queries that take `userId` when data is per user).
4. **RPC**: one entry per operation in the plugin's `rpc`, wrapped in `write(...)` when it writes (it then runs inside the backup lock) or `read(...)` when it only reads. End the file with the `declare module '@/server/db'` block so `database(env).<method>()` is typed. Short-lived tables (sessions, attempts) go in the plugin's `rowlessTables`. In a project plugin, prefix method names with the plugin name (`restoCreateBill`): names are global to `Db`. For WebSockets, the plugin's `init` hook sets up the runtime (auto-response to pings) and its `fetch` hook accepts the upgrade its route forwards with `database(env).fetch(request)`. Accept sockets with the plugin's name as a tag to receive their messages and closes in its `webSocketMessage`, `webSocketClose`, and `webSocketError` hooks; `afterWrite` runs after every write method, inside the lock, to tell sockets that data changed.
5. **API**: `features/<name>/routes/api/<name>/index.ts` and `[id].ts`. Put admin-only endpoints under `routes/api/admin/`.
6. **UI**: pages in `features/<name>/app/` (or `admin/`), route files in `features/<name>/routes/app/<name>/`, and sidebar entries in `features/<name>/client.ts` (`defineClient({ nav })`).
7. **Public page** (optional): `features/<name>/routes/public/<name>/[id].tsx` + `features/<name>/public/`.
8. **Settings** (optional): options an admin should be able to change go in `features/<name>/settings.ts`, see [Settings](#settings).
9. **Tools** (optional): to let AI apps use an operation through [MCP](#mcp-ai-apps), export it from `features/<name>/tools.ts` (see [Tools](#tools-for-a-feature)).
10. **Tests**: `features/<name>/<name>.test.ts`. Test only this plugin: what another plugin does with your rows belongs in that plugin's tests, so disabling one never breaks the other's.

**Lists.** For a table with many rows, describe it once on the server and once in the page:

- Server: a `ListSpec` (search column, sort keys, default sort, facets; see `USER_LIST` in `features/auth/server.ts`) and `listPage()` from `src/server/list.ts`. Ties are broken by `id`, or by the spec's `tieBreaker` column for a table without one. Only keys in the spec reach SQL; request values are bound parameters, and unknown ones fall back to defaults. The page size is at most 100. The RPC method takes the raw query string (`new URL(c.req.url).search`) and returns `{ items, total }`.
- Page: `useDataTable({ endpoint, facets, defaultSort })` and `<DataTable>` from `src/ui/data-table/` (see `features/notes/app/NoteList.tsx`). The view lives in the page URL (`?q=&sort=&page=&size=&status=a,b`), so refresh, Back, and shared links keep it. `defaultSort` must equal the spec's `defaultSort`. `refresh(page)` returns an interval in milliseconds (or `false`) for lists whose rows change on the server by themselves, such as payment statuses. `extra: ['from', 'to']` keeps other URL parameters (a date range, an employee) in the page URL and the API request; `setExtra({ from })` changes them, and `query` is the full query string (for an export link).

No CSS changes are needed: Tailwind scans `features/*/app/**/*.tsx` and `features/*/admin/**/*.tsx` (not other plugin folders, so a plugin's own components live under `app/` or `admin/`).

Build pages from the shared pieces in `src/ui/` (see `NoteList.tsx`): `PageHeader`, `DataTable` (with `emptyState` to reuse `EmptyState` when unfiltered, and opt-in `mobileCards` to render rows as cards below `sm` with a phone sort control), `RowActions`, `ConfirmDialog`, `EmptyState`, `Field` (and `FieldError`) for labeled controls, `NativeSelect` for styled native `<select>` controls (16 px on phones, 44 px on touch), `FileUpload` for choosing/dropping files or images with preview and validation, `StatusBadge` for typed status labels and tones, `CopyButton` for copying text, `FormSheet` for rich records and a dialog for small ones, `StatCard` for dashboards. `Button` accepts `loading` to show a spinner without shifting width, block repeat clicks, and set `aria-busy`. For document-heavy apps: `DetailDrawer` to show a record from a list, `FormPage` with `LineEditor`, `Combobox`, and `NumberInput` for documents with lines, `PeriodPicker` and `ReportTable` for reports, `PasteImport` and `CopyTsv` to move data to and from spreadsheets. Badges have `success`, `warning`, and `info` variants for statuses. A component another project could use goes to `src/ui/` on `main`; one that only fits a project stays in its plugin.

To add a shadcn component: `bunx shadcn@latest add <component>`. It goes to `src/ui/components`. Start each React file with `/** @jsxImportSource react */`, because the project default JSX runtime is Hono's (for SSR).

## Data and migrations

- `database(env)` in `src/server/db.ts` always returns the Durable Object named `main`. This is the only place that chooses the object. If a project ever needs sharding (per tenant or site), change it there.
- The `Db` constructor applies every migration whose name is not in the `_migrations` table, in list order, inside one transaction. If one fails, the whole batch rolls back.
- **Append only.** Never edit or rename a migration that any database has applied. The Worker refuses to start on a database that records a migration name it does not know.
- Every migration lives in its feature's `plugin.ts` and starts with the plugin name (`notes_0001_tags`), so merges from this starter never collide; `src/server/migrations.ts` only orders and applies them. Names from before plugins (`0002_notes`) keep their names. Migrations run plugin by plugin, ordered by `after` and then by name. A plugin disabled in `src/project/config.ts` still runs its migrations.
- The class is called `Db` in the source. **A real project exports it under the project's name** (`AbsensiDb`, `RuangCmsDb`) so the Cloudflare dashboard, logs, and the data folder say which app it belongs to: `bun run init-project` (step 3 of "Start a new project") writes `export { Db as AbsensiDb }` in `src/durable-objects.ts` and sets `class_name` and the v1 migration in `wrangler.jsonc`. Everything else keeps saying `Db`, so merges from the starter do not conflict. `tests/project-identity.test.ts` fails if the export and `wrangler.jsonc` disagree.
- Name it **before the first deploy**: renaming a deployed class needs a `renamed_classes` entry in the Wrangler migrations, otherwise the Worker points at an empty database. Keep the object name `main` and the migration tag `v1`.
- Bindings that only exist on Cloudflare (Workers AI, Vectorize) are not reached in `dev`, `preview`, or tests: using one fails. `CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev` reaches the real ones (it needs `wrangler login` and spends the account's usage).
- Local and remote data are separate. Local data lives in `.wrangler/state/v3/do/<worker>-<class>/` (`starter-Db` in the starter). Delete that folder to start over.

## Why Durable Object SQLite (instead of D1)

This starter stores data in one SQLite-backed Durable Object (`Db`) instead of Cloudflare D1, external Postgres, or a VPS:

- **Free-plan account scale:** Cloudflare's Free plan caps **D1 at 10 databases per account** (500 MB max per DB). SQLite-backed **Durable Objects allow up to 100 classes per account** (each with **unlimited** SQLite objects, up to 10 GB per object, within the 5 GB account storage limit) — so one Free Cloudflare account can host dozens of independent apps, or shard one app across unlimited tenants.
- **Zero-staleness in-memory cache:** Because the singleton `Db` Durable Object holds both the SQLite database and JavaScript memory in the same process, read-mostly data (settings, catalogs, curated lists) can be cached in DO memory (`WeakMap<SqlStorage, ...>`) and invalidated synchronously on every write — cutting SQLite rows read by 95–99% with no Redis/KV and zero stale reads.
- **Synchronous transactions without race conditions:** `storage.transactionSync(...)` runs single-threaded in-process (<1 ms query latency), so stock checks, ticket holds, unique transfer codes, and order creation cannot race — something D1's non-interactive `batch()` cannot express with JavaScript logic in the middle.
- **All-in-one runtime:** WebSocket Hibernation (real-time updates) and Durable Alarms (order expiry, mail outbox, daily rollups) live in the same Durable Object with no extra bindings.
- **One-click, zero-ops deploy:** Deploying an app requires only one Worker — no separate D1 database provisioning or UUIDs in `wrangler.jsonc`, no idle auto-pausing, and consistent single-file backups via `WriteLock`.

**Trade-offs to keep in mind:** a single Durable Object is single-threaded and single-region, Free-plan writes cap at 100k rows written/day (5M rows read/day), and the database is not directly accessible via external SQL clients. This makes it ideal for one-organization-per-Worker apps and Free-plan hosting; write-heavy analytics or global multi-region single-DB workloads should shard per tenant or use another store.

## Authentication

- **Password accounts**: username (3–40 characters: `a-z`, `0-9`, `_`, `-`, stored lowercase), password 12–128 characters. No public password reset.
- **PIN for members** (optional): with `memberPin: 6` in `src/project/config.ts`, members sign in with a PIN of exactly that many digits and admins keep a password. `/login` asks for the PIN with a number keyboard and links to `/login?admin=1` for admins. Changing a role asks for a new password or PIN in the same step, so a PIN never opens an admin account.
- **First account**: the first registration becomes `admin`. The check and the insert are atomic. Finish setup before you share the URL.
- **Setup code** (optional): when the Worker has a secret `SETUP_CODE`, `/setup` asks for it and a wrong code counts as a failed attempt. The web installer sets it and opens `/setup#setup=<code>`; the page takes the code out of the address bar. Without the secret nothing changes. It is not in `.dev.vars.example`, so dev and tests never ask for it.
- **More accounts**: admins create them in `/admin/users` with a temporary password. The user must change it at first login. An admin may also give each account a display name, there or later (**Ubah nama**); its owner can change it on their profile. With the setting **Pendaftaran publik** (`auth.publicSignup`, in `/admin/settings`) turned on, anyone can also register as `member` at `/signup`, and then sees all that members see. It is off by default. An app whose members see private data should close it for good ([Project overrides](#project-overrides)).
- **An open admin session is not enough** to get an admin password. With the setting **Minta kata sandi saat mengubah akun admin** (`auth.confirmAdminChanges`, on by default), the server asks for the acting admin's own current password (`current_password` in the body) when an admin sets their own or another admin's password on the users page, makes somebody an admin, or adds an admin. Otherwise whoever finds a signed-in browser could set a password and pass every "enter your password again" check, such as the backup's. Turning the setting off asks for it too. Resetting a member's password never does. Five wrong passwords block that session for up to 15 minutes; signing in again starts anew, so nobody locks the owner out. Wrong current passwords in the password change under **Profil saya** count together with them, for members too and whatever the setting. An admin who only signs in with Google has no password to give: another admin sets one, or [Admin recovery](#admin-recovery) does, which also helps who forgot it. A plugin asks the same way with `confirmAdmin` (`features/auth/server.ts`); one that makes admins or sets their passwords itself (`insertAccount`, its own SQL) must call it.
- **Deactivate or delete.** Deactivating keeps the account and its notes. Deleting is permanent and also removes the user's notes and sessions. An admin deletes other accounts in `/admin/users`, never their own there. The last active admin cannot be deactivated or demoted.
- **Delete my own account** (optional): with `deleteOwnAccount: true` in `src/project/config.ts`, **Profil saya** shows **Hapus akun**. The person types HAPUS, and gives the password (or PIN) too when the account has one it can sign in with; an account without one (Google, a code) confirms with the word alone. It removes what an admin's deletion does, plugins' `userDeleted` included, ends all sessions, and signs out. The last active admin is refused, and so is an account that history a feature must keep points at. Wrong passwords are limited to 5 in 15 minutes. Without the option the server answers 404 (`DELETE /api/auth/account`).
- **Sessions**: HttpOnly cookie `<app_name>_session`, SameSite=Lax, Secure on HTTPS, 7 days. The database stores only a SHA-256 hash of the token. Logout revokes the current session. A password change or reset, a role change, or deactivation revokes all sessions of that account.
- **Session length** (optional): `sessionDays: 90` in `src/project/config.ts` makes a session last that many days, 1 to 400 (browsers keep no cookie longer). A session in use then also lasts longer: once a tenth of the length has passed, the next page load or signed-in API request starts it again, row and cookie together, so only somebody who stays away for about that long signs in again. That is about ten small writes per session per length, not one per request; the check adds one row read to a request. Without the option a session ends 7 days after signing in, used or not, and nothing extra is read or written (`sessionDays: 7` is seven days that renew). A plugin's own page outside `/app`, `/admin`, and `/api` takes part when it asks `sessionStatus(c)` (`features/auth/http.ts`) instead of `db.authStatus(sessionToken(c))`. There is no upper limit on a session that stays in use: for shared devices keep the default.
- **Rate limit**: in a 15-minute window, 5 login or registration attempts per client, and 50 failed logins per username from all clients together (so failures from elsewhere cannot lock the owner out); with `memberPin`, 10 per username, since a PIN has few values. A client is its IP address; an IPv6 client is its whole /64 network. A successful login clears the counters. Stored in the database.

### Google login (optional)

Create a **Web application** OAuth client in [Google Auth Platform](https://console.developers.google.com/auth/clients). Register the exact redirect URI `https://<your-domain>/api/auth/google/callback`; for local development register `http://localhost:<dev-port>/api/auth/google/callback` too. Configure the consent screen and test users if the Google app is in testing mode.

In **Admin → Pengaturan → Login Google**, save the Client ID and Client Secret, enable Google login, and click **Simpan**. **Panduan konfigurasi** opens a right-hand sheet (full width on mobile) without leaving the form or discarding unsaved edits. It explains Google Console setup and shows this site's exact callback URI. No Google environment variables are used. The secret is encrypted using the existing `SETTINGS_KEY` and is never returned by settings APIs. Back up that key with the database. Until enabled with both credentials saved, Google routes are unavailable and the button is hidden.

Finish normal first-admin setup, then let people in one of two ways:

- **Add them by their Google email** on the users page. This needs the [Google-only member mode](#google-only-member-mode) and works while signup is closed.
- **Turn on Pendaftaran publik**: anybody with a Google account then becomes a member at the first login and sees all that members see. A project that hides the setting has no such switch, and the settings page, the guide, and the users page then name only the first way.

Google Settings says so while public signup is closed; enabling Google never opens registration automatically. A new Google identity nobody added then sees “Pendaftaran ditutup. Hubungi admin untuk membuat akun.” (in Google-only mode: to ask an admin to add its Google email) instead of a generic OAuth failure. Linked accounts can still sign in when signup is closed. Google never creates the first administrator. In the default login mode a new Google account's username comes from its email: `Budi.Santoso+kerja@gmail.com` becomes `budi-santoso`, then `budi-santoso-2` and so on when taken; it is set once and does not follow later email changes. It is random (`google_…`) when the email gives fewer than three usable characters, or when the project formats usernames itself (`username.normalize`). The username is visible to whoever sees account names, and for a Gmail address it nearly gives away the email. Accounts are not joined by email unless the project turns that on ([below](#one-account-per-verified-email-optional)). Google-only accounts start without a usable password; in the default login mode an administrator may assign a temporary password using the existing reset flow.

Google's profile name and photo are stored separately from the internal login username. Greetings and the account menu use the display name and Google photo (initials if unavailable). **Profil saya** opens `/app/profile` or `/admin/profile`: name, username, read-only email, role and join date are displayed as account details. Editing the name and changing the password open dialogs without leaving the profile; a successful password change still revokes sessions and requires login again. Once edited, Google login does not overwrite the name; it still refreshes the photo and verified contact email. Existing Google accounts receive their photo and email on the next Google login. Accounts without an email show “Belum tersedia”. No photo upload or email editing.

Admin user lists display the profile name (username fallback) and contact email. Search matches name, email and internal username; sorting the user column follows the displayed name. Verified Google contact email is stored in `users.profile_email`, separately from a project's login email. The profile password-change action is hidden for accounts without a password.

Admin reset-password dialogs identify the user by name and email and offer **Generate acak** for a cryptographically random temporary password. Generation fills the field without saving; submit **Reset kata sandi** to apply it. The user must replace the temporary password on their next password login.

The redirect flow uses PKCE S256 and ten-minute, single-use, browser-bound state. Only verified Google email is accepted; identity is Google's `sub`, not email (which only `accountPerEmail` uses, for a new `sub`). Google tokens are used server-side and discarded, and login creates the starter's normal session. No popup, provider registry, Google API access or refresh-token storage. See [Google's server flow documentation](https://developers.google.com/identity/protocols/oauth2/web-server).

### One account per verified email (optional)

By default a new Google identity always gets its own account, also when another account has the same email. With `accountPerEmail: true` in `src/project/config.ts` it joins the **member** account that already proved that address. This is for a project that also signs people in another way that proves an email, such as a code by email in its own plugin: whichever comes first, both open the same account.

- **What counts as proved** is only what `auth_verified_emails` records: an address Google is the authority for, or one a plugin recorded after its owner entered a code. A login email somebody typed never counts, and neither does `users.profile_email`: Google login fills that column with any address Google reports.
- **Which Google addresses count**: `@gmail.com`, and accounts of a Google Workspace organization (the `hd` claim). For any other address (`budi@yahoo.com` on a Google account) [Google is not the authority](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token): it checked the address once, and the mailbox may have changed hands since. Joining on it would let a former owner of the mailbox into the present owner's account, or the present one into the former's. So such an address is neither recorded nor joined, and that person has two accounts if they use both ways to sign in.
- **Refused, with no new account**: an address of an admin's account, of a deactivated account, or one that two accounts proved. The login page then shows its general Google error. An account that must still change a temporary password is refused too, as for any Google login.
- Joining creates no account, so it works while public signup is closed. It keeps the account's role, data, and password.
- Addresses are compared trimmed and in lower case (`emailValue`). Dots and `+tag` in a Gmail address are not folded: `budi.s@gmail.com` and `budis@gmail.com` count as two addresses.
- When a Google account's address changes, the old one stops counting at its next login, unless a code proved it too. Google accounts from before the option was turned on count from their next Google login.

A plugin uses the same record inside its own transaction, after it has checked the code (send the code to `emailValue(typed)`, so what is proved is what is stored):

```ts
import { NO_PASSWORD, accountByVerifiedEmail, addSession, insertAccount, recordVerifiedEmail } from '@/features/auth/server'

const found = accountByVerifiedEmail(sql, email) // an account, a refusal to show, or null
if (found && 'error' in found) return found
const account = found ?? insertAccount(sql, username, NO_PASSWORD, 'member', false)
if ('error' in account) return account
recordVerifiedEmail(sql, account.user.id, email)
addSession(sql, account.user.id, tokenHash)
```

`NO_PASSWORD` marks an account without a password, like a Google one: no password opens it, and its profile offers no password change. It is also the only kind of member account `insertAccount` makes in Google-only mode (below).

### Google-only member mode

The default **Mode login** (`auth.loginMode = password`) keeps password login and optional Google login. To allow passwords only for administrators:

1. Configure, enable and save **Login Google** first.
2. In **Akun & Login**, choose **Google-only untuk pengguna**, then save. The server requires enabled Google, Client ID and a decryptable Client Secret. Google cannot be disabled or its credentials removed until the mode is changed back.
3. Add members by their Google email on the users page (below). Or enable **Pendaftaran publik**, where the project has that switch: every new Google identity then becomes a member. It never opens username/password registration in Google-only mode.

`/login` then shows Google login and **Masuk sebagai admin**; the latter opens the admin password form at `/login?admin=1`. `/signup` redirects to login. First-admin setup and the existing admin recovery command remain available. Member password login, password changes, password-account creation and password resets are rejected by the server, not merely hidden. On the users page **Tambah pengguna** asks for a member's Google email in the place of a username and password; an admin still gets a temporary password. Admin password management is the same as in the other mode.

**Add a member by Google email.** An admin enters the address and, if wanted, a name (`POST /api/admin/users` with `{ google_email, display_name? }`, in this mode only). This works while signup is closed. The account has no password and waits, shown as **Menunggu login Google pertama**, until the first Google login with that address takes it over: Google's `sub` is bound to it, and the address is used up.

- **Only an address Google is the authority for** takes an account over: `@gmail.com`, or an account of a Google Workspace organization, the same rule as `accountPerEmail` ([why](#one-account-per-verified-email-optional)). Another address (`budi@yahoo.com`) can be entered but never works, since only the login tells whether an organization owns it. The person then gets the same answer as somebody nobody added.
- Addresses are compared trimmed and in lower case; dots and `+tag` count. An address is refused when it already waits, or when another account has it as its login, contact, or proved email. For a wrong address, delete the waiting account and add it again.
- The account is always a member, and cannot be made admin while it waits. A deactivated or deleted one cannot be taken over. A waiting address never opens an account that has a password or a Google identity.
- **Back in the password mode** the accounts keep waiting: a Google login still takes them over while Google login is on. **Reset kata sandi** turns one into a password account instead, and Google no longer opens it.
- Addresses are in `auth_google_waiting`, which is in the backup and loses its row with the account.

The mode closes passwords, not other ways to sign in that a project's plugin adds. `insertAccount` refuses a member with a password in this mode and accepts one with `NO_PASSWORD`, so a plugin with a login by a code keeps making accounts and signing members in. Whether it should follow **Pendaftaran publik** is for that plugin to check; `insertAccount` does not.

**Cutover warning:** enabling this mode ends all member sessions, but preserves accounts, passwords, identities and data. Password-only members have no login path until the mode is changed back; there is no automatic linking to a password account (`accountPerEmail` joins only accounts that proved their email). A linked Google member's old temporary-password requirement is ignored while Google-only mode is active and restored if the mode changes back. Review existing accounts before enabling the mode. Protect `SETTINGS_KEY`: an unreadable Google secret stops Google login, though the admin password path remains available.

### Password hashing and the Free plan

Hashes use PBKDF2-HMAC-SHA256 with **100,000 iterations**, a 16-byte salt, and a pepper. **Cloudflare Workers in production reject PBKDF2 above 100,000 iterations.** Local `wrangler dev` and tests do not enforce this limit, so a higher value passes every local check and then breaks login after deploy. A test pins the value at or below 100,000.

To make up for the iteration cap, the password is first passed through HMAC-SHA256 with the secret `AUTH_PEPPER`. A database leak without the secret cannot be cracked offline.

- The stored format is `pbkdf2-sha256$<iterations>$<salt hex>$<hash hex>`. When the iteration setting changes, users are rehashed at their next login.
- `AUTH_PEPPER` must have at least 32 characters. Without it, registration, login, and password changes fail with 500. The public site keeps working.
- **Back up the production pepper.** If you lose it, every stored password is invalid.

### Admin recovery

**From the browser, with a recovery code (opt-in).** For an admin who cannot sign in, not even remembering the name. Only the owner of the Cloudflare account can turn it on, by giving the Worker an `ADMIN_RECOVERY_CODE` secret; without it `/recover` and its API answer 404.

```sh
bun run auth:recovery-code --hours 1 --url https://app.example.com
```

- The code is `<expiry, Unix seconds>.<random>` (the random part 32 to 128 of `A-Z a-z 0-9 _ -`). The Worker refuses it once expired, when its expiry is more than 24 hours ahead, and after it was used once (it stores only its SHA-256, in `auth_recovery_codes`). The script stores it with `wrangler secret put` and prints the link.
- The link is `https://<app>/recover#recovery=<code>`. The page fills the code in and takes it out of the address bar at once. A visitor can also type the code.
- With a valid code the page lists the active admins; the holder picks one and sets its name (username, or email when the project signs in by email) and a new password. Using the code, the change, and ending that admin's sessions happen in one transaction. Members and inactive admins cannot be recovered, and a wrong, expired, or used code gets the same answer whether or not any account exists. Attempts are limited per client (5 in 15 minutes).
- Delete the secret afterwards: `bunx wrangler secret delete ADMIN_RECOVERY_CODE`.
- It is not in `.dev.vars.example`, so dev and tests never have it (local dev loads only the secrets in `secrets.required`).
- The web installer checks `capabilities` in `GET /api/version`: `admin-recovery` means this build has `/recover`. It then sets the secret through the Cloudflare API and opens the link.

**From a terminal.** There is no public reset endpoint besides the one above. Stop `dev` and `preview` first, then:

```sh
ADMIN_USERNAME=admin ADMIN_PASSWORD='temporary-password-123' bun run auth:recover
# Deployed data (needs Cloudflare credentials and a deployed Worker):
ADMIN_USERNAME=admin ADMIN_PASSWORD='temporary-password-123' bun run auth:recover --remote
```

A project that signs in by email sets `ADMIN_EMAIL` instead of `ADMIN_USERNAME`. This only works for an existing admin. It sets a temporary password, reactivates the account, and revokes all of its sessions. Locally it reads `AUTH_PEPPER` from `.dev.vars`. Do not leave the password in shell history.

## Language

The starter's own screens, API errors, and emails are in Indonesian. A project for Malaysia gets them in Malay:

```ts
// src/project/config.ts
export default { appName: 'Nicostore', locale: 'ms-MY' } satisfies ProjectConfig
```

- `locale` is fixed at build time (restart `bun run dev` after changing it). It also sets `<html lang>`, the dates, and the number notation (`1,234.50` instead of `1.234,50`, also in `NumberInput`). There is no language switcher. The time zone and the currency do not follow it.
- In the starter's source, the Indonesian text is the key: `t('Simpan')` from `@/locale`, `t('Hapus {name}?', { name })` with a variable, `rich(...)` (`src/ui/rich.tsx`) with an element inside the sentence. The Malay is in `src/locale/ms-MY.ts`; a build without it does not carry the file.
- `tests/locale.test.ts` fails when a text has no Malay, when a translation is no longer used, and when common Indonesian words appear outside `t`. Tests always run in Indonesian, also in a project with another locale.
- A project writes its own text directly in its language, without `t`.

Why it works this way: `docs/decisions/0004-build-time-locale.md`.

## Settings

Options that apply to the whole app and that an admin may change without a deploy. A feature **declares** its settings in code. The database stores only the values that were saved. `/admin/settings` builds its form from the declarations. A setting nobody has saved uses its `default`, so adding one needs no migration and no seed. Design and reasons: [docs/settings/SPEC.md](docs/settings/SPEC.md).

### Declare a setting

Create `src/features/<name>/settings.ts`. It is found automatically; there is no list to edit.

```ts
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'attendance', title: 'Absensi', order: 300 }],
  settings: {
    'attendance.startTime': { section: 'attendance', type: 'time', label: 'Jam masuk', default: '08:00', max: '12:00' },
    'attendance.grace': {
      section: 'attendance', type: 'number', label: 'Toleransi (menit)', description: 'Terlambat dihitung setelah toleransi.',
      default: 10, min: 0, max: 60, integer: true,
      validate: (value) => (value % 5 ? 'Gunakan kelipatan 5.' : null),
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}
```

The `declare module` block is what gives `getSetting` the type of each key. Leave it out and the key is a type error.

- **Key**: `<feature>.<name>`, camelCase (`auth.publicSignup`).
- **Section**: `{ id, title, description?, order, toggle? }`. The form sorts sections by `order`, then `id`. The starter uses multiples of 100 (`site` is 0, `auth` is 100), so a project can add its own in between. A file may add a setting to a section declared in another file. `toggle` names a boolean setting of the section that turns its feature on: while it is off, the form shows only that setting (Login Google, Akses MCP).
- A disabled plugin's settings are hidden: not on the form and not saved, still readable with their defaults.
- **Every setting**: `section`, `type`, `label` (Indonesian), optional `description`, `default`, `public`, `hidden`, and `validate` (an extra rule that returns an Indonesian message, or `null`).
- **Types**:

| `type` | Value | Options |
|---|---|---|
| `text` | string | `required`, `maxLength` (200), `pattern` |
| `textarea` | string | `required`, `maxLength` (10,000) |
| `number` | number | `min`, `max`, `step`, `integer` |
| `boolean` | boolean | none (a switch) |
| `select` | string | `options: { value, label }[]` |
| `multiselect` | string[] | `options`, `min`, `max` |
| `time` | `HH:MM` | `min`, `max` |
| `secret` | string | `env`, `maxLength` (4,096). See [Secrets](#secrets) |

- **The file must be pure**: no React, Hono, database, or `cloudflare:*` imports. Both the admin bundle and the Durable Object import it.
- A mistake in a declaration throws when the app starts: a duplicate key or section, an unknown section, a malformed key, a default that fails its own rules. `src/features/settings/settings-registry.test.ts` imports the real registry, so CI catches it.

### Read a setting

Inside a feature's `server.ts`, which runs in the Durable Object:

```ts
import { getSetting } from '@/features/settings/read'

const grace = getSetting(storage.sql, 'attendance.grace') // number
```

It reads SQLite directly (no cache) and falls back to the default when nothing valid is saved, for example after an option was removed from the code. Import from `settings/read`, not `settings/server`: the latter imports the auth module for its admin checks, and `features/auth` itself reads settings.

**Another Durable Object class cannot read the table.** Settings live in the SQLite of `Db`. If your project has a second class with its own storage (a per-user chat object, say), give `Db` an RPC method that reads what that object needs and have it call the method when it needs the values (see `aiConfig()` on the `usecase/ai-agent-meal-helper` branch, which also decrypts a secret inside `Db` before handing it over).

### Public settings

`public: true` makes a value readable without logging in: `GET /api/auth/settings` returns it, every page request has it in `c.get('publicSettings')` (unless a `routes/public/*.tsx` file opts out with `export const publicSettings = false`), and the SPAs get it embedded in the page (`getPublicSettings()` in `src/ui/site.ts`). The starter uses it for `site.title` (header, footer, page title) and `auth.publicSignup`. Only mark a value public if it is fine for anyone to see.

### Secrets

For API keys and similar values:

```ts
'ai.openaiKey': { section: 'ai', type: 'secret', label: 'OpenAI API key', env: 'OPENAI_API_KEY' },
```

```ts
import { getSecret } from '@/features/settings/server'

const key = await getSecret(storage, env, 'ai.openaiKey') // string | null, server code only
```

Pass `this.env` from the `Db` method into your feature function, as `register` gets its pepper.

- **Write-only.** No route, listing, or form ever receives the value, only whether it is set. A secret cannot be `public` (a type error).
- **Encrypted** in the database with AES-256-GCM. The key is the Worker secret `SETTINGS_KEY` (64 hex characters; `bun run dev` and `bun run deploy` create it). If it is lost, the saved secrets become unreadable: enter them again in `/admin/settings`. If it is missing or malformed, saving a secret is refused and `getSecret` throws; other settings keep working.
- **`env`**: when that environment variable is set, it wins and the form shows the secret as "Diatur lewat environment" and locked.
- **`clearOn`**: keys of the settings the secret belongs to (`'mail.password'` has `clearOn: ['mail.host', 'mail.username']`). A save that changes one of their values (a reset to the default counts) without setting the secret too deletes the saved secret, so it never goes to a server it was not meant for. The form says so before saving.

### Project overrides

A project that builds on the starter changes starter defaults in `src/project/settings.overrides.ts`, a file the starter does not have, so merging the starter never conflicts with it:

```ts
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'site.title': { default: 'Ruang' },
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
```

Only `default`, `label`, `description`, and `hidden` can be overridden. A new default must pass the setting's own rules.

`hidden: true` here does more than take the setting off the form: it **fixes the setting at its default**. A value saved before the project hid it, or brought by a restored backup, is ignored by every read, so no app keeps a switch turned on that no admin can see. The row stays in the database and counts again if the project stops hiding the setting. A hidden secret is read from its `env` only. A setting that is `hidden` in its own declaration is different: the plugin keeps its own data there (`brand.*`), and reads give the stored value.

### Behaviour to know

- The form saves one section at a time, all or nothing: one invalid field saves none of them. The last save wins when two admins edit at once. "Reset ke default" deletes the saved row.
- A key removed from the code leaves its row in the database, ignored. A renamed key is a new key; the old value is not carried over.
- Not included: per-user preferences, options loaded from the database, a change history, `SETTINGS_KEY` rotation.
- To test code that reads settings, build a registry with `buildRegistry` and pass it as the last parameter (see `src/features/settings/settings.test.ts`).

## Logo and app

The `brand` plugin gives every project a logo and an installable app, set on the admin page "Logo & aplikasi"
(`/admin/brand`). Design: `docs/brand/SPEC.md`.

- **Logo** (any shape, optional dark-theme version): shown in the sidebar (with or without the site's name), above the
  account screens, and in the starter's public header. Stored as uploaded up to 256 KB; an SVG becomes a PNG in the
  admin's browser (an uploaded SVG is never served).
- **Icon** (square, at least 512×512): the browser draws the favicon, the Apple touch icon, and the app icons
  (192, 512, and a maskable 512 on the chosen background) and uploads them. Once it exists, every page the starter
  renders links them, `/manifest.webmanifest` answers, and the account menu offers "Pasang aplikasi" (the browser's
  install dialog, or instructions on iPhone and iPad). There is no service worker: the app still needs the network.
- Files live in the Durable Object database (`brand_assets`) and in backups, and are served at `/brand/<name>?v=<version>`
  with a year-long cache. Their versions and the options are hidden public settings (`brand.*`).
- The installed app opens `startUrl` from `ProjectConfig` (default `/app`). A project document that renders its own
  `<head>` adds `<BrandHead settings={...} />` from `@/features/brand/head` and reads the logo with `brandOf()` from
  `@/features/brand/brand`.
- A project with its own logo or manifest disables it: `disabled: ['brand']`. Pages then render as before.

## Backup

Admins download the database as one `.sql` file from `/admin/backup` (password asked again): either **full** (schema and rows) or **schema only** (every table, index, trigger and view, with only the `_migrations` rows so a loaded copy does not rerun migrations; file name `backup-<app>-schema-<time>.sql`). Spec and design decisions: [docs/backup/SPEC.md](docs/backup/SPEC.md).

### What is in the file

- Schema and rows of every table, found in `sqlite_master` at backup time, so a project's own tables are included with no change. Tables of SQLite, Cloudflare (`_cf_*`), and local miniflare (`__miniflare_*`) are skipped.
- Only the schema of short-lived tables: `ROWLESS_TABLES` in `src/features/backup/dump.ts` (`auth_sessions`, `auth_attempts`, then each plugin's `rowlessTables`). A project declares its own in its plugin.
- `_migrations` and `sqlite_sequence` rows, so a loaded copy does not rerun migrations and keeps its `AUTOINCREMENT` counters.
- Password hashes and encrypted secret settings as stored. They only work with the same `AUTH_PEPPER` and `SETTINGS_KEY`. With other secrets, use `bun run auth:recover` for a login and re-enter the secret settings.

```sh
sqlite3 copy.db < backup-starter-20261113-081502.sql   # load it
```

The file ends with `COMMIT;`. A download that was cut off has none, so `sqlite3` rolls it back instead of loading half. Loading the file into the local dev Durable Object (`.wrangler/state`) is not automated. To restore production after a mistake, use Durable Object point-in-time recovery (30 days), not this file.

### The write lock

The dump is read in chunks, so `Db` holds back writes while it runs. That gives a consistent snapshot:

- Every `Db` method that writes runs inside `this.#lock.write(...)`, including writes only to short-lived tables. Reads never wait.
- During a backup a write waits for it, at most 10 s, and then fails with `503` ("Sedang membuat backup database…"; `app.onError` maps the `DbBusy` error). A backup waits for running writes before it starts. One backup at a time (`409`).
- The object generates the dump up to 32 MB ahead of the download, then releases the lock, so for a database of that size or smaller writes wait well under a second, however slowly the admin downloads. A bigger database holds the lock while the download catches up, at most 60 s.
- `METHOD_KINDS` in `src/server/db.ts` lists every `Db` method as `read` or `write`: the class's own by hand, each plugin's from its `read`/`write` wrappers. `tests/backup-lock.test.ts` fails for a method that is not listed, and checks, with the lock held, that each write waits and each read answers. The backup tests never name the class. Durable Object handlers on the class (`fetch`, `alarm`, `webSocketMessage`, …) are listed too: an `alarm` that writes must use the lock like any write. The test calls handlers inside the object instead of over RPC.
- Limits live in `LOCK_LIMITS` (`src/server/lock.ts`). Tests lower them per object with `lockOf(instance).limits` (`lockOf` from `@/server/db`).

## Email (SMTP)

The `mail` plugin sends email through the project's own SMTP server, set by an admin in `/admin/settings` > Email (SMTP): host, port, TLS or STARTTLS, user, password (a [secret](#secrets), deleted when the host or user changes), sender address and name. "Kirim email tes" sends one message with the saved settings and shows the server's answer. Mail is off until it is turned on and the host, sender, and password are saved.

Send mail from a feature through the outbox (`features/mail/server.ts`):

```ts
import { enqueueMail, mailEnabled } from '@/features/mail/server'

// In server.ts, inside the transaction that writes the data the mail is about:
if (mailEnabled(sql)) enqueueMail(sql, { to, subject, text, html, ref: `myfeature:invite:${id}` })
```

```ts
// In the route, after the write: deliver without making the answer wait.
c.executionCtx.waitUntil(database(c.env).mailDeliver())
```

- **Together or not at all.** `enqueueMail` writes a row to `mail_outbox` in the caller's transaction, so the data and its mail are saved together. `mailDeliver` claims due mail under the backup lock, talks to the server outside it, and records the result under the lock again.
- **Retries.** A temporary failure (4xx, no connection, sign-in refused) is tried again after 1 min, 5 min, 30 min, 2 h, and 6 h, then marked failed; a 5xx refusal of a message fails it at once. Settings that are incomplete or a password that cannot be read leave mail waiting, without counting a try. `mailStatus(sql, ref)` gives the latest status for a UI.
- **No alarm of its own**: a project has at most one `alarm` hook. Retries happen at the next `mailDeliver`; a project that has an alarm calls `deliverDue(ctx)` from it and schedules itself at `nextMailDue(sql)` too.
- **Not in backups** (`rowlessTables`): bodies can hold one-time links. A restore drops unsent mail. Sent and failed mail keeps only its metadata, for 30 days.
- **The server**: Cloudflare blocks port 25, so use 465 (TLS) or 587 (STARTTLS). Connections come from Cloudflare's addresses, which change: the server must accept them with AUTH, not an IP allowlist, and present a valid TLS certificate. SPF, DKIM, and DMARC for the sender's domain are set on the mail server's side.

## MCP (AI apps)

An admin can let AI apps such as Claude and ChatGPT use accounts of this site through the Model Context Protocol. It is off by default. The user approves each connection on a consent page; the app then acts as that user, with that user's rights, and nothing more. Spec, choices and evidence: [docs/mcp/SPEC.md](docs/mcp/SPEC.md) and [docs/mcp/PLAN.md](docs/mcp/PLAN.md).

### Turn it on

1. `/admin/settings`, section **Akses MCP**: set **URL dasar aplikasi** to the public HTTPS origin (`https://app.example.com`; plain HTTP only for `localhost`), choose **Klien yang diizinkan**, switch **Aktifkan MCP** on, save. **Yang boleh memakai MCP** keeps it to admins only (members then see a refusal at consent and no sidebar entry). The guide on that page shows the address to give the AI app (`<base URL>/mcp`) and lists what is still missing when MCP is on but cannot run.
2. A user opens the AI app, adds the address as a connector, and approves on the consent page. **Koneksi MCP** in the sidebar (`/app/mcp`) shows the steps for each allowed app, with the address filled in, and lists their connections and revokes any of them.

Clients: **Claude** and **ChatGPT** (pinned client identifiers and callbacks), **Gemini** (restricted registration for Google's OAuth relay), **Coding agent** (native OAuth registration and pinned Claude Code/Codex metadata), and **MCP Inspector** (development only). Each must be enabled by an admin. Coding agents can register supported localhost callbacks with changing ports; the server does not fetch external client metadata. Protocol: JSON over `POST /mcp`, stateless, MCP 2025-11-25 with SDK-negotiated older revisions; OAuth authorization code with PKCE. See the PLAN log for actual client verification.

To connect a coding agent, enable **Coding agent** and configure its Streamable HTTP server URL (`<base URL>/mcp`). Complete the browser approval if it supports OAuth. For agents that do not, open **Koneksi MCP**, click **Buat token** at the top (or at the end of the app's steps), give the token a name if you like, choose read-only or read and write and how long it lives, and click **Buat token** in the dialog. The dialog then shows the token and the ready command or configuration for Claude Code, Codex and other apps. Copy the token when it is displayed (only once); the dialog stays open until you confirm that you did. Configure the client to send `Authorization: Bearer <token>` with every MCP request. Store the value as a local secret, never in shared project configuration. The token expires after 7, 30 (default) or 90 days, or after a year when it is read-only; it cannot be refreshed, and can be revoked from the same page.

To try it locally with the MCP Inspector (2.x): enable the `inspector` preset with the base URL `http://localhost:5173`, then give the Inspector a static client, because it cannot register itself here. Put `{ "mcpServers": { "local": { "type": "streamable-http", "url": "http://localhost:5173/mcp", "oauth": { "clientId": "mcp-inspector-dev", "scopes": "mcp:read mcp:write" } } } }` in a file and run `MCP_INSPECTOR_SECRET_STORE=memory npx @modelcontextprotocol/inspector --web --catalog <file>` (the `memory` setting matters on a machine without an OS keychain, where the Inspector would otherwise lose its tokens). Open the URL it prints in a browser signed in to the app, connect, and approve.

### What a connected app can do

A grant has `mcp:read` or `mcp:read mcp:write`; the user sees which on the consent page. Starter tools: `notes.list`, `notes.get` (read), `notes.create`, `notes.update`, `notes.delete` (write), and `auth.me` (read, safe account fields). They call the same RPC methods as the browser routes, so ownership, validation and limits are the same; a note of someone else answers like a missing one. A tool the grant or role does not allow is not listed and answers like one that does not exist.

Browser only, never a tool: passwords and sessions, account and role changes, settings and secrets, backup, and connection management.

### Pause, revoke, invalidate

- **Pause**: turn the setting off. Every call and token request answers 404; nothing is revoked, so connections work again when it is turned on. **Hanya admin** pauses members' connections the same way.
- **Revoke**: a user revokes their own connections on `/app/mcp`; an admin uses **Cabut semua koneksi** in the settings guide (it also drops pending consents). Takes effect on the next call.
- **Invalidated by themselves**: a grant stops working when the user changes or resets their password, their role changes, the account is deactivated or deleted, the base URL changes, or the list of allowed clients changes (adding or removing any client ends every grant, because each grant is bound to the whole list). A browser logout does not end a connection.
- A backup keeps the MCP tables' schema but none of their rows, so a restored database has no connections.

### Limits

OAuth access token 15 minutes, refresh token rotated on each use (reusing an old one ends the grant), a grant idle for 7 days or older than 30 days ends. Manual tokens live 7, 30, 90 or (read-only) 365 days without refresh. At most 10 connections per user, 60 calls a minute per user, 30 OAuth requests a minute per IP address, a request body up to 128 KiB, one JSON-RPC message per request (a batch is refused), a result up to 1 MiB (larger is a tool error asking for less data). Calls log one Worker line (tool, user, grant, outcome, time) and never arguments, results or tokens.

### Tools for a feature

A plugin exposes an operation by default-exporting an object from `features/<name>/tools.ts`, keyed `<name>.<operation>`. The registry (`src/server/tools.ts`) validates the file at build and import time, lists only tools of enabled plugins, and runs every call through `callTool`, which checks scope and role, refuses unknown arguments, and checks the result against the output schema.

```ts
import { defineTool, toolError } from '@/server/tool'

export default {
  'resto.billGet': defineTool<{ id: number }, Bill>({
    description: 'Show one of your bills. Read-only.',
    kind: 'read', // 'write' needs the mcp:write scope
    inputSchema: { type: 'object', properties: { id: { type: 'integer', minimum: 1 } }, required: ['id'], additionalProperties: false },
    outputSchema: billSchema, // also additionalProperties: false
    parse: args => (isId(args.id) ? { id: args.id } : null), // the feature's own parser
    async run(db, user, { id }) {
      const bill = await db.restoGetBill(user.id, id) // ownership is checked in server.ts, with the user from the token
      return bill ? { data: bill } : toolError('not_found', 'Tagihan tidak ditemukan.')
    },
  }),
}
```

Never take a user ID from the arguments: `user` is the live account behind the token. Disabling the plugin removes its tools. A project plugin adds tools this way without editing `main`.

## Testing

`bun run test` runs Vitest with `@cloudflare/vitest-plugin`. On a busy machine, pass `--maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` (they override `vitest.config.ts`), and rerun any test that times out alone before changing it. The tests call the real Worker through `exports.default.fetch` and Durable Object RPC. After each test, `tests/setup.ts` wipes the `main` object and restarts all objects. (`reset()` from `cloudflare:test` does not clear Durable Object SQLite.) Helpers for same-origin requests and creating the first admin are in `tests/helpers.ts`. The tests in `tests/` also run on every project branch, so they check only the starter's plugins and migrations, never exact lists; a plugin's own tests sit in its folder.

The test pool runs the same local runtime as `wrangler dev`, so it cannot catch production-only limits like the PBKDF2 cap. Test those with a short-lived deployed Worker.

CI (`.github/workflows/ci.yml`) runs the typecheck, the tests, and the build. A project with checks of its own (tools run by Bun, say) defines a `ci:project` script in its `package.json`; CI runs it after the tests.

## Deploy

```sh
bunx wrangler login   # once per machine
bun run deploy
```

`bun run deploy` (`scripts/deploy.mjs`) first creates every R2 bucket listed in `r2_buckets` that does not exist yet (`scripts/lib/r2.ts`; R2 must be enabled on the account). Then it reads `secrets.required` from `wrangler.jsonc` (`AUTH_PEPPER` and `SETTINGS_KEY`) and lists the secrets already on the Worker. How each one is produced comes from `.dev.vars.example`, the file `bun run dev` uses. For each missing secret, the first rule that applies wins:

- **A value in the environment**: `AUTH_PEPPER=… bun run deploy`. It must be at least as long as the template's `# @min` (32 for `AUTH_PEPPER`, 64 for `SETTINGS_KEY`).
- **`bun run deploy --generate-missing`**: generates the missing secrets marked `# @generate hex32 ci` (`SETTINGS_KEY`) without asking and without a terminal, and **never prints the value**. Use it in CI. A secret without `ci` (`AUTH_PEPPER`) is not generated this way: losing it invalidates every password, so someone has to see and store it.
- **No terminal and no value**: it stops before building.
- **In a terminal**: it offers to generate a random value and shows it once, with the note from the template, so you can back it up (Cloudflare cannot show it again). Answer `n` to type your own value.

It never reuses `.dev.vars`: production needs its own values. Losing `AUTH_PEPPER` makes every stored password invalid, so back it up. Losing `SETTINGS_KEY` only makes saved secret settings unreadable; enter them again in `/admin/settings`.

Before the first deploy the Worker does not exist yet, so `wrangler secret put` creates it. If you add a secret to your project, add its name to `secrets.required` and to `Cloudflare.Env` in `src/project/env.d.ts` (on `main`: `src/cloudflare-env.d.ts`), and describe it in `.dev.vars.example` (see step 4 of "Start a new project").

`wrangler.jsonc` declares the Durable Object binding `DB` and its SQLite class. No other resources are needed. Open `/setup` right after the first deploy and create the admin.

Built files in `/assets/*` are served with `Cache-Control: public, max-age=31536000, immutable` from a `_headers` file written into `dist/client/` at build time (`scripts/lib/asset-headers.ts`); other files keep Cloudflare's default headers. A project adds its own static-asset header rules in `public/_headers`, which the build keeps verbatim before the starter's rule.

### Releases for the web installer

The web installer ([docs/decisions/0002-web-installer.md](docs/decisions/0002-web-installer.md)) deploys a release zip into a user's own Cloudflare account. Push a tag `<usecase>/v<semver>` on a `usecase/*` branch. `bun run release` does it interactively, from any branch: it lists the usecases whose `origin/usecase/*` has commits after their latest tag (or no tag yet), asks patch, minor or major for each, then tags the tip of the origin branch and pushes the tags one by one (GitHub starts no workflow for a push of more than three tags). `--dry-run` stops before tagging. By hand:

```sh
git tag resto/v1.0.0 origin/usecase/resto && git push origin resto/v1.0.0
```

`.github/workflows/release.yml` checks that the tag is on `usecase/<usecase>`, runs `check` and `test`, then `scripts/release.ts`: a clean build stamped with the usecase, version and commit; a smoke test of `GET /api/version` on `vite preview`; a check that the compressed Worker fits the free plan (3 MB); and `release/<usecase>-<version>.zip` (`worker/`, `client/`, `.dev.vars.example`, `release.json`) with its `.sha256`. `.dev.vars` is never packaged. The files are kept as a workflow artifact, and uploaded to the R2 bucket named by the repository variable `INSTALLER_RELEASES_BUCKET` when it is set. Locally: `RELEASE_USECASE=resto RELEASE_VERSION=1.0.0 bun scripts/release.ts`.

A project is listed by the installer only when it has `src/project/installer.json` with an Indonesian `title` and `description`. A project that binds a Vectorize index describes it there too, since `wrangler.jsonc` cannot: `"vectorize": [{ "binding": "VECTORS", "dimensions": 1024, "metric": "cosine", "metadataIndexes": [{ "propertyName": "product_id", "indexType": "number" }] }]`. The release refuses a binding without exactly one description, and `release.json` carries them for the installer, which creates one index per installation.

Such a project also writes its release notes, in `src/project/release-notes.md`, committed with the release: one section per version, newest first, a line `## 0.3.1` and under it plain Indonesian text (an optional intro line, then lines that start with `- `). Text before the first `## ` heading is a comment for the writer. `release.json` carries the section of the released version as `notes` (at most 2000 characters). The release stops before the build, and `bun run release` before the tag, when that section is missing or empty, on a version that comes twice, a `## ` heading that is not `MAJOR.MINOR.PATCH`, or a text that is too long. A project without `installer.json` needs no notes (`notes` is `null`).

A project in its own repository tags its releases `v<version>` (no installer package: `release.yml` builds only `<usecase>/v<version>` tags of this repository). The `websiap-release` skill covers both.

`GET /api/version` is public and uncached: `{ usecase, version, commit, migrations }`. A dev build reports `0.0.0-dev`. `migrations` are the build's migration names in order; an upgrade must ship every one of them.

## Start a new project

First pick where it lives; both keep the starter's history, so later starter changes merge (the comparison: [docs/decisions/0003-projects-in-their-own-repositories.md](docs/decisions/0003-projects-in-their-own-repositories.md)):

- **A `usecase/*` branch of this repository**: your own products and apps for the installer catalog. Starter changes are checked and merged into it automatically. Anyone who can read this repository can read it.
- **A repository of its own**: client projects, and anything private or with its own access list. Starter changes arrive as a weekly pull request; there is no installer package.

**A branch**, from any checkout of the starter:

```bash
bun run new-project --branch my-app --app-name "My App"
```

It fetches `origin`, makes `usecase/my-app` from `origin/main` in a new worktree next to the main checkout (`../<main checkout>-my-app`), installs, names the project (`init-project`, step 3 below), copies `templates/project/` into `AGENTS.project.md` and `docs/my-app/` (spec, plan, handoff, phases, prototypes), checks, runs the tests, and makes the first commit. It does not push: `git push -u origin usecase/my-app` does, and from then on GitHub Actions keeps the branch up to date.

**A repository of its own**, from a checkout of the starter:

```bash
bun run new-project ../my-app my-app --app-name "My App" --origin git@github.com:<owner>/my-app.git
```

It clones the starter's `main` into `../my-app` (which must not exist) with the starter as the remote `upstream`, then does the same steps and makes the first commit on `main`. With `--origin` it adds the project's own empty repository as `origin` and pushes. `--from` clones another starter (a URL or a path). The new repository syncs from the starter with `bun run sync-upstream` and a weekly workflow (see [Keep a project up to date](#keep-a-project-up-to-date)).

Then, for both, follow steps 2 and 4 to 6.

A copy without history (`bunx degit <owner>/<repo> my-app`) works, but can never merge the starter again.

1. Make the project with `bun run new-project` (above); it also does step 3.
2. For another starting site title or other defaults, add `src/project/settings.overrides.ts` (see [Settings](#settings)).
3. Name the project, **before the first deploy**:
   ```bash
   bun run init-project my-app --app-name "My App"
   ```
   This sets `name` in `wrangler.jsonc` and `package.json`, names the Durable Object class `MyAppDb` (`--class` to choose another name) in `wrangler.jsonc` (`class_name`, v1 migration) and in `src/durable-objects.ts`, and sets `appName` in `src/project/config.ts`, creating the file if needed (it also names the session cookie). The class stays `Db` in the source. It refuses to run on the starter's own `main`, and to rename a class that is no longer `Db` without `--force` (see [Data and migrations](#data-and-migrations)). `bun run init-project --check` only checks that the names agree and, in a project, that no file from the starter is edited (see [Change the starter from a project](#change-the-starter-from-a-project)). Local data then lives in `.wrangler/state/v3/do/my-app-MyAppDb/`.
4. Add new secrets to `.dev.vars.example`, with a comment block above each key that says what it is and what losing it costs. Directives go in that block: `# @generate hex32` fills a random value, `# @prompt` asks for it in the terminal, `# @min <n>` sets the shortest value `deploy` accepts, and `# @generate hex32 ci` also lets `deploy --generate-missing` create it without a terminal. `bun run dev` creates `.dev.vars` from the file (values already there are never changed), and `bun run deploy` reads the same rules for production. Tests give every key a fixed value, so a new secret needs no test setup. Declare its type in `src/project/env.d.ts`:

   ```ts
   declare namespace Cloudflare {
     interface Env {
       DATA_KEY: string
     }
   }
   ```
5. Keep `notes` as a reference, or turn it off with `disabled: ['notes']` in `src/project/config.ts` (its table stays; its pages, API, sidebar entry, and tests go). Do the same with `home` once the project serves its own `/`, `/app`, and `/admin` pages. Do not delete the folders: merges from the starter would conflict.
6. Run `bun run deploy`. It asks for any missing secret (see Deploy).

## Change the starter from a project

A project never edits a file that comes from `main` (only `wrangler.jsonc`, `package.json`, `bun.lock`, `README.md`, `src/durable-objects.ts`, `.dev.vars.example`, `public/favicon.ico`, and `.gitignore` are shared). Everything else goes through these (details and the reasons in [docs/plugins/SPEC.md](docs/plugins/SPEC.md)):

| To change | Use |
|---|---|
| The language of the starter's screens, errors, and emails | `locale: 'ms-MY'` in `src/project/config.ts` ([Language](#language)) |
| Name, disabled plugins, sidebar order and labels, one app instead of `/app` and `/admin` (`areas`), a bottom navigation bar on phones (`mobileNav`) | `src/project/config.ts` (`ProjectConfig`) |
| A setting's default or label | `src/project/settings.overrides.ts` |
| A value the starter computes (where login lands, accepted password formats) | a filter: `filters` in a plugin, or `src/project/filters.ts` |
| Response headers of the SPA pages (no framing by other sites, a Content-Security-Policy) | the filter `spa.headers` |
| Response headers of static files in `public/` | `public/_headers` (kept first; the build appends the `/assets/*` cache rule) |
| Colors, fonts, favicon, the loading screen | `src/project/head.tsx` (with a `theme.css` beside it) |
| The public header and footer, the 404 page | `src/project/public.tsx` (`Layout`, `NotFound`) |
| Pages whose paths come from data (CMS pages) | a fallback, `routes/public/[...path].tsx` in a plugin |
| Something in the top bar | `header` in a plugin's `client.ts`, or `src/project/client.tsx` |
| A workspace switcher at the top of the sidebar (organization, outlet) | `sidebarHeader` in a plugin's `client.ts` (it receives the brand link to keep) |
| The note on the Backup page that uploaded files are not in the file (the starter shows a general one when the Worker has an R2 bucket) | `backupNote` in a plugin's `client.ts`, shown in its place |
| A page for one task at a time (a cashier's screen): sidebar folded, no breadcrumb or search button | `focus` in a plugin's `client.ts` (a test on the path) |
| The whole layout of `/app` or `/admin` (a bottom navigation, a full-screen app) | `layout` in a plugin's `client.ts`; `starterStylesheet` in `src/project/head.tsx` to drop the starter's look there |
| What each admin may do (staff permissions) | `adminAccess` in the plugin's `plugin.ts` refuses API requests; `navVisible` in its `client.ts` hides sidebar entries |
| Data a plugin keeps outside the database when an account is deleted (R2 objects, another Durable Object) | `userDeleted` in the plugin's `plugin.ts` |
| Mail received from Cloudflare Email Routing | `email` in the plugin's `plugin.ts` (one enabled plugin at most) |
| What the SPA does at start, after the session check, offline, or at logout | `start`, `session`, `offlineUser`, `logout` in a plugin's `client.ts` |
| Signup that can never be opened, also where it was open before | `'auth.publicSignup': { hidden: true }` in `src/project/settings.overrides.ts` ([Project overrides](#project-overrides); no migration needed; the shared signup tests then skip) |
| A starter page (`/`, `/app`, `/admin`) | disable `home`, serve the path from the project's plugin |
| One page or API route of a starter plugin (the users page) | `replace: { '/admin/users': '<plugin>' }` in `src/project/config.ts`; the named plugin serves the path, or nothing does |
| Sign in by email or by a username typed another way (a phone number), a shorter shortest password, a PIN for members (`memberPin`), the names of roles | `login: 'email'` (the project's plugin adds `users.email`), `username` (label, keyboard, `normalize`), `passwordMinLength`, `roleLabels` in `src/project/config.ts`; a name per account (a plugin's own roles) from the `roleLabel` hook in its `client.ts` (docs/plugins/SPEC.md) |
| One account for somebody who signs in with Google and with a code by email | `accountPerEmail` in `src/project/config.ts`, and `accountByVerifiedEmail` with `recordVerifiedEmail` in the plugin that checks the code ([One account per verified email](#one-account-per-verified-email-optional)) |
| "Hapus akun" on the profile page | `deleteOwnAccount` in `src/project/config.ts` ([Authentication](#authentication)) |
| How long a session lasts, and that one in use does not end | `sessionDays` in `src/project/config.ts` ([Authentication](#authentication)) |
| The text of the first account's screen (`/setup`) and the login's "Lupa kata sandi?" line, for an app used by its owner alone | `authScreens` in `src/project/config.ts` |
| The account helpers the shared tests use | `src/project/testing.ts` |
| A secret or binding's type | `src/project/env.d.ts` |

**Filters** (`src/server/filters.ts`) run in plugin order, then the project's; each receives what the previous returned:

| Filter | Value, context | Default |
|---|---|---|
| `auth.passwordVerifiers` | extra stored-hash formats (`matches`, `verify`); a match is rehashed after login | none |
| `auth.loginPasswordValid` | whether a typed password (login, current password) is plausible; `password` | `passwordMinLength` (12)–128 characters |
| `auth.homeAfterLogin` | where a signed-in user lands; `user` | `/app` |
| `spa.headers` | extra response headers of `/app`, `/admin`, the account screens, and other `spaPage()` pages; `path` | none |

```ts
// src/project/filters.ts
import type { FilterFns } from '@/server/filters'

export default {
  'auth.homeAfterLogin': (path, user) => (user.role === 'admin' ? '/admin' : path),
} satisfies FilterFns
```

```tsx
// src/project/head.tsx: rendered after the starter's stylesheet, so its rules win
import { Link } from 'vite-ssr-components/hono'

export default function Head({ spa }: { spa: boolean }) {
  return <>
    <style dangerouslySetInnerHTML={{ __html: ':root{--spa-loading-accent:#2563eb;--spa-loading-accent-dark:#60a5fa}' }} />
    <Link href="/src/project/theme.css" rel="stylesheet" />
  </>
}
```

The loading screen reads `--spa-loading-bg`, `-text`, `-track`, `-accent`, each with a `-dark` variant.

If none of these covers what the project needs, add a filter or slot on `main` first (default: the old behaviour), then `bun run sync-main` on the project branch.

The rule is checked. In a project (Worker name other than `starter`), `bun run init-project --check` and `sync-main` fail when a file from the starter was modified or deleted, or a file was added inside a starter plugin's folder, compared with the merge-base with the starter (`upstream/main` in a project repository, `origin/main` on a branch), uncommitted changes included. Only `wrangler.jsonc`, `package.json`, `bun.lock`, `README.md`, `src/durable-objects.ts`, `.dev.vars.example`, `public/favicon.ico`, and `.gitignore` may differ (`SHARED_FILES` in `scripts/lib/core-edits.ts`).

## Keep a project up to date

**A project in its own repository** merges the starter's `main` from the remote `upstream`. `.github/workflows/sync-upstream.yml` does it every Monday (and from the Actions tab): it runs `bun run sync-upstream`, then opens a pull request from a `sync-upstream/<starter commit>` branch when every check passed, or an issue with the log when the merge conflicts or a check fails. CI does not start by itself on a pull request opened by the workflow's token (the job already ran the same checks); close and reopen it to run CI. A repository variable `STARTER_URL` names another starter than `https://github.com/websiap/starterkit.git`. By hand, on `main` with no uncommitted changes:

```bash
bun run sync-upstream        # fetches and merges upstream/main
```

The rest of this section holds for both: the script, its checks, and how to resolve a conflict are the same.

**A `usecase/*` branch of this repository**: after a push to `main`, GitHub Actions merges it into every project branch that merges cleanly and passes its checks (see `check-branches` below): pull the project branch. For a branch it left alone, or to merge before pushing `main`, on the project branch, with no uncommitted changes:

```bash
bun run sync-main            # merges origin/main; or `bun run sync-main main` for the local branch
```

`sync-main` and `sync-upstream` are one script: it finds the starter itself (`upstream/main` when the repository has an `upstream` remote, else `origin/main`; `scripts/lib/upstream.ts`). Before it merges, it checks that the ref is the starter (its Worker is named `starter`): a fresh `git clone` of a project has no `upstream` remote, and its `origin/main` is the project itself. Add the remote once per clone: `git remote add upstream https://github.com/websiap/starterkit.git`. `init-project --check` refuses the same ref. It merges, installs dependencies, then checks the project names and core edits (`init-project --check`), typechecks, and runs the tests. It also turns on `git rerere` for the repo, so a conflict resolved once is resolved the same way on the next branch that hits it. If the merge stops on conflicts, keep the project names (the alias in `src/durable-objects.ts`; `name`, `class_name`, and the v1 migration in `wrangler.jsonc`), commit, then run `bun run sync-main --verify`.

Before pushing a change to `main`, see what it does to every project:

```bash
bun run check-branches                 # every local usecase/* branch
bun run check-branches usecase/resto   # some of them
```

For each branch it merges the current commit into a copy in a temporary worktree (the branch is not changed), then installs, checks names and core edits, typechecks, and runs the tests. It prints one line per branch (merged, or the conflicting files, then each step's result) and the folder with the logs. Only committed changes are tested.

GitHub Actions runs the same check for every pull request to `main` and every push to `main` (`.github/workflows/check-branches.yml`): one job per `usecase/*` branch on origin, in parallel, with a table on the run's page and the logs of a failed branch as an artifact. It can also be started by hand from the Actions tab, for some branches only. After a push to `main`, each branch that merged cleanly and passed every step gets that merge pushed (`Merge branch 'main' into usecase/<x>`, a fast forward); a branch that conflicts or fails is left alone for `bun run sync-main`. A pull request or a manual run pushes nothing. Without `git rerere` there, a conflict that rerere resolves on a local `sync-main` shows as CONFLICT. The workflow is the usual way; run it locally to reproduce a failure.

## Agent skills

The steps of building a project are written once as agent skills, so any coding agent follows the same workflow. Each is a folder `.agents/skills/websiap-<step>/` with a `SKILL.md` (the open Agent Skills format: a `name` and a `description` the agent matches against the request, then the instructions). In a project they arrive with the starter and stay in step through `sync-upstream`.

| Skill | Use it to |
| --- | --- |
| `websiap-new-project` | start a project, on a `usecase/*` branch or in its own repository (`bun run new-project`) |
| `websiap-spec` | write and change `docs/<project>/SPEC.md`, the requirements and acceptance checks |
| `websiap-prototype` | build clickable HTML screens in `docs/<project>/prototypes/` before the build |
| `websiap-plan` | turn the spec into `docs/<project>/PLAN.md`, phases with exit criteria |
| `websiap-add-plugin` | build a feature as a plugin in `src/features/<name>/` |
| `websiap-handoff` | rewrite `docs/<project>/HANDOFF.md` at the end of a session |
| `websiap-sync-upstream` | merge the starter and resolve conflicts the project's way |
| `websiap-release` | tag a release |
| `websiap-orchestrator` | run many projects from one session: a briefing on all of them, and one visible worker per project (needs Herdr's `hc`; [CCS](https://github.com/kaitranntt/ccs) to pick the account) |

The documents they fill start from `templates/project/`, which `new-project` copies. Agents find the skills here:

| Agent | Reads |
| --- | --- |
| Codex, Gemini CLI, opencode, omp | `.agents/skills/` |
| Claude Code | `.claude/skills/`, a symbolic link to `.agents/skills/` |

On Windows the link needs Git's `core.symlinks` (Developer Mode or an administrator shell before cloning); without it Claude Code sees a text file and finds no skills. Instructions that hold for every task stay in `AGENTS.md` (`CLAUDE.md` imports it). `tests/skills.test.ts` checks each skill's frontmatter and length, and that the scripts and paths it names exist; it cannot check that a skill still describes what a script does, so change both together.

## Gotchas

- **Write `<Script src="/src/...">` literally in JSX.** `vite-ssr-components` finds client entries by scanning for literal tags. With a computed `src`, the build produces no client bundle.
- **`vite build` copies `.dev.vars` into `dist/<worker>/` for `preview`.** Rebuild after you create or change `.dev.vars`.
- **Tailwind `@source` needs file globs** (`../features/*/app/**/*.tsx`). A directory glob (`../features/*/app`) silently matches nothing.
- **`dev` and `preview` share local state.** Do not run them at the same time.
- **A `Db` method that writes must take the write lock**: `write(...)` in a plugin's `rpc`, `this.#lock.write(...)` on the class. Without it, a backup taken while that method runs can contain half of its change. `tests/backup-lock.test.ts` catches a method missing from `METHOD_KINDS` and a listed write that does not wait, not a method marked `read` that writes.
- **Settings files stay pure and end with the `declare module` block.** An import of React, Hono, or the database in `features/*/settings.ts` breaks the admin bundle or the Durable Object, and a missing block makes `getSetting` reject the key.
