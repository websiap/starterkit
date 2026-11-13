import { DurableObject } from 'cloudflare:workers'
import { applyMigrations } from './migrations'
import { WriteLock } from './lock'
import * as auth from '@/features/auth/server'
import * as merchants from '@/features/merchants/server'
import * as invoices from '@/features/invoices/server'
import * as callbacks from '@/features/callbacks/server'
import * as gobiz from '@/features/gobiz/server'
import * as overview from '@/features/overview/server'
import type { GobizOutlet } from '@/features/gobiz/contract'
import * as bridge from './bridge'
import * as live from './live'
import type { MerchantInput } from '@/features/merchants/contract'
import type { InvoiceInput } from '@/features/invoices/contract'
import * as backup from '@/features/backup/server'
import { BackupTickets } from '@/features/backup/tickets'
import type { BackupMode } from '@/features/backup/contract'
import * as settings from '@/features/settings/server'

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
export class QrisBridgeDb extends DurableObject<Cloudflare.Env> {
  protected sql: SqlStorage
  readonly #lock = new WriteLock()
  readonly #tickets = new BackupTickets()
  /** One database step under the write lock, for the alarm and the test ping (bridge.Write). */
  readonly #write: bridge.Write = step => this.#lock.write(step)

  /** The instance's write lock, for the backup and for tests. Static, so it is not an RPC method. */
  static lockOf(db: QrisBridgeDb) { return db.#lock }

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    applyMigrations(ctx.storage)
    live.enableAutoPong(ctx)
  }

  /**
   * After a write: point the alarm at the next due work and push recorded changes to open WebSockets.
   * A `#` method, not `private`: TypeScript's `private` stays on the prototype, so RPC could call it. It
   * takes no lock itself; callers run it inside their `this.#lock.write` (a nested write would wait for
   * a backup that waits for the outer write).
   */
  async #done<T>(result: T) {
    await bridge.scheduleAlarm(this.ctx.storage)
    live.flush(this.ctx)
    return result
  }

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
  /** The GoBiz portal values (host, app version) from the settings. The login routes run outside this object and ask here. */
  gobizConfig() { return gobiz.gobizConfig(this.sql) }

  listMerchants() { return merchants.listMerchants(this.sql) }
  getMerchant(id: string) { return merchants.getMerchant(this.sql, id) }
  createMerchant(id: string, input: MerchantInput, now: number) { return this.#lock.write(() => merchants.createMerchant(this.sql, id, input, now)) }
  updateMerchant(id: string, input: MerchantInput, now: number) { return this.#lock.write(() => merchants.updateMerchant(this.sql, id, input, now)) }
  deleteMerchant(id: string) { return this.#lock.write(() => merchants.deleteMerchant(this.sql, id)) }
  setApiKey(id: string, keyHash: string, keyPrefix: string, secretSealed: string, now: number) { return this.#lock.write(() => merchants.setApiKey(this.sql, id, keyHash, keyPrefix, secretSealed, now)) }
  setCallbackSecret(id: string, secretSealed: string, now: number) { return this.#lock.write(() => merchants.setCallbackSecret(this.sql, id, secretSealed, now)) }
  merchantForApiKey(keyHash: string) { return merchants.merchantForApiKey(this.sql, keyHash) }

  hitRateLimit(key: string, now: number, limit?: number, windowMs?: number) { return this.#lock.write(() => invoices.hitRateLimit(this.sql, key, now, limit, windowMs)) }
  createInvoice(merchantId: string, id: string, input: InvoiceInput, now: number) { return this.#lock.write(() => this.#done(invoices.createInvoice(this.sql, merchantId, id, input, now, Math.random))) }
  getInvoice(merchantId: string, id: string) { return invoices.getInvoice(this.sql, merchantId, id) }
  invoiceStatuses(merchantId: string, ids: string[]) { return invoices.invoiceStatuses(this.sql, merchantId, ids) }
  cancelInvoice(merchantId: string, id: string) { return this.#lock.write(() => this.#done(invoices.cancelInvoice(this.sql, merchantId, id))) }
  listInvoices(merchantId: string, search: string) { return invoices.listInvoices(this.sql, merchantId, search) }
  listAllInvoices(search: string) { return invoices.listAllInvoices(this.sql, search) }
  createManualInvoice(merchantId: string, id: string, input: InvoiceInput) { return this.#lock.write(() => this.#done(invoices.createManualInvoice(this.sql, merchantId, id, input, Date.now(), Math.random))) }
  getInvoiceDetail(merchantId: string, id: string) { return invoices.getInvoiceDetail(this.sql, merchantId, id) }
  cancelOwnInvoice(merchantId: string, id: string) { return this.#lock.write(() => this.#done(invoices.cancelOwnInvoice(this.sql, merchantId, id))) }
  findPublicInvoice(id: string) { return invoices.findPublicInvoice(this.sql, id) }

  listCallbacks(merchantId: string, search: string) { return callbacks.listCallbacks(this.sql, merchantId, search) }
  retryCallback(merchantId: string, deliveryId: string) { return this.#lock.write(() => this.#done(callbacks.retryCallback(this.sql, merchantId, deliveryId, Date.now()))) }
  /** The request to the merchant runs outside the lock; only its database steps take it. */
  async sendTestPing(merchantId: string) {
    const result = await bridge.sendTestPing(this.ctx.storage, this.env, merchantId, this.#write)
    return this.#lock.write(() => this.#done(result))
  }
  gobizSetup() { return gobiz.getSetup(this.sql) }
  saveGobizQris(payload: string | null) { return this.#lock.write(() => this.#done(gobiz.saveQris(this.sql, payload, Date.now()))) }
  saveGobizSession(account: string, accessSealed: string, refreshSealed: string | null, outlets: GobizOutlet[]) { return this.#lock.write(() => this.#done(gobiz.saveSession(this.sql, account, accessSealed, refreshSealed, outlets, Date.now()))) }
  saveGobizOtp(phone: string, tokenSealed: string, deviceId: string, expiresAt: number) { return this.#lock.write(() => gobiz.saveOtpChallenge(this.sql, phone, tokenSealed, deviceId, expiresAt, Date.now())) }
  takeGobizOtp() { return this.#lock.write(() => gobiz.takeOtpChallenge(this.sql, Date.now())) }
  chooseGobizOutlet(outletId: string) { return this.#lock.write(() => this.#done(gobiz.chooseOutlet(this.sql, outletId, Date.now()))) }
  disconnectGobiz() { return this.#lock.write(() => this.#done(gobiz.disconnect(this.sql, Date.now()))) }
  bridgeOverview() { return overview.bridgeOverview(this.sql, Date.now()) }
  /** GoBiz polling and merchant callbacks run outside the lock; each database step takes it (see bridge.ts). */
  override async alarm() {
    await bridge.runAlarm(this.ctx.storage, this.env, this.#write)
    await this.#lock.write(() => live.flush(this.ctx))
  }
  /** WebSocket upgrades only (live updates); everything else is RPC. Tags come from the Worker route that checked access. */
  override fetch(request: Request) { return live.accept(this.ctx, request) }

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
    // QRIS bridge (fetch only accepts a WebSocket upgrade)
    'gobizConfig', 'listMerchants', 'getMerchant', 'merchantForApiKey', 'getInvoice', 'invoiceStatuses', 'listInvoices', 'listAllInvoices',
    'getInvoiceDetail', 'findPublicInvoice', 'listCallbacks', 'gobizSetup', 'bridgeOverview', 'fetch'],
  write: ['register', 'login', 'logout', 'changePassword', 'createUser', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings',
    // Updates auth_attempts.
    'createBackupTicket',
    // QRIS bridge (alarm and sendTestPing lock each database step, not their network calls)
    'createMerchant', 'updateMerchant', 'deleteMerchant', 'setApiKey', 'setCallbackSecret', 'hitRateLimit', 'createInvoice', 'cancelInvoice',
    'createManualInvoice', 'cancelOwnInvoice', 'retryCallback', 'sendTestPing', 'saveGobizQris', 'saveGobizSession', 'saveGobizOtp',
    'takeGobizOtp', 'chooseGobizOutlet', 'disconnectGobiz', 'alarm'],
} as const

/** The RPC method names of the class above. For the backup tests, which never name the class (projects rename it). */
export const rpcMethods = () => Object.getOwnPropertyNames(QrisBridgeDb.prototype).filter(name => name !== 'constructor')

/** The write lock of a `QrisBridgeDb` instance (from `runInDurableObject`). For tests, which never name the class. */
export const lockOf = (instance: unknown) => QrisBridgeDb.lockOf(instance as QrisBridgeDb)

/**
 * The only place that chooses a QrisBridgeDb object. One object holds all data; if a project ever needs
 * sharding (per tenant or site), change the name chosen here and pass the shard key in.
 */
export function database(env: Pick<Cloudflare.Env, 'DB'>) {
  return env.DB.get(env.DB.idFromName('main'))
}
