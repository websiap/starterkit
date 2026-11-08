# Absensi

Branch `usecase/absensi`: employee attendance, a rebuild of the PHP/MySQL app `taskora-absen` on the starter below (branch `main`). Employees check in and out from their phone inside an assigned work location, with a selfie; admins manage employees, shifts, leave, and reports. The design decisions are in [docs/absensi/SPEC.md](docs/absensi/SPEC.md); the build log, test evidence, and what was not verified are in [docs/absensi/PLAN.md](docs/absensi/PLAN.md).

**Employees (`/app`, mobile-first):**

- **Absen**: a clock, a status line, and four tiles: Check In, Laporan Awal, Laporan Akhir, Check Out. A punch needs a position inside one of the employee's work locations (geofence, within a 200 m GPS accuracy) and a selfie. Late is decided by the server from the shift and a tolerance. The two work reports (photo and note) are optional and never block check-out.
- **Riwayat**: a month at a time, with the selfies and reports.
- **Lembur**: start and finish incidental overtime with an instruction, a selfie, and a GPS fix. Time after the shift end and on Sundays or holidays is counted automatically on the attendance history.
- **Izin**: file a leave request (annual, sick, special; up to 90 days; optional image attachment) and follow its status. Approved leave blocks check-in on the days it covers.
- **Akun → Wajah saya**: register a face (once, camera only, with consent). Used only when the admin requires face verification.

**Admins (`/admin`):**

- **Dashboard**: today's present, late, on leave, and not here yet, with who has not checked in.
- **Laporan**: attendance per day with filters (dates, employee, shift, status), a detail page (both punches, distance from the location, selfies, work reports, audit trail), a CSV export, and audited corrections (add a row, change times, with a required reason).
- **Karyawan, Shift, Lokasi**: master data. A new employee gets a temporary password and a profile (shift, work locations) in one step; **Reset data wajah** lets them register again.
- **Izin**: approve or reject once (a decision is final). **Pengguna**: accounts. Admins do **not** check in.
- **Pengaturan**: late tolerance, timezone (WIB, WITA, WIT), **allow picking a photo** (off: the camera is the only way), and **require face verification** (off: a selfie is enough; on: check-in and check-out must match the registered face).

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
- **Free plan.** Nothing here has been measured against the Free plan's 10 ms CPU limit with realistic data. The CSV export stops at 5,000 rows, and the date and employee filters use indexes, but treat both as untested at scale.

## Know before you rely on it

- **Location and face checks are deterrents, not proof.** Coordinates come from the browser and can be spoofed. The face match is computed on the employee's device and the server compares the numbers it receives; there is no liveness check, so a photo of a photo may pass. The setting's help text says the same.
- **Photos and face data are personal data.** A face is stored as 128 numbers (never an image), only in its own table, never returned by any API, and deleted with a reset or the account. Selfies and attachments are served only to their owner and admins.
- **Deleting an account deletes its history** (attendance, leave, reports, face data). Prefer **Nonaktifkan**. The deleted account's photos stay in R2 (a cleanup job does not exist yet).
- **Not built:** push notifications, scheduled location tracking, a live map, a PWA, cancelling a pending leave request, leave balances, PDF attachments (images only), logging in with a face (login stays username and password), and any import of taskora's data. Data from the older `zaduna-absen` app can be imported once (see below).

## Working on this branch

- Migrations use the `absensi_` prefix. Feature code lives in `src/features/{employees,shifts,locations,settings,attendance,leave,reports,face,files,common}`; tests are in `tests/` (`bun run test` runs them all inside workerd).
- To take starter updates, `git merge main` and expect to resolve: `README.md`, `src/server/{db,migrations}.ts`, `src/{app,admin}.tsx`, `src/ui/style.css` (the blue theme), `src/ui/Shell.tsx` (the `bottom-nav` layout), `src/ui/data-table/use-data-table.ts` (`extra` parameters), and `src/features/auth/admin/{Users,UserDialogs}.tsx` (small edits). The starter's `notes` example is deleted here (and its table dropped by `absensi_0007_drop_notes`): keep it deleted when git reports a conflict.

---

# Starter

A starter for small full-stack apps on Cloudflare Workers that run on the **Free plan**:

- **Public site**: server-rendered with Hono JSX. No client JavaScript.
- **`/app`**: React SPA for every logged-in account.
- **`/admin`**: React SPA for admins (user management).
- **Data**: native SQLite in one Durable Object, with named migrations.
- **Auth**: username and password, roles `admin` and `member`, cookie sessions.
- **Example feature**: `notes` on `main`. It is deleted on this branch; see the shifts, leave, and reports features for working examples.

UI text and API error messages are in Indonesian. Code and docs are in English.

Use-case branches are built on this starter:

- `usecase/absensi`: Absensi, employee attendance (geofenced check-in with selfie, shifts, leave, reports, optional face verification).
- `usecase/cms`: Ruang CMS (posts, categories, hierarchical pages).
- `usecase/ai-agent-meal-helper`: Meal Helper, an AI agent (chat, meals).

## Quick start

```sh
bun install
bun run dev   # builds .dev.vars from .dev.vars.example on first run
```

Open the printed URL. Before the first account exists, every page except the public site redirects to `/setup`. The first account becomes `admin`.

Bun is the tooling (install, scripts). The app runs on workerd, the Workers runtime, in dev, tests, and production.

## Scripts

| Command | What it does |
|---|---|
| `bun run dev` | Vite dev server with the Worker in workerd. Data persists in `.wrangler/state`. |
| `bun run check` | Type-check (`tsc --noEmit`). |
| `bun run test` | Vitest inside workerd. Each test starts with an empty database. Use this, not `bun test`. |
| `bun run build` | Production build into `dist/`. |
| `bun run preview` | Build, then serve the build locally. It shares local data with `dev`: run one at a time. |
| `bun run deploy` | Check that the Worker has every secret in `secrets.required` (sets the missing ones), build, then `wrangler deploy`. |
| `bun run auth:recover` | Reset an existing admin's password (see [Admin recovery](#admin-recovery)). |

CI (`.github/workflows/ci.yml`) runs `install --frozen-lockfile`, `check`, `test`, and `build` on every push and pull request.

## Structure

```text
src/
  index.tsx                  Hono entry: middleware, account screens, SPA areas, route registration
  renderer.tsx               HTML shell; picks the stylesheet per area
  app.config.ts              APP_NAME, PUBLIC_SIGNUP
  cloudflare-env.d.ts        Worker bindings type (Cloudflare.Env)
  server/
    db.ts                    Durable Object `AbsensiDb`: runs migrations, exposes typed RPC methods
    migrations.ts            Named migrations + runner
    list.ts                  listPage(): server-side search, sort, filter, and paging from a ListSpec
    types.ts                 Hono Env type, ServerRoute type
  features/list/contract.ts  ListPage type and the URL parameters shared by every list (q, sort, page, size, facets)
  features/<name>/
    contract.ts              Types and input validation. Safe on client and server.
    server.ts                SQL and rules. Runs only inside AbsensiDb. No Hono, no Response.
    app/  admin/             React pages for /app or /admin
    public/                  Hono JSX views for public pages
  routes/                    Thin route files only (see Routing)
    api/  public/  app/  admin/
  ui/                        Shared React code for both SPAs
    Shell.tsx                Layout and session guard used by app.tsx and admin.tsx (`sidebar` or `bottom-nav` layout)
    BottomNavLayout.tsx      Mobile-first employee layout with a fixed bottom bar and an account menu
    auth.tsx                 /login, /setup, /signup, /password
    components/              shadcn/ui components
    data-table/              DataTable + useDataTable(): list UI driven by the page URL
    theme.ts  ThemeMenu.tsx  Light / dark / system theme (class on <html>, stored in localStorage)
    shared.ts                queryClient, request(), useUnsaved(), Workspace type
    style.css                Tailwind theme for SPAs and account screens
  app.tsx  admin.tsx         /app and /admin entries (nav, layout)
  public/  style.css         Public layout, 404 view, plain CSS (no Tailwind)
tests/                       Vitest in workerd
scripts/recover-admin.mjs
docs/starter/                SPEC.md (design decisions), PLAN.md (build log)
```

Imports use the `@/` alias for `src/`.

## Routing

All three kinds of routes are file-based.

**API** (`src/routes/api/**/*.ts`): named exports `GET`, `POST`, `PUT`, `DELETE`. `index.ts` maps to the folder path. `[id].ts` maps to `:id`. Static paths register before dynamic ones. Only `index` and single-segment `[param]` are supported. Keep non-route files out of this folder.

**Public pages** (`src/routes/public/**/*.tsx`): same rules, and `public` is not part of the URL (`public/<name>/[id].tsx` → `/<name>/:id`). Render with `c.render(<View />)`. Call `c.notFound()` for a missing record so the response is a real 404. `[...all].tsx` is the 404 handler: JSON for `/api/*`, HTML elsewhere.

**SPA pages** (`src/routes/app/**`, `src/routes/admin/**`): `vite-plugin-pages`, one instance per SPA (`~app-pages`, `~admin-pages`). Each file default-exports a page component, usually re-exported from `features/<name>/app` or `admin`.

### Access rules

Enforced in one middleware in `src/index.tsx`:

| Path | Access |
|---|---|
| `/api/auth/*` | Public. Each action checks its own session where needed. |
| `/api/admin/**` | Logged in, password changed, role `admin`. |
| Any other `/api/**` | Logged in, password changed. New routes are protected by default. |
| `/app/*` | Logged in. Anonymous → `/login?next=…`. Forced password change → `/password`. |
| `/admin/*` | Same, and role `admin`. Members → `/app`. |

The middleware stores the session user in the context: `c.get('user')`. **Ownership** of a record (for example "this note is mine") is checked in `features/<name>/server.ts`, never in middleware. Return 404 for records the user does not own, so their existence does not leak.

The middleware also rejects cross-origin writes (`Origin` must match), requires JSON for writes, limits bodies to 512 KiB, and sets `Cache-Control: no-store` on API responses.

## Layering rules

- `routes/*` read the request, validate parameters with the feature's `contract.ts`, call `database(c.env).<method>()`, and map the result to JSON or a view. No SQL in routes.
- `features/*/server.ts` gets `SqlStorage` (or storage) and plain values. It must not `await` between a check and the write that depends on it. Durable Object SQL is synchronous, which is what makes those sequences atomic.
- `server/db.ts` has one line per operation that delegates to a feature. No logic there.
- Client code never imports `features/*/server.ts` or public views.
- No controller, service, or repository layers, single-implementation interfaces, or barrel files until a real need appears.

## Add a feature

Use `shifts` (plain admin CRUD) or `leave` (per-user data that an admin reviews) as the template:

1. **Migration**: append `{ name: '0004_<feature>', sql }` to `src/server/migrations.ts`.
2. **Contract**: `features/<name>/contract.ts` (types, limits, `parse<Name>()` that returns `null` for invalid input).
3. **Server**: `features/<name>/server.ts` (queries that take `userId` when data is per user).
4. **RPC**: one method per operation on `AbsensiDb` in `src/server/db.ts`.
5. **API**: `routes/api/<name>/index.ts` and `[id].ts`. Put admin-only endpoints under `routes/api/admin/`.
6. **UI**: pages in `features/<name>/app/` (or `admin/`), route files in `routes/app/<name>/`, and a nav entry in `src/app.tsx` (or `src/admin.tsx`).
7. **Public page** (optional): `routes/public/<name>/[id].tsx` + `features/<name>/public/`.
8. **Tests**: `tests/<name>.test.ts`.

**Lists.** For a table with many rows, describe it once on the server and once in the page:

- Server: a `ListSpec` (search column, sort keys, default sort, facets; see `USER_LIST` in `features/auth/server.ts`) and `listPage()` from `src/server/list.ts`. Only keys in the spec reach SQL; request values are bound parameters, and unknown ones fall back to defaults. The page size is at most 100. The RPC method takes the raw query string (`new URL(c.req.url).search`) and returns `{ items, total }`.
- Page: `useDataTable({ endpoint, facets, defaultSort })` and `<DataTable>` from `src/ui/data-table/` (see `features/shifts/admin/Shifts.tsx`; extra URL parameters such as a date range go in `extra`, see `features/reports/admin/Reports.tsx`). The view lives in the page URL (`?q=&sort=&page=&size=&status=a,b`), so refresh, Back, and shared links keep it. `defaultSort` must equal the spec's `defaultSort`.

No CSS changes are needed: Tailwind scans `features/*/app/**/*.tsx` and `features/*/admin/**/*.tsx`.

To add a shadcn component: `bunx shadcn@latest add <component>`. It goes to `src/ui/components`. Start each React file with `/** @jsxImportSource react */`, because the project default JSX runtime is Hono's (for SSR).

## Data and migrations

- `database(env)` in `src/server/db.ts` always returns the Durable Object named `main`. This is the only place that chooses the object. If a project ever needs sharding (per tenant or site), change it there.
- The `AbsensiDb` constructor applies every migration whose name is not in the `_migrations` table, in list order, inside one transaction. If one fails, the whole batch rolls back.
- **Append only.** Never edit or rename a migration that any database has applied. The Worker refuses to start on a database that records a migration name it does not know.
- Use your own prefix for project or branch migrations (`cms_0001_posts`), so merges from this starter never collide.
- Name the class after the project (here `AbsensiDb`) **before the first deploy**. Renaming it later needs a `renamed_classes` entry in the Wrangler migrations, otherwise the Worker points at an empty database. Keep the object name `main` and the migration tag `v1`. The `auth:recover` and `import-zaduna` scripts read the class name from `wrangler.jsonc`.
- Local and remote data are separate. Local data lives in `.wrangler/state/v3/do/<worker>-AbsensiDb/`. Delete that folder to start over.

## Authentication

- **Accounts**: username (3–40 characters: `a-z`, `0-9`, `_`, `-`, stored lowercase), password 12–128 characters. No email, no public password reset.
- **First account**: the first registration becomes `admin`. The check and the insert are atomic. Finish setup before you share the URL.
- **More accounts**: admins create them in `/admin/users` with a temporary password. The user must change it at first login. With `PUBLIC_SIGNUP = true` in `src/app.config.ts`, anyone can also register as `member` at `/signup`.
- **Deactivate or delete.** Deactivating keeps the account and its history. Deleting (admin only, never your own account) is permanent and also removes the user's attendance, leave, face data, and sessions. The last active admin cannot be deactivated or demoted.
- **Sessions**: HttpOnly cookie `<app_name>_session`, SameSite=Lax, Secure on HTTPS, 7 days. The database stores only a SHA-256 hash of the token. Logout revokes the current session. A password change or reset, a role change, or deactivation revokes all sessions of that account.
- **Rate limit**: 5 login or registration attempts per client IP and per username in a 15-minute window. A successful login clears the counter. Stored in the database.

### Password hashing and the Free plan

Hashes use PBKDF2-HMAC-SHA256 with **100,000 iterations**, a 16-byte salt, and a pepper. **Cloudflare Workers in production reject PBKDF2 above 100,000 iterations.** Local `wrangler dev` and tests do not enforce this limit, so a higher value passes every local check and then breaks login after deploy. A test pins the value at or below 100,000.

To make up for the iteration cap, the password is first passed through HMAC-SHA256 with the secret `AUTH_PEPPER`. A database leak without the secret cannot be cracked offline.

- The stored format is `pbkdf2-sha256$<iterations>$<salt hex>$<hash hex>`. When the iteration setting changes, users are rehashed at their next login.
- `AUTH_PEPPER` must have at least 32 characters. Without it, registration, login, and password changes fail with 500. The public site keeps working.
- **Back up the production pepper.** If you lose it, every stored password is invalid.

### Importing the old zaduna-absen data

A one-time import from the old app's phpMyAdmin dump (shifts, locations, holidays, accounts, attendance, incidental overtime; no photos). Keep the dump outside the repo: it holds password hashes.

```bash
bun scripts/import-zaduna.mjs ~/path/to/backup.sql --dry-run   # counts and what is skipped, writes nothing
bun scripts/import-zaduna.mjs ~/path/to/backup.sql             # local database (stop dev/preview first)
bun scripts/import-zaduna.mjs ~/path/to/backup.sql --remote    # the deployed database
```

Run the deploy first so the remote Worker has the migration. Re-running is safe. Imported accounts log in with their old password once and must then choose a new one (12+ characters). Details and limits: SPEC "Import from zaduna-absen".

### Admin recovery

There is no public reset endpoint. Stop `dev` and `preview` first, then:

```sh
ADMIN_USERNAME=admin ADMIN_PASSWORD='temporary-password-123' bun run auth:recover
# Deployed data (needs Cloudflare credentials and a deployed Worker):
ADMIN_USERNAME=admin ADMIN_PASSWORD='temporary-password-123' bun run auth:recover --remote
```

This only works for an existing admin. It sets a temporary password, reactivates the account, and revokes all of its sessions. Locally it reads `AUTH_PEPPER` from `.dev.vars`. Do not leave the password in shell history.

## Testing

`bun run test` runs Vitest with `@cloudflare/vitest-plugin`. The tests call the real Worker through `exports.default.fetch` and Durable Object RPC. After each test, `tests/setup.ts` wipes the `main` object and restarts all objects. (`reset()` from `cloudflare:test` does not clear Durable Object SQLite.) Helpers for same-origin requests and creating the first admin are in `tests/helpers.ts`.

The test pool runs the same local runtime as `wrangler dev`, so it cannot catch production-only limits like the PBKDF2 cap. Test those with a short-lived deployed Worker.

## Deploy

```sh
bunx wrangler login   # once per machine
bun run deploy
```

`bun run deploy` (`scripts/deploy.mjs`) first makes sure every bucket under `r2_buckets` exists (creating it if not; `scripts/r2.ts`). It then reads `secrets.required` from `wrangler.jsonc` and lists the secrets already on the Worker. For each missing one:

- **In a terminal**: it offers to generate a random value and shows it once, so you can back it up (Cloudflare cannot show it again). Answer `n` to type your own value instead.
- **In CI or without a terminal**: set the secret as an environment variable (`AUTH_PEPPER=… bun run deploy`). Without it the script stops before building.
- It never reuses `.dev.vars`: production needs its own value. `AUTH_PEPPER` must have at least 32 characters.

Before the first deploy the Worker does not exist yet, so `wrangler secret put` creates it. If you add a secret to your project, add its name to `secrets.required` and to `src/cloudflare-env.d.ts`.

`wrangler.jsonc` declares the Durable Object binding `DB` with its SQLite class and, on this branch, the R2 binding `FILES`; `bun run deploy` creates the bucket when it is missing (see Cloudflare above). Open `/setup` right after the first deploy and create the admin.

## Start a new project

1. Copy the repo: use it as a GitHub template, or `bunx degit <owner>/<repo> my-app`.
2. Set `APP_NAME` (and `PUBLIC_SIGNUP` if needed) in `src/app.config.ts`.
3. Set `name` in `wrangler.jsonc` (and the R2 bucket name) and in `package.json`. The recovery script reads the Worker name from `wrangler.jsonc`.
4. The Durable Object class is already named `AbsensiDb` on this branch. In a new project built from `main`, rename `Db` after the project before the first deploy (step 4 of the README on `main`).
5. Add new local variables to `.dev.vars.example`. `bun run dev` creates `.dev.vars` from it: `# @generate hex32` above a key fills a random value, `# @prompt` asks for it in the terminal. Values already in `.dev.vars` are never changed.
6. On `main`, keep `notes` as a reference or delete it: `src/features/notes`, `src/routes/{api,app,public}/notes`, the notes methods and imports in `src/server/db.ts`, the nav entry in `src/app.tsx`, migration `0002_notes` (only before any database applies it), and `tests/notes.test.ts`. It is already deleted on `usecase/absensi`.
7. Run `bun run deploy`. It asks for any missing secret (see Deploy).

## Gotchas

- **Write `<Script src="/src/...">` literally in JSX.** `vite-ssr-components` finds client entries by scanning for literal tags. With a computed `src`, the build produces no client bundle.
- **`vite build` copies `.dev.vars` into `dist/<worker>/` for `preview`.** Rebuild after you create or change `.dev.vars`.
- **Tailwind `@source` needs file globs** (`../features/*/app/**/*.tsx`). A directory glob (`../features/*/app`) silently matches nothing.
- **`dev` and `preview` share local state.** Do not run them at the same time.
