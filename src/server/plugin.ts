// The plugin contract. Each feature declares itself in `src/features/<name>/plugin.ts` (found by src/server/plugins.ts):
// its migrations, its Durable Object RPC methods, and its short-lived tables. A project adds features this way
// instead of editing src/server/db.ts, src/server/migrations.ts, or src/features/backup/dump.ts.
import type { WriteLock } from './lock'
import type { Migration } from './migrations'
import type { FilterFns } from './filters'
import type { Context } from 'hono'
import type { Env } from './types'
import type { AuthRole, AuthUser } from '@/features/auth/contract'
import type { Locale } from '@/locale'

/**
 * What a plugin's code may touch inside the Durable Object. `state` is for WebSockets (`getWebSockets`, `acceptWebSocket`).
 * `write(step)` runs one step under the backup write lock: for a `steps(...)` method or the `alarm` hook, which call
 * the network between steps. Never call it inside a `write(...)` method or another step: behind a waiting backup it
 * would wait for itself.
 */
export type RpcContext = {
  sql: SqlStorage; storage: DurableObjectStorage; state: DurableObjectState; env: Cloudflare.Env
  write: <T>(step: () => T | Promise<T>) => Promise<T>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (ctx: RpcContext, ...args: any[]) => unknown
export type RpcMethod<F extends Handler = Handler> = { kind: 'read' | 'write' | 'steps'; run: F }

/** A method that only reads. It never waits for a backup. */
export const read = <F extends Handler>(run: F): RpcMethod<F> => ({ kind: 'read', run })
/** A method that writes. It runs inside the write lock, so a backup sees a consistent snapshot. */
export const write = <F extends Handler>(run: F): RpcMethod<F> => ({ kind: 'write', run })
/**
 * A method that calls the network between database writes (send a webhook, then record the answer). It is not
 * wrapped in the lock: it takes it for each write with `ctx.write(...)`, and must take it at least once, so it counts
 * as a write (it waits for a backup). `afterWrite` does not run for it.
 */
export const steps = <F extends Handler>(run: F): RpcMethod<F> => ({ kind: 'steps', run })

/** What an admin asks for: an API call's method and path, or `POST /mcp` for the MCP tools with `access: 'admin'`. */
export type AdminRequest = { method: string; path: string }

export type Plugin = {
  /** The folder name under src/features/. Also the prefix of the plugin's new migration names (`notes_0001_tags`). */
  name: string
  /** A plugin the others rely on (auth, settings, backup, site). A project cannot disable it. */
  required?: boolean
  /** Plugins whose migrations must run first (`auth` when a table references `users`). Ties are ordered by name. */
  after?: string[]
  /** Append only, like src/server/migrations.ts. Never edit, rename, or reorder one a database may have applied. */
  migrations?: Migration[]
  /** Durable Object methods, each wrapped in `read` or `write`. A disabled plugin installs none. */
  rpc?: Record<string, RpcMethod>
  /** Short-lived tables (sessions, attempts) whose rows a backup leaves out. */
  rowlessTables?: string[]
  /** Changes to values the starter computes (src/server/filters.ts). A disabled plugin's filters do not run. */
  filters?: FilterFns
  /**
   * Runs each time the Durable Object starts, after the migrations: runtime setup such as
   * `state.setWebSocketAutoResponse`. It runs outside the write lock, so it must not write.
   */
  init?: (ctx: RpcContext) => void
  /**
   * Answers a request sent to the Durable Object's `fetch` (a WebSocket upgrade built by one of the plugin's routes),
   * or returns null when the request is not the plugin's. Plugins are asked in order. Runs outside the write lock:
   * never write in it.
   */
  fetch?: (ctx: RpcContext, request: Request) => Response | null | Promise<Response | null>
  /**
   * The Durable Object's WebSocket handlers, for the sockets this plugin accepted with its name as a tag
   * (`state.acceptWebSocket(socket, ['<name>'])`): only that plugin's handler runs. A socket without a plugin's tag
   * reaches none. They run outside the write lock: never write in them.
   */
  webSocketMessage?: (ctx: RpcContext, socket: WebSocket, message: string | ArrayBuffer) => void | Promise<void>
  webSocketClose?: (ctx: RpcContext, socket: WebSocket, code: number, reason: string, wasClean: boolean) => void | Promise<void>
  webSocketError?: (ctx: RpcContext, socket: WebSocket, error: unknown) => void | Promise<void>
  /**
   * Runs after every write RPC method of any enabled plugin (`method` is its name, `result` what it returned, an
   * error result included), inside the write lock, in plugin order: tell open WebSockets that data changed, say.
   * Not called when the method threw. Keep it short and synchronous; it may read and write.
   */
  afterWrite?: (ctx: RpcContext, method: string, result: unknown) => void
  /**
   * The Durable Object's alarm (`storage.setAlarm`): background work such as polling or retries. It runs outside the
   * lock and takes it per step with `ctx.write(...)`. The object has one alarm, so only one enabled plugin may have
   * this hook; the plugin schedules it.
   */
  alarm?: (ctx: RpcContext) => Promise<void>
  /**
   * Runs in the Worker after an admin deleted an account, or its owner did (ProjectConfig `deleteOwnAccount`), whose
   * rows are already gone (ON DELETE CASCADE): remove what the plugin keeps outside the database for that user (R2
   * objects, another Durable Object's storage). Plugins run in order. One that throws answers an admin's request with
   * a 500, after the account was deleted; when the owner deleted it, the error is logged and the others still run.
   */
  userDeleted?: (env: Cloudflare.Env, userId: number) => Promise<void>
  /**
   * Whether an account with role `admin` may make this request, for a project whose admins differ in what they may do
   * (staff permissions). Returns null to allow, or the refusal shown to the user (a 403). Runs in the Worker after the
   * session and role checks, for every `/api/admin/**` request (an unknown path too) and once per MCP request of an
   * admin, where a refusal hides the admin tools. Every plugin with the hook must allow; one that throws refuses with a
   * 500. It can only narrow: a member is refused before it runs. The `/admin` pages are not asked about (they hold no
   * data); hide their sidebar entries with the client's `navVisible`. A plugin's admin work outside `/api/admin` (its
   * `routes/public` files) checks access itself.
   */
  adminAccess?: (env: Cloudflare.Env, user: AuthUser, request: AdminRequest) => Promise<string | null>
  /**
   * The Worker's `email` handler: each message Cloudflare Email Routing hands to this Worker (a catch-all or a rule
   * whose action is "Send to a Worker"). It runs in the Worker, not in the Durable Object: store through RPC methods
   * (`database(env).<method>()`), which take the write lock themselves. `message.setReject(reason)` refuses a message;
   * an error it throws fails the delivery. The Worker has one such handler, so only one enabled plugin may have this
   * hook. Without one, the Worker exports no `email` handler.
   */
  email?: (message: ForwardableEmailMessage, env: Cloudflare.Env, ctx: ExecutionContext) => Promise<void>
  /**
   * API paths that external clients call (signed requests from a server, or token-protected APIs). Under `prefix`
   * (inside /api, not /api/auth or /api/admin) the starter's browser checks (same Origin, JSON body) and its session
   * check are skipped: the plugin's routes check their own credentials. Set `cors: true` (or `{ allowHeaders }` to allow request headers besides `Content-Type`, `Authorization`, and
   * `X-Private-Api-Key`) to answer `OPTIONS` preflight
   * and attach CORS headers (including on error responses) for browser clients. `error` answers an uncaught error there.
   * `rootPaths` lists paths of one or two segments (`['identity', 'api/sync']`) served from the prefix too, for clients
   * that call fixed paths at the root of a server: `/identity/x` is served as `<prefix>/identity/x`. Under `api` only
   * `api/<x>` (an unknown /api path still needs a session). A path whose first two segments another plugin uses
   * (`/api/notes` for its `/api/notes/:id`) stays with that plugin. One plugin per path; never the starter's own
   * (`app`, `admin`, `login`, ...). Default: none.
   */
  serverApi?: { prefix: string; cors?: boolean | { allowHeaders: readonly string[] }; error?: (c: Context<Env>) => Response; rootPaths?: readonly string[] }
}
export const definePlugin = <P extends Plugin>(plugin: P) => plugin

/**
 * A project's choices, in `src/project/config.ts` (a file `main` does not have): `export default { ... } satisfies ProjectConfig`.
 * Keep the file pure (no React, Hono, database, or `cloudflare:*` imports): the browser bundles read it too.
 */
export type ProjectConfig = {
  /** Display name. Also the session cookie prefix (lowercased, non-alphanumerics → `_`). Default `Starter`. */
  appName?: string
  /**
   * The language of the starter's own screens, API errors, and emails, with its number and date notation and
   * `<html lang>`. Default `id-ID`. Set at build time (restart `dev` after changing it); text the project writes itself
   * stays as written. Tests always run in `id-ID`.
   */
  locale?: Locale
  /** Plugins this project turns off. Their migrations still run (databases keep their history); nothing else loads. */
  disabled?: string[]
  /**
   * Sidebar changes by path: `order` lists paths that come first, `rename` changes labels, `group` moves entries under
   * another heading (an empty string puts one back under the default), `hide` removes entries. Hiding `/app` or
   * `/admin` also removes the account menu's link to that area.
   */
  nav?: { order?: string[]; rename?: Record<string, string>; group?: Record<string, string>; hide?: string[] }
  /**
   * `separate` (default): /app and /admin look like two apps, linked from the account menu. `combined`: one app to
   * the user: every page has the same sidebar, the admin entries in a group "Pengelolaan" shown to admins only, and
   * everyone lands on /app. The URLs and the access rules (/admin and /api/admin for admins) stay the same.
   */
  areas?: 'separate' | 'combined'
  /**
   * On phones, navigate with a bottom bar instead of the sidebar: `primary` lists the paths that get a button (three or
   * four fit); every other entry, the "Bantuan" links, and the account menu go in a drawer opened by a last button,
   * "Lainnya". Entries a user may not see stay hidden, so a path may be listed for a role that lacks it. Wider screens
   * keep the sidebar. Without this, phones use the sidebar in a sheet as before.
   */
  mobileNav?: { primary: string[] }
  /**
   * What accounts sign in with. `username` (default). `email`: login, setup, signup, and the users page ask for an
   * email; accounts get a random username, and `AuthUser.username` carries the email. The project's plugin adds the
   * column in a migration that runs `after: ['auth']`:
   * `ALTER TABLE users ADD COLUMN email TEXT COLLATE NOCASE; CREATE UNIQUE INDEX ... ON users(email);`.
   */
  login?: 'username' | 'email'
  /**
   * With `login: 'username'`, what the field is called and what a typed value becomes (a phone number as the login,
   * say). `label` replaces "Nama pengguna" on the login, setup, signup, users, and profile screens and in their
   * errors; `hint` replaces the rule shown under the users page's field; `inputMode` picks the keyboard phones show.
   * `normalize` turns what was typed into the username wherever one is typed (login, setup, signup, adding an
   * account, `auth:recover`), before the usual check: 3–40 of `a-z 0-9 _ -`. It runs on the server and in the
   * browser, so it stays pure. Default: "Nama pengguna", typed as it is stored.
   */
  username?: { label?: string; hint?: string; inputMode?: 'text' | 'tel' | 'numeric'; normalize?: (typed: string) => string }
  /** The shortest new password, at most 128. Default 12. Also the shortest one login accepts (see `auth.loginPasswordValid`). */
  passwordMinLength?: number
  /**
   * Members sign in with a PIN of exactly this many digits (4 to 12) instead of a password; admins keep a password.
   * Applies wherever one is set: signup, a temporary one from an admin, a reset, and the member's own change. Changing
   * a role then needs a new password or PIN in the same step. An account name takes fewer wrong logins. Set it before
   * the first member account: an older password still signs in, but is replaced by a PIN at the next change.
   * Default: none, everyone has a password.
   */
  memberPin?: number
  /**
   * How many days a session lasts: a whole number from 1 to 400 (browsers keep no cookie longer). Setting it, also to
   * 7, makes a session in use last longer: once a tenth of the length has passed, the next page or API request starts
   * the length again, in the database and in the cookie. Only somebody who stays away that long signs in again.
   * Default: 7 days after signing in, used or not.
   */
  sessionDays?: number
  /**
   * One account per verified email: a Google account signing in for the first time joins the member account that
   * already proved the same address, instead of getting an account of its own. Only an address recorded as verified
   * counts: one Google itself is the authority for (@gmail.com, or a Google Workspace account), or one a plugin proved
   * with a code (`recordVerifiedEmail`, `accountByVerifiedEmail` in features/auth/server.ts); never a typed login or
   * contact email. An admin's account, a deactivated one, and an address two accounts proved are refused, not joined.
   * Default false: accounts are never joined by email.
   */
  accountPerEmail?: boolean
  /**
   * Lets people delete their own account: "Hapus akun" on the profile page. They type a word to confirm, and the
   * password too when the account has one it can sign in with. It removes what an admin's deletion does (the plugins'
   * `userDeleted` included) and ends every session. The last active admin is refused. Default false: only an admin
   * deletes accounts, and the server refuses the request.
   */
  deleteOwnAccount?: boolean
  /** What the account menu, the users page, and the dashboard call each role. Default: the role itself (`admin`, `member`). */
  roleLabels?: Partial<Record<AuthRole, string>>
  /**
   * Paths whose page or route the named plugin serves instead of the plugin that serves them in the starter:
   * `{ '/admin/users': 'myplugin', '/api/admin/users/:id': 'myplugin' }`. Applies to API routes, public pages, and
   * SPA pages, by exact path (parameters as `:name`). A path the named plugin does not serve is turned off.
   */
  replace?: Record<string, string>
  /**
   * Where the installed app opens (the web app manifest's `start_url` and `id`, `brand` plugin): a path on this site.
   * Default `/app`. Changing it after people installed the app makes browsers treat it as another app.
   */
  startUrl?: string
  /**
   * How the starter's screens address the person: `Anda` (default) or `kamu`, for a project whose own pages say "kamu".
   * Covers the login, setup, password, backup, and MCP screens. Only for Indonesian: another `locale` has one form.
   */
  address?: 'Anda' | 'kamu'
  /** Whether the login and signup pages link back to the site ("Kembali ke situs"). Default true; false when `/` only leads back to login. */
  siteLink?: boolean
  /**
   * Text of the auth screens, for an app whose people should not read about "admin", such as one used by its owner
   * alone. `setup` replaces the first account's screen (`/setup`): its `title`, `intro`, and `submit` button.
   * `forgotPassword` replaces the login's line under the button ("Lupa kata sandi? Hubungi admin ..."); `''` hides it.
   * Anything left out keeps the starter's text.
   */
  authScreens?: { setup?: { title?: string; intro?: string; submit?: string }; forgotPassword?: string }
}

type Args<F> = F extends (ctx: RpcContext, ...args: infer A) => unknown ? A : never
type Result<F> = F extends (...args: never[]) => infer R ? R : never
/** The RPC methods a plugin adds to `Db`, for `declare module '@/server/db' { interface Db extends RpcOf<...> {} }`. */
export type RpcOf<P extends Plugin> = {
  [K in keyof P['rpc']]: P['rpc'][K] extends RpcMethod<infer F>
    ? P['rpc'][K]['kind'] extends 'write' ? (...args: Args<F>) => Promise<Awaited<Result<F>>> : (...args: Args<F>) => Result<F>
    : never
}

type DbLike = { ctx: DurableObjectState; env: Cloudflare.Env }

/** The context a plugin's code receives from a `Db` instance and its write lock. */
export const contextOf = (state: DurableObjectState, env: Cloudflare.Env, lock: WriteLock): RpcContext =>
  ({ sql: state.storage.sql, storage: state.storage, state, env, write: step => lock.write(step) })

/**
 * Defines each RPC method of `plugin` on `prototype`. `lockOf` reads the instance's private write lock
 * (a function outside the class body cannot read `#lock` itself). `afterWrite` runs after each write method, inside
 * the lock (the plugins' `afterWrite` hooks). Throws on a name already taken.
 */
export function installRpc(prototype: object, plugin: Plugin, lockOf: (db: never) => WriteLock,
  afterWrite: (ctx: RpcContext, method: string, result: unknown) => void = () => {}): Record<'read' | 'write', string[]> {
  const kinds: Record<'read' | 'write', string[]> = { read: [], write: [] }
  for (const [name, method] of Object.entries(plugin.rpc ?? {})) {
    if (name in prototype) throw new Error(`Plugin ${plugin.name}: RPC method "${name}" already exists on Db.`)
    const { kind, run } = method
    Object.defineProperty(prototype, name, {
      configurable: false, enumerable: false, writable: false,
      value: function (this: DbLike, ...args: unknown[]) {
        const lock = lockOf(this as never)
        const ctx = contextOf(this.ctx, this.env, lock)
        if (kind === 'read' || kind === 'steps') return run(ctx, ...args)
        return lock.write(async () => {
          const result = await run(ctx, ...args)
          afterWrite(ctx, name, result)
          return result
        })
      },
    })
    kinds[kind === 'read' ? 'read' : 'write'].push(name)
  }
  return kinds
}
