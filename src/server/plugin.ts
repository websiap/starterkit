// The plugin contract. Each feature declares itself in `src/features/<name>/plugin.ts` (found by src/server/plugins.ts):
// its migrations, its Durable Object RPC methods, and its short-lived tables. A project adds features this way
// instead of editing src/server/db.ts, src/server/migrations.ts, or src/features/backup/dump.ts.
import type { WriteLock } from './lock'
import type { Migration } from './migrations'
import type { FilterFns } from './filters'

/** What a plugin's code may touch inside the Durable Object. `state` is for WebSockets (`getWebSockets`, `acceptWebSocket`). */
export type RpcContext = { sql: SqlStorage; storage: DurableObjectStorage; state: DurableObjectState; env: Cloudflare.Env }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (ctx: RpcContext, ...args: any[]) => unknown
export type RpcMethod<F extends Handler = Handler> = { kind: 'read' | 'write'; run: F }

/** A method that only reads. It never waits for a backup. */
export const read = <F extends Handler>(run: F): RpcMethod<F> => ({ kind: 'read', run })
/** A method that writes. It runs inside the write lock, so a backup sees a consistent snapshot. */
export const write = <F extends Handler>(run: F): RpcMethod<F> => ({ kind: 'write', run })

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
}
export const definePlugin = <P extends Plugin>(plugin: P) => plugin

/**
 * A project's choices, in `src/project/config.ts` (a file `main` does not have): `export default { ... } satisfies ProjectConfig`.
 * Keep the file pure (no React, Hono, database, or `cloudflare:*` imports): the browser bundles read it too.
 */
export type ProjectConfig = {
  /** Display name. Also the session cookie prefix (lowercased, non-alphanumerics → `_`). Default `Starter`. */
  appName?: string
  /** Plugins this project turns off. Their migrations still run (databases keep their history); nothing else loads. */
  disabled?: string[]
  /** Sidebar changes by path: `order` lists paths that come first, `rename` changes labels, `hide` removes entries. */
  nav?: { order?: string[]; rename?: Record<string, string>; hide?: string[] }
  /**
   * `separate` (default): /app and /admin look like two apps, linked from the account menu. `combined`: one app to
   * the user: every page has the same sidebar, the admin entries in a group "Pengelolaan" shown to admins only, and
   * everyone lands on /app. The URLs and the access rules (/admin and /api/admin for admins) stay the same.
   */
  areas?: 'separate' | 'combined'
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

/** The context a plugin's code receives from a `Db` instance. */
export const contextOf = (state: DurableObjectState, env: Cloudflare.Env): RpcContext => ({ sql: state.storage.sql, storage: state.storage, state, env })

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
        const ctx = contextOf(this.ctx, this.env)
        if (kind === 'read') return run(ctx, ...args)
        return lockOf(this as never).write(async () => {
          const result = await run(ctx, ...args)
          afterWrite(ctx, name, result)
          return result
        })
      },
    })
    kinds[kind].push(name)
  }
  return kinds
}
