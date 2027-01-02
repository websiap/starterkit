# Plugins Spec

Status: implemented 2026-11-16. Every `usecase/*` branch is migrated (resto first, ulaslink last); results at the end of "Migrating an existing project branch". Why this design: [ADR 0001](../decisions/0001-plugins-instead-of-core-edits.md).

`main` is the starter. Each `usecase/*` branch is a project that merges `main` regularly. A project changes the starter through **plugins** (its own features), **filters** (values the starter computes), **slots** (places in the page it may fill), and the **`src/project/` folder** (its choices). A project never edits a file that comes from `main`, so merging `main` cannot conflict except in a handful of shared files, and the build checks that.

## Goals

- A project adds a feature without editing any starter file: tables, `Db` methods, API routes, pages, sidebar entries, top-bar components, tests.
- A project changes the starter's behaviour without editing it: turn a starter feature off, replace a starter page, rename or reorder the sidebar, change a setting's default, change a computed value (where login lands, accepted password formats), restyle.
- `bun run sync-main` merges `main` into a project with no conflicts outside the shared files.
- The rule is checked by a script, not by memory: a project branch that edits a starter file fails `init-project --check`, so it fails `sync-main` as well.
- A pull request to `main` runs `check-branches` in GitHub Actions; it shows what the change does to every project (`bun run check-branches` does the same locally).

## Non-goals

- Installing plugins at runtime, a plugin marketplace, versioned plugin APIs. Plugins are source files in the build.
- Hooks for every function. A filter or slot is added on `main` when a project needs one, never in advance.
- Sharing a plugin between projects other than by copying it or moving it to `main`.
- Isolating plugins from each other: they share the one SQLite database and can read each other's tables.

## WordPress, for orientation

| WordPress | Here |
|---|---|
| core | `main` (the starter) |
| a site | a `usecase/*` branch |
| plugin | `src/features/<name>/` with `plugin.ts` |
| `add_filter` / `apply_filters` | `filters` in a plugin or `src/project/filters.ts` / `applyFilter()` in `src/server/filters.ts` |
| `add_action` | a plugin's Durable Object hooks (`init`, `fetch`, the WebSocket handlers, `afterWrite`), its Worker hooks (`email`, `userDeleted`, `adminAccess`) and browser hooks (`navVisible`, `start`, `session`, `offlineUser`, `logout`, `roleLabel`, `commands`, `search`); slots (`header`, `account`, `backupNote`, `head.tsx`) |
| `wp-config.php` | `src/project/config.ts` |
| child theme | `src/project/head.tsx` and its `theme.css` |
| "never edit core" | `init-project --check` fails on an edited starter file |

## Vocabulary

- **Starter plugin**: a plugin that exists on `main` (`auth`, `backup`, `brand`, `home`, `mcp`, `notes`, `settings`, `site`).
- **Foundation plugin**: a starter plugin marked `required` (`auth`, `backup`, `settings`, `site`). A project cannot disable it.
- **Project plugin**: a plugin only the project has (`resto`).
- **Shared file**: a file from `main` that a project may change (`SHARED_FILES`, below).
- **Filter**: a named value the starter computes and lets plugins change, in order.
- **Slot**: a place in the UI a plugin or the project may fill (the top bar, `<head>`).

## A plugin

```text
src/features/<name>/
  plugin.ts            server manifest: migrations, Db RPC methods, hooks, filters (found automatically)
  client.ts            browser manifest: sidebar entries, top-bar components, palette commands (found automatically, optional)
  contract.ts          types and input parsing shared by routes and server
  server.ts            SQL and rules, runs inside the Durable Object (any number of files)
  settings.ts          admin-editable options (optional, docs/settings/SPEC.md)
  tools.ts             operations offered to AI apps through MCP (optional, docs/mcp/SPEC.md 4)
  routes/api/**.ts     API routes under /api
  routes/public/**.tsx server-rendered pages
  routes/app/**.tsx    pages of the /app SPA
  routes/admin/**.tsx  pages of the /admin SPA
  app/, admin/, public/ components
  *.test.ts            the plugin's tests
```

The folder name is the plugin name: lowercase letters, digits, and hyphens. The build refuses a `plugin.ts` whose `name` differs from its folder, and a route file in a folder with no `plugin.ts`.

### The server manifest (`plugin.ts`)

```ts
import { definePlugin, read, write, type RpcOf } from '@/server/plugin'
import * as notes from './server'

const plugin = definePlugin({
  name: 'notes',
  after: ['auth'],
  migrations: [{ name: 'notes_0001_tags', sql: `CREATE TABLE ...` }],
  rpc: {
    listNotes: read(({ sql }, userId: number, search: string) => notes.listNotes(sql, userId, search)),
    saveNote: write(({ sql }, userId: number, input: NoteInput, id?: number) => notes.saveNote(sql, userId, input, id)),
  },
})
export default plugin

declare module '@/server/db' { interface Db extends RpcOf<typeof plugin> {} }
```

| Field | Meaning |
|---|---|
| `name` | The folder name, and the prefix of the plugin's new migration names. |
| `required` | Foundation plugins only. A project that disables one fails to build. |
| `after` | Plugins whose migrations must run first (usually `auth`, for `REFERENCES users`). Must name existing plugins; a cycle fails the build. |
| `migrations` | Append only. New names start with `<name>_`. |
| `rpc` | `Db` methods, each `read(...)` or `write(...)`. |
| `rowlessTables` | Short-lived tables (sessions, attempts) whose rows backups leave out. The schema stays in the backup. |
| `filters` | Functions for filters declared in `src/server/filters.ts`. |
| `init` | Runs each time the Durable Object starts, after migrations. Runtime setup only (`state.setWebSocketAutoResponse`); it must not write. |
| `fetch` | Answers a request sent to `Db.fetch` (a WebSocket upgrade built by the plugin's route), or returns `null` when the request is not its own. It must not write. |
| `webSocketMessage`, `webSocketClose`, `webSocketError` | The Durable Object's WebSocket handlers, for the sockets the plugin accepted with its name as a tag. They must not write. |
| `alarm` | The Durable Object's alarm, for background work (polling, retries). It runs outside the lock and takes it per step with `ctx.write(...)`. One enabled plugin at most; it schedules the alarm itself. |
| `serverApi` | `{ prefix, cors?, error?, rootPaths? }` (`cors`: `true` or `{ allowHeaders }`): API paths external clients call (signed server requests or token-protected APIs), inside `/api` but not `/api/auth` or `/api/admin`. The browser checks (same Origin, JSON body) and the session check skip them; the plugin's routes check their own credentials. Set `cors: true` to answer `OPTIONS` preflight and attach CORS headers (including on error responses); `cors: { allowHeaders: [...] }` does the same and also allows those request headers besides `Content-Type`, `Authorization`, and `X-Private-Api-Key` (a browser extension's client headers). `error(c)` answers an uncaught error there. `rootPaths` (`['identity', 'api/sync']`, one or two segments each) serves those paths from the prefix too, for clients that call fixed paths at the root of a server (a Bitwarden client): the Worker rewrites `/identity/x` to `<prefix>/identity/x` before routing. A path whose first two segments another plugin uses (a route at `/api/notes/...`, `/api/:param`, or another prefix) stays with that plugin, and so does a path under any prefix. One plugin per path (overlapping claims are refused); the build refuses the starter's own (`app`, `admin`, `login`, `setup`, `signup`, `password`, `recover`, `mcp`, `oauth`, `.well-known`, `assets`, `src`), and under `api` accepts only `api/<x>` outside `api/auth` and `api/admin`, so an unknown `/api` path still needs a session. |
| `adminAccess` | Narrows what an account with role `admin` may do, for staff permissions: asked in the Worker, after the session and role checks, for every `/api/admin/**` request (method and path, unknown paths too) and once per MCP request of an admin (`POST /mcp`; a refusal hides the admin tools). Null allows; a string is the 403's message. Every plugin with the hook must allow. It never widens access, and it is not asked about the `/admin` pages (they hold no data; hide their entries with `navVisible`) or about a plugin's own `routes/public`. |
| `userDeleted` | Runs in the Worker after an admin deleted an account, or its owner did (`deleteOwnAccount`); its rows are gone through `ON DELETE CASCADE`. In plugin order: remove what the plugin keeps outside the database for that user (R2 objects, another Durable Object's storage). One that throws answers an admin with a 500, after the account was deleted; when the owner deleted it, the error is logged and the other plugins still run. |
| `email` | The Worker's `email` handler: each message Cloudflare Email Routing sends to the Worker (a catch-all or a "Send to a Worker" rule). It runs in the Worker and stores through RPC methods. `message.setReject(reason)` refuses a message; an error it throws fails the delivery. One enabled plugin at most (the build refuses two); without one, the Worker exports no `email` handler. |
| `afterWrite` | Runs after every write RPC method of any enabled plugin, inside the write lock, with the method's name and result (error results included): tell open sockets that data changed. Synchronous; it may read and write. |

`plugin.ts` holds no logic: each entry delegates to the plugin's server files.

### RPC methods

- Each entry becomes a method on `Db.prototype` when the Worker loads (`installRpc` in `src/server/plugin.ts`). A route calls it as `database(c.env).<method>(...)`. The `declare module` block types it.
- The handler receives a context first: `{ sql, storage, state, env, write }` (`state` is the `DurableObjectState`, for sockets; `write(step)` runs one step under the lock), then the arguments the route passed.
- `write(...)` runs the handler inside the backup write lock, so a backup never captures half a change. This includes writes to short-lived tables. `read(...)` never waits for a backup. A `read` that writes cannot be detected by the tests: classify carefully.
- `steps(...)` is for a method that calls the network between writes (send a webhook, then record the answer). It is not wrapped: it takes the lock for each write with `ctx.write(...)`, at least once, so it is listed as a write. Never call `ctx.write` inside a `write(...)` method or another step: behind a waiting backup it would wait for itself. `afterWrite` does not run for it.
- `METHOD_KINDS` in `src/server/db.ts` is built from the wrappers, so `tests/backup-lock.test.ts` checks every plugin method without being edited.
- Method names are global to `Db`. The build refuses a name that already exists. A project plugin should prefix its methods with its name (`restoCreateBill`).
- A disabled plugin installs no methods.

### Durable Object hooks

`Db` keeps the handlers a plugin cannot install as RPC methods:

- The constructor runs the migrations, then each enabled plugin's `init`.
- `Db.fetch(request)` asks each enabled plugin's `fetch` in plugin order and returns the first response, or 404. It is listed as a read in `METHOD_KINDS`.
- `Db.webSocketMessage`, `webSocketClose`, and `webSocketError` hand the event to the enabled plugin whose name is one of the socket's tags (`state.acceptWebSocket(socket, ['catatbareng'])`). A socket without such a tag reaches no plugin (resto's sockets only need the runtime's auto-response to pings). They are listed as reads.
- After a plugin's `write(...)` method returns, still inside the lock, each enabled plugin's `afterWrite(ctx, method, result)` runs in plugin order. A method that throws calls none. The backup's own methods on the class call none either.

- `Db.alarm()` hands the alarm to the one enabled plugin with an `alarm` hook (the build refuses two). It is listed as a write then, and as a read (it does nothing) otherwise.

### Migrations

- Every migration lives in a plugin manifest. `src/server/migrations.ts` concatenates them in plugin order (topological by `after`, ties by name) and refuses two with the same name.
- A database records applied names in `_migrations`. Each start applies the missing ones in order, in one transaction. A database that records a name this build does not know refuses to start (an older Worker).
- Names from before plugins (`0001_auth`, `0002_notes`) keep their names. Never rename, edit, or reorder a migration a database may have applied.
- Because order is per plugin, a fresh database may apply migrations in a different order than an older build did (resto's now run before `0004_settings`). That is safe as long as a migration only depends on plugins in its `after`.

### Routes and pages

| File | Served at |
|---|---|
| `routes/api/notes/index.ts` | `/api/notes` (exports `GET`, `POST`, `PUT`, `PATCH`, `DELETE`) |
| `routes/api/notes/[id].ts` | `/api/notes/:id` |
| `routes/public/notes/[id].tsx` | `/notes/:id`, server-rendered |
| `routes/public/index.tsx` | `/` |
| `routes/public/[...path].tsx` | a fallback: any page (GET or HEAD) no route answers, before the 404 page |
| `routes/app/notes/index.tsx` | `/app/notes` in the React SPA |
| `routes/admin/users.tsx` | `/admin/users` |

- `src/server/routes.ts` registers the server routes. At each position in the path, a static segment comes before a parameter (`/a/:id/new` before `/a/:id/:x`). `src/ui/pages.ts` builds the SPA routes; each area ends with a 404 page.
- The starter's access rules apply by path (README, "Access rules"): `/api/auth/*` is public, a plugin's `serverApi` prefix checks its own credentials, `/api/admin/**` is admin-only, any other `/api/**` needs a session. A plugin's new route is protected by default.
- An API route file that exports `upload = { maxSize }` takes `multipart/form-data` writes instead of JSON, up to `maxSize` bytes instead of 512 KB (file uploads). The same Origin is still required; the route checks each file's type and size.
- An API route file that exports `access = 'public'` needs no session: anonymous visitors call it (a donation form). The browser checks (same Origin, JSON body) still apply to its writes. Which file answers is decided as Hono decides (static paths first), so a public `[id].ts` never opens a private `new.ts` beside it. An `/api/admin` route cannot be public.
- A public route file (`routes/public/*.tsx`) that renders its own response without reading `c.get('publicSettings')` (a standalone HTML page, XML sitemap, `robots.txt`, redirect, or binary file) may export `publicSettings = false` to skip the per-request `publicSettings()` Durable Object RPC. If the handler returns `c.notFound()`, the 404 handler still loads `publicSettings` for the 404 page and fallback routes.
- Two plugins cannot serve the same method and path: the build fails and names both files. To replace a starter page, disable the plugin that serves it.
- A fallback (`routes/public/[...path].tsx`, exporting only `GET`) serves pages whose paths are data, such as pages stored in the database. The 404 handler asks the enabled plugins' fallbacks in plugin order and shows the first response; a fallback returns `null` for a path that is not its own. HEAD is answered like GET, without the body. It is the only catch-all route: `routes/public/docs/[...path].tsx` is refused.
- A plugin can serve its own SPA outside `/app` and `/admin` with `spaPage()` from `src/server/spa.tsx`.
- A server-rendered page (a route or a fallback) may name itself with `c.set('pageTitle', title)` before it renders: `<title>` is then "<title> · <site name>" (`site.title`). Without it, or with an empty or blank one, `<title>` is the site's name. The 404 page always has the site's name, and SPA pages ignore the value. It is the only head value the starter takes from a page: description, canonical, and share tags are the project's `head.tsx`.

### Tools (`tools.ts`)

A feature may expose operations to AI apps through the MCP server (the `mcp` plugin, docs/mcp/SPEC.md). `src/features/<name>/tools.ts` default-exports an object of `defineTool({...})` (from `src/server/tool.ts`), keyed `<name>.<operation>`.

- **Found automatically** (`src/server/tools.ts` globs `src/features/*/tools.ts`) and validated at import: the key must start with the plugin's name, both schemas are JSON Schema objects with `additionalProperties: false`, and `description`, `kind`, `parse` and `run` are required. A bad file stops the Worker from starting.
- **Consent words** (optional): `export const consent: ToolConsent = { read?, write? }`, one sentence per scope in the app's language (at most 200 characters) saying what the plugin's tools of that kind do. The consent page lists one line per plugin and requested scope, for plugins with a tool of that kind the signing-in account's role may call (`consentLines` in `src/server/tools.ts`); a plugin without the sentence gets a generic line naming it.
- **Only enabled plugins' tools are offered.** Disabling a plugin removes its tools; a project plugin gains its tools by having the file, with no edit to `main` and no new hook.
- **Call path** (every call, docs/mcp/SPEC.md 4.3): `POST /mcp` with a Bearer token → `db.mcpAuthenticate(token)` (a read RPC: live account, grant and scopes) → `callTool`: the tool exists, the grant's scope allows it (`read` needs `mcp:read`, `write` needs `mcp:write`), the role allows it (`access: 'admin'`), the arguments declare no unknown field, the feature's `parse` accepts them → `run(db, user, args, env?)` in the Worker, calling the feature's existing RPC methods with `user.id` (and `env` when the tool reads Worker bindings such as R2) → the data is checked against `outputSchema`. A tool the caller may not call is not listed and answers like an unknown name; a missing scope is an OAuth challenge instead.
- **Rules for `run`:** the user comes from the token, never from the arguments; ownership stays in `server.ts` (a record the user does not own answers like a missing one); the RPC methods keep their `read(...)`/`write(...)` classification, so a write waits for a backup and a read does not; the result holds only what `outputSchema` declares.
- **Tests:** a plugin's tool tests sit next to it (see `features/notes/tools.test.ts`) and call `callTool` with a caller built from a real session. Tests of the registry itself are in `tests/tools.test.ts`; a synthetic project plugin that gains and loses a tool is in `src/features/mcp/transport.test.ts`.

### The browser manifest (`client.ts`)

```ts
import { Store } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import ActiveOutlet from './app/ActiveOutlet'

export default defineClient({
  nav: [{ area: 'app', path: '/app/resto', label: 'Restoran', icon: Store, order: 30 }],
  header: { app: ActiveOutlet },
})
```

- `nav`: sidebar entries of an area. The starter's orders: Beranda and Dashboard 0, Pengguna 10, Catatan 20, Pengaturan 80, Logo & aplikasi 85, Backup 90. An entry's optional `group` is the sidebar heading it sits under (`group: 'Penjualan'`); entries without one stay under "Menu" ("Pengelolaan" for `/admin` entries in combined areas). A project moves any entry, a starter one included, with `nav.group` in `src/project/config.ts` (`{ '/admin/users': 'Sistem' }`; `''` puts it back under the default). Groups appear in the order of their first entry, and entries of several plugins with the same `group` share one heading. An entry's optional `visible(user)` hides it (from the sidebar and the command palette) for users it returns false for, such as a page only a plugin's own role (kept in its tables) may use: the plugin learns that role in its `session` hook and the predicate reads it. It hides the entry only; the page and its API still check access. An entry's optional `href(user)` is the link it opens and is highlighted on, worked out on every render, for pages whose address holds the workspace being worked in (`/app/shop/3/orders`, with the workspace kept by the plugin, as its `session` hook or a page sets it); `path` stays the entry's name in the project's `nav` options and `mobileNav`, and is the link while no user is known. An area's own `layout` receives both and links to `href`.
- `header`: a component for the right end of an area's top bar. Several are shown side by side: plugins by name, then the project's.
- `account`: an entry of the account menu, above "Tema" (the `brand` plugin's "Pasang aplikasi"). It receives `variant`: `menu` (render a `DropdownMenuItem`) or `drawer` (the phone's "Lainnya" with `mobileNav`: render a button with the given `className`). It may render nothing. It unmounts when the menu closes, so what follows a click shows outside it (a toast, a page).
- `layout`: replaces an area's sidebar layout (`{ app: MealApp }`), for an app with a bottom navigation or one full screen. One enabled client at most per area. The session check and its redirects run first; the layout receives `user`, `groups` and `links` (what the sidebar would show), `logout` (through the `logout` hooks), and `outlet` (the current page). To drop the starter's stylesheet on that area, `src/project/head.tsx` exports `starterStylesheet(path)`.
- `sidebarHeader`: replaces the top of an area's sidebar (the brand link), for a workspace switcher such as the organization or outlet the user works in (`{ app: OutletSwitcher }`). It receives `user` and `brand`, the starter's brand link, to keep or wrap. One enabled client at most per area; combined areas use the `app` one on every page. With a plugin's own `layout` it is not shown. On a phone, choosing a link anywhere in the sidebar closes its sheet; a button does not, so a switcher made of buttons closes it itself (`setOpenMobile(false)` from `useSidebar`).
- `backupNote`: a note on the admin Backup page, after the download form, for what the file leaves out and how to keep it (uploaded files in R2: the backup lists them but does not hold them). It renders its own block, usually an `Alert role="note"`; notes of several clients show in client order. Without any, an app whose Worker binds an R2 bucket gets the starter's default note (uploaded photos and files are not in the file); a client's note takes its place, so say there what happens to the files.
- `focus`: marks pages for one task at a time, such as a cashier's screen, by a test on the path (`{ app: (path) => /^\/app\/shop\/\d+\/cashier$/.test(path) }`). While one is open, the sidebar shows folded on wider screens (the user may still open it; their own choice, kept in the `sidebar_state` cookie, is not changed and comes back on leaving), and the top bar keeps only the `header` slots, without the breadcrumb and the search button; the palette's shortcut still works. Any enabled client may mark a page; combined areas use `app`.
- `links`: pages outside the SPA (a public guide), listed under "Bantuan" in an area's sidebar and opened in a new tab. With combined areas, every page shows the `app` links, and admins the `admin` ones too.
- `commands`: entries of the command palette (Ctrl/⌘+K, or the "Cari" box in the top bar) besides the sidebar pages, which it lists by itself: `{ id, area, label, keywords?, group?, icon?, role?, shortcut?, href | run }`. A `shortcut` (`shift+i`, `mod+j`; `mod` is ⌘ on a Mac, Ctrl elsewhere) runs the command from anywhere in the area outside text fields and dialogs; two commands of an area cannot share one (the page throws). `?` lists the shortcuts. Areas and roles follow the sidebar: with combined areas, admins get the `admin` commands too.
- `search(query, area)`: records the palette finds as the user types (two characters or more, debounced), as `{ id, label, description?, group, href, icon? }`. Every client's search runs in parallel; one that fails is left out. `notes` is the example.
- Hooks into the SPA (`src/ui/Shell.tsx`), run in the same order:
  - `start(area)`: once when an area's SPA starts (register a service worker, say).
  - `session(user, area)`: after `/api/auth/me` answered, before the redirects; `user` is null when signed out.
  - `offlineUser(area)`: when `/api/auth/me` fails with a network error, a user to go on with offline, or null. The first user returned wins; the redirects (password change, admin only) still apply to it. Without one, the page shows its load error as before.
  - `logout(user, next)`: wraps logout. Return `next()` to go on (true once signed out), or false to stay signed in. The first client wraps the others.
  - `navVisible(user, path)`: false hides the sidebar entry at `path`, whichever plugin declared it, from this user (also from the phone's bar and the command palette). Every client with it must agree. With the server's `adminAccess` it makes staff permissions.
  - `roleLabel(user)`: the name of the user's role in the account menu and on the profile, for a plugin that keeps its own roles (two member accounts that are a cashier and a guardian). Called on render, after `session`; the first non-null answer wins, else ProjectConfig `roleLabels`. Pages read the result as `roleLabel` in the outlet context (`Workspace`).
- `client.ts` and pages are browser code. They never import `plugin.ts` or server files.

## Filters

Declared and typed in one place, `src/server/filters.ts`:

| Filter | Value, context | Default | Asked for by |
|---|---|---|---|
| `auth.passwordVerifiers` | extra stored-hash formats (`matches`, `verify`); a match is rehashed after login | none | absensi (bcrypt imports) |
| `auth.loginPasswordValid` | whether a typed password is plausible enough to check; `password` | `passwordMinLength` (12)–128 characters | absensi (short old passwords) |
| `auth.homeAfterLogin` | where a signed-in user lands; `user` | `/app` | ulaslink (admins to `/admin`) |
| `spa.headers` | extra response headers of the SPA pages (`/app`, `/admin`, the account screens, other `spaPage()` pages), as name and value; `path` | none | vaultkit (no framing, a Content-Security-Policy) |

Filters run in plugin order, then the project's (`src/project/filters.ts`). Each receives the value the previous one returned. A disabled plugin's filters do not run.

`spa.headers` does not reach server-rendered pages (a route sets its own with `c.header`), redirects, or the API, and `Cache-Control` stays `no-store`. Return the headers received plus your own, and leave a path that is framed on purpose (a preview inside `/admin`) as it was:

```ts
'spa.headers': (headers, path) => path === '/tv' ? headers : { ...headers, 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" },
```

A policy that restricts scripts must allow the starter's one inline script, which sets the theme before first paint: `script-src 'self' ${THEME_SCRIPT_HASH}` (from `@/server/spa`). It also needs `style-src 'self' 'unsafe-inline'`. Send such a policy only from the built app (`!import.meta.env.DEV`): Vite's dev server uses inline scripts and a socket of its own.

To add one: declare it in `FilterMap` with its value type and context, call `applyFilter(name, oldValue, ...context)` where the starter decides the value, and keep the default equal to the old behaviour. Add it on `main`, for a project that needs it. Then sync.

## The project folder

`src/project/` exists only on project branches. `main` never has it, so a merge never touches it. Every file is optional.

| File | Holds |
|---|---|
| `config.ts` | `appName`, `locale` (`id-ID` by default, or `ms-MY`: the language of the starter's screens, API errors, and emails, with its dates and numbers; fixed at build time), `disabled` plugins, `nav` (`order`, `rename`, `group`, `hide` by path; hiding `/app` or `/admin` also removes the account menu's link to that area), `areas` (`separate` or `combined`), `login` (`username` or `email`), `passwordMinLength`, `memberPin`, `sessionDays`, `accountPerEmail`, `deleteOwnAccount`, `roleLabels`, `replace` (paths a project plugin serves instead), `startUrl` (where the installed app opens, default `/app`; `brand` plugin), `address` (`Anda` or `kamu`: how the starter's login, password, backup, and MCP screens address people, default `Anda`; Indonesian only), `siteLink` (false hides "Kembali ke situs" on login and signup, for a site whose `/` only leads to login), `authScreens` (text of `/setup`'s title, intro, and button, and of the login's "Lupa kata sandi?" line, `''` hiding it; for an app whose people should not read about "admin"): `export default { ... } satisfies ProjectConfig` |
| `settings.overrides.ts` | defaults and labels of settings declared by plugins; `hidden: true` takes one off the settings page and fixes it at its default, whatever was saved |
| `filters.ts` | the project's filters, run last |
| `client.tsx` | sidebar entries and top-bar components that belong to no plugin |
| `public.tsx` | `Layout` (the header and footer around every server-rendered page) and `NotFound` (the content of the 404 page), both optional; the starter's tests of its own layout and 404 page are then skipped |
| `head.tsx` | additions to `<head>` after the starter's stylesheet: a `theme.css`, a favicon, `--spa-loading-*` colors; `starterStylesheet(path)` returns false where the starter's stylesheet is left out (an area with its own `layout`) |
| `testing.ts` | replacements for the account helpers of the shared tests (`addAccount`, `accountSession`, `MULTIPLE_ADMINS`) |
| `env.d.ts` | the project's bindings and secrets, added to `Cloudflare.Env` |

`areas: 'combined'` is for an app whose users should not see an admin side. `/app` and `/admin` keep their URLs, bundles, and access rules (the server lets only admins into `/admin` and `/api/admin`), but every page shows one sidebar: the `/app` entries under "Menu", then the `/admin` entries under "Pengelolaan", for admins only (an entry with a `group` sits under that heading instead). The account menu has no link to the other area, the logo and the first admin's setup lead to `/app`, and the top bar of an admin page shows the `/app` components before its own. Moving between an `/app` page and an `/admin` page loads the other bundle (a full page load), as it does with separate areas: a plugin links to either with the router's `Link`, `navigate`, or `<Navigate>`, and the Shell does the load, keeping the query, the hash, and the Back button. Plugins need no change.

`mobileNav: { primary: ['/app', '/app/orders'] }` replaces the sidebar sheet on phones (below `md`) with a bottom bar: one button per listed path the user can see, in that order, and a last button "Lainnya" that opens a drawer (dragged down to close; choosing a link in it closes it too) with every other entry under its group, the "Bantuan" links, and the account (profile, theme, sign out). The top bar loses its sidebar button on phones; from `md` up nothing changes. Three or four primary paths fit. A button shows the entry's `shortLabel` (a `nav` entry's field, "Verifikasi" for "Verifikasi transfer") when it has one, keeping the full label as its accessible name; the drawer and the sidebar show the full label. A project `nav.rename` drops the entry's `shortLabel`. A project with its own `layout` is unaffected. Without `mobileNav` phones keep the sidebar in a sheet.

`login: 'email'` signs accounts in by email: the login, setup, signup, and users screens ask for one, and `AuthUser.username` carries it (the account menu, the backup header, and the settings' "changed by" show it). Each account still has a username, random, that nobody types. The project's plugin adds the `email` column (`TEXT COLLATE NOCASE`, unique) in a migration that runs `after: ['auth']`; the starter's tables stay the same on every project.

`username` changes how a username is typed, with `login: 'username'` (a phone number as the login, say): `label` names the field on the login, setup, signup, users, and profile screens and in their errors; `hint` replaces the rule under the users page's field; `inputMode` picks the keyboard (`tel`); `normalize` turns what was typed into the stored username before the usual check (3–40 of `a-z 0-9 _ -`), wherever a username is typed: login, setup, signup, adding an account, and `auth:recover`. It runs on the server and in the browser, so it stays pure, and it should pass through values it does not recognize (accounts made before it). A plugin that creates accounts itself calls `loginValue` from `features/auth/server.ts` to get the same result.

`sessionDays: 90` makes sessions last that many days (1 to 400; the build refuses another value) and lets one in use start its length again, at most about ten times per length. `authStatus` stays a read and only reports that a session is due; `sessionStatus(c)` in `features/auth/http.ts` passes that on, and the Worker renews the row (`authRenewSession`, a write) and the cookie after the response is made. A response that a shared cache may keep, a WebSocket upgrade, and one that sets the session cookie itself are left out. Without the option: 7 days from signing in, never renewed.

`accountPerEmail: true` lets a new Google identity join the member account that proved the same email, instead of getting its own. Only addresses in `auth_verified_emails` count: Google's own (`@gmail.com`, or a Workspace account's `hd`), and those a plugin records after checking a code. A plugin that signs people in by such a code calls, inside its transaction, `accountByVerifiedEmail(sql, email)` (the account, null when none has the address, or an error to show for an admin's, a deactivated, or a doubled one), then `insertAccount(sql, username, NO_PASSWORD, 'member', false)` when it was null, `recordVerifiedEmail(sql, userId, email)`, and `addSession`; all from `features/auth/server.ts`. Never record an address that was only typed. This also works in Google-only mode (`auth.loginMode`), which closes only passwords: there `insertAccount` refuses a member with a password hash and accepts one with `NO_PASSWORD`. Rules and reasons: README, "One account per verified email".

`deleteOwnAccount: true` shows "Hapus akun" on the profile page. The person types a word, and the password when the account has one it can sign in with; the server deletes the account of that session only, with everything an admin's deletion removes. A table that must outlive the account (`user_id` without `ON DELETE`) makes it answer 409, so choose `ON DELETE CASCADE` or `SET NULL` for each column that references `users`. In the browser it runs the plugins' `logout` hooks, as signing out does.

`replace` turns off one page or route of a plugin, or swaps it for the project's: `{ '/admin/users': 'myplugin' }` serves `/admin/users` only from `myplugin`, which may not serve it at all (the path is then off). It works by exact path, for API routes, public pages, and SPA pages; a sidebar entry stays, so `nav.hide` it when the page is gone.

`config.ts` stays pure (no React, Hono, database, or `cloudflare:*` imports): the browser bundles read it too. A stylesheet is linked from `head.tsx` with a literal `<Link href="/src/project/theme.css">`, because `vite-ssr-components` finds assets by scanning for literal tags.

## Disabling a plugin

`disabled: ['notes']` in `src/project/config.ts`:

| Part | Disabled plugin |
|---|---|
| migrations | still run (databases keep their history) |
| tables in backups | still included |
| RPC methods, `init`, `fetch` | not installed |
| API routes, public pages, SPA pages | not served (404) |
| sidebar entries, top-bar components | not shown |
| filters | do not run |
| MCP tools (`tools.ts`) | not offered |
| settings (`settings.ts`) | hidden: not on the settings page and not saved; reads give the stored value or the default |
| tests | skipped (`vitest.config.ts` excludes the folder) |

Code that finds files per plugin (`import.meta.glob('/src/features/*/...')`) leaves out disabled plugins. `tests/disabled-plugins.test.ts` lists every such place with the test that proves it; a new place fails that test until it is added there, with its own test.

## Enforcement

### No edits to starter files

`bun run init-project --check`, which `sync-main` runs after every merge, compares the working tree, including uncommitted changes, with the merge-base with `origin/main` (or `--base <ref>`). It runs only on a project branch: one whose Worker name is not `starter`. It fails on:

- a file from `main` that was modified or deleted, unless it is a shared file;
- a file added inside a starter plugin's folder (`src/features/auth/routes/api/activate.ts`): that changes the plugin.

The message lists the files and where each kind of change belongs. The shared files (`SHARED_FILES` in `scripts/lib/core-edits.ts`), each with its reason:

| File | Why a project changes it |
|---|---|
| `wrangler.jsonc` | Worker name, bindings, Durable Object migrations, `secrets.required` |
| `package.json`, `bun.lock` | name, the project's dependencies |
| `README.md` | the project's description (in a block at the top) |
| `src/durable-objects.ts` | the class alias, other Durable Object classes |
| `.dev.vars.example` | the project's secrets (also read by tests, deploy, and dev) |
| `public/favicon.ico` | browsers ask for `/favicon.ico` whatever the page links |
| `.gitignore` | a project's own private folders (deploy credentials, imports), added at the end |

When a project needs a change no plugin, filter, slot, or project file allows, the change is made on `main` first, with the old behaviour as its default. Then the project syncs.

### `sync-main`

On the project branch, with a clean tree: merges `origin/main` (or a given ref), installs dependencies, checks the names and the core edits, typechecks, and runs the tests. It turns on `git rerere`, so a conflict resolved once is resolved the same way on the next branch.

### `check-branches`

On `main` or a branch that changes the starter, before pushing: `bun run check-branches [branch...]` merges the current commit into a copy of each `usecase/*` branch in a temporary worktree and runs what `sync-main` would. The branches are not changed. It prints one line per branch (merged, or the conflicting files, then install, identity, check, test) and keeps the logs. Run it after changing a plugin contract, a filter, a slot, or a shared test.

GitHub Actions runs the same check for every pull request to `main` and every push to `main` (`.github/workflows/check-branches.yml`): one job per `usecase/*` branch on origin, in parallel, with a table on the run's page and the logs of a failed branch as an artifact. It can also be started by hand from the Actions tab, for some branches only. After a push to `main`, each branch that merged cleanly and passed every step gets that merge pushed (`Merge branch 'main' into usecase/<x>`, a fast forward); a branch that conflicts or fails is left alone for `bun run sync-main`. A pull request or a manual run pushes nothing. Without `git rerere` there, a conflict that rerere resolves on a local `sync-main` shows as CONFLICT.

## Language

The starter's plugins show text through `t` (`src/locale/index.ts`), with the Indonesian text as the key, so a project with `locale: 'ms-MY'` gets them in Malay. A project's plugin writes its text in the project's language and does not need `t`; for dates and numbers it may import `LOCALE`. `formatNumber`, `parseNumber`, `NumberInput`, `date`, and `formatRange` follow the locale by themselves. Why: `docs/decisions/0004-build-time-locale.md`.

## Tests

- A plugin's tests sit in its folder and test only that plugin. What another plugin does with its rows belongs in that plugin's tests, so disabling one never breaks the other.
- Shared tests in `tests/` (backup, lock, plugin registry) must pass on every project. They check only the starter's plugins and migrations, never the exact list (`STARTER_PLUGINS` in `tests/plugins.test.ts`). They create accounts through `addAccount` and `accountSession`, which a project replaces in `src/project/testing.ts` when its accounts work differently.
- Every key in `.dev.vars.example` gets a fixed test value (`testBindings` in `scripts/lib/dev-vars-template.ts`), so a project's secrets need no test setup.

## Migrating an existing project branch

The branches made before plugins edited starter files. Each is migrated once, on a new branch, and checked before it replaces the old one. The pilot (`usecase/resto` → `migrate/resto`) followed these steps:

1. **List what the branch changed in starter files**: `git diff --name-status <merge-base> <branch>`, without the shared files. Sort each change into: a project plugin, a filter or slot already on `main`, or something `main` must offer first.
2. **Make the missing pieces on `main` first**, with tests and the old behaviour as default. Resto needed the `init` and `fetch` hooks, `state` in the context, and exports from `auth` (`usernameValue`, `validPassword`, `insertAccount`, `FormDialog`). Cms needed `src/project/public.tsx` (its header, footer, and 404) and plugin fallbacks (pages stored in the database). Catatbareng needed the WebSocket handler hooks, `afterWrite`, and the browser hooks (`start`, `session`, `offlineUser`, `logout`) for its offline mode. Qris-bridge needed the `alarm` hook, `steps(...)` methods with `ctx.write`, `serverApi` (its signed API), sidebar `links`, and two list options (`tieBreaker`, `refresh`). Infaqlink needed public API routes (`access = 'public'`), `PATCH`, the `ci:project` script, `.gitignore` as a shared file, and the `success` color. Ai-agent-meal-helper needed `upload` routes (multipart), the `userDeleted` hook, the `layout` slot per area, and `starterStylesheet` in `src/project/head.tsx`. Absensi needed R2 bucket creation in `bun run deploy`, `extra` URL parameters in data tables, a `ResetPasswordDialog` that takes only `id` and `username`, and auth filter tests that start without the project's filters. Ulaslink needed sign-in by email (`login`), `passwordMinLength`, `roleLabels`, and `replace` in `ProjectConfig`, `?next=` to any path on the site, the SPA look for any `spaPage()` page, and shared tests that follow the project's login (`loginName`, `STARTER_ACCOUNTS`), its public settings, home after login, and public stylesheet. Donations needed `username` in `ProjectConfig` (a login typed as a WhatsApp number: label and `normalize`) and, for its own signup form that creates the account, its profile and the session in one transaction, `addSession` and the `mustChangePassword` option of `insertAccount`.
3. **Merge without rename detection**: `git checkout -b migrate/<name> usecase/<name>`, then `git merge --no-commit -Xno-renames main`. With renames on, git moves the project's route files into starter plugin folders.
4. **Take main's version of every starter file** (`git checkout main -- <file>` for each file `main` has, except the shared files), then move the project's parts. Git may still move a project file into a starter plugin or merge it there (directory renames); copy the project's own versions from the old branch (`git archive usecase/<name>`) rather than trusting the merge:
   - `Db` methods and migrations go to `src/features/<name>/plugin.ts`. Generate it from the old lines of `db.ts` and `migrations.ts` and compare the SQL byte for byte. Methods wrapped in `this.#lock.write` become `write(...)`, the rest `read(...)`. `this.ctx.storage`, `this.sql`, and `this.env` become the context's `storage`, `sql`, and `env`.
   - Constructor code goes to `init`; a `fetch` override goes to `fetch`.
   - Sidebar and header changes go to `client.ts`, `APP_NAME` to `src/project/config.ts` (`bun run init-project <worker> --class <Class> --app-name <Name>`).
   - Routes go to `src/features/<name>/routes/`, tests and fixtures next to the plugin. Fix relative imports and any `import.meta.glob` path.
5. **Check**: `bun run init-project --check --base main`, `bun run check`, `bun run test` (compare the plugin's test count with the old branch), `bun run build`, and a dev smoke test.
6. **Test the upgrade of old data**:
   1. Run the old branch's dev server and fill it through its API.
   2. Copy `.wrangler/state` and `.dev.vars` into the new worktree.
   3. Dump the SQLite file, open the database with the new version, and dump it again. The two dumps must be identical.
   4. Then check: old accounts sign in, old records read back as before, new writes, live updates, and a backup.
7. **Replace** the old branch with the new one once `main` has the plugin system (a fast-forward of `usecase/<name>` to `migrate/<name>`), then push.

Pilot results (resto):

- **Changes:** 8 starter files changed before, none after.
- **Tests:** 203 resto tests before and after; 458 in total.
- **Upgrade:** the dump of an old database was identical after the new version opened it. Logins, reads, new bills, WebSocket notices, auto-pong, and backups worked.

Cms (`usecase/cms` → `migrate/cms`):

- **Changes:** 12 starter files changed before (`db.ts`, `migrations.ts`, `admin.tsx`, the public layout, 404, home, and stylesheet, a shared test), none after. One plugin, `cms`; its 14 RPC methods gained the `cms` prefix; `home` is disabled; the look moved to `src/project/theme.css`, with resets for the starter rules it did not override.
- **Tests:** 13 cms tests before and after; 266 in total.
- **Upgrade:** the dump was identical after the new version opened it. Every admin API answered as before; public pages, the 404 page, and nested pages looked pixel-identical; new posts and pages, and backups worked.

Catatbareng (`usecase/catatbareng` → `migrate/catatbareng`):

- **Changes:**
  - Before: 13 starter files changed (`db.ts`, `migrations.ts`, `Shell.tsx`, `app.tsx`, `index.tsx`, `auth.tsx`, the auth server and settings, five shared tests).
  - After: none.
  - It is one plugin, `catatbareng`; its 7 RPC methods gained the `catatbareng` prefix. `home` and `notes` are disabled.
  - Signup is hidden through a settings override. A new migration, `catatbareng_0002_close_signup`, removes a value saved before.
  - The service worker checks a `<meta>` marker from `src/project/head.tsx` instead of a response header.
- **Tests:** the 9 tests of the plugin and the 4 project rules that lived in shared tests are now 14 tests in the plugin; 264 in total, plus 2 shared signup tests that skip because signup is hidden.
- **Upgrade:**
  - The dump was identical after the new version opened it, apart from the new migration's row.
  - Every user API answered as before, and old sessions stayed valid. The only exception, as intended, is that `/api/admin/settings` no longer lists the hidden `auth.publicSignup`.
  - In a production build:
    - live updates worked;
    - the shell was cached, reopened offline with the stored account, and queued an expense that was sent on reconnect;
    - logout with a pending entry asked first, Batal kept the user signed in, and a confirmed logout cleared the cache.
  - Backups worked.

Qris-bridge (`usecase/qris-bridge` → `migrate/qris-bridge`):

- **Changes:**
  - Before: 21 starter files changed (`db.ts`, `migrations.ts`, `index.tsx`, `Shell.tsx`, `app.tsx`, `admin.tsx`, the dashboard and home, the public layout and stylesheet, `list.ts`, the data table, `dump.ts`, the auth server and dialogs, the env type, four shared tests, and `vitest.config.ts`).
  - After: none.
  - It is one plugin, `gb`, named after its `gb_` migrations; its 31 RPC methods gained the `gb` prefix.
  - The areas are combined at the owner's request. Beranda at `/app` shows the bridge to admins and a no-access note to other accounts; `/admin` shows the same page. The redirect of admins from `/app` to `/admin` is gone. `home` and `notes` are disabled.
  - Later, the areas were separated again: Beranda moved to `/admin` (one bundle for the owner), `auth.homeAfterLogin` sends admins there, and an admin who opens `/app` is sent on by the plugin's `session` hook. `/app` stays only as the no-access note for other accounts.
  - Links from Beranda to `/admin` pages were made plain links, because `/app` is another bundle. A router link does now too: the Shell loads the page.
- **Tests:** 78 tests of the plugin before and after, plus 3 for the combined areas; 335 in total.
- **Upgrade:**
  - The dump was identical after the new version opened it. The only differences were made by the new version's own requests: rate-limit counters, and a GoBiz poll recorded by the alarm.
  - Every API answered as before, the external API included. The pay pages differ only by the link to `theme.css`.
  - In the new version, all of these worked:
    - signed invoices, with unsigned requests refused (401 in the API's own format);
    - manual invoices;
    - the test ping, delivered to a local receiver;
    - the alarm;
    - live notices over the socket;
    - backups, without the rows of the short-lived tables.

Infaqlink (`usecase/infaqlink` → `migrate/infaqlink`):

- **Changes:**
  - Before: 22 starter files changed (`db.ts`, `migrations.ts`, `index.tsx`, `renderer.tsx`, `types.ts`, `Shell.tsx`, `admin.tsx`, the admin index and home page, the SPA stylesheet, the env type, `tsconfig.json`, `ci.yml`, `.gitignore`, and three shared tests).
  - After: none.
  - It is one plugin, `infaqlink`, named after its migrations; its 32 RPC methods gained the `infaqlink` prefix. The public donation site moved into the plugin (`site/`).
  - The donation pages render their own document instead of changing the starter's renderer.
  - The areas are combined at the owner's request. Beranda at `/app` is the donation summary; `home` and `notes` are disabled.
- **Tests:** 58 tests of the plugin before and after, plus 4 for the combined areas and the public routes; 320 in total. The Bun checks (21) pass through `ci:project`.
- **Upgrade:**
  - The dump was identical after the new version opened it. Every admin and public API answered as before.
  - The donation pages differ only by the paths of their script and stylesheet, and look pixel-identical.
  - In the new version, all of these worked:
    - voucher payments, with an inactive voucher refused;
    - the Duitku webhook without an Origin;
    - cross-origin writes refused;
    - the payment-status socket, with its ping answered;
    - backups.

Ai-agent-meal-helper (`usecase/ai-agent-meal-helper` → `migrate/ai-agent-meal-helper`):

- **Changes:**
  - Before: 32 starter files changed or deleted (`db.ts`, `migrations.ts`, `index.tsx`, `renderer.tsx`, `app.tsx`, `Shell.tsx`, `vite.config.ts`, the env type, the admin users route, the auth server and dialogs, the notes feature and its routes, four shared tests).
  - After: none.
  - Two plugins. `meals`, named after its migration, holds the data, routes, `/app` UI, the per-user `Chat` Durable Object, and tests; its 28 RPC methods gained the `meals` prefix (`fileKeysOf` is gone: R2 keys start with the user's id, so `userDeleted` lists them by prefix). `ai` holds the AI settings and `aiConfig`.
  - `/app` is the meals plugin's `layout`; `src/project/head.tsx` links its fonts and stylesheet there and leaves out the starter's. `notes` is disabled.
  - A missing or foreign record answers 404 through a wrapper in the plugin's routes, not the starter's error handler.
- **Tests:** 26 tests of the plugins before and after; the 2 project rules that lived in the shared users test are 1 plugin test, plus 1 for the body limits; 290 in total.
- **Upgrade:**
  - The dump was identical after the new version opened it, apart from the disabled `notes` plugin's migration (an empty table and its row in `_migrations`).
  - Every API answered byte for byte as before, file contents and their headers included, and the chat history read back unchanged.
  - `/app` looks pixel-identical in a screenshot (2% tolerance). The starter's theme script now runs there, so the plugin's stylesheet had to outrank the loading screen's `html.dark body` rule.
  - In the new version, all of these worked, with a local OpenAI-compatible mock as the model:
    - a chat turn whose tool writes through the `Chat` object;
    - uploads, with JSON, cross-origin, wrong types, and oversized bodies refused;
    - deleting an account, which removed its rows, R2 objects, and chat history;
    - sign-out from the meal layout;
    - backups.

Absensi (`usecase/absensi` → `migrate/absensi`):

- **Before the migration:** the branch had a dump of the old app's MySQL database (`2026-11-08-backup.sql`, personal data) committed by mistake. It was removed from the branch's whole history and the branch force-pushed; `.gitignore` now ignores `*.sql`.
- **Changes:**
  - Before: 37 starter files changed or deleted (`db.ts`, `migrations.ts`, `index.tsx`, `app.tsx`, `admin.tsx`, `Shell.tsx`, both stylesheets, `use-data-table.ts`, `vite.config.ts`, `deploy.mjs`, the env type, the auth server, users page and dialogs, the home pages, the notes feature and its routes, five shared tests).
  - After: none.
  - One plugin, `absensi`, named after its migrations; its 40 RPC methods gained the `absensi` prefix. Its code stays in one folder per part (`attendance`, `reports`, ...), which have no `plugin.ts`: the Tailwind sources scan `features/*/app` and `features/*/admin`, which a nested folder would miss.
  - `/app` is the plugin's `layout` (a bottom tab bar). `home` and `notes` are disabled; the plugin serves `/`, `/app`, and `/admin`. The starter dashboard's user tiles moved to the absensi dashboard at the owner's request (they were on `/admin/users` before).
  - Its blue theme is `src/project/theme.css` and `public.css`, with the loading colors in `head.tsx`. Login accepts the old app's bcrypt hashes and short passwords through the `auth.passwordVerifiers` and `auth.loginPasswordValid` filters. `bcryptjs` needs `nodejs_compat` instead of the Vite plugin that stubbed Node's `crypto`.
  - `absensi_0007_drop_notes` drops the notes table, so the plugin runs `after: ['auth', 'notes']`.
- **Tests:** 154 tests of the plugin before and after; 424 in total. Vitest loaded `bcryptjs` without `nodejs_compat`, but the dev server and the deployed Worker do not: the flag was found by the dev smoke test, not by the tests.
- **Upgrade:**
  - The dump was identical after the new version opened it.
  - Every API answered byte for byte as before: attendance, photos, leave attachments, overtime, reports, the CSV export, and settings.
  - Every page looks pixel-identical (2% tolerance) apart from the running clock and the moved user tiles.
  - In the new version, all of these worked:
    - an imported bcrypt account with a short password, which was rehashed on login;
    - check-out, refused outside the location;
    - leave with an attachment, overtime, corrections, new master data, and a face reset;
    - the CSV export and backups;
    - deleting an account;
    - the bottom-tab account menu and sign-out.

Ulaslink (`usecase/ulaslink` → `migrate/ulaslink`):

- **Changes:**
  - Before: 55 starter files changed or deleted (`db.ts`, `migrations.ts`, `index.tsx`, `renderer.tsx`, `app.tsx`, `admin.tsx`, `Shell.tsx`, the account screens, the auth server, contract, settings, users page and API, the backup server, `settings/read.ts`, the public layout, 404, home, and stylesheet, the notes feature and its routes, `vite.config.ts`, `vitest.config.ts`, `recover-admin.mjs`, the env type, thirteen shared tests).
  - After: none.
  - One plugin, `ulaslink`; its 14 RPC methods gained the `ulaslink` prefix. It adds `users.email` and `auth_tokens` (`ulaslink_0001_accounts`, unchanged), serves the owners page and `/api/admin/users` instead of the starter's (`replace`, which also turns off `/api/admin/users/:id`), `/activate` and `/api/auth/activate`, the printable card, the sheet of blank QR codes, `robots.txt`, and the sitemap. `home` and `notes` are disabled.
  - Accounts sign in by email through the starter's login (`login: 'email'`, `passwordMinLength: 8`, `roleLabels`); admins land on `/admin` (`auth.homeAfterLogin`). Signup is hidden through a settings override, as before (it was closed after the first admin).
  - The public pages render their own frame and meta tags; `src/project/public.tsx` keeps the starter's frame out and serves the 404 content; their stylesheet is `src/project/public.css` (the old `src/style.css`), with the starter's left out (`starterStylesheet`).
  - Fixed on the way: the old creation of an owner wrote the account and its activation token in two transactions; now one.
- **Tests:** the 3 tests of the plugin before and after, plus 5 for what rests on the new options; 282 in total (22 shared tests skip: those of the starter's users API, of a second admin, and of public signup). The project rules that lived in the shared tests now run there through `loginName`, `accountSession`, and the filters.
- **Upgrade:**
  - The dump was identical after the new version opened it.
  - Every API answered as before, except: the user object in `/api/auth/me` and login answers carries the email as `username` (was `email`), login and setup take `username` (the email), and `/api/auth/settings` answers again (the branch had removed it).
  - The public pages, `/r/:slug`, and `/q/:code` answered byte for byte as before, apart from the stylesheet's path and the favicon's place in `<head>`.
  - In the new version, all of these worked: a new business, a new owner activated through its link and signed in, the starter's `/api/admin/users/:id` answering 404, and a backup whose header names the admin by email. Every SPA page module compiles in the dev server.
  - Found by the new tests, not by the old branch's: public route files must end in `.tsx`. The old branch registered `print`, `qr/batch`, `robots.txt`, and the sitemap by hand in `src/index.tsx`.
- **Afterwards:** `check-branches` on `main` (f07fbb9, 2026-11-16): all eight `usecase/*` branches merge, install, typecheck, and pass their tests.

## Open items

- The SPA after the restructure has not been checked in a browser.
