import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import { LOCK_LIMITS, WriteLock } from './lock'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
import { invalidatePublicSettings } from '@/features/settings/read'
import { contextOf, installRpc, type RpcContext } from './plugin'
import { plugins } from './plugins'

/**
 * Owns the app's SQLite database. Each feature operation is one typed RPC method that delegates to
 * `features/<name>/server.ts`. Keep logic out of this class. A feature declares its methods in its
 * `features/<name>/plugin.ts` (src/server/plugin.ts), installed below; the methods written here are the backup's, which need the instance's lock and tickets.
 *
 * Every method that writes (INSERT, UPDATE, DELETE, DDL; also only to short-lived tables) wraps its
 * body in `this.#lock.write(...)`, so a database backup sees a consistent snapshot. Methods that only
 * read must not. List every method in `METHOD_KINDS` below: tests/backup-lock.test.ts fails for a
 * method that is not listed, and checks that each `write` waits for a backup and each `read` does not
 * (docs/backup/SPEC.md, "Consistency").
 */
export class Db extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage
  // Every write drops the publicSettings cache: a project plugin may write the settings table with its own SQL,
  // past putSetting. The next read rebuilds it (one scan of a small table, only after a write).
  readonly #lock = new WriteLock(LOCK_LIMITS, () => invalidatePublicSettings(this.ctx.storage.sql))
  readonly #tickets = new BackupTickets()

  /** The instance's write lock, for the backup and for tests. Static, so it is not an RPC method. */
  static lockOf(db: Db) { return db.#lock }

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
    for (const plugin of plugins.active) plugin.init?.(contextOf(ctx, env, this.#lock))
  }

  /** Requests to the object itself (WebSocket upgrades), answered by the first plugin whose `fetch` takes them. Reads only. */
  override async fetch(request: Request) {
    const ctx = contextOf(this.ctx, this.env, this.#lock)
    for (const plugin of plugins.active) {
      const response = await plugin.fetch?.(ctx, request)
      if (response) return response
    }
    return new Response('Not found', { status: 404 })
  }

  // WebSocket handlers: each goes to the plugin whose name the socket was accepted with as a tag (src/server/plugin.ts). Reads only.
  #socketOwner(socket: WebSocket) {
    const tags = this.ctx.getTags(socket)
    return plugins.active.find(plugin => tags.includes(plugin.name))
  }
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    await this.#socketOwner(socket)?.webSocketMessage?.(contextOf(this.ctx, this.env, this.#lock), socket, message)
  }
  override async webSocketClose(socket: WebSocket, code: number, reason: string, wasClean: boolean) {
    await this.#socketOwner(socket)?.webSocketClose?.(contextOf(this.ctx, this.env, this.#lock), socket, code, reason, wasClean)
  }
  override async webSocketError(socket: WebSocket, error: unknown) {
    await this.#socketOwner(socket)?.webSocketError?.(contextOf(this.ctx, this.env, this.#lock), socket, error)
  }

  /** The alarm, handed to the one enabled plugin with an `alarm` hook, which takes the lock per step. */
  override async alarm() {
    await alarmPlugin?.alarm?.(contextOf(this.ctx, this.env, this.#lock))
  }

  backupInfo(token: string | null) { return backup.backupInfo(this.ctx.storage, token) }
  createBackupTicket(token: string | null, password: unknown) { return this.#lock.write(() => backup.createBackupTicket(this.ctx.storage, this.env.AUTH_PEPPER, this.#tickets, token, password)) }
  /** Takes the write lock as the backup; not wrapped in `write`. */
  startBackup(token: string | null, ticket: unknown, mode?: BackupMode) { return backup.startBackup(this.ctx.storage, this.#lock, this.#tickets, token, ticket, mode) }
  /** Takes the write lock as the backup, and marks its code used while holding it; not wrapped in `write`. */
  startBackupExport(code: unknown, mode?: BackupMode) { return backup.startBackupExport(this.ctx.storage, this.#lock, this.env.BACKUP_EXPORT_CODE, code, mode) }
}

const withAlarm = plugins.active.filter(plugin => plugin.alarm)
if (withAlarm.length > 1) throw new Error(`Only one plugin may have an alarm hook: ${withAlarm.map(plugin => plugin.name).join(', ')}.`)
const alarmPlugin = withAlarm[0]

/** After each plugin write method, inside the lock: every enabled plugin's `afterWrite`, in plugin order. */
const afterWrite = (ctx: RpcContext, method: string, result: unknown) => {
  for (const plugin of plugins.active) plugin.afterWrite?.(ctx, method, result)
}

// Each enabled plugin's RPC methods go on Db.prototype now, before any instance exists (src/server/plugin.ts).
const pluginKinds = plugins.active.map(plugin => installRpc(Db.prototype, plugin, (db: Db) => Db.lockOf(db), afterWrite))

/**
 * Every RPC method of the class above and of the plugins, by kind. A method written on the class is listed here
 * by hand; a plugin's come from its `read`/`write` wrappers. The backup tests read this list, so they never need editing.
 */

export const METHOD_KINDS = {
  read: ['backupInfo', ...pluginKinds.flatMap(k => k.read),
    // Hand a request or a socket event to the plugins' hooks (src/server/plugin.ts), which must not write.
    'fetch', 'webSocketMessage', 'webSocketClose', 'webSocketError',
    // Does nothing unless a plugin has an alarm hook.
    ...(alarmPlugin ? [] : ['alarm']),
    // Take the lock themselves as the backup; they do not wait for it like a write. startBackupExport records its code
    // as used while it holds the lock, which no write or other backup can share.
    'startBackup', 'startBackupExport'],
  write: [...pluginKinds.flatMap(k => k.write),
    // A plugin's alarm takes the lock for each step.
    ...(alarmPlugin ? ['alarm'] : []),
    // Updates auth_attempts.
    'createBackupTicket'],
}

/** The RPC method names of the class above. For the backup tests, which never name the class (projects rename it). */
export const rpcMethods = () => Object.getOwnPropertyNames(Db.prototype).filter(name => name !== 'constructor')

/** The write lock of a `Db` instance (from `runInDurableObject`). For tests, which never name the class. */
export const lockOf = (instance: unknown) => Db.lockOf(instance as Db)

/**
 * The only place that chooses a Db object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
