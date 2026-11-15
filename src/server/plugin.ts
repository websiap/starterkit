// SPIKE (docs: plugin spec, phase 1). Plugins declare their Durable Object RPC methods here instead of editing
// src/server/db.ts. `installRpc` puts each method on `Db.prototype` when the module loads.
import type { WriteLock } from './lock'

/** What an RPC handler may touch inside the Durable Object. */
export type RpcContext = { sql: SqlStorage; storage: DurableObjectStorage; env: Cloudflare.Env }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (ctx: RpcContext, ...args: any[]) => unknown
export type RpcMethod<F extends Handler = Handler> = { kind: 'read' | 'write'; run: F }

/** A method that only reads. It never waits for a backup. */
export const read = <F extends Handler>(run: F): RpcMethod<F> => ({ kind: 'read', run })
/** A method that writes. It runs inside the write lock, so a backup sees a consistent snapshot. */
export const write = <F extends Handler>(run: F): RpcMethod<F> => ({ kind: 'write', run })

export type Plugin = { name: string; rpc?: Record<string, RpcMethod> }
export const definePlugin = <P extends Plugin>(plugin: P) => plugin

type Args<F> = F extends (ctx: RpcContext, ...args: infer A) => unknown ? A : never
type Result<F> = F extends (...args: never[]) => infer R ? R : never
/** The RPC methods a plugin adds to `Db`, for `declare module '@/server/db' { interface Db extends RpcOf<...> {} }`. */
export type RpcOf<P extends Plugin> = {
  [K in keyof P['rpc']]: P['rpc'][K] extends RpcMethod<infer F>
    ? P['rpc'][K]['kind'] extends 'write' ? (...args: Args<F>) => Promise<Awaited<Result<F>>> : (...args: Args<F>) => Result<F>
    : never
}

type DbLike = { ctx: DurableObjectState; env: Cloudflare.Env }

/**
 * Defines each RPC method of `plugin` on `prototype`. `lockOf` reads the instance's private write lock
 * (a function outside the class body cannot read `#lock` itself). Throws on a name already taken.
 */
export function installRpc(prototype: object, plugin: Plugin, lockOf: (db: never) => WriteLock): Record<'read' | 'write', string[]> {
  const kinds: Record<'read' | 'write', string[]> = { read: [], write: [] }
  for (const [name, method] of Object.entries(plugin.rpc ?? {})) {
    if (name in prototype) throw new Error(`Plugin ${plugin.name}: RPC method "${name}" already exists on Db.`)
    const { kind, run } = method
    Object.defineProperty(prototype, name, {
      configurable: false, enumerable: false, writable: false,
      value: function (this: DbLike, ...args: unknown[]) {
        const ctx: RpcContext = { sql: this.ctx.storage.sql, storage: this.ctx.storage, env: this.env }
        return kind === 'write' ? lockOf(this as never).write(() => run(ctx, ...args)) : run(ctx, ...args)
      },
    })
    kinds[kind].push(name)
  }
  return kinds
}
