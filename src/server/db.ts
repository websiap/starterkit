import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import { WriteLock } from './lock'
import * as auth from '@/features/auth/server'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
import * as settings from '@/features/settings/server'
import * as realtime from '@/features/expenses/realtime'
import * as expenses from '@/features/expenses/server'
import { authorized, prepareReceiptDigest } from '@/features/expenses/access'

/**
 * Owns the app's SQLite database. Each feature operation is one typed RPC method that delegates to
 * `features/<name>/server.ts`. Keep logic out of this class.
 *
 * Every method that writes (INSERT, UPDATE, DELETE, DDL; also only to short-lived tables) wraps its
 * body in `this.#lock.write(...)`, so a database backup sees a consistent snapshot. Methods that only
 * read must not. List every method in `METHOD_KINDS` below: tests/backup-lock.test.ts fails for a
 * method that is not listed, and checks that each `write` waits for a backup and each `read` does not
 * (docs/backup/SPEC.md, "Consistency").
 */
export class Db extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage
  readonly #lock = new WriteLock()
  readonly #tickets = new BackupTickets()

  /** The instance's write lock, for the backup and for tests. Static, so it is not an RPC method. */
  static lockOf(db: Db) { return db.#lock }

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
  }

  async fetch(request: Request) { return realtime.connect(this.ctx, this.sql, await auth.sessionHash(request.headers.get('X-Session-Token'))) }
  webSocketMessage(socket: WebSocket, _message: string | ArrayBuffer) { realtime.receive(this.sql, socket) }
  webSocketClose(socket: WebSocket, code: number) { socket.close(code === 1005 || code === 1006 ? 1000 : code) }
  webSocketError(socket: WebSocket) { socket.close(1011, 'Koneksi berakhir') }

  listExpenses(token: string | null, query: { start?: unknown; end?: unknown; accountId?: unknown }) { return authorized(this.ctx, this.ctx.storage, token, false, (id) => expenses.listExpenses(this.ctx.storage, id, query)) }
  getExpense(token: string | null, id: unknown, accountId?: unknown) { return authorized(this.ctx, this.ctx.storage, token, false, (userId) => expenses.getExpense(this.ctx.storage, userId, id, accountId)) }
  createExpense(token: string | null, input: unknown) { return this.#lock.write(async () => { const digest = await prepareReceiptDigest(input); return authorized(this.ctx, this.ctx.storage, token, true, (id) => expenses.createExpense(this.ctx.storage, id, input, digest)) }) }
  updateExpense(token: string | null, id: unknown, input: unknown) { return this.#lock.write(() => authorized(this.ctx, this.ctx.storage, token, true, (userId) => expenses.updateExpense(this.ctx.storage, userId, id, input))) }
  deleteExpense(token: string | null, id: unknown, input: unknown) { return this.#lock.write(() => authorized(this.ctx, this.ctx.storage, token, true, (userId) => expenses.deleteExpense(this.ctx.storage, userId, id, input))) }
  createCategory(token: string | null, input: unknown) { return this.#lock.write(() => authorized(this.ctx, this.ctx.storage, token, true, (id) => expenses.createCategory(this.ctx.storage, id, input))) }
  updateCategory(token: string | null, id: unknown, input: unknown) { return this.#lock.write(() => authorized(this.ctx, this.ctx.storage, token, true, (userId) => expenses.updateCategory(this.ctx.storage, userId, id, input))) }

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(username: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.register(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey)) }
  login(username: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.login(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey)) }
  logout(token: string | null) { return this.#lock.write(async () => { const result = await auth.logout(this.ctx.storage, token); realtime.notify(this.ctx, this.sql); return result }) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return this.#lock.write(async () => { const result = await auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword); realtime.notify(this.ctx, this.sql); return result }) }
  listUsers(token: string | null, search: string) { return auth.listUsers(this.ctx.storage, token, search) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return this.#lock.write(() => auth.createUser(this.ctx.storage, this.env.AUTH_PEPPER, token, input)) }
  updateUser(token: string | null, id: unknown, input: unknown) { return this.#lock.write(async () => { const result = await auth.updateUser(this.ctx.storage, this.env.AUTH_PEPPER, token, id, input); realtime.notify(this.ctx, this.sql); return result }) }
  deleteUser(token: string | null, id: unknown) { return this.#lock.write(async () => { const result = await auth.deleteUser(this.ctx.storage, token, id); realtime.notify(this.ctx, this.sql); return result }) }
  recoverAdmin(username: unknown, password: unknown) { return this.#lock.write(async () => { const result = await auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, username, password); realtime.notify(this.ctx, this.sql); return result }) }

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return this.#lock.write(async () => { const result = await settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes); realtime.notify(this.ctx, this.sql); return result }) }
  publicSettings() { return settings.publicSettings(this.sql) }

  backupInfo(token: string | null) { return backup.backupInfo(this.ctx.storage, token) }
  createBackupTicket(token: string | null, password: unknown) { return this.#lock.write(() => backup.createBackupTicket(this.ctx.storage, this.env.AUTH_PEPPER, this.#tickets, token, password)) }
  /** Takes the write lock as the backup; not wrapped in `write`. */
  startBackup(token: string | null, ticket: unknown, mode?: BackupMode) { return backup.startBackup(this.ctx.storage, this.#lock, this.#tickets, token, ticket, mode) }
}

/**
 * Every RPC method of the class above, by kind. A project adds its own methods here; the backup tests
 * read this list, so they never need editing.
 */
export const METHOD_KINDS = {
  read: ['authStatus', 'listUsers', 'userStats', 'adminSettings', 'publicSettings', 'backupInfo',
    // Takes the lock itself as the backup; it does not wait for it like a write.
    'startBackup',
    // Catat Bareng; the WebSocket handlers only read the session (features/expenses/realtime.ts)
    'listExpenses', 'getExpense', 'fetch', 'webSocketMessage', 'webSocketClose', 'webSocketError'],
  write: ['register', 'login', 'logout', 'changePassword', 'createUser', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings',
    // Updates auth_attempts.
    'createBackupTicket',
    // Catat Bareng
    'createExpense', 'updateExpense', 'deleteExpense', 'createCategory', 'updateCategory'],
} as const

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
