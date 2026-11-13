import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import * as infaq from '@/features/infaq/server'
import { WriteLock } from './lock'
import * as auth from '@/features/auth/server'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
import * as notes from '@/features/notes/server'
import * as settings from '@/features/settings/server'
import type { NoteInput } from '@/features/notes/contract'

type InfaqArgs<T extends (...args: never[]) => unknown> = Parameters<T> extends [DurableObjectState, Cloudflare.Env, ...infer Rest] ? Rest : never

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
export class InfaqlinkDb extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage
  readonly #lock = new WriteLock()
  readonly #tickets = new BackupTickets()

  /** The instance's write lock, for the backup and for tests. Static, so it is not an RPC method. */
  static lockOf(db: InfaqlinkDb) { return db.#lock }

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  getLink(...args: InfaqArgs<typeof infaq.getLink>) { return infaq.getLink(this.ctx, this.env, ...args) }
  listPublicLinks(...args: InfaqArgs<typeof infaq.listPublicLinks>) { return infaq.listPublicLinks(this.ctx, this.env, ...args) }
  gateSettings(...args: InfaqArgs<typeof infaq.gateSettings>) { return infaq.gateSettings(this.ctx, this.env, ...args) }
  brand(...args: InfaqArgs<typeof infaq.brand>) { return infaq.brand(this.ctx, this.env, ...args) }
  brandLogo(...args: InfaqArgs<typeof infaq.brandLogo>) { return infaq.brandLogo(this.ctx, this.env, ...args) }
  gateView(...args: InfaqArgs<typeof infaq.gateView>) { return this.#lock.write(() => infaq.gateView(this.ctx, this.env, ...args)) }
  paymentStatus(...args: InfaqArgs<typeof infaq.paymentStatus>) { return infaq.paymentStatus(this.ctx, this.env, ...args) }
  createPayment(...args: InfaqArgs<typeof infaq.createPayment>) { return this.#lock.write(() => infaq.createPayment(this.ctx, this.env, ...args)) }
  handleCallback(...args: InfaqArgs<typeof infaq.handleCallback>) { return this.#lock.write(() => infaq.handleCallback(this.ctx, this.env, ...args)) }
  dashboard(...args: InfaqArgs<typeof infaq.dashboard>) { return infaq.dashboard(this.ctx, this.env, ...args) }
  linkReport(...args: InfaqArgs<typeof infaq.linkReport>) { return infaq.linkReport(this.ctx, this.env, ...args) }
  listTransactions(...args: InfaqArgs<typeof infaq.listTransactions>) { return infaq.listTransactions(this.ctx, this.env, ...args) }
  transaction(...args: InfaqArgs<typeof infaq.transaction>) { return infaq.transaction(this.ctx, this.env, ...args) }
  exportTransactions(...args: InfaqArgs<typeof infaq.exportTransactions>) { return infaq.exportTransactions(this.ctx, this.env, ...args) }
  archivableExpired(...args: InfaqArgs<typeof infaq.archivableExpired>) { return infaq.archivableExpired(this.ctx, this.env, ...args) }
  archiveExpired(...args: InfaqArgs<typeof infaq.archiveExpired>) { return this.#lock.write(() => infaq.archiveExpired(this.ctx, this.env, ...args)) }
  cancelTransaction(...args: InfaqArgs<typeof infaq.cancelTransaction>) { return this.#lock.write(() => infaq.cancelTransaction(this.ctx, this.env, ...args)) }
  recheckTransaction(...args: InfaqArgs<typeof infaq.recheckTransaction>) { return this.#lock.write(() => infaq.recheckTransaction(this.ctx, this.env, ...args)) }
  adminListLinks(...args: InfaqArgs<typeof infaq.adminListLinks>) { return infaq.adminListLinks(this.ctx, this.env, ...args) }
  createLink(...args: InfaqArgs<typeof infaq.createLink>) { return this.#lock.write(() => infaq.createLink(this.ctx, this.env, ...args)) }
  updateLink(...args: InfaqArgs<typeof infaq.updateLink>) { return this.#lock.write(() => infaq.updateLink(this.ctx, this.env, ...args)) }
  listVouchers(...args: InfaqArgs<typeof infaq.listVouchers>) { return infaq.listVouchers(this.ctx, this.env, ...args) }
  createVoucher(...args: InfaqArgs<typeof infaq.createVoucher>) { return this.#lock.write(() => infaq.createVoucher(this.ctx, this.env, ...args)) }
  setVoucherActive(...args: InfaqArgs<typeof infaq.setVoucherActive>) { return this.#lock.write(() => infaq.setVoucherActive(this.ctx, this.env, ...args)) }
  listAudit(...args: InfaqArgs<typeof infaq.listAudit>) { return infaq.listAudit(this.ctx, this.env, ...args) }
  infaqSettings(...args: InfaqArgs<typeof infaq.infaqSettings>) { return infaq.infaqSettings(this.ctx, this.env, ...args) }
  saveGateSettings(...args: InfaqArgs<typeof infaq.saveGateSettings>) { return this.#lock.write(() => infaq.saveGateSettings(this.ctx, this.env, ...args)) }
  saveBrandSettings(...args: InfaqArgs<typeof infaq.saveBrandSettings>) { return this.#lock.write(() => infaq.saveBrandSettings(this.ctx, this.env, ...args)) }
  saveBrandLogo(...args: InfaqArgs<typeof infaq.saveBrandLogo>) { return this.#lock.write(() => infaq.saveBrandLogo(this.ctx, this.env, ...args)) }
  saveDuitku(...args: InfaqArgs<typeof infaq.saveDuitku>) { return this.#lock.write(() => infaq.saveDuitku(this.ctx, this.env, ...args)) }
  testDuitku(...args: InfaqArgs<typeof infaq.testDuitku>) { return infaq.testDuitku(this.ctx, this.env, ...args) }
  importBatch(...args: InfaqArgs<typeof infaq.importBatch>) { return this.#lock.write(() => infaq.importBatch(this.ctx, this.env, ...args)) }
  override fetch(req: Request) { return infaq.fetch(this.ctx, this.env, req) }
  override alarm() { return this.#lock.write(() => infaq.alarm(this.ctx, this.env)) }
  override webSocketMessage() { return infaq.webSocketMessage(this.ctx, this.env) }
  override webSocketClose(ws: WebSocket, code: number) { return infaq.webSocketClose(this.ctx, this.env, ws, code) }

  authStatus(token: string | null) { return auth.authStatus(this.ctx.storage, token) }
  register(username: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.register(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey)) }
  login(username: unknown, password: unknown, clientKey: unknown) { return this.#lock.write(() => auth.login(this.ctx.storage, this.env.AUTH_PEPPER, username, password, clientKey)) }
  logout(token: string | null) { return this.#lock.write(() => auth.logout(this.ctx.storage, token)) }
  changePassword(token: string | null, currentPassword: unknown, newPassword: unknown) { return this.#lock.write(() => auth.changePassword(this.ctx.storage, this.env.AUTH_PEPPER, token, currentPassword, newPassword)) }
  listUsers(token: string | null, search: string) { return auth.listUsers(this.ctx.storage, token, search) }
  userStats(token: string | null) { return auth.userStats(this.ctx.storage, token) }
  createUser(token: string | null, input: unknown) { return this.#lock.write(() => auth.createUser(this.ctx.storage, this.env.AUTH_PEPPER, token, input)) }
  updateUser(token: string | null, id: unknown, input: unknown) { return this.#lock.write(() => auth.updateUser(this.ctx.storage, this.env.AUTH_PEPPER, token, id, input)) }
  deleteUser(token: string | null, id: unknown) { return this.#lock.write(() => auth.deleteUser(this.ctx.storage, token, id)) }
  recoverAdmin(username: unknown, password: unknown) { return this.#lock.write(() => auth.recoverAdmin(this.ctx.storage, this.env.AUTH_PEPPER, username, password)) }

  adminSettings(token: string | null) { return settings.adminSettings(this.ctx.storage, this.env, token) }
  saveSettings(token: string | null, sectionId: string, changes: unknown) { return this.#lock.write(() => settings.saveSettings(this.ctx.storage, this.env, token, sectionId, changes)) }
  publicSettings() { return settings.publicSettings(this.sql) }

  listNotes(userId: number, search: string) { return notes.listNotes(this.sql, userId, search) }
  getNote(userId: number, id: number) { return notes.getNote(this.sql, userId, id) }
  saveNote(userId: number, input: NoteInput, id?: number) { return this.#lock.write(() => notes.saveNote(this.sql, userId, input, id)) }
  deleteNote(userId: number, id: number) { return this.#lock.write(() => notes.deleteNote(this.sql, userId, id)) }
  findPublishedNote(id: number) { return notes.findPublishedNote(this.sql, id) }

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
  read: ['authStatus', 'listUsers', 'userStats', 'adminSettings', 'publicSettings', 'listNotes', 'getNote', 'findPublishedNote', 'backupInfo',
    // Takes the lock itself as the backup; it does not wait for it like a write.
    'startBackup',
    // Infaqlink (testDuitku only calls the gateway; the WebSocket handlers only send status)
    'getLink', 'listPublicLinks', 'gateSettings', 'brand', 'brandLogo', 'paymentStatus', 'dashboard', 'linkReport',
    'listTransactions', 'transaction', 'exportTransactions', 'archivableExpired', 'adminListLinks', 'listVouchers',
    'listAudit', 'infaqSettings', 'testDuitku', 'fetch', 'webSocketMessage', 'webSocketClose'],
  write: ['register', 'login', 'logout', 'changePassword', 'createUser', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings', 'saveNote', 'deleteNote',
    // Updates auth_attempts.
    'createBackupTicket',
    // Infaqlink (gateView counts page views; alarm expires due payments; createPayment, handleCallback and
    // recheckTransaction may call Duitku while holding a write slot, so a backup waits for those calls)
    'gateView', 'createPayment', 'handleCallback', 'archiveExpired', 'cancelTransaction', 'recheckTransaction',
    'createLink', 'updateLink', 'createVoucher', 'setVoucherActive', 'saveGateSettings', 'saveBrandSettings',
    'saveBrandLogo', 'saveDuitku', 'importBatch', 'alarm'],
} as const

/** The RPC method names of the class above. For the backup tests, which never name the class (projects rename it). */
export const rpcMethods = () => Object.getOwnPropertyNames(InfaqlinkDb.prototype).filter(name => name !== 'constructor')

/** The write lock of an `InfaqlinkDb` instance (from `runInDurableObject`). For tests, which never name the class. */
export const lockOf = (instance: unknown) => InfaqlinkDb.lockOf(instance as InfaqlinkDb)

/**
 * The only place that chooses an InfaqlinkDb object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
