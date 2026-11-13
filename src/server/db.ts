import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import { WriteLock } from './lock'
import * as auth from '@/features/auth/server'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
import * as settings from '@/features/settings/server'
import * as ulaslink from '@/features/ulaslink/server'
import type { CreateBusinessInput, UpdateBusinessInput } from '@/features/ulaslink/contract'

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

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(email: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.register(this.ctx.storage, this.env.AUTH_PEPPER, email, password, clientKey)) }
  login(email: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.login(this.ctx.storage, this.env.AUTH_PEPPER, email, password, clientKey)) }
  logout(token: string | null) { return this.#lock.write(() => auth.logout(this.ctx.storage, token)) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return this.#lock.write(() => auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword)) }
  activateAccount(tokenInput: unknown, password: unknown) { return this.#lock.write(() => auth.activateAccount(this.ctx.storage, this.env.AUTH_PEPPER, tokenInput, password)) }
  listOwners(token: string | null) { return auth.listOwners(this.ctx.storage, token) }
  handleOwnerAction(token: string | null, origin: string, body: unknown) { return this.#lock.write(() => auth.handleOwnerAction(this.ctx.storage, this.env.AUTH_PEPPER, token, origin, body)) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  recoverAdmin(email: unknown, password: unknown) { return this.#lock.write(() => auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, email, password)) }

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return this.#lock.write(() => settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes)) }
  publicSettings() { return settings.publicSettings(this.sql) }

  listBusinesses(token: string | null) { return ulaslink.listAuthorizedBusinesses(this.ctx.storage, token) }
  getBusiness(token: string | null, id: string) { return ulaslink.getAuthorizedBusiness(this.ctx.storage, token, id) }
  createBusiness(token: string | null, input: CreateBusinessInput) { return this.#lock.write(() => ulaslink.createBusiness(this.ctx.storage, token, input)) }
  updateBusiness(token: string | null, id: string, input: UpdateBusinessInput) { return this.#lock.write(() => ulaslink.updateAuthorizedBusiness(this.ctx.storage, token, id, input)) }
  deleteBusiness(token: string | null, id: string) { return this.#lock.write(() => ulaslink.deleteAuthorizedBusiness(this.ctx.storage, token, id)) }
  lookupQrCode(token: string | null, code: string) { return ulaslink.lookupQrCode(this.ctx.storage, this.env.QR_SECRET, token, code) }
  getBusinessByQrCode(qrCode: string) { return ulaslink.getBusinessByQrCode(this.ctx.storage, qrCode) }
  getBusinessBySlug(slug: string) { return ulaslink.getBusinessBySlug(this.ctx.storage, slug) }
  /** A public page view (the QR or NFC tag was opened). */
  recordScan(businessId: string) { return this.#lock.write(() => ulaslink.recordScan(this.ctx.storage, businessId)) }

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
  read: ['authStatus', 'listOwners', 'userStats', 'adminSettings', 'publicSettings',
    'listBusinesses', 'getBusiness', 'lookupQrCode', 'getBusinessByQrCode', 'getBusinessBySlug', 'backupInfo',
    // Takes the lock itself as the backup; it does not wait for it like a write.
    'startBackup'],
  write: ['register', 'login', 'logout', 'changePassword', 'activateAccount', 'handleOwnerAction', 'recoverAdmin', 'saveSettings',
    'createBusiness', 'updateBusiness', 'deleteBusiness', 'recordScan',
    // Updates auth_attempts.
    'createBackupTicket'],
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
