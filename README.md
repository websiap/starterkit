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
- **`/admin`**: React SPA for admins (users and settings).
- **Data**: native SQLite in one Durable Object, with named migrations.
- **Auth**: username and password, roles `admin` and `member`, cookie sessions.
- **Settings**: options admins can change in `/admin/settings`, declared in code and stored in the database, with write-only secrets (API keys). See [Settings](#settings).
- **Example feature**: `notes` on `main`. It is deleted on this branch; see the shifts, leave, and reports features for working examples.

UI text and API error messages are in Indonesian. Code and docs are in English.

Coding agents: read [AGENTS.md](AGENTS.md) (`CLAUDE.md` points to it).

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
| `bun run deploy` | Check that the Worker has every secret in `secrets.required` (sets the missing ones; `--generate-missing` for CI), build, then `wrangler deploy`. |
| `bun run auth:recover` | Reset an existing admin's password (see [Admin recovery](#admin-recovery)). |

CI (`.github/workflows/ci.yml`) runs `install --frozen-lockfile`, `check`, `test`, and `build` on every push and pull request.

## Structure

```text
src/
  index.tsx                  Hono entry: middleware, account screens, SPA areas, route registration
  renderer.tsx               HTML shell; picks the stylesheet per area
  app.config.ts              APP_NAME (fixed at build time; also the default site title)
  settings.overrides.ts      Optional, only in a project: change defaults and labels of settings declared elsewhere
  cloudflare-env.d.ts        Worker bindings type (Cloudflare.Env)
  server/
    db.ts                    Durable Object `Db` (exported as `AbsensiDb`): runs migrations, exposes typed RPC methods
    migrations.ts            Named migrations + runner
    lock.ts                  WriteLock: writes wait while a backup runs (see Backup)
    list.ts                  listPage(): server-side search, sort, filter, and paging from a ListSpec
    types.ts                 Hono Env type, ServerRoute type
  features/list/contract.ts  ListPage type and the URL parameters shared by every list (q, sort, page, size, facets)
  features/settings/         The settings engine: define.ts (types), contract.ts (validation), registry.ts, read.ts, server.ts, crypto.ts, admin/ (the form)
  features/<name>/settings.ts  A feature's own settings (optional; found automatically)
  features/backup/           Database download: dump.ts (SQL generator), server.ts (info, ticket, stream), tickets.ts, admin/ (the page)
  features/<name>/
    contract.ts              Types and input validation. Safe on client and server.
    server.ts                SQL and rules. Runs only inside Db. No Hono, no Response.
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
    site.ts                  Public settings embedded in the page (site title), updated live after an admin saves
    style.css                Tailwind theme for SPAs and account screens
  app.tsx  admin.tsx         /app and /admin entries (nav, layout)
  public/  style.css         Public layout, 404 view, plain CSS (no Tailwind)
tests/                       Vitest in workerd
scripts/                     deploy.mjs, setup-dev-vars.mjs, recover-admin.mjs, lib/dev-vars-template.ts
docs/starter/                SPEC.md (design decisions), PLAN.md (build log)
docs/settings/               SPEC.md and PLAN.md of the settings system
docs/backup/                 SPEC.md and PLAN.md of the database backup
AGENTS.md                    Rules for coding agents (CLAUDE.md imports it). A project adds its own in AGENTS.project.md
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

`GET /api/auth/settings` is public on purpose: it returns only settings declared `public: true`.

The middleware stores the session user in the context: `c.get('user')`. **Ownership** of a record (for example "this note is mine") is checked in `features/<name>/server.ts`, never in middleware. Return 404 for records the user does not own, so their existence does not leak.

The middleware also rejects cross-origin writes (`Origin` must match), requires JSON for writes, limits bodies to 512 KiB, and sets `Cache-Control: no-store` on API responses.

## Layering rules

- `routes/*` read the request, validate parameters with the feature's `contract.ts`, call `database(c.env).<method>()`, and map the result to JSON or a view. No SQL in routes.
- `features/*/server.ts` gets `SqlStorage` (or storage) and plain values. It must not `await` between a check and the write that depends on it. Durable Object SQL is synchronous, which is what makes those sequences atomic.
- `server/db.ts` has one line per operation that delegates to a feature. No logic there. A method that writes wraps its call in `this.#lock.write(...)`; see [Backup](#backup).
- Client code never imports `features/*/server.ts` or public views.
- No controller, service, or repository layers, single-implementation interfaces, or barrel files until a real need appears.

## Add a feature

Use `shifts` (plain admin CRUD) or `leave` (per-user data that an admin reviews) as the template:

1. **Migration**: append `{ name: '0005_<feature>', sql }` to `src/server/migrations.ts` (use the next free number).
2. **Contract**: `features/<name>/contract.ts` (types, limits, `parse<Name>()` that returns `null` for invalid input).
3. **Server**: `features/<name>/server.ts` (queries that take `userId` when data is per user).
4. **RPC**: one method per operation on `Db` in `src/server/db.ts`. Wrap every method that writes in `this.#lock.write(() => ...)` and add each new method to `METHOD_KINDS` (`read` or `write`) at the bottom of the same file (`tests/backup-lock.test.ts` fails until you do).
5. **API**: `routes/api/<name>/index.ts` and `[id].ts`. Put admin-only endpoints under `routes/api/admin/`.
6. **UI**: pages in `features/<name>/app/` (or `admin/`), route files in `routes/app/<name>/`, and a nav entry in `src/app.tsx` (or `src/admin.tsx`).
7. **Public page** (optional): `routes/public/<name>/[id].tsx` + `features/<name>/public/`.
8. **Settings** (optional): options an admin should be able to change go in `features/<name>/settings.ts`, see [Settings](#settings).
9. **Tests**: `tests/<name>.test.ts`.

**Lists.** For a table with many rows, describe it once on the server and once in the page:

- Server: a `ListSpec` (search column, sort keys, default sort, facets; see `USER_LIST` in `features/auth/server.ts`) and `listPage()` from `src/server/list.ts`. Only keys in the spec reach SQL; request values are bound parameters, and unknown ones fall back to defaults. The page size is at most 100. The RPC method takes the raw query string (`new URL(c.req.url).search`) and returns `{ items, total }`.
- Page: `useDataTable({ endpoint, facets, defaultSort })` and `<DataTable>` from `src/ui/data-table/` (see `features/shifts/admin/Shifts.tsx`; extra URL parameters such as a date range go in `extra`, see `features/reports/admin/Reports.tsx`). The view lives in the page URL (`?q=&sort=&page=&size=&status=a,b`), so refresh, Back, and shared links keep it. `defaultSort` must equal the spec's `defaultSort`.

No CSS changes are needed: Tailwind scans `features/*/app/**/*.tsx` and `features/*/admin/**/*.tsx`.

To add a shadcn component: `bunx shadcn@latest add <component>`. It goes to `src/ui/components`. Start each React file with `/** @jsxImportSource react */`, because the project default JSX runtime is Hono's (for SSR).

## Data and migrations

- `database(env)` in `src/server/db.ts` always returns the Durable Object named `main`. This is the only place that chooses the object. If a project ever needs sharding (per tenant or site), change it there.
- The `Db` constructor applies every migration whose name is not in the `_migrations` table, in list order, inside one transaction. If one fails, the whole batch rolls back.
- **Append only.** Never edit or rename a migration that any database has applied. The Worker refuses to start on a database that records a migration name it does not know.
- Use your own prefix for project or branch migrations (`cms_0001_posts`), so merges from this starter never collide.
- The class is called `Db` in the source. **A real project exports it under the project's name** (`AbsensiDb`, `RuangCmsDb`) so the Cloudflare dashboard, logs, and the data folder say which app it belongs to: `bun run init-project` (step 3 of "Start a new project") writes `export { Db as AbsensiDb }` in `src/durable-objects.ts` and sets `class_name` and the v1 migration in `wrangler.jsonc`. Everything else keeps saying `Db`, so merges from the starter do not conflict. `tests/project-identity.test.ts` fails if the export and `wrangler.jsonc` disagree. On this branch it is `AbsensiDb`; the `auth:recover` and `import-zaduna` scripts read it from `wrangler.jsonc`.
- Name it **before the first deploy**: renaming a deployed class needs a `renamed_classes` entry in the Wrangler migrations, otherwise the Worker points at an empty database. Keep the object name `main` and the migration tag `v1`.
- Local and remote data are separate. Local data lives in `.wrangler/state/v3/do/<worker>-<class>/` (`absensi-AbsensiDb` on this branch). Delete that folder to start over.

## Authentication

- **Accounts**: username (3–40 characters: `a-z`, `0-9`, `_`, `-`, stored lowercase), password 12–128 characters. No email, no public password reset.
- **First account**: the first registration becomes `admin`. The check and the insert are atomic. Finish setup before you share the URL.
- **More accounts**: admins create them in `/admin/users` with a temporary password. The user must change it at first login. With the setting **Pendaftaran publik** (`auth.publicSignup`, in `/admin/settings`) turned on, anyone can also register as `member` at `/signup`. It is off by default.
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
- **Section**: `{ id, title, description?, order }`. The form sorts sections by `order`, then `id`. The starter uses multiples of 100 (`site` is 0, `auth` is 100), so a project can add its own in between. A file may add a setting to a section declared in another file.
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
- A mistake in a declaration throws when the app starts: a duplicate key or section, an unknown section, a malformed key, a default that fails its own rules. `tests/settings-registry.test.ts` imports the real registry, so CI catches it.

### Read a setting

Inside a feature's `server.ts`, which runs in the Durable Object:

```ts
import { getSetting } from '@/features/settings/read'

const grace = getSetting(storage.sql, 'attendance.grace') // number
```

It reads SQLite directly (no cache) and falls back to the default when nothing valid is saved, for example after an option was removed from the code. Import from `settings/read`, not `settings/server`: the latter imports the auth module for its admin checks, and `features/auth` itself reads settings.

**Another Durable Object class cannot read the table.** Settings live in the SQLite of `Db`. If your project has a second class with its own storage (a per-user chat object, say), give `Db` an RPC method that reads what that object needs and have it call the method when it needs the values (see `aiConfig()` on the `usecase/ai-agent-meal-helper` branch, which also decrypts a secret inside `Db` before handing it over).

### Public settings

`public: true` makes a value readable without logging in: `GET /api/auth/settings` returns it, every page request has it in `c.get('publicSettings')`, and the SPAs get it embedded in the page (`getPublicSettings()` in `src/ui/site.ts`). The starter uses it for `site.title` (header, footer, page title) and `auth.publicSignup`. Only mark a value public if it is fine for anyone to see.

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

### Project overrides

A project that builds on the starter changes starter defaults in `src/settings.overrides.ts`, a file the starter does not have, so merging the starter never conflicts with it:

```ts
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'site.title': { default: 'Ruang' },
  'auth.publicSignup': { hidden: true },
} satisfies SettingOverrides
```

Only `default`, `label`, `description`, and `hidden` can be overridden. A new default must pass the setting's own rules.

### Behaviour to know

- The form saves one section at a time, all or nothing: one invalid field saves none of them. The last save wins when two admins edit at once. "Reset ke default" deletes the saved row.
- A key removed from the code leaves its row in the database, ignored. A renamed key is a new key; the old value is not carried over.
- Not included: per-user preferences, options loaded from the database, a change history, `SETTINGS_KEY` rotation.
- To test code that reads settings, build a registry with `buildRegistry` and pass it as the last parameter (see `tests/settings.test.ts`).

## Backup

Admins download the database as one `.sql` file from `/admin/backup` (password asked again): either **full** (schema and rows) or **schema only** (every table, index, trigger and view, with only the `_migrations` rows so a loaded copy does not rerun migrations; file name `backup-<app>-schema-<time>.sql`). Spec and design decisions: [docs/backup/SPEC.md](docs/backup/SPEC.md).

### What is in the file

- Schema and rows of every table, found in `sqlite_master` at backup time, so a project's own tables are included with no change. Tables of SQLite, Cloudflare (`_cf_*`), and local miniflare (`__miniflare_*`) are skipped.
- Only the schema of short-lived tables: `ROWLESS_TABLES` in `src/features/backup/dump.ts` (`auth_sessions`, `auth_attempts`). Add a project's own short-lived tables there.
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
- `METHOD_KINDS` in `src/server/db.ts` lists every `Db` method as `read` or `write`. `tests/backup-lock.test.ts` fails for a method that is not listed, and checks, with the lock held, that each write waits and each read answers. The list sits next to the methods so a project edits only `db.ts`; the backup tests never name the class. Durable Object handlers on the class (`fetch`, `alarm`, `webSocketMessage`, …) are listed too: an `alarm` that writes must use the lock like any write. The test calls handlers inside the object instead of over RPC.
- Limits live in `LOCK_LIMITS` (`src/server/lock.ts`). Tests lower them per object with `lockOf(instance).limits` (`lockOf` from `@/server/db`).

## Testing

`bun run test` runs Vitest with `@cloudflare/vitest-plugin`. The tests call the real Worker through `exports.default.fetch` and Durable Object RPC. After each test, `tests/setup.ts` wipes the `main` object and restarts all objects. (`reset()` from `cloudflare:test` does not clear Durable Object SQLite.) Helpers for same-origin requests and creating the first admin are in `tests/helpers.ts`.

The test pool runs the same local runtime as `wrangler dev`, so it cannot catch production-only limits like the PBKDF2 cap. Test those with a short-lived deployed Worker.

## Deploy

```sh
bunx wrangler login   # once per machine
bun run deploy
```

`bun run deploy` (`scripts/deploy.mjs`) first makes sure every bucket under `r2_buckets` exists (creating it if not; `scripts/r2.ts`). It then reads `secrets.required` from `wrangler.jsonc` (`AUTH_PEPPER` and `SETTINGS_KEY`) and lists the secrets already on the Worker. How each one is produced comes from `.dev.vars.example`, the file `bun run dev` uses. For each missing secret, the first rule that applies wins:

- **A value in the environment**: `AUTH_PEPPER=… bun run deploy`. It must be at least as long as the template's `# @min` (32 for `AUTH_PEPPER`, 64 for `SETTINGS_KEY`).
- **`bun run deploy --generate-missing`**: generates the missing secrets marked `# @generate hex32 ci` (`SETTINGS_KEY`) without asking and without a terminal, and **never prints the value**. Use it in CI. A secret without `ci` (`AUTH_PEPPER`) is not generated this way: losing it invalidates every password, so someone has to see and store it.
- **No terminal and no value**: it stops before building.
- **In a terminal**: it offers to generate a random value and shows it once, with the note from the template, so you can back it up (Cloudflare cannot show it again). Answer `n` to type your own value.

It never reuses `.dev.vars`: production needs its own values. Losing `AUTH_PEPPER` makes every stored password invalid, so back it up. Losing `SETTINGS_KEY` only makes saved secret settings unreadable; enter them again in `/admin/settings`.

Before the first deploy the Worker does not exist yet, so `wrangler secret put` creates it. If you add a secret to your project, add its name to `secrets.required` and to `src/cloudflare-env.d.ts`, and describe it in `.dev.vars.example` (see step 4 of "Start a new project").

`wrangler.jsonc` declares the Durable Object binding `DB` with its SQLite class and, on this branch, the R2 binding `FILES`; `bun run deploy` creates the bucket when it is missing (see Cloudflare above). Open `/setup` right after the first deploy and create the admin.

## Start a new project

1. Start a branch from `main` (`git switch -c usecase/my-app main`), so you can merge later starter changes (see [Keep a project up to date](#keep-a-project-up-to-date)). A copy (`bunx degit <owner>/<repo> my-app`) works too, but loses that.
2. For another starting site title or other defaults, add `src/settings.overrides.ts` (see [Settings](#settings)).
3. Name the project, **before the first deploy**:
   ```bash
   bun run init-project my-app --app-name "My App"
   ```
   This sets `name` in `wrangler.jsonc` and `package.json` (on this branch, also rename the R2 bucket in `wrangler.jsonc` by hand), names the Durable Object class `MyAppDb` (`--class` to choose another name) in `wrangler.jsonc` (`class_name`, v1 migration) and in `src/durable-objects.ts`, and sets `APP_NAME` in `src/app.config.ts` (it also names the session cookie). The class stays `Db` in the source. It refuses to run on `main`, and to rename a class that is no longer `Db` without `--force` (see [Data and migrations](#data-and-migrations)). `bun run init-project --check` only checks that the names agree. Local data then lives in `.wrangler/state/v3/do/my-app-MyAppDb/`.
4. Add new secrets to `.dev.vars.example`, with a comment block above each key that says what it is and what losing it costs. Directives go in that block: `# @generate hex32` fills a random value, `# @prompt` asks for it in the terminal, `# @min <n>` sets the shortest value `deploy` accepts, and `# @generate hex32 ci` also lets `deploy --generate-missing` create it without a terminal. `bun run dev` creates `.dev.vars` from the file (values already there are never changed), and `bun run deploy` reads the same rules for production.
5. On `main`, keep `notes` as a reference or delete it: `src/features/notes`, `src/routes/{api,app,public}/notes`, the notes methods and imports in `src/server/db.ts`, the nav entry in `src/app.tsx`, migration `0002_notes` (only before any database applies it), and `tests/notes.test.ts`. It is already deleted on `usecase/absensi`.
6. Run `bun run deploy`. It asks for any missing secret (see Deploy).

## Keep a project up to date

On the project branch, with no uncommitted changes:

```bash
bun run sync-main            # merges origin/main; or `bun run sync-main main` for the local branch
```

It merges, then checks the project names (`init-project --check`), typechecks, and runs the tests. It also turns on `git rerere` for the repo, so a conflict resolved once is resolved the same way on the next branch that hits it. If the merge stops on conflicts, keep the project names (the alias in `src/durable-objects.ts`; `name`, `class_name`, and the v1 migration in `wrangler.jsonc`), commit, then run `bun run sync-main --verify`.

## Gotchas

- **Write `<Script src="/src/...">` literally in JSX.** `vite-ssr-components` finds client entries by scanning for literal tags. With a computed `src`, the build produces no client bundle.
- **`vite build` copies `.dev.vars` into `dist/<worker>/` for `preview`.** Rebuild after you create or change `.dev.vars`.
- **Tailwind `@source` needs file globs** (`../features/*/app/**/*.tsx`). A directory glob (`../features/*/app`) silently matches nothing.
- **`dev` and `preview` share local state.** Do not run them at the same time.
- **A `Db` method that writes must use `this.#lock.write(...)`.** Without it, a backup taken while that method runs can contain half of its change. `tests/backup-lock.test.ts` catches a method missing from `METHOD_KINDS` and a listed write that does not wait, not a method listed as `read` that writes.
- **Settings files stay pure and end with the `declare module` block.** An import of React, Hono, or the database in `features/*/settings.ts` breaks the admin bundle or the Durable Object, and a missing block makes `getSetting` reject the key.
