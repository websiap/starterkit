# Starter Kit Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step (each step ends with one or more commits named after it).
3. Run `bun install && bun run check && bun run test && bun run build` before continuing. If one of these fails on a clean tree, fix that first.
4. Add short notes under **Log** when a decision changes or something surprising happens.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- No `Co-Authored-By` lines in commits.
- No remote deploy, secret change, or push without asking the user.

## Steps

### 0. Preparation
- [x] Create branch `cms` at `8d42059` (Ruang CMS snapshot).
- [x] Write SPEC.md and PLAN.md.

### 1. Test infrastructure and CI
- [x] Add `vitest` 5 + `@cloudflare/vitest-plugin` (successor of the deprecated `@cloudflare/vitest-pool-workers`); `vitest.config.ts` reads `wrangler.jsonc` and sets `AUTH_PEPPER`.
- [x] Confirm it works with Vite 8 (it does).
- [x] Port auth checks to `tests/auth.test.ts`; core HTTP rules (origin, JSON, body limit, 401, 404) in `tests/core.test.ts`.
- [x] `bun run test` runs Vitest; old `.mjs` smoke scripts removed.
- [x] Add `.github/workflows/ci.yml`: frozen install, check, test, build.

### 2. Named migrations
- [x] Change `server/migrations.ts` to `{ name, sql }[]` and restart history at `0001_*` (baseline reset, see SPEC).
- [x] `Db` constructor: `_migrations` table, apply unrecorded names in one `transactionSync`, throw on unknown recorded names.
- [x] Tests: fresh apply, restart applies nothing, appended migration applies once, unknown name throws, failing migration rolls back the batch.
- [x] Note in README: delete `.wrangler/state` once after this change.

### 3. Password hashing fix (100k + format + pepper)
- [x] Iterations 100,000; stored format `pbkdf2-sha256$<iter>$<salt>$<hash>` in `users.password_hash`; drop `password_salt` column (baseline migration edited, allowed by the baseline reset).
- [x] `AUTH_PEPPER` via `env` into `Db`, HMAC before PBKDF2, fail closed when missing or shorter than 32 characters.
- [x] Rehash on login when stored iterations differ.
- [x] `.dev.vars.example`; recovery script passes the pepper to the local bridge.
- [x] Tests: format, pepper required, wrong pepper fails, rehash, iteration count ≤ 100,000, timing path for unknown users still derives.

### 4. Reduce `main` to core
- [x] Remove posts, categories, pages (features, routes, migrations, admin screens, dashboard parts, tests, Tailwind sources).
- [x] Role `editor` → `member` (contract, validation, migration CHECK, UI).
- [x] `src/app.config.ts` with `APP_NAME`, `PUBLIC_SIGNUP`; cookie name from `APP_NAME`.
- [x] `PUBLIC_SIGNUP` behavior: when true, register creates `member` after the first admin exists. Tests for both values.
- [x] Folder-based API authorization middleware; move user management API to `routes/api/admin/users/*`. Tests per access level.
- [x] Public home page becomes a neutral starter page.

### 5. Two SPAs with shared UI
- [x] Shared code in `src/ui/`: shadcn components (`src/ui/components`), `cn` (`src/ui/utils.ts`), fetch/`useUnsaved`/`Workspace` (`src/ui/shared.ts`), `Shell.tsx` (layout + loader guard used by both SPAs), `Missing.tsx`, `Password.tsx`, theme `src/ui/style.css` with glob `@source` paths. `components.json` points shadcn at `src/ui`.
- [x] Entries `src/app.tsx` (`/app/*`, pages in `src/app/` + `src/routes/app/`) and `src/admin.tsx` (`/admin/*`); two `vite-plugin-pages` instances (`~app-pages`, `~admin-pages`).
- [x] Account screens moved out of `/admin`: one entry `src/ui/auth.tsx` serves `/login`, `/setup`, `/signup` (only with `PUBLIC_SIGNUP`), `/password`. Login follows `?next=` only into `/app` or `/admin`.
- [x] Server: setup-only until the first admin; anonymous → `/login?next=…`; forced password change → `/password`; `/admin/*` for non-admins → `/app`.
- [x] Build output has separate `app`, `admin`, and `auth` entry bundles; `/app` loads only the `app` bundle (checked in preview).

### 6. Example feature `notes`
- [x] Migration `0002_notes` (or next free name), `features/notes/{contract,server}.ts`, RPC methods on `Db`.
- [x] API `routes/api/notes/index.ts`, `[id].ts` with ownership in `server.ts` (404 for other users' notes).
- [x] `/app/notes` list + editor (features/notes/app).
- [x] Public SSR `/notes/:id` for published notes only.
- [x] Tests: ownership, draft hidden publicly, escaping, validation limits.

### 7. Documentation
- [x] Rewrite README in English: setup, scripts, structure, layering rules, auth, migrations, testing, deploy, Free-plan PBKDF2 note, new-project checklist.
- [x] Remove CMS-specific text.

### 8. Rebuild branch `cms` on the new starter
- [x] Merge `main` into `cms` (fast-forward: `cms` had no commits after `8d42059`) and port posts/categories/pages from `8d42059` onto the new structure: admin-only content management (decided 2026-11-06: no `editor` role; screens in `/admin`, APIs under `routes/api/admin/`), migrations `cms_0001_*`, `APP_NAME = 'Ruang'`.
- [x] `cms` tests pass; list in Log every core change the port needed (each one is a core leak to fix on `main`).

## Log

- 2026-11-06: Deployed probe confirmed Workers production rejects PBKDF2 > 100,000 iterations (Worker and DO, Free plan); 100k succeeded 10/10. Old code used 600k, so production login was broken.
- 2026-11-06: Order changed from the chat summary: test infrastructure first (step 1) so later steps have a safety net.
- 2026-11-06 (step 1): `reset()` from `cloudflare:test` does not clear Durable Object SQLite. `tests/setup.ts` calls `storage.deleteAll()` on object `main` and `abortAllDurableObjects()` after each test.
- 2026-11-06 (step 1): Binding types moved to `src/cloudflare-env.d.ts` (`Cloudflare.Env`). The `cf-typegen` script was removed in step 7: the two bindings are declared by hand.
- 2026-11-06 (step 1): Removed `tests/smoke.mjs` and `tests/pages.mjs` (posts/categories/pages coverage) without porting, because those features leave `main` in step 4. Their tests stay on branch `cms` and must be ported in step 8.
- 2026-11-06 (step 2): Migration names already match the target split: `0001_auth` (core) and `cms_0001_posts`, `cms_0002_categories`, `cms_0003_pages` (removed from `main` in step 4, kept on `cms`). Runner lives in `applyMigrations()` in `server/migrations.ts` so tests can pass custom lists.
- 2026-11-06 (step 3): Pepper is validated lazily when a password is hashed, so the public site still works without `AUTH_PEPPER`; auth calls return 500. `recoverAdmin` is covered through the Db RPC in tests; the local bridge copying `.dev.vars` in `scripts/recover-admin.mjs` is not exercised end to end yet.
- 2026-11-06 (step 4): `register()` takes `publicSignup` as a parameter (Db passes `PUBLIC_SIGNUP`), so tests cover both values without changing the constant. The signup UI comes with `/app` in step 5; `authStatus` does not expose the flag yet.
- 2026-11-06 (step 4): Auth API error messages translated to Indonesian (spec). Internal errors such as the missing-pepper exception stay English (not user-facing; they become a generic 500).
- 2026-11-06 (step 4): Worker and package renamed to `starter`; `scripts/recover-admin.mjs` reads the name from `wrangler.jsonc` and uses `ADMIN_USERNAME`/`ADMIN_PASSWORD`. Local Durable Object state is stored per Worker name, so the old `ruang-cms` state no longer conflicts.
- 2026-11-06 (step 4): README is out of date until step 7. The admin SPA was only verified by type-check and build, not in a browser (done in step 5).
- 2026-11-06 (step 5): vite-ssr-components detects client entries only from literal `<Script src="...">` JSX, so `src/index.tsx` writes each Script tag literally (a computed `src` produced no JS bundles).
- 2026-11-06 (step 5): Verified in headless Chromium against `vite dev` (setup via API, login, create member, dashboard, cross-link to /app, SPA 404, password page, logout, member forced change, member blocked from /admin; no console errors) and against `vite preview` (production bundles, CSS). The Playwright script lives outside the repo; adding browser tests to the starter is not in scope.
- 2026-11-06 (step 5): `vite build` copies `.dev.vars` into `dist/<worker>/.dev.vars` for preview (excluded from asset upload). Rebuild after creating or changing `.dev.vars`, or preview runs without `AUTH_PEPPER`.
- 2026-11-06 (step 6): The API middleware now stores the session user with `c.set('user', user)` (`Env.Variables.user`), so feature routes pass `c.get('user').id` to RPC methods for ownership checks without a second lookup. Pages load data with TanStack Query `useQuery` (shared `queryClient` in `src/ui/shared.ts`; since 2026-11-07, replacing the earlier `useRequest()` hook) (vite-plugin-pages routes have no loaders).
- 2026-11-06 (step 6): Bug from step 4 fixed: Tailwind `@source "../features/*/admin"` (directory glob) matched nothing, so classes used only in feature UI (e.g. the Users page) were missing. Use file globs: `@source "../features/*/app/**/*.tsx"`. Checked in the built CSS and with screenshots.
- 2026-11-06 (step 6): Public note pages hide notes of deactivated authors. Admins have no special access to other users' notes.
- 2026-11-06 (step 7): README rewritten in English. `bun run auth:recover` verified end to end against local dev data (temporary password works, `must_change_password` set, old password rejected). Env var `CMS_STATE_DIR` renamed `STATE_DIR`.
- 2026-11-06 (step 8): Branch `cms` rebuilt (`b5ff213`): 55 tests pass, browser flow verified (create category, post, page; dashboard; public home, post, page). **No core leaks**: the port changed only per-project extension points (admin nav and dashboard, `app.config.ts`, public layout/home/404 handler, `db.ts` RPC lines, migrations, public CSS, Worker name). CMS data loads through a layout route in `src/admin/cms.tsx`, so `src/ui/Shell.tsx` stays shared. Reserved root page slugs now include `app`, `login`, `notes`, `password`, `setup`, `signup`. Worker on `cms` is `ruang-cms`.
- 2026-11-06: All plan steps done. Definition of done in SPEC.md met. Pushed `main` and `cms`; GitHub Actions CI passed on both (runs 42176840920, 42176842437).
- 2026-11-06: SPA loading indicator styles are inline in the server shell (`loadingCss` in `src/index.tsx`), not in `src/ui/style.css`: with the external stylesheet, slow connections could paint unstyled "Memuat…" text in the top-left corner first.
- 2026-11-07: Admin/app UI moved to shadcn defaults (sidebar shell, dark mode, DataTable, Users table with delete, Dashboard stats, Notes table). Decisions came from a 26-question review; migration `0003_users_created_at` adds `users.created_at` (existing rows get the migration time). API shapes changed: `GET /api/admin/users` and `GET /api/notes` now return `{ items, total }` and accept `q, sort, page, size` plus facets; notes list items no longer include `content`. New endpoints: `GET /api/admin/users/stats`, `DELETE /api/admin/users/:id`. Branch `cms` merged `main` for these (2026-11-07) and its admin pages use `useQuery`.
- 2026-11-07: `bun run deploy` now runs `scripts/deploy.mjs`: it reads `secrets.required` from `wrangler.jsonc`, lists the Worker's secrets, sets missing ones (generated and shown once in a terminal, or taken from the environment in CI), then builds and deploys. Checked against a fake `wrangler` for these cases: secret present, Worker not created yet, env value, env value too short, no terminal, list failure, and the terminal prompt (generate and manual). **Not yet run against real Cloudflare**; confirm the first real deploy (`secret put` creating the Worker with a Durable Object class).
- 2026-11-09: `PUBLIC_SIGNUP` left `app.config.ts` and became the admin-editable setting `auth.publicSignup`; `register()` no longer takes a `publicSignup` parameter (it reads the setting). See `docs/settings/` for the settings system, its spec, and its build log.
