# Starter Kit Spec

Status: agreed 2026-11-06. Progress lives in [PLAN.md](./PLAN.md).

This repository becomes a reusable starter for Cloudflare Workers apps. `main` holds the starter. The former product, Ruang CMS, lives on branch `usecase/cms`.

## Goals

- Start a new project by copying `main` (GitHub template or `bunx degit`), rename a few names, and deploy on the **Cloudflare Free plan**.
- Show every pattern once, with one small example feature (`notes`) that is easy to delete.
- Keep the layering rules that already work: `contract.ts` → `server.ts` → typed RPC on `Db` → thin routes.

## Non-goals

- No shared package or upstream-update mechanism. Copied projects are independent.
- No language switcher or per-user language (a project picks one at build time, `docs/decisions/0004-build-time-locale.md`).
- No multi-tenancy, email, OAuth, passkeys, or public signup flow in core. Add them per project when needed.
- No generator or `init` script.

## Repository and branches

| Branch | Content |
|---|---|
| `main` | Starter: core + `notes` example |
| `usecase/cms` | `main` + posts, categories, hierarchical pages (Ruang CMS). Regularly merge `main` into `usecase/cms`. Merge conflicts in core files mean core is leaking feature code. |

The branch `usecase/cms` was created at commit `8d42059` (state before the starter work). It is rebuilt on top of the new `main` in the last plan step. On `usecase/cms`, only admins manage content (posts, categories, pages) in `/admin`; their APIs live under `routes/api/admin/`. There is no `editor` role.

## Language

- Code, comments, docs, commit messages: English.
- User-facing UI text and API error messages: Indonesian in the source, shown through `t`. A project may build the starter in Malay (`locale: 'ms-MY'`).

## Runtime and stack (unchanged)

Hono on Cloudflare Workers, Vite 8 with `@cloudflare/vite-plugin`, Bun for tooling only, React 19 + shadcn/Tailwind 4 for SPAs, Hono JSX for public SSR, native SQLite in one Durable Object.

## Data layer

- One SQLite Durable Object class `Db`, one object named `main`. `database(env)` is the only place that picks the object. It is the documented seam if a project ever needs sharding (per tenant or site). Do not build sharding in the starter.
- `server/db.ts` exposes typed RPC methods, one line per feature operation. Feature logic stays in `features/<name>/server.ts`, which takes `SqlStorage` (or storage) and plain input, never a Hono `Context`.

### Named migrations

- `server/migrations.ts` exports an ordered list of `{ name, sql }`. Names are unique and never change once used. Starter names use a numeric prefix (`0001_auth`). Downstream branches and projects use their own prefix (`cms_0001_posts`).
- Table `_migrations(name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)` records applied names.
- The `Db` constructor applies, in list order, every migration whose name is not recorded. All pending migrations run in one `transactionSync`. A failure rolls back the whole batch.
- If `_migrations` holds a name that is not in the list, the constructor throws (the Worker is older than the database).
- Baseline reset: no production data exists, so the migration history restarts. Local developers delete `.wrangler/state` once. The old `_meta.schema_version` table is not supported.

## Authentication

### Password hashing

Cloudflare Workers production rejects PBKDF2 with more than 100,000 iterations. Local `wrangler dev` does not enforce this limit. This was verified on 2026-11-06 with a deployed probe.

- Algorithm: PBKDF2-HMAC-SHA256, 100,000 iterations, 16-byte random salt, 32-byte output.
- Pepper: Worker secret `AUTH_PEPPER` (at least 32 characters). The PBKDF2 input key is `HMAC-SHA256(AUTH_PEPPER, password)`. If the secret is missing or too short, auth operations throw (fail closed). Losing the pepper makes every password invalid: back it up.
- Stored format, single column `users.password_hash`: `pbkdf2-sha256$<iterations>$<salt hex>$<hash hex>`.
- On successful login, if the stored iterations differ from the current setting, rehash and store the new value.
- Unknown and disabled accounts still run one full derivation (timing equality), as today.
- Local dev reads `AUTH_PEPPER` from `.dev.vars` (ignored by Git). `.dev.vars.example` is the template: `scripts/setup-dev-vars.mjs` (run by `predev`/`prepreview`) creates `.dev.vars` from it, filling `# @generate` keys with random values and asking for `# @prompt` keys. `scripts/deploy.mjs` reads the same template for production (generator, minimum length, explanation, and which secrets `--generate-missing` may create). Tests set it in the test config. Details: `docs/settings/SPEC.md`, "Dev and deploy secrets".

### Users, roles, sessions

- One `users` table. Roles: `admin`, `member`. The first registered account becomes `admin`. After that, registration is closed unless the setting `auth.publicSignup` is on (default off; an admin changes it in `/admin/settings`). Signup then creates `member` accounts.
- Username rules, password length (12–128), temporary passwords with forced change, deactivate instead of delete, last-active-admin protection, session cookie (HttpOnly, SameSite=Lax, Secure on HTTPS, 7 days, stored as SHA-256 hash), session revocation rules, and DB-backed rate limiting stay as they are.
- The session cookie name derives from `APP_NAME`.
- Admin recovery script stays. It must pass `AUTH_PEPPER` to the local bridge.

### API authorization (by folder)

Enforced in one middleware in `src/index.tsx`:

| Path | Access |
|---|---|
| `/api/auth/*` | Public (login, register, status, logout, password change has its own session check) |
| `/api/admin/**` | Logged in, password changed, role `admin` |
| any other `/api/**` | Logged in, password changed |

- A new route file is protected by default.
- Ownership ("this note belongs to me") is checked in `features/<name>/server.ts`, never in middleware.
- The same-origin JSON rule for writes, the body size limit, and the global error handler stay in the entry.

## Frontend areas

| Area | Runtime | Who |
|---|---|---|
| Public site (`/`, `/notes/:id`, 404) | Hono JSX SSR, no client JS | Everyone |
| `/app/*` | React SPA, entry `src/app.tsx` | Any logged-in user |
| `/admin/*` | React SPA, entry `src/admin.tsx` | `admin` only (server redirects others) |

- Two separate Vite client entries and bundles. Shared React code lives in `src/ui/` (shadcn components, `cn`, fetch helper, auth context). One Tailwind theme in `src/ui/style.css`.
- Login, first-admin setup, and password change screens live in `src/ui/` and are used by both SPAs.
- Route files live in each plugin: `src/features/<name>/routes/app/**` and `routes/admin/**` are collected by `src/ui/pages.ts` (`import.meta.glob`, one bundle per area); public SSR routes in `routes/public/**` and API routes in `routes/api/**` by `src/server/routes.ts`. (Before plugins: `src/routes/**` and `vite-plugin-pages`.)
- Tailwind `@source` uses globs (`../features/*/app`, `../features/*/admin`) so adding a feature needs no CSS edit.

## Example feature: `notes`

- Table `notes(id, user_id → users ON DELETE CASCADE, title ≤ 200, content ≤ 100,000, status draft|published, created_at, updated_at)`.
- `/app/notes`: a member lists, creates, edits, publishes, and deletes **their own** notes. Other users' notes return 404 (do not leak existence).
- `/api/notes`, `/api/notes/:id`: logged in, ownership enforced in `features/notes/server.ts`.
- `/notes/:id`: public SSR for published notes only. Escaped plain text. Drafts and missing notes return 404.
- `/admin`: user management (list, create with temporary password, change role, deactivate, reset password), settings (`/admin/settings`), and database backup (`/admin/backup`). No admin notes screen.

## Settings

Admin-editable settings (declared in code, values in the database, write-only encrypted secrets) are specified in [docs/settings/SPEC.md](../settings/SPEC.md) and were added after the steps in PLAN.md.

## Backup

Admin download of the database as a `.sql` file, with a write lock in `Db` for a consistent snapshot, is specified in [docs/backup/SPEC.md](../backup/SPEC.md) and was added after the steps in PLAN.md.

## Naming per project

- `src/app.config.ts` exports `APP_NAME` (from `appName` in `src/project/config.ts`, default `Starter`), fixed at build time: it names the session cookie and is the default of the setting `site.title`. Values an admin may change live in settings (`features/*/settings.ts`), not in this file.
- README checklist for a new project: `APP_NAME`, `wrangler.jsonc` `name`, `package.json` `name`, the Durable Object class name, and the production secrets (`bun run deploy` creates `AUTH_PEPPER` and `SETTINGS_KEY`; back up `AUTH_PEPPER`). A project may start from other defaults with `src/project/settings.overrides.ts`. The recovery script reads the Worker and class names from `wrangler.jsonc`.
- The Durable Object class is `Db` in the starter and is **named after the project** in a real one (`AbsensiDb`), before the first deploy. A later rename needs `renamed_classes` in the migrations. The object name `main` and the migration tag `v1` stay as they are.

## Testing and CI

- `@cloudflare/vitest-pool-workers`: tests run inside workerd with isolated Durable Object storage per test file. No running dev server, no manual empty database.
- Coverage: migrations runner (fresh apply, idempotent restart, unknown-name refusal), hashing (format, pepper required, rehash), auth flows (bootstrap race, login, rate limit, revocation, last admin, role guard by folder), notes ownership and public visibility, same-origin write rejection, SSR escaping.
- The pool runs locally like `wrangler dev`, so it cannot catch the 100k iteration limit. A unit test asserts the configured iteration count is ≤ 100,000.
- GitHub Actions on push and PR: `bun install --frozen-lockfile`, `bun run check`, `bun run test`, `bun run build`.

## Definition of done

- All plan steps checked in PLAN.md.
- `check`, `test`, `build` pass locally and in CI.
- `main` contains no posts/categories/pages code.
- Branch `usecase/cms` builds on new `main` and its own tests pass.
- README explains setup, conventions, and the new-project checklist in English.
